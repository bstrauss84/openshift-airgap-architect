/**
 * Owner Quick Start P0 (2026-11-30): every catalog scan reported "completed", but with 0 packages (the QA pair's
 * oc-mirror stand-in answered `list operators` with nothing). The toolbar then said "3 of 3 minors loaded" while the
 * picker said "not scanned" and Quick Picks stayed disabled. An empty listing is never a usable scan; once a scan
 * with packages completes, the picker fills by itself — no reload.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import { _resetScanSessionsForTests } from "../src/mirroring/useProfileCatalogs.js";
import { _resetSourceCredentialsForTests, setSourceCredential, planCredentialKey } from "../src/mirroring/sourceCredentialSession.js";
import ContentStep from "../src/upgrade/ContentTab.jsx";
import { scanTiming } from "../src/upgrade/RouteCatalogScan.jsx";
import { scannedAt, emptyKinds, scannedDefault } from "../src/upgrade/routeCatalogs.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
vi.mock("../src/mirroring/MirroringRunPanel.jsx", () => ({ default: () => <div data-testid="run-panel-stub" /> }));

const AT = 1796049826192;
const EMPTY = { redhat: { results: [], updatedAt: AT, empty: true }, certified: { results: [], updatedAt: AT, empty: true }, community: { results: [], updatedAt: AT, empty: true } };
const FULL = {
  redhat: { results: [{ name: "web-terminal", displayName: "Web Terminal", defaultChannel: "fast" }, { name: "odf-operator", displayName: "OpenShift Data Foundation", defaultChannel: "stable-4.22" }], updatedAt: AT + 1000 },
  certified: { results: [{ name: "gpu-operator-certified", displayName: "NVIDIA GPU Operator", defaultChannel: "v26.7" }], updatedAt: AT + 1000 },
  community: { results: [{ name: "argocd-operator", displayName: "Argo CD", defaultChannel: "alpha" }], updatedAt: AT + 1000 }
};

describe("an empty catalog listing is not a scan", () => {
  it("scannedAt/emptyKinds/scannedDefault", () => {
    expect(scannedAt(EMPTY)).toBeNull();
    expect(emptyKinds(EMPTY)).toEqual(["redhat", "certified", "community"]);
    // Never "not in catalog" because of an empty listing: unknown, not absent.
    expect(scannedDefault(EMPTY, { name: "web-terminal", catalog: "redhat" })).toBeNull();
    expect(scannedAt(FULL)).toBe(AT + 1000);
  });
});

const prof = (id, stageId, minor, release) => ({
  id, name: `plan · ${id}`, updatedAt: 1,
  ownedBy: { workflow: "upgrade", planId: "u-1", stageId },
  content: { platform: true, operators: true, additionalImages: false },
  platform: { release: { channel: `stable-${minor}`, patchVersion: release }, version: { selectedMinor: minor, locked: true } },
  operators: { catalogMinor: minor, catalogMinorSource: "platform", selected: [] },
  additionalImages: [], catalogReconciliation: { platformMinor: minor, catalogMinor: minor, source: "platform", conflict: false }, paths: {}
});
const plan = {
  id: "u-1", name: "Route plan", kind: "planned",
  path: { path: ["4.21.42", "4.22.22"], hops: [] },
  stages: [{ id: "s1", release: "4.22.22", profileId: "p-1" }],
  stageViews: [{ id: "s1", release: "4.22.22", minor: "4.22", linkedProfileId: "p-1", operatorsSelected: 0, content: { state: "planned", evidence: [] }, clusterUpdated: "none" }]
};

let phase;
let scanned;
beforeEach(() => {
  phase = "empty"; scanned = false;
  _resetScanSessionsForTests(); _resetSourceCredentialsForTests(); sessionStorage.clear();
  scanTiming.pollMs = 10;
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((path, options = {}) => {
    if (path === "/api/mirroring") return Promise.resolve({ profiles: [prof("p-1", "s1", "4.22", "4.22.22")] });
    if (path === "/api/secrets/rh-pull-secret") return Promise.resolve({ available: false });
    if (path.startsWith("/api/operators/status")) return Promise.resolve(phase === "full" ? FULL : EMPTY);
    if (path === "/api/operators/scan" && options.method === "POST") { scanned = true; return Promise.resolve({ jobs: { redhat: "j-r", certified: "j-c", community: "j-m" } }); }
    if (path.startsWith("/api/jobs/j-")) { phase = "full"; return Promise.resolve({ id: path.split("/").pop(), status: "completed", progress: 100, message: "Completed scan" }); }
    if (/\/channel-evidence/.test(path)) return Promise.resolve({ evidence: [] });
    if (/\/preview$/.test(path)) return Promise.resolve({ imagesetConfig: "kind: ImageSetConfiguration\n" });
    return Promise.resolve({});
  });
});
afterEach(() => { cleanup(); scanTiming.pollMs = 2000; });

describe("Content with the owner's state, then a real scan", () => {
  it("does not claim the minor is loaded, says the scan listed nothing, and fills the picker after a scan without reload", async () => {
    setSourceCredential(planCredentialKey("u-1"), { secret: JSON.stringify({ auths: { "registry.redhat.io": { auth: "dTpw" } } }) }, "scan");
    render(<ContentStep plan={plan} onPlanChanged={() => {}} credentialKey={planCredentialKey("u-1")} />);
    expect(await screen.findByText(/0 of 1 OpenShift minors loaded/)).toBeInTheDocument();
    expect(await screen.findByText(/Scan listed no operators/)).toBeInTheDocument();
    expect(screen.queryByText(/1 of 1 OpenShift minors loaded/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Scan$/ }));
    await waitFor(() => expect(scanned).toBe(true));
    // After the scan completes, the same page (no reload) lists the catalog and offers operators.
    expect(await screen.findByText(/1 of 1 OpenShift minors loaded/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(await screen.findByText(/Web Terminal/, {}, { timeout: 4000 })).toBeInTheDocument();
  });
});

import { StepNav } from "../src/upgrade/UpgradeShell.jsx";
describe("platform releases only (owner Quick Start P0)", () => {
  it("one explicit choice; no operator UI until operators are wanted; choosing sends contentScope", async () => {
    const posts = [];
    const base = vi.mocked(apiFetch).getMockImplementation();
    vi.mocked(apiFetch).mockImplementation((path, options = {}) => {
      if (path === "/api/upgrade/plans/u-1" && options.method === "POST") { posts.push(JSON.parse(options.body)); return Promise.resolve({ ...plan, contentScope: "platform" }); }
      if (path === "/api/mirroring") return Promise.resolve({ profiles: [{ ...prof("p-1", "s1", "4.22", "4.22.22"), content: { platform: true, operators: false, additionalImages: false } }] });
      return base(path, options);
    });
    const changed = vi.fn();
    render(<ContentStep plan={plan} onPlanChanged={changed} credentialKey={planCredentialKey("u-1")} />);
    const choice = await screen.findByRole("radiogroup", { name: "What each update mirrors" });
    expect(screen.queryByRole("heading", { name: "Operators for this update" })).toBeNull();
    expect(screen.getByText(/Choose one to continue/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /OpenShift releases only/ }));
    await waitFor(() => expect(posts).toEqual([{ contentScope: "platform" }]));
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ contentScope: "platform" }));
    expect(choice).toBeInTheDocument();
  });
  it("Next is refused until the choice is made; a platform-only plan can continue", () => {
    const p = { kind: "planned", path: { path: [] }, stages: [{ id: "s1" }], stagesStale: false, stageViews: [{ id: "s1", operatorsSelected: 0 }] };
    const { rerender } = render(<StepNav plan={{ ...p, contentScope: null }} tab="content" onGo={() => {}} onExit={() => {}} />);
    expect(screen.getByRole("button", { name: "Next: Mirror & export" })).toBeDisabled();
    expect(screen.getByText(/Choose what each update mirrors/)).toBeInTheDocument();
    rerender(<StepNav plan={{ ...p, contentScope: "platform" }} tab="content" onGo={() => {}} onExit={() => {}} />);
    expect(screen.getByRole("button", { name: "Next: Mirror & export" })).toBeEnabled();
  });
});
