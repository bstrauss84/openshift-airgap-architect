/**
 * Owner QA final delta P0 (2026-12-01), reproduced on a copy of the owner's received "Upgrade plan 3": the plan's Mirror
 * registry (mirror.example.com:8443/ocp) was set and shown, yet a "Load into registry" dry run was blocked with
 * "Mirror registry: Registry URL is required for this mode." Cause: the plan registry is written only into stage
 * profiles a PLANNED plan owns; RECEIVED stage profiles never got it, and preflight and runs read only the profile.
 *
 * oc-mirror v2 (shipped 4.22.0, checked): mirror to disk — dry run included — takes only file:// (no registry);
 * disk to mirror and mirror to mirror require a docker:// destination. These tests pin both.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "../src/index.js";
import { getJobMetadata } from "../src/utils.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";
import { resetMirroringForTests, resetUpgradeForTests } from "./helpers/resetWorkflowsForTests.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(process.env.DATA_DIR || "/data");
const fixtureText = (name) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(here, "fixtures", "upgrade-graph", `${name}.json`), "utf8")).body);
const SECRET = JSON.stringify({ auths: { "registry.redhat.io": { auth: Buffer.from("u:registry-canary").toString("base64") } } });
let server; let baseUrl; let stubDir; const originalBin = process.env.OC_MIRROR_BIN;
const api = async (method, url, body) => { const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); let json = null; try { json = await res.json(); } catch { json = null; } return { status: res.status, json }; };
const settle = async (id) => { for (let i = 0; i < 1500; i++) { const j = (await api("GET", `/api/jobs/${id}`)).json; if (j && !["queued", "running"].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 40)); } throw new Error("not settled"); };

before(async () => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-eff-reg-"));
  const p = path.join(stubDir, "oc-mirror");
  fs.writeFileSync(p, `#!${process.execPath}
const fs = require("fs"); const path = require("path"); const { spawnSync } = require("child_process");
const args = process.argv.slice(2);
if (!args.includes("version")) fs.appendFileSync(${JSON.stringify("ARGV_FILE")}, JSON.stringify(args.filter((a) => !/auth/i.test(a))) + "\\n");
if (args.includes("version")) { console.log(JSON.stringify({ clientVersion: { gitVersion: "4.22.0-stub-registry", gitCommit: "0" } })); }
else { const cfg = args[args.indexOf("--config") + 1]; const dest = args.find((a) => a.startsWith("file://") && args[args.indexOf(a) - 1] !== "--workspace" && args[args.indexOf(a) - 1] !== "--from");
  if (dest && !args.includes("--dry-run")) { const dir = dest.slice(7); fs.mkdirSync(dir, { recursive: true }); const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "s-")); fs.mkdirSync(path.join(tmp, "working-dir")); fs.writeFileSync(path.join(tmp, "working-dir", "isc_pinned_x.yaml"), fs.readFileSync(cfg, "utf8")); spawnSync("tar", ["-cf", path.join(dir, "mirror_000001.tar"), "-C", tmp, "working-dir"]); fs.rmSync(tmp, { recursive: true, force: true }); } }
`);
  fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace('"ARGV_FILE"', JSON.stringify(path.join(stubDir, "argv.log"))));
  fs.chmodSync(p, 0o755);
  process.env.OC_MIRROR_BIN = p;
  ({ server, baseUrl } = await createTestServer(app));
});
after(async () => { await resetMirroringForTests(); await resetUpgradeForTests(); await closeTestServer(server); if (originalBin === undefined) delete process.env.OC_MIRROR_BIN; else process.env.OC_MIRROR_BIN = originalBin; fs.rmSync(stubDir, { recursive: true, force: true }); });
beforeEach(async () => {
  await resetMirroringForTests(); await resetUpgradeForTests();
  for (const ch of ["stable-4.22", "stable-4.21", "stable-4.20"]) await api("POST", "/api/upgrade/graph/import", { channel: ch, arch: "amd64", origin: "snapshot", text: fixtureText(`${ch}-amd64`) });
});
const stagedPlan = async (registryUrl) => {
  const p = (await api("POST", "/api/upgrade/plans", { name: "registry" })).json;
  await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", current: "4.20.14", target: "4.22.22", contentScope: "platform" });
  await api("POST", `/api/upgrade/plans/${p.id}/solve`, {});
  const plan = (await api("POST", `/api/upgrade/plans/${p.id}/stages`, {})).json.plan;
  if (registryUrl) assert.equal((await api("POST", `/api/upgrade/plans/${plan.id}/mirror`, { registryUrl })).status, 200);
  return plan;
};
const preflight = (profileId, body) => api("POST", `/api/mirroring/profiles/${profileId}/preflight`, { mirrorAuthSource: "inline", destinationAuth: "anonymous", ...body });
const registryBlockers = (r) => (r.json?.blockers || []).filter((b) => /needs a destination registry|Registry URL is required/.test(b));
/** Connected → disconnected: mirror, prepare, carry, then act as a separate server (connected plan records removed). */
const receivedPlan = async (registryUrl) => {
  const plan = await stagedPlan(registryUrl);
  const pre = (await api("POST", `/api/upgrade/plans/${plan.id}/sequence/preview`, { mode: "mirrorToDisk" })).json;
  const start = await api("POST", `/api/upgrade/plans/${plan.id}/sequence`, { mode: "mirrorToDisk", rhPullSecret: SECRET, previewToken: pre.token });
  assert.equal((await settle(start.json.jobId)).status, "completed");
  const prep = await api("POST", `/api/upgrade/plans/${plan.id}/offline-transfer`, {});
  await settle(prep.json.jobId);
  const root = getJobMetadata(prep.json.jobId).rootDir;
  const media = path.join(DATA_DIR, "offline-media", crypto.randomBytes(3).toString("hex"), path.basename(root));
  fs.mkdirSync(path.dirname(media), { recursive: true }); fs.cpSync(root, media, { recursive: true });
  assert.equal((await api("DELETE", `/api/upgrade/plans/${plan.id}?removeStageProfiles=true`)).status, 200);
  const r = await api("POST", "/api/upgrade/offline-transfer/receive", { dir: media });
  assert.equal((await settle(r.json.jobId)).status, "completed");
  return (await api("GET", "/api/upgrade")).json.plans.find((p) => p.kind === "received");
};

describe("the destination registry a stage really uses", () => {
  test("received plan with a plan registry: Load into registry (dry run) uses it — no registry blocker", async () => {
    const rp = await receivedPlan("mirror.example.com:8443/ocp");
    assert.equal(rp.mirror.registryUrl, "mirror.example.com:8443/ocp");
    const pid = rp.stageViews[0].linkedProfileId;
    const prof = (await api("GET", "/api/mirroring")).json.profiles.find((p) => p.id === pid);
    assert.equal(prof.execution.registryUrl || "", "", "the received stage profile itself has no registry (the owner's state)");
    const r = await preflight(pid, { mode: "diskToMirror", dryRun: true });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(registryBlockers(r), [], JSON.stringify(r.json.blockers));
    // Missing destination credentials name where they are entered (never in the URL).
    const noCreds = await api("POST", `/api/mirroring/profiles/${pid}/preflight`, { mode: "diskToMirror", dryRun: true, mirrorAuthSource: "inline" });
    assert.ok(noCreds.json.blockers.some((b) => /Receive & update › Credentials › Destination registry credentials/.test(b)), JSON.stringify(noCreds.json.blockers));
    // Not just the message: the dry run starts, and oc-mirror is given the plan's registry as its docker:// destination.
    const argvFile = path.join(stubDir, "argv.log"); fs.rmSync(argvFile, { force: true });
    const run = await api("POST", `/api/mirroring/profiles/${pid}/run`, { mode: "diskToMirror", dryRun: true, mirrorAuthSource: "inline", destinationAuth: "anonymous" });
    assert.ok(run.json?.jobId, `${run.status} ${JSON.stringify(run.json)}`);
    await settle(run.json.jobId);
    const argv = fs.readFileSync(argvFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((a) => a.includes("--from"));
    assert.ok(argv?.includes("docker://mirror.example.com:8443/ocp") && argv.includes("--dry-run"), JSON.stringify(argv));
  });

  test("received plan without a registry: the blocker names the missing value and where to set it", async () => {
    const rp = await receivedPlan(null);
    const r = await preflight(rp.stageViews[0].linkedProfileId, { mode: "diskToMirror", dryRun: true });
    const [msg] = registryBlockers(r);
    assert.match(msg, /Disk to mirror \(loading the received content into your registry\) needs a destination registry/);
    assert.match(msg, /Receive & update › Stages › Mirror registry/);
    // Setting the plan registry afterwards (on the disconnected side) is enough: nothing to copy into each stage.
    assert.equal((await api("POST", `/api/upgrade/plans/${rp.id}/mirror`, { registryUrl: "registry.local:5000/ocp" })).status, 200);
    assert.deepEqual(registryBlockers(await preflight(rp.stageViews[0].linkedProfileId, { mode: "diskToMirror", dryRun: true })), []);
  });

  test("mirror to disk (dry run and real) never needs a registry", async () => {
    const plan = await stagedPlan(null);
    for (const dryRun of [true, false]) assert.deepEqual(registryBlockers(await preflight(plan.stages[0].profileId, { mode: "mirrorToDisk", dryRun, rhPullSecret: SECRET })), [], `dryRun=${dryRun}`);
  });

  test("mirror to mirror: the plan registry applies when the stage has none", async () => {
    const plan = await stagedPlan("mirror.example.com:8443/ocp");
    const pid = plan.stages[0].profileId;
    assert.deepEqual(registryBlockers(await preflight(pid, { mode: "mirrorToMirror", dryRun: true, rhPullSecret: SECRET })), []);
    // A stage whose own registry was cleared still resolves to the plan's.
    await api("POST", `/api/mirroring/profiles/${pid}`, { execution: { registryUrl: "" } });
    assert.deepEqual(registryBlockers(await preflight(pid, { mode: "mirrorToMirror", dryRun: true, rhPullSecret: SECRET })), []);
  });

  test("an ordinary Mirroring profile without a registry is told to enter one for itself", async () => {
    const created = await api("POST", "/api/mirroring/profiles", { name: "plain" });
    const id = created.json?.profile?.id || created.json?.id;
    assert.ok(id, JSON.stringify(created.json));
    const [msg] = registryBlockers(await preflight(id, { mode: "mirrorToMirror", dryRun: true, rhPullSecret: SECRET }));
    assert.match(msg, /Mirror to mirror needs a destination registry.*Enter it under Destination registry for this profile/);
  });
});
