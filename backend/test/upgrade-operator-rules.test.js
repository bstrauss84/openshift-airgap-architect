/**
 * Owner Quick Start P0 (2026-11-30): what each chosen operator needs around each platform update, from VERIFIED rules
 * only (research: operator-update-rules.md). Not "update everything every hop", not "only the target matters", and
 * unknown stays unknown.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { operatorGuidanceForHop, GENERIC_OPERATOR_RULE } from "../src/upgradeOperatorRules.js";
import { buildInstructions } from "../src/upgradeInstructions.js";

const h1 = { from: "4.20.46", to: "4.21.42", kind: "minor" };
const h2 = { from: "4.21.42", to: "4.22.22", kind: "minor" };
const by = (list, product) => list.find((x) => x.product === product);

describe("per-operator guidance", () => {
  test("ODF on 4.20 → 4.21 → 4.22: no pre-update before 4.21; must be on 4.21 before 4.22; update after each hop", () => {
    const chosen = ["odf-operator", "ocs-operator", "odf-dependencies"];
    const a = operatorGuidanceForHop(h1, { isLastMinorHop: false, chosen });
    assert.match(by(a.before, "OpenShift Data Foundation").action, /must be on 4\.20 \(channel stable-4\.20\)/);
    const after1 = by(a.after, "OpenShift Data Foundation");
    assert.equal(after1.need, "required");
    assert.match(after1.action, /update to 4\.21 \(channel stable-4\.21\) after the platform update/);
    assert.match(after1.reason, /ODF 4\.20 does not allow OpenShift 4\.22/);
    const b = operatorGuidanceForHop(h2, { isLastMinorHop: true, chosen });
    assert.match(by(b.before, "OpenShift Data Foundation").action, /must be on 4\.21/);
    assert.equal(by(b.after, "OpenShift Data Foundation").need, "recommended", "after the last hop ODF 4.21 is still allowed on 4.22");
    assert.deepEqual(by(b.before, "OpenShift Data Foundation").packages, chosen);
  });

  test("Virtualization: required at the intermediate minor and NOT enforced by OLM (said plainly)", () => {
    const a = operatorGuidanceForHop(h2, { isLastMinorHop: true, chosen: ["kubevirt-hyperconverged"] });
    assert.match(by(a.before, "OpenShift Virtualization").reason, /OLM will NOT stop you/);
    assert.match(by(a.after, "OpenShift Virtualization").reason, /widen this stage's version range \(minVersion\)/);
  });

  test("Logging 6.5+/ACM 2.16+: no change needed; moving to 6.7 / 5.0 is optional", () => {
    const a = operatorGuidanceForHop(h1, { isLastMinorHop: false, chosen: ["cluster-logging", "advanced-cluster-management"] });
    assert.equal(by(a.before, "Logging (cluster-logging, Loki)").need, "unnecessary");
    assert.equal(by(a.after, "Advanced Cluster Management / multicluster engine").need, "optional");
  });

  test("operators without a verified rule stay unknown; z-stream hops change nothing", () => {
    const a = operatorGuidanceForHop(h1, { isLastMinorHop: false, chosen: ["web-terminal", "odf-operator"] });
    assert.deepEqual(a.unknown, ["web-terminal"]);
    assert.deepEqual(operatorGuidanceForHop({ from: "4.20.8", to: "4.20.46", kind: "z-stream" }, { chosen: ["odf-operator"] }), { before: [], after: [], unknown: [] });
    assert.match(GENERIC_OPERATOR_RULE, /does not mean it is supported/);
    assert.match(GENERIC_OPERATOR_RULE, /Mirroring content does not update any installed operator/);
    assert.match(GENERIC_OPERATOR_RULE, /operator-lifecycle-manager/);
  });

  test("the instructions carry 'Operators before' and 'Operators after' steps for the chosen operators", () => {
    const plan = {
      current: "4.20.46", target: "4.22.22", arch: "amd64", currentChannel: "stable-4.20", strategy: "standard", method: "osus", mirror: { registryUrl: "mirror.example.com:8443/ocp" },
      path: { path: ["4.20.46", "4.21.42", "4.22.22"], hops: [{ ...h1, channel: "stable-4.21", risks: [], payload: null }, { ...h2, channel: "stable-4.22", risks: [], payload: null }] },
      stages: [{ id: "s1", release: "4.21.42", minor: "4.21" }, { id: "s2", release: "4.22.22", minor: "4.22" }]
    };
    const out = buildInstructions(plan, { readiness: { checks: [], summary: {} }, operators: ["odf-operator", "web-terminal"] });
    assert.equal(out.ok !== false, true, JSON.stringify(out).slice(0, 300));
    const hop0 = out.methods["osus-cli"].hops[0];
    const before = hop0.steps.find((s) => /^Operators before updating to 4\.21/.test(s.title));
    const after = hop0.steps.find((s) => /^Operators after updating to 4\.21/.test(s.title));
    assert.ok(before && after, hop0.steps.map((s) => s.title).join(" | "));
    assert.deepEqual(before.operatorRules.unknown, ["web-terminal"]);
    assert.equal(after.operatorRules.items[0].need, "required");
    assert.ok(hop0.steps.indexOf(after) > hop0.steps.findIndex((s) => /^Confirm 4\.21\.42 finished/.test(s.title)), "after comes after the platform update is confirmed");
  });

  test("a conditional final update still carries 'Operators after' (found in the browser verification)", () => {
    const plan = {
      current: "4.20.46", target: "4.22.22", arch: "amd64", currentChannel: "stable-4.20", strategy: "standard", method: "osus", mirror: { registryUrl: "m.example.com/ocp" },
      path: { path: ["4.20.46", "4.21.42", "4.22.22"], conditional: true, hops: [{ ...h1, channel: "stable-4.21", risks: [], payload: null }, { ...h2, channel: "stable-4.22", conditional: true, risks: [{ name: "SomeRisk", message: "m", ruleTypes: ["PromQL"] }], payload: null }] },
      stages: [{ id: "s1", release: "4.21.42", minor: "4.21" }, { id: "s2", release: "4.22.22", minor: "4.22" }]
    };
    const out = buildInstructions(plan, { readiness: { checks: [], summary: {} }, operators: ["odf-operator"] });
    const hop1 = out.methods["osus-cli"].hops[1];
    const after = hop1.steps.find((s) => /^Operators after updating to 4\.22/.test(s.title));
    assert.ok(after, hop1.steps.map((s) => s.title).join(" | "));
    assert.equal(after.operatorRules.items[0].need, "recommended");
  });
});
