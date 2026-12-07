/**
 * Job history and provenance retention (v2.4.0 reliability tranche, owner-authorized 2026-12-07).
 *
 * Before: Install Operations "Clear completed" ran `DELETE FROM jobs WHERE status IN (terminal)` — every workflow's
 * finished jobs — and the startup / daily retention sweep deleted every finished job older than 7 days, then the
 * oldest beyond 100, with no regard for what still needs them. Mirroring profiles, transfers, recovery chains and
 * Upgrade plans keep only job ids; the status, metadata (run mode, plan, config identity, archive set, cycle) and the
 * sanitized log live in the job row. Deleting it broke run history, logs, transfer preparation and Upgrade offline
 * transfer provenance.
 *
 * Owner decisions (2026-12-07): manual Clear affects only terminal jobs positively identified as Install-owned
 * (legacy untagged jobs are not assumed Install's); a job any persisted profile, plan, transfer, recovery chain or
 * other kept job still needs is never deleted by either path; the 7-day / 100-job defaults apply only to eligible,
 * unreferenced terminal jobs; unknown or unreadable means keep.
 *
 * Every record here is synthetic (no oc-mirror run, no network). The dependency graph is tested, not only direct
 * history entries: transitive references through kept jobs' metadata, a deleted profile whose run another record
 * still names, and live-profile / live-plan operations.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { app } from "../src/index.js";
import { db } from "../src/db.js";
import { createJob, updateJob, updateJobMetadata, appendJobOutput, getJob, getJobMetadata, getState, setState, cleanupOldJobs } from "../src/utils.js";
import { setCatalogOpenerForTests } from "../src/verifiedCatalog.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";
import { resetMirroringForTests } from "./helpers/resetWorkflowsForTests.js";

let server;
let baseUrl;
const api = async (method, url, body) => {
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  try { json = await res.json(); } catch { json = null; }
  return { status: res.status, json };
};

const PLAN_A = "plan-20261201T000000Z-aaaaaa";
const PLAN_B = "plan-20261202T000000Z-bbbbbb";
const SHA = (c) => c.repeat(64);
const DAY = 24 * 60 * 60 * 1000;

/** A finished job with metadata and a log line, as the engine leaves it. */
const job = (type, status, meta = null, log = `${type} log\n`) => {
  const id = createJob(type, `${type} (synthetic)`);
  if (meta) updateJobMetadata(id, meta);
  appendJobOutput(id, log);
  updateJob(id, { status, progress: 100, message: `${type} ${status}` });
  return id;
};
const age = (id, days) => db.prepare("UPDATE jobs SET updated_at = ?, created_at = ? WHERE id = ?").run(Date.now() - days * DAY, Date.now() - days * DAY - 1000, id);
const exists = (id) => Boolean(getJob(id));
const editState = (fn) => { const s = getState(); fn(s); setState(s); };
const createProfile = async (name) => {
  const r = await api("POST", "/api/mirroring/profiles", { name, content: { platform: true, operators: false, additionalImages: false } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return (r.json.profile || r.json).id;
};

/**
 * The synthetic world: Mirroring profiles with runs, a transfer, a recovery chain and operations; a profile deleted
 * while another record still names its run; an Upgrade plan with an offline transfer and a stage sequence; Install
 * runs and scans; legacy untagged and cross-workflow jobs.
 */
async function seed() {
  const A = await createProfile("Retention A");
  const B = await createProfile("Retention B (deleted later)");
  const g = {};
  // Profile A: a completed mirror to disk (transfer source), a failed and a cancelled run that still carry evidence.
  g.m2d = job("oc-mirror-run", "completed", { workflow: "mirroring", profileId: A, mode: "mirrorToDisk", dryRun: false, plan: { planId: PLAN_A, planSha256: SHA("a"), configSha256: SHA("c") }, cycle: { kind: "full" }, startedAt: Date.now() - 5000, finishedAt: Date.now() });
  g.failed = job("oc-mirror-run", "failed", { workflow: "mirroring", profileId: A, mode: "mirrorToDisk", dryRun: false, plan: { planId: PLAN_B, planSha256: SHA("b") } }, "error: manifest unknown\n");
  g.cancelled = job("oc-mirror-run", "cancelled", { workflow: "mirroring", profileId: A, mode: "mirrorToMirror", dryRun: false });
  // Not in any persisted list, but they name live profile A: its Operations history (retry, transfer, recovery attempt).
  g.retry = job("oc-mirror-run", "completed", { workflow: "mirroring", profileId: A, mode: "mirrorToDisk", retryOf: g.failed });
  g.transfer = job("mirroring-transfer", "completed", { workflow: "mirroring", profileId: A, sourceJobId: g.m2d, planId: PLAN_A });
  g.attempt = job("oc-mirror-run", "failed", { workflow: "mirroring", profileId: A, mode: "mirrorToDisk", recoveryOf: g.failed });
  // Ephemeral: a Mirroring catalog scan and a catalog check for A (their results live in the profile / catalog cache).
  g.mirrorScan = job("operator-scan", "completed", { workflow: "mirroring", profileId: A, catalogId: "redhat", catalogMinor: "4.22" });
  g.verify = job("operator-verify", "completed", { workflow: "mirroring", profileId: A, catalogMinor: "4.22" });
  // Profile B: one run a received profile on this server still names (origin), one nothing else needs.
  g.bNamed = job("oc-mirror-run", "completed", { workflow: "mirroring", profileId: B, mode: "mirrorToDisk", plan: { planId: PLAN_B, planSha256: SHA("b") } });
  g.bOrphan = job("oc-mirror-run", "completed", { workflow: "mirroring", profileId: B, mode: "mirrorToDisk" });
  // Upgrade: an offline transfer the plan points at, and a stage sequence whose stage run is named only by it.
  const planRes = await api("POST", "/api/upgrade/plans", { name: "Retention plan" });
  assert.equal(planRes.status, 201, JSON.stringify(planRes.json));
  const U = (planRes.json.plan || planRes.json).id;
  g.offline = job("upgrade-offline-transfer", "completed", { workflow: "upgrade", planId: U, rootDir: "/tmp/oaa-retention-offline", complete: true, createdAt: new Date().toISOString(), totals: { stages: 1 } });
  g.stageRun = job("oc-mirror-run", "completed", { workflow: "mirroring", profileId: "p-gonegonegone", owner: { workflow: "upgrade", planId: "u-elsewhere" }, mode: "mirrorToDisk", plan: { planId: PLAN_A, configSha256: SHA("d") } });
  g.sequence = job("upgrade-sequence", "completed", { workflow: "upgrade", owner: { workflow: "upgrade", planId: U }, mode: "mirrorToDisk", stages: [{ id: "s1", state: "completed", jobId: g.stageRun }] });
  // Install: an unreferenced finished run (Clear may remove it), the scan Install state still shows, a running job.
  g.installRun = job("oc-mirror-run", "completed", { workflow: "install", mode: "mirrorToDisk" });
  g.installScanShown = job("operator-scan", "completed", { workflow: "install", catalogId: "redhat", catalogMinor: "4.22" });
  g.installRunning = createJob("oc-mirror-run", "running"); updateJobMetadata(g.installRunning, { workflow: "install" }); updateJob(g.installRunning, { status: "running", progress: 10 });
  // Legacy and unclassified: an untagged scan (pre-v2.4.0 Install scans had no tag) and a route scan of an Upgrade plan.
  g.legacyScan = job("operator-scan", "completed", { catalogId: "redhat", catalogMinor: "4.21" });
  g.routeScan = job("operator-scan", "cancelled", { catalogId: "certified", catalogMinor: "4.21" });

  editState((s) => {
    const a = s.mirroring.profiles[A];
    a.history = [g.m2d, g.failed, g.cancelled];
    a.transfers = [{ jobId: g.m2d, planId: PLAN_A, manifestSha256: SHA("e"), preparedAt: Date.now(), archives: [], offlineReady: true, transferDir: null, cycleKind: "full" }];
    a.recoveries = [{ originJobId: g.failed, classification: "RETRY_SAME", createdAt: Date.now(), attempts: [{ jobId: g.attempt, planId: null, at: Date.now() }] }];
    s.mirroring.profiles[B].history = [g.bNamed, g.bOrphan];
    s.upgrade.plans = s.upgrade.plans.map((p) => (p.id === U ? { ...p, lastOfflineTransferJobId: g.offline } : p));
    s.operators = { ...(s.operators || {}), scanJobs: { redhat: g.installScanShown } };
  });
  // A received profile on this same server names B's run as its origin; then B is deleted (record only).
  editState((s) => {
    s.mirroring.profiles["p-received0001"] = { ...JSON.parse(JSON.stringify(s.mirroring.profiles[A])), id: "p-received0001", name: "Received from B", kind: "received", history: [], transfers: [], recoveries: [],
      origin: { profileId: B, profileName: "Retention B", planId: PLAN_B, planSha256: SHA("b"), jobId: g.bNamed } };
  });
  assert.equal((await api("DELETE", `/api/mirroring/profiles/${B}`)).status, 200);
  return { A, B, U, g };
}

const PROTECTED = ["m2d", "failed", "cancelled", "retry", "transfer", "attempt", "bNamed", "offline", "stageRun", "sequence", "installScanShown", "installRunning"];

let stubDir;
const originalBin = process.env.OC_MIRROR_BIN;
before(async () => {
  // Scans in this file never touch the network: a stub oc-mirror, and a catalog fetch that fails at once.
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-retention-stub-"));
  const bin = path.join(stubDir, "oc-mirror");
  fs.writeFileSync(bin, `#!${process.execPath}\nif (process.argv.includes("version")) console.log(JSON.stringify({ clientVersion: { gitVersion: "4.22.0-stub-retention", gitCommit: "0" } }));\n`);
  fs.chmodSync(bin, 0o755);
  process.env.OC_MIRROR_BIN = bin;
  setCatalogOpenerForTests(() => Promise.reject(Object.assign(new Error("test: no catalog fetch"), { code: "TEST_NO_NETWORK" })));
  ({ server, baseUrl } = await createTestServer(app));
});
after(async () => {
  setCatalogOpenerForTests(null);
  await resetMirroringForTests();
  editState((s) => { delete s.upgrade; if (s.operators) delete s.operators.scanJobs; });
  await closeTestServer(server);
  if (originalBin === undefined) delete process.env.OC_MIRROR_BIN; else process.env.OC_MIRROR_BIN = originalBin;
  fs.rmSync(stubDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await resetMirroringForTests();
  editState((s) => { s.upgrade = { _schema: "oaa.upgrade.slice/v1", activePlanId: null, plans: [] }; if (s.operators) delete s.operators.scanJobs; });
});

describe("manual Clear completed (Install Operations)", () => {
  it("removes only Install-owned, unreferenced finished jobs; everything another record needs survives", async () => {
    const { g } = await seed();
    const r = await api("DELETE", "/api/jobs?completed=true");
    assert.equal(r.status, 200);
    assert.equal(exists(g.installRun), false, "an unreferenced finished Install run is cleared");
    for (const k of PROTECTED) assert.ok(exists(g[k]), `${k} must survive Clear completed`);
    // Not Install's: kept by manual Clear even though nothing references them.
    for (const k of ["mirrorScan", "verify", "bOrphan", "legacyScan", "routeScan"]) assert.ok(exists(g[k]), `${k} is not Install-owned and must survive`);
    assert.equal(r.json.scope, "install", "the response states the scope");
    assert.equal(r.json.deleted >= 1, true);
    assert.ok(r.json.protected >= 1, "the response counts Install jobs kept because something needs them");
  });

  it("after Clear: Mirroring run history, logs, transfer preparation, Operations and Upgrade last transfer still work", async () => {
    const { A, U, g } = await seed();
    await api("DELETE", "/api/jobs?completed=true");
    // Every broken capability is listed (not only the first), so a defective build shows its whole impact.
    const broken = [];
    const runs = (await api("GET", `/api/mirroring/profiles/${A}/runs`)).json.runs;
    const missing = runs.filter((x) => x.missing).map((x) => x.jobId);
    if (missing.length) broken.push(`run history: ${missing.length} of ${runs.length} runs shown as missing`);
    const log = await api("GET", `/api/jobs/${g.failed}`);
    if (log.status !== 200 || !/manifest unknown/.test(log.json?.output || "")) broken.push(`failed run's log: HTTP ${log.status}`);
    const t = await api("POST", `/api/mirroring/profiles/${A}/transfer`, { jobId: g.m2d });
    if (t.status === 404) broken.push(`transfer preparation: HTTP 404 "${t.json?.error}"`);
    const ops = (await api("GET", "/api/mirroring/operations")).json.operations.map((o) => o.jobId);
    for (const k of ["transfer", "retry", "mirrorScan"]) if (!ops.includes(g[k])) broken.push(`Mirroring Operations: ${k} gone`);
    const offline = (await api("GET", `/api/upgrade/plans/${U}/offline-transfer`)).json;
    if (offline.last?.jobId !== g.offline) broken.push(`Upgrade offline transfer: last = ${JSON.stringify(offline.last)}`);
    assert.deepEqual(broken, []);
  });

  it("a preview states the real scope and counts before anything is deleted", async () => {
    const { g } = await seed();
    const p = await api("GET", "/api/jobs/clear-preview");
    assert.equal(p.status, 200, "GET /api/jobs/clear-preview");
    assert.equal(p.json.scope, "install");
    assert.ok(p.json.eligible >= 1);
    assert.ok(p.json.protected >= 1, "Install jobs something still needs are counted, not deleted");
    assert.ok(p.json.outOfScope >= 5, "other workflows' and unclassified finished jobs are counted as out of scope");
    assert.ok(exists(g.installRun), "the preview deletes nothing");
  });
});

describe("automatic retention (startup and daily sweep)", () => {
  it("age limit: old finished jobs go only when nothing needs them", async () => {
    const { g } = await seed();
    for (const id of Object.values(g)) age(id, 30);
    cleanupOldJobs({ retentionDays: 7, maxCount: 100 });
    for (const k of PROTECTED) assert.ok(exists(g[k]), `${k} must survive the age limit`);
    for (const k of ["installRun", "mirrorScan", "verify", "bOrphan", "legacyScan", "routeScan"]) assert.equal(exists(g[k]), false, `${k} is unreferenced and older than 7 days`);
  });

  it("count limit: never deletes a referenced job to meet it; the table may exceed it", async () => {
    const { g } = await seed();
    for (let i = 0; i < 130; i += 1) job("operator-scan", "completed", { catalogId: "community", catalogMinor: "4.20" });
    const r = cleanupOldJobs({ retentionDays: 7, maxCount: 100 });
    for (const k of PROTECTED) assert.ok(exists(g[k]), `${k} must survive the count limit`);
    assert.ok(r.totalDeleted > 0, "unreferenced jobs beyond the limit are removed");
    assert.ok(typeof r.protected === "number" && r.protected >= PROTECTED.length - 1, "the sweep reports how many jobs it kept as referenced");
  });

  it("a kept job keeps what its own metadata needs (transitive), and stops protecting once released", async () => {
    const { U, g } = await seed();
    for (const id of Object.values(g)) age(id, 30);
    cleanupOldJobs({ retentionDays: 7, maxCount: 100 });
    assert.ok(exists(g.stageRun), "named only by the kept sequence job");
    // The plan no longer exists anywhere: its sequence, offline transfer and the stage run they name become eligible.
    editState((s) => { s.upgrade.plans = s.upgrade.plans.filter((p) => p.id !== U); });
    cleanupOldJobs({ retentionDays: 7, maxCount: 100 });
    for (const k of ["sequence", "offline", "stageRun"]) assert.equal(exists(g[k]), false, `${k} has no remaining dependency`);
    assert.ok(exists(g.bNamed), "still named by the received profile's origin after its own profile was deleted");
  });

  it("unreadable state means keep everything (nothing is guessed)", async () => {
    const { g } = await seed();
    for (const id of Object.values(g)) age(id, 30);
    const saved = db.prepare("SELECT state_json FROM app_state WHERE id = 'singleton'").get().state_json;
    db.prepare("UPDATE app_state SET state_json = ? WHERE id = 'singleton'").run("{not json");
    try {
      const r = cleanupOldJobs({ retentionDays: 7, maxCount: 100 });
      assert.equal(r.totalDeleted, 0);
      assert.equal((await api("DELETE", "/api/jobs?completed=true")).json?.deleted ?? 0, 0);
      for (const id of Object.values(g)) assert.ok(exists(id));
    } finally {
      db.prepare("UPDATE app_state SET state_json = ? WHERE id = 'singleton'").run(saved);
    }
  });
});

describe("Install scans are positively identified; other scans are not assumed Install's", () => {
  const SECRET = JSON.stringify({ auths: { "registry.redhat.io": { auth: Buffer.from("u:retention-canary").toString("base64") } } });
  const settle = async (ids) => {
    for (let i = 0; i < 400; i += 1) {
      if (ids.every((id) => ["completed", "failed", "cancelled"].includes(getJob(id)?.status))) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("scan jobs did not settle");
  };
  it("a scan with Install's request shape is tagged install; an explicit-minor scan with no profile stays untagged", async () => {
    const st = await api("POST", "/api/state", { version: { _schemaVersion: 3, selectedMinor: "4.21", selectedPatch: "4.21.12", selectedChannel: "stable-4.21", locked: true }, release: { channel: "4.21", patchVersion: "4.21.12", confirmed: true } });
    assert.equal(st.status, 200, JSON.stringify(st.json));
    const install = await api("POST", "/api/operators/scan", { pullSecret: SECRET }); // Install: minor from its own state
    assert.equal(install.status, 200, JSON.stringify(install.json));
    const installIds = Object.values(install.json.jobs);
    await settle(installIds);
    const route = await api("POST", "/api/operators/scan", { catalogMinor: "4.20", pullSecret: SECRET }); // an Upgrade route scan
    assert.equal(route.status, 200, JSON.stringify(route.json));
    const routeIds = Object.values(route.json.jobs);
    await settle(routeIds);
    for (const id of installIds) assert.equal(getJobMetadata(id).workflow, "install");
    for (const id of routeIds) assert.equal(getJobMetadata(id).workflow, undefined, "never assumed to be Install's");
    const r = await api("DELETE", "/api/jobs?completed=true");
    assert.ok(r.json.deleted >= installIds.length);
    for (const id of installIds) assert.equal(exists(id), false, "Install's finished scans are cleared");
    for (const id of routeIds) assert.ok(exists(id), "the route scans are out of Install's scope");
  });
});
