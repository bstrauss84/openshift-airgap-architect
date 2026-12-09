/**
 * U1-a — Upgrade › Content route catalog scans across navigation (v2.4.0).
 *
 * Owner decision D-9 (option A, 2026-12-04): navigating away never cancels a scan; the plan's
 * already-requested queue keeps running; returning to the plan reconnects to its running scans and
 * shows their real progress; nothing updates an unmounted component; Stop stays the only explicit
 * cancellation; deleting the plan ends its session, starts no queued scan and keeps no credential;
 * running server jobs are left to finish. The server job contract is unchanged.
 *
 * Deterministic: catalog jobs stay "running" until the test completes them, so no assertion depends
 * on poll timing. Cases marked "defect" failed on 885ae4e (the original orphaned per-panel queue).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup, act } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import ContentTab from "../src/upgrade/ContentTab.jsx";
import { scanTiming, _resetAutoScanForTests } from "../src/upgrade/RouteCatalogScan.jsx";
import { _resetSourceCredentialsForTests, setSourceCredential, forgetSourceCredential, planCredentialKey } from "../src/mirroring/sourceCredentialSession.js";
import { _resetScanSessionsForTests } from "../src/mirroring/useProfileCatalogs.js";
import { endRouteScanSession, _routeScanSessionCountForTests } from "../src/upgrade/routeScanSession.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
vi.mock("../src/mirroring/MirroringRunPanel.jsx", () => ({ default: () => null }));

const CANARY = "lifecycle-canary-7f3a";
const RH = JSON.stringify({ auths: { "registry.redhat.io": { auth: btoa(["u", CANARY].join(":")) } } });
const img = (m) => `registry.redhat.io/redhat/redhat-operator-index:v${m}`;
const op = (name, minor) => ({ id: `${img(minor)}::${name}`, name, catalog: "redhat", catalogImage: img(minor), defaultChannel: "stable", sources: ["manual"] });
const PLAN_ID = "u-lifecycle0001";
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
/** Every request after this index happened after the navigation under test. */
let mark = 0;
const requestsSinceMark = () => fake.requests.slice(mark);
beforeEach(() => {
  // 4.20 is cached; 4.21 and 4.22 are not. Jobs stay running until `complete(minor)`.
  fake = { status: { "4.20": full() }, scanPosts: [], jobs: {}, seq: 0, done: new Set(), requests: [], stops: [] };
  mark = 0;
  sessionStorage.clear();
  _resetSourceCredentialsForTests();
  _resetAutoScanForTests();
  _resetScanSessionsForTests();
  scanTiming.pollMs = 10;
  setSourceCredential(planCredentialKey(PLAN_ID), { secret: RH }, "scan");
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((p, opts = {}) => {
    fake.requests.push({ path: p, method: opts.method || "GET", body: opts.body || "" });
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    if (p === "/api/mirroring") return Promise.resolve({ profiles: [profile("p-s1", "4.20"), profile("p-s2", "4.21"), profile("p-s3", "4.22")] });
    let m = p.match(/^\/api\/operators\/status\?version=(.+)$/);
    if (m) return Promise.resolve(fake.status[decodeURIComponent(m[1])] || {});
    if (p === "/api/operators/scan") {
      fake.scanPosts.push(body);
      const jobs = {};
      for (const k of body.catalogs || ["redhat", "certified", "community"]) { const id = `j-${body.catalogMinor}-${k}-${++fake.seq}`; fake.jobs[id] = body.catalogMinor; jobs[k] = id; }
      return Promise.resolve({ jobs, reused: [] });
    }
    m = p.match(/^\/api\/jobs\/([^/]+)\/stop$/);
    if (m) { fake.stops.push(m[1]); return Promise.resolve({ ok: true }); }
    m = p.match(/^\/api\/jobs\/([^/]+)$/);
    if (m) {
      const minor = fake.jobs[m[1]];
      return Promise.resolve(fake.done.has(minor) ? { status: "completed", progress: 100 } : { status: "running", progress: 40 });
    }
    if (/\/runs$/.test(p)) return Promise.resolve({ runs: [], activeVerification: null });
    return Promise.resolve({});
  });
});
afterEach(() => { cleanup(); scanTiming.pollMs = 2000; });

const complete = (minor) => { fake.done.add(minor); fake.status[minor] = full(); };
const settle = (ms = 200) => act(() => new Promise((r) => setTimeout(r, ms)));
const mount = (strict = false) => {
  const el = <ContentTab plan={plan} onPlanChanged={() => {}} credentialKey={planCredentialKey(PLAN_ID)} />;
  return render(strict ? <React.StrictMode>{el}</React.StrictMode> : el);
};
const panel = () => screen.findByRole("region", { name: "Catalog data and pull secret" });
/** The minor's own line (name, overall status, scan button); its per-catalog cards repeat badge words (v2.4.0 U5c-3). */
const row = (p, minor) => within(p).getAllByText(`OpenShift ${minor}`).map((n) => n.closest("li")).find((li) => li?.classList.contains("upgrade-scan-row")).querySelector(".upgrade-scan-row-main");
/** Start scans of every uncached minor (4.21 then 4.22, one at a time) and wait until 4.21 is running. */
const startAll = async () => {
  const p = await panel();
  await waitFor(() => expect(within(p).getByRole("button", { name: /Scan 2 catalog sets not yet scanned/ })).toBeEnabled());
  fireEvent.click(within(p).getByRole("button", { name: /Scan 2 catalog sets not yet scanned/ }));
  await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21"]));
  await waitFor(() => expect(within(row(p, "4.21")).getByText(/Scanning… 40%/)).toBeInTheDocument());
  return p;
};

describe("route catalog scans survive navigation (D-9 option A)", () => {
  it("defect: returning to the plan shows the scan that is still running, with its real progress", async () => {
    const first = mount();
    await startAll();
    first.unmount();
    mount();
    const p = await panel();
    // Reconnected: 4.21 still running with server-reported progress, 4.22 still queued, no second download.
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Scanning… 40%/)).toBeInTheDocument());
    expect(within(row(p, "4.22")).getByText("Waiting to start")).toBeInTheDocument();
    expect(within(p).getByRole("button", { name: "Stop scanning" })).toBeInTheDocument();
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21"]);
  });

  it("defect: a scan that finishes after returning updates the panel the user is looking at", async () => {
    const first = mount();
    await startAll();
    first.unmount();
    mount();
    const p = await panel();
    act(() => complete("4.21"));
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Scanned \d+ min ago/)).toBeInTheDocument());
  });

  it("defect: while no panel is mounted, nothing updates the unmounted one (no status reloads for it)", async () => {
    const first = mount();
    await startAll();
    first.unmount();
    mark = fake.requests.length;
    act(() => complete("4.21"));
    await settle(300);
    // The session itself keeps polling and moves on to the queued minor (that is the approved behaviour)…
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21", "4.22"]);
    // …but no state of the unmounted panel is refreshed on its behalf.
    expect(requestsSinceMark().filter((r) => r.path.startsWith("/api/operators/status"))).toEqual([]);
  });

  it("keeps: the already-requested queue continues across navigation, and navigation never stops a job", async () => {
    const first = mount();
    await startAll();
    first.unmount();
    act(() => complete("4.21"));
    await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21", "4.22"]));
    await settle(100);
    expect(fake.stops).toEqual([]);
  });

  it("keeps: Stop is the explicit cancellation — it stops the running jobs and drops the queue", async () => {
    mount();
    const p = await startAll();
    fireEvent.click(within(p).getByRole("button", { name: "Stop scanning" }));
    await waitFor(() => expect(fake.stops.length).toBe(3));
    await settle(100);
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21"]);
    expect(within(row(p, "4.22")).getByText("Not started — stopped before it began")).toBeInTheDocument();
  });

  it("defect: once the plan's credential is forgotten (plan deleted), no queued scan starts and the secret is never sent again", async () => {
    const first = mount();
    await startAll();
    // What deleting the plan does to the credential context (UpgradeShell confirmDelete).
    first.unmount();
    forgetSourceCredential(planCredentialKey(PLAN_ID));
    mark = fake.requests.length;
    act(() => complete("4.21"));
    await settle(300);
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21"]);
    expect(requestsSinceMark().filter((r) => r.body.includes(CANARY) || r.body.includes("pullSecret"))).toEqual([]);
    // The running server jobs were left to finish, not stopped.
    expect(fake.stops).toEqual([]);
  });

  it("StrictMode: reconnecting does not duplicate jobs or subscriptions", async () => {
    const first = mount(true);
    await startAll();
    first.unmount();
    mount(true);
    const p = await panel();
    await waitFor(() => expect(within(row(p, "4.21")).getByText(/Scanning… 40%/)).toBeInTheDocument());
    act(() => complete("4.21"));
    await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21", "4.22"]));
    act(() => complete("4.22"));
    await waitFor(() => expect(within(row(p, "4.22")).getByText(/Scanned \d+ min ago/)).toBeInTheDocument());
    await settle(100);
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21", "4.22"]);
  });

  it("ending the plan's session (plan deleted) drops queued minors, stops polling, and leaves the running jobs to finish", async () => {
    const first = mount();
    await startAll();
    first.unmount();
    endRouteScanSession(PLAN_ID);
    expect(_routeScanSessionCountForTests()).toBe(0);
    await settle(50); // at most one poll that was already in flight
    mark = fake.requests.length;
    act(() => complete("4.21"));
    await settle(300);
    expect(requestsSinceMark()).toEqual([]);
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.21"]);
    expect(fake.stops).toEqual([]);
  });

  it("bounded lifetime: an idle session with no panel is discarded, and a later visit starts clean", async () => {
    const first = mount();
    await startAll();
    act(() => { complete("4.21"); complete("4.22"); });
    const p = await panel();
    await waitFor(() => expect(within(row(p, "4.22")).getByText(/Scanned \d+ min ago/)).toBeInTheDocument());
    expect(_routeScanSessionCountForTests()).toBe(1);
    first.unmount();
    expect(_routeScanSessionCountForTests()).toBe(0);
  });
});
