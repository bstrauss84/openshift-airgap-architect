/**
 * describeRouteCatalog: the Upgrade adapter for the shared catalog cards under "Catalog images" (v2.4.0 U5c-3).
 * Pure; the queue, session and stop behaviour it reads are tested in upgrade-route-scan-stop/-lifecycle and
 * upgrade-catalog-refresh-queue.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect } from "vitest";
import { describeRouteCatalog, ago } from "../src/upgrade/routeCatalogScanStatus.js";
import { buildScanPlan } from "../src/upgrade/routeCatalogs.js";

const NOW = Date.parse("2026-12-09T12:00:00Z");
const DAYS3 = NOW - 3 * 24 * 3600000;
const usable = { scannedAt: DAYS3, count: 152 };
const empty = { scannedAt: DAYS3, count: 0 };
const d = (over) => describeRouteCatalog({ minor: "4.21", now: NOW, ...over });

describe("describeRouteCatalog", () => {
  it("no job this session: the cache says what is known, with its age; nothing cached is Not scanned", () => {
    expect(d({ cache: usable })).toEqual({ state: "completed", detail: "152 operators listed, scanned 3 days ago." });
    expect(d({ cache: empty })).toEqual({ state: "nothingLoaded", detail: "Scanned 3 days ago, but this catalog lists no operators for OpenShift 4.21." });
    expect(d({ cache: { scannedAt: null, count: 0 } })).toEqual({ state: "notScanned" });
    expect(d({ checking: true })).toEqual({ state: "checking", detail: "Checking the cache…" });
  });

  it("queued minor: waiting, and a cached catalog says its results stay in use", () => {
    expect(d({ minorState: "queued" })).toEqual({ state: "queued", detail: "Waiting for its turn in the scan queue." });
    expect(d({ minorState: "queued", cache: usable }).detail).toBe("Waiting for its turn in the scan queue. The results scanned 3 days ago stay in use.");
    expect(d({ minorState: "running" })).toEqual({ state: "queued", detail: "Starting…" });
    // A partly scanned minor rescans only its missing catalogs; a cached catalog not in the run keeps its state.
    expect(d({ minorState: "running", cache: usable }).state).toBe("completed");
  });

  it("running: the job's own server progress; a refresh keeps the cached results, labelled with their age", () => {
    expect(d({ minorState: "running", job: { status: "running", progress: 40, message: "" } })).toEqual({ state: "running", percent: 40, detail: undefined });
    expect(d({ minorState: "running", job: { status: "running", progress: null } }).percent).toBeUndefined();
    expect(d({ minorState: "running", job: { status: "running", progress: 40 }, cache: usable }).detail)
      .toBe("Refreshing. The results scanned 3 days ago stay in use until this scan succeeds.");
    expect(d({ minorState: "running", job: { status: "queued" } }).state).toBe("queued");
  });

  it("finished: Scanned only with usable results; a finished job with an empty catalog is not called scanned", () => {
    expect(d({ minorState: "completed", job: { status: "completed", progress: 100 }, cache: usable }).state).toBe("completed");
    expect(d({ minorState: "completed", job: { status: "completed", progress: 100 }, cache: empty }))
      .toEqual({ state: "nothingLoaded", detail: "The job finished, but this catalog lists no operators for OpenShift 4.21." });
    expect(d({ minorState: "running", job: { status: "completed" } }))
      .toEqual({ state: "completed", detail: "Finished. Results load when every catalog of OpenShift 4.21 has finished." });
    for (const status of ["completed", "failed", "cancelled"]) expect(d({ job: { status, progress: 70 }, cache: usable }).percent).toBeUndefined();
  });

  it("stop: Stopping… until confirmed; still running afterwards is Stop not confirmed, never Stopped", () => {
    expect(d({ minorState: "stopping", job: { status: "running", progress: 40 } })).toEqual({ state: "stopping", detail: "Waiting for the server to confirm the stop." });
    expect(d({ minorState: "stop-unconfirmed", job: { status: "running", progress: 40 } }).state).toBe("unconfirmed");
    expect(d({ minorState: "timeout", job: { status: "running" }, cache: usable }).detail)
      .toBe("The server still reports this catalog as running; it may still finish. The results scanned 3 days ago stay in use.");
    expect(d({ minorState: "cancelled", job: { status: "cancelled" } })).toEqual({ state: "cancelled", detail: "Stopped before it finished." });
    expect(d({ minorState: "cancelled", job: { status: "cancelled" }, cache: usable }).detail).toBe("Stopped before it finished. The results scanned 3 days ago stay in use.");
    expect(d({ minorState: "cancelled", job: { status: "completed" }, cache: usable }).state).toBe("completed"); // finished before the stop
  });

  it("failed: the server's reason, and which results stay in use", () => {
    expect(d({ minorState: "failed", job: { status: "failed", message: "Pull denied (403)." }, cache: usable }))
      .toEqual({ state: "failed", detail: "Pull denied (403). The results scanned 3 days ago stay in use." });
    expect(d({ minorState: "failed", job: { status: "failed" } }).detail).toBe("The server reported no reason.");
  });

  it("ago keeps RouteCatalogScan's wording", () => {
    expect(ago(NOW - 30 * 1000, NOW)).toBe("1 min ago");
    expect(ago(NOW - 5 * 3600000, NOW)).toBe("5 h ago");
    expect(ago(DAYS3, NOW)).toBe("3 days ago");
    expect(ago("not a date", NOW)).toBe("");
  });
});

describe("buildScanPlan per-catalog cache facts", () => {
  it("records each catalog's scan time and operator count, without changing what counts as cached", () => {
    const t = new Date(DAYS3).toISOString();
    const status = { "4.21": { redhat: { updatedAt: t, results: [{}, {}] }, certified: { updatedAt: t, results: [] }, community: { updatedAt: t, results: [{}] } } };
    const [e] = buildScanPlan([{ id: "s1", release: "4.21.4", minor: "4.21" }], {}, status);
    expect(e.cached).toBe(true);
    expect(e.catalogCache).toEqual({ redhat: { scannedAt: DAYS3, count: 2 }, certified: { scannedAt: DAYS3, count: 0 }, community: { scannedAt: DAYS3, count: 1 } });
    const [none] = buildScanPlan([{ id: "s1", release: "4.21.4", minor: "4.21" }], {}, {});
    expect(none.catalogCache.redhat).toEqual({ scannedAt: null, count: 0 });
  });
});
