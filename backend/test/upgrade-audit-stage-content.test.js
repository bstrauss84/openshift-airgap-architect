/**
 * v2.3.0 owner audit (item 9): verify that each stage's mirrored content really is the stage's
 * current content, and that every Upgrade surface agrees with what a run would do.
 *
 * Found on the owner's QA data: stage 1 (4.20.46) was mirrored eight minutes after it was
 * created, before any operators were chosen, so its 21 GB archive held the platform only. The 18
 * operators were added later, yet the stage kept counting as "mirrored". Separately, a stage with
 * "Additional images" switched on and no image was refused by the run path ("Add at least one
 * additional image") while the artifacts list and Handoff package still called its file VALIDATED.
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
import { createJob, updateJob, updateJobMetadata, getState, setState } from "../src/utils.js";
import { stageContentStatus, summarizeConfigChange } from "../src/upgradeStages.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";
import { resetMirroringForTests, resetUpgradeForTests } from "./helpers/resetWorkflowsForTests.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureText = (name) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(here, "fixtures", "upgrade-graph", `${name}.json`), "utf8")).body);

const PLATFORM_ONLY = `apiVersion: mirror.openshift.io/v2alpha1
kind: ImageSetConfiguration
mirror:
  platform:
    channels:
      - name: stable-4.20
        minVersion: 4.20.46
        maxVersion: 4.20.46
    architectures:
      - amd64
    graph: true
`;
const WITH_OPERATORS = `${PLATFORM_ONLY}  operators:
    - catalog: registry.redhat.io/redhat/redhat-operator-index:v4.20
      packages:
        - name: odf-operator
          channels:
            - name: stable-4.20
        - name: kiali-ossm
          channels:
            - name: stable
`;

describe("summarizeConfigChange (pure)", () => {
  test("names every operator the mirrored configuration lacks; the platform is unchanged", () => {
    const c = summarizeConfigChange(PLATFORM_ONLY, WITH_OPERATORS);
    assert.equal(c.platformChanged, false);
    assert.equal(c.operatorsMirrored, 0);
    assert.equal(c.operatorsNow, 2);
    assert.deepEqual(c.notMirrored.sort(), ["kiali-ossm", "odf-operator"]);
    assert.deepEqual(c.noLongerSelected, []);
  });
  test("reports channel changes and removals, and returns null for unreadable input", () => {
    const changed = WITH_OPERATORS.replace("- name: stable-4.20\n        - name: kiali", "- name: stable-4.20\n        - name: kiali").replace("name: stable\n", "name: fast\n");
    const c = summarizeConfigChange(WITH_OPERATORS, changed);
    assert.deepEqual(c.channelChanged, ["kiali-ossm"]);
    assert.deepEqual(summarizeConfigChange(WITH_OPERATORS, PLATFORM_ONLY).noLongerSelected.sort(), ["kiali-ossm", "odf-operator"]);
    assert.equal(summarizeConfigChange("{{{", WITH_OPERATORS), null);
  });
});

describe("stageContentStatus: content from a different configuration is not the stage's content", () => {
  const profile = { id: "p1", transfers: [], received: [] };
  const job = (sha, extra = {}) => ({ id: "j1", type: "oc-mirror-run", status: "completed", meta: { mode: "mirrorToDisk", dryRun: false, finishedAt: 100, archiveDir: "/x/archives", plan: { configSha256: sha }, ...extra } });
  test("same configuration → mirrored to disk", () => {
    assert.equal(stageContentStatus({ profile, jobs: [job("aaa")], current: { sha256: "aaa" } }).state, "mirrored-to-disk");
  });
  test("different configuration → content-changed, naming the run and the archive", () => {
    const s = stageContentStatus({ profile, jobs: [job("aaa")], current: { sha256: "bbb" } });
    assert.equal(s.state, "content-changed");
    assert.equal(s.contentChanged.jobId, "j1");
    assert.equal(s.contentChanged.archiveDir, "/x/archives");
    assert.equal(s.contentChanged.mirroredConfigSha256, "aaa");
    assert.equal(s.contentChanged.currentConfigSha256, "bbb");
  });
  test("no current configuration (received plan, or not generatable) → evidence only, as before", () => {
    assert.equal(stageContentStatus({ profile, jobs: [job("aaa")], current: null }).state, "mirrored-to-disk");
  });
  test("a running job is still reported as running", () => {
    const running = { id: "j2", type: "oc-mirror-run", status: "running", meta: { mode: "mirrorToDisk", dryRun: false } };
    assert.equal(stageContentStatus({ profile, jobs: [job("aaa"), running], current: { sha256: "bbb" } }).state, "running");
  });
  test("a dry run never counts as content", () => {
    assert.equal(stageContentStatus({ profile, jobs: [job("aaa", { dryRun: true })], current: { sha256: "bbb" } }).state, "planned");
  });
});

let server;
let baseUrl;
let stubDir;
const originalBin = process.env.OC_MIRROR_BIN;
const api = async (method, url, body) => {
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text };
};

before(async () => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-audit-stub-"));
  const p = path.join(stubDir, "oc-mirror");
  fs.writeFileSync(p, `#!${process.execPath}\nif (process.argv.includes("version")) console.log(JSON.stringify({ clientVersion: { gitVersion: "4.22.0-stub-audit", gitCommit: "0" } }));\n`);
  fs.chmodSync(p, 0o755);
  process.env.OC_MIRROR_BIN = p;
  ({ server, baseUrl } = await createTestServer(app));
  for (const ch of ["stable-4.22", "stable-4.21", "stable-4.20"]) {
    assert.equal((await api("POST", "/api/upgrade/graph/import", { channel: ch, arch: "amd64", origin: "snapshot", text: fixtureText(`${ch}-amd64`) })).status, 200);
  }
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
});

const stagedPlan = async () => {
  const p = (await api("POST", "/api/upgrade/plans", { name: "audit" })).json;
  await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", current: "4.20.14", target: "4.22.22" });
  assert.equal((await api("POST", `/api/upgrade/plans/${p.id}/solve`, {})).status, 200);
  const staged = await api("POST", `/api/upgrade/plans/${p.id}/stages`, {});
  assert.equal(staged.status, 200, JSON.stringify(staged.json));
  return staged.json.plan;
};
const profileOf = async (id) => (await api("GET", "/api/mirroring")).json.profiles.find((p) => p.id === id);
const planView = async (planId) => (await api("GET", "/api/upgrade")).json.plans.find((p) => p.id === planId);

/** Record a completed mirror-to-disk run of `configYaml` for a profile, exactly as a real run records it. */
const recordRun = (profileId, configYaml) => {
  const dir = path.join(process.env.DATA_DIR || "/data", "oc-mirror", "profiles", profileId, "plans", `plan-audit-${Date.now()}`);
  fs.mkdirSync(dir, { recursive: true });
  const configPath = path.join(dir, "imageset-config.yaml");
  fs.writeFileSync(configPath, configYaml);
  const id = createJob("oc-mirror-run", "audit fixture run");
  updateJobMetadata(id, {
    mode: "mirrorToDisk", dryRun: false, profileId, configPath, finishedAt: Date.now(),
    archiveDir: path.join(process.env.DATA_DIR || "/data", "oc-mirror", "profiles", profileId, "archives"),
    plan: { configSha256: (require_sha(configYaml)) }
  });
  updateJob(id, { status: "completed" });
  const state = getState();
  const prof = state.mirroring.profiles[profileId];
  state.mirroring.profiles[profileId] = { ...prof, history: [...(prof.history || []), id] };
  setState(state);
  return id;
};
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
const require_sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

describe("owner audit: a stage that changed after mirroring is never shown as mirrored", () => {
  test("platform-only archive, operators added afterwards → content-changed, listing what the archive lacks", async () => {
    const plan = await stagedPlan();
    const s1 = plan.stages[0];
    const before = await profileOf(s1.profileId);
    // Mirror the stage while it holds the platform only — the configuration a run would generate now.
    const pv = await api("POST", `/api/mirroring/profiles/${s1.profileId}/preview`, {});
    assert.equal(pv.status, 200, pv.text);
    recordRun(s1.profileId, pv.json.imagesetConfig);
    assert.equal((await planView(plan.id)).stageViews[0].content.state, "mirrored-to-disk", "unchanged stage: its archive is its content");

    // Then the owner adds operators to the stage.
    const minor = s1.minor;
    const img = `registry.redhat.io/redhat/redhat-operator-index:v${minor}`;
    const sel = [{ id: `${img}::kiali-ossm`, name: "kiali-ossm", catalog: "redhat", catalogImage: img, defaultChannel: "stable" }];
    assert.equal((await api("POST", `/api/mirroring/profiles/${s1.profileId}`, { content: { ...before.content, operators: true }, operators: { selected: sel } })).status, 200);

    const v = (await planView(plan.id)).stageViews[0];
    assert.equal(v.content.state, "content-changed");
    assert.deepEqual(v.content.contentChanged.change.notMirrored, ["kiali-ossm"]);
    assert.equal(v.content.contentChanged.change.platformChanged, false);
    const readiness = (await api("GET", `/api/upgrade/plans/${plan.id}/readiness`)).json;
    const c = (readiness.checks || []).find((x) => x.id === `content-${s1.id}`);
    assert.equal(c.state, "PENDING");
    assert.match(c.detail || c.message || JSON.stringify(c), /changed after it was mirrored/);
  });
});

describe("owner audit: the stale archive is still detected while the stage is blocked", () => {
  test("operators added AND an empty Additional images section (the owner's stage 1) → content-changed against the draft", async () => {
    const plan = await stagedPlan();
    const s1 = plan.stages[0];
    const before = await profileOf(s1.profileId);
    const pv = await api("POST", `/api/mirroring/profiles/${s1.profileId}/preview`, {});
    recordRun(s1.profileId, pv.json.imagesetConfig);
    const img = `registry.redhat.io/redhat/redhat-operator-index:v${s1.minor}`;
    const sel = [{ id: `${img}::kiali-ossm`, name: "kiali-ossm", catalog: "redhat", catalogImage: img, defaultChannel: "stable" }];
    assert.equal((await api("POST", `/api/mirroring/profiles/${s1.profileId}`, { content: { ...before.content, operators: true, additionalImages: true }, operators: { selected: sel } })).status, 200);
    const v = (await planView(plan.id)).stageViews[0];
    assert.ok(v.configBlockers?.length, "the stage is blocked");
    assert.equal(v.content.state, "content-changed");
    assert.equal(v.content.contentChanged.comparedWithDraft, true);
    assert.deepEqual(v.content.contentChanged.change.notMirrored, ["kiali-ossm"]);
  });
});

describe("owner audit: artifacts and the Handoff package use the same gate as a run", () => {
  test("Additional images on with no image: NOT_READY everywhere, with the run's own reason", async () => {
    const plan = await stagedPlan();
    const s2 = plan.stages[1];
    const p = await profileOf(s2.profileId);
    assert.equal((await api("POST", `/api/mirroring/profiles/${s2.profileId}`, { content: { ...p.content, additionalImages: true } })).status, 200);

    const pv = await api("POST", `/api/mirroring/profiles/${s2.profileId}/preview`, {});
    assert.equal(pv.status, 400, "the run path refuses it");
    const art = (await api("GET", `/api/upgrade/plans/${plan.id}/artifacts`)).json.files.find((f) => f.stageId === s2.id);
    assert.equal(art.label, "NOT_READY");
    assert.match(art.description, /Add at least one additional image/);
    assert.equal(art.content, "");
    const pkg = (await api("GET", `/api/upgrade/plans/${plan.id}/package.json`)).json;
    assert.equal(pkg.content.stages[1].imagesetConfig, null, "the package never carries a file a run would refuse");
    const view = (await planView(plan.id)).stageViews[1];
    assert.ok(view.configBlockers?.some((b) => /additional image/i.test(b.message)), JSON.stringify(view.configBlockers));
    // The zip says which stage file is missing and why, and carries the read-only collector (walkthrough K5.2).
    const zip = await fetch(`${baseUrl}/api/upgrade/plans/${plan.id}/package.zip`);
    assert.equal(zip.status, 200);
    const bytes = Buffer.from(await zip.arrayBuffer());
    const zipFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "oaa-audit-zip-")), "p.zip");
    fs.writeFileSync(zipFile, bytes);
    const names = execFileSync("unzip", ["-Z1", zipFile], { encoding: "utf8" }).split("\n").filter(Boolean).map((n) => n.replace(/^oaa-upgrade-[^/]+\//, ""));
    assert.ok(names.includes("stages/NOT_READY.txt"), names.join(","));
    assert.ok(names.includes("readiness/oaa-readiness-collector.sh"), names.join(","));
    assert.equal(names.some((n) => n.startsWith(`stages/stage-2-`)), false, "the refused stage file is left out");

    // Switching the empty section off makes the stage ready again, and every surface agrees byte for byte.
    assert.equal((await api("POST", `/api/mirroring/profiles/${s2.profileId}`, { content: { ...p.content, additionalImages: false } })).status, 200);
    const ok = await api("POST", `/api/mirroring/profiles/${s2.profileId}/preview`, {});
    assert.equal(ok.status, 200);
    const art2 = (await api("GET", `/api/upgrade/plans/${plan.id}/artifacts`)).json.files.find((f) => f.stageId === s2.id);
    assert.equal(art2.label, "VALIDATED");
    assert.equal(art2.content, ok.json.imagesetConfig);
    assert.equal((await planView(plan.id)).stageViews[1].configBlockers, null);
  });
});
