/**
 * v2.3.0 T04 — Architect's route solver vs oc-mirror's shortestPath, and the default route's risk.
 *
 * Architect's solver is a breadth-first search over real graph edges (recommended first; conditional only when
 * the administrator turns on the review), one minor at a time, with a deterministic tie-break (highest release
 * at each step). It is NOT oc-mirror's mirror.platform.channels[].shortestPath (payload selection inside one
 * channel); Architect pins one release per stage, so that flag would select nothing.
 *
 * Reproduced on the live stable-4.22 graph (2026-11-20): 4.20.14 → 4.22.22 defaulted to a 2-update route whose
 * first update carries an "Always" risk (applies to every cluster) although a 3-update route with a
 * matching-clusters risk only exists. An "Always" risk is a recommendation against that update for every
 * cluster, so the solver now prefers the route that avoids it and says why. The alternatives count says
 * "at least" when the enumeration stops at 5000.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { normalizeGraph, solvePath } from "../../shared/upgradePath.js";

const M = ["4.20", "4.21", "4.22"];
const v = ["4.20.1", "4.21.1", "4.21.2", "4.21.3", "4.22.1"];
const idx = Object.fromEntries(v.map((x, i) => [x, i]));
const graph = normalizeGraph({
  nodes: v.map((version) => ({ version, payload: `quay.io/openshift-release-dev/ocp-release@sha256:${"a".repeat(64)}`, metadata: {} })),
  edges: [[idx["4.20.1"], idx["4.21.2"]], [idx["4.21.2"], idx["4.21.3"]]],
  conditionalEdges: [
    { edges: [{ from: "4.20.1", to: "4.21.1" }], risks: [{ name: "EveryClusterRisk", url: "https://example.invalid/a", message: "applies everywhere", matchingRules: [{ type: "Always" }] }] },
    { edges: [{ from: "4.21.1", to: "4.22.1" }, { from: "4.21.3", to: "4.22.1" }], risks: [{ name: "SomeClustersRisk", url: "https://example.invalid/b", message: "only some", matchingRules: [{ type: "PromQL" }] }] }
  ]
}, { channel: "stable-4.22", arch: "amd64", supportedMinors: M });

describe("default route with conditional review", () => {
  test("prefers a longer route that avoids an update whose risk applies to every cluster", () => {
    const r = solvePath({ graph, source: "4.20.1", target: "4.22.1", supportedMinors: M, includeConditional: true });
    assert.equal(r.conditional, true);
    assert.deepEqual(r.path, ["4.20.1", "4.21.2", "4.21.3", "4.22.1"]);
    const why = r.reasons.find((x) => x.code === "AVOIDS_ALWAYS_RISK");
    assert.ok(why, "the choice is explained");
    assert.match(why.message, /The shortest route \(2 updates\) needs an update whose risk applies to every cluster\. This route takes 3 updates and avoids it\./);
  });

  test("never chooses a conditional update without the review, and never invents an edge", () => {
    const r = solvePath({ graph, source: "4.20.1", target: "4.22.1", supportedMinors: M, includeConditional: false });
    assert.equal(r.ok, false);
    assert.equal(r.conditionalAvailable, true);
    const all = solvePath({ graph, source: "4.20.1", target: "4.22.1", supportedMinors: M, includeConditional: true });
    for (const h of all.hops) assert.ok(graph.edges.some(([a, b]) => a === h.from && b === h.to) || graph.conditional.some((c) => c.from === h.from && c.to === h.to));
  });

  test("when every route needs an every-cluster risk, the shortest is still offered (with the risk shown, never forced)", () => {
    const g2 = normalizeGraph({
      nodes: ["4.20.1", "4.21.1", "4.22.1"].map((version) => ({ version, payload: `quay.io/openshift-release-dev/ocp-release@sha256:${"b".repeat(64)}`, metadata: {} })),
      edges: [[1, 2]],
      conditionalEdges: [{ edges: [{ from: "4.20.1", to: "4.21.1" }], risks: [{ name: "EveryClusterRisk", url: "https://example.invalid/a", message: "x", matchingRules: [{ type: "Always" }] }] }]
    }, { channel: "stable-4.22", arch: "amd64", supportedMinors: M });
    const r = solvePath({ graph: g2, source: "4.20.1", target: "4.22.1", supportedMinors: M, includeConditional: true });
    assert.deepEqual(r.path, ["4.20.1", "4.21.1", "4.22.1"]);
    assert.equal(r.reasons.some((x) => x.code === "AVOIDS_ALWAYS_RISK"), false);
    assert.equal(r.hops[0].conditional, true);
  });
});
