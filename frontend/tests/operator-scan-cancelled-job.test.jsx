/**
 * Install catalog scans: a job cancelled elsewhere ends the polling and shows as cancelled (v2.4.0 cross-workflow
 * scan audit, owner QA 2026-12-04).
 *
 * The server shares one scan job per catalog and minor between workflows (a second request attaches to the running
 * job), so a scan Install is watching can be stopped from Mirroring, Upgrade or Operations. Defect on the U1 build:
 * Install treated only "completed" and "failed" as final, so a "cancelled" job kept being polled every 4 seconds until
 * the 10-minute cap, and its row showed the locally simulated progress ("cancelled • 41%", still growing).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup, screen, fireEvent } from "@testing-library/react";
import React from "react";

import { makeStoreMock } from "./helpers/store-harness.jsx";
import { readCatalogCards, INSTALL_CATALOG_LABELS } from "./helpers/catalog-status-cards.js";

const handle = vi.hoisted(() => ({ initialState: null }));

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

const MINOR = "4.22";
const JOB_IDS = { redhat: "stale-job-redhat", certified: "stale-job-certified", community: "stale-job-community" };

/**
 * A locked 4.22 run that already has catalog results AND three persisted scan
 * job ids. Results are present deliberately: it makes the mount-time catalog
 * refetch and the auto-scan both short-circuit, so the ONLY requests this test
 * can observe are the job polls it is measuring.
 */
function stateWithPersistedScanJobs(scanJobs = { ...JOB_IDS }) {
  return {
    _schemaVersion: 3,
    version: {
      _schemaVersion: 3,
      selectedMinor: MINOR,
      selectedPatch: `${MINOR}.16`,
      selectedChannel: `stable-${MINOR}`,
      locked: true,
      confirmedByUser: true,
    },
    release: { channel: MINOR, patchVersion: `${MINOR}.16`, confirmed: true },
    blueprint: { platform: "Bare Metal", arch: "x86_64", clusterName: "c", baseDomain: "example.com", confirmed: true },
    methodology: { method: "Agent-Based Installer" },
    credentials: { redHatPullSecretConfigured: true },
    operators: {
      selected: [],
      scenarios: {},
      pendingScenarios: {},
      scenarioAdded: {},
      catalogs: {
        redhat: [{ id: "op-1", name: "cluster-logging", defaultChannel: "stable" }],
        certified: [],
        community: [],
      },
      version: MINOR,
      scanJobs,
      stale: false,
      fastMode: false,
    },
    imagesetConfig: {},
    reviewFlags: {},
    ui: { visitedSteps: { operators: true }, activeStepId: "operators" },
  };
}

let latestState = null;
const StateProbe = () => {
  const { state } = useApp();
  latestState = state;
  return null;
};

/** Count every `/api/jobs/<id>` request, with a controllable response. */
function wireApi(jobRespond) {
  const pollsById = {};
  apiFetch.mockImplementation((path) => {
    const m = /^\/api\/jobs\/([^/?]+)$/.exec(path);
    if (m) {
      pollsById[m[1]] = (pollsById[m[1]] || 0) + 1;
      return jobRespond(m[1], pollsById[m[1]]);
    }
    // `available: false` keeps the auto-scan effect from starting a NEW scan
    // once the stale ids are cleared, which would add requests this test is
    // not measuring.
    if (path.startsWith("/api/operators/credentials")) return Promise.resolve({ available: false });
    if (path.startsWith("/api/operators/status")) {
      // What the fixture already holds: the server's cache has the Red Hat operator.
      return Promise.resolve({ redhat: [{ id: "op-1", name: "cluster-logging", defaultChannel: "stable" }], certified: [], community: [] });
    }
    return Promise.resolve({});
  });
  return pollsById;
}

const gone = () => Promise.reject(Object.assign(new Error("Job not found."), { status: 404 }));
const flaky = () => Promise.reject(Object.assign(new Error("Bad gateway"), { status: 502 }));

/** Let every pending promise settle without advancing the clock. */
async function flush(rounds = 25) {
  for (let i = 0; i < rounds; i++) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function advance(ms) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
  await flush();
}

function mount() {
  return render(
    <AppProvider>
      <StateProbe />
      <OperatorsStep />
    </AppProvider>
  );
}


/** The Scan Status section starts collapsed when nothing failed; open it to read the rows. */
const openScanStatus = async () => { const b = screen.queryByRole("button", { name: "Expand Scan Status" }); if (b) fireEvent.click(b); await flush(); };
/** Badge text per catalog from the shared cards (v2.4.0 U5c-2); all three are always present. */
const scanCards = () => {
  const rows = readCatalogCards();
  expect(Object.keys(rows).sort()).toEqual(INSTALL_CATALOG_LABELS);
  return Object.fromEntries(Object.entries(rows).map(([label, row]) => [label, row.status]));
};

describe("Install: a scan job cancelled elsewhere", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    latestState = null;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("defect: polling stops once every job is final, cancelled included", async () => {
    // Running on the first poll, then cancelled (Stop in another workflow or in Operations).
    const polls = wireApi((id, n) => Promise.resolve(n === 1 ? { id, status: "running", progress: 30 } : { id, status: "cancelled", progress: 0, message: "Stopped by user." }));
    handle.initialState = stateWithPersistedScanJobs();
    mount();
    await flush();
    await advance(4001);
    expect(polls).toEqual({ "stale-job-redhat": 2, "stale-job-certified": 2, "stale-job-community": 2 });
    await advance(4001);
    await advance(30000);
    expect(polls).toEqual({ "stale-job-redhat": 2, "stale-job-certified": 2, "stale-job-community": 2 });
  });

  it("defect: a cancelled row shows cancelled, not a simulated percentage", async () => {
    wireApi((id, n) => Promise.resolve(n === 1 ? { id, status: "running", progress: 30, created_at: Date.now() } : { id, status: "cancelled", progress: 0, message: "Stopped by user." }));
    handle.initialState = stateWithPersistedScanJobs();
    mount();
    await flush();
    await advance(60000); // the progress simulation would have moved on by now
    await advance(4001);
    await openScanStatus();
    const cards = scanCards();
    for (const text of Object.values(cards)) expect(text).toBe("Stopped");
  });

  it("keeps: a completed job whose operators are loaded reads Scanned; a running one shows the server's progress", async () => {
    wireApi((id) => Promise.resolve(id.includes("redhat") ? { id, status: "completed", progress: 100 } : { id, status: "running", progress: 30 }));
    handle.initialState = stateWithPersistedScanJobs();
    mount();
    await flush();
    await openScanStatus();
    const cards = scanCards();
    expect(cards["Red Hat"]).toBe("Scanned"); // the fixture has Red Hat operators loaded
    expect(cards.Certified).toBe("Scanning… 30%"); // exactly the server's progress, never a simulated number
  });

  it("defect: while scan jobs are running the scan buttons say so and cannot start another scan", async () => {
    wireApi((id) => Promise.resolve({ id, status: "running", progress: 30 }));
    handle.initialState = stateWithPersistedScanJobs();
    mount();
    await flush();
    for (const name of ["Expand Operator Catalog Selection", "Expand Discovery options"]) {
      const expand = screen.queryByRole("button", { name });
      if (expand) fireEvent.click(expand);
    }
    const scanBtn = screen.getByRole("button", { name: "Scanning…" });
    expect(scanBtn).toBeDisabled();
    expect(screen.getByRole("button", { name: /Prefetch catalogs/ })).toBeDisabled();
  });
});
