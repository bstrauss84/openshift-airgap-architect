/**
 * v2.3.0 release audit: MOCK_MODE (opt-in development data) must never bypass the version boundary.
 *
 * Defect on the baseline (e443bc1): the MOCK_MODE branch of POST /api/operators/scan returned "completed" jobs
 * BEFORE the supported-minor check ran, so a state-derived unsupported minor (or no minor at all) produced
 * successful canned scans instead of 422 UNSUPPORTED_VERSION / 400. No Fallback applies at every boundary.
 */
import { strict as assert } from "node:assert";
import { after, before, describe, it } from "node:test";
import fs from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";

let server;
let baseURL;
let dataDir;
let setState;

before(async () => {
  dataDir = await fs.mkdtemp(path.join(tmpdir(), "oaa-mock-boundary-"));
  process.env.DATA_DIR = dataDir;
  process.env.MOCK_MODE = "true";
  process.env.NODE_ENV = "test";
  const mod = await import("../src/index.js");
  ({ setState } = await import("../src/utils.js"));
  await new Promise((resolve) => {
    server = mod.app.listen(0, "127.0.0.1", () => {
      baseURL = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await fs.rm(dataDir, { recursive: true, force: true });
});

const scan = (body = {}) =>
  fetch(`${baseURL}/api/operators/scan`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("MOCK_MODE never bypasses the version boundary", () => {
  it("an explicit unsupported catalogMinor is refused with 422", async () => {
    const res = await scan({ catalogMinor: "4.23" });
    assert.equal(res.status, 422);
    assert.equal((await res.json()).code, "UNSUPPORTED_VERSION");
  });

  it("a state-derived unsupported minor is refused with 422, not answered with canned data", async () => {
    // Persisted state carrying an unsupported minor (e.g. an older import), written below the API validator.
    setState({ release: { confirmed: true, channel: "4.23", patchVersion: "4.23.1" }, version: { locked: true, selectedMinor: "4.23", selectedPatch: "4.23.1" } });
    const res = await scan({});
    assert.equal(res.status, 422, `expected 422, got ${res.status}`);
    assert.equal((await res.json()).code, "UNSUPPORTED_VERSION");
  });

  it("a supported minor still loads mock data, labelled as MOCK_MODE (not a real scan)", async () => {
    const res = await scan({ catalogMinor: "4.21" });
    assert.equal(res.status, 200);
    const { jobs } = await res.json();
    const job = await (await fetch(`${baseURL}/api/jobs/${jobs.redhat}`)).json();
    assert.match(job.message || "", /MOCK_MODE/);
    assert.match(job.message || "", /not a real catalog scan/);
  });
});
