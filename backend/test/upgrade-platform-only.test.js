/**
 * Owner Quick Start P0 (2026-11-30): mirroring only the OpenShift platform releases is a legitimate, explicit choice.
 * Choosing "OpenShift releases only" (contentScope "platform") makes every stage valid and runnable with no operator
 * and no image — no dummy content — while keeping earlier operator selections so switching back restores them. An
 * empty "Additional images" section left switched on (the "Add at least one additional image" blocker) is switched
 * off; real images stay. The YAML, the run and the offline transfer contain the platform release only.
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
import { getJobMetadata } from "../src/utils.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";
import { resetMirroringForTests, resetUpgradeForTests } from "./helpers/resetWorkflowsForTests.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureText = (name) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(here, "fixtures", "upgrade-graph", `${name}.json`), "utf8")).body);
const SECRET = JSON.stringify({ auths: { "registry.redhat.io": { auth: Buffer.from("u:platform-only-canary").toString("base64") } } });
let server; let baseUrl; let stubDir; const originalBin = process.env.OC_MIRROR_BIN;
const api = async (method, url, body) => { const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); let json = null; try { json = await res.json(); } catch { json = null; } return { status: res.status, json }; };
const settle = async (id) => { for (let i = 0; i < 1500; i++) { const j = (await api("GET", `/api/jobs/${id}`)).json; if (j && !["queued", "running"].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 40)); } throw new Error("not settled"); };

before(async () => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-platform-only-"));
  const p = path.join(stubDir, "oc-mirror");
  fs.writeFileSync(p, `#!${process.execPath}
const fs = require("fs"); const path = require("path"); const { spawnSync } = require("child_process");
const args = process.argv.slice(2);
if (args.includes("version")) { console.log(JSON.stringify({ clientVersion: { gitVersion: "4.22.0-stub-platform-only", gitCommit: "0" } })); }
else { const cfg = args[args.indexOf("--config") + 1]; const dest = args.find((a) => a.startsWith("file://") && args[args.indexOf(a) - 1] !== "--workspace" && args[args.indexOf(a) - 1] !== "--from");
  if (dest && !args.includes("--dry-run")) { const dir = dest.slice(7); fs.mkdirSync(dir, { recursive: true }); const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "s-")); fs.mkdirSync(path.join(tmp, "working-dir")); fs.writeFileSync(path.join(tmp, "working-dir", "isc_pinned_x.yaml"), fs.readFileSync(cfg, "utf8")); spawnSync("tar", ["-cf", path.join(dir, "mirror_000001.tar"), "-C", tmp, "working-dir"]); fs.rmSync(tmp, { recursive: true, force: true }); } }
`);
  fs.chmodSync(p, 0o755);
  process.env.OC_MIRROR_BIN = p;
  ({ server, baseUrl } = await createTestServer(app));
});
after(async () => { await resetMirroringForTests(); await resetUpgradeForTests(); await closeTestServer(server); if (originalBin === undefined) delete process.env.OC_MIRROR_BIN; else process.env.OC_MIRROR_BIN = originalBin; fs.rmSync(stubDir, { recursive: true, force: true }); });
beforeEach(async () => {
  await resetMirroringForTests(); await resetUpgradeForTests();
  for (const ch of ["stable-4.22", "stable-4.21", "stable-4.20"]) await api("POST", "/api/upgrade/graph/import", { channel: ch, arch: "amd64", origin: "snapshot", text: fixtureText(`${ch}-amd64`) });
});
const stagedPlan = async () => {
  const p = (await api("POST", "/api/upgrade/plans", { name: "platform-only" })).json;
  await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", current: "4.20.14", target: "4.22.22" });
  await api("POST", `/api/upgrade/plans/${p.id}/solve`, {});
  return (await api("POST", `/api/upgrade/plans/${p.id}/stages`, {})).json.plan;
};
const profileOf = async (id) => (await api("GET", "/api/mirroring")).json.profiles.find((x) => x.id === id);

describe("platform releases only", () => {
  test("the choice makes every stage valid and runnable; selections are kept; empty enabled sections are switched off", async () => {
    const plan = await stagedPlan();
    const [s1, s2] = plan.stages;
    // The owner's state: stage 1 has Operators on with nothing chosen; stage 2 has an empty Additional images section on,
    // and a remembered operator selection that must survive.
    await api("POST", `/api/mirroring/profiles/${s1.profileId}`, { content: { platform: true, operators: true, additionalImages: false } });
    const op = { id: "registry.redhat.io/redhat/redhat-operator-index:v4.21::web-terminal", name: "web-terminal", catalog: "redhat", catalogImage: "registry.redhat.io/redhat/redhat-operator-index:v4.21", defaultChannel: "fast" };
    await api("POST", `/api/mirroring/profiles/${s2.profileId}`, { content: { platform: true, operators: true, additionalImages: true }, operators: { selected: [op] } });
    let views = (await api("GET", "/api/upgrade")).json.plans[0].stageViews;
    assert.ok(views[0].configBlockers.some((b) => /operator/i.test(b.message)), "unfinished Operators section blocks");
    assert.ok(views[1].configBlockers.some((b) => /additional image/i.test(b.message)), "the screenshot's blocker reproduced");

    const r = await api("POST", `/api/upgrade/plans/${plan.id}`, { contentScope: "platform" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.contentScope, "platform");
    views = (await api("GET", "/api/upgrade")).json.plans[0].stageViews;
    for (const v of views) assert.deepEqual(v.configBlockers || [], [], `stage ${v.id} has no blockers`);
    const p2 = await profileOf(s2.profileId);
    assert.deepEqual(p2.content, { platform: true, operators: false, additionalImages: false });
    assert.equal(p2.operators.selected.length, 1, "the earlier selection is kept (switching back restores it)");
    const yaml = (await api("POST", `/api/mirroring/profiles/${s2.profileId}/preview`, {})).json.imagesetConfig;
    assert.match(yaml, /platform:/);
    assert.doesNotMatch(yaml, /operators:|additionalImages:/, "platform release only");

    // Runnable: mirror all with no operator and no image, then the offline transfer carries it.
    const preview = (await api("POST", `/api/upgrade/plans/${plan.id}/sequence/preview`, { mode: "mirrorToDisk" })).json;
    assert.ok(preview.stages.every((s) => !s.problem), JSON.stringify(preview.stages));
    const start = await api("POST", `/api/upgrade/plans/${plan.id}/sequence`, { mode: "mirrorToDisk", rhPullSecret: SECRET, previewToken: preview.token });
    assert.equal(start.status, 202, JSON.stringify(start.json));
    assert.equal((await settle(start.json.jobId)).status, "completed");
    const prep = await api("POST", `/api/upgrade/plans/${plan.id}/offline-transfer`, {});
    const done = await settle(prep.json.jobId);
    assert.equal(done.status, "completed", done.message);
    const root = getJobMetadata(prep.json.jobId).rootDir;
    const cfg = fs.readFileSync(path.join(root, "stages", "2-4.21.40", "oaa-transfer", "imageset-config.yaml"), "utf8");
    assert.doesNotMatch(cfg, /operators:|additionalImages:/);

    // Switching back restores the remembered selection.
    await api("POST", `/api/upgrade/plans/${plan.id}`, { contentScope: "operators" });
    assert.equal((await profileOf(s2.profileId)).content.operators, true);
    assert.equal((await profileOf(s2.profileId)).operators.selected.length, 1);
  });

  test("new stages follow the plan's choice", async () => {
    const p = (await api("POST", "/api/upgrade/plans", { name: "scope-first" })).json;
    await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", current: "4.20.14", target: "4.22.22", contentScope: "platform" });
    await api("POST", `/api/upgrade/plans/${p.id}/solve`, {});
    const plan = (await api("POST", `/api/upgrade/plans/${p.id}/stages`, {})).json.plan;
    for (const st of plan.stages) assert.equal((await profileOf(st.profileId)).content.operators, false);
  });
});
