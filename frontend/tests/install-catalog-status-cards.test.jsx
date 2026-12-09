/**
 * Install Scan Status uses the shared catalog status cards (v2.4.0 U5c-2, owner approval 2026-12-09).
 *
 *  - No simulated progress: a percentage only while a job is running, and it is exactly the server's `progress`.
 *  - Scan Status stays collapsible; it opens by itself when a catalog needs attention (failed, gone from the
 *    server, finished with nothing loaded), and closing it again is respected.
 *  - State transitions are announced politely (outside the collapsible section, so also while it is closed);
 *    percentage and detail changes are not.
 *  - The cards are a lazy chunk shared by every workflow, so Install's eager bundle does not carry them.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup, screen, fireEvent } from "@testing-library/react";
import React from "react";
import fs from "node:fs";
import path from "node:path";

import { makeStoreMock } from "./helpers/store-harness.jsx";
import { readCatalogCards, INSTALL_CATALOG_LABELS } from "./helpers/catalog-status-cards.js";
import { describeInstallCatalogScan, INSTALL_ATTENTION_STATES } from "../src/shared/installCatalogScanStatus.js";

const handle = vi.hoisted(() => ({ initialState: null }));
vi.mock("../src/store.jsx", async (importOriginal) => makeStoreMock(await importOriginal(), handle));
vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const { AppProvider, useApp } = await import("../src/store.jsx");
const { default: OperatorsStep } = await import("../src/steps/OperatorsStep.jsx");
await import("../src/components/CatalogStatusCard.jsx"); // the lazy chunk, loaded once so fake timers do not hold it
const { apiFetch } = await import("../src/api.js");

const MINOR = "4.22";
const JOBS = { redhat: "job-redhat", certified: "job-certified", community: "job-community" };
const OP = (c) => [{ id: `${c}:a`, name: `${c}-a`, defaultChannel: "stable" }];

describe("describeInstallCatalogScan (Install adapter, pure)", () => {
  const base = { job: undefined, tracked: false, expired: false, loaded: 0, version: MINOR, now: 10 * 60_000 };
  const d = (over) => describeInstallCatalogScan({ ...base, ...over });

  it("running: the server's own progress, only while running; no number when the server gave none", () => {
    expect(d({ job: { status: "running", progress: 37, message: "Listing operators." } })).toEqual({ state: "running", percent: 37, detail: "Listing operators." });
    expect(d({ job: { status: "running" } })).toEqual({ state: "running", percent: undefined, detail: "Scanning." });
    expect(d({ job: { status: "running", progress: 5, created_at: 7 * 60_000 } }).detail).toBe("Scanning. Started 3 min ago.");
    for (const status of ["queued", "completed", "failed", "cancelled"]) {
      expect(d({ job: { status, progress: 55 }, loaded: 1 }).percent).toBeUndefined();
    }
  });

  it("finished: Scanned only when operators are loaded for the selected minor", () => {
    expect(d({ job: { status: "completed", progress: 100 }, loaded: 3 })).toEqual({ state: "completed", detail: "3 operators loaded for OpenShift 4.22." });
    expect(d({ job: { status: "completed", progress: 100 }, loaded: 0 })).toEqual({ state: "nothingLoaded", detail: "The job finished, but no operators from this catalog are loaded for OpenShift 4.22." });
    expect(d({ loaded: 1 })).toEqual({ state: "completed", detail: "1 operator loaded for OpenShift 4.22 from the catalog cache." });
    expect(d({})).toEqual({ state: "notScanned", detail: "No catalog results for OpenShift 4.22 yet." });
  });

  it("missing (F-1): the 404 record, or an expired record with no newer job tracked; never 'failed'", () => {
    const missing = { state: "missing", detail: "Scan job no longer exists. Scan again to refresh this catalog." };
    expect(d({ job: { status: "failed", missing: true, error: "Scan job no longer exists." } })).toEqual(missing);
    expect(d({ expired: true })).toEqual(missing);
    expect(d({ expired: true, tracked: true }).state).toBe("checking"); // a newer scan replaces the record
  });

  it("failed, cancelled, queued, unreadable", () => {
    expect(d({ job: { status: "failed", message: "Pull failed.", output: "403" } })).toEqual({ state: "failed", detail: "Pull failed. — 403" });
    expect(d({ job: { status: "failed" } }).detail).toBe("The server reported no reason.");
    expect(d({ job: { status: "failed", message: "Server restarted while running." } }).detail)
      .toBe("Scan was interrupted by a server or page reload. Use Prefetch catalogs to run again.");
    expect(d({ job: { status: "cancelled" } }).state).toBe("cancelled");
    expect(d({ job: { status: "queued" } })).toEqual({ state: "queued", detail: "Queued on the server." });
    expect(d({ job: { status: "unknown" } }).state).toBe("checking");
    expect(d({ tracked: true })).toEqual({ state: "checking", detail: "Waiting for the server's first status." });
  });

  it("Install has no Stop, so it never claims stopping or stop-not-confirmed", () => {
    const states = ["queued", "running", "completed", "failed", "cancelled", "unknown"].map((status) => d({ job: { status }, loaded: 1 }).state);
    expect(states).not.toContain("stopping");
    expect(states).not.toContain("unconfirmed");
    expect([...INSTALL_ATTENTION_STATES].sort()).toEqual(["failed", "missing", "nothingLoaded"]);
  });
});

function baseState() {
  return {
    _schemaVersion: 3,
    version: { _schemaVersion: 3, selectedMinor: MINOR, selectedPatch: `${MINOR}.16`, selectedChannel: `stable-${MINOR}`, locked: true, confirmedByUser: true },
    release: { channel: MINOR, patchVersion: `${MINOR}.16`, confirmed: true },
    blueprint: { platform: "Bare Metal", arch: "x86_64", clusterName: "c", baseDomain: "example.com", confirmed: true },
    methodology: { method: "Agent-Based Installer" },
    credentials: {},
    operators: {
      selected: [], scenarios: {}, pendingScenarios: {}, scenarioAdded: {},
      catalogs: { redhat: OP("redhat"), certified: OP("certified"), community: OP("community") },
      version: MINOR, scanJobs: { ...JOBS }, stale: false, fastMode: false,
    },
    imagesetConfig: {}, reviewFlags: {},
    ui: { visitedSteps: { operators: true }, activeStepId: "operators" },
  };
}

/** `job(catalogId)` answers each poll; the server's cache always has one operator per catalog. */
function wireApi(job) {
  apiFetch.mockImplementation((p) => {
    const m = /^\/api\/jobs\/job-([a-z]+)$/.exec(p);
    if (m) {
      const r = job(m[1]);
      return r instanceof Error ? Promise.reject(r) : Promise.resolve({ id: `job-${m[1]}`, ...r });
    }
    if (p.startsWith("/api/operators/credentials")) return Promise.resolve({ available: false });
    if (p.startsWith("/api/operators/status")) return Promise.resolve({ redhat: OP("redhat"), certified: OP("certified"), community: OP("community") });
    return Promise.resolve({});
  });
}

async function flush(rounds = 25) {
  for (let i = 0; i < rounds; i++) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await Promise.resolve(); });
  }
}
async function poll() {
  await act(async () => { vi.advanceTimersByTime(4001); });
  await flush();
}
const toggle = () => screen.queryByRole("button", { name: /^(Expand|Collapse) Scan Status$/ });
const isOpen = () => toggle().getAttribute("aria-expanded") === "true";
/** The transition announcer sits beside the section, not inside the collapsible content. */
const announcer = () => document.querySelector(".sr-only[role='status'][aria-live='polite']");
const cards = () => {
  const rows = readCatalogCards();
  expect(Object.keys(rows).sort()).toEqual(INSTALL_CATALOG_LABELS);
  return rows;
};

describe("Install Scan Status with the shared cards", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("running: stays collapsed, shows exactly the server's percentage, and progress is never announced", async () => {
    let progress = 30;
    wireApi(() => ({ status: "running", progress, message: "Fetching catalog image." }));
    handle.initialState = baseState();
    render(<AppProvider><OperatorsStep /></AppProvider>);
    await flush();
    expect(isOpen()).toBe(false); // a running scan needs no attention
    expect(announcer()).toBeTruthy();
    const first = announcer().textContent;
    fireEvent.click(toggle());
    await flush();
    expect(Object.values(cards()).map((c) => c.status)).toEqual(["Scanning… 30%", "Scanning… 30%", "Scanning… 30%"]);
    expect(cards()["Red Hat"].detail).toBe("Fetching catalog image.");
    progress = 55;
    await poll();
    expect(cards()["Red Hat"].status).toBe("Scanning… 55%");
    expect(announcer().textContent).toBe(first); // a percentage moving is not a transition
    expect(announcer().textContent).not.toMatch(/%/);
  });

  it("a failure opens Scan Status by itself and is announced, even after the section was closed", async () => {
    let failed = false;
    wireApi((c) => (failed && c === "certified" ? { status: "failed", progress: 40, message: "Catalog image could not be pulled." } : { status: "running", progress: 20 }));
    handle.initialState = baseState();
    render(<AppProvider><OperatorsStep /></AppProvider>);
    await flush();
    expect(isOpen()).toBe(false);
    failed = true;
    await poll();
    expect(isOpen()).toBe(true);
    expect(announcer().textContent).toBe("Certified: Failed.");
    const row = cards().Certified;
    expect(row.status).toBe("Failed");
    expect(row.tone).toBe("WARNING");
    expect(row.detail).toBe("Catalog image could not be pulled.");
    // The user closes it: the same problem does not reopen it on every poll.
    fireEvent.click(toggle());
    await poll();
    expect(isOpen()).toBe(false);
  });

  it("a job gone from the server opens Scan Status and reads 'No longer on the server', not failed", async () => {
    wireApi(() => Object.assign(new Error("Job not found."), { status: 404 }));
    handle.initialState = baseState();
    render(<AppProvider><OperatorsStep /></AppProvider>);
    await flush();
    expect(isOpen()).toBe(true);
    for (const row of Object.values(cards())) {
      expect(row.status).toBe("No longer on the server");
      expect(row.detail).toBe("Scan job no longer exists. Scan again to refresh this catalog.");
    }
  });

  it("completion with operators loaded reads Scanned, is announced, and does not open the section", async () => {
    let done = false;
    wireApi(() => (done ? { status: "completed", progress: 100 } : { status: "running", progress: 60 }));
    handle.initialState = baseState();
    render(<AppProvider><OperatorsStep /></AppProvider>);
    await flush();
    done = true;
    await poll();
    expect(isOpen()).toBe(false);
    expect(announcer().textContent).toBe("Red Hat: Scanned. Certified: Scanned. Community: Scanned.");
    fireEvent.click(toggle());
    await flush();
    expect(Object.values(cards()).map((c) => c.status)).toEqual(["Scanned", "Scanned", "Scanned"]);
    expect(cards()["Red Hat"].detail).toBe("1 operator loaded for OpenShift 4.22.");
  });
});

describe("View job in Operations from Install's cards (v2.4.0 U5c-4)", () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("each card opens its own job in Install Operations; a job gone from the server has no link", async () => {
    wireApi((c) => (c === "community" ? Object.assign(new Error("Job not found."), { status: 404 }) : { status: "running", progress: 30 }));
    handle.initialState = baseState();
    const onNavigateToOperations = vi.fn();
    render(<AppProvider><OperatorsStep onNavigateToOperations={onNavigateToOperations} /></AppProvider>);
    await flush();
    if (!isOpen()) { fireEvent.click(toggle()); await flush(); }
    const link = screen.getByRole("button", { name: "View job in Operations (Certified)" });
    expect(link.textContent).toBe("View job in Operations");
    expect(screen.getByRole("button", { name: "View job in Operations (Red Hat)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "View job in Operations (Community)" })).toBeNull(); // no longer on the server
    fireEvent.click(link);
    expect(onNavigateToOperations).toHaveBeenCalledWith("job-certified");
  });

  it("without the shell's navigation it uses the same state route as Run oc-mirror (activeStepId + highlightJobId)", async () => {
    wireApi(() => ({ status: "completed", progress: 100 }));
    handle.initialState = baseState();
    let seen = null;
    const Probe = () => { seen = useApp().state; return null; };
    render(<AppProvider><Probe /><OperatorsStep /></AppProvider>);
    await flush();
    fireEvent.click(toggle());
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "View job in Operations (Red Hat)" }));
    await flush();
    expect(seen.ui).toMatchObject({ activeStepId: "operations", highlightJobId: "job-redhat" });
  });
});

describe("bundle coupling and removed simulation", () => {
  const src = (rel) => fs.readFileSync(path.join(__dirname, "..", "src", rel), "utf8");
  it("no workflow imports the card module statically: it stays its own lazy chunk", () => {
    for (const rel of ["steps/OperatorsStep.jsx", "mirroring/OperatorsSection.jsx"]) {
      expect(src(rel)).not.toMatch(/from\s+["'][./]*\/?components\/CatalogStatusCard\.jsx["']|from\s+["']\.\.\/components\/CatalogStatusCard\.jsx["']/);
      expect(src(rel)).toMatch(/LazyCatalogStatus\.jsx/);
    }
    expect(src("components/LazyCatalogStatus.jsx")).toMatch(/import\(["']\.\/CatalogStatusCard\.jsx["']\)/);
  });
  it("the simulated progress code is gone", () => {
    for (const rel of ["catalogScanProgress.js", "useCatalogScanProgress.js"]) {
      expect(fs.existsSync(path.join(__dirname, "..", "src", rel))).toBe(false);
    }
    expect(src("steps/OperatorsStep.jsx")).not.toMatch(/displayProgress|useCatalogScanProgress/);
  });
});
