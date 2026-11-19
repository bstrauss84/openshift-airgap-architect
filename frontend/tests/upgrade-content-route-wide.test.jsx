/**
 * v2.3.0 consolidation (owner item 2): operators are chosen ONCE for the route. The "Add operators"
 * picker is Mirroring's own editor in route mode (no second selected list); each add or remove is
 * applied to every stage through POST /route-operators, and the route table can remove an operator
 * from every stage. The catalog check sits in the toolbar at the top, not at the bottom of a panel.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import { _resetScanSessionsForTests } from "../src/mirroring/useProfileCatalogs.js";
import { _resetSourceCredentialsForTests } from "../src/mirroring/sourceCredentialSession.js";
import ContentStep from "../src/upgrade/ContentTab.jsx";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
vi.mock("../src/mirroring/MirroringRunPanel.jsx", () => ({ default: () => <div data-testid="run-panel-stub" /> }));

const catalogs = (minor) => ({
  redhat: [
    { id: "redhat:web-terminal", name: "web-terminal", displayName: "Web Terminal", defaultChannel: "fast", catalog: "redhat" },
    { id: "redhat:kiali-ossm", name: "kiali-ossm", displayName: "Kiali Operator", defaultChannel: "stable", catalog: "redhat" }
  ],
  certified: [],
  community: [],
  _minor: minor
});
const wrap = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [k, { results: v, updatedAt: "2026-11-07T00:00:00Z" }]));
const prof = (id, stageId, minor, release, selected) => ({
  id, name: `plan · ${id}`, updatedAt: 1,
  ownedBy: { workflow: "upgrade", planId: "u-1", stageId },
  content: { platform: true, operators: true, additionalImages: false },
  platform: { release: { channel: `stable-${minor}`, patchVersion: release }, version: { selectedMinor: minor, locked: true } },
  operators: { catalogMinor: minor, catalogMinorSource: "platform", selected },
  additionalImages: [],
  catalogReconciliation: { platformMinor: minor, catalogMinor: minor, source: "platform", conflict: false },
  paths: {}
});
const wt = (minor) => ({ id: `registry.redhat.io/redhat/redhat-operator-index:v${minor}::web-terminal`, name: "web-terminal", displayName: "Web Terminal", catalog: "redhat", catalogImage: `registry.redhat.io/redhat/redhat-operator-index:v${minor}`, defaultChannel: "fast", sources: ["manual"] });

let fake;
function api(path, options = {}) {
  const method = options.method || "GET";
  const body = options.body ? JSON.parse(options.body) : undefined;
  if (path === "/api/mirroring") return Promise.resolve({ profiles: Object.values(fake.profiles) });
  if (/\/runs$/.test(path)) return Promise.resolve({ runs: [], activeVerification: null });
  if (path === "/api/secrets/rh-pull-secret") return Promise.resolve({ available: false });
  const st = path.match(/^\/api\/operators\/status\?version=(.+)$/);
  if (st) return Promise.resolve(wrap(catalogs(decodeURIComponent(st[1]))));
  if (/\/channel-evidence/.test(path)) return Promise.resolve({ evidence: [] });
  if (/\/route-operators$/.test(path) && method === "POST") { fake.route.push(body); return Promise.resolve({ plan, report: [{ stageId: "s1", added: (body.add || []).map((a) => a.name), removed: (body.remove || []).map((r) => r.name), notInCatalog: [], unconfirmed: [] }] }); }
  const m = path.match(/^\/api\/mirroring\/profiles\/([^/]+)$/);
  if (m && method === "POST") {
    const id = decodeURIComponent(m[1]);
    const p = fake.profiles[id];
    fake.profiles[id] = { ...p, ...(body.content ? { content: { ...p.content, ...body.content } } : {}), operators: { ...p.operators, ...(body.operators || {}) } };
    return Promise.resolve(fake.profiles[id]);
  }
  if (/\/preview$/.test(path)) return Promise.resolve({ imagesetConfig: "kind: ImageSetConfiguration\n" });
  return Promise.resolve({});
}

const plan = {
  id: "u-1", name: "Route plan", kind: "planned",
  path: { path: ["4.20.8", "4.21.42", "4.22.22"], hops: [] },
  stages: [{ id: "s1", release: "4.21.42", profileId: "p-1" }, { id: "s2", release: "4.22.22", profileId: "p-2" }],
  stageViews: [
    { id: "s1", release: "4.21.42", minor: "4.21", linkedProfileId: "p-1", operatorsSelected: 1, content: { state: "planned", evidence: [] }, clusterUpdated: "none" },
    { id: "s2", release: "4.22.22", minor: "4.22", linkedProfileId: "p-2", operatorsSelected: 1, content: { state: "planned", evidence: [] }, clusterUpdated: "none" }
  ]
};

beforeEach(() => {
  fake = { profiles: { "p-1": prof("p-1", "s1", "4.21", "4.21.42", [wt("4.21")]), "p-2": prof("p-2", "s2", "4.22", "4.22.22", [wt("4.22")]) }, route: [] };
  _resetScanSessionsForTests();
  _resetSourceCredentialsForTests();
  sessionStorage.clear();
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(api);
});
afterEach(cleanup);
const settle = () => new Promise((r) => setTimeout(r, 450));

describe("route-wide operator selection on the Content step", () => {
  it("adding in the picker (target catalog by default) is applied to every stage through /route-operators", async () => {
    render(<ContentStep plan={plan} onPlanChanged={() => {}} />);
    await screen.findByRole("heading", { name: "Operators for this update" });
    expect(screen.getByRole("combobox", { name: "Browse the operator catalog of" })).toHaveValue("s2");
    const picker = screen.getByText(/^Add operators/).closest("details");
    const kiali = (await within(picker).findAllByRole("button", { name: /Kiali Operator Package: kiali-ossm/ }))[0];
    fireEvent.click(kiali);
    await settle();
    await waitFor(() => expect(fake.route.length).toBe(1));
    expect(fake.route[0]).toEqual({ fromStageId: "s2", add: [{ name: "kiali-ossm", catalog: "redhat" }] });
    // The picker has no second selected list: the route table is the one list.
    expect(within(picker).queryByRole("heading", { name: /^Selected \(/ })).toBeNull();
  });

  it("“Remove … from every stage” in a row's details removes it everywhere", async () => {
    render(<ContentStep plan={plan} onPlanChanged={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Show details for Web Terminal" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Web Terminal from every stage" }));
    await waitFor(() => expect(fake.route).toEqual([{ remove: [{ name: "web-terminal", catalog: "redhat" }] }]));
    expect(await screen.findByText(/Web Terminal removed from every stage/)).toBeInTheDocument();
  });

  it("the check is at the top: one toolbar, and without the pull secret it opens the catalog panel instead of failing silently", async () => {
    render(<ContentStep plan={plan} onPlanChanged={() => {}} />);
    const toolbar = await screen.findByRole("region", { name: "Catalog status and checks" });
    fireEvent.click(within(toolbar).getByRole("button", { name: "Check selected operators" }));
    expect(await screen.findByText(/Enter the plan's Red Hat pull secret first/)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Catalog data and pull secret" })).toBeInTheDocument();
    // Nothing was scanned or checked by itself.
    expect(vi.mocked(apiFetch).mock.calls.map((c) => c[0]).filter((u) => /operators\/scan|verify-catalogs/.test(u))).toEqual([]);
  });
});
