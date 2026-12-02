/**
 * v2.3.0 owner QA correction (2026-12-01): ONE effective operator selection per Upgrade stage.
 *
 * Reproduced from the owner's plan: ocs-tls-profiles is published only in the 4.22 catalog. It was added for the route
 * from stage 3 while the 4.20 catalog had no usable scan (the first 4.20 scan failed), so stage 1 received it with stage
 * 3's channel `stable-4.22` and its ImageSetConfiguration asked the 4.20 catalog for a package it does not publish. The
 * old "Leave it out of that stage" decision only covered stages WITHOUT an entry, so it could never remove this one.
 *
 * Now each stage's content is derived from the route selection against that stage's own verified catalog, and every
 * surface (preview, run input + pinned config, stage status, offline transfer) generates from it. Unknown catalogs are
 * never a reason to leave anything out, and a channel from another minor is never written as a guess.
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
import { db } from "../src/db.js";
import { getJobMetadata } from "../src/utils.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";
import { resetMirroringForTests, resetUpgradeForTests } from "./helpers/resetWorkflowsForTests.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureText = (name) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(here, "fixtures", "upgrade-graph", `${name}.json`), "utf8")).body);
const SECRET = JSON.stringify({ auths: { "registry.redhat.io": { auth: Buffer.from("u:effective-selection-canary").toString("base64") } } });
let server; let baseUrl; let stubDir; const originalBin = process.env.OC_MIRROR_BIN;
const api = async (method, url, body) => {
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text };
};
const settle = async (id) => { for (let i = 0; i < 1500; i++) { const j = (await api("GET", `/api/jobs/${id}`)).json; if (j && !["queued", "running"].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 40)); } throw new Error("not settled"); };
const MINORS = ["4.20", "4.21", "4.22"];
const IMG = (m) => `registry.redhat.io/redhat/redhat-operator-index:v${m}`;
const clearScans = () => {
  db.prepare(`DELETE FROM operator_results WHERE version IN (${MINORS.map(() => "?").join(",")})`).run(...MINORS);
  db.prepare(`DELETE FROM operator_package_details WHERE catalog_image IN (${MINORS.map(() => "?").join(",")})`).run(...MINORS.map(IMG));
};
const seed = (minor, results, catalog = "redhat") => db.prepare("INSERT INTO operator_results (version, catalog, results_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(version, catalog) DO UPDATE SET results_json = excluded.results_json, updated_at = excluded.updated_at").run(minor, catalog, JSON.stringify(results), Date.now());
const seedListing = (minor, name, defaultChannel, channels) => db.prepare("INSERT INTO operator_package_details (catalog_image, package, details_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(catalog_image, package) DO UPDATE SET details_json = excluded.details_json, updated_at = excluded.updated_at").run(IMG(minor), name, JSON.stringify({ listing: { name, defaultChannel, channels: channels.map((c) => ({ name: c, head: `${name}.v1` })) }, checkedAt: Date.now() }), Date.now());

// The real catalogs (owner's scans, 2026-12-01): ocs-tls-profiles only in 4.22; ODF's default is stable-4.y in each.
const CAT = {
  "4.20": [{ name: "odf-operator", defaultChannel: "stable-4.20" }, { name: "rhods-prometheus-operator", defaultChannel: "beta" }, { name: "web-terminal", defaultChannel: "fast" }],
  "4.21": [{ name: "odf-operator", defaultChannel: "stable-4.21" }, { name: "rhods-prometheus-operator", defaultChannel: "beta" }, { name: "web-terminal", defaultChannel: "fast" }],
  "4.22": [{ name: "odf-operator", defaultChannel: "stable-4.22" }, { name: "ocs-tls-profiles", defaultChannel: "stable-4.22" }, { name: "volsync-product", defaultChannel: "stable" }, { name: "web-terminal", defaultChannel: "fast" }]
};

before(async () => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-effective-sel-"));
  const p = path.join(stubDir, "oc-mirror");
  // Records the exact --config it was given as the archive's pinned config, with each catalog pinned to a digest (as
  // the real oc-mirror pins it).
  fs.writeFileSync(p, `#!${process.execPath}
const fs = require("fs"); const path = require("path"); const { spawnSync } = require("child_process");
const args = process.argv.slice(2);
if (args.includes("version")) { console.log(JSON.stringify({ clientVersion: { gitVersion: "4.22.0-stub-effective", gitCommit: "0" } })); }
else { const cfg = args[args.indexOf("--config") + 1]; const dest = args.find((a) => a.startsWith("file://") && args[args.indexOf(a) - 1] !== "--workspace" && args[args.indexOf(a) - 1] !== "--from");
  if (dest && !args.includes("--dry-run")) { const dir = dest.slice(7); fs.mkdirSync(dir, { recursive: true }); const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "s-")); fs.mkdirSync(path.join(tmp, "working-dir")); fs.writeFileSync(path.join(tmp, "working-dir", "isc_pinned_x.yaml"), fs.readFileSync(cfg, "utf8").replace(/^(\\s*-?\\s*catalog:\\s*)(\\S+?):([\\w][\\w.-]*)\\s*$/gm, (m, lead, repo) => lead + repo + "@sha256:" + "a".repeat(64))); spawnSync("tar", ["-cf", path.join(dir, "mirror_000001.tar"), "-C", tmp, "working-dir"]); fs.rmSync(tmp, { recursive: true, force: true }); } }
`);
  fs.chmodSync(p, 0o755);
  process.env.OC_MIRROR_BIN = p;
  ({ server, baseUrl } = await createTestServer(app));
  for (const ch of ["stable-4.22", "stable-4.21", "stable-4.20"]) assert.equal((await api("POST", "/api/upgrade/graph/import", { channel: ch, arch: "amd64", origin: "snapshot", text: fixtureText(`${ch}-amd64`) })).status, 200);
});
after(async () => { clearScans(); await resetMirroringForTests(); await resetUpgradeForTests(); await closeTestServer(server); if (originalBin === undefined) delete process.env.OC_MIRROR_BIN; else process.env.OC_MIRROR_BIN = originalBin; fs.rmSync(stubDir, { recursive: true, force: true }); });
beforeEach(async () => { clearScans(); await resetMirroringForTests(); await resetUpgradeForTests(); });

const stagedPlan = async () => {
  const p = (await api("POST", "/api/upgrade/plans", { name: "effective" })).json;
  await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", currentChannel: "stable-4.20", current: "4.20.14", target: "4.22.22", contentScope: "operators" });
  assert.equal((await api("POST", `/api/upgrade/plans/${p.id}/solve`, {})).status, 200);
  const plan = (await api("POST", `/api/upgrade/plans/${p.id}/stages`, {})).json.plan;
  return plan;
};
const profiles = async () => Object.fromEntries((await api("GET", "/api/mirroring")).json.profiles.map((p) => [p.id, p]));
const selectIn = async (stage, ops) => {
  const p = (await profiles())[stage.profileId];
  const sel = ops.map(([name, ch, extra = {}]) => ({ id: `${IMG(stage.minor)}::${name}`, name, catalog: "redhat", catalogImage: IMG(stage.minor), defaultChannel: ch, ...extra }));
  const r = await api("POST", `/api/mirroring/profiles/${stage.profileId}`, { content: { ...p.content, operators: true }, operators: { selected: [...p.operators.selected, ...sel] } });
  assert.equal(r.status, 200, r.text);
};
const addRoute = (plan, fromStageId, names) => api("POST", `/api/upgrade/plans/${plan.id}/route-operators`, { fromStageId, add: names.map((name) => ({ name, catalog: "redhat" })) });
const preview = (stage) => api("POST", `/api/mirroring/profiles/${stage.profileId}/preview`, {});
const views = async () => (await api("GET", "/api/upgrade")).json.plans[0].stageViews;
/** The operator packages (and their channels) an ImageSetConfiguration asks for. */
const packagesIn = (yaml) => {
  const out = {};
  const re = /- name: ([a-z0-9-]+)\n\s+channels:\n\s+- name: ([A-Za-z0-9._-]+)/g;
  let m; while ((m = re.exec(yaml))) out[m[1]] = m[2];
  return out;
};
const statusIn = (view, name) => view.operatorSelection?.entries?.find((e) => e.name === name)?.status;

describe("the owner's reproduction: a 4.22-only package copied into the 4.20 stage while 4.20 was unscanned", () => {
  test("stage 1 asks for nothing it cannot have; stage 3 keeps it; the route selection is kept; no decision click", async () => {
    const plan = await stagedPlan();
    const [s1, s2, s3] = plan.stages;
    assert.deepEqual([s1.minor, s2.minor, s3.minor], ["4.20", "4.21", "4.22"]);
    seed("4.21", CAT["4.21"]); seed("4.22", CAT["4.22"]); // 4.20: the scan failed, nothing usable
    await selectIn(s3, [["ocs-tls-profiles", "stable-4.22"]]);
    const r = await addRoute(plan, s3.id, ["ocs-tls-profiles"]);
    assert.equal(r.status, 200, r.text);
    const p1 = (await profiles())[s1.profileId];
    const entry = p1.operators.selected.find((o) => o.name === "ocs-tls-profiles");
    assert.equal(entry?.defaultChannel, "stable-4.22", "the owner's state reproduced: stage 1 holds stage 3's channel");

    // 4.20 unknown: never left out on unknown data, never written as a guess — the stage waits for the scan.
    let v = await views();
    assert.equal(statusIn(v[0], "ocs-tls-profiles"), "catalog-unknown");
    assert.ok(v[0].configBlockers?.some((b) => b.code === "STAGE_CATALOG_UNKNOWN"), JSON.stringify(v[0].configBlockers));
    assert.notEqual((await preview(s1)).status, 200, "no YAML with a guessed 4.22 channel for the 4.20 catalog");

    // The 4.20 rescan completes (real catalog: no ocs-tls-profiles).
    seed("4.20", CAT["4.20"]);
    v = await views();
    assert.equal(statusIn(v[0], "ocs-tls-profiles"), "package-missing");
    assert.deepEqual(v[0].operatorSelection.excluded, ["ocs-tls-profiles"]);
    const y1 = await preview(s1);
    assert.equal(y1.status, 200, y1.text);
    assert.doesNotMatch(y1.json.imagesetConfig, /ocs-tls-profiles/, "stage 1's YAML no longer asks the 4.20 catalog for it");
    assert.match(y1.json.imagesetConfig, /platform:/);
    assert.ok(y1.json.stageSelection.excluded.includes("ocs-tls-profiles"));
    const y3 = await preview(s3);
    assert.deepEqual(packagesIn(y3.json.imagesetConfig), { "ocs-tls-profiles": "stable-4.22" });
    // Route selection kept (not deleted globally).
    assert.ok((await profiles())[s1.profileId].operators.selected.some((o) => o.name === "ocs-tls-profiles"));
  });
});

describe("RC-1: a route operator never added to a stage (its catalog lacked it) is named for the YAML drawer note", () => {
  test("notAdded names it only where a usable scan proves it absent; an unscanned stage stays unknown", async () => {
    const plan = await stagedPlan();
    const [s1, s2, s3] = plan.stages;
    seed("4.20", CAT["4.20"]); seed("4.22", CAT["4.22"]); // 4.21: never scanned
    await selectIn(s3, [["ocs-tls-profiles", "stable-4.22"]]);
    const r = await addRoute(plan, s3.id, ["ocs-tls-profiles"]);
    assert.equal(r.status, 200, r.text);
    const p1 = (await profiles())[s1.profileId];
    if (p1.operators.selected.some((o) => o.name === "ocs-tls-profiles")) {
      // Defensive: the route copy may skip a stage whose verified catalog lacks the package (the RC-1 case);
      // if it added it, this test's premise does not hold and the held-entry path (excluded) covers it instead.
      assert.fail("premise: route copy is expected to skip a stage whose scanned catalog lacks the package");
    }
    const v = await views();
    assert.deepEqual(v[0].operatorSelection.excluded, [], "stage 1 never held it");
    assert.deepEqual(v[0].operatorSelection.notAdded, ["ocs-tls-profiles"], "the 4.20 scan proves it absent");
    assert.doesNotMatch((await preview(s1)).json.imagesetConfig || "", /ocs-tls-profiles/);
    const p2 = (await profiles())[s2.profileId];
    if (!p2.operators.selected.some((o) => o.name === "ocs-tls-profiles")) {
      assert.deepEqual(v[1].operatorSelection?.notAdded || [], [], "4.21 unscanned: unknown, never named as left out");
    }
    assert.deepEqual(v[2].operatorSelection.notAdded, [], "stage 3 holds it");
  });
});

describe("one effective selection per stage", () => {
  test("a package in all three minors gets each stage's own stable-4.y default, even when copied before the target was scanned", async () => {
    const plan = await stagedPlan();
    const [s1, s2, s3] = plan.stages;
    seed("4.20", CAT["4.20"]);
    await selectIn(s1, [["odf-operator", "stable-4.20"]]);
    await addRoute(plan, s1.id, ["odf-operator"]); // 4.21 and 4.22 unscanned: copied with stable-4.20
    let v = await views();
    assert.equal(statusIn(v[1], "odf-operator"), "catalog-unknown");
    assert.ok(v[1].configBlockers?.some((b) => b.code === "STAGE_CATALOG_UNKNOWN"));
    seed("4.21", CAT["4.21"]); seed("4.22", CAT["4.22"]);
    v = await views();
    assert.equal(statusIn(v[1], "odf-operator"), "catalog-default");
    assert.deepEqual(packagesIn((await preview(s1)).json.imagesetConfig), { "odf-operator": "stable-4.20" });
    assert.deepEqual(packagesIn((await preview(s2)).json.imagesetConfig), { "odf-operator": "stable-4.21" });
    assert.deepEqual(packagesIn((await preview(s3)).json.imagesetConfig), { "odf-operator": "stable-4.22" });
  });

  test("a package missing from the final minor and a dependency only in 4.22 are each left out where unpublished; the rest is untouched", async () => {
    const plan = await stagedPlan();
    const [s1, s2, s3] = plan.stages;
    for (const m of MINORS) seed(m, CAT[m]);
    await selectIn(s1, [["rhods-prometheus-operator", "beta"], ["web-terminal", "fast"]]);
    await addRoute(plan, s1.id, ["rhods-prometheus-operator", "web-terminal"]);
    await selectIn(s3, [["volsync-product", "stable"]]);
    await addRoute(plan, s3.id, ["volsync-product"]);
    // An entry written directly (an older saved plan, before this correction) for a package 4.22 does not publish.
    const p3 = (await profiles())[s3.profileId];
    if (!p3.operators.selected.some((o) => o.name === "rhods-prometheus-operator")) await selectIn(s3, [["rhods-prometheus-operator", "beta", { sources: ["upgrade:copied-from-s1"] }]]);
    assert.deepEqual(packagesIn((await preview(s1)).json.imagesetConfig), { "rhods-prometheus-operator": "beta", "web-terminal": "fast" });
    assert.deepEqual(packagesIn((await preview(s2)).json.imagesetConfig), { "rhods-prometheus-operator": "beta", "web-terminal": "fast" });
    assert.deepEqual(packagesIn((await preview(s3)).json.imagesetConfig), { "volsync-product": "stable", "web-terminal": "fast" });
    const v = await views();
    assert.equal(statusIn(v[2], "rhods-prometheus-operator"), "package-missing");
  });

  test("a missing channel with the package present is reported and blocks — never excluded, never guessed; a verified stage override is kept", async () => {
    const plan = await stagedPlan();
    const [s1, s2] = plan.stages;
    for (const m of MINORS) seed(m, CAT[m]);
    seedListing("4.21", "web-terminal", "fast", ["fast", "candidate"]);
    await selectIn(s2, [["web-terminal", "nightly"]]); // chosen directly in this stage, not in the 4.21 listing
    let v = await views();
    assert.equal(statusIn(v[1], "web-terminal"), "channel-missing");
    assert.ok(v[1].configBlockers?.some((b) => b.code === "STAGE_CHANNEL_MISSING" && /nightly/.test(b.message)));
    assert.notEqual((await preview(s2)).status, 200);
    // A deliberate stage override that the catalog lists is kept exactly.
    const p = (await profiles())[s2.profileId];
    await api("POST", `/api/mirroring/profiles/${s2.profileId}`, { operators: { selected: p.operators.selected.map((o) => (o.name === "web-terminal" ? { ...o, defaultChannel: "candidate" } : o)) } });
    v = await views();
    assert.equal(statusIn(v[1], "web-terminal"), "available");
    assert.deepEqual(packagesIn((await preview(s2)).json.imagesetConfig), { "web-terminal": "candidate" });
    assert.equal(statusIn(v[0], "web-terminal"), undefined, "stage 1 untouched");
  });

  test("an empty (failed) catalog listing is unknown, not 'not in catalog'", async () => {
    const plan = await stagedPlan();
    const [s1] = plan.stages;
    seed("4.20", []); // a scan that listed nothing is never evidence
    await selectIn(s1, [["web-terminal", "fast"]]);
    const v = await views();
    assert.equal(statusIn(v[0], "web-terminal"), "catalog-unknown");
    assert.deepEqual(v[0].operatorSelection.excluded, []);
    assert.deepEqual(packagesIn((await preview(s1)).json.imagesetConfig), { "web-terminal": "fast" }, "a directly chosen entry is kept as chosen");
  });

  test("preview = run input = pinned config = offline transfer; a rescan that changes the selection makes the old archive stale and excluded", async () => {
    const plan = await stagedPlan();
    const [s1, s2, s3] = plan.stages;
    // 4.20 as first (wrongly) recorded WITH the package, to produce an archive, then the corrected rescan.
    seed("4.20", [...CAT["4.20"], { name: "ocs-tls-profiles", defaultChannel: "stable-4.20" }]); seed("4.21", CAT["4.21"]); seed("4.22", CAT["4.22"]);
    await selectIn(s3, [["ocs-tls-profiles", "stable-4.22"], ["odf-operator", "stable-4.22"]]);
    await addRoute(plan, s3.id, ["ocs-tls-profiles", "odf-operator"]);
    const pre = (await api("POST", `/api/upgrade/plans/${plan.id}/sequence/preview`, { mode: "mirrorToDisk" })).json;
    const start = await api("POST", `/api/upgrade/plans/${plan.id}/sequence`, { mode: "mirrorToDisk", rhPullSecret: SECRET, previewToken: pre.token });
    assert.equal(start.status, 202, start.text);
    assert.equal((await settle(start.json.jobId)).status, "completed");

    seed("4.20", CAT["4.20"]); // the real 4.20 catalog
    let v = await views();
    assert.equal(v[0].content.state, "content-changed", "the stage 1 archive was made from a selection that changed");
    assert.notEqual(v[2].content.state, "content-changed", "stage 3's content did not change");
    const y1 = (await preview(s1)).json.imagesetConfig;
    assert.deepEqual(packagesIn(y1), { "odf-operator": "stable-4.20" });

    // Mirror again: the run input and its pinned config are the corrected preview, byte for byte.
    const pre2 = (await api("POST", `/api/upgrade/plans/${plan.id}/sequence/preview`, { mode: "mirrorToDisk", stageIds: [s1.id] })).json;
    const run2 = await api("POST", `/api/upgrade/plans/${plan.id}/sequence`, { mode: "mirrorToDisk", stageIds: [s1.id], rhPullSecret: SECRET, previewToken: pre2.token });
    assert.equal(run2.status, 202, run2.text);
    const seqJob = await settle(run2.json.jobId);
    assert.equal(seqJob.status, "completed", seqJob.message);
    const runId = (getJobMetadata(run2.json.jobId).stages || []).find((s) => s.stageId === s1.id)?.jobId;
    assert.ok(runId, JSON.stringify(getJobMetadata(run2.json.jobId)));
    const meta = getJobMetadata(runId);
    assert.equal(fs.readFileSync(meta.configPath, "utf8"), y1, "the oc-mirror run input is the preview");
    const tar = meta.archiveSet.files.map((f) => path.join(meta.archiveSet.dir, f.file))[0];
    const { execFileSync } = await import("node:child_process");
    const pinned = execFileSync("tar", ["-xOf", tar, "working-dir/isc_pinned_x.yaml"], { encoding: "utf8" });
    assert.equal(pinned.replace(/@sha256:a{64}/g, ":v4.20"), y1, "the pinned config in the archive is the preview (catalog pinned to a digest)");
    v = await views();
    assert.equal(v[0].content.state === "content-changed", false);

    const prep = await api("POST", `/api/upgrade/plans/${plan.id}/offline-transfer`, {});
    const done = await settle(prep.json.jobId);
    assert.equal(done.status, "completed", `${done.message} ${JSON.stringify(getJobMetadata(prep.json.jobId))} ${done.output || ""}`);
    const root = getJobMetadata(prep.json.jobId).rootDir;
    const stageDir = (n) => fs.readdirSync(path.join(root, "stages")).find((d) => d.startsWith(`${n}-`));
    assert.equal(fs.readFileSync(path.join(root, "stages", stageDir(1), "oaa-transfer", "imageset-config.yaml"), "utf8"), y1, "the transfer carries the corrected stage 1 YAML");
    const y3 = (await preview(s3)).json.imagesetConfig;
    assert.equal(fs.readFileSync(path.join(root, "stages", stageDir(3), "oaa-transfer", "imageset-config.yaml"), "utf8"), y3);
    assert.deepEqual(packagesIn(y3), { "odf-operator": "stable-4.22", "ocs-tls-profiles": "stable-4.22" });
    // Stage 2 was mirrored once with the earlier (still current) selection and is carried as is.
    assert.ok(stageDir(2));
    void s2;
  });
});

describe("the stage row counts what the stage mirrors", () => {
  test("an automatically excluded operator is not counted", async () => {
    const plan = await stagedPlan();
    const [s1, , s3] = plan.stages;
    for (const m of MINORS) seed(m, CAT[m]);
    await selectIn(s1, [["odf-operator", "stable-4.20"]]);
    await selectIn(s3, [["ocs-tls-profiles", "stable-4.22"]]);
    await selectIn(s1, [["ocs-tls-profiles", "stable-4.22", { sources: ["upgrade:copied-from-s3"] }]]); // the owner's saved state
    const v = await views();
    assert.equal(v[0].operatorsSelected, 1);
    assert.deepEqual(v[0].operatorSelection.excluded, ["ocs-tls-profiles"]);
  });
});
