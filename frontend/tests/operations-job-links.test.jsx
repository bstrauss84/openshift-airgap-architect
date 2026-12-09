/**
 * "View job in Operations" destinations (v2.4.0 U5c-4, owner approval 2026-12-09; F-6, F-7).
 *
 *  - Which jobs get a link: Install Operations lists every job; Mirroring Operations only Mirroring-tagged ones.
 *  - Install Operations on arrival: the job is selected, scrolled into view and focused; a job the server no longer
 *    has reads "Job no longer available"; operator-prefetch has a label (F-7).
 *  - Mirroring Operations on arrival: the same, including a Mirroring operation older than the newest 200 (F-6).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import { AppContext } from "../src/store.jsx";
import OperationsStep from "../src/steps/OperationsStep.jsx";
import MirroringOperations from "../src/mirroring/MirroringOperations.jsx";
import { viewJobAction, listedInInstallOperations, listedInMirroringOperations, jobWorkflowOf, VIEW_JOB_IN_OPERATIONS, JOB_NO_LONGER_AVAILABLE } from "../src/shared/operationsLink.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const tagged = (workflow) => JSON.stringify({ workflow, catalogMinor: "4.21" });

describe("which jobs get a link", () => {
  it("Install: any job the server still has; Mirroring: only Mirroring-tagged jobs", () => {
    const mirroring = { id: "j1", metadata_json: tagged("mirroring") };
    const install = { id: "j2", metadata_json: tagged("install") };
    const untagged = { id: "j3", metadata_json: null };
    expect(jobWorkflowOf(mirroring)).toBe("mirroring");
    expect(jobWorkflowOf({ metadata_json: "{not json" })).toBeNull();
    for (const j of [mirroring, install, untagged]) expect(listedInInstallOperations(j)).toBe(true);
    expect([mirroring, install, untagged].map(listedInMirroringOperations)).toEqual([true, false, false]);
    expect(listedInMirroringOperations({ id: "j4", workflow: "mirroring" })).toBe(true); // routeScanSession's record
    for (const gone of [{ ...mirroring, gone: true }, { ...mirroring, missing: true }, { status: "running" }, undefined]) {
      expect(listedInInstallOperations(gone)).toBe(false);
      expect(listedInMirroringOperations(gone)).toBe(false);
    }
  });

  it("the action carries the job id, a label naming the catalog, and opens that exact job", () => {
    const open = vi.fn();
    const a = viewJobAction({ id: "job-7", metadata_json: tagged("mirroring") }, "mirroring", "Certified", open);
    expect(a).toMatchObject({ label: VIEW_JOB_IN_OPERATIONS, ariaLabel: "View job in Operations (Certified)", jobId: "job-7" });
    a.onClick();
    expect(open).toHaveBeenCalledWith("job-7");
    expect(viewJobAction({ id: "job-7" }, "mirroring", "Certified", open)).toBeNull(); // untagged: not a Mirroring operation
    expect(viewJobAction({ id: "job-7" }, "install", "Certified", null)).toBeNull(); // no destination available
    expect(viewJobAction({ id: "job-7" }, "upgrade", "Certified", open)).toBeNull(); // no such Operations view
  });
});

const JOBS = [
  { id: "j-scan", type: "operator-scan", status: "completed", message: "done", progress: 100, created_at: 3, updated_at: 3 },
  { id: "j-prefetch", type: "operator-prefetch", status: "running", message: "Prefetching", progress: 20, created_at: 2, updated_at: 2 },
  { id: "j-run", type: "oc-mirror-run", status: "failed", message: "failed", progress: 100, created_at: 1, updated_at: 1 },
];

describe("Install Operations on arrival", () => {
  let known;
  beforeEach(() => {
    known = new Set(JOBS.map((j) => j.id));
    globalThis.EventSource = class { constructor() { this.close = vi.fn(); } addEventListener() {} };
    Element.prototype.scrollIntoView = vi.fn();
    vi.mocked(apiFetch).mockReset();
    vi.mocked(apiFetch).mockImplementation((path) => {
      if (path === "/api/jobs") return Promise.resolve({ jobs: JOBS });
      const m = path.match(/^\/api\/jobs\/([^/]+)$/);
      if (m) return known.has(m[1]) ? Promise.resolve({ id: m[1], status: "completed", output: "" }) : Promise.reject(Object.assign(new Error("Job not found."), { status: 404 }));
      return Promise.resolve({});
    });
  });
  afterEach(() => { cleanup(); delete globalThis.EventSource; });

  const mount = (highlightJobId) => {
    const updateState = vi.fn();
    render(<AppContext.Provider value={{ state: { ui: { highlightJobId } }, updateState }}><OperationsStep /></AppContext.Provider>);
    return updateState;
  };

  it("selects, scrolls to and focuses the linked job; the highlight is consumed once", async () => {
    const updateState = mount("j-prefetch");
    const row = document.getElementById("operations-job-j-prefetch") || (await waitFor(() => { const r = document.getElementById("operations-job-j-prefetch"); expect(r).toBeTruthy(); return r; }));
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(row.className).toContain("active");
    expect(row.getAttribute("role")).toBe("group");
    expect(row.getAttribute("aria-label")).toMatch(/^Operator prefetch, running/);
    expect(row.scrollIntoView).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Hide logs" })).toBeTruthy(); // its logs are open
    expect(updateState).toHaveBeenCalledWith({ ui: { highlightJobId: undefined } });
    expect(screen.queryByText(JOB_NO_LONGER_AVAILABLE, { exact: false })).toBeNull();
  });

  it("StrictMode (as the app runs): the arrival still resolves, for a listed and for a missing job", async () => {
    render(<React.StrictMode><AppContext.Provider value={{ state: { ui: { highlightJobId: "j-scan" } }, updateState: vi.fn() }}><OperationsStep /></AppContext.Provider></React.StrictMode>);
    await waitFor(() => expect(document.activeElement?.id).toBe("operations-job-j-scan"));
    cleanup();
    render(<React.StrictMode><AppContext.Provider value={{ state: { ui: { highlightJobId: "j-deleted" } }, updateState: vi.fn() }}><OperationsStep /></AppContext.Provider></React.StrictMode>);
    await waitFor(() => expect(document.activeElement?.classList.contains("operations-job-unavailable")).toBe(true));
  });

  it("F-7: operator-prefetch has a readable label, not its raw type", async () => {
    mount(undefined);
    expect(await screen.findByText("Operator prefetch")).toBeTruthy();
    expect(screen.queryByText("operator-prefetch")).toBeNull();
  });

  it("a job the server no longer has: 'Job no longer available', focused, nothing selected", async () => {
    mount("j-deleted");
    const note = await screen.findByText((_, el) => el?.classList?.contains("operations-job-unavailable"));
    expect(note.textContent).toMatch(/^Job no longer available\./);
    expect(note.getAttribute("role")).toBe("status");
    await waitFor(() => expect(document.activeElement).toBe(note));
    expect(document.querySelector(".card.active")).toBeNull();
  });

  it("a job not in the list yet (just started) is asked for directly and selected, not called unavailable", async () => {
    known.add("j-new");
    const listed = [...JOBS];
    vi.mocked(apiFetch).mockImplementation((path) => {
      if (path === "/api/jobs") return Promise.resolve({ jobs: listed });
      const m = path.match(/^\/api\/jobs\/([^/]+)$/);
      if (m) { listed.unshift({ id: "j-new", type: "operator-scan", status: "running", progress: 5, created_at: 9 }); return Promise.resolve({ id: m[1], status: "running" }); }
      return Promise.resolve({});
    });
    mount("j-new");
    await waitFor(() => expect(document.activeElement?.id).toBe("operations-job-j-new"));
    expect(document.querySelector(".operations-job-unavailable")).toBeNull();
  });
});

const OPS = [
  { jobId: "op-scan-rh", kind: "catalog-scan", title: "Catalog scan · Red Hat", status: "completed", profileId: "p1", profileExists: true, profileName: "Prod", createdAt: 2 },
  { jobId: "op-run", kind: "run", title: "oc-mirror run", status: "completed", profileId: "p1", profileExists: true, profileName: "Prod", createdAt: 1 },
];

describe("Mirroring Operations on arrival", () => {
  let operations;
  beforeEach(() => {
    operations = { "op-scan-rh": OPS[0], "op-run": OPS[1], "op-old": { ...OPS[0], jobId: "op-old", title: "Catalog scan · Community (older)" } };
    Element.prototype.scrollIntoView = vi.fn();
    vi.mocked(apiFetch).mockReset();
    vi.mocked(apiFetch).mockImplementation((path) => {
      if (path === "/api/mirroring/operations") return Promise.resolve({ operations: OPS });
      let m = path.match(/^\/api\/mirroring\/operations\/([^/]+)$/);
      if (m) {
        const op = operations[decodeURIComponent(m[1])];
        return op ? Promise.resolve({ operation: op }) : Promise.reject(Object.assign(new Error("No Mirroring operation with that id."), { status: 404 }));
      }
      m = path.match(/^\/api\/jobs\/([^/]+)$/);
      if (m) return Promise.resolve({ id: m[1], status: "completed", output: "" });
      if (/\/runs$/.test(path)) return Promise.resolve({ runs: [] });
      return Promise.resolve({});
    });
  });
  afterEach(cleanup);
  const mount = (selectedJobId, onSelect = vi.fn()) => {
    render(<MirroringOperations profiles={[{ id: "p1", name: "Prod" }]} selectedJobId={selectedJobId} onSelect={onSelect} onOpenProfile={vi.fn()} />);
    return onSelect;
  };

  it("a listed job: selected, scrolled into view and focused in the list; its details shown", async () => {
    mount("op-scan-rh");
    const item = await screen.findByRole("button", { name: /Catalog scan · Red Hat/ });
    await waitFor(() => expect(document.activeElement).toBe(item));
    expect(item.getAttribute("aria-pressed")).toBe("true");
    expect(item.scrollIntoView).toHaveBeenCalled();
    expect(await screen.findByRole("heading", { level: 3, name: "Catalog scan · Red Hat" })).toBeTruthy();
  });

  it("F-6: a Mirroring operation older than the newest 200 is read on its own and shown, its heading focused", async () => {
    mount("op-old");
    const heading = await screen.findByRole("heading", { level: 3, name: "Catalog scan · Community (older)" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.queryByText("Choose an operation")).toBeNull();
  });

  it("a job that is gone, or not a Mirroring operation: 'Job no longer available', focused; never 'Choose an operation'", async () => {
    mount("op-deleted");
    const card = await screen.findByRole("status", { name: JOB_NO_LONGER_AVAILABLE });
    await waitFor(() => expect(document.activeElement).toBe(card));
    expect(screen.queryByText("Choose an operation")).toBeNull();
  });

  it("StrictMode (as the app runs): an older operation and a missing one still resolve", async () => {
    render(<React.StrictMode><MirroringOperations profiles={[]} selectedJobId="op-old" onSelect={vi.fn()} onOpenProfile={vi.fn()} /></React.StrictMode>);
    expect(await screen.findByRole("heading", { level: 3, name: "Catalog scan · Community (older)" })).toBeTruthy();
    cleanup();
    render(<React.StrictMode><MirroringOperations profiles={[]} selectedJobId="op-deleted" onSelect={vi.fn()} onOpenProfile={vi.fn()} /></React.StrictMode>);
    expect(await screen.findByRole("status", { name: JOB_NO_LONGER_AVAILABLE })).toBeTruthy();
  });

  it("choosing another entry afterwards is ordinary selection: focus is not moved away from the clicked entry", async () => {
    const onSelect = mount("op-deleted");
    await screen.findByRole("status", { name: JOB_NO_LONGER_AVAILABLE });
    const run = screen.getByRole("button", { name: /oc-mirror run/ });
    run.focus();
    fireEvent.click(run);
    expect(onSelect).toHaveBeenCalledWith("op-run");
    expect(document.activeElement).toBe(run);
  });
});
