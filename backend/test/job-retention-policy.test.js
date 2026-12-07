/**
 * jobRetention.js — the retention / protection policy on its own (pure; no database). The behaviour through the real
 * deletion paths is job-retention-protection.test.js.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { protectedJobs, planInstallClear, planRetention, parseJobMetadata, EPHEMERAL_JOB_TYPES } from "../src/jobRetention.js";

const DAY = 86400000;
const NOW = 1_800_000_000_000;
const j = (id, type, status, metadata = {}, ageDays = 30) => ({ id, type, status, metadata, updated_at: NOW - ageDays * DAY });
const state = (extra = {}) => ({ mirroring: { profiles: {} }, upgrade: { plans: [] }, ...extra });

describe("protectedJobs", () => {
  it("values, not field names: any saved-state string equal to a job id protects it (future fields included)", () => {
    const kept = protectedJobs({ state: state({ somethingNew: { deep: [{ whatever: "job-aaaaaa" }] } }), jobs: [j("job-aaaaaa", "x", "completed"), j("job-bbbbbb", "x", "completed")] });
    assert.deepEqual([...kept.keys()], ["job-aaaaaa"]);
  });
  it("an operation naming an existing profile or plan is kept; a discovery job naming one is not", () => {
    const s = state({ mirroring: { profiles: { "p-live000001": {} } }, upgrade: { plans: [{ id: "u-live000001" }] } });
    const kept = protectedJobs({ state: s, jobs: [
      j("run", "oc-mirror-run", "completed", { profileId: "p-live000001" }),
      j("seq", "upgrade-sequence", "completed", { owner: { planId: "u-live000001" } }),
      j("unknownType", "something-new", "completed", { profileId: "p-live000001" }),
      ...[...EPHEMERAL_JOB_TYPES].map((t) => j(t, t, "completed", { profileId: "p-live000001" }))
    ] });
    assert.deepEqual([...kept.keys()].sort(), ["run", "seq", "unknownType"]);
  });
  it("transitive through kept jobs' metadata, terminating on cycles", () => {
    const kept = protectedJobs({ state: state({ ref: "a" }), jobs: [j("a", "t", "completed", { next: "b" }), j("b", "t", "failed", { back: "a", next: "c" }), j("c", "t", "cancelled"), j("d", "t", "completed", { next: "a" })] });
    assert.deepEqual([...kept.keys()].sort(), ["a", "b", "c"]);
    assert.match(kept.get("c"), /named by kept job b/);
  });
  it("unknown means keep: unreadable metadata protects the job; unreadable state refuses to decide", () => {
    assert.equal(parseJobMetadata("{oops"), null);
    assert.deepEqual(parseJobMetadata(""), {});
    assert.ok(protectedJobs({ state: state(), jobs: [j("m", "t", "completed", null)] }).has("m"));
    assert.throws(() => protectedJobs({ state: null, jobs: [] }));
    assert.throws(() => protectedJobs({ state: [], jobs: [] }));
  });
  it("is computed only from what is passed in (the persisted data), so a restart decides the same", () => {
    const input = { state: state({ x: ["a"] }), jobs: [j("a", "t", "completed"), j("b", "t", "completed")] };
    assert.deepEqual([...protectedJobs(input)], [...protectedJobs(JSON.parse(JSON.stringify(input)))]);
  });
});

describe("planInstallClear", () => {
  it("only finished install-tagged unprotected jobs; counts the rest honestly", () => {
    const p = planInstallClear({ state: state({ operators: { scanJobs: { redhat: "i-shown" } } }), jobs: [
      j("i-done", "oc-mirror-run", "completed", { workflow: "install" }),
      j("i-failed", "operator-scan", "failed", { workflow: "install" }),
      j("i-shown", "operator-scan", "completed", { workflow: "install" }),
      j("i-running", "oc-mirror-run", "running", { workflow: "install" }),
      j("i-warn", "oc-mirror-run", "completed_with_warnings", { workflow: "install" }),
      j("m", "operator-scan", "completed", { workflow: "mirroring" }),
      j("u", "upgrade-sequence", "completed", { owner: { workflow: "upgrade" }, workflow: "upgrade" }),
      j("legacy", "operator-scan", "completed", {}),
      j("weird", "operator-scan", "completed", { workflow: "legacy-unknown" })
    ] });
    assert.deepEqual(p.remove.sort(), ["i-done", "i-failed"]);
    assert.equal(p.protected, 1);
    assert.equal(p.outOfScope, 4);
  });
});

describe("planRetention", () => {
  it("age: finished unprotected jobs older than the window; never running, queued or completed_with_warnings", () => {
    const p = planRetention({ state: state({ k: "kept" }), now: NOW, retentionDays: 7, maxCount: 100, jobs: [
      j("old", "t", "completed", {}, 8), j("young", "t", "completed", {}, 6), j("kept", "t", "completed", {}, 90),
      j("run", "t", "running", {}, 90), j("q", "t", "queued", {}, 90), j("warn", "t", "completed_with_warnings", {}, 90)
    ] });
    assert.deepEqual(p.byAge, ["old"]);
    assert.deepEqual(p.byCount, []);
  });
  it("count: only unprotected jobs count, oldest finished go first, protected never go; the total may exceed the limit", () => {
    const kept = Array.from({ length: 5 }, (_, i) => j(`k${i}`, "t", "completed", {}, 1));
    const free = Array.from({ length: 6 }, (_, i) => j(`f${i}`, "t", "completed", {}, 1 + i / 100));
    const running = j("r", "t", "running", {}, 0);
    const p = planRetention({ state: state({ refs: kept.map((x) => x.id) }), now: NOW, retentionDays: 7, maxCount: 4, jobs: [...kept, ...free, running] });
    assert.deepEqual(p.byCount, ["f5", "f4", "f3"]); // 7 unprotected (6 finished + 1 running) -> 4; oldest first
    assert.equal(p.protected, 5);
  });
});
