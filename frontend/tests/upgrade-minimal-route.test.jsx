/**
 * v2.3.0 minimalist redesign — Plan route (U01, T06, T08, D14).
 *
 * The selected route's risks come first, each with the update it affects, who it applies to, how to check the
 * cluster and what to do; acknowledging is the administrator's statement, never a safety proof. A changed graph
 * says what changed for this route and offers the recompute. Back/Next never bypass a step's blocker.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react";
import { RouteRisks, RouteFreshness, routeSummary } from "../src/upgrade/PathTab.jsx";
import { StepNav, stepBlocker } from "../src/upgrade/UpgradeShell.jsx";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
afterEach(cleanup);

const risk = { name: "VSphereConfigCloudControllerCrash", url: "https://access.redhat.com/solutions/1", message: "vSphere clusters with empty vCenter settings may crash.", ruleTypes: ["PromQL"] };
const path = {
  path: ["4.20.8", "4.20.46", "4.21.42", "4.22.22"],
  conditional: true,
  hops: [
    { from: "4.20.8", to: "4.20.46", kind: "z-stream", channel: "stable-4.20", conditional: true, risks: [risk] },
    { from: "4.20.46", to: "4.21.42", kind: "minor", channel: "stable-4.21", conditional: false, risks: [] },
    { from: "4.21.42", to: "4.22.22", kind: "minor", channel: "stable-4.22", conditional: false, risks: [] }
  ]
};

describe("the route's own risks (T06)", () => {
  it("one line summary", () => {
    expect(routeSummary(path)).toBe("3 updates · 1 with a known risk");
    expect(routeSummary({ hops: [{ conditional: false }] })).toBe("1 update · all recommended by Red Hat");
  });

  it("names the affected update, who it applies to, the source, how to check and what to do; the acknowledgement is a statement", () => {
    const onAck = vi.fn();
    const hops = path.hops.map((h, i) => ({ ...h, index: i })).filter((h) => h.conditional);
    render(<RouteRisks plan={{ id: "u-x" }} hops={hops} acked={new Set()} readOnly={false} onAck={onAck} />);
    const item = screen.getByText(/Update 1 \(4.20.8 → 4.20.46\):/).closest("li");
    expect(within(item).getByRole("link", { name: "VSphereConfigCloudControllerCrash" })).toHaveAttribute("href", "https://access.redhat.com/solutions/1");
    expect(within(item).getByText("applies only to some clusters")).toBeInTheDocument();
    expect(within(item).getByText("oc adm upgrade recommend --version 4.20.46")).toBeInTheDocument();
    expect(item.textContent).toMatch(/If it applies:.*do not take this update/);
    expect(item.textContent).toMatch(/it does not make the update safe/);
    fireEvent.click(within(item).getByRole("checkbox"));
    expect(onAck).toHaveBeenCalledWith("VSphereConfigCloudControllerCrash", true);
  });
});

describe("a changed graph (T08)", () => {
  it("lists what changed for this route and offers the recompute", () => {
    const onRecompute = vi.fn();
    render(<RouteFreshness plan={{ pathStatus: "graph-changed", routeChanges: { summary: "edge-removed", action: "Compute the route again: an update on this route is no longer in Red Hat's graph.", hops: [{ from: "4.20.46", to: "4.21.42", was: "recommended", now: "missing", newRisks: [] }, { from: "4.21.42", to: "4.22.22", was: "recommended", now: "recommended", newRisks: [] }] } }} busy="" readOnly={false} onRecompute={onRecompute} />);
    expect(screen.getByText(/Red Hat's update graph has changed since this route was computed/)).toBeInTheDocument();
    expect(screen.getByText("4.20.46 → 4.21.42: no longer in the graph")).toBeInTheDocument();
    expect(screen.queryByText(/4.21.42 → 4.22.22/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Compute the route again" }));
    expect(onRecompute).toHaveBeenCalled();
  });

  it("a current route shows nothing extra", () => {
    const { container } = render(<RouteFreshness plan={{ pathStatus: "current" }} busy="" readOnly={false} onRecompute={() => {}} />);
    expect(container.textContent).toBe("");
  });
});

describe("Back / Next (D14)", () => {
  const planned = (extra = {}) => ({ kind: "planned", path: path, stages: [{ id: "s1" }], stagesStale: false, ...extra });
  it("Next is refused with the reason while the step's blocker stands", () => {
    const onGo = vi.fn();
    render(<StepNav plan={planned({ path: null })} tab="route" onGo={onGo} onExit={() => {}} />);
    const next = screen.getByRole("button", { name: "Next: Choose content" });
    expect(next).toBeDisabled();
    expect(screen.getByText("Compute the update route first.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Return to Home" })).toBeInTheDocument();
  });
  it("stale stages block leaving Choose content; Back always works", () => {
    const onGo = vi.fn();
    render(<StepNav plan={planned({ stagesStale: true })} tab="content" onGo={onGo} onExit={() => {}} />);
    expect(screen.getByRole("button", { name: "Next: Mirror & export" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onGo).toHaveBeenCalledWith("route");
  });
  it("the last phase has no Next; a received plan has no blockers", () => {
    render(<StepNav plan={planned()} tab="update" onGo={() => {}} onExit={() => {}} />);
    expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull();
    expect(stepBlocker({ kind: "received", path: null, stages: [] }, "route")).toBeNull();
  });
});

import { GLOSSARY_HINT } from "../src/upgrade/upgradeCopy.js";
describe("plain-English terms (D12)", () => {
  it("defines every term the workflow uses", () => {
    for (const t of ["Update graph", "Known risk", "ImageSetConfiguration", "Archive", "OLM / CatalogSource", "IDMS / ITMS", "OSUS", "MachineHealthCheck"]) expect(GLOSSARY_HINT).toContain(`**${t}`);
  });
});

import UpgradeGraphView from "../src/upgrade/UpgradeGraphView.jsx";
import { act } from "@testing-library/react";
describe("graph drag does not select text (owner Quick Start P1)", () => {
  it("the press is prevented and the svg is marked dragging only during the drag", () => {
    if (!window.PointerEvent) window.PointerEvent = class extends MouseEvent { constructor(t, i = {}) { super(t, i); this.pointerId = i.pointerId; } };
    const graph = { channel: "stable-4.22", arch: "amd64", versions: ["4.21.40", "4.22.22"], nodes: { "4.21.40": {}, "4.22.22": {} }, edges: [["4.21.40", "4.22.22"]], conditional: [] };
    render(<UpgradeGraphView graph={graph} path={{ path: ["4.21.40", "4.22.22"], hops: [{ from: "4.21.40", to: "4.22.22" }] }} supportedMinors={["4.20", "4.21", "4.22"]} />);
    const svg = screen.getByRole("group", { name: /update graph/ });
    const down = new PointerEvent("pointerdown", { button: 0, clientX: 10, clientY: 10, pointerId: 1, bubbles: true, cancelable: true });
    act(() => { svg.dispatchEvent(down); });
    expect(down.defaultPrevented).toBe(true);
    expect(svg.getAttribute("class")).toMatch(/is-dragging/);
    fireEvent.pointerUp(svg, { pointerId: 1 });
    expect(svg.getAttribute("class")).not.toMatch(/is-dragging/);
  });
});
