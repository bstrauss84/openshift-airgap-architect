/**
 * B2 (owner retest 2026-12-03, release-blocking): the Upgrade Choose content matrix showed selected Operators in all
 * three stages and the first two phases were ✓, yet Mirror & export → Offline transfer said "0 of 3 stages ready to
 * carry … Not ready to mirror: Select at least one operator."
 *
 * Root cause (reproduced in real Chrome on the candidate code, `release/scripts/b2-repro.mjs`): the Offline transfer
 * panel is mounted (hidden) as soon as the plan opens and fetched its server-computed scope when the stages were
 * prepared — before any operator existed. Choosing operators updates the stage PROFILES, not plan.updatedAt, and the
 * panel's refresh key ignored stage readiness, so the stale scope stayed on screen while the server already reported
 * 11–12 operators and no blockers. Also, "Choose content ✓" meant only "stages prepared", never "content valid".
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
import { apiFetch } from "../src/api.js";
import { PrepareOfflineTransfer } from "../src/upgrade/OfflineTransfer.jsx";
import { stageReadinessSig } from "../src/upgrade/stageStatus.jsx";
import { stepState } from "../src/upgrade/UpgradeShell.jsx";

const releases = ["4.20.46", "4.21.42", "4.22.22"];
const blocker = [{ path: "operators.selected", message: "Select at least one operator." }];
const viewsWith = (ops, blockers) => releases.map((r, i) => ({ id: `s${i + 1}`, release: r, linkedProfileId: `p${i + 1}`,
  content: { state: "planned" }, operatorsSelected: ops, operatorSelection: { entries: [], excluded: [], blocking: 0 }, configBlockers: blockers }));
const plan = (stageViews) => ({ id: "u-b2plan000001", kind: "planned", updatedAt: 1000, stages: stageViews.map((v) => ({ id: v.id })), stageViews });
const scope = (blocked) => ({
  stages: releases.map((r, i) => blocked
    ? { id: `s${i + 1}`, release: r, status: "excluded", reason: "Not ready to mirror: Select at least one operator.", nextAction: "Fix it on Choose content, then mirror the stage." }
    : { id: `s${i + 1}`, release: r, status: "excluded", reason: "Not mirrored to disk yet.", nextAction: "Mirror this stage (Make an offline transfer)." }),
  totals: { stages: 3, included: 0 }, last: null
});

let serverBlocked;
beforeEach(() => {
  serverBlocked = true;
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((p) => Promise.resolve(p.includes("/offline-transfer") ? scope(serverBlocked) : {}));
});
afterEach(cleanup);

describe("B2: the Offline transfer panel follows the server's stage readiness", () => {
  it("re-fetches when operators are chosen (stage readiness changes, plan.updatedAt does not)", async () => {
    const { rerender } = render(<PrepareOfflineTransfer plan={plan(viewsWith(0, blocker))} />);
    expect(await screen.findAllByText(/Select at least one operator/)).toHaveLength(3);
    // Operators chosen: the server now reports them and no blockers; plan.updatedAt is unchanged (profiles changed).
    serverBlocked = false;
    rerender(<PrepareOfflineTransfer plan={plan(viewsWith(11, []))} />);
    await waitFor(() => expect(screen.queryByText(/Select at least one operator/)).toBeNull());
    expect(screen.getAllByText(/Not mirrored to disk yet/)).toHaveLength(3);
  });

  it("the readiness signature covers operator count, config blockers and blocking entries", () => {
    const a = plan(viewsWith(0, blocker));
    expect(stageReadinessSig(plan(viewsWith(11, blocker)))).not.toBe(stageReadinessSig(a));
    expect(stageReadinessSig(plan(viewsWith(0, [])))).not.toBe(stageReadinessSig(a));
    const b = plan(viewsWith(0, blocker)); b.stageViews[0].operatorSelection.blocking = 1;
    expect(stageReadinessSig(b)).not.toBe(stageReadinessSig(a));
    expect(stageReadinessSig(plan(viewsWith(0, blocker)))).toBe(stageReadinessSig(a));
  });
});

describe("B2: Choose content ✓ means every stage's content generates", () => {
  it("is 'needs attention' while any stage has a config blocker, 'done' only when none has", () => {
    expect(stepState(plan(viewsWith(0, blocker)), "content")).toBe("attention");
    expect(stepState(plan(viewsWith(11, [])), "content")).toBe("done");
    expect(stepState({ ...plan([]), stages: [] }, "content")).toBe("todo");
    expect(stepState({ ...plan(viewsWith(11, [])), stagesStale: true }, "content")).toBe("attention");
  });

  it("a platform-only plan (no operators, no blockers) is done", () => {
    expect(stepState(plan(viewsWith(0, [])), "content")).toBe("done");
  });
});
