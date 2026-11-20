/**
 * v2.3.0 T09 — the administrator's decision to leave an operator out of a stage whose catalog does not publish
 * it is recorded (with the minor, a reason and a time), validated, and replaced as a whole on each save.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { app } from "../src/index.js";
import { createTestServer, closeTestServer } from "./helpers/httpServerLifecycle.js";
import { resetUpgradeForTests } from "./helpers/resetWorkflowsForTests.js";

let server;
let baseUrl;
const api = async (method, url, b) => {
  const res = await fetch(`${baseUrl}${url}`, { method, headers: { "Content-Type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) });
  return { status: res.status, json: await res.json().catch(() => null) };
};
before(async () => { ({ server, baseUrl } = await createTestServer(app)); });
after(async () => { await resetUpgradeForTests(); await closeTestServer(server); });
beforeEach(async () => { await resetUpgradeForTests(); });

describe("omitted operators", () => {
  test("recorded with minor, reason and time; replaced as a whole", async () => {
    const p = (await api("POST", "/api/upgrade/plans", { name: "omit" })).json;
    const r = await api("POST", `/api/upgrade/plans/${p.id}`, { omittedOperators: [{ key: "redhat|rhods-prometheus-operator", minor: "4.22", reason: "Not published in the 4.22 catalog" }] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.omittedOperators.length, 1);
    assert.equal(r.json.omittedOperators[0].minor, "4.22");
    assert.match(r.json.omittedOperators[0].at, /^\d{4}-\d{2}-\d{2}T/);
    const cleared = await api("POST", `/api/upgrade/plans/${p.id}`, { omittedOperators: [] });
    assert.deepEqual(cleared.json.omittedOperators, []);
  });
  test("malformed keys and minors are refused", async () => {
    const p = (await api("POST", "/api/upgrade/plans", { name: "omit2" })).json;
    assert.equal((await api("POST", `/api/upgrade/plans/${p.id}`, { omittedOperators: [{ key: "../etc", minor: "4.22" }] })).status, 400);
    assert.equal((await api("POST", `/api/upgrade/plans/${p.id}`, { omittedOperators: [{ key: "redhat|x", minor: "four" }] })).status, 400);
  });
});
