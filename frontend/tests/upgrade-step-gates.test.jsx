/**
 * v2.3.0 owner QA delta (2026-12-01) D01/D06: one gate for every way forward, and a received plan without the empty
 * Mirror & export step.
 *
 * D01 reproduced at 1b9e35c: "Next: Mirror & export" was disabled until the stages were prepared, but clicking the
 * Mirror & export step in the stepper opened it anyway. Now Next, the stepper, arrow keys and a restored step use the
 * same per-step prerequisites; a locked step says why and is never opened. Review that needs only the route (the
 * update instructions) stays open.
 */
import { describe, it, expect } from "vitest";
import { lockedSteps, resolveStep, stepsFor, stepBlocker } from "../src/upgrade/UpgradeShell.jsx";

const path = { path: ["4.20.14", "4.21.40"], hops: [{ from: "4.20.14", to: "4.21.40", kind: "minor" }] };
const planned = (extra = {}) => ({ id: "u-x", kind: "planned", path, stages: [{ id: "s1" }], stagesStale: false, contentScope: "operators", stageViews: [], ...extra });

describe("one gate (D01)", () => {
  it("Mirror & export is locked with Next's reason until the stages are prepared; the stepper cannot open it", () => {
    const p = planned({ stages: [] });
    expect(stepBlocker(p, "content")).toBe("Prepare the stages first.");
    expect(lockedSteps(p)).toEqual({ mirror: "Prepare the stages first." });
    expect(resolveStep(p, "mirror")).toBe("update");
  });
  it("no route: only Plan route can be entered; a restored later step opens Plan route", () => {
    const p = planned({ path: null, stages: [] });
    expect(Object.keys(lockedSteps(p))).toEqual(["content", "mirror", "update"]);
    expect(resolveStep(p, "update")).toBe("route");
  });
  it("a missing content choice locks Mirror & export only", () => {
    expect(lockedSteps(planned({ contentScope: null }))).toEqual({ mirror: "Choose what each update mirrors (OpenShift releases only, or with Operators)." });
  });
  it("a prepared plan has no locked step", () => {
    expect(lockedSteps(planned())).toEqual({});
  });
});

describe("received plans (D06)", () => {
  it("have three steps; a stored Mirror & export step opens Receive & update; nothing is locked", () => {
    const r = { kind: "received", path, stages: [{ id: "s1" }], stageViews: [] };
    expect(stepsFor(r).map(([k]) => k)).toEqual(["route", "content", "update"]);
    expect(resolveStep(r, "mirror")).toBe("update");
    expect(lockedSteps(r)).toEqual({});
  });
});
