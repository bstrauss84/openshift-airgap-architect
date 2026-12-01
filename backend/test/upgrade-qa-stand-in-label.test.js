/**
 * v2.3.0 owner QA correction (2026-12-01): the SIMULATED MIRROR label comes only from the oc-mirror binary's OWN
 * reported version ("…-QA-STAND-IN", the isolated QA stand-in that downloads nothing). A normal binary — every
 * production binary — never produces it, and there is no setting that turns it on.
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
const SECRET = JSON.stringify({ auths: { "registry.redhat.io": { auth: Buffer.from("u:stand-in-label").toString("base64") } } });
let server; let baseUrl; let dir; const originalBin = process.env.OC_MIRROR_BIN;
const api = async (method, url, body) => { const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); let json = null; try { json = await res.json(); } catch { json = null; } return { status: res.status, json }; };
const settle = async (id) => { for (let i = 0; i < 1500; i++) { const j = (await api("GET", `/api/jobs/${id}`)).json; if (j && !["queued", "running"].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 40)); } throw new Error("not settled"); };
const stub = (name, version) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!${process.execPath}
const fs = require("fs"); const path = require("path"); const { spawnSync } = require("child_process");
const args = process.argv.slice(2);
if (args.includes("version")) { console.log(JSON.stringify({ clientVersion: { gitVersion: ${JSON.stringify(version)}, gitCommit: "0" } })); }
else { const cfg = args[args.indexOf("--config") + 1]; const dest = args.find((a) => a.startsWith("file://") && args[args.indexOf(a) - 1] !== "--workspace" && args[args.indexOf(a) - 1] !== "--from");
  if (dest && !args.includes("--dry-run")) { const d = dest.slice(7); fs.mkdirSync(d, { recursive: true }); const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "s-")); fs.mkdirSync(path.join(tmp, "working-dir")); fs.writeFileSync(path.join(tmp, "working-dir", "isc_pinned_x.yaml"), fs.readFileSync(cfg, "utf8")); spawnSync("tar", ["-cf", path.join(d, "mirror_000001.tar"), "-C", tmp, "working-dir"]); fs.rmSync(tmp, { recursive: true, force: true }); } }
`);
  fs.chmodSync(p, 0o755);
  return p;
};

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-stand-in-label-"));
  ({ server, baseUrl } = await createTestServer(app));
  for (const ch of ["stable-4.22", "stable-4.21", "stable-4.20"]) await api("POST", "/api/upgrade/graph/import", { channel: ch, arch: "amd64", origin: "snapshot", text: fixtureText(`${ch}-amd64`) });
});
after(async () => { await resetMirroringForTests(); await resetUpgradeForTests(); await closeTestServer(server); if (originalBin === undefined) delete process.env.OC_MIRROR_BIN; else process.env.OC_MIRROR_BIN = originalBin; fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(async () => { await resetMirroringForTests(); await resetUpgradeForTests(); });

const runPlatformOnly = async () => {
  const p = (await api("POST", "/api/upgrade/plans", { name: "label" })).json;
  await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", current: "4.20.14", target: "4.22.22", contentScope: "platform" });
  await api("POST", `/api/upgrade/plans/${p.id}/solve`, {});
  const plan = (await api("POST", `/api/upgrade/plans/${p.id}/stages`, {})).json.plan;
  const pre = (await api("POST", `/api/upgrade/plans/${plan.id}/sequence/preview`, { mode: "mirrorToDisk", stageIds: [plan.stages[0].id] })).json;
  const start = await api("POST", `/api/upgrade/plans/${plan.id}/sequence`, { mode: "mirrorToDisk", stageIds: [plan.stages[0].id], rhPullSecret: SECRET, previewToken: pre.token });
  assert.equal(start.status, 202, JSON.stringify(start.json));
  assert.equal((await settle(start.json.jobId)).status, "completed");
  return (await api("GET", "/api/upgrade")).json.plans.find((x) => x.id === plan.id);
};

describe("SIMULATED MIRROR comes from the binary's own identity", () => {
  test("the QA stand-in: the plan says so before running and the stage output after", async () => {
    process.env.OC_MIRROR_BIN = stub("oc-mirror-stand-in", "4.22.0-QA-STAND-IN");
    const plan = await runPlatformOnly();
    assert.equal(plan.simulatedMirror, true);
    assert.equal(plan.stageViews[0].output?.simulated, true);
  });
  test("a normal binary: no label anywhere", async () => {
    process.env.OC_MIRROR_BIN = stub("oc-mirror-normal", "4.22.0-202611190000.p2.g7860a5e.assembly.stream.el9-7860a5e");
    const plan = await runPlatformOnly();
    assert.equal(plan.simulatedMirror, undefined);
    assert.equal(plan.stageViews[0].output?.simulated, false);
    assert.equal(plan.stageViews[0].receivedSimulated, false);
  });
});
