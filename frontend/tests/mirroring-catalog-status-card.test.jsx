/**
 * Mirroring uses the shared, display-only catalog status cards (v2.4.0 U5c-1, owner decision 2).
 *
 * Covers: every state's badge text and data-state token; a percentage only while a job is running; the polite live
 * region; and, in the real OperatorsSection, that scan, reattachment, results, missing jobs and the existing
 * "View in Operations" navigation behave as before while the cards say what is actually known. The harness is the
 * stateful fake from mirroring-scan-stop.test.jsx.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import OperatorsSection from "../src/mirroring/OperatorsSection.jsx";
import { scanTiming, _resetScanSessionsForTests } from "../src/mirroring/useProfileCatalogs.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
import { _resetSourceCredentialsForTests } from "../src/mirroring/sourceCredentialSession.js";
beforeEach(() => _resetSourceCredentialsForTests());

/** The mounted pull secret is used only when switched on (FQ-SCAN-1): switch it on when the server has one. */
const armMounted = async () => {
  const sw = await screen.findByRole("switch", { name: /mounted into the container/ }, { timeout: 300 }).catch(() => null);
  if (sw && sw.getAttribute("aria-checked") !== "true") fireEvent.click(sw);
};

const cat = (minor) => ({
  redhat: [
    { id: "redhat:web-terminal", name: "web-terminal", displayName: "Web Terminal", defaultChannel: "fast", catalog: "redhat" },
    { id: "redhat:local-storage-operator", name: "local-storage-operator", displayName: "Local Storage", defaultChannel: "stable", catalog: "redhat" },
    ...(minor === "4.22" ? [{ id: "redhat:only-in-422", name: "only-in-422", displayName: "Only In 4.22", defaultChannel: "stable", catalog: "redhat" }] : [])
  ],
  certified: [{ id: "certified:web-terminal", name: "web-terminal", displayName: "Web Terminal (Partner)", defaultChannel: "stable", catalog: "certified" }],
  community: [{ id: "community:argocd-operator", name: "argocd-operator", displayName: "Argo CD", defaultChannel: "alpha", catalog: "community" }]
});

let fake;
const reset = () => {
  fake = { cache: {}, jobs: {}, seq: 0, scanPosts: [], stops: [], profileWrites: [], profiles: {}, stopMode: "confirm", held: [] };
};
const wrap = (results) => Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { results: v, updatedAt: "2026-10-23T12:00:00Z" }]));

function api(path, options = {}) {
  if (/\/runs$/.test(path)) return Promise.resolve({ runs: [], activeVerification: null });
  const method = options.method || "GET";
  const body = options.body ? JSON.parse(options.body) : undefined;
  if (path === "/api/secrets/rh-pull-secret") return Promise.resolve({ available: true });
  let m = path.match(/^\/api\/operators\/status\?version=(.+)$/);
  if (m) {
    const minor = decodeURIComponent(m[1]);
    return Promise.resolve(fake.cache[minor] ? wrap(fake.cache[minor]) : {});
  }
  if (path === "/api/operators/scan" && method === "POST") {
    fake.scanPosts.push(body);
    const jobs = {};
    for (const c of ["redhat", "certified", "community"]) {
      const id = `job-${body.catalogMinor}-${c}-${++fake.seq}`;
      // Tagged as the server tags a Mirroring scan (POST /api/operators/scan with a profileId), unless a test says otherwise.
      const meta = fake.tagAs === null ? null : { workflow: fake.tagAs || "mirroring", ...(body.profileId ? { profileId: body.profileId } : {}), catalogMinor: body.catalogMinor };
      fake.jobs[id] = { id, status: "running", progress: 10, minor: body.catalogMinor, ...(meta ? { metadata_json: JSON.stringify(meta) } : {}) };
      jobs[c] = id;
    }
    return Promise.resolve({ jobs });
  }
  m = path.match(/^\/api\/jobs\/([^/]+)\/stop$/);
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
  m = path.match(/^\/api\/jobs\/([^/]+)$/);
  // A copy, as a real HTTP response is: the component must never see the fake's own objects change under it.
  if (m) return fake.jobs[m[1]] ? Promise.resolve({ ...fake.jobs[m[1]] }) : Promise.reject(Object.assign(new Error("Job not found"), { status: 404 }));
  m = path.match(/^\/api\/mirroring\/profiles\/([^/]+)$/);
  if (m && method === "POST") {
    const id = decodeURIComponent(m[1]);
    fake.profileWrites.push({ id, body });
    const p = fake.profiles[id];
    if (body.operators) p.operators = { ...p.operators, ...body.operators };
    p.updatedAt = Date.now();
    return Promise.resolve({ ...p });
  }
  return Promise.reject(new Error(`unexpected ${method} ${path}`));
}

/** Completes every running job of a scan for `minor` and seeds the cache like a real scan. */
const finishScan = (minor) => {
  fake.cache[minor] = cat(minor);
  for (const j of Object.values(fake.jobs)) if (j.minor === minor && j.status === "running") { j.status = "completed"; j.progress = 100; }
};

const makeProfile = (id, over = {}) => ({
  id,
  name: id,
  updatedAt: 1,
  content: { platform: false, operators: true, additionalImages: false, ...(over.content || {}) },
  platform: over.platform || { release: {}, version: {} },
  operators: { catalogMinor: null, catalogMinorSource: null, selected: [], ...(over.operators || {}) },
  additionalImages: [],
  paths: {}
});

/** Host that mimics MirroringShell: holds the profile, keys the section by profile id. */
function Host({ initial, onShowOperation }) {
  const [profiles, setProfiles] = useState(initial);
  const [activeId, setActiveId] = useState(initial[0].id);
  const active = profiles.find((p) => p.id === activeId);
  return (
    <div>
      {profiles.map((p) => <button key={p.id} type="button" onClick={() => setActiveId(p.id)}>open {p.id}</button>)}
      <button type="button" onClick={() => setActiveId(null)}>navigate away</button>
      {active ? (
        <OperatorsSection
          key={active.id}
          profile={active}
          onShowOperation={onShowOperation}
          onProfileChanged={(u) => setProfiles((ps) => ps.map((p) => (p.id === u.id ? { ...p, ...u } : p)))}
        />
      ) : <div>away</div>}
    </div>
  );
}

const mount = (profile, onShowOperation) => {
  fake.profiles[profile.id] = profile;
  return render(<Host initial={[profile]} onShowOperation={onShowOperation} />);
};
import CatalogStatusList, { CatalogStatusCard, CatalogStatusAnnouncer, CATALOG_STATUS_STATES, catalogStatusBadge } from "../src/components/CatalogStatusCard.jsx";
import { describeMirroringCatalogScan } from "../src/mirroring/catalogScanStatus.js";

beforeEach(() => {
  reset();
  _resetScanSessionsForTests();
  scanTiming.pollMs = 15;
  scanTiming.stopConfirmMs = 200;
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(api);
});
afterEach(() => { cleanup(); scanTiming.stopConfirmMs = 15000; });

const cards = () => Object.fromEntries([...document.querySelectorAll(".catalog-status-card")].map((c) => [
  c.querySelector("strong").textContent,
  { badge: c.querySelector(".catalog-status-badge").textContent, tone: c.querySelector(".catalog-status-badge").dataset.state, detail: c.querySelector(".catalog-status-detail")?.textContent || "" },
]));
const badges = () => Object.values(cards()).map((c) => c.badge);
const profile = (id) => makeProfile(id, { operators: { catalogMinor: "4.21", catalogMinorSource: "user" } });
const startScan = async (id, onShowOperation) => {
  mount(profile(id), onShowOperation);
  await armMounted();
  fireEvent.click(await screen.findByRole("button", { name: "Scan catalogs" }));
  await screen.findByRole("button", { name: "Stop scan" });
  await waitFor(() => expect(badges()).toEqual(["Scanning… 10%", "Scanning… 10%", "Scanning… 10%"]));
};

describe("CatalogStatusCard (display only)", () => {
  const EXPECTED = {
    queued: ["Waiting to start", "PENDING"],
    running: ["Scanning… 42%", "PENDING"],
    checking: ["Checking status…", "PENDING"],
    stopping: ["Stopping…", "PENDING"],
    completed: ["Scanned", "VERIFIED"],
    nothingLoaded: ["Finished, nothing loaded", "WARNING"],
    cancelled: ["Stopped", "NOT_CHECKED"],
    failed: ["Failed", "WARNING"],
    missing: ["No longer on the server", "WARNING"],
    unconfirmed: ["Stop not confirmed", "WARNING"],
    notScanned: ["Not scanned", "NOT_CHECKED"],
  };

  it("covers exactly the documented states", () => {
    expect(Object.keys(CATALOG_STATUS_STATES).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const [state, [badge, tone]] of Object.entries(EXPECTED)) {
    it(`${state}: badge "${badge}" (${tone}), in words; a percentage only when running`, () => {
      render(<ul><CatalogStatusCard label="Red Hat" state={state} percent={42} detail="Some detail." /></ul>);
      const li = document.querySelector(".catalog-status-card");
      expect(li.querySelector("strong").textContent).toBe("Red Hat");
      const b = li.querySelector(".catalog-status-badge");
      expect(b.textContent).toBe(badge);
      expect(b.dataset.state).toBe(tone);
      expect(li.dataset.status).toBe(state);
      expect(li.querySelector(".catalog-status-detail").textContent).toBe("Some detail.");
      if (state !== "running") expect(b.textContent).not.toMatch(/%/);
    });
  }

  it("running without a known percentage says Scanning… with no number; out-of-range values are clamped", () => {
    expect(catalogStatusBadge({ state: "running" })).toBe("Scanning…");
    expect(catalogStatusBadge({ state: "running", percent: 140 })).toBe("Scanning… 100%");
    expect(catalogStatusBadge({ state: "unknown-state" })).toBe("Not scanned");
  });

  it("the list is a named group holding a real list; the cards themselves are not a live region", () => {
    const items = (state, percent = 10) => [{ id: "redhat", label: "Red Hat", state, percent }, { id: "certified", label: "Certified", state: "queued" }];
    const view = render(<CatalogStatusList label="Catalog scan status for OpenShift 4.21" items={items("running")} intro={<p>Reconnected.</p>} />);
    const region = screen.getByRole("group", { name: "Catalog scan status for OpenShift 4.21" });
    expect(region.getAttribute("aria-live")).toBeNull(); // v2.4.0 U5c-2: a percentage moving is never read out
    expect(region.querySelector("ul[aria-live], li[aria-live]")).toBeNull();
    expect(within(region).getByText("Reconnected.")).toBeTruthy();
    expect(within(region).getAllByRole("listitem")).toHaveLength(2);
    expect(within(region).getByText("Scanning… 10%")).toBeTruthy();
    view.rerender(<CatalogStatusList label="Catalog scan status for OpenShift 4.21" items={items("completed")} />);
    expect(screen.getByRole("group", { name: "Catalog scan status for OpenShift 4.21" })).toBe(region);
    expect(within(region).getByText("Scanned")).toBeTruthy();
  });

  it("announces state transitions only: not the first render, not a percentage, not a detail change", () => {
    const items = (redhat, percent, detail) => [{ id: "redhat", label: "Red Hat", state: redhat, percent, detail }, { id: "certified", label: "Certified", state: "running", percent: 5 }];
    const view = render(<CatalogStatusList items={items("queued")} />);
    const live = screen.getByRole("status");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.getAttribute("aria-atomic")).toBe("true");
    expect(live.className).toContain("sr-only");
    expect(live.textContent).toBe(""); // what was already there when it appeared is not read out
    view.rerender(<CatalogStatusList items={items("running", 10)} />);
    expect(live.textContent).toBe("Red Hat: Scanning….");
    view.rerender(<CatalogStatusList items={items("running", 55, "Listing operators.")} />);
    view.rerender(<CatalogStatusList items={items("running", 60, "Still listing.")} />);
    expect(live.textContent).toBe("Red Hat: Scanning…."); // unchanged: progress and detail are not announced
    expect(live.textContent).not.toMatch(/%/);
    view.rerender(<CatalogStatusList items={[{ id: "redhat", label: "Red Hat", state: "completed" }, { id: "certified", label: "Certified", state: "failed" }]} />);
    expect(live.textContent).toBe("Red Hat: Scanned. Certified: Failed.");
  });

  it("announce={false} leaves the announcing to a CatalogStatusAnnouncer placed elsewhere", () => {
    const items = [{ id: "redhat", label: "Red Hat", state: "queued" }];
    const view = render(<><CatalogStatusAnnouncer items={items} /><CatalogStatusList items={items} announce={false} /></>);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    view.rerender(<><CatalogStatusAnnouncer items={[{ ...items[0], state: "missing" }]} /><CatalogStatusList items={items} announce={false} /></>);
    expect(screen.getByRole("status").textContent).toBe("Red Hat: No longer on the server.");
  });
});

describe("describeMirroringCatalogScan (Mirroring adapter)", () => {
  const base = { catalogId: "redhat", scanning: false, stopping: false, catalogMinor: "4.21", catalogs: null, catalogsMinor: null };
  const d = (over) => describeMirroringCatalogScan({ ...base, ...over });
  const meta = (minor) => JSON.stringify({ catalogMinor: minor, workflow: "mirroring" });

  it("no job yet", () => {
    expect(d({}).state).toBe("notScanned");
    expect(d({ scanning: true }).state).toBe("queued");
    expect(d({ scanning: true, stopping: true }).state).toBe("stopping");
  });
  it("in flight: queued, running with the server's percentage, unreadable", () => {
    expect(d({ scanning: true, job: { status: "queued" } }).state).toBe("queued");
    expect(d({ scanning: true, job: { status: "running", progress: 37 } })).toEqual({ state: "running", percent: 37 });
    expect(d({ scanning: true, job: { status: "running" } })).toEqual({ state: "running", percent: undefined });
    expect(d({ scanning: true, job: { status: "unknown" } }).state).toBe("checking");
  });
  it("stopping, and a stop the server did not confirm", () => {
    expect(d({ scanning: false, stopping: true, job: { status: "running", progress: 40 } }).state).toBe("stopping");
    const u = d({ scanning: false, job: { status: "running", progress: 40 } });
    expect(u.state).toBe("unconfirmed");
    expect(u.percent).toBeUndefined();
  });
  it("missing (404) is never 'failed'", () => {
    const r = d({ job: { id: "j", status: "failed", message: "Scan job no longer exists.", gone: true } });
    expect(r.state).toBe("missing");
    expect(r.detail).toBe("Scan job no longer exists. Scan again to refresh this catalog.");
  });
  it("failed and cancelled carry the server's reason only when the banner does not already say it", () => {
    const failed = { status: "failed", message: "denied (403)" };
    expect(d({ job: failed })).toEqual({ state: "failed", detail: "denied (403)" });
    expect(d({ job: failed, showReason: false })).toEqual({ state: "failed", detail: undefined });
    expect(d({ job: { status: "cancelled" } })).toEqual({ state: "cancelled", detail: "The scan was stopped." });
  });
  it("completed is 'Scanned' only when that minor's operators are loaded", () => {
    const loaded = { redhat: [{}, {}], certified: [], community: [] };
    expect(d({ job: { status: "completed", metadata_json: meta("4.21") }, catalogs: loaded, catalogsMinor: "4.21" }))
      .toEqual({ state: "completed", detail: "2 operators loaded for OpenShift 4.21." });
    expect(d({ job: { status: "completed", metadata_json: meta("4.21") }, catalogs: loaded, catalogsMinor: "4.21", catalogId: "certified" }).state).toBe("nothingLoaded");
    expect(d({ job: { status: "completed" }, catalogs: null }).state).toBe("nothingLoaded");
    expect(d({ job: { status: "completed", metadata_json: meta("4.21") }, catalogs: loaded, catalogsMinor: "4.22" }).state).toBe("nothingLoaded");
    const other = d({ job: { status: "completed", metadata_json: meta("4.20") }, catalogs: loaded, catalogsMinor: "4.21" });
    expect(other.state).toBe("nothingLoaded");
    expect(other.detail).toMatch(/for OpenShift 4\.20; the profile now uses the OpenShift 4\.21 catalogs/);
    expect(d({ scanning: true, job: { status: "completed", metadata_json: meta("4.20") } }).state).toBe("nothingLoaded");
    expect(d({ scanning: true, job: { status: "completed" } })).toEqual({ state: "completed", detail: "Finished. Results are loaded when every catalog has finished." });
    expect(d({ job: { status: "completed_with_warnings", message: "1 bundle skipped." }, catalogs: loaded, catalogsMinor: "4.21" }).detail)
      .toBe("2 operators loaded for OpenShift 4.21. 1 bundle skipped.");
  });
});

describe("Mirroring OperatorsSection with the shared cards", () => {
  it("a running scan: a named group, a polite transition announcer, the Scanning… label and Stop", async () => {
    await startScan("p-c1");
    expect(await screen.findByRole("group", { name: "Catalog scan status for OpenShift 4.21" })).toBeTruthy();
    const announcer = document.querySelector(".catalog-status-region > .sr-only[role='status']");
    expect(announcer.getAttribute("aria-live")).toBe("polite"); // the transition announcer
    expect(screen.getByRole("button", { name: "Scanning…" })).toBeDisabled();
    expect(Object.values(cards()).every((c) => c.tone === "PENDING")).toBe(true);
  });

  it("a finished scan: each card says Scanned with what was loaded; the button offers Rescan", async () => {
    await startScan("p-c2");
    finishScan("4.21");
    await waitFor(() => expect(badges()).toEqual(["Scanned", "Scanned", "Scanned"]));
    expect(cards()["Red Hat"].detail).toBe("2 operators loaded for OpenShift 4.21.");
    expect(cards().Community.detail).toBe("1 operator loaded for OpenShift 4.21.");
    expect(await screen.findByRole("button", { name: "Rescan catalogs" })).toBeEnabled();
  });

  it("jobs removed from the server mid-scan read 'No longer on the server' with the reason, never 'failed • 0%'", async () => {
    await startScan("p-c3");
    fake.jobs = {};
    await waitFor(() => expect(badges()).toEqual(["No longer on the server", "No longer on the server", "No longer on the server"]));
    for (const c of Object.values(cards())) {
      expect(c.detail).toBe("Scan job no longer exists. Scan again to refresh this catalog.");
      expect(c.badge).not.toMatch(/failed|%/i);
    }
  });

  it("leaving and returning reattaches to the running scan: same jobs, no second request", async () => {
    await startScan("p-c4");
    fireEvent.click(screen.getByRole("button", { name: "navigate away" }));
    fireEvent.click(screen.getByRole("button", { name: "open p-c4" }));
    await waitFor(() => expect(badges()).toEqual(["Scanning… 10%", "Scanning… 10%", "Scanning… 10%"]));
    expect(fake.scanPosts).toHaveLength(1);
    finishScan("4.21");
    await waitFor(() => expect(badges()).toEqual(["Scanned", "Scanned", "Scanned"]));
  });

  it("F-6: each card links to its own job in Operations; the section-level link without a job is gone", async () => {
    const onShowOperation = vi.fn();
    await startScan("p-c5", onShowOperation);
    expect(screen.queryByRole("button", { name: "View in Operations" })).toBeNull();
    const links = await screen.findAllByRole("button", { name: /^View job in Operations \((Red Hat|Certified|Community)\)$/ });
    expect(links.map((b) => b.textContent)).toEqual(["View job in Operations", "View job in Operations", "View job in Operations"]);
    fireEvent.click(screen.getByRole("button", { name: "View job in Operations (Certified)" }));
    const certifiedJob = Object.keys(fake.jobs).find((id) => id.includes("-certified-"));
    expect(onShowOperation).toHaveBeenCalledWith(certifiedJob);
  });

  it("no link for a job Mirroring Operations does not list (an Install-tagged or untagged job the scan attached to)", async () => {
    for (const tag of ["install", null]) {
      cleanup();
      fake.tagAs = tag;
      const onShowOperation = vi.fn();
      // eslint-disable-next-line no-await-in-loop
      await startScan(`p-c5-${tag}`, onShowOperation);
      // eslint-disable-next-line no-await-in-loop
      await waitFor(() => expect(badges()).toEqual(["Scanning… 10%", "Scanning… 10%", "Scanning… 10%"]));
      expect(screen.queryAllByRole("button", { name: /View job in Operations/ })).toHaveLength(0);
    }
    fake.tagAs = undefined;
  });

  it("no link for a job the server no longer has", async () => {
    const onShowOperation = vi.fn();
    await startScan("p-c5-gone", onShowOperation);
    await screen.findAllByRole("button", { name: /View job in Operations/ });
    for (const id of Object.keys(fake.jobs)) delete fake.jobs[id];
    await waitFor(() => expect(badges()).toEqual(["No longer on the server", "No longer on the server", "No longer on the server"]));
    expect(screen.queryAllByRole("button", { name: /View job in Operations/ })).toHaveLength(0);
  });

  it("keyboard: Stop is reachable and works from the keyboard; the cards add no tab stops", async () => {
    await startScan("p-c6");
    const stop = screen.getByRole("button", { name: "Stop scan" });
    stop.focus();
    expect(document.activeElement).toBe(stop);
    expect(document.querySelectorAll(".catalog-status-region [tabindex], .catalog-status-region button, .catalog-status-region a")).toHaveLength(0);
    fireEvent.click(stop);
    await waitFor(() => expect(badges()).toEqual(["Stopped", "Stopped", "Stopped"]));
  });
});
