/**
 * v2.3.0 minimalist redesign — four phases and ONE offline transfer (P02–P05, M01, M04, M05).
 *
 * Plan route · Choose content · Mirror & export · Receive & update. The connected side prepares one folder;
 * the disconnected side receives it from the Plans panel and lands in Receive & update. The side follows the
 * plan (received → disconnected), never a detection. A "Go" whose field is on the same page focuses it.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, cleanup } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import UpgradeShell, { STEPS, uiRoleFor } from "../src/upgrade/UpgradeShell.jsx";
import { PrepareOfflineTransfer } from "../src/upgrade/OfflineTransfer.jsx";
import MirrorTab from "../src/upgrade/MirrorTab.jsx";
import { _resetSourceCredentialsForTests, planCredentialKey } from "../src/mirroring/sourceCredentialSession.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const stage = (id, release, extra = {}) => ({ id, release, minor: release.slice(0, 4), linkedProfileId: `p-${id}`, content: { state: "planned", evidence: [] }, clusterUpdated: "none", operatorsSelected: 2, ...extra });
const plan = (extra = {}) => ({
  id: "u-minplan0001", name: "Prod", kind: "planned", arch: "amd64", channelPolicy: "stable", current: "4.20.14", target: "4.22.22",
  path: { path: ["4.20.14", "4.20.44", "4.21.40", "4.22.22"], hops: [{ from: "4.20.14", to: "4.20.44", kind: "z-stream", channel: "stable-4.20", risks: [] }, { from: "4.20.44", to: "4.21.40", kind: "minor", channel: "stable-4.21", risks: [] }, { from: "4.21.40", to: "4.22.22", kind: "minor", channel: "stable-4.22", risks: [] }], graphSources: [] },
  stages: [{ id: "s1", release: "4.20.44", minor: "4.20" }, { id: "s2", release: "4.21.40", minor: "4.21" }, { id: "s3", release: "4.22.22", minor: "4.22" }],
  stageViews: [stage("s1", "4.20.44"), stage("s2", "4.21.40"), stage("s3", "4.22.22")],
  mirror: { registryUrl: null, method: "mirrorToDisk", catalogTag: "source" },
  operatorIntent: [], updatedAt: "2026-11-20T00:00:00.000Z",
  ...extra
});
const scope = {
  stages: [
    { id: "s1", release: "4.20.44", status: "included", prepared: true, bytes: 2 * 1024 ** 3 },
    { id: "s2", release: "4.21.40", status: "excluded", reason: "Not mirrored to disk yet.", nextAction: "Mirror this stage (Make an offline transfer)." },
    { id: "s3", release: "4.22.22", status: "excluded", reason: "Not mirrored to disk yet.", nextAction: "Mirror this stage (Make an offline transfer)." }
  ],
  totals: { stages: 3, included: 1, bytes: 2 * 1024 ** 3 }, complete: false, running: false, last: null
};

let calls;
const mockApi = (handlers = {}) => {
  calls = [];
  vi.mocked(apiFetch).mockImplementation((p, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push([p, opts.method || "GET", body]);
    for (const [k, fn] of Object.entries(handlers)) if (p.includes(k)) return Promise.resolve(fn(body, p));
    if (p === "/api/mirroring") return Promise.resolve({ profiles: [] });
    return Promise.resolve({});
  });
};
beforeEach(() => { sessionStorage.clear(); _resetSourceCredentialsForTests(); vi.mocked(apiFetch).mockReset(); });
afterEach(cleanup);

describe("four phases; the side follows the plan", () => {
  it("Plan route · Choose content · Mirror & export · Receive & update — no Carry across step", () => {
    expect(STEPS.map(([, l]) => l)).toEqual(["Plan route", "Choose content", "Mirror & export", "Receive & update"]);
    expect(uiRoleFor({ kind: "received" })).toBe("disconnected");
    expect(uiRoleFor({ kind: "planned" })).toBe("connected");
  });

  it("a step saved by an earlier version (Carry across) opens Mirror & export", async () => {
    sessionStorage.setItem("oaa.upgrade.step.v2", "carry");
    mockApi({ "/api/upgrade": (b, p) => (p === "/api/upgrade" ? { activePlanId: "u-minplan0001", plans: [plan()], supportedMinors: ["4.20", "4.21", "4.22"], highSide: false } : {}) });
    render(<UpgradeShell onExit={() => {}} />);
    expect(await screen.findByRole("tab", { name: /Mirror & export/ })).toHaveAttribute("aria-selected", "true");
  });

  it("Receive offline transfer… in the Plans panel checks the folder and opens the received plan in Receive & update", async () => {
    const received = plan({ id: "u-recvplan001", name: "Prod (received)", kind: "received", mirror: { registryUrl: null, method: "diskToMirror", catalogTag: "source" } });
    let plans = [plan()];
    mockApi({
      "/api/upgrade/offline-transfer/receive": () => { plans = [plan(), received]; return { jobId: "job-recv" }; },
      // Receive & update's instructions and readiness load in the background; they are not under test here.
      "/instructions": () => new Promise(() => {}),
      "/readiness": () => new Promise(() => {}),
      "/api/jobs/job-recv": () => ({ id: "job-recv", status: "completed", message: "The plan was opened read-only. 3 of 3 stage(s) received.", metadata_json: JSON.stringify({ receivedPlanId: "u-recvplan001", stages: [{ id: "s1", release: "4.20.44", status: "received" }, { id: "s2", release: "4.21.40", status: "received" }, { id: "s3", release: "4.22.22", status: "already-received" }] }) }),
      "/api/upgrade": (b, p) => (p === "/api/upgrade" ? { activePlanId: "u-minplan0001", plans, supportedMinors: ["4.20", "4.21", "4.22"], highSide: false } : {})
    });
    render(<UpgradeShell onExit={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "Receive offline transfer…" }));
    const d = await screen.findByRole("dialog");
    expect(within(d).getByText(/nothing is signed/)).toBeInTheDocument();
    fireEvent.change(within(d).getByLabelText(/Transfer folder on the server/), { target: { value: "/mnt/media/oaa-upgrade-u-minplan0001-20261120T000000Z" } });
    fireEvent.click(within(d).getByRole("button", { name: "Check and receive" }));
    await waitFor(() => expect(calls.some(([p, m, b]) => p === "/api/upgrade/offline-transfer/receive" && m === "POST" && b.dir === "/mnt/media/oaa-upgrade-u-minplan0001-20261120T000000Z")).toBe(true));
    expect(await within(d).findByText("already received", {}, { timeout: 4000 })).toBeInTheDocument();
    fireEvent.click(within(d).getByRole("button", { name: "Open the plan" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: /Receive & update/ })).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByRole("heading", { name: /Prod \(received\)/ })).toBeInTheDocument();
    // Owner QA delta D06: a received plan has no Mirror & export step (it only pointed onward); route and content stay
    // readable, and Back from Receive & update goes to Choose content.
    expect(screen.getAllByRole("tab").map((t) => t.querySelector("span:nth-child(2)").textContent)).toEqual(["Plan route", "Choose content", "Receive & update"]);
    expect(screen.queryByRole("tab", { name: /Mirror & export/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: /Choose content/ })).toHaveAttribute("aria-selected", "true"));
  });
});

describe("Prepare offline transfer (connected side)", () => {
  it("says how many stages are ready, names each missing one with its next action, and asks before preparing", async () => {
    mockApi({ "/offline-transfer": (b, p) => (b === undefined ? scope : { jobId: "job-prep" }), "/api/jobs/job-prep": () => ({ id: "job-prep", status: "running", message: "Writing the plan…" }) });
    const goTo = vi.fn();
    render(<PrepareOfflineTransfer plan={plan()} onGoToStage={goTo} />);
    expect(await screen.findByText("1 of 3 stages ready to carry")).toBeInTheDocument();
    expect(screen.getAllByText(/Not mirrored to disk yet/)).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Mirror this stage (Make an offline transfer)" })[0]);
    expect(goTo).toHaveBeenCalledWith("s2");
    fireEvent.click(screen.getByRole("button", { name: "Prepare offline transfer…" }));
    const d = await screen.findByRole("dialog");
    expect(d.textContent).toMatch(/Archives are linked, not copied/);
    expect(d.textContent).toMatch(/Incomplete:.*2 stage\(s\) will be listed as missing/);
    fireEvent.click(within(d).getByRole("button", { name: "Prepare" }));
    await waitFor(() => expect(calls.some(([p, m, b]) => p === "/api/upgrade/plans/u-minplan0001/offline-transfer" && m === "POST" && JSON.stringify(b) === "{}")).toBe(true));
  });

  it("copies across filesystems only with explicit consent", async () => {
    mockApi({ "/offline-transfer": (b) => (b === undefined ? scope : { jobId: "job-prep" }) });
    render(<PrepareOfflineTransfer plan={plan()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Prepare offline transfer…" }));
    const d = await screen.findByRole("dialog");
    fireEvent.click(within(d).getByRole("checkbox", { name: /copy them/ }));
    fireEvent.click(within(d).getByRole("button", { name: "Prepare" }));
    await waitFor(() => expect(calls.some(([p, m, b]) => p.endsWith("/offline-transfer") && m === "POST" && b?.allowCopy === true)).toBe(true));
  });

  it("the last folder is shown with what to do with it", async () => {
    mockApi({ "/offline-transfer": () => ({ ...scope, last: { jobId: "j", rootDir: "/data/oc-mirror/transfers/oaa-upgrade-u-minplan0001-20261120T000000Z", complete: false, createdAt: "x", totals: { stages: 3, included: 1, archiveFiles: 1, archiveBytes: 2 * 1024 ** 3 } } }) });
    render(<PrepareOfflineTransfer plan={plan()} />);
    expect(await screen.findByText("/data/oc-mirror/transfers/oaa-upgrade-u-minplan0001-20261120T000000Z")).toBeInTheDocument();
    expect(screen.getByText("incomplete: 1 of 3 stages")).toBeInTheDocument();
    expect(screen.getByText(/README-FIRST.txt/)).toBeInTheDocument();
    expect(screen.getByText(/Receive offline transfer…/)).toBeInTheDocument();
  });
});

describe("Mirror & export (M01, M02, M05)", () => {
  it("two choices only; Mirror this stage on every row; the per-stage receive is gone from the connected side", async () => {
    mockApi({ "/offline-transfer": () => scope });
    render(<MirrorTab plan={plan()} highSide={false} onPlanChanged={() => {}} credentialKey={planCredentialKey("u-minplan0001")} />);
    expect(await screen.findAllByRole("radio")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Mirror this stage…" })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /Receive a stage transfer/ })).toBeNull();
    expect(await screen.findByRole("heading", { name: "Offline transfer" })).toBeInTheDocument();
  });

  it("an older plan saved with Disk to mirror still shows the two connected choices (offline transfer selected)", async () => {
    mockApi({ "/offline-transfer": () => scope });
    render(<MirrorTab plan={plan({ mirror: { registryUrl: null, method: "diskToMirror", catalogTag: "source" } })} highSide={false} onPlanChanged={() => {}} credentialKey={planCredentialKey("u-minplan0001")} />);
    const radios = await screen.findAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  });

  it("“Go” for the mirror registry on the same page focuses the field instead of doing nothing", async () => {
    mockApi({
      "/readiness": () => ({ checks: [], summary: {}, attestable: {} }),
      "/offline-transfer": () => scope
    });
    const goTo = vi.fn();
    // Copy directly to registry: the registry is a to-do (with Make an offline transfer it is optional, so collapsed).
    render(<MirrorTab plan={plan({ mirror: { registryUrl: null, method: "mirrorToMirror", catalogTag: "source" } })} highSide={false} onPlanChanged={() => {}} credentialKey={planCredentialKey("u-minplan0001")} onGoToStep={goTo} />);
    const go = await screen.findByRole("button", { name: "Go to Mirror registry" });
    fireEvent.click(go);
    expect(document.activeElement).toBe(document.getElementById("upgrade-registry-u-minplan0001"));
    expect(goTo).not.toHaveBeenCalled();
  });
});

import { MirrorJobsDialog } from "../src/upgrade/MirrorTab.jsx";
describe("one run review with global and per-stage options (M03)", () => {
  const preview = { mode: "mirrorToDisk", token: "t".repeat(64), stages: [{ stageId: "s1", release: "4.20.44", operators: 2, catalogMinor: "4.20", destination: "/d/s1" }, { stageId: "s2", release: "4.21.40", operators: 2, catalogMinor: "4.21", destination: "/d/s2" }] };
  it("global options for every job, an override for one stage, both validated; storage and configuration are explained", () => {
    const onConfirm = vi.fn();
    render(<MirrorJobsDialog plan={plan()} review={{ preview, catalogs: [] }} sourceReady destReady={false} busy={false} error="" onCancel={() => {}} onConfirm={onConfirm} />);
    const d = screen.getByRole("dialog");
    expect(d.textContent).toMatch(/Where this stage's archives will be written/);
    expect(d.textContent).toMatch(/structure-checked against the oc-mirror v2 schema/);
    fireEvent.change(within(d).getByLabelText("Parallel images", { selector: "#upgrade-runopt-u-minplan0001-all-parallelImages" }), { target: { value: "2" } });
    fireEvent.change(within(d).getByRole("combobox", { name: "Add an override for a stage" }), { target: { value: "s2" } });
    const over = d.querySelector("#upgrade-runopt-u-minplan0001-s2-parallelImages");
    fireEvent.change(over, { target: { value: "11" } });
    expect(within(d).getByRole("alert").textContent).toMatch(/Stage 2: Parallel images: a whole number from 1 to 10/);
    expect(within(d).getByRole("button", { name: /^Start 2/ })).toBeDisabled();
    fireEvent.change(over, { target: { value: "6" } });
    fireEvent.click(within(d).getByRole("button", { name: /^Start 2/ }));
    expect(onConfirm).toHaveBeenCalledWith([], { parallelImages: 2 }, { s2: { parallelImages: 6 } });
  });
});

describe("a received plan on the disconnected side (E2E findings)", () => {
  it("loads into the registry: no method choice, labelled disconnected, even when the plan kept the connected method", async () => {
    mockApi({ "/offline-transfer": () => scope });
    render(<MirrorTab plan={plan({ kind: "received", mirror: { registryUrl: null, method: "mirrorToDisk", catalogTag: "source" }, stageViews: [stage("s1", "4.20.44", { content: { state: "transfer-received", evidence: [] } })] })} highSide onPlanChanged={() => {}} credentialKey={planCredentialKey("u-minplan0001")} />);
    expect(await screen.findByRole("heading", { name: "Load into your registry" })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "How the content reaches the disconnected registry" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Load into your registry" }).closest(".upgrade-card-head").textContent).toMatch(/Disconnected side/);
    expect(screen.getByRole("button", { name: "Load into registry…" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Offline transfer" })).toBeNull();
  });
});

describe("one Mirror all action, top right of Stages (owner Quick Start P1)", () => {
  it("is the only Mirror all button, sits in the Stages header, works for platform-only stages, and opens the review", async () => {
    mockApi({ "/offline-transfer": () => scope, "/sequence/preview": (b) => ({ mode: b.mode, token: "t".repeat(64), stopsOnFirstFailure: true, stages: [{ stageId: "s1", release: "4.20.44", operators: 0, catalogMinor: "4.20", destination: "/d/s1" }, { stageId: "s2", release: "4.21.40", operators: 0, catalogMinor: "4.21", destination: "/d/s2" }, { stageId: "s3", release: "4.22.22", operators: 0, catalogMinor: "4.22", destination: "/d/s3" }] }) });
    const platformOnly = plan({ contentScope: "platform", stageViews: [stage("s1", "4.20.44", { operatorsSelected: 0 }), stage("s2", "4.21.40", { operatorsSelected: 0 }), stage("s3", "4.22.22", { operatorsSelected: 0 })] });
    render(<MirrorTab plan={platformOnly} highSide={false} onPlanChanged={() => {}} credentialKey={planCredentialKey("u-minplan0001")} />);
    const all = await screen.findAllByRole("button", { name: /^Mirror all 3 stages to disk/ });
    expect(all).toHaveLength(1);
    expect(all[0].closest(".upgrade-stages-head")).not.toBeNull();
    fireEvent.click(all[0]);
    expect(await screen.findByRole("heading", { name: "Mirror 3 stages to disk?" })).toBeInTheDocument();
  });
  it("says why when no stage can run yet", async () => {
    mockApi({ "/offline-transfer": () => scope });
    const blocked = plan({ stageViews: [stage("s1", "4.20.44", { configBlockers: [{ message: "Select at least one operator." }] }), stage("s2", "4.21.40", { configBlockers: [{ message: "Select at least one operator." }] }), stage("s3", "4.22.22", { configBlockers: [{ message: "Select at least one operator." }] })] });
    render(<MirrorTab plan={blocked} highSide={false} onPlanChanged={() => {}} credentialKey={planCredentialKey("u-minplan0001")} />);
    const btn = await screen.findByRole("button", { name: /^Mirror all 3 stages/ });
    expect(btn).toBeDisabled();
    expect(screen.getByText("No stage is ready yet (see each stage).")).toBeInTheDocument();
    expect(screen.getAllByText(/Choose operators, or choose “OpenShift releases only”/).length).toBe(3);
  });
});
