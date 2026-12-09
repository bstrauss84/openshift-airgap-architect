/**
 * DOC-231 (owner QA 2026-12-04, CHANGE NEEDED) — "Stop scanning" must show each catalog job's real outcome.
 *
 * Defect on the first U1 build: Stop sent POST /api/jobs/:id/stop, ignored the answer, and labelled the minor
 * "Stopped." without reading the jobs again, so the Red Hat / Certified / Community rows kept their last polled
 * "running 40%" (now shown on the shared catalog cards as "Scanning… 40%", v2.4.0 U5c-3) and "Scan again" appeared beside rows that still said running. A job that had already completed was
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
import { readCatalogCards } from "./helpers/catalog-status-cards.js";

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
        // Tagged as the server tags it: a scan sent with the stage's profile is a Mirroring job; otherwise untagged.
        fake.jobs[id] = { minor: body.catalogMinor, kind: k, status: "running", progress: 40, metadata_json: body.profileId && !fake.untagged ? JSON.stringify({ workflow: "mirroring", profileId: body.profileId, catalogMinor: body.catalogMinor }) : null };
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
    if (m) { const j = fake.jobs[m[1]]; return Promise.resolve({ id: m[1], status: j.status, progress: j.progress, message: j.message || "", metadata_json: j.metadata_json }); }
    if (/\/runs$/.test(p)) return Promise.resolve({ runs: [], activeVerification: null });
    return Promise.resolve({});
  });
});
afterEach(() => { cleanup(); scanTiming.pollMs = 2000; scanTiming.stopConfirmMs = 15000; });

const settle = (ms = 150) => act(() => new Promise((r) => setTimeout(r, ms)));
const mount = (onShowOperation = null) => render(<ContentTab plan={plan} onPlanChanged={() => {}} credentialKey={planCredentialKey(PLAN_ID)} onShowOperation={onShowOperation} />);
const panel = () => screen.findByRole("region", { name: "Catalog data and pull secret" });
const scanRow = (p, minor) => within(p).getAllByText(`OpenShift ${minor}`).map((n) => n.closest("li")).find((li) => li?.classList.contains("upgrade-scan-row"));
/** The minor's own line (name, overall status, scan button); the per-catalog cards below it repeat badge words. */
const row = (p, minor) => scanRow(p, minor).querySelector(".upgrade-scan-row-main");
/** The per-catalog cards under "Catalog images" for a minor, as "Red Hat — Scanning… 40%" (v2.4.0 U5c-3). */
const catalogLines = (p, minor) => {
  const cards = readCatalogCards(scanRow(p, minor).querySelector(".upgrade-scan-details"));
  expect(Object.keys(cards)).toEqual(["Red Hat", "Certified", "Community"]);
  return Object.entries(cards).map(([label, c]) => `${label} — ${c.status}`);
};
const jobsOf = (minor) => Object.values(fake.jobs).filter((j) => j.minor === minor);
const startAll = async () => {
  const p = await panel();
  await waitFor(() => expect(within(p).getByRole("button", { name: /Scan 2 catalog sets not yet scanned/ })).toBeEnabled());
  fireEvent.click(within(p).getByRole("button", { name: /Scan 2 catalog sets not yet scanned/ }));
  await waitFor(() => expect(within(row(p, "4.21")).getByText(/Scanning… 40%/)).toBeInTheDocument());
  return p;
};

describe("per-catalog cards under Catalog images (v2.4.0 U5c-3)", () => {
  it("collapsed by default; one card per catalog with its image, the job's own progress, and the cached age for a cached minor", async () => {
    mount();
    const p = await startAll();
    const details = scanRow(p, "4.21").querySelector(".upgrade-scan-details");
    expect(details.open).toBe(false);
    expect(details.querySelector("summary").textContent).toBe("Catalog images");
    expect(within(details).getByRole("group", { name: "Catalog images for OpenShift 4.21" })).toBeTruthy();
    expect(details.querySelector("[aria-live]")).toBeNull(); // the queue is the live region; the cards stay quiet
    const [redhat] = jobsOf("4.21");
    redhat.progress = 75; // per job, not the minor's average
    await waitFor(() => expect(catalogLines(p, "4.21")[0]).toBe("Red Hat — Scanning… 75%"));
    expect(catalogLines(p, "4.21").slice(1)).toEqual(["Certified — Scanning… 40%", "Community — Scanning… 40%"]);
    expect(row(p, "4.21").textContent).toMatch(/Scanning… \d+%/); // the minor's overall status stays on its row
    const cards = readCatalogCards(details);
    expect(details.querySelectorAll(".catalog-status-subject code")[0].textContent).toBe(img("4.21"));
    expect(cards["Red Hat"].tone).toBe("PENDING");
    // 4.22 is queued behind 4.21: its cards say so, without a percentage.
    expect(catalogLines(p, "4.22")).toEqual(["Red Hat — Waiting to start", "Certified — Waiting to start", "Community — Waiting to start"]);
    // 4.20 is cached and not part of this run: its cards say what the cache holds, and how old it is.
    const cached = readCatalogCards(scanRow(p, "4.20").querySelector(".upgrade-scan-details"));
    expect(cached["Red Hat"]).toMatchObject({ status: "Scanned", detail: expect.stringMatching(/^1 operator listed, scanned \d+ min ago\.$/) });
    expect(cached.Certified).toMatchObject({ status: "Finished, nothing loaded", detail: expect.stringMatching(/lists no operators for OpenShift 4\.20\.$/) });
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
  });
});

describe("View job in Operations from the route cards (v2.4.0 U5c-4)", () => {
  it("a prepared stage's scan is a Mirroring operation: each card opens its own job there", async () => {
    const onShowOperation = vi.fn();
    mount(onShowOperation);
    const p = await startAll();
    const details = scanRow(p, "4.21").querySelector(".upgrade-scan-details");
    const links = await waitFor(() => { const l = within(details).getAllByRole("button", { name: /^View job in Operations \(/ }); expect(l).toHaveLength(3); return l; });
    fireEvent.click(links[1]);
    const certified = Object.keys(fake.jobs).find((id) => id.startsWith("j-4.21-certified-"));
    expect(onShowOperation).toHaveBeenCalledWith(certified);
    // 4.22 has not started: no job, no link.
    expect(within(scanRow(p, "4.22").querySelector(".upgrade-scan-details")).queryAllByRole("button", { name: /View job in Operations/ })).toHaveLength(0);
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
  });

  it("an untagged route scan has no link: it is not a Mirroring operation and is never offered as an Install one", async () => {
    fake.untagged = true;
    const onShowOperation = vi.fn();
    mount(onShowOperation);
    const p = await startAll();
    await settle(60);
    expect(within(p).queryAllByRole("button", { name: /View job in Operations/ })).toHaveLength(0);
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
  });

  it("without a way to open Mirroring (no onShowOperation) there is no link", async () => {
    mount(null);
    const p = await startAll();
    await settle(60);
    expect(within(p).queryAllByRole("button", { name: /View job in Operations/ })).toHaveLength(0);
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
  });
});

describe("Stop scanning shows the jobs' real outcome (DOC-231)", () => {
  it("defect: after a confirmed stop no catalog row still says running, and each shows the server's cancelled status", async () => {
    mount();
    const p = await startAll();
    expect(catalogLines(p, "4.21")).toEqual(["Red Hat — Scanning… 40%", "Certified — Scanning… 40%", "Community — Scanning… 40%"]);
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/^Stopped/)).toBeInTheDocument());
    const lines = catalogLines(p, "4.21");
    expect(lines.join(" ")).not.toMatch(/Scanning|40%/);
    expect(lines.filter((l) => / — Stopped$/.test(l))).toHaveLength(3);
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
    expect(catalogLines(p, "4.21").join(" ")).not.toMatch(/Scanning|Stopping/);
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
    expect(lines).toEqual(["Red Hat — Scanned", "Certified — Stopped", "Community — Stopped"]);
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
    // Every job completed, but only Red Hat lists operators in this fixture: a finished job is not "Scanned" unless
    // its catalog has usable results (v2.4.0 U5c-3).
    expect(catalogLines(p, "4.21")).toEqual(["Red Hat — Scanned", "Certified — Finished, nothing loaded", "Community — Finished, nothing loaded"]);
  });

  it("defect: a stop the server does not confirm is reported as unconfirmed, never as Stopped", async () => {
    fake.stopMode = "ignore";
    mount();
    const p = await startAll();
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Stop not confirmed/)).toBeInTheDocument(), { timeout: 2000 });
    expect(within(row(p, "4.21")).queryByText(/^Stopped/)).toBeNull();
    expect(catalogLines(p, "4.21")).toEqual(["Red Hat — Stop not confirmed", "Certified — Stop not confirmed", "Community — Stop not confirmed"]);
    expect(readCatalogCards(scanRow(p, "4.21"))["Red Hat"].detail).toMatch(/^The server still reports this catalog as running/); // the truth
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
    expect(catalogLines(p, "4.21").filter((l) => / — Scanning… 40%$/.test(l))).toHaveLength(3);
    await settle(100);
    expect(fake.scanPosts.length).toBe(2);
    expect(fake.stops.length).toBe(3);
  });
});
