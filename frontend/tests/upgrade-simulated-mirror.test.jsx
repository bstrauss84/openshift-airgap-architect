/**
 * v2.3.0 owner QA correction (2026-12-01): mirror runs made by the isolated QA stand-in for oc-mirror are labelled
 * "SIMULATED MIRROR — Test archives only; no container images were downloaded." before running (plan.simulatedMirror,
 * from the local binary's own version) and after completion (the run's or the received archive's recorded version).
 * Without those server facts nothing is shown: there is no simulated mode to switch on.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { StageFiles, MirrorJobsDialog, SIMULATED_MIRROR_TEXT } from "../src/upgrade/MirrorTab.jsx";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
afterEach(cleanup);

const mirrored = { jobId: "j1", finishedAt: Date.now(), dir: "/data/p/archives/sets/j1", files: [{ file: "mirror_000001.tar", bytes: 10240 }] };
const view = (extra = {}) => ({ id: "s1", release: "4.20.46", content: { state: "mirrored-to-disk" }, ...extra });
const text = () => document.body.textContent.replace(/\s+/g, " ");

describe("SIMULATED MIRROR label (QA stand-in only)", () => {
  it("after a stand-in run, the stage output says so; a real run's output does not", () => {
    render(<StageFiles plan={{ id: "u-1", kind: "planned" }} view={view({ output: { simulated: true, mirrored, transfer: null } })} profile={null} method="mirrorToDisk" />);
    expect(screen.getByRole("note").textContent.replace(/\s+/g, " ")).toBe(SIMULATED_MIRROR_TEXT);
    cleanup();
    render(<StageFiles plan={{ id: "u-1", kind: "planned" }} view={view({ output: { simulated: false, mirrored, transfer: null } })} profile={null} method="mirrorToDisk" />);
    expect(screen.queryByRole("note")).toBeNull();
    expect(text()).not.toMatch(/SIMULATED/);
  });

  it("on the disconnected side, received stand-in archives never read as deployable images", () => {
    const transfer = { planId: "x", preparedAt: Date.now(), dir: "/media/oaa-upgrade-u-1/stages/1-4.20.46", offlineReady: true, archives: [{ file: "mirror_000001.tar", bytes: 10240, sha256: "a".repeat(64) }] };
    render(<StageFiles plan={{ id: "u-1", kind: "received" }} view={view({ receivedSimulated: true, output: { simulated: false, mirrored: null, transfer } })} profile={null} method="diskToMirror" />);
    expect(text()).toContain(SIMULATED_MIRROR_TEXT);
  });

  it("before running, the review dialog says so only when the server reports the stand-in", () => {
    const review = { preview: { mode: "mirrorToDisk", token: "t", stages: [{ stageId: "s1", release: "4.20.46", operators: 0, destination: "/a" }] }, catalogs: [] };
    render(<MirrorJobsDialog plan={{ id: "u-1", simulatedMirror: true }} review={review} sourceReady destReady busy={false} error={null} onCancel={() => {}} onConfirm={() => {}} />);
    expect(text()).toContain(SIMULATED_MIRROR_TEXT);
    cleanup();
    render(<MirrorJobsDialog plan={{ id: "u-1" }} review={review} sourceReady destReady busy={false} error={null} onCancel={() => {}} onConfirm={() => {}} />);
    expect(text()).not.toMatch(/SIMULATED/);
  });
});
