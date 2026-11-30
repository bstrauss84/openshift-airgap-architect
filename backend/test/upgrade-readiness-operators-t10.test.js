/**
 * v2.3.0 T10 / R03 — platform ClusterOperators vs OLM-installed Operators, and synthetic evidence.
 *
 * ClusterOperators (`oc get co`) are OpenShift's own components: never "choose" or "uninstall" them; show the
 * condition's own reason and message (for olm it names the blocking CSV), how to inspect, who fixes it and how to
 * recheck. Installed Operators (OLM) are the customer's/vendor's to update. A bundle not produced by Architect's
 * collector (for example the synthetic sample) is labelled as such and never read as the customer's cluster.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { evaluateReadiness } from "../src/upgradeReadiness.js";

const cond = (type, status, reason = "", message = "") => ({ type, status, reason, message });
const co = (name, conds) => ({ name, conditions: conds });
const healthy = (name) => co(name, [cond("Available", "True"), cond("Degraded", "False"), cond("Upgradeable", "True"), cond("Progressing", "False")]);
const plan = (inventory) => ({
  id: "u-t10plan0001", current: "4.20.8", target: "4.21.42", currentChannel: "stable-4.20", readiness: { attestations: {} },
  path: { path: ["4.20.8", "4.21.42"], conditional: false, graphSources: [{ channel: "stable-4.21" }], hops: [{ from: "4.20.8", to: "4.21.42", kind: "minor", channel: "stable-4.21", channelCheck: "recommended", risks: [] }] },
  stages: [], inventory: { source: "bundle", collector: "oaa-readiness-collector/1", collectedAt: new Date().toISOString(), ...inventory }
});
const byId = (r) => Object.fromEntries(r.checks.map((c) => [c.id, c]));

describe("cluster operators (OpenShift platform)", () => {
  test("olm Upgradeable=False shows its message (the blocking CSV), the platform/OLM split and the R03 pattern", () => {
    const c = byId(evaluateReadiness(plan({ clusterOperators: [healthy("etcd"), co("olm", [cond("Available", "True"), cond("Degraded", "False"), cond("Upgradeable", "False", "IncompatibleOperatorsInstalled", "ClusterServiceVersions blocking minor version upgrades to 4.21.0 or higher: example-operator.v1.0.0")])] })))["cluster-operators"];
    assert.equal(c.title, "Cluster operators (OpenShift platform)");
    assert.equal(c.state, "BLOCKED");
    assert.match(c.detail, /olm \(IncompatibleOperatorsInstalled: .*example-operator\.v1\.0\.0\)/);
    assert.match(c.fix.why, /does not start a minor update/);
    assert.ok(c.fix.inspect.includes("oc describe clusteroperator <name>"));
    assert.match(c.fix.who, /cannot be uninstalled or chosen/);
    assert.match(c.fix.who, /For olm: the cause is an installed operator \(an OLM v1 ClusterExtension\)/);
    assert.match(c.fix.recheck, /collector again/);
    assert.doesNotMatch(JSON.stringify(c), /update or remove it first/);
  });

  test("OLM v0 blocks are reported by operator-lifecycle-manager (verified in openshift-docs and the OLM manifest)", () => {
    const c = byId(evaluateReadiness(plan({ clusterOperators: [co("operator-lifecycle-manager", [cond("Available", "True"), cond("Degraded", "False"), cond("Upgradeable", "False", "IncompatibleOperatorsInstalled", "ClusterServiceVersions blocking minor version upgrades to 4.21.0 or higher: odf-operator.v4.19.0")])] })))["cluster-operators"];
    assert.equal(c.state, "BLOCKED");
    assert.match(c.fix.who, /For operator-lifecycle-manager: the cause is an installed operator \(a Subscription\)/);
    assert.ok(c.fix.inspect.some((x) => x.startsWith("oc get clusteroperator operator-lifecycle-manager ")));
  });

  test("the olm hint appears only when olm is the one blocking", () => {
    const c = byId(evaluateReadiness(plan({ clusterOperators: [co("machine-config", [cond("Available", "True"), cond("Degraded", "False"), cond("Upgradeable", "False", "PoolUpdating", "One or more machine config pools are updating")])] })))["cluster-operators"];
    assert.match(c.detail, /machine-config \(PoolUpdating: One or more machine config pools are updating\)/);
    assert.doesNotMatch(c.fix.who, /For olm/);
  });

  test("a degraded operator shows why it is degraded", () => {
    const c = byId(evaluateReadiness(plan({ clusterOperators: [co("ingress", [cond("Available", "True"), cond("Degraded", "True", "IngressDegraded", "The router pods are crash-looping")])] })))["cluster-operators"];
    assert.match(c.detail, /Degraded: ingress \(IngressDegraded: The router pods are crash-looping\)/);
  });
});

describe("installed Operators (OLM)", () => {
  test("a declared maximum blocks with the owner as the fixer, and removal carries a data warning", () => {
    const c = byId(evaluateReadiness(plan({ csvs: [{ namespace: "ns", name: "example-operator.v1.0.0", maxOpenShiftVersion: "4.20" }] })))["operator-compat"];
    assert.equal(c.title, "Installed Operators (OLM)");
    assert.equal(c.state, "BLOCKED");
    assert.match(c.fix.who, /operator's owner/);
    assert.match(c.fix.who, /can delete the data it manages/);
  });
});

describe("where the evidence came from", () => {
  test("Architect's collector: verified", () => {
    assert.equal(byId(evaluateReadiness(plan({})))["evidence-source"].state, "VERIFIED");
  });
  test("the synthetic sample is labelled, never read as the customer's cluster", () => {
    const c = byId(evaluateReadiness(plan({ collector: "oaa-readiness-collector/1 (SYNTHETIC SAMPLE for owner QA - not from a real cluster)" })))["evidence-source"];
    assert.equal(c.state, "WARNING");
    assert.equal(c.synthetic, true);
    assert.match(c.detail, /Not produced by Architect's collector: it says “oaa-readiness-collector\/1 \(SYNTHETIC SAMPLE for owner QA - not from a real cluster\)”\. Treat it as a sample/);
  });
});
