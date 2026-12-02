/**
 * RC-1 (v2.3.0 reconciliation, P3): the YAML drawer's "Left out of this stage automatically" note listed only
 * entries the stage HELD. A route operator never added to the stage (its scanned catalog lacked it) was shown as
 * "excluded automatically" in the matrix and omitted from the YAML, but the note did not name it.
 */
import { describe, it, expect } from "vitest";
import { stageLeftOut } from "../src/upgrade/UpgradeShell.jsx";

describe("stageLeftOut (YAML drawer note)", () => {
  it("names held-and-excluded entries and never-added route operators, once each", () => {
    expect(stageLeftOut({ operatorSelection: { excluded: ["a"], notAdded: ["ocs-tls-profiles", "a"] } })).toEqual(["a", "ocs-tls-profiles"]);
  });
  it("names a never-added operator when nothing held was excluded (the RC-1 case)", () => {
    expect(stageLeftOut({ operatorSelection: { excluded: [], notAdded: ["ocs-tls-profiles"] } })).toEqual(["ocs-tls-profiles"]);
  });
  it("older data without notAdded, and stages without a selection, are handled", () => {
    expect(stageLeftOut({ operatorSelection: { excluded: ["x"] } })).toEqual(["x"]);
    expect(stageLeftOut({ operatorSelection: null })).toEqual([]);
    expect(stageLeftOut(null)).toEqual([]);
  });
});
