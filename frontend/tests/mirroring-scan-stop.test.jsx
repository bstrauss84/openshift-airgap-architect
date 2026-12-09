/**
 * Mirroring catalog scan Stop shows the jobs' real outcome (v2.4.0, owner QA 2026-12-04; finding recorded with DOC-231).
 *
 * Defect on the U1 build (unchanged since v2.2.0): Stop asked the server to stop each job, then cleared the scan and
 * announced "was stopped" without reading the jobs again. The Red Hat / Certified / Community cards kept their last
 * polled "running • 10%" and "Scan again" was offered at once. A scan that had already completed was announced as
 * stopped. These tests drive the same stateful fake as mirroring-m3-operators.test.jsx; jobs change state only when the
 * test or a stop request changes them.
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
      fake.jobs[id] = { id, status: "running", progress: 10, minor: body.catalogMinor };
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
function Host({ initial }) {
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
          onProfileChanged={(u) => setProfiles((ps) => ps.map((p) => (p.id === u.id ? { ...p, ...u } : p)))}
        />
      ) : <div>away</div>}
    </div>
  );
}

const mount = (...profiles) => {
  for (const p of profiles) fake.profiles[p.id] = p;
  return render(<Host initial={profiles} />);
};
const minorSelect = () => screen.getByRole("combobox", { name: /Operator catalog minor/ });
const lastOpsWrite = (id) => [...fake.profileWrites].reverse().find((w) => w.id === id && w.body.operators)?.body.operators;

beforeEach(() => {
  reset();
  _resetScanSessionsForTests();
  scanTiming.pollMs = 15;
  scanTiming.stopConfirmMs = 200;
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(api);
});
afterEach(() => { cleanup(); scanTiming.stopConfirmMs = 15000; });

/** The badge text of each catalog's status card (shared CatalogStatusCard since v2.4.0 U5c-1). */
const cards = () => Object.fromEntries([...document.querySelectorAll(".catalog-status-card")].map((c) => [c.querySelector("strong").textContent, c.querySelector(".catalog-status-badge").textContent]));
const start = async (id) => {
  mount(makeProfile(id, { operators: { catalogMinor: "4.21", catalogMinorSource: "user" } }));
  await armMounted();
  fireEvent.click(await screen.findByRole("button", { name: /Scan catalogs/ }));
  await screen.findByRole("button", { name: "Stop scan" });
  await waitFor(() => expect(cards()["Red Hat"]).toBe("Scanning… 10%"));
};
const jobs = () => Object.values(fake.jobs);

describe("Mirroring Stop scan shows the jobs' real outcome", () => {
  it("defect: after a confirmed stop no card still says running, each shows cancelled, and Scan again waits for the confirmation", async () => {
    // As in the real app (4 s between polls): no poll happens after Stop, so only a fresh read can correct the cards.
    scanTiming.pollMs = 60000;
    await start("p-s1");
    fireEvent.click(screen.getByRole("button", { name: "Stop scan" }));
    await screen.findByText(/was stopped\. Nothing from it will be applied/);
    expect(cards()).toEqual({ "Red Hat": "Stopped", Certified: "Stopped", Community: "Stopped" });
    expect(jobs().every((j) => j.status === "cancelled")).toBe(true);
    expect(screen.getByRole("button", { name: "Scan catalogs" })).toBeEnabled();
  });

  it("defect: while the server has not confirmed, the cards say stopping and no scan can be started", async () => {
    fake.stopMode = "hold";
    await start("p-s2");
    fireEvent.click(screen.getByRole("button", { name: "Stop scan" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Stopping…" })).toBeDisabled());
    expect(Object.values(cards())).toEqual(["Stopping…", "Stopping…", "Stopping…"]);
    expect(screen.queryByRole("button", { name: /Rescan catalogs|Scan catalogs/ })).toBeNull();
    act(() => { for (const release of fake.held.splice(0)) release(); });
    await screen.findByText(/was stopped\. Nothing from it will be applied/);
    expect(Object.values(cards())).toEqual(["Stopped", "Stopped", "Stopped"]);
  });

  it("defect: a catalog that finished before Stop is shown as completed, and the notice says its results are kept", async () => {
    await start("p-s3");
    const rh = jobs().find((j) => j.id.includes("redhat"));
    Object.assign(rh, { status: "completed", progress: 100 });
    fireEvent.click(screen.getByRole("button", { name: "Stop scan" }));
    await screen.findByText(/Red Hat finished before the stop/);
    // v2.4.0 U5c-1: the finished catalog is not called "Scanned": a stopped scan applies nothing to the profile.
    expect(cards()).toEqual({ "Red Hat": "Finished, nothing loaded", Certified: "Stopped", Community: "Stopped" });
  });

  it("defect: a Stop arriving after the whole scan completed says so instead of claiming a stop, and applies nothing", async () => {
    await start("p-s4");
    for (const j of jobs()) Object.assign(j, { status: "completed", progress: 100 });
    fake.cache["4.21"] = cat("4.21");
    fireEvent.click(screen.getByRole("button", { name: "Stop scan" }));
    await screen.findByText(/had already finished when Stop arrived/);
    expect(screen.queryByText(/was stopped/)).toBeNull();
    expect(Object.values(cards())).toEqual(["Finished, nothing loaded", "Finished, nothing loaded", "Finished, nothing loaded"]);
    expect(screen.queryByText("Web Terminal")).toBeNull(); // the v2.2.0 rule stands: a stopped scan applies nothing
  });

  it("defect: a stop the server does not confirm is reported as unconfirmed, never as stopped", async () => {
    fake.stopMode = "ignore";
    await start("p-s5");
    fireEvent.click(screen.getByRole("button", { name: "Stop scan" }));
    await screen.findByText(/Stop not confirmed for the OpenShift/, {}, { timeout: 2000 });
    expect(screen.queryByText(/was stopped/)).toBeNull();
    expect(cards()["Red Hat"]).toBe("Stop not confirmed"); // v2.4.0 U5c-1: no longer the stale "running • 10%"
  });

  it("navigating away while stopping and coming back shows the confirmed outcome, with no duplicate jobs", async () => {
    fake.stopMode = "hold";
    await start("p-s6");
    fireEvent.click(screen.getByRole("button", { name: "Stop scan" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Stopping…" })).toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "navigate away" }));
    fireEvent.click(screen.getByRole("button", { name: "open p-s6" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Stopping…" })).toBeDisabled());
    act(() => { for (const release of fake.held.splice(0)) release(); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Scan catalogs" })).toBeEnabled());
    expect(fake.scanPosts).toHaveLength(1);
    expect(fake.stops).toHaveLength(3);
  });
});
