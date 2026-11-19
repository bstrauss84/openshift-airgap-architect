/**
 * v2.3.0 owner audit (item 10): update instructions checked against the openshift-docs modules for
 * 4.20–4.22 (disconnected-update-osus, update-restricted, update-upgrading-cli/web,
 * machine-health-checks-pausing, config-access-for-sec-reg-osus). Pure: buildInstructions only.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildInstructions } from "../src/upgradeInstructions.js";

const plan = {
  target: "4.22.22", currentChannel: "stable-4.20", strategy: "standard",
  stages: [{ id: "s1", release: "4.21.42" }, { id: "s2", release: "4.22.22" }],
  path: {
    path: ["4.20.8", "4.21.42", "4.22.22"],
    hops: [
      { from: "4.20.8", to: "4.21.42", channel: "stable-4.21", kind: "minor", payload: `quay.io/openshift-release-dev/ocp-release@sha256:${"a".repeat(64)}` },
      { from: "4.21.42", to: "4.22.22", channel: "stable-4.22", kind: "minor", conditional: true, risks: [{ name: "ExampleRisk", ruleTypes: ["PromQL"] }], payload: `quay.io/openshift-release-dev/ocp-release@sha256:${"b".repeat(64)}` }
    ]
  }
};
const ins = buildInstructions(plan, { readiness: { checks: [], summary: {} }, registry: "mirror.example.invalid:8443/ocp" });
const texts = (m) => [...m.setup, ...m.before, ...m.hops.flatMap((h) => h.steps), ...m.after].flatMap((s) => (s.commands || []).map((c) => c.text));
const titles = (m) => [...m.setup, ...m.before, ...m.hops.flatMap((h) => h.steps), ...m.after].map((s) => s.title);

describe("update instructions follow the documented procedures", () => {
  test("every method says where to run it", () => {
    for (const k of ["osus", "cli", "web"]) assert.match(ins.methods[k].where, k === "web" ? /web console as cluster-admin/ : /inside the disconnected network.*cluster-admin.*oc client of the target version/);
  });
  test("MachineHealthChecks are paused before and resumed after, in every method", () => {
    for (const k of ["osus", "cli", "web"]) {
      const t = titles(ins.methods[k]);
      assert.ok(t.some((x) => /^Pause/.test(x) && /MachineHealthCheck/.test(x)), `${k} pauses`);
      assert.ok(t.includes("Resume the MachineHealthChecks"), `${k} resumes`);
    }
    assert.ok(texts(ins.methods.osus).some((c) => /cluster\.x-k8s\.io\/paused-/.test(c)), "resume removes the annotation");
  });
  test("registry trust adds the key to an existing ConfigMap instead of replacing it", () => {
    const trust = ins.methods.osus.setup.find((s) => /registry trusted/.test(s.title));
    assert.match(trust.body, /do not replace it/);
    assert.ok(trust.commands.some((c) => /oc -n openshift-config set data configmap\/<referenced-name> --from-file=updateservice-registry=/.test(c.text)));
    assert.match(trust.commands[0].text, /additionalTrustedCA\.name/);
  });
  test("OSUS setup includes the global pull secret step and the InstallPlan approval", () => {
    const t = titles(ins.methods.osus);
    assert.ok(t.includes("Let the cluster pull from your mirror registry"));
    assert.ok(texts(ins.methods.osus).some((c) => /oc patch installplan .*"approved":true/.test(c)));
  });
  test("CLI never applies updateService.yaml (no OSUS CRD) and checks what it applied", () => {
    const cmds = texts(ins.methods.cli);
    assert.ok(cmds.some((c) => /! -name updateService\.yaml -exec oc apply/.test(c)));
    assert.ok(cmds.some((c) => /oc get imagedigestmirrorset,imagetagmirrorset/.test(c)));
  });
  test("every non-conditional update ends with a completion check before the next", () => {
    for (const k of ["osus", "cli", "web"]) {
      const hop = ins.methods[k].hops[0];
      assert.equal(hop.steps[hop.steps.length - 1].title, "Confirm 4.21.42 finished before going on", k);
    }
  });
  test("the web console tab has its own console steps, not the OSUS command list", () => {
    const web = ins.methods.web;
    assert.notDeepEqual(web.setup.map((s) => s.title), ins.methods.osus.setup.map((s) => s.title));
    assert.ok(web.setup.some((s) => /OperatorHub/.test(s.body)));
    assert.equal(web.setup.flatMap((s) => s.commands || []).length, 0, "console setup has no CLI commands");
    const cond = web.hops[1].steps.find((s) => s.kind === "risk");
    assert.match(cond.body, /Include versions with known issues/);
    assert.equal(cond.commands.length, 0);
  });
  test("a conditional update never gets an update command, in any method", () => {
    for (const k of ["osus", "cli", "web"]) {
      const hop = ins.methods[k].hops[1];
      assert.equal(hop.conditional, true);
      for (const c of hop.steps.flatMap((s) => s.commands || [])) assert.doesNotMatch(c.text, /oc adm upgrade (--to|--to-image|--allow)/, `${k}: ${c.text}`);
    }
  });
});
