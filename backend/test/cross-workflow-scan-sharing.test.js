/**
 * Catalog scan jobs are shared across workflows (v2.4.0, owner QA 2026-12-04: cross-workflow cancellation and
 * Operations visibility, research before any change).
 *
 * Pins today's server contract with controlled job records (no network, no real scan):
 *  - an Install request (no catalogMinor; the Install state's minor) and a Mirroring or Upgrade-stage request (explicit
 *    catalogMinor + profileId) for the same catalog and minor attach to the SAME running jobs, whichever came first;
 *  - the job keeps its INITIATOR's metadata: no consumer is recorded (why an Install-started scan is not listed in
 *    Mirroring Operations and a Mirroring-started one is not tagged for Install);
 *  - each request must still bring its own credential: a matching in-flight job never lets a request without one
 *    through, and no credential is ever written to job metadata;
 *  - Stop is job-wide: one workflow's stop cancels the job for every consumer, and a second stop answers 404 while
 *    the job's own status (cancelled) is what every consumer reads.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { app } from "../src/index.js";
import { createJob, updateJob, updateJobMetadata, getJob, getJobMetadata, listJobsByType } from "../src/utils.js";
import { activeProcesses } from "../src/processRegistry.js";
import { setCatalogOpenerForTests } from "../src/verifiedCatalog.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";

const CANARY = "cross-workflow-canary";
const SECRET = JSON.stringify({ auths: { "registry.redhat.io": { auth: Buffer.from(["u", CANARY].join(":")).toString("base64") } } });
const MINOR = "4.21";
const image = (catalogId) => `registry.redhat.io/redhat/${catalogId}-operator-index:v${MINOR}`;
let server;
let baseUrl;
let stubDir;
let profileId;
const originalBin = process.env.OC_MIRROR_BIN;
const api = async (method, url, body) => {
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
/** A running scan job as runScanJob records it: catalog identity always, a workflow tag only for Mirroring callers. */
const running = (catalogId, extra = null) => {
  const id = createJob("operator-scan", `Scanning ${catalogId} operators...`);
  updateJob(id, { status: "running", progress: 30 });
  updateJobMetadata(id, { ...(extra || {}), catalogId, catalogImage: image(catalogId), catalogMinor: MINOR });
  return id;
};
const threeRunning = (extra) => ({ redhat: running("redhat", extra), certified: running("certified", extra), community: running("community", extra) });
const finish = (ids) => { for (const id of Object.values(ids)) { activeProcesses.delete(id); updateJob(id, { status: "completed", progress: 100 }); } };

before(async () => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-xwf-stub-"));
  const p = path.join(stubDir, "oc-mirror");
  fs.writeFileSync(p, `#!${process.execPath}\nif (process.argv.includes("version")) console.log(JSON.stringify({ clientVersion: { gitVersion: "4.22.0-stub-xwf", gitCommit: "0" } }));\n`);
  fs.chmodSync(p, 0o755);
  process.env.OC_MIRROR_BIN = p;
  // No network, ever: a scan that does start fails at once instead of fetching a real catalog.
  setCatalogOpenerForTests(() => Promise.reject(Object.assign(new Error("test: no catalog fetch"), { code: "TEST_NO_NETWORK" })));
  ({ server, baseUrl } = await createTestServer(app));
  // Install's state: a confirmed release on MINOR (Install scans name no catalogMinor).
  const st = await api("POST", "/api/state", { version: { _schemaVersion: 3, selectedMinor: MINOR, selectedPatch: `${MINOR}.12`, selectedChannel: `stable-${MINOR}`, locked: true }, release: { channel: MINOR, patchVersion: `${MINOR}.12`, confirmed: true } });
  assert.equal(st.status, 200, JSON.stringify(st.json));
  const prof = await api("POST", "/api/mirroring/profiles", { name: "xwf", content: { platform: false, operators: true, additionalImages: false }, operators: { catalogMinor: MINOR, catalogMinorSource: "user", selected: [] } });
  assert.ok([200, 201].includes(prof.status), JSON.stringify(prof.json));
  profileId = prof.json.id;
});
after(async () => {
  setCatalogOpenerForTests(null);
  await closeTestServer(server);
  if (originalBin === undefined) delete process.env.OC_MIRROR_BIN; else process.env.OC_MIRROR_BIN = originalBin;
  fs.rmSync(stubDir, { recursive: true, force: true });
});

describe("one scan job, several workflows", () => {
  test("Install attaches to a scan Mirroring started; the job keeps Mirroring's attribution and records no consumer", async () => {
    const ids = threeRunning({ workflow: "mirroring", profileId, scanId: "s-mirroring" });
    const before = listJobsByType("operator-scan").length;
    const r = await api("POST", "/api/operators/scan", { pullSecret: SECRET }); // Install's request shape
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.jobs, ids);
    assert.deepEqual([...r.json.reused].sort(), ["certified", "community", "redhat"]);
    assert.equal(listJobsByType("operator-scan").length, before, "no second download");
    for (const id of Object.values(ids)) {
      const m = getJobMetadata(id);
      assert.equal(m.workflow, "mirroring");
      assert.equal(m.profileId, profileId);
      assert.ok(!JSON.stringify(m).includes(CANARY) && !("pullSecret" in m), "no credential in job metadata");
    }
    finish(ids);
  });

  test("Mirroring (or an Upgrade stage, which sends its stage profile) attaches to a scan Install started; the job stays untagged", async () => {
    const ids = threeRunning(null);
    const r = await api("POST", "/api/operators/scan", { catalogMinor: MINOR, profileId, rhAuthSource: "inline", pullSecret: SECRET });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.jobs, ids);
    for (const id of Object.values(ids)) {
      const m = getJobMetadata(id);
      assert.equal(m.workflow, undefined, "an Install-started job is never re-tagged, so Mirroring Operations does not list it");
      assert.equal(m.profileId, undefined);
    }
    finish(ids);
  });

  test("an in-flight job never lets a request without its own credential through", async () => {
    const ids = threeRunning({ workflow: "mirroring", profileId, scanId: "s-cred" });
    const noCred = await api("POST", "/api/operators/scan", { catalogMinor: MINOR, profileId, rhAuthSource: "inline" });
    assert.equal(noCred.status, 400);
    assert.equal(noCred.json.code, "REGISTRY_AUTH_MISSING");
    finish(ids);
  });

  test("Stop is job-wide: one workflow's stop cancels the job every consumer is watching; a second stop answers 404", async () => {
    const ids = threeRunning({ workflow: "mirroring", profileId, scanId: "s-stop" });
    const killed = [];
    for (const id of Object.values(ids)) activeProcesses.set(id, { kill: () => killed.push(id) });
    // Install attached first.
    const attach = await api("POST", "/api/operators/scan", { pullSecret: SECRET });
    assert.deepEqual(attach.json.jobs, ids);
    // Mirroring stops its scan.
    for (const id of Object.values(ids)) assert.equal((await api("POST", `/api/jobs/${id}/stop`, {})).status, 200);
    assert.deepEqual(killed.sort(), Object.values(ids).sort());
    // What Install's poll now reads: the job's own status.
    for (const id of Object.values(ids)) {
      const j = (await api("GET", `/api/jobs/${id}`)).json;
      assert.equal(j.status, "cancelled");
      assert.equal(getJob(id).status, "cancelled");
    }
    // Another consumer's stop proves nothing by itself: 404, while the status says cancelled.
    assert.equal((await api("POST", `/api/jobs/${ids.redhat}/stop`, {})).status, 404);
    // A cancelled job is final: a new request starts a new scan instead of attaching to it.
    const fresh = await api("POST", "/api/operators/scan", { catalogMinor: MINOR, profileId, rhAuthSource: "inline", pullSecret: SECRET });
    assert.equal(fresh.status, 200);
    assert.deepEqual(fresh.json.reused, []);
    for (const id of Object.values(fresh.json.jobs)) assert.ok(!Object.values(ids).includes(id));
  });
});
