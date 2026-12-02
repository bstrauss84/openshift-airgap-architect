/**
 * v2.3.0: the update instructions separate the update-service BACKEND (a locally configured OpenShift
 * Update Service, or none) from the INTERFACE used to perform each update (web console or command line).
 * Red Hat's disconnected update documentation (4.20–4.22, identical in all three): with a local OSUS
 * "you can update by using the connected web console or CLI instructions"; without it, each update names
 * the release image by digest (--allow-explicit-upgrade --to-image) after its signature ConfigMap is
 * applied. Research note: oaa-investigations/v230/final/research/update-methods.md.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildInstructions } from "../src/upgradeInstructions.js";
import { UPDATE_METHODS, normalizeUpdateMethod, normalizePlan } from "../src/upgradeState.js";
import { instructionsMarkdown, INSTRUCTION_FILES } from "../src/upgradePackage.js";
import { isAllowedTransferPath } from "../src/upgradeTransfer.js";

const digest = (c) => `quay.io/openshift-release-dev/ocp-release@sha256:${c.repeat(64)}`;
const plan = {
  current: "4.20.8", target: "4.22.22", arch: "amd64", currentChannel: "stable-4.20", strategy: "standard",
  stages: [{ id: "s1", release: "4.20.46" }, { id: "s2", release: "4.21.42" }, { id: "s3", release: "4.22.22" }],
  path: {
    path: ["4.20.8", "4.20.46", "4.21.42", "4.22.22"],
    hops: [
      { from: "4.20.8", to: "4.20.46", channel: "stable-4.20", kind: "z-stream", payload: digest("a") },
      { from: "4.20.46", to: "4.21.42", channel: "stable-4.21", kind: "minor", payload: digest("b") },
      { from: "4.21.42", to: "4.22.22", channel: "stable-4.22", kind: "minor", payload: digest("c") }
    ]
  }
};
const ctx = { readiness: { checks: [], summary: {} }, registry: "mirror.example.invalid:8443/ocp", operators: ["odf-operator"] };
const ins = buildInstructions(plan, ctx);
const KEYS = ["osus-console", "osus-cli", "no-osus"];
const allSteps = (m) => [...m.setup, ...m.before, ...m.hops.flatMap((h) => h.steps), ...m.after];
const cmds = (steps) => steps.flatMap((s) => (s.commands || []).map((c) => c.text));

describe("update methods: update service backend vs the interface that performs the update", () => {
  test("three methods, web console with the update service first; each carries a label and a description", () => {
    assert.deepEqual(Object.keys(ins.methods), KEYS);
    assert.deepEqual(UPDATE_METHODS, KEYS);
    assert.match(ins.methods["osus-console"].label, /^Web console \(with your OpenShift Update Service\)$/);
    assert.match(ins.methods["osus-cli"].label, /^Command line \(with your OpenShift Update Service\)$/);
    assert.match(ins.methods["no-osus"].label, /^Without OpenShift Update Service \(advanced\)$/);
    for (const k of KEYS) {
      assert.equal(ins.methods[k].method, k);
      assert.ok(ins.methods[k].description && ins.methods[k].description.length > 40, `${k} has a description`);
    }
    assert.equal(ins.methods["osus-console"].recommended, true);
    assert.equal(ins.methods["osus-cli"].recommended, false);
    assert.equal(ins.methods["no-osus"].recommended, false);
    assert.equal(ins.methods["osus-console"].osus, true);
    assert.equal(ins.methods["osus-cli"].osus, true);
    assert.equal(ins.methods["no-osus"].osus, false);
  });

  test("the two update-service methods share ONE update-service setup, identical step for step", () => {
    const a = ins.methods["osus-console"].setup;
    const b = ins.methods["osus-cli"].setup;
    assert.deepEqual(a, b);
    const titles = a.map((s) => s.title);
    for (const t of [/registry trusted/, /pull from your mirror registry/, /Install the OpenShift Update Service Operator/, /graph data/, /Create the UpdateService/, /Point the cluster at the update service/]) {
      assert.ok(titles.some((x) => t.test(x)), `${t} in the shared setup: ${titles.join(" | ")}`);
    }
    assert.ok(cmds(a).some((c) => /updateservice-registry=/.test(c)), "registry CA under updateservice-registry");
    assert.ok(cmds(a).some((c) => /oc patch clusterversion version .*upstream/.test(c)), "CVO upstream patch");
  });

  test("console and command line differ only in how each update is performed and verified", () => {
    const con = ins.methods["osus-console"];
    const cli = ins.methods["osus-cli"];
    for (const [i, hop] of con.hops.entries()) {
      const conUpdate = hop.steps.find((s) => s.title === `Update to ${hop.to}`);
      const cliUpdate = cli.hops[i].steps.find((s) => s.title === `Update to ${hop.to}`);
      assert.equal(conUpdate.kind, "console");
      assert.match(conUpdate.body, /Administration → Cluster Settings/);
      assert.ok(!conUpdate.commands?.length, "the console update has no CLI command");
      assert.deepEqual(cliUpdate.commands.map((c) => c.text), [`oc adm upgrade recommend --version ${hop.to}`, `oc adm upgrade --to=${hop.to}`]);
    }
    // No --to-image in either update-service method: the cluster takes the update the service recommends.
    for (const k of ["osus-console", "osus-cli"]) assert.ok(!cmds(allSteps(ins.methods[k])).some((c) => /--to-image|--allow-explicit-upgrade/.test(c)), k);
  });

  test("without the update service: no update-service setup, signature ConfigMaps first, digest release images", () => {
    const m = ins.methods["no-osus"];
    const setupText = JSON.stringify(m.setup);
    assert.doesNotMatch(setupText, /UpdateService|updateservice-registry|cincinnati|upstream/);
    const sig = m.setup.find((s) => /release signature ConfigMap/.test(s.title));
    assert.ok(sig, "signature ConfigMap step");
    assert.deepEqual(sig.commands.map((c) => c.text), plan.stages.map((s) => `oc apply -f <stage-${s.id.slice(1)} cluster-resources>/signature-configmap.json`));
    for (const [i, hop] of m.hops.entries()) {
      const up = hop.steps.find((s) => s.title === `Update to ${hop.to} by digest`);
      assert.ok(up, hop.steps.map((s) => s.title).join(" | "));
      const start = up.commands.find((c) => c.label === "Start the update").text;
      assert.equal(start, `oc adm upgrade --allow-explicit-upgrade --to-image mirror.example.invalid:8443/ocp/openshift/release-images@sha256:${"abc"[i].repeat(64)}`);
      assert.doesNotMatch(start, /:\d+\.\d+\.\d+/, "never a tag");
      const content = hop.steps[0];
      assert.match(content.commands[0].text, /! -name updateService\.yaml/, "the UpdateService resource is not applied without its operator");
    }
  });

  test("every hop of every method: content (IDMS/ITMS/catalog/signatures), update, confirmation, Operators before/after in order", () => {
    for (const k of KEYS) {
      const m = ins.methods[k];
      assert.equal(m.hops.length, 3);
      for (const hop of m.hops) {
        const t = hop.steps.map((s) => s.title);
        const content = t.indexOf(`Make the ${hop.to} content available to the cluster`);
        assert.equal(content, 0, `${k} ${hop.to}: ${t.join(" | ")}`);
        assert.match(hop.steps[0].body, /ImageDigestMirrorSet \/ ImageTagMirrorSet.*CatalogSource.*release signature ConfigMap/);
        const update = t.findIndex((x) => x.startsWith(`Update to ${hop.to}`));
        const confirm = t.indexOf(`Confirm ${hop.to} finished before going on`);
        assert.ok(update > content && confirm > update, `${k} ${hop.to} order`);
        if (hop.kind === "minor") {
          const minor = hop.to.split(".").slice(0, 2).join(".");
          const before = t.indexOf(`Operators before updating to ${minor}`);
          const after = t.indexOf(`Operators after updating to ${minor}`);
          assert.ok(before > content && before < update, `${k} ${hop.to}: Operators before precede the update`);
          assert.ok(after > confirm, `${k} ${hop.to}: Operators after follow the confirmation`);
          assert.ok(hop.steps[before].operatorRules?.items?.some((it) => it.packages.includes("odf-operator")), `${k} ${hop.to}: ODF rule before`);
        } else {
          assert.ok(!t.some((x) => /^Operators (before|after)/.test(x)), `${k} ${hop.to}: z-stream has no operator steps`);
        }
      }
    }
  });

  test("operator steps are identical across the three methods (content and order unchanged)", () => {
    const ops = (k) => ins.methods[k].hops.map((h) => h.steps.filter((s) => /^Operators (before|after)/.test(s.title)));
    assert.deepEqual(ops("osus-console"), ops("osus-cli"));
    assert.deepEqual(ops("osus-console"), ops("no-osus"));
  });

  test("channel changes: the update-service methods change the channel at each minor; the console in the console", () => {
    const cli = ins.methods["osus-cli"].hops.flatMap((h) => h.steps).filter((s) => /^Change the channel/.test(s.title)).map((s) => s.commands[0].text);
    assert.deepEqual(cli, ["oc adm upgrade channel stable-4.21", "oc adm upgrade channel stable-4.22"]);
    const con = ins.methods["osus-console"].hops.flatMap((h) => h.steps).filter((s) => /^Set the channel/.test(s.title)).map((s) => s.body);
    assert.equal(con.length, 2);
    for (const b of con) assert.match(b, /Administration → Cluster Settings → Details → Channel/);
  });

  test("nothing anywhere bypasses recommendations or known risks", () => {
    const cond = { ...plan, path: { ...plan.path, conditional: true, hops: plan.path.hops.map((h, i) => (i === 2 ? { ...h, conditional: true, risks: [{ name: "SomeRisk", message: "m" }] } : h)) } };
    for (const p of [plan, cond]) {
      const out = buildInstructions(p, ctx);
      for (const k of KEYS) {
        for (const c of cmds(allSteps(out.methods[k]))) assert.doesNotMatch(c, /--force|--allow-not-recommended|--allow-upgrade-with-warnings|oc adm upgrade accept|--to-latest/, `${k}: ${c}`);
      }
    }
  });

  test("a conditional hop keeps its safety handling in every method: no executable update command", () => {
    const cond = { ...plan, path: { ...plan.path, hops: plan.path.hops.map((h, i) => (i === 2 ? { ...h, conditional: true, risks: [{ name: "SomeRisk", message: "m" }] } : h)) } };
    const out = buildInstructions(cond, ctx);
    for (const k of KEYS) {
      const hop = out.methods[k].hops[2];
      assert.equal(hop.conditional, true);
      assert.ok(hop.steps.some((s) => s.kind === "risk"));
      assert.ok(!cmds(hop.steps).some((c) => /^oc adm upgrade (--to|--allow-explicit)/.test(c)), `${k}: no update command`);
      assert.ok(hop.steps.some((s) => /^Operators after updating to 4\.22/.test(s.title)), `${k}: operators after still present`);
    }
    assert.ok(cmds(out.methods["osus-cli"].hops[2].steps).includes("oc adm upgrade recommend --version 4.22.22"));
  });

  test("old stored keys map to the new ones (documented): osus → web console with OSUS, web → same, cli → without OSUS", () => {
    assert.equal(normalizeUpdateMethod("osus"), "osus-console");
    assert.equal(normalizeUpdateMethod("web"), "osus-console");
    assert.equal(normalizeUpdateMethod("cli"), "no-osus");
    for (const k of KEYS) assert.equal(normalizeUpdateMethod(k), k);
    assert.equal(normalizeUpdateMethod(undefined), "osus-console");
    assert.equal(normalizeUpdateMethod("nonsense"), "osus-console");
    assert.equal(normalizePlan({ id: "u-abcdefgh12", method: "cli" }).method, "no-osus");
    assert.equal(normalizePlan({ id: "u-abcdefgh12", method: "osus" }).method, "osus-console");
    assert.equal(normalizePlan({ id: "u-abcdefgh12" }).method, "osus-console");
  });

  test("the transferred files: one per method, titled with the method's label; old names still received", () => {
    assert.deepEqual(INSTRUCTION_FILES, { "osus-console": "web-console-osus.md", "osus-cli": "command-line-osus.md", "no-osus": "without-osus.md" });
    for (const k of KEYS) {
      const md = instructionsMarkdown(ins, k);
      assert.ok(md.startsWith(`# ${ins.methods[k].label}: 4.20.8 → 4.20.46 → 4.21.42 → 4.22.22`), md.slice(0, 120));
      assert.ok(md.includes(ins.methods[k].description));
      assert.ok(isAllowedTransferPath(`plan/instructions/${INSTRUCTION_FILES[k]}`));
    }
    // Transfers prepared by an earlier build still pass the receive-side path check.
    for (const old of ["osus", "cli", "web"]) assert.ok(isAllowedTransferPath(`plan/instructions/${old}.md`));
    assert.ok(!isAllowedTransferPath("plan/instructions/other.md"));
  });
});

/**
 * Without-OSUS channel finding (closed 2026-12-02). Red Hat's 4.20–4.22 procedure "Updating a cluster in a disconnected
 * environment without the OpenShift Update Service" (modules/update-restricted.adoc, identical on all three branches)
 * has no channel step: prerequisites (mirrored release, signature ConfigMap, sha256 digest, oc, paused
 * MachineHealthChecks) then `oc adm upgrade --allow-explicit-upgrade --to-image <registry>/<repo>@<digest>`.
 * `--allow-explicit-channel` (shipped oc 4.22.0 682969f) only relaxes `oc adm upgrade channel` when the channel is not
 * in the cluster's acceptable list — it is not part of that procedure. Architect correctly generated no channel step,
 * but labelled each update "(channel stable-4.y)", which invites an unnecessary `oc adm upgrade channel`; and the
 * explicit-upgrade step did not say that it skips the cluster's own recommendation check.
 */
describe("without OSUS: no channel change, and the explicit-upgrade protection is stated", () => {
  const m = ins.methods["no-osus"];
  const md = instructionsMarkdown(ins, "no-osus");
  test("no channel command anywhere, matching Red Hat's procedure", () => {
    assert.ok(!allSteps(m).some((s) => (s.commands || []).some((c) => /oc adm upgrade channel|allow-explicit-channel/.test(c.text))));
  });
  test("the transferred file never labels an update with a channel to set; it says no change is needed", () => {
    assert.doesNotMatch(md, /^## Step .*\(channel stable-4\.\d+\)/m); // (Operator rules legitimately name Operator channels.)
    assert.match(md, /## Step 2: 4\.20\.46 → 4\.21\.42 \(route channel stable-4\.21; not set on the cluster without OSUS\)/);
  });
  test("each digest update says it skips the cluster's own recommendation check and is generated only for recommended updates", () => {
    for (const h of m.hops) {
      const s = h.steps.find((x) => /by digest$/.test(x.title));
      assert.match(s.body, /--allow-explicit-upgrade means the cluster skips its own check of whether this update is recommended/);
      assert.match(s.body, /only for updates Red Hat's update graph recommends on this route, never for a conditional update/);
      assert.match(s.commands.at(-1).text, /^oc adm upgrade --allow-explicit-upgrade --to-image mirror\.example\.invalid:8443\/ocp\/openshift\/release-images@sha256:[0-9a-f]{64}$/);
    }
  });
  test("the update-service methods keep their channel label and channel command (unchanged)", () => {
    assert.match(instructionsMarkdown(ins, "osus-cli"), /## Step 2: 4\.20\.46 → 4\.21\.42 \(channel stable-4\.21\)/);
    assert.ok(allSteps(ins.methods["osus-cli"]).some((s) => (s.commands || []).some((c) => c.text === "oc adm upgrade channel stable-4.21")));
  });
});
