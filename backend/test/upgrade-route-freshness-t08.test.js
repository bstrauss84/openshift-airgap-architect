/**
 * v2.3.0 T08 — a saved route whose graph changed says WHAT changed for that route and the next action.
 * A historical snapshot is not proof of a currently recommended route, and a stale route never looks current.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "../src/index.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";
import { resetMirroringForTests, resetUpgradeForTests } from "./helpers/resetWorkflowsForTests.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const body = (name) => JSON.parse(fs.readFileSync(path.join(here, "fixtures", "upgrade-graph", `${name}.json`), "utf8")).body;
let server;
let baseUrl;
const api = async (method, url, b) => {
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
before(async () => { ({ server, baseUrl } = await createTestServer(app)); });
after(async () => { await resetMirroringForTests(); await resetUpgradeForTests(); await closeTestServer(server); });
beforeEach(async () => {
  await resetMirroringForTests();
  await resetUpgradeForTests();
  for (const ch of ["stable-4.22", "stable-4.21", "stable-4.20"]) await api("POST", "/api/upgrade/graph/import", { channel: ch, arch: "amd64", origin: "snapshot", text: JSON.stringify(body(`${ch}-amd64`)) });
});

const routed = async () => {
  const p = (await api("POST", "/api/upgrade/plans", { name: "fresh" })).json;
  await api("POST", `/api/upgrade/plans/${p.id}`, { arch: "amd64", graphSource: "imported", current: "4.20.14", target: "4.22.22" });
  const r = await api("POST", `/api/upgrade/plans/${p.id}/solve`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.plan;
};
const planNow = async (id) => (await api("GET", "/api/upgrade")).json.plans.find((p) => p.id === id);

describe("route freshness", () => {
  test("unchanged graph: current, no change report", async () => {
    const plan = await routed();
    const now = await planNow(plan.id);
    assert.notEqual(now.pathStatus, "graph-changed");
    assert.equal(now.routeChanges, null);
  });

  test("an update on the route removed from the graph: named, with 'compute again'", async () => {
    const plan = await routed();
    const [from, to] = [plan.path.hops[1].from, plan.path.hops[1].to];
    const g = body("stable-4.22-amd64");
    const i = g.nodes.findIndex((n) => n.version === from);
    const j = g.nodes.findIndex((n) => n.version === to);
    g.edges = g.edges.filter(([a, b]) => !(a === i && b === j));
    assert.equal((await api("POST", "/api/upgrade/graph/import", { channel: "stable-4.22", arch: "amd64", origin: "snapshot", text: JSON.stringify(g) })).status, 200);
    const now = await planNow(plan.id);
    assert.equal(now.pathStatus, "graph-changed");
    assert.equal(now.routeChanges.summary, "edge-removed");
    const hop = now.routeChanges.hops.find((h) => h.from === from && h.to === to);
    assert.equal(hop.now, "missing");
    assert.match(now.routeChanges.action, /Compute the route again: an update on this route is no longer in Red Hat's graph/);
  });

  test("an update that became conditional: the new risk is named", async () => {
    const plan = await routed();
    const [from, to] = [plan.path.hops[0].from, plan.path.hops[0].to];
    const g = body("stable-4.22-amd64");
    const i = g.nodes.findIndex((n) => n.version === from);
    const j = g.nodes.findIndex((n) => n.version === to);
    g.edges = g.edges.filter(([a, b]) => !(a === i && b === j));
    g.conditionalEdges = [...(g.conditionalEdges || []), { edges: [{ from, to }], risks: [{ name: "NewlyPublishedRisk", url: "https://access.redhat.com/solutions/0", message: "synthetic test risk", matchingRules: [{ type: "PromQL", promql: { promql: "vector(1)" } }] }] }];
    await api("POST", "/api/upgrade/graph/import", { channel: "stable-4.22", arch: "amd64", origin: "snapshot", text: JSON.stringify(g) });
    const now = await planNow(plan.id);
    assert.equal(now.routeChanges.summary, "risk-changed");
    const hop = now.routeChanges.hops.find((h) => h.from === from);
    assert.equal(hop.was, "recommended");
    assert.equal(hop.now, "conditional");
    assert.deepEqual(hop.newRisks.map((r) => r.name), ["NewlyPublishedRisk"]);
  });
});
