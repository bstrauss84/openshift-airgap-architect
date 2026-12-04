/**
 * DOC-231 (owner QA 2026-12-04, CHANGE NEEDED) — "Stop scanning" must show each catalog job's real outcome.
 *
 * Defect on the first U1 build: Stop sent POST /api/jobs/:id/stop, ignored the answer, and labelled the minor
 * "Stopped." without reading the jobs again, so the Red Hat / Certified / Community rows kept their last polled
 * "running 40%" (now shown, as in Mirroring and Install, as "running • 40%") and "Scan again" appeared beside rows that still said running. A job that had already completed was
 * also reported as stopped. These tests drive a fake server whose jobs change state only when the test (or a stop
 * request) changes them, so no assertion depends on timing.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup, act } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import ContentTab from "../src/upgrade/ContentTab.jsx";
import { scanTiming, _resetAutoScanForTests } from "../src/upgrade/RouteCatalogScan.jsx";
import { _resetSourceCredentialsForTests, setSourceCredential, planCredentialKey } from "../src/mirroring/sourceCredentialSession.js";
import { _resetScanSessionsForTests } from "../src/mirroring/useProfileCatalogs.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
vi.mock("../src/mirroring/MirroringRunPanel.jsx", () => ({ default: () => null }));

const RH = JSON.stringify({ auths: { "registry.redhat.io": { auth: btoa(["u", "stop-canary"].join(":")) } } });
const img = (m) => `registry.redhat.io/redhat/redhat-operator-index:v${m}`;
const op = (name, minor) => ({ id: `${img(minor)}::${name}`, name, catalog: "redhat", catalogImage: img(minor), defaultChannel: "stable", sources: ["manual"] });
const PLAN_ID = "u-stopcheck001";
const profile = (id, minor) => ({
  id, name: id, updatedAt: 1, ownedBy: { workflow: "upgrade", planId: PLAN_ID, stageId: id.slice(2) },
  content: { platform: true, operators: true, additionalImages: false },
  platform: { release: { channel: minor, patchVersion: `${minor}.1` }, version: { selectedMinor: minor, locked: true } },
  operators: { catalogMinor: minor, catalogMinorSource: "platform", selected: [op("kiali-ossm", minor)] }, additionalImages: [],
  catalogReconciliation: { platformMinor: minor, catalogMinor: minor, source: "platform", conflict: false }, paths: {}
});
const view = (id, release, minor) => ({ id, release, minor, linkedProfileId: `p-${id}`, content: { state: "planned", evidence: [] }, clusterUpdated: "none" });
const full = () => ({ redhat: { results: [{ name: "kiali-ossm", defaultChannel: "stable" }], updatedAt: Date.now() }, certified: { results: [], updatedAt: Date.now() }, community: { results: [], updatedAt: Date.now() } });
const plan = {
  id: PLAN_ID, name: "Prod", kind: "planned", path: { path: ["4.20.8", "4.20.46", "4.21.42", "4.22.22"], hops: [] },
  stages: [{ id: "s1", release: "4.20.46" }, { id: "s2", release: "4.21.42" }, { id: "s3", release: "4.22.22" }],
  stageViews: [view("s1", "4.20.46", "4.20"), view("s2", "4.21.42", "4.21"), view("s3", "4.22.22", "4.22")], operatorIntent: []
};

let fake;
beforeEach(() => {
  // jobs: id -> { minor, kind, status, progress }. A job changes state only through the test or a stop request.
  // stopMode: "confirm" (the server cancels a running job), "hold" (the stop request does not answer until released),
  // "ignore" (the server answers ok but the job keeps running: an unconfirmed stop).
  fake = { status: { "4.20": full() }, scanPosts: [], jobs: {}, seq: 0, stops: [], stopMode: "confirm", held: [], statusLoads: [] };
  sessionStorage.clear();
  _resetSourceCredentialsForTests();
  _resetAutoScanForTests();
  _resetScanSessionsForTests();
  scanTiming.pollMs = 10;
  scanTiming.stopConfirmMs = 200;
  setSourceCredential(planCredentialKey(PLAN_ID), { secret: RH }, "scan");
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((p, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    if (p === "/api/mirroring") return Promise.resolve({ profiles: [profile("p-s1", "4.20"), profile("p-s2", "4.21"), profile("p-s3", "4.22")] });
    let m = p.match(/^\/api\/operators\/status\?version=(.+)$/);
    if (m) { const v = decodeURIComponent(m[1]); fake.statusLoads.push(v); return Promise.resolve(fake.status[v] || {}); }
    if (p === "/api/operators/scan") {
      fake.scanPosts.push(body);
      const jobs = {};
      for (const k of body.catalogs || ["redhat", "certified", "community"]) {
        const id = `j-${body.catalogMinor}-${k}-${++fake.seq}`;
        fake.jobs[id] = { minor: body.catalogMinor, kind: k, status: "running", progress: 40 };
        jobs[k] = id;
      }
      return Promise.resolve({ jobs, reused: [] });
    }
    m = p.match(/^\/api\/jobs\/([^/]+)\/stop$/);
    if (m) {
      const id = m[1];
      fake.stops.push(id);
      const answer = () => {
        const j = fake.jobs[id];
        if (!j || j.status !== "running") return Promise.reject(Object.assign(new Error("Job not running."), { status: 404 }));
        if (fake.stopMode !== "ignore") Object.assign(j, { status: "cancelled", progress: 0, message: "Stopped by user." });
        return Promise.resolve({ ok: true });
      };
      if (fake.stopMode === "hold") return new Promise((resolve, reject) => fake.held.push(() => answer().then(resolve, reject)));
      return answer();
    }
    m = p.match(/^\/api\/jobs\/([^/]+)$/);
    if (m) { const j = fake.jobs[m[1]]; return Promise.resolve({ status: j.status, progress: j.progress, message: j.message || "" }); }
    if (/\/runs$/.test(p)) return Promise.resolve({ runs: [], activeVerification: null });
    return Promise.resolve({});
  });
});
afterEach(() => { cleanup(); scanTiming.pollMs = 2000; scanTiming.stopConfirmMs = 15000; });

const settle = (ms = 150) => act(() => new Promise((r) => setTimeout(r, ms)));
const mount = () => render(<ContentTab plan={plan} onPlanChanged={() => {}} credentialKey={planCredentialKey(PLAN_ID)} />);
const panel = () => screen.findByRole("region", { name: "Catalog data and pull secret" });
const row = (p, minor) => within(p).getByText(`OpenShift ${minor}`).closest("li");
/** The per-catalog lines under "Catalog images" for a minor. */
const catalogLines = (p, minor) => [...row(p, minor).querySelectorAll(".upgrade-scan-details li")].map((li) => li.textContent);
const jobsOf = (minor) => Object.values(fake.jobs).filter((j) => j.minor === minor);
const startAll = async () => {
  const p = await panel();
  await waitFor(() => expect(within(p).getByRole("button", { name: /Scan 2 catalog sets not yet scanned/ })).toBeEnabled());
  fireEvent.click(within(p).getByRole("button", { name: /Scan 2 catalog sets not yet scanned/ }));
  await waitFor(() => expect(within(row(p, "4.21")).getByText(/Scanning… 40%/)).toBeInTheDocument());
  return p;
};

describe("Stop scanning shows the jobs' real outcome (DOC-231)", () => {
  it("defect: after a confirmed stop no catalog row still says running, and each shows the server's cancelled status", async () => {
    mount();
    const p = await startAll();
    expect(catalogLines(p, "4.21").join(" ")).toMatch(/running • 40%/);
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
    const lines = catalogLines(p, "4.21");
    expect(lines.join(" ")).not.toMatch(/running|40%/);
    expect(lines.filter((l) => / — cancelled$/.test(l))).toHaveLength(3);
    expect(jobsOf("4.21").every((j) => j.status === "cancelled")).toBe(true);
  });

  it("defect: while the server has not yet confirmed the stop, the minor says Stopping… and offers no scan button", async () => {
    fake.stopMode = "hold";
    mount();
    const p = await startAll();
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Stopping…/)).toBeInTheDocument());
    expect(within(row(p, "4.21")).queryByRole("button", { name: /Scan|Rescan/ })).toBeNull();
    expect(within(p).queryByRole("button", { name: /Scan \d catalog set/ })).toBeNull();
    // The server confirms: only now is the minor Stopped.
    act(() => { for (const release of fake.held.splice(0)) release(); });
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
    expect(catalogLines(p, "4.21").join(" ")).not.toMatch(/running/);
  });

  it("defect: a catalog that finished before Stop is reported as completed, not stopped, and its results are loaded", async () => {
    mount();
    const p = await startAll();
    const [redhat] = jobsOf("4.21");
    Object.assign(redhat, { status: "completed", progress: 100 });
    fake.status["4.21"] = { redhat: full().redhat };
    fake.statusLoads = [];
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
    const lines = catalogLines(p, "4.21");
    expect(lines.filter((l) => / — completed$/.test(l))).toHaveLength(1);
    expect(lines.filter((l) => / — cancelled$/.test(l))).toHaveLength(2);
    expect(within(row(p, "4.21")).getByText(/Red Hat finished before the stop/)).toBeInTheDocument();
    await waitFor(() => expect(fake.statusLoads).toContain("4.21"));
  });

  it("a Stop that arrives after every job already finished reports the scan's own outcome, not a stop", async () => {
    mount();
    const p = await startAll();
    for (const j of jobsOf("4.21")) Object.assign(j, { status: "completed", progress: 100 });
    fake.status["4.21"] = full();
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Scanned \d+ min ago/)).toBeInTheDocument());
    expect(within(row(p, "4.21")).queryByText(/^Stopped/)).toBeNull();
    expect(catalogLines(p, "4.21").filter((l) => / — completed$/.test(l))).toHaveLength(3);
  });

  it("defect: a stop the server does not confirm is reported as unconfirmed, never as Stopped", async () => {
    fake.stopMode = "ignore";
    mount();
    const p = await startAll();
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Stop not confirmed/)).toBeInTheDocument(), { timeout: 2000 });
    expect(within(row(p, "4.21")).queryByText(/^Stopped/)).toBeNull();
    expect(catalogLines(p, "4.21").join(" ")).toMatch(/running/); // the truth: the server still says running
  });

  it("defect: a queued minor that never started is labelled differently from a started minor that was stopped", async () => {
    mount();
    const p = await startAll();
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
    expect(within(row(p, "4.22")).getByText("Not started — stopped before it began")).toBeInTheDocument();
    expect(within(row(p, "4.22")).queryByText(/^Stopped/)).toBeNull();
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21"]);
  });

  it("navigation while stopping, then Scan again: consistent statuses and exactly one new set of jobs", async () => {
    fake.stopMode = "hold";
    const first = mount();
    const p1 = await startAll();
    fireEvent.click(within(p1).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p1, "4.21")).getByText(/Stopping…/)).toBeInTheDocument());
    first.unmount();
    mount();
    let p = await panel();
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Stopping…/)).toBeInTheDocument());
    act(() => { for (const release of fake.held.splice(0)) release(); });
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
    fake.stopMode = "confirm";
    fireEvent.click(within(row(p, "4.21")).getByRole("button", { name: "Scan" }));
    await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21", "4.21"]));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Scanning… 40%/)).toBeInTheDocument());
    // The new scan's rows come from the new jobs, not from the stopped ones.
    expect(catalogLines(p, "4.21").filter((l) => /running • 40%/.test(l))).toHaveLength(3);
    await settle(100);
    expect(fake.scanPosts.length).toBe(2);
    expect(fake.stops.length).toBe(3);
  });
});
