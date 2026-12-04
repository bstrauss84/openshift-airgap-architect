/**
 * v2.3.0 — Upgrade workspace UI (jsdom, mocked API).
 *
 * Design-system contract (field structure, structured hints), dependent
 * selectors with reasons, route timeline with its graph's provenance and
 * the tie-break note, conditional targets only inside the review, the
 * accessible graph table, instructions without forbidden flags, readiness in
 * words, and the layered plan deletion.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, within, cleanup, act } from "@testing-library/react";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { apiFetch } from "../src/api.js";
import UpgradeShell from "../src/upgrade/UpgradeShell.jsx";
import UpgradeGraphView from "../src/upgrade/UpgradeGraphView.jsx";
import { StageProgress } from "../src/upgrade/stageStatus.jsx";
import { runRouteScans, _routeScanSessionCountForTests, _resetRouteScanSessionsForTests } from "../src/upgrade/routeScanSession.js";
import { setSourceCredential, getSourceCredential, planCredentialKey, _resetSourceCredentialsForTests } from "../src/mirroring/sourceCredentialSession.js";
import { findSupportPlacementViolations, findFragmentWrappedSupport, findBandOrderViolations } from "./helpers/fieldSupportStructure.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, "../src");
const UPGRADE_SOURCES = ["upgrade/UpgradeShell.jsx", "upgrade/PathTab.jsx", "upgrade/OperatorsTab.jsx", "upgrade/ContentTab.jsx", "upgrade/MirrorTab.jsx", "upgrade/stageStatus.jsx", "upgrade/InstructionsTab.jsx", "upgrade/ReadinessTab.jsx", "upgrade/ReviewTab.jsx", "upgrade/UpgradeTimeline.jsx", "upgrade/UpgradeGraphView.jsx", "components/ScopedConfirmModal.jsx", "InstallResetDialog.jsx", "LandingPage.jsx"];
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");

const DIGEST = `quay.io/openshift-release-dev/ocp-release@sha256:${"b".repeat(64)}`;
const GRAPH = {
  channel: "stable-4.22", arch: "amd64", versions: ["4.20.14", "4.20.44", "4.21.40", "4.22.1", "4.22.22"],
  nodes: Object.fromEntries(["4.20.14", "4.20.44", "4.21.40", "4.22.1", "4.22.22"].map((v) => [v, { payload: DIGEST, errataUrl: "https://access.redhat.com/errata/RHSA-2026:1", channels: ["stable-4.22"] }])),
  edges: [["4.20.14", "4.20.44"], ["4.20.44", "4.21.40"], ["4.21.40", "4.22.22"]],
  conditional: [{ from: "4.21.40", to: "4.22.1", risks: [{ name: "SomeRisk", url: "https://issues.redhat.com/x", message: "m", ruleTypes: ["PromQL"] }] }],
  excludedUnsupported: 0, invalidNodes: 0
};
const FRESH = { source: "imported", origin: "snapshot", channel: "stable-4.22", arch: "amd64", sourceUrl: null, fetchedAt: "2026-11-06T16:50:00.000Z", capturedAtKnown: true, bodySha256: "c".repeat(64), stale: true, counts: { versions: 5, edges: 3, conditional: 1, excludedUnsupported: 0 } };
const hop = (from, to, channel, kind) => ({ from, to, kind, conditional: false, risks: [], payload: DIGEST, errataUrl: null, channel, channelCheck: "recommended" });
const basePlan = (extra = {}) => ({
  id: "u-testplan0001", name: "Prod", kind: "planned", contentScope: "operators", arch: "amd64", currentChannel: "stable-4.20", planningChannel: "stable-4.22", channelPolicy: "stable",
  current: "4.20.14", target: "4.22.22", strategy: "standard", channelStrategy: "per-minor", method: "osus", graphSource: "imported",
  conditionalReview: { enabled: false, acknowledgedRisks: [] }, stages: [], stageViews: [], inventory: null, readiness: { attestations: {} },
  updatedAt: "2026-11-06T17:00:00.000Z", graph: FRESH, pathStatus: "as-of",
  path: { solver: "x", computedAt: "2026-11-06T17:00:00.000Z", conditional: false, selectedBy: "default-convention", path: ["4.20.14", "4.20.44", "4.21.40", "4.22.22"],
    hops: [hop("4.20.14", "4.20.44", "stable-4.20", "z-stream"), hop("4.20.44", "4.21.40", "stable-4.21", "minor"), hop("4.21.40", "4.22.22", "stable-4.22", "minor")],
    alternativesTotal: 0, graphSources: [{ channel: "stable-4.22", arch: "amd64", source: "imported", origin: "snapshot", fetchedAt: FRESH.fetchedAt, bodySha256: FRESH.bodySha256 }], reasons: [] },
  ...extra
});

const PRESET_ANALYSIS = {
  confidence: "imported preset (unverified): what a configuration file asked to mirror, not what is installed or mirrored",
  files: [{ index: 0, fileName: "a.yaml", status: "valid", format: "oc-mirror v2 (v2alpha1)", notes: [] }, { index: 1, fileName: "b.yaml", status: "valid", format: "oc-mirror v2 (v2alpha1)", notes: [] }],
  releases: [{ channel: "stable-4.20", minVersion: "4.20.10", maxVersion: "4.20.10", supported: true, note: "A hint only: it is what a file mirrored, not the cluster's current release.", sources: [{ file: "a.yaml" }] }],
  operators: [
    { key: "redhat|kubevirt-hyperconverged", name: "kubevirt-hyperconverged", catalogKind: "redhat", catalogMinors: ["4.20"], channelOptions: ["stable"], suggestedChannel: "stable", duplicates: 2, conflicts: [], sources: [{ file: "a.yaml", sha256: "a".repeat(64) }, { file: "b.yaml", sha256: "b".repeat(64) }] },
    { key: "redhat|odf-operator", name: "odf-operator", catalogKind: "redhat", catalogMinors: ["4.20"], channelOptions: ["stable-4.19", "stable-4.20"], suggestedChannel: null, duplicates: 2, conflicts: ["Files name different channels: stable-4.19, stable-4.20. Choose one."], sources: [{ file: "a.yaml" }, { file: "b.yaml" }] }
  ],
  images: []
};
let calls;
const mock = (plan, { deletion = { stageProfiles: [] }, instructions = null, readiness = null } = {}) => {
  calls = [];
  vi.mocked(apiFetch).mockImplementation((p, opts = {}) => {
    calls.push([p, opts.method || "GET", opts.body]);
    if (p === "/api/upgrade") return Promise.resolve({ _schema: "oaa.upgrade.slice/v1", activePlanId: plan?.id || null, plans: plan ? [plan] : [], supportedMinors: ["4.20", "4.21", "4.22"], highSide: false });
    if (p.startsWith("/api/upgrade/graph?")) return Promise.resolve({ graph: FRESH, normalized: GRAPH });
    if (p.includes("/targets")) return Promise.resolve({ targets: [{ version: "4.22.22", status: "recommended", hops: 3 }, { version: "4.22.1", status: "conditional-only", hops: 3 }] });
    if (p.includes("/deletion-preview")) return Promise.resolve(deletion);
    if (p.includes("/instructions")) return Promise.resolve(instructions);
    if (p.includes("/readiness")) return Promise.resolve(readiness);
    if (p.includes("/artifacts")) return Promise.resolve({ files: [] });
    if (p.startsWith("/api/upgrade/plans/") && opts.method === "DELETE") return Promise.resolve({ ok: true });
    if (p === "/api/upgrade/active") return Promise.resolve({});
    if (p === "/api/mirroring") return Promise.resolve({ profiles: [] });
    if (p.endsWith("/solve") && opts.method === "POST") return Promise.resolve({ plan: { ...plan, path: basePlan().path, pathStatus: "current" }, ok: true, alternatives: [], alternativesTotal: 0 });
    if (p.includes("/presets/analyze")) return Promise.resolve(PRESET_ANALYSIS);
    if (p.endsWith("/operator-intent/apply-to-stages")) return Promise.resolve({ plan, report: [{ stageId: "s1", added: ["kubevirt-hyperconverged"], kept: [] }] });
    if (p.endsWith("/operator-intent")) {
      const body = JSON.parse(opts.body);
      return Promise.resolve({ plan: { ...plan, operatorIntent: (body.entries || []).map((e) => ({ ...e, key: `${e.catalogKind}|${e.name}` })) }, skipped: [] });
    }
    return Promise.resolve({});
  });
};

beforeEach(() => { sessionStorage.clear(); vi.mocked(apiFetch).mockReset(); });
afterEach(cleanup);

describe("design-system contract", () => {
  it.each(UPGRADE_SOURCES)("%s: no fragment-wrapped support content, no plain hint strings", (rel) => {
    expect(findFragmentWrappedSupport(read(rel))).toEqual([]);
    expect(read(rel)).not.toMatch(/hint="/);
  });
  it("the guard is not vacuous: it reports a support element placed outside its stack", () => {
    const div = document.createElement("div");
    div.innerHTML = '<div class="field-grid"><label>x</label><input /><div class="field-control-support"><span class="field-error">bad</span></div></div>';
    expect(findSupportPlacementViolations(div).length).toBeGreaterThan(0);
  });
  it("the Route step's fields keep their support content in their own stack", async () => {
    mock(basePlan());
    const { container } = render(<UpgradeShell onExit={() => {}} />);
    await screen.findByRole("heading", { name: "Cluster today" });
    expect(findSupportPlacementViolations(container)).toEqual([]);
    expect(findBandOrderViolations(container)).toEqual([]);
  });
});

describe("Path", () => {
  it("dependent selectors say why they are disabled", async () => {
    mock(basePlan({ currentChannel: null, current: null, target: null, path: null, pathStatus: "none", graph: null }));
    render(<UpgradeShell onExit={() => {}} />);
    const current = await screen.findByLabelText("Current release", { selector: "select" });
    expect(current).toBeDisabled();
    expect(screen.getByText("Choose the current channel first.")).toBeInTheDocument();
    expect(screen.getByLabelText("Target release", { selector: "select" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Compute the update route" })).toBeDisabled();
  });

  it("route: timeline, step channels, provenance 'as of', integrity-only checksum and the tie-break note", async () => {
    mock(basePlan());
    render(<UpgradeShell onExit={() => {}} />);
    const timeline = await screen.findByRole("list", { name: /Update route: 4.20.14 to 4.20.44 to 4.21.40 to 4.22.22/ });
    expect(within(timeline).getByRole("button", { name: /Update 2: 4.20.44 to 4.21.40, minor update, channel stable-4.21/ })).toBeInTheDocument();
    // v2.3.0 minimalist (U01): one heading, the route in one line, and the "as of" warning where it cannot be missed.
    const route = screen.getByRole("heading", { name: "Route" }).closest("section");
    expect(within(route).getByText("3 updates · all recommended by Red Hat")).toBeInTheDocument();
    expect(within(route).getByText(/uses a graph snapshot from/)).toBeInTheDocument();
    // Provenance, checksum wording and the tie-break note are behind one "Route details" disclosure.
    expect(screen.queryByText(/integrity of this copy only/)).toBeNull();
    expect(screen.queryByText(/not a safety ranking/)).toBeNull();
    fireEvent.click(within(route).getByRole("button", { name: /Expand Route details/ }));
    expect(screen.getByText(/not a safety ranking/)).toBeInTheDocument();
    expect(screen.getByText(/oc-mirror's shortestPath option is a different thing/)).toBeInTheDocument();
    expect(screen.getAllByText(/imported snapshot \(not fetched by Architect\)/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/integrity of this copy only; the graph is not signed/).length).toBeGreaterThan(0);
    fireEvent.click(within(timeline).getByRole("button", { name: /Update 3/ }));
    expect(await screen.findByRole("heading", { name: "Update 3: 4.21.40 → 4.22.22" })).toBeInTheDocument();
  });

  it("owner Quick Start P1: Compute the route scrolls to the result and focuses it, once, after it rendered", async () => {
    const spy = vi.fn();
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = spy;
    try {
      mock(basePlan());
      render(<UpgradeShell onExit={() => {}} />);
      const btn = await screen.findByRole("button", { name: /Compute the route again/ });
      spy.mockClear();
      fireEvent.click(btn);
      await waitFor(() => expect(document.activeElement?.textContent).toBe("Route"));
      expect(spy.mock.calls.length).toBe(1);
      expect(spy.mock.instances[0].tagName).toBe("SECTION");
      // Nothing pulls the page back afterwards (no repeat on re-render).
      await new Promise((r) => setTimeout(r, 50));
      expect(spy.mock.calls.length).toBe(1);
    } finally { Element.prototype.scrollIntoView = orig; }
  });

  it("Target release is usable at once: reachable releases are computed from the loaded graph, never fetched after each change", async () => {
    // Reproduced in Chrome 157 before this fix: a /targets round trip disabled the select and then replaced its
    // options, closing a popup the user had just opened (so only a second click, often on the arrow, worked).
    mock(basePlan());
    render(<UpgradeShell onExit={() => {}} />);
    const target = await screen.findByLabelText("Target release", { selector: "select" });
    await waitFor(() => expect(target).toBeEnabled());
    expect(within(target).getByRole("option", { name: /4.22.22 \(3 updates\)/ })).toBeInTheDocument();
    expect(calls.some(([p]) => p.includes("/targets"))).toBe(false);
  });

  it("conditional-only targets appear only inside the deliberate review", async () => {
    mock(basePlan());
    render(<UpgradeShell onExit={() => {}} />);
    const target = await screen.findByLabelText("Target release", { selector: "select" });
    await waitFor(() => expect(within(target).getByRole("option", { name: /4.22.22/ })).toBeInTheDocument());
    expect(within(target).queryByRole("option", { name: /4.22.1 ⚠ known risk/ })).toBeNull();
    // One line says how many targets need an update with a known risk and how to choose one. Owner review
    // 2026-11-20: no pooled risk table of OTHER targets' routes (those risks are not on the chosen route).
    // Owner QA final delta: one compact row — "Include releases with known risks" + the count; details behind the help icon.
    expect(within(target.closest(".upgrade-fields")).getByRole("switch", { name: "Include releases with known risks" })).toHaveAttribute("aria-checked", "false");
    expect(within(target.closest(".upgrade-fields")).getByText("1 more")).toBeInTheDocument();
    expect(screen.queryByRole("note", { name: "Why some targets need a conditional update" })).toBeNull();
    expect(screen.queryByText(/Which risks, and do they apply to my cluster/)).toBeNull();
    cleanup();
    mock(basePlan({ conditionalReview: { enabled: true, acknowledgedRisks: [] } }));
    render(<UpgradeShell onExit={() => {}} />);
    const t2 = await screen.findByLabelText("Target release", { selector: "select" });
    await waitFor(() => expect(within(t2).getByRole("option", { name: /4.22.1 ⚠ known risk/ })).toBeInTheDocument());
  });

  it("T07: drag pans the graph; a wheel over the graph zooms (plain or Ctrl/pinch); a wheel elsewhere scrolls the page", () => {
    // jsdom has no PointerEvent; a MouseEvent with pointerId is what browsers deliver for mouse, pen and touch.
    if (!window.PointerEvent) window.PointerEvent = class extends MouseEvent { constructor(t, i = {}) { super(t, i); this.pointerId = i.pointerId; } };
    render(<UpgradeGraphView graph={GRAPH} path={basePlan().path} />);
    const svg = screen.getByRole("group", { name: /stable-4.22 update graph/ });
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400 });
    const before = svg.getAttribute("viewBox");
    fireEvent.pointerDown(svg, { button: 0, clientX: 300, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 200, clientY: 150, pointerId: 1 });
    fireEvent.pointerUp(svg, { pointerId: 1 });
    const moved = svg.getAttribute("viewBox");
    expect(moved).not.toBe(before);
    const plain = new WheelEvent("wheel", { deltaY: -100, clientX: 300, clientY: 200, bubbles: true, cancelable: true });
    act(() => { svg.dispatchEvent(plain); });
    expect(plain.defaultPrevented).toBe(true);
    const zoomed = svg.getAttribute("viewBox");
    expect(zoomed).not.toBe(moved);
    const pinch = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, clientX: 300, clientY: 200, bubbles: true, cancelable: true });
    act(() => { svg.dispatchEvent(pinch); });
    expect(pinch.defaultPrevented).toBe(true);
    const outside = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    document.body.dispatchEvent(outside);
    expect(outside.defaultPrevented).toBe(false);
    expect(screen.getByRole("button", { name: "Fit" })).toBeInTheDocument();
  });
  it("the channel graph has an accessible table and keyboard zoom", () => {
    render(<UpgradeGraphView graph={GRAPH} path={basePlan().path} />);
    const svg = screen.getByRole("group", { name: /stable-4.22 update graph/ });
    fireEvent.keyDown(svg, { key: "+" });
    fireEvent.click(screen.getByRole("button", { name: "Accessible table" }));
    const table = screen.getByRole("table");
    const row = within(table).getByRole("rowheader", { name: "4.21.40" }).closest("tr");
    expect(row).toHaveTextContent("yes");
    expect(row).toHaveTextContent("4.22.22");
    expect(row).toHaveTextContent("4.22.1");
  });
});

describe("Instructions and readiness", () => {
  const INS = {
    ok: true, status: { state: "incomplete", message: "This procedure is conditional: 2 readiness check(s) are blocked or not checked (etcd-backup, cvo-health).", clusterReadiness: "not verified (no cluster evidence)" },
    target: "4.22.22", targetMinor: "4.22", route: ["4.20.14", "4.20.44"], selectedBy: "default-convention", tieBreakNote: "Among equally short recommended routes, the one with the highest release at each step is shown by convention. That is not a safety ranking; you may choose another route.",
    never: ["--force", "--allow-upgrade-with-warnings", "--allow-not-recommended", "oc adm upgrade accept"],
    // v2.3.0 method restructure: the backend names each method (label + description); console with OSUS first.
    methods: Object.fromEntries([["osus-console", "Web console (with your OpenShift Update Service)"], ["osus-cli", "Command line (with your OpenShift Update Service)"], ["no-osus", "Without OpenShift Update Service (advanced)"]].map(([m, label]) => [m, { method: m, label, description: `${m} description: when to use it`, osus: m !== "no-osus", recommended: m === "osus-console", note: `${m} note`, setup: m !== "no-osus" ? [{ title: "Install the OpenShift Update Service Operator", kind: "command", commands: [] }] : [], before: [], after: [], cpo: null,
      hops: [{ index: 0, from: "4.20.14", to: "4.20.44", channel: "stable-4.20", kind: "z-stream", conditional: false, docs: [], steps: [{ title: "Update to 4.20.44", kind: "command", requires: ["etcd-backup"], commands: [{ label: "Start the update", text: m === "no-osus" ? `oc adm upgrade --allow-explicit-upgrade --to-image r/openshift/release-images@sha256:${"b".repeat(64)}` : "oc adm upgrade --to=4.20.44" }], doc: { title: "Updating a cluster in a disconnected environment (OpenShift 4.20)", url: "https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/disconnected_environments/updating-a-cluster-in-a-disconnected-environment", humanVerified: false } }] }] }]))
  };
  it("three methods, web console with OSUS first (an old stored 'osus' key maps to it); conditional status and open checks are spelled out", async () => {
    sessionStorage.setItem("oaa.upgrade.step.v2", "update");
    mock(basePlan({ mirror: { registryUrl: "mirror.example.com:8443/ocp", method: "mirrorToDisk", catalogTag: "source" } }), { instructions: INS });
    render(<UpgradeShell onExit={() => {}} />);
    // v2.3.0 R05: the method is a plain (non-sticky) radio group, not a second sticky tab row.
    expect(await screen.findByRole("radio", { name: "Web console (with your OpenShift Update Service)" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Web console (with your OpenShift Update Service)", "Command line (with your OpenShift Update Service)", "Without OpenShift Update Service (advanced)"]);
    // The backend's "when to use it" description is shown under the selector.
    expect(screen.getByText("osus-console description: when to use it")).toBeInTheDocument();
    expect(document.querySelector(".upgrade-instructions .mirroring-tabs")).toBeNull();
    // R01: the next update leads, in the first viewport.
    expect(screen.getByRole("heading", { name: /^Next: update 1 of \d+ — / })).toBeInTheDocument();
    // Administrator-run instructions, said plainly; the plan's registry is shown, never asked for again.
    expect(screen.getByText(/Instructions for an administrator to run/)).toBeInTheDocument();
    expect(screen.getAllByText("mirror.example.com:8443/ocp").length).toBeGreaterThan(0);
    expect(within(document.getElementById("upgrade-tabpanel-update")).queryByLabelText(/Mirror registry/, { selector: "input" })).toBeNull();
    // R06: one optional copy (the transfer already carries the instructions), not a download per update.
    expect(screen.getAllByRole("button", { name: /^Download/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Download a copy" })).toBeInTheDocument();
    // The blocker counts lead ("Before you start"); the long status sentence is not repeated as a banner.
    expect(screen.getByText(/Before you start:/)).toBeInTheDocument();
    expect(screen.queryByText(/This procedure is conditional/)).toBeNull();
    expect(screen.getByText(/First time:/)).toBeInTheDocument();
    // R04: one-time setup is its own collapsible section (open while the first update is next).
    // Owner QA final delta: one instruction section at a time; a first-time plan opens "Set up once".
    expect(screen.getByRole("heading", { name: /Set up once: OpenShift Update Service/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set up once" })).toHaveAttribute("aria-current", "step");
    fireEvent.click(screen.getByRole("radio", { name: "Without OpenShift Update Service (advanced)" }));
    fireEvent.click(screen.getByRole("button", { name: /^Update 1 of 1/ }));
    expect(screen.getByText(/--to-image r\/openshift\/release-images@sha256:/)).toBeInTheDocument();
    expect(screen.getByText("no-osus description: when to use it")).toBeInTheDocument();
    // Keyboard: ArrowRight from the last method wraps to the first.
    fireEvent.keyDown(screen.getByRole("radio", { name: "Without OpenShift Update Service (advanced)" }), { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "Web console (with your OpenShift Update Service)" })).toHaveAttribute("aria-checked", "true");
    // Documentation provenance labels moved out of the task text (into the link's title).
    expect(screen.queryByText(/link not yet confirmed by a person/)).toBeNull();
  });
  it("readiness states are words and icons; attested is never 'verified'", async () => {
    sessionStorage.setItem("oaa.upgrade.step.v2", "readiness");
    const readiness = { summary: { state: "incomplete", blocked: 0, pending: 0, notChecked: 1, warnings: 0, attested: 1, clusterReadiness: "not verified (no cluster evidence)" }, cpo: null,
      checks: [{ id: "etcd-backup", group: "cluster", state: "ATTESTED", title: "etcd backup", detail: "Stated by the administrator.", attestable: true }, { id: "cvo-health", group: "cluster", state: "NOT_CHECKED", title: "Cluster version operator", detail: "Import it.", action: { kind: "import", inventoryKind: "clusterversion" } }],
      attestable: { "etcd-backup": "A current etcd backup exists." }, inventoryCommands: { clusterversion: "oc get clusterversion version -o json", csv: "c", subscription: "s", mcp: "m" } };
    // Mirror & export can be entered only with prepared stages (owner QA delta D01: the stepper uses Next's gate).
    mock(basePlan({ stages: [{ id: "s1", release: "4.20.44", minor: "4.20", profileId: "p-s1" }] }), { readiness });
    render(<UpgradeShell onExit={() => {}} />);
    // Owner QA final delta: the readiness checks are in the "Before updating" instruction section.
    // (Here the instructions do not load, so the checks show without the section navigator — never hidden.)
    const beforeBtn = screen.queryByRole("button", { name: /^Before updating/ });
    if (beforeBtn) fireEvent.click(beforeBtn);
    expect(await screen.findByText("✎ Your statement")).toBeInTheDocument();
    expect(screen.getAllByText("? Not checked").length).toBeGreaterThan(0);
    expect(screen.getByText(/Cluster readiness: not verified/)).toBeInTheDocument();
    expect(screen.getByText(/never as verified/)).toBeInTheDocument();
    // The attestation checkbox sits beside its words (not a lone, stretched box).
    const box = screen.getByRole("checkbox", { name: /A current etcd backup exists/ });
    expect(box.closest("label").classList.contains("toggle-row")).toBe(true);
    // Owner QA P4: each evidence check points to the one readiness bundle; one command's output
    // stays available under Advanced, with the exact read-only command.
    const cvo = screen.getByText("Cluster version operator").closest("li");
    fireEvent.click(within(cvo).getByRole("button", { name: "Upload the readiness bundle" }));
    expect(document.activeElement).toHaveTextContent("Download oaa-readiness-collector.sh");
    fireEvent.click(screen.getByRole("button", { name: "Import one command's output…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("What you are importing", { selector: "select" })).toHaveValue("clusterversion");
    expect(within(dialog).getByText("oc get clusterversion version -o json")).toBeInTheDocument();
    // Before mirroring vs before updating the cluster are separate questions, asked where they matter
    // (v2.3.0 consolidation): cluster checks open Update the cluster; "Before mirroring" opens Mirror.
    expect(screen.getByRole("heading", { name: "Before updating the cluster" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Before mirroring" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Mirror/ }));
    expect(await screen.findByRole("heading", { name: "Before mirroring" })).toBeInTheDocument();
  });
});

describe("plan deletion (layered consent)", () => {
  it("the plan record by default; stage profile records only when ticked; disk data always kept", async () => {
    mock(basePlan(), { deletion: { planRecord: { id: "u-testplan0001" }, stageProfiles: [{ id: "p-s1", name: "Prod · stage 1 · 4.20.44", running: false, retainedPaths: { archivePath: "/data/oc-mirror/profiles/p-s1/archives", workspacePath: "/w", cachePath: "/c" } }] } });
    render(<UpgradeShell onExit={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete plan…" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByText(/kept as an ordinary Mirroring profile/)).toBeInTheDocument());
    expect(within(dialog).getByText(/\/data\/oc-mirror\/profiles\/p-s1\/archives/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("checkbox"));
    expect(within(dialog).getByText(/Stage profile record “Prod · stage 1 · 4.20.44”/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete the plan and its stage profile records" }));
    await waitFor(() => expect(calls.some(([p, m]) => m === "DELETE" && p === "/api/upgrade/plans/u-testplan0001?removeStageProfiles=true")).toBe(true));
  });
  // B1 (owner retest 2026-12-03): Rename was a compact secondary and Delete plan… a full-size filled red button
  // (.danger.mini had no size rule). Now one size; Delete is the documented secondary destructive; consent unchanged.
  it("Rename and Delete plan… share one button size; Delete is a secondary destructive", async () => {
    mock(basePlan(), { deletion: { planRecord: { id: "u-testplan0001" }, stageProfiles: [] } });
    render(<UpgradeShell onExit={() => {}} />);
    const del = await screen.findByRole("button", { name: "Delete plan…" });
    const ren = screen.getByRole("button", { name: "Rename" });
    for (const b of [del, ren]) expect(b.classList.contains("mini")).toBe(true);
    expect(del.classList.contains("ghost") && del.classList.contains("destructive")).toBe(true);
    expect(del.classList.contains("danger")).toBe(false);
    expect(ren.classList.contains("ghost")).toBe(true);
    fireEvent.click(del);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
  // U1-a (D-9): deleting a plan ends its catalog scan session — no queued scan starts, nothing about the plan is
  // kept — and forgets its memory-only credential; the running server job is left to finish (no stop request).
  it("deleting the plan ends its catalog scan session and forgets its credential", async () => {
    _resetRouteScanSessionsForTests();
    _resetSourceCredentialsForTests();
    mock(basePlan(), { deletion: { planRecord: { id: "u-testplan0001" }, stageProfiles: [] } });
    const base = vi.mocked(apiFetch).getMockImplementation();
    let deleted = false;
    vi.mocked(apiFetch).mockImplementation((p, opts = {}) => {
      if (p === "/api/operators/scan") { calls.push([p, "POST", opts.body]); return new Promise(() => {}); }
      if (opts.method === "DELETE") deleted = true;
      // After the DELETE the server no longer lists the plan.
      if (p === "/api/upgrade" && deleted) return Promise.resolve({ _schema: "oaa.upgrade.slice/v1", activePlanId: null, plans: [], supportedMinors: ["4.20", "4.21", "4.22"], highSide: false });
      return base(p, opts);
    });
    const key = planCredentialKey("u-testplan0001");
    setSourceCredential(key, { secret: JSON.stringify({ auths: { x: { auth: "eA==" } } }) }, "scan");
    runRouteScans("u-testplan0001", key, [{ minor: "4.21" }, { minor: "4.22" }]);
    expect(_routeScanSessionCountForTests()).toBe(1);
    render(<UpgradeShell onExit={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete plan…" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Delete the plan" }));
    await waitFor(() => expect(calls.some(([p, m]) => m === "DELETE" && p.startsWith("/api/upgrade/plans/u-testplan0001"))).toBe(true));
    await waitFor(() => expect(_routeScanSessionCountForTests()).toBe(0));
    expect(getSourceCredential(key)).toBe(null);
    expect(calls.filter(([p]) => p === "/api/operators/scan").length).toBe(1);
    expect(calls.some(([p]) => /\/api\/jobs\/.+\/stop$/.test(p))).toBe(false);
  });
  it("refused while a stage runs", async () => {
    mock(basePlan(), { deletion: { stageProfiles: [{ id: "p-s1", name: "s1", running: true, retainedPaths: {} }] } });
    render(<UpgradeShell onExit={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete plan…" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByText(/A stage of this plan is running/)).toBeInTheDocument());
    expect(within(dialog).getByRole("button", { name: "Delete the plan" })).toBeDisabled();
  });
});


describe("sticky tabs and tab-change scrolling (correction pass)", () => {
  it("the Upgrade layout lets its columns shrink, so narrow screens scroll the tab row, not the whole area", () => {
    // Layout is not computed in jsdom; the rendered 390 px check (Playwright probe) found #upgrade-main 700 px wide
    // without these rules. They mirror .mirroring-layout > * { min-width: 0 }.
    const css = read("styles.css");
    expect(css).toMatch(/\.upgrade-layout > \* \{ min-width: 0; \}/);
    expect(css).toMatch(/@media \(max-width: 900px\) \{\s*\.upgrade-layout \{\s*grid-template-columns: minmax\(0, 1fr\);/);
  });
  it("the tab row sits after an anchor, the header height is measured, and a deep scroll returns to the new tab's start", async () => {
    mock(basePlan({ stages: [{ id: "s1", release: "4.20.44", minor: "4.20", profileId: "p-s1" }] }));
    const { container } = render(<UpgradeShell onExit={() => {}} />);
    const tabs = await screen.findByRole("tablist", { name: /Prod: steps/ });
    const anchor = tabs.previousElementSibling;
    expect(anchor.classList.contains("mirroring-tabs-anchor")).toBe(true);
    expect(container.querySelector(".upgrade-shell").style.getPropertyValue("--mirroring-header-h")).toMatch(/px$/);
    expect(within(tabs).getAllByRole("tab").map((t) => t.querySelector("span:nth-child(2)").textContent)).toEqual(["Plan route", "Choose content", "Mirror & export", "Receive & update"]);
    const main = document.getElementById("upgrade-main");
    Object.defineProperty(main, "scrollHeight", { value: 5000, configurable: true });
    Object.defineProperty(main, "clientHeight", { value: 800, configurable: true });
    main.scrollTop = 1200;
    anchor.getBoundingClientRect = () => ({ top: -700, bottom: -700, left: 0, right: 0, width: 0, height: 0 });
    main.getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 0, width: 0, height: 800 });
    fireEvent.click(within(tabs).getByRole("tab", { name: /^Mirror/ }));
    expect(main.scrollTop).toBe(500);
    // Keyboard activation reveals too; panels stay mounted (entered state is kept).
    main.scrollTop = 1200;
    fireEvent.keyDown(within(tabs).getByRole("tab", { name: /^Mirror/ }), { key: "ArrowLeft" });
    expect(within(tabs).getByRole("tab", { name: /Choose content/ })).toHaveAttribute("aria-selected", "true");
    expect(main.scrollTop).toBe(500);
    expect(document.getElementById("upgrade-tabpanel-route").hidden).toBe(true);
    expect(within(document.getElementById("upgrade-tabpanel-route")).getByLabelText("Current release", { selector: "select" })).toBeInTheDocument();
  });
  it("near the top nothing moves", async () => {
    mock(basePlan());
    render(<UpgradeShell onExit={() => {}} />);
    const tabs = await screen.findByRole("tablist", { name: /Prod: steps/ });
    const main = document.getElementById("upgrade-main");
    main.scrollTop = 40;
    tabs.previousElementSibling.getBoundingClientRect = () => ({ top: 120, bottom: 120, left: 0, right: 0, width: 0, height: 0 });
    main.getBoundingClientRect = () => ({ top: 0, bottom: 800, left: 0, right: 0, width: 0, height: 800 });
    fireEvent.click(within(tabs).getByRole("tab", { name: /Choose content/ }));
    expect(main.scrollTop).toBe(40);
  });
});

const STAGED = () => basePlan({
  stages: [{ id: "s1", release: "4.20.44", minor: "4.20", profileId: "p-1" }],
  stageViews: [{ id: "s1", release: "4.20.44", minor: "4.20", linkedProfileId: "p-1", content: { state: "planned", evidence: [] }, clusterUpdated: "none" }]
});
const openImporter = async () => {
  sessionStorage.setItem("oaa.upgrade.step.v2", "content");
  mock(STAGED());
  render(<UpgradeShell onExit={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Import previous configuration…" }));
  return screen.findByLabelText("ImageSetConfiguration files", { selector: "input" });
};

describe("Import previous configuration (Content step)", () => {
  it("owner QA P8: one introduction (not two) and the shared drop zone instead of the native file control", async () => {
    const input = await openImporter();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByText(/imported preset — unverified/).length).toBe(1);
    expect(input.hidden).toBe(true);
    expect(within(dialog).getByRole("button", { name: /Choose files: ImageSetConfiguration files/ })).toBeInTheDocument();
    expect(within(dialog).getByText(/Drop files here/)).toBeInTheDocument();
  });

  it("owner QA P8 + consolidation: one toolbar with catalog status, the check and the import action; one compact stage bar", async () => {
    sessionStorage.setItem("oaa.upgrade.step.v2", "content");
    mock(STAGED());
    render(<UpgradeShell onExit={() => {}} />);
    const toolbar = await screen.findByRole("region", { name: "Catalog status and checks" });
    expect(within(toolbar).getByText(/Catalog data: /)).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "Check selected operators" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "Catalog data and pull secret" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "Import previous configuration…" })).toBeInTheDocument();
    const bar = screen.getByRole("navigation", { name: "Stages" });
    expect(within(bar).getByRole("button", { name: /^Stage 1 · 4\.20\.44/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("a compact action, not a whole page: reviewed per file, conflicts shown, accepted as unverified presets and added to stages", async () => {
    const input = await openImporter();
    const f1 = new File(["apiVersion: mirror.openshift.io/v2alpha1"], "a.yaml", { type: "text/yaml" });
    const f2 = new File(["apiVersion: mirror.openshift.io/v2alpha1"], "b.yaml", { type: "text/yaml" });
    fireEvent.change(input, { target: { files: [f1, f2] } });
    await screen.findByRole("heading", { name: "Operators found" });
    expect(screen.getByText(/hint · unverified/)).toBeInTheDocument();
    expect(screen.getByText(/not the cluster's current release/)).toBeInTheDocument();
    expect(screen.getByText(/Files name different channels/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Add odf-operator" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Add kubevirt-hyperconverged" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Also add the ticked operators to every stage/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Add the ticked items" }));
    await waitFor(() => expect(calls.some(([p]) => p.endsWith("/operator-intent/apply-to-stages"))).toBe(true));
    const body = JSON.parse(calls.find(([p]) => p.endsWith("/operator-intent"))[2]);
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]).toMatchObject({ name: "kubevirt-hyperconverged", confidence: "imported-preset", category: "preset-mirrored", channel: "stable" });
    expect(body.entries[0].sources.map((x) => x.file)).toEqual(["a.yaml", "b.yaml"]);
    expect(JSON.parse(calls.find(([p]) => p.endsWith("/apply-to-stages"))[2]).keys).toEqual(["redhat|kubevirt-hyperconverged"]);
    expect(await screen.findByText(/recorded as unverified presets/)).toBeInTheDocument();
  });
  it("a release hint never replaces the current release without confirmation", async () => {
    const input = await openImporter();
    fireEvent.change(input, { target: { files: [new File(["x"], "a.yaml")] } });
    fireEvent.click(await screen.findByRole("button", { name: /Use 4.20.10 as the current release/ }));
    await waitFor(() => expect(screen.getAllByRole("dialog").some((d) => /not evidence of what the cluster runs/.test(d.textContent))).toBe(true));
    expect(calls.some(([p, m, b]) => m === "POST" && p === "/api/upgrade/plans/u-testplan0001" && String(b).includes("4.20.10"))).toBe(false);
  });
});

describe("stage progress (correction pass)", () => {
  it("steps come from evidence only; mirror to mirror marks disk/transfer as not needed; no percentages", () => {
    render(<StageProgress view={{ id: "s2", clusterUpdated: "none", content: { state: "in-registry-unverified", evidence: [{ kind: "mirrored-to-registry" }] } }} />);
    const list = screen.getByRole("list", { name: "Stage 2 content progress" });
    expect(within(list).getByText("Mirrored to disk (not needed)")).toBeInTheDocument();
    expect(within(list).getByText("In the registry").closest("li")).toHaveAttribute("data-state", "done");
    expect(within(list).getByText("Verified in the registry").closest("li")).toHaveAttribute("aria-current", "step");
    // Content only: whether the cluster was updated is never part of the mirroring tracker.
    expect(list.textContent).not.toMatch(/Cluster/);
    expect(list.textContent).not.toMatch(/%/);
  });
  it("a running stage marks only its next step as in progress", () => {
    render(<StageProgress view={{ id: "s1", clusterUpdated: "none", content: { state: "running", evidence: [] } }} />);
    expect(screen.getByText("Mirrored to disk (in progress)").closest("li")).toHaveAttribute("data-state", "active");
  });
});
