/**
 * v2.3.0 minimalist redesign P02–P04 — ONE offline transfer per Upgrade plan.
 *
 * Connected side: "Prepare offline transfer" assembles one self-describing folder (README-FIRST.txt,
 * manifest.json, SHA256SUMS, plan/, stages/<n>-<release>/) from each stage's existing Mirroring transfer
 * set. Archives are hard-linked (never moved); excluded stages are named with the reason.
 * Disconnected side: "Receive offline transfer" checks the whole chain (missing, changed, traversal,
 * links), opens the plan read-only, receives each stage, and resumes on a second run.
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
const SECRET = JSON.stringify({ auths: { "registry.redhat.io": { auth: Buffer.from("u:offline-canary-7a2e").toString("base64") } } });
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");

let server;
let baseUrl;
let stubDir;
const originalBin = process.env.OC_MIRROR_BIN;
const api = async (method, url, body) => {
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  try { json = await res.json(); } catch { json = null; }
  return { status: res.status, json };
};
const settle = async (id, ms = 30000) => {
  const deadline = Date.now() + ms;
  for (;;) {
    const j = (await api("GET", `/api/jobs/${id}`)).json;
    if (j && !["queued", "running"].includes(j.status)) return j;
    if (Date.now() > deadline) throw new Error(`job ${id} did not settle`);
    await new Promise((r) => setTimeout(r, 40));
  }
};

before(async () => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-offline-stub-"));
  const p = path.join(stubDir, "oc-mirror");
  // A miniature oc-mirror: a real tar with a working-dir and the pinned config (catalogs pinned to a digest, as the
  // real oc-mirror pins them), as Prepare transfer expects.
  fs.writeFileSync(p, `#!${process.execPath}
const fs = require("fs"); const path = require("path"); const { spawnSync } = require("child_process");
const args = process.argv.slice(2);
if (args.includes("version")) { console.log(JSON.stringify({ clientVersion: { gitVersion: "4.22.0-stub-offline", gitCommit: "0" } })); }
else {
  const cfg = args[args.indexOf("--config") + 1];
  const dest = args.find((a) => a.startsWith("file://") && args[args.indexOf(a) - 1] !== "--workspace" && args[args.indexOf(a) - 1] !== "--from");
  if (dest && !args.includes("--dry-run")) {
    const dir = dest.slice(7); fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir)) if (/^mirror_.*\\.tar$/.test(f)) fs.unlinkSync(path.join(dir, f));
    const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "stub-wd-"));
    fs.mkdirSync(path.join(tmp, "working-dir"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "working-dir", "isc_pinned_2026-11-20T00:00:00Z.yaml"), fs.readFileSync(cfg, "utf8").replace(/^(\\s*-?\\s*catalog:\\s*)(\\S+?):([\\w][\\w.-]*)\\s*$/gm, (m, lead, repo) => lead + repo + "@sha256:" + "b".repeat(64)));
    fs.writeFileSync(path.join(tmp, "working-dir", "content.txt"), "layer " + Math.random());
    spawnSync("tar", ["-cf", path.join(dir, "mirror_000001.tar"), "-C", tmp, "working-dir"]);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
`);
  fs.chmodSync(p, 0o755);
  process.env.OC_MIRROR_BIN = p;
  ({ server, baseUrl } = await createTestServer(app));
});
after(async () => {
  await resetMirroringForTests();
  await resetUpgradeForTests();
  await closeTestServer(server);
  if (originalBin === undefined) delete process.env.OC_MIRROR_BIN; else process.env.OC_MIRROR_BIN = originalBin;
  fs.rmSync(stubDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await resetMirroringForTests();
  await resetUpgradeForTests();
  for (const ch of ["stable-4.22", "stable-4.21", "stable-4.20"]) {
    assert.equal((await api("POST", "/api/upgrade/graph/import", { channel: ch, arch: "amd64", origin: "snapshot", text: fixtureText(`${ch}-amd64`) })).status, 200);
  }
});

const stagedPlan = async () => {
  const p = (await api("POST", "/api/upgrade/plans", { name: "offline" })).json;
  await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", current: "4.20.14", target: "4.22.22" });
  assert.equal((await api("POST", `/api/upgrade/plans/${p.id}/solve`, {})).status, 200);
  const staged = await api("POST", `/api/upgrade/plans/${p.id}/stages`, {});
  assert.equal(staged.status, 200, JSON.stringify(staged.json));
  return staged.json.plan;
};
const mirrorToDisk = async (plan, stageIds) => {
  const body = { mode: "mirrorToDisk", ...(stageIds ? { stageIds } : {}) };
  const preview = (await api("POST", `/api/upgrade/plans/${plan.id}/sequence/preview`, body)).json;
  const start = await api("POST", `/api/upgrade/plans/${plan.id}/sequence`, { ...body, rhPullSecret: SECRET, previewToken: preview.token });
  assert.equal(start.status, 202, JSON.stringify(start.json));
  const seq = await settle(start.json.jobId);
  assert.equal(seq.status, "completed", seq.message);
};
const prepareTransfer = async (plan, body = {}) => {
  const r = await api("POST", `/api/upgrade/plans/${plan.id}/offline-transfer`, body);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const job = await settle(r.json.jobId, 60000);
  return { job, meta: getJobMetadata(r.json.jobId) };
};
/** Copy the folder as an operator would onto media (hard links become ordinary files). */
const carry = (rootDir) => {
  const dst = path.join(DATA_DIR, "offline-media", `${crypto.randomBytes(3).toString("hex")}`, path.basename(rootDir));
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(rootDir, dst, { recursive: true });
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else fs.chmodSync(f, 0o644); } };
  walk(dst);
  return dst;
};
const receive = async (dir) => {
  const r = await api("POST", "/api/upgrade/offline-transfer/receive", { dir });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const job = await settle(r.json.jobId, 60000);
  return { job, meta: getJobMetadata(r.json.jobId) };
};
const receivedPlans = async () => (await api("GET", "/api/upgrade")).json.plans.filter((p) => p.kind === "received");

describe("Prepare offline transfer (connected side)", () => {
  test("nothing mirrored: refused with each stage's reason", async () => {
    const plan = await stagedPlan();
    const scope = (await api("GET", `/api/upgrade/plans/${plan.id}/offline-transfer`)).json;
    assert.equal(scope.complete, false);
    assert.ok(scope.stages.every((s) => s.status === "excluded" && /Not mirrored to disk/.test(s.reason)));
    const r = await api("POST", `/api/upgrade/plans/${plan.id}/offline-transfer`, {});
    assert.equal(r.status, 409);
    assert.equal(r.json.code, "NOTHING_TO_CARRY");
  });

  test("one folder: README-FIRST, manifest, checksums, plan/ and every stage's set; archives hard-linked, never moved", async () => {
    const plan = await stagedPlan();
    await mirrorToDisk(plan);
    const scope = (await api("GET", `/api/upgrade/plans/${plan.id}/offline-transfer`)).json;
    assert.equal(scope.complete, true);
    assert.ok(scope.stages.every((s) => s.status === "included" && s.prepared === false), "stage transfers are prepared by the one action");
    const { job, meta } = await prepareTransfer(plan);
    assert.equal(job.status, "completed", job.message);
    const root = meta.rootDir;
    assert.match(path.basename(root), /^oaa-upgrade-u-[A-Za-z0-9_-]+-\d{8}T\d{6}Z$/);
    for (const f of ["README-FIRST.txt", "manifest.json", "SHA256SUMS", "plan/oaa-upgrade-package.json", "plan/SHA256SUMS"]) assert.ok(fs.existsSync(path.join(root, f)), f);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
    assert.equal(manifest.schema, "oaa.upgrade.transfer/v1");
    assert.equal(manifest.complete, true);
    assert.deepEqual(manifest.stages.map((s) => s.folder), ["1-4.20.44", "2-4.21.40", "3-4.22.22"]);
    const readme = fs.readFileSync(path.join(root, "README-FIRST.txt"), "utf8");
    assert.match(readme, /COMPLETE: all 3 stages/);
    assert.match(readme, /sha256sum -c SHA256SUMS/);
    assert.match(readme, /do not prove who made them/, "never implies signing");
    // P01: the plan's own README tells the same story (no stale "receive in Mirroring, then import the plan").
    const planReadme = fs.readFileSync(path.join(root, "plan", "README.txt"), "utf8");
    assert.match(planReadme, /does NOT contain the mirrored content/);
    assert.match(planReadme, /Receive offline transfer/);
    assert.doesNotMatch(planReadme, /Mirroring > Receive transfer/);
    // Root checksums cover every non-archive file and are correct.
    const lines = fs.readFileSync(path.join(root, "SHA256SUMS"), "utf8").trim().split("\n");
    for (const l of lines) { const [sum, rel] = l.split("  "); assert.equal(sha256(fs.readFileSync(path.join(root, rel))), sum, rel); }
    assert.ok(lines.every((l) => !/mirror_\d+\.tar/.test(l)), "archives are covered by each stage's own SHA256SUMS");
    // Each archive is a hard link to the stage's transfer set (same inode); the original is still there.
    const profiles = (await api("GET", "/api/mirroring")).json.profiles;
    for (const s of manifest.stages) {
      const archive = path.join(root, "stages", s.folder, s.archives[0].file);
      const stageProfile = profiles.find((p) => p.id === plan.stages.find((x) => x.id === s.id).profileId);
      const original = path.join(stageProfile.transfers.at(-1).transferDir, s.archives[0].file);
      assert.ok(fs.existsSync(original), "the original archive is untouched");
      assert.equal(fs.statSync(archive).ino, fs.statSync(original).ino, "hard link, no extra space");
      assert.equal(sha256(fs.readFileSync(archive)), s.archives[0].sha256);
    }
    const after = (await api("GET", `/api/upgrade/plans/${plan.id}/offline-transfer`)).json;
    assert.equal(after.last.rootDir, root);
    assert.ok(after.stages.every((s) => s.prepared));
  });

  test("owner Quick Start P0: only allowlisted files (no workspace, cache, logs or credentials); stays verifiable after the stage is mirrored again", async () => {
    const plan = await stagedPlan();
    await mirrorToDisk(plan);
    const { meta } = await prepareTransfer(plan);
    const root = meta.rootDir;
    const { isAllowedTransferPath } = await import("../src/upgradeTransfer.js");
    const files = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else files.push(path.relative(root, f)); } };
    walk(root);
    for (const rel of files) assert.ok(rel === "SHA256SUMS" || isAllowedTransferPath(rel) || /^stages\/\d+-\d+\.\d+\.\d+\/mirror_\d{6}\.tar$/.test(rel), `unexpected file in the transfer: ${rel}`);
    assert.equal(files.some((f) => /workspace|cache|\.log$|auth|kubeconfig|pull-secret/i.test(f)), false);
    const all = files.filter((f) => !f.endsWith(".tar")).map((f) => fs.readFileSync(path.join(root, f), "utf8")).join("\n");
    assert.equal(all.includes("offline-canary-7a2e"), false, "the pull secret never reaches the folder");
    assert.equal(all.includes(Buffer.from("u:offline-canary-7a2e").toString("base64")), false);
    const sums = () => fs.readFileSync(path.join(root, "SHA256SUMS"), "utf8").trim().split("\n").map((l) => l.split("  "));
    const verify = () => { for (const [sum, rel] of sums()) assert.equal(sha256(fs.readFileSync(path.join(root, rel))), sum, rel); const m = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8")); for (const st of m.stages) for (const a of st.archives) assert.equal(sha256(fs.readFileSync(path.join(root, "stages", st.folder, a.file))), a.sha256, `${st.folder}/${a.file}`); };
    verify();
    // Mirror every stage again and prepare again: the earlier folder's hard-linked archives and copied metadata are unchanged.
    await mirrorToDisk(plan);
    const again = await prepareTransfer(plan);
    assert.notEqual(again.meta.rootDir, root, "a new folder, never the old one rewritten");
    verify();
  });

  test("a stage not mirrored is named as missing; the folder is marked INCOMPLETE", async () => {
    const plan = await stagedPlan();
    await mirrorToDisk(plan, ["s1"]);
    const { job, meta } = await prepareTransfer(plan);
    assert.equal(job.status, "completed_with_warnings");
    assert.match(job.message, /INCOMPLETE \(1 of 3 stages\)/);
    const manifest = JSON.parse(fs.readFileSync(path.join(meta.rootDir, "manifest.json"), "utf8"));
    assert.deepEqual(manifest.stages.map((s) => s.status), ["included", "excluded", "excluded"]);
    assert.match(manifest.stages[1].nextAction, /Mirror this stage/);
    assert.match(fs.readFileSync(path.join(meta.rootDir, "README-FIRST.txt"), "utf8"), /2\. 4\.21\.40: NOT INCLUDED/);
  });
});

describe("Receive offline transfer (disconnected side)", () => {
  const prepared = async () => {
    const plan = await stagedPlan();
    await mirrorToDisk(plan);
    const { meta } = await prepareTransfer(plan);
    return { plan, root: meta.rootDir };
  };

  test("checks everything, opens the plan read-only and receives every stage; a second run resumes without duplicates", async () => {
    const { root } = await prepared();
    const media = carry(root);
    const first = await receive(media);
    assert.equal(first.job.status, "completed", first.job.message);
    assert.deepEqual(first.meta.stages.map((s) => s.status), ["received", "received", "received"]);
    const recv = await receivedPlans();
    assert.equal(recv.length, 1);
    assert.equal(first.meta.receivedPlanId, recv[0].id);
    const again = await receive(media);
    assert.equal(again.job.status, "completed", again.job.message);
    assert.deepEqual(again.meta.stages.map((s) => s.status), ["already-received", "already-received", "already-received"]);
    assert.match(again.job.message, /already received; it is reused/);
    assert.equal((await receivedPlans()).length, 1, "no duplicate plan");
  });

  test("a changed file is refused and nothing is received", async () => {
    const { root } = await prepared();
    const media = carry(root);
    // The instruction files are named per update method (v2.3.0 restructure; earlier builds wrote cli.md).
    fs.appendFileSync(path.join(media, "plan", "instructions", "without-osus.md"), "\ntampered\n");
    const r = await receive(media);
    assert.equal(r.job.status, "failed");
    assert.match(r.job.message, /Changed since it was prepared: plan\/instructions\/without-osus\.md.*nothing was received/);
    assert.equal((await receivedPlans()).length, 0);
  });

  test("a changed archive fails that stage's verified receive", async () => {
    const { root } = await prepared();
    const media = carry(root);
    const tar = path.join(media, "stages", "2-4.21.40", "mirror_000001.tar");
    fs.appendFileSync(tar, "x");
    const r = await receive(media);
    assert.equal(r.job.status, "failed");
    assert.deepEqual(r.meta.stages.map((s) => s.status), ["received", "failed", "received"]);
    assert.match(r.job.message, /receive again to retry only those/);
  });

  test("a missing file is named", async () => {
    const { root } = await prepared();
    const media = carry(root);
    fs.rmSync(path.join(media, "stages", "3-4.22.22", "oaa-transfer", "README-TRANSFER.txt"));
    const r = await receive(media);
    assert.equal(r.job.status, "failed");
    assert.match(r.job.message, /Missing: stages\/3-4\.22\.22\/oaa-transfer\/README-TRANSFER\.txt/);
    assert.equal((await receivedPlans()).length, 0);
  });

  test("a path outside the transfer in SHA256SUMS is refused before anything is read", async () => {
    const { root } = await prepared();
    const media = carry(root);
    fs.appendFileSync(path.join(media, "SHA256SUMS"), `${"0".repeat(64)}  ../../etc/passwd\n`);
    const r = await receive(media);
    assert.equal(r.job.status, "failed");
    assert.match(r.job.message, /not part of an Architect transfer/);
  });

  test("a symlink in place of a file is refused", async () => {
    const { root } = await prepared();
    const media = carry(root);
    const target = path.join(media, "manifest.json");
    const real = path.join(path.dirname(media), "manifest-real.json");
    fs.renameSync(target, real);
    fs.symlinkSync(real, target);
    const r = await receive(media);
    assert.equal(r.job.status, "failed");
    assert.match(r.job.message, /not a regular file/);
  });

  test("media mounted outside the data directory is accepted (any readable folder, owner 2026-11-20); system folders are not", async () => {
    const { root } = await prepared();
    const elsewhere = fs.mkdtempSync("/var/tmp/oaa-offline-media-");
    const media = path.join(elsewhere, path.basename(root));
    fs.cpSync(root, media, { recursive: true });
    const r = await receive(media);
    assert.equal(r.job.status, "completed", r.job.message);
    const sys = await api("POST", "/api/upgrade/offline-transfer/receive", { dir: "/etc" });
    assert.equal(sys.status, 400);
    assert.match(sys.json.error, /System folders/);
    fs.rmSync(elsewhere, { recursive: true, force: true });
  });

  test("a folder that is not an Architect transfer is refused up front", async () => {
    const dir = path.join(DATA_DIR, "offline-media", "not-a-transfer");
    fs.mkdirSync(dir, { recursive: true });
    const r = await api("POST", "/api/upgrade/offline-transfer/receive", { dir });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, "NOT_A_TRANSFER");
    assert.equal((await api("POST", "/api/upgrade/offline-transfer/receive", { dir, extra: 1 })).status, 400, "strict body");
  });
});

/**
 * Owner QA delta (2026-12-01) D02/D04, reproduced on the owner's received plan at 1b9e35c: the received plan showed
 * "0 operators selected" while its YAML carried 18, and its update instructions lost every product rule (ODF named 12
 * times on the connected side, 0 times after receipt) because both read the received stage profiles' empty editable
 * selection. Both now read the verified received configuration.
 */
describe("a received plan keeps its operators (owner QA delta D02/D04)", () => {
  test("counts and per-operator update guidance come from the received configuration, identical to the connected plan", async () => {
    const plan = await stagedPlan();
    await api("POST", `/api/upgrade/plans/${plan.id}`, { contentScope: "operators" });
    const profiles = Object.fromEntries((await api("GET", "/api/mirroring")).json.profiles.map((p) => [p.id, p]));
    for (const st of plan.stages) {
      const img = `registry.redhat.io/redhat/redhat-operator-index:v${st.minor}`;
      const p = profiles[st.profileId];
      const r = await api("POST", `/api/mirroring/profiles/${st.profileId}`, { content: { ...p.content, operators: true }, operators: { selected: [{ id: `${img}::odf-operator`, name: "odf-operator", catalog: "redhat", catalogImage: img, defaultChannel: `stable-${st.minor}` }] } });
      assert.equal(r.status, 200, JSON.stringify(r.json));
    }
    await mirrorToDisk(plan);
    const { meta } = await prepareTransfer(plan);
    const connectedIns = (await api("GET", `/api/upgrade/plans/${plan.id}/instructions`)).json;
    const media = carry(meta.rootDir);
    // Act as a separate disconnected server: one server playing both sides would attach the transfer to its own
    // planned profiles. The plan record and its profile records go; the carried folder is all that remains.
    assert.equal((await api("DELETE", `/api/upgrade/plans/${plan.id}?removeStageProfiles=true`)).status, 200);
    const got = await receive(media);
    assert.equal(got.job.status, "completed", `${got.job.message} ${JSON.stringify(got.meta.stages)}`);
    const rp = (await receivedPlans())[0];
    assert.ok(rp, "received plan");
    for (const v of rp.stageViews) {
      assert.equal(v.operatorsSelected, 1, `stage ${v.id} counts the received operator: ${JSON.stringify(v.receivedContent)}`);
      assert.deepEqual(v.receivedContent.operators.map((o) => [o.name, o.channels[0]]), [["odf-operator", `stable-${v.minor}`]]);
      assert.equal(v.receivedContent.source, "received-transfer");
    }
    const receivedIns = (await api("GET", `/api/upgrade/plans/${rp.id}/instructions`)).json;
    const ruleSteps = (ins) => JSON.stringify(ins).match(/OpenShift Data Foundation/g)?.length || 0;
    assert.ok(ruleSteps(connectedIns) > 0, "the connected plan has ODF guidance");
    assert.equal(ruleSteps(receivedIns), ruleSteps(connectedIns), "the guidance survives the transfer");
  });
});
