/**
 * Install catalog scans: reattachment after navigation (F-3) and an accurate missing-job row (F-1).
 * v2.4.0 U5c-0, owner decisions 2026-12-07.
 *
 * F-3. A scan started with the Operators page's own button was tracked only in component state. Only the
 * lock-time scan (App.jsx) wrote the job ids to `state.operators.scanJobs`, which is what the step re-reads
 * on mount. Leaving Operators and coming back therefore lost the running scan: the rows read "Waiting to scan"
 * and nothing was polled, while the server kept scanning. The fix records the job ids (never the credential)
 * in `operators.scanJobs`, exactly as the lock path already does, so a remount resumes polling the same jobs.
 *
 * F-1. A job that answered 404 was recorded as `{status: "failed", error: "Scan job no longer exists."}`, but
 * the row read `message`, so it showed "failed • 0%" with no explanation.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup, screen, fireEvent } from "@testing-library/react";
import React, { useState } from "react";

import { makeStoreMock } from "./helpers/store-harness.jsx";
import { readCatalogCards, INSTALL_CATALOG_LABELS } from "./helpers/catalog-status-cards.js";

const handle = vi.hoisted(() => ({ initialState: null, setShow: null }));

vi.mock("../src/store.jsx", async (importOriginal) => {
  const actual = await importOriginal();
  return makeStoreMock(actual, handle);
});
vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const { AppProvider, useApp } = await import("../src/store.jsx");
const { default: OperatorsStep } = await import("../src/steps/OperatorsStep.jsx");
// The cards are a lazy chunk (components/LazyCatalogStatus.jsx); load it once so fake timers do not hold it back.
await import("../src/components/CatalogStatusCard.jsx");
const { apiFetch } = await import("../src/api.js");
const { buildInvalidatedOperatorState } = await import("../src/shared/operatorMinorReconciliation.js");

const MINOR = "4.22";
// Synthetic and recognisable, so a leak into state would be found by the substring checks below.
const SECRET_MARKER = "pasted-synthetic-marker";
const PASTED = JSON.stringify({ auths: { "registry.redhat.io": { auth: SECRET_MARKER } } });
const NEW_JOBS = { redhat: "job-new-redhat", certified: "job-new-certified", community: "job-new-community" };

function baseState({ catalogs = { redhat: [], certified: [], community: [] }, scanJobs = {}, extraOperators = {} } = {}) {
  return {
    _schemaVersion: 3,
    version: { _schemaVersion: 3, selectedMinor: MINOR, selectedPatch: `${MINOR}.16`, selectedChannel: `stable-${MINOR}`, locked: true, confirmedByUser: true },
    release: { channel: MINOR, patchVersion: `${MINOR}.16`, confirmed: true },
    blueprint: { platform: "Bare Metal", arch: "x86_64", clusterName: "c", baseDomain: "example.com", confirmed: true },
    methodology: { method: "Agent-Based Installer" },
    credentials: {},
    operators: { selected: [], scenarios: {}, pendingScenarios: {}, scenarioAdded: {}, catalogs, version: MINOR, scanJobs, stale: false, fastMode: false, ...extraOperators },
    imagesetConfig: {},
    reviewFlags: {},
    ui: { visitedSteps: { operators: true }, activeStepId: "operators" },
  };
}

let latestState = null;
const StateProbe = () => {
  latestState = useApp().state;
  return null;
};

/** Operators can be unmounted and remounted inside ONE store, as when the user leaves the step and returns. */
function Host() {
  const [show, setShow] = useState(true);
  handle.setShow = setShow;
  return (
    <>
      <StateProbe />
      {show ? <OperatorsStep /> : <p>Another step</p>}
    </>
  );
}

let fake;
function wireApi({ job = (id) => ({ id, status: "running", progress: 20 }), registryAuth = false, status = () => ({ redhat: [], certified: [], community: [] }) } = {}) {
  fake = { posts: [], polls: {} };
  apiFetch.mockImplementation((path, opts = {}) => {
    const m = /^\/api\/jobs\/([^/?]+)$/.exec(path);
    if (m) {
      fake.polls[m[1]] = (fake.polls[m[1]] || 0) + 1;
      const r = job(m[1], fake.polls[m[1]]);
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    }
    if (path === "/api/operators/scan") {
      fake.posts.push(JSON.parse(opts.body || "{}"));
      return Promise.resolve({ jobs: { ...NEW_JOBS }, reused: [] });
    }
    if (path.startsWith("/api/operators/credentials")) return Promise.resolve({ available: registryAuth });
    if (path.startsWith("/api/operators/status")) return Promise.resolve(status());
    return Promise.resolve({});
  });
}
const gone = () => Object.assign(new Error("Job not found."), { status: 404 });

async function flush(rounds = 25) {
  for (let i = 0; i < rounds; i++) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await Promise.resolve(); });
  }
}
async function advance(ms) {
  await act(async () => { vi.advanceTimersByTime(ms); });
  await flush();
}
const leave = async () => { await act(async () => handle.setShow(false)); await flush(); };
const comeBack = async () => { await act(async () => handle.setShow(true)); await flush(); };

const expand = (...names) => {
  for (const name of names) {
    const b = screen.queryByRole("button", { name });
    if (b) fireEvent.click(b);
  }
};
const openDiscovery = () => expand("Expand Operator Catalog Selection", "Expand Discovery options");
/** Opening Scan Status loads the lazy card chunk on first use (v2.4.0 U5c-2), so let it settle. */
const openScanStatus = async () => { expand("Expand Scan Status"); await flush(); };
const scanButton = () => screen.getByRole("button", { name: /^(Scan \/ Update Operators \(5-10 min\)|Scan catalogs|Rescan catalogs)$/ });
/** The three shared cards (v2.4.0 U5c-2); always all three, so a loop over them can never pass vacuously. */
const cards = () => {
  const rows = readCatalogCards();
  expect(Object.keys(rows).sort()).toEqual(INSTALL_CATALOG_LABELS);
  return rows;
};const pollsFor = (ids) => Object.fromEntries(Object.values(ids).map((id) => [id, fake.polls[id] || 0]));

/** SecretInput hands its value to the step on blur (its paste handler does the same immediately). */
function pasteSecret() {
  const field = screen.getByLabelText("Red Hat pull secret JSON for operator discovery");
  fireEvent.change(field, { target: { value: PASTED } });
  fireEvent.blur(field);
}

async function startScanWithPastedSecret() {
  render(<AppProvider><Host /></AppProvider>);
  await flush();
  openDiscovery();
  pasteSecret();
  fireEvent.click(scanButton());
  await flush();
}

describe("F-3: a scan started from the Operators button is reattached after navigation", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); latestState = null; });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("resumes monitoring the same jobs on return, with no duplicate scan request", async () => {
    wireApi();
    handle.initialState = baseState();
    await startScanWithPastedSecret();
    expect(fake.posts).toEqual([{ pullSecret: PASTED }]);
    expect(pollsFor(NEW_JOBS)).toEqual({ "job-new-redhat": 1, "job-new-certified": 1, "job-new-community": 1 });

    await leave();
    await advance(20000); // nothing polls while the step is not shown
    expect(pollsFor(NEW_JOBS)).toEqual({ "job-new-redhat": 1, "job-new-certified": 1, "job-new-community": 1 });

    await comeBack();
    expect(pollsFor(NEW_JOBS)).toEqual({ "job-new-redhat": 2, "job-new-certified": 2, "job-new-community": 2 });
    expect(fake.posts).toHaveLength(1);
    await openScanStatus();
    for (const row of Object.values(cards())) expect(row.status).toMatch(/^Scanning… \d+%$/);
    openDiscovery();
    expect(screen.getByRole("button", { name: "Scanning…" })).toBeDisabled();
    await advance(4001);
    expect(pollsFor(NEW_JOBS)).toEqual({ "job-new-redhat": 3, "job-new-certified": 3, "job-new-community": 3 });
  });

  it("records job ids only: the pasted pull secret is never written to state", async () => {
    wireApi();
    handle.initialState = baseState();
    await startScanWithPastedSecret();
    expect(latestState.operators.scanJobs).toEqual(NEW_JOBS);
    expect(JSON.stringify(latestState)).not.toContain(SECRET_MARKER);
    await leave();
    expect(JSON.stringify(latestState)).not.toContain(SECRET_MARKER);
  });

  for (const terminal of ["completed", "cancelled"]) {
    it(`a job that ${terminal} while away is shown as ${terminal} and is not restarted`, async () => {
      let away = false;
      // A completed scan has operators to load; "Scanned" is only claimed when they are (v2.4.0 U5c-2).
      const op = (c) => [{ id: `${c}:a`, name: `${c}-a`, defaultChannel: "stable" }];
      wireApi({
        job: (id) => (away ? { id, status: terminal, progress: terminal === "completed" ? 100 : 0, message: terminal === "cancelled" ? "Stopped by user." : "" } : { id, status: "running", progress: 20 }),
        status: () => (away && terminal === "completed" ? { redhat: op("redhat"), certified: op("certified"), community: op("community") } : { redhat: [], certified: [], community: [] }),
      });
      handle.initialState = baseState();
      await startScanWithPastedSecret();
      await leave();
      away = true;
      await comeBack();
      await advance(30000);
      expect(fake.posts).toHaveLength(1);
      expect(pollsFor(NEW_JOBS)).toEqual({ "job-new-redhat": 2, "job-new-certified": 2, "job-new-community": 2 });
      await openScanStatus();
      for (const row of Object.values(cards())) expect(row.status).toBe(terminal === "completed" ? "Scanned" : "Stopped");
    });
  }

  it("a job removed from the server while away is reported as missing, forgotten, and not restarted", async () => {
    let away = false;
    wireApi({ job: (id) => (away ? gone() : { id, status: "running", progress: 20 }) });
    handle.initialState = baseState();
    await startScanWithPastedSecret();
    await leave();
    away = true;
    await comeBack();
    await advance(30000);
    expect(fake.posts).toHaveLength(1);
    expect(pollsFor(NEW_JOBS)).toEqual({ "job-new-redhat": 2, "job-new-certified": 2, "job-new-community": 2 });
    expect(latestState.operators.scanJobs).toEqual({});
    await openScanStatus();
    for (const row of Object.values(cards())) {
      expect(row.status).toBe("No longer on the server");
      expect(row.detail).toContain("Scan job no longer exists.");
    }
  });

  it("a minor change while away drops the old minor's jobs: nothing from them is polled or adopted", async () => {
    wireApi();
    handle.initialState = baseState();
    await startScanWithPastedSecret();
    await leave();
    // What "Change OpenShift release" does on a minor change (versionReleaseTransition → buildInvalidatedOperatorState).
    await act(async () => handle.setState((prev) => ({
      ...prev,
      version: { ...prev.version, selectedMinor: "4.21", selectedPatch: "4.21.20", selectedChannel: "stable-4.21" },
      release: { ...prev.release, channel: "4.21", patchVersion: "4.21.20" },
      operators: buildInvalidatedOperatorState(prev.operators),
    })));
    await comeBack();
    await advance(20000);
    expect(pollsFor(NEW_JOBS)).toEqual({ "job-new-redhat": 1, "job-new-certified": 1, "job-new-community": 1 });
    expect(fake.posts).toHaveLength(1);
  });

  it("a persisted job that the server reports for another minor is not adopted as this minor's scan", async () => {
    const OLD = { redhat: "job-old-redhat", certified: "job-old-certified", community: "job-old-community" };
    wireApi({ job: (id) => ({ id, status: "running", progress: 50, metadata_json: JSON.stringify({ catalogMinor: "4.21", catalogId: id.replace("job-old-", "") }) }) });
    handle.initialState = baseState({ scanJobs: { ...OLD } });
    render(<AppProvider><Host /></AppProvider>);
    await flush();
    await advance(20000);
    expect(pollsFor(OLD)).toEqual({ "job-old-redhat": 1, "job-old-certified": 1, "job-old-community": 1 });
    expect(latestState.operators.scanJobs).toEqual({});
    await openScanStatus();
    for (const row of Object.values(cards())) expect(row.status).not.toMatch(/running/);
    expect(fake.posts).toHaveLength(0);
  });
});

describe("F-1: a missing scan job reads as missing, with its reason", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); latestState = null; });
  afterEach(() => { cleanup(); vi.useRealTimers(); });
  const PERSISTED = { redhat: "stale-redhat", certified: "stale-certified", community: "stale-community" };
  const withResults = { redhat: [{ id: "op-1", name: "cluster-logging", defaultChannel: "stable" }], certified: [], community: [] };

  it("not 'failed • 0%' with no explanation", async () => {
    wireApi({ job: gone });
    handle.initialState = baseState({ catalogs: withResults, scanJobs: { ...PERSISTED } });
    render(<AppProvider><Host /></AppProvider>);
    await flush();
    await openScanStatus();
    const rows = cards();
    expect(Object.keys(rows).sort()).toEqual(["Certified", "Community", "Red Hat"]);
    for (const row of Object.values(rows)) {
      expect(row.status).toBe("No longer on the server");
      expect(row.status).not.toMatch(/failed|%/);
      expect(row.detail).toContain("Scan job no longer exists.");
    }
  });

  it("still reads as missing after leaving and returning (not 'Waiting to scan')", async () => {
    wireApi({ job: gone });
    handle.initialState = baseState({ catalogs: withResults, scanJobs: { ...PERSISTED } });
    render(<AppProvider><Host /></AppProvider>);
    await flush();
    await leave();
    await comeBack();
    await openScanStatus();
    for (const row of Object.values(cards())) expect(row.status).toBe("No longer on the server");
    expect(Object.values(fake.polls)).toEqual([1, 1, 1]);
  });

  it("a new scan replaces the missing record", async () => {
    wireApi({ job: (id) => (id.startsWith("stale-") ? gone() : { id, status: "running", progress: 10 }) });
    handle.initialState = baseState({ catalogs: withResults, scanJobs: { ...PERSISTED } });
    render(<AppProvider><Host /></AppProvider>);
    await flush();
    openDiscovery();
    pasteSecret();
    fireEvent.click(scanButton());
    await flush();
    expect(latestState.operators.expiredScans || {}).toEqual({});
    await openScanStatus();
    for (const row of Object.values(cards())) expect(row.status).toMatch(/^Scanning… \d+%$/);
  });

  it("a failed job shows its reason and no percentage", async () => {
    wireApi({ job: (id) => ({ id, status: "failed", progress: 45, message: "Catalog image could not be pulled." }) });
    handle.initialState = baseState({ catalogs: withResults, scanJobs: { ...PERSISTED } });
    render(<AppProvider><Host /></AppProvider>);
    await flush();
    await openScanStatus();
    for (const row of Object.values(cards())) {
      expect(row.status).toBe("Failed");
      expect(row.detail).toContain("Catalog image could not be pulled.");
    }
  });
});
