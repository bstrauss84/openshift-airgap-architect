/**
 * shared/jobPolling.js — the scan-job vocabulary shared by Install, Mirroring and Upgrade (v2.4.0, owner QA
 * 2026-12-04): one reading of what a stop ended, one stop-and-confirm loop.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect } from "vitest";
import { allJobsSettled, classifyStoppedJobs, stopAndConfirmJobs } from "../src/shared/jobPolling.js";

describe("allJobsSettled", () => {
  it("a cancelled job is settled (it was polled until the 10-minute cap before v2.4.0)", () => {
    const statusOf = (m) => (id) => m[id];
    expect(allJobsSettled(["a", "b"], statusOf({ a: "completed", b: "cancelled" }), new Set())).toBe(true);
    expect(allJobsSettled(["a"], statusOf({ a: "completed_with_warnings" }), new Set())).toBe(true);
    expect(allJobsSettled(["a", "b"], statusOf({ a: "cancelled", b: "running" }), new Set())).toBe(false);
  });
});

describe("classifyStoppedJobs", () => {
  it("names what the stop actually ended", () => {
    expect(classifyStoppedJobs({ redhat: { status: "cancelled" }, certified: { status: "cancelled" } })).toMatchObject({ outcome: "cancelled", cancelled: ["redhat", "certified"], finished: [] });
    expect(classifyStoppedJobs({ redhat: { status: "completed" }, certified: { status: "cancelled" } })).toMatchObject({ outcome: "cancelled", finished: ["redhat"] });
    expect(classifyStoppedJobs({ redhat: { status: "completed" }, certified: { status: "completed" } }).outcome).toBe("completed");
    expect(classifyStoppedJobs({ redhat: { status: "failed" }, certified: { status: "completed" } }).outcome).toBe("failed");
    expect(classifyStoppedJobs({ redhat: { status: "running" }, certified: { status: "cancelled" } })).toMatchObject({ outcome: "unconfirmed", running: ["redhat"] });
  });
});

describe("stopAndConfirmJobs", () => {
  const server = (jobs, { cancelOnStop = true } = {}) => ({
    stops: [],
    stop(id) { this.stops.push(id); if (jobs[id].status !== "running") return Promise.reject(Object.assign(new Error("Job not running."), { status: 404 })); if (cancelOnStop) jobs[id].status = "cancelled"; return Promise.resolve({ ok: true }); },
    read: () => Promise.resolve(Object.fromEntries(Object.entries(jobs).map(([k, j]) => [k, { ...j }])))
  });

  it("confirms from the jobs' own statuses, not from the stop answers", async () => {
    const jobs = { redhat: { status: "completed" }, certified: { status: "running" } };
    const s = server(jobs);
    const r = await stopAndConfirmJobs({ jobIds: ["redhat", "certified"], stop: (id) => s.stop(id), read: s.read, confirmMs: 100, pollMs: 5 });
    expect(r).toMatchObject({ confirmed: true, outcome: "cancelled", finished: ["redhat"], cancelled: ["certified"] });
    expect(s.stops).toEqual(["redhat", "certified"]); // the 404 for the completed job changed nothing
  });

  it("reports an unconfirmed stop after the deadline instead of claiming success", async () => {
    const jobs = { redhat: { status: "running" } };
    const s = server(jobs, { cancelOnStop: false });
    const r = await stopAndConfirmJobs({ jobIds: ["redhat"], stop: (id) => s.stop(id), read: s.read, confirmMs: 30, pollMs: 5 });
    expect(r).toMatchObject({ confirmed: false, outcome: "unconfirmed", running: ["redhat"] });
  });

  it("returns null when the caller stops caring (plan deleted)", async () => {
    const jobs = { redhat: { status: "running" } };
    const s = server(jobs, { cancelOnStop: false });
    let aborted = false;
    const p = stopAndConfirmJobs({ jobIds: ["redhat"], stop: (id) => s.stop(id), read: s.read, confirmMs: 1000, pollMs: 5, isAborted: () => aborted });
    aborted = true;
    expect(await p).toBeNull();
  });
});
