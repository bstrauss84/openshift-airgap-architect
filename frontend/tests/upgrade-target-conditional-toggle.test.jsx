/**
 * v2.3.0 owner finding U01 — the "show targets that need an update with a known risk"
 * affordance sits directly under the Target release selector (one control, not two), says how
 * many extra targets it reveals, groups them separately once revealed, has clear empty states,
 * and never changes the current selection when toggled.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, within, cleanup } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import UpgradeShell from "../src/upgrade/UpgradeShell.jsx";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const DIGEST = `quay.io/openshift-release-dev/ocp-release@sha256:${"b".repeat(64)}`;
const VERSIONS = ["4.20.14", "4.20.44", "4.21.40", "4.22.1", "4.22.2", "4.22.22"];
const graphWith = (conditional) => ({
  channel: "stable-4.22", arch: "amd64", versions: VERSIONS,
  nodes: Object.fromEntries(VERSIONS.map((v) => [v, { payload: DIGEST, errataUrl: null, channels: ["stable-4.22"] }])),
  edges: [["4.20.14", "4.20.44"], ["4.20.44", "4.21.40"], ["4.21.40", "4.22.22"]],
  conditional, excludedUnsupported: 0, invalidNodes: 0
});
const RISK = { name: "SomeRisk", url: "https://issues.redhat.com/x", message: "m", ruleTypes: ["PromQL"] };
const WITH_RISKS = graphWith([{ from: "4.21.40", to: "4.22.1", risks: [RISK] }, { from: "4.21.40", to: "4.22.2", risks: [RISK] }]);
const NO_RISKS = graphWith([]);
const FRESH = { source: "imported", origin: "snapshot", channel: "stable-4.22", arch: "amd64", sourceUrl: null, fetchedAt: "2026-11-06T16:50:00.000Z", capturedAtKnown: true, bodySha256: "c".repeat(64), stale: true, counts: { versions: 6, edges: 3, conditional: 2, excludedUnsupported: 0 } };
const basePlan = (extra = {}) => ({
  id: "u-testplan0001", name: "Prod", kind: "planned", contentScope: "operators", arch: "amd64", currentChannel: "stable-4.20", planningChannel: "stable-4.22", channelPolicy: "stable",
  current: "4.20.14", target: "4.22.22", strategy: "standard", channelStrategy: "per-minor", method: "osus", graphSource: "imported",
  conditionalReview: { enabled: false, acknowledgedRisks: [] }, stages: [], stageViews: [], inventory: null, readiness: { attestations: {} },
  updatedAt: "2026-11-06T17:00:00.000Z", graph: FRESH, pathStatus: "none", path: null,
  ...extra
});

let posts;
const mock = (plan, graph = WITH_RISKS) => {
  posts = [];
  let current = plan;
  vi.mocked(apiFetch).mockImplementation((p, opts = {}) => {
    if (p === "/api/upgrade") return Promise.resolve({ _schema: "oaa.upgrade.slice/v1", activePlanId: current.id, plans: [current], supportedMinors: ["4.20", "4.21", "4.22"], highSide: false });
    if (p.startsWith("/api/upgrade/graph?")) return Promise.resolve({ graph: FRESH, normalized: graph });
    if (p === `/api/upgrade/plans/${plan.id}` && opts.method === "POST") {
      const patch = JSON.parse(opts.body);
      posts.push(patch);
      current = { ...current, ...patch };
      return Promise.resolve(current);
    }
    if (p === "/api/mirroring") return Promise.resolve({ profiles: [] });
    return Promise.resolve({});
  });
};

const targetStack = (target) => target.closest(".upgrade-fields"); // the Target field and its known-risk row (owner, 2026-12-01)
const toggleIn = (stack) => within(stack).getByRole("switch", { name: /Include releases with known risks/ });

beforeEach(() => { sessionStorage.clear(); vi.mocked(apiFetch).mockReset(); });
afterEach(cleanup);

describe("U01: known-risk targets toggle next to the Target release", () => {
  it("sits in the Target release field, states how many targets it reveals, and is the only such control", async () => {
    mock(basePlan());
    render(<UpgradeShell onExit={() => {}} />);
    const target = await screen.findByLabelText("Target release", { selector: "select" });
    await waitFor(() => expect(within(target).getByRole("option", { name: /4.22.22/ })).toBeInTheDocument());
    const stack = targetStack(target);
    const sw = toggleIn(stack);
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(within(stack).getByText("2 more")).toBeInTheDocument();
    // Owner QA final delta: no "Showing" label and no stacked text; the explanation (risks may apply to only some
    // clusters; never forced) is behind the help icon.
    expect(stack.textContent).not.toMatch(/Showing|Not listed\?/);
    expect(within(stack.querySelector(".upgrade-cond-row")).getByRole("button", { name: /help|More information/i })).toBeInTheDocument();
    // One control, not two: the old distant "Review conditional updates" row is gone.
    expect(screen.getAllByRole("switch", { name: /known risk|conditional/i })).toHaveLength(1);
    expect(screen.queryByText("Review conditional updates")).toBeNull();
  });

  it("turning it on reveals the extra targets in their own group and leaves the selection unchanged", async () => {
    mock(basePlan());
    render(<UpgradeShell onExit={() => {}} />);
    const target = await screen.findByLabelText("Target release", { selector: "select" });
    await waitFor(() => expect(within(target).getByRole("option", { name: /4.22.22/ })).toBeInTheDocument());
    expect(within(target).queryByRole("option", { name: /4.22.1 ⚠ known risk/ })).toBeNull();
    fireEvent.click(toggleIn(targetStack(target)));
    await waitFor(() => expect(within(target).getByRole("option", { name: /4.22.1 ⚠ known risk/ })).toBeInTheDocument());
    expect(posts).toEqual([{ conditionalReview: { enabled: true, acknowledgedRisks: [] } }]);
    expect(posts[0]).not.toHaveProperty("target");
    expect(target.value).toBe("4.22.22");
    const groups = Array.from(target.querySelectorAll("optgroup"));
    expect(groups.map((g) => g.label)).toEqual(["Recommended route", "Only via an update with a known risk"]);
    expect(within(groups[0]).getByRole("option", { name: /4.22.22/ })).toBeInTheDocument();
    expect(Array.from(groups[1].querySelectorAll("option")).map((o) => o.value)).toEqual(["4.22.1", "4.22.2"]);
    expect(toggleIn(targetStack(target))).toHaveAttribute("aria-checked", "true");
  });

  it("with no known-risk targets it shows a clear empty state instead of a switch", async () => {
    mock(basePlan(), NO_RISKS);
    render(<UpgradeShell onExit={() => {}} />);
    const target = await screen.findByLabelText("Target release", { selector: "select" });
    await waitFor(() => expect(within(target).getByRole("option", { name: /4.22.22/ })).toBeInTheDocument());
    const stack = targetStack(target);
    expect(within(stack).queryByRole("switch")).toBeNull();
    expect(within(stack).getByText(/No releases with known risks for this route/)).toBeInTheDocument();
  });

  it("a review left on with nothing to reveal can still be turned off from the same place", async () => {
    mock(basePlan({ conditionalReview: { enabled: true, acknowledgedRisks: [] } }), NO_RISKS);
    render(<UpgradeShell onExit={() => {}} />);
    const target = await screen.findByLabelText("Target release", { selector: "select" });
    await waitFor(() => expect(within(target).getByRole("option", { name: /4.22.22/ })).toBeInTheDocument());
    const sw = toggleIn(targetStack(target));
    expect(sw).toHaveAttribute("aria-checked", "true");
    fireEvent.click(sw);
    await waitFor(() => expect(posts).toEqual([{ conditionalReview: { enabled: false, acknowledgedRisks: [] } }]));
  });
});
