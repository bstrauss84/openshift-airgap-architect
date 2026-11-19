/**
 * v2.3.0 consolidation: operators are chosen ONCE for the route. Adding applies to every stage,
 * each from its own minor's catalog; removing leaves every stage; a stage-specific choice is kept.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { app } from "../src/index.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";
import { resetMirroringForTests, resetUpgradeForTests } from "./helpers/resetWorkflowsForTests.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureText = (name) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(here, "fixtures", "upgrade-graph", `${name}.json`), "utf8")).body);
let server; let baseUrl; let stubDir;
const originalBin = process.env.OC_MIRROR_BIN;
const api = async (method, url, body) => {
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text };
};
before(async () => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-route-ops-stub-"));
  const p = path.join(stubDir, "oc-mirror");
  fs.writeFileSync(p, `#!${process.execPath}\nif (process.argv.includes("version")) console.log(JSON.stringify({ clientVersion: { gitVersion: "4.22.0-stub", gitCommit: "0" } }));\n`);
  fs.chmodSync(p, 0o755);
  process.env.OC_MIRROR_BIN = p;
  ({ server, baseUrl } = await createTestServer(app));
  for (const ch of ["stable-4.22", "stable-4.21", "stable-4.20"]) {
    assert.equal((await api("POST", "/api/upgrade/graph/import", { channel: ch, arch: "amd64", origin: "snapshot", text: fixtureText(`${ch}-amd64`) })).status, 200);
  }
});
after(async () => {
  await resetMirroringForTests(); await resetUpgradeForTests(); await closeTestServer(server);
  if (originalBin === undefined) delete process.env.OC_MIRROR_BIN; else process.env.OC_MIRROR_BIN = originalBin;
  fs.rmSync(stubDir, { recursive: true, force: true });
});
beforeEach(async () => { await resetMirroringForTests(); await resetUpgradeForTests(); });

const stagedPlan = async () => {
  const p = (await api("POST", "/api/upgrade/plans", { name: "route-ops" })).json;
  await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", current: "4.20.14", target: "4.22.22" });
  assert.equal((await api("POST", `/api/upgrade/plans/${p.id}/solve`, {})).status, 200);
  const staged = await api("POST", `/api/upgrade/plans/${p.id}/stages`, {});
  assert.equal(staged.status, 200, staged.text);
  return staged.json.plan;
};
const profiles = async () => Object.fromEntries((await api("GET", "/api/mirroring")).json.profiles.map((p) => [p.id, p]));
const selectIn = async (profileId, minor, ops) => {
  const img = `registry.redhat.io/redhat/redhat-operator-index:v${minor}`;
  const p = (await profiles())[profileId];
  const sel = ops.map(([name, ch]) => ({ id: `${img}::${name}`, name, catalog: "redhat", catalogImage: img, defaultChannel: ch }));
  assert.equal((await api("POST", `/api/mirroring/profiles/${profileId}`, { content: { ...p.content, operators: true }, operators: { selected: sel } })).status, 200);
};

describe("route-wide operator selection", () => {
  test("adding once puts the operator into every stage from that stage's own catalog", async () => {
    const plan = await stagedPlan();
    const [s1, s2, s3] = plan.stages;
    await selectIn(s1.profileId, s1.minor, [["kiali-ossm", "stable"]]);
    const r = await api("POST", `/api/upgrade/plans/${plan.id}/route-operators`, { fromStageId: s1.id, add: [{ name: "kiali-ossm", catalog: "redhat" }] });
    assert.equal(r.status, 200, r.text);
    const all = await profiles();
    for (const s of [s2, s3]) {
      const op = all[s.profileId].operators.selected.find((o) => o.name === "kiali-ossm");
      assert.ok(op, `stage ${s.id} has it`);
      assert.equal(op.catalogImage, `registry.redhat.io/redhat/redhat-operator-index:v${s.minor}`, "its own minor's catalog");
      assert.deepEqual(op.sources, [`upgrade:copied-from-${s1.id}`]);
    }
    assert.deepEqual(r.json.report.find((x) => x.stageId === s1.id).added, [], "the source stage is not changed");
  });

  test("a stage-specific channel is never overwritten by adding again", async () => {
    const plan = await stagedPlan();
    const [s1, , s3] = plan.stages;
    await selectIn(s1.profileId, s1.minor, [["kiali-ossm", "stable"]]);
    await selectIn(s3.profileId, s3.minor, [["kiali-ossm", "fast"]]);
    await api("POST", `/api/upgrade/plans/${plan.id}/route-operators`, { fromStageId: s1.id, add: [{ name: "kiali-ossm", catalog: "redhat" }] });
    const op = (await profiles())[s3.profileId].operators.selected.filter((o) => o.name === "kiali-ossm");
    assert.equal(op.length, 1);
    assert.equal(op[0].defaultChannel, "fast");
  });

  test("removing takes the operator out of every stage, and only that operator", async () => {
    const plan = await stagedPlan();
    for (const s of plan.stages) await selectIn(s.profileId, s.minor, [["kiali-ossm", "stable"], ["web-terminal", "fast"]]);
    const r = await api("POST", `/api/upgrade/plans/${plan.id}/route-operators`, { remove: [{ name: "kiali-ossm", catalog: "redhat" }] });
    assert.equal(r.status, 200, r.text);
    const all = await profiles();
    for (const s of plan.stages) {
      assert.deepEqual(all[s.profileId].operators.selected.map((o) => o.name), ["web-terminal"]);
    }
  });

  test("validation: nothing to do, add without a source stage, unknown stage, received plan", async () => {
    const plan = await stagedPlan();
    assert.equal((await api("POST", `/api/upgrade/plans/${plan.id}/route-operators`, {})).status, 400);
    assert.equal((await api("POST", `/api/upgrade/plans/${plan.id}/route-operators`, { add: [{ name: "x", catalog: "redhat" }] })).status, 400);
    assert.equal((await api("POST", `/api/upgrade/plans/${plan.id}/route-operators`, { fromStageId: "s9", add: [{ name: "x", catalog: "redhat" }] })).status, 404);
    assert.equal((await api("POST", `/api/upgrade/plans/${plan.id}/route-operators`, { remove: [{ name: "../etc", catalog: "redhat" }] })).status, 400);
  });
});
