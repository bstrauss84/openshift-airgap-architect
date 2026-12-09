/**
 * v2.3.0 owner finding U09 (2026-12-01): once every minor on the route was scanned, the catalog panel only showed the
 * disabled status "Every catalog on the route is scanned" — no way to refresh all catalogs, and a scan requested
 * while another ran was ignored. Expected:
 *  - an explicit "Refresh all catalogs" action once results exist, saying it re-downloads each catalog;
 *  - requests made while a scan runs are QUEUED (4.20 → 4.21 → 4.22), shown in order, and run one at a time;
 *  - queued (not yet started) items can be cancelled without stopping the running scan;
 *  - cached results stay in use until a new scan succeeds, and an old scan is never shown as fresh.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup, act } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import ContentTab from "../src/upgrade/ContentTab.jsx";
import { scanTiming, _resetAutoScanForTests } from "../src/upgrade/RouteCatalogScan.jsx";
import { cellEvidence } from "../src/upgrade/routeCatalogs.js";
import { _resetSourceCredentialsForTests, setSourceCredential, planCredentialKey } from "../src/mirroring/sourceCredentialSession.js";
import { _resetScanSessionsForTests } from "../src/mirroring/useProfileCatalogs.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
vi.mock("../src/mirroring/MirroringRunPanel.jsx", () => ({ default: () => null }));

const RH = JSON.stringify({ auths: { "registry.redhat.io": { auth: btoa(["u", "refresh-canary"].join(":")) } } });
const img = (m) => `registry.redhat.io/redhat/redhat-operator-index:v${m}`;
const op = (name, minor) => ({ id: `${img(minor)}::${name}`, name, catalog: "redhat", catalogImage: img(minor), defaultChannel: "stable", sources: ["manual"] });
const profile = (id, minor) => ({
  id, name: id, updatedAt: 1, ownedBy: { workflow: "upgrade", planId: "u-refresh0001", stageId: id.slice(2) },
  content: { platform: true, operators: true, additionalImages: false },
  platform: { release: { channel: minor, patchVersion: `${minor}.1` }, version: { selectedMinor: minor, locked: true } },
  operators: { catalogMinor: minor, catalogMinorSource: "platform", selected: [op("kiali-ossm", minor)] }, additionalImages: [],
  catalogReconciliation: { platformMinor: minor, catalogMinor: minor, source: "platform", conflict: false }, paths: {}
});
const view = (id, release, minor) => ({ id, release, minor, linkedProfileId: `p-${id}`, content: { state: "planned", evidence: [] }, clusterUpdated: "none" });
const THREE_DAYS = 3 * 24 * 3600 * 1000;
const full = (at = Date.now()) => ({ redhat: { results: [{ name: "kiali-ossm", defaultChannel: "stable" }], updatedAt: at }, certified: { results: [{ name: "x", defaultChannel: "a" }], updatedAt: at }, community: { results: [{ name: "y", defaultChannel: "b" }], updatedAt: at } });
const plan = {
  id: "u-refresh0001", name: "Prod", kind: "planned", path: { path: ["4.20.8", "4.20.46", "4.21.42", "4.22.22"], hops: [] },
  stages: [{ id: "s1", release: "4.20.46" }, { id: "s2", release: "4.21.42" }, { id: "s3", release: "4.22.22" }],
  stageViews: [view("s1", "4.20.46", "4.20"), view("s2", "4.21.42", "4.21"), view("s3", "4.22.22", "4.22")], operatorIntent: []
};

let fake;
beforeEach(() => {
  const old = Date.now() - THREE_DAYS;
  // hold: minors whose jobs stay "running" until released; fail: minors whose jobs fail (nothing is cached).
  fake = { status: { "4.20": full(old), "4.21": full(old), "4.22": full(old) }, scanPosts: [], stops: [], jobs: {}, seq: 0, hold: new Set(), fail: new Set(), active: new Set(), maxActive: 0 };
  sessionStorage.clear();
  _resetSourceCredentialsForTests();
  _resetAutoScanForTests();
  _resetScanSessionsForTests();
  scanTiming.pollMs = 10;
  setSourceCredential(planCredentialKey(plan.id), { secret: RH }, "scan");
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((p, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    if (p === "/api/mirroring") return Promise.resolve({ profiles: [profile("p-s1", "4.20"), profile("p-s2", "4.21"), profile("p-s3", "4.22")] });
    let m = p.match(/^\/api\/operators\/status\?version=(.+)$/);
    if (m) return Promise.resolve(fake.status[decodeURIComponent(m[1])] || {});
    if (p === "/api/operators/scan") {
      fake.scanPosts.push(body);
      fake.active.add(body.catalogMinor);
      fake.maxActive = Math.max(fake.maxActive, fake.active.size);
      const jobs = {};
      for (const k of body.catalogs || ["redhat", "certified", "community"]) { const id = `j-${body.catalogMinor}-${k}-${++fake.seq}`; fake.jobs[id] = { minor: body.catalogMinor, polls: 0 }; jobs[k] = id; }
      return Promise.resolve({ jobs, reused: [] });
    }
    m = p.match(/^\/api\/jobs\/([^/]+)\/stop$/);
    if (m) { fake.stops.push(m[1]); fake.active.delete(fake.jobs[m[1]].minor); return Promise.resolve({ ok: true }); }
    m = p.match(/^\/api\/jobs\/([^/]+)$/);
    if (m) {
      const j = fake.jobs[m[1]];
      j.polls += 1;
      if (j.polls < 2 || fake.hold.has(j.minor)) return Promise.resolve({ status: "running", progress: 40 });
      fake.active.delete(j.minor);
      if (fake.fail.has(j.minor)) return Promise.resolve({ status: "failed", progress: 100, message: "registry unreachable" });
      fake.status[j.minor] = full(Date.now()); // only a successful scan writes the cache
      return Promise.resolve({ status: "completed", progress: 100 });
    }
    if (/\/runs$/.test(p)) return Promise.resolve({ runs: [], activeVerification: null });
    return Promise.resolve({});
  });
});
afterEach(() => { cleanup(); scanTiming.pollMs = 2000; });

const mount = async () => {
  render(<ContentTab plan={plan} onPlanChanged={() => {}} credentialKey={planCredentialKey(plan.id)} />);
  const panel = await screen.findByRole("region", { name: "Catalog data and pull secret" });
  await waitFor(() => expect(within(panel).getAllByText(/Scanned 3 days ago/).length).toBe(3));
  return panel;
};
// The minor's own line in the scan plan (the queue list also names the minor; the per-catalog cards under
// "Catalog images" repeat the age wording, v2.4.0 U5c-3).
const row = (panel, minor) => within(panel).getAllByText(`OpenShift ${minor}`).map((n) => n.closest("li")).find((li) => li?.classList.contains("upgrade-scan-row")).querySelector(".upgrade-scan-row-main");
const queue = (panel) => within(panel).getByRole("list", { name: "Catalog scan queue" });
const settle = (ms = 150) => act(() => new Promise((r) => setTimeout(r, ms)));

describe("Refresh all catalogs (U09)", () => {
  it("is offered once every minor is scanned, says it re-downloads each catalog, and downloads nothing until clicked", async () => {
    const panel = await mount();
    const btn = within(panel).getByRole("button", { name: "Refresh all catalogs" });
    expect(btn).toBeEnabled();
    expect(within(panel).getByText(/re-downloads every catalog/i)).toBeInTheDocument();
    expect(within(panel).getByText(/hundreds of megabytes each/i)).toBeInTheDocument();
    await settle();
    expect(fake.scanPosts).toEqual([]);
  });

  it("queues 4.20 → 4.21 → 4.22, shows the queue in order, and runs one scan at a time", async () => {
    fake.hold.add("4.20");
    const panel = await mount();
    fireEvent.click(within(panel).getByRole("button", { name: "Refresh all catalogs" }));
    await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.20"]));
    const items = within(queue(panel)).getAllByRole("listitem").map((li) => li.textContent);
    expect(items.length).toBe(3);
    expect(items[0]).toMatch(/OpenShift 4\.20.*Scanning/);
    expect(items[1]).toMatch(/OpenShift 4\.21.*Queued/);
    expect(items[2]).toMatch(/OpenShift 4\.22.*Queued/);
    fake.hold.delete("4.20");
    await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.20", "4.21", "4.22"]));
    await waitFor(() => expect(within(panel).getAllByText(/Scanned 1 min ago/).length).toBe(3));
    expect(fake.maxActive).toBe(1);
  });

  it("a request made while a scan runs is queued, not refused", async () => {
    fake.hold.add("4.22");
    const panel = await mount();
    fireEvent.click(within(row(panel, "4.22")).getByRole("button", { name: "Rescan" }));
    await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.22"]));
    // Still offered while a scan runs: it queues the minors that are not already queued or running.
    fireEvent.click(within(panel).getByRole("button", { name: "Refresh all catalogs" }));
    const items = () => within(queue(panel)).getAllByRole("listitem").map((li) => li.textContent);
    await waitFor(() => expect(items().length).toBe(3));
    expect(items()[0]).toMatch(/4\.22.*Scanning/);
    expect(items()[1]).toMatch(/4\.20.*Queued/);
    expect(items()[2]).toMatch(/4\.21.*Queued/);
    await settle();
    expect(fake.scanPosts.length).toBe(1);
    fake.hold.delete("4.22");
    await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.22", "4.20", "4.21"]));
    expect(fake.maxActive).toBe(1);
  });

  it("a queued minor can be cancelled before it starts; the running scan continues", async () => {
    fake.hold.add("4.20");
    const panel = await mount();
    fireEvent.click(within(panel).getByRole("button", { name: "Refresh all catalogs" }));
    await waitFor(() => expect(fake.scanPosts.length).toBe(1));
    fireEvent.click(within(queue(panel)).getByRole("button", { name: "Cancel queued scan of OpenShift 4.21" }));
    await waitFor(() => expect(within(queue(panel)).queryByText(/OpenShift 4\.21/)).toBeNull());
    // Cancelling a queued minor keeps its cached results as they were.
    expect(within(row(panel, "4.21")).getByText(/Scanned 3 days ago/)).toBeInTheDocument();
    fake.hold.delete("4.20");
    await waitFor(() => expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.20", "4.22"]));
    await settle();
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.20", "4.22"]);
    expect(fake.stops).toEqual([]);
  });

  it("Cancel queued scans removes every not-yet-started minor without stopping the running one", async () => {
    fake.hold.add("4.20");
    const panel = await mount();
    fireEvent.click(within(panel).getByRole("button", { name: "Refresh all catalogs" }));
    await waitFor(() => expect(fake.scanPosts.length).toBe(1));
    fireEvent.click(within(panel).getByRole("button", { name: "Cancel queued scans (2)" }));
    fake.hold.delete("4.20");
    await waitFor(() => expect(within(row(panel, "4.20")).getByText(/Scanned 1 min ago/)).toBeInTheDocument());
    await settle();
    expect(fake.scanPosts.map((b) => b.catalogMinor)).toEqual(["4.20"]);
    expect(fake.stops).toEqual([]);
    expect(within(row(panel, "4.22")).getByText(/Scanned 3 days ago/)).toBeInTheDocument();
  });
});

describe("cached results are kept until a new scan succeeds and never shown as fresh (U09)", () => {
  it("while refreshing, the old results stay in use and are labelled with their age; a failed refresh says nothing was refreshed", async () => {
    fake.hold.add("4.20");
    fake.fail.add("4.20");
    const panel = await mount();
    fireEvent.click(within(row(panel, "4.20")).getByRole("button", { name: "Rescan" }));
    await waitFor(() => expect(within(row(panel, "4.20")).getByText(/Refreshing… 40%/)).toBeInTheDocument());
    expect(within(row(panel, "4.20")).getByText(/results scanned 3 days ago stay in use until this scan succeeds/)).toBeInTheDocument();
    fake.hold.delete("4.20");
    await waitFor(() => expect(within(row(panel, "4.20")).getByText(/Refresh failed/)).toBeInTheDocument());
    expect(within(row(panel, "4.20")).getByText(/not refreshed: still using the results scanned 3 days ago/)).toBeInTheDocument();
    expect(within(row(panel, "4.20")).queryByText(/Scanned 1 min ago/)).toBeNull();
  });

  it("a table cell keeps the cached evidence while its minor is being refreshed", () => {
    const status = full(Date.now() - THREE_DAYS);
    const ev = cellEvidence(op("kiali-ossm", "4.20"), "4.20", status, { state: "running", progress: 40 });
    expect(ev.state).toBe("VERIFIED");
    // Without cached results a running scan is still "scanning".
    expect(cellEvidence(op("kiali-ossm", "4.20"), "4.20", {}, { state: "running" }).label).toBe("scanning");
  });
});
