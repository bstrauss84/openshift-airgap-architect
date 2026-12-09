/**
 * Cross-workflow catalog scan: Install and Mirroring watching ONE shared server job (v2.4.0, owner QA 2026-12-04).
 *
 * The owner could not race two real scans by hand (a repeat scan takes seconds), so this drives both workflows at once
 * against one fake server that behaves like the real one: a request for a catalog and minor already queued or running
 * attaches to the running job (`reused`), Stop cancels the job for every consumer, and a second stop answers 404.
 * Time is fake and advanced explicitly; jobs change state only through the test or a stop request.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup, within } from "@testing-library/react";

const harness = vi.hoisted(() => ({ initialState: null }));
vi.mock("../src/store.jsx", async (importOriginal) => {
  const { makeStoreMock } = await import("./helpers/store-harness.jsx");
  return makeStoreMock(await importOriginal(), harness);
});
vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
vi.mock("../src/mirroring/MirroringRunPanel.jsx", () => ({ default: () => null }));

const { AppProvider } = await import("../src/store.jsx");
const { default: OperatorsStep } = await import("../src/steps/OperatorsStep.jsx");
const { default: OperatorsSection } = await import("../src/mirroring/OperatorsSection.jsx");
const { scanTiming, _resetScanSessionsForTests } = await import("../src/mirroring/useProfileCatalogs.js");
const { _resetSourceCredentialsForTests } = await import("../src/mirroring/sourceCredentialSession.js");
const { apiFetch } = await import("../src/api.js");

const MINOR = "4.22";
const installState = () => ({
  _schemaVersion: 3,
  version: { _schemaVersion: 3, selectedMinor: MINOR, selectedPatch: `${MINOR}.16`, selectedChannel: `stable-${MINOR}`, locked: true, confirmedByUser: true },
  release: { channel: MINOR, patchVersion: `${MINOR}.16`, confirmed: true },
  blueprint: { platform: "Bare Metal", arch: "x86_64", clusterName: "c", baseDomain: "example.com", confirmed: true },
  methodology: { method: "Agent-Based Installer" },
  credentials: {},
  operators: { selected: [], scenarios: {}, pendingScenarios: {}, scenarioAdded: {}, catalogs: { redhat: [], certified: [], community: [] }, version: MINOR, scanJobs: {}, stale: false, fastMode: false },
  imagesetConfig: {},
  reviewFlags: {},
  ui: { visitedSteps: { operators: true }, activeStepId: "operators" }
});
const profile = { id: "p-xwf", name: "p-xwf", updatedAt: 1, content: { platform: false, operators: true, additionalImages: false }, platform: { release: {}, version: {} }, operators: { catalogMinor: MINOR, catalogMinorSource: "user", selected: [] }, additionalImages: [], paths: {} };

let fake;
beforeEach(() => {
  fake = { jobs: {}, seq: 0, posts: [], stops: [], polls: {} };
  vi.useFakeTimers();
  _resetScanSessionsForTests();
  _resetSourceCredentialsForTests();
  sessionStorage.clear();
  scanTiming.pollMs = 1000;
  scanTiming.stopConfirmMs = 5000;
  harness.initialState = installState();
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((path, opts = {}) => {
    const method = opts.method || "GET";
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    if (/\/runs$/.test(path)) return Promise.resolve({ runs: [], activeVerification: null });
    if (path === "/api/secrets/rh-pull-secret" || path === "/api/operators/credentials") return Promise.resolve({ available: true });
    if (path.startsWith("/api/operators/status")) return Promise.resolve({});
    if (path === "/api/operators/scan" && method === "POST") {
      fake.posts.push(body);
      // Install names no catalogMinor: the server uses the Install state's minor.
      const minor = body.catalogMinor || MINOR;
      const jobs = {};
      const reused = [];
      for (const c of ["redhat", "certified", "community"]) {
        const live = Object.values(fake.jobs).find((j) => j.minor === minor && j.catalog === c && j.status === "running");
        if (live) { jobs[c] = live.id; reused.push(c); continue; }
        const id = `job-${c}-${++fake.seq}`;
        fake.jobs[id] = { id, minor, catalog: c, status: "running", progress: 20, initiator: body.profileId ? "mirroring" : "install" };
        jobs[c] = id;
      }
      return Promise.resolve({ jobs, reused });
    }
    let m = path.match(/^\/api\/jobs\/([^/]+)\/stop$/);
    if (m) {
      fake.stops.push(m[1]);
      const j = fake.jobs[m[1]];
      if (!j || j.status !== "running") return Promise.reject(Object.assign(new Error("Job not running."), { status: 404 }));
      Object.assign(j, { status: "cancelled", progress: 0, message: "Stopped by user." });
      return Promise.resolve({ ok: true });
    }
    m = path.match(/^\/api\/jobs\/([^/]+)$/);
    if (m) {
      fake.polls[m[1]] = (fake.polls[m[1]] || 0) + 1;
      const j = fake.jobs[m[1]];
      return j ? Promise.resolve({ ...j }) : Promise.reject(Object.assign(new Error("Job not found"), { status: 404 }));
    }
    if (/^\/api\/mirroring\/profiles\//.test(path) && method === "POST") return Promise.resolve({ ...profile, ...(body || {}) });
    return Promise.resolve({});
  });
});
afterEach(() => { cleanup(); vi.useRealTimers(); scanTiming.pollMs = 4000; scanTiming.stopConfirmMs = 15000; });

const flush = async (n = 30) => { for (let i = 0; i < n; i++) await act(async () => { await Promise.resolve(); }); };
const advance = async (ms) => { await act(async () => { vi.advanceTimersByTime(ms); }); await flush(); };

function Both() {
  const [p, setP] = useState(profile);
  return (
    <>
      <section data-testid="install"><AppProvider><OperatorsStep /></AppProvider></section>
      <section data-testid="mirroring"><OperatorsSection profile={p} onProfileChanged={(u) => setP((x) => ({ ...x, ...u }))} /></section>
    </>
  );
}
const install = () => within(screen.getByTestId("install"));
const mirroring = () => within(screen.getByTestId("mirroring"));
const cards = (scope) => Object.fromEntries([...scope.querySelectorAll(".scan-status-card")].map((c) => [c.querySelector("strong").textContent, c.querySelector(".scan-status-progress").textContent]));
/** Mirroring's shared status cards (v2.4.0 U5c-1): the badge text per catalog. Install keeps its own rows. */
const mirroringCards = (scope) => Object.fromEntries([...scope.querySelectorAll(".catalog-status-card")].map((c) => [c.querySelector("strong").textContent, c.querySelector(".catalog-status-badge").textContent]));

describe("Install and Mirroring share one scan job", () => {
  it("Install attaches to Mirroring's running scan; Mirroring's Stop is shown accurately in both, with no duplicate work", async () => {
    // Mirroring starts the scan first (Install has auto-scan suppressed until then by fast mode).
    harness.initialState = { ...installState(), operators: { ...installState().operators, fastMode: true } };
    render(<Both />);
    await flush();
    const sw = mirroring().queryByRole("switch", { name: /mounted into the container/ });
    if (sw && sw.getAttribute("aria-checked") !== "true") fireEvent.click(sw);
    await flush();
    fireEvent.click(mirroring().getByRole("button", { name: /Scan catalogs/ }));
    await flush();
    expect(fake.posts).toHaveLength(1);
    const mirroringJobs = Object.keys(fake.jobs);
    expect(mirroringJobs).toHaveLength(3);

    // Install requests the same minor: it attaches to the running jobs instead of starting new ones.
    const expandSel = install().queryByRole("button", { name: "Expand Operator Catalog Selection" });
    if (expandSel) fireEvent.click(expandSel);
    const expandDisc = install().queryByRole("button", { name: "Expand Discovery options" });
    if (expandDisc) fireEvent.click(expandDisc);
    fireEvent.click(install().getByRole("button", { name: "Scan catalogs" }));
    await flush();
    expect(fake.posts).toHaveLength(2);
    expect(fake.posts[1]).not.toHaveProperty("catalogMinor"); // Install's own request shape and credential choice
    expect(fake.posts[1]).not.toHaveProperty("profileId");
    expect(fake.posts[1]).not.toHaveProperty("rhAuthSource");
    expect(Object.keys(fake.jobs)).toEqual(mirroringJobs); // no second set of jobs
    await advance(4001);
    expect(install().getByRole("button", { name: "Scanning…" })).toBeDisabled();

    // Mirroring stops its scan (job-wide on the server).
    fireEvent.click(mirroring().getByRole("button", { name: "Stop scan" }));
    await flush();
    await advance(1000);
    expect(Object.values(fake.jobs).every((j) => j.status === "cancelled")).toBe(true);
    expect(fake.stops.sort()).toEqual([...mirroringJobs].sort()); // only Mirroring stopped; Install has no Stop
    expect(Object.values(mirroringCards(screen.getByTestId("mirroring")))).toEqual(["Stopped", "Stopped", "Stopped"]);
    expect(mirroring().getByText(/was stopped\. Nothing from it will be applied/)).toBeTruthy();

    // Install's next poll reads the job's own status: cancelled rows, no percentage, buttons available, polling over.
    await advance(4001);
    const statusBtn = install().queryByRole("button", { name: "Expand Scan Status" });
    if (statusBtn) fireEvent.click(statusBtn);
    expect(Object.values(cards(screen.getByTestId("install")))).toEqual(["cancelled", "cancelled", "cancelled"]);
    expect(install().getByRole("button", { name: "Scan catalogs" })).toBeEnabled();
    const pollsAfterCancel = { ...fake.polls };
    await advance(30000);
    expect(fake.polls).toEqual(pollsAfterCancel); // neither workflow keeps polling a final job
    expect(fake.posts).toHaveLength(2);
  });
});
