/**
 * Owner QA final delta (2026-12-01): Receive & update shows ONE instruction section at a time — Set up once · Before
 * updating (the one-time steps and every readiness check, before the operations they govern) · Update k of n · Finish
 * — with Back/Next. A later update can be read without marking anything completed; safety notes and the readiness
 * summary stay in the always-visible header, whatever section is open.
 */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
vi.mock("../src/upgrade/upgradeApi.js", async (orig) => ({ ...(await orig()), fetchInstructions: vi.fn(), fetchReadiness: vi.fn(), setClusterProgress: vi.fn() }));
import { fetchInstructions, fetchReadiness } from "../src/upgrade/upgradeApi.js";
import InstructionsTab from "../src/upgrade/InstructionsTab.jsx";
afterEach(cleanup);

const cmd = (t) => ({ title: t, kind: "command", commands: [{ label: t, text: "oc adm upgrade" }] });
const hops = [["4.20.3", "4.20.46", "z-stream"], ["4.20.46", "4.21.42", "minor"], ["4.21.42", "4.22.22", "minor"]].map(([from, to, kind], index) => ({ index, from, to, kind, channel: `stable-${to.slice(0, 4)}`, conditional: false, docs: [], steps: [cmd(`Update to ${to}`)] }));
const method = { label: "Web console (with your OpenShift Update Service)", description: "d", osus: true, note: "n", setup: [cmd("Install the OpenShift Update Service Operator")], before: [cmd("Pause MachineHealthChecks")], after: [cmd("Resume MachineHealthChecks")], cpo: null, hops };
beforeEach(() => {
  vi.mocked(fetchInstructions).mockResolvedValue({ ok: true, route: ["4.20.3", "4.20.46", "4.21.42", "4.22.22"], never: ["--force"], methods: { "osus-console": method, "osus-cli": method, "no-osus": { ...method, label: "Without OpenShift Update Service (advanced)", osus: false, setup: [] } } });
  vi.mocked(fetchReadiness).mockResolvedValue({ summary: { blocked: 1, notChecked: 2 }, checks: [], attestable: {} });
});
const plan = (attested = []) => ({ id: "u-s", kind: "received", path: { path: ["4.20.3", "4.20.46", "4.21.42", "4.22.22"], hops }, stageViews: ["4.20.46", "4.21.42", "4.22.22"].map((r, i) => ({ id: `s${i + 1}`, release: r, content: { state: "transfer-received" }, clusterUpdated: attested.includes(i) ? "attested" : "none" })), mirror: {}, strategy: "standard" });
const readiness = <section><h3 id="upgrade-ready-cluster-u-s">Before updating the cluster</h3><p>every check</p></section>;

describe("one instruction section at a time", () => {
  it("a first-time plan opens Set up once; Next walks the sections in order; the readiness checks are in Before updating", async () => {
    render(<InstructionsTab plan={plan()} readinessPanel={readiness} />);
    expect(await screen.findByRole("heading", { name: /Set up once: OpenShift Update Service/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^(Set up once|Before updating|Update \d of 3|Finish)/ }).map((b) => b.textContent.replace(/[✓●]\s/, "").replace(/ \(.*\)$/, ""))).toEqual(["Set up once", "Before updating", "Update 1 of 3", "Update 2 of 3", "Update 3 of 3", "Finish"]);
    expect(screen.queryByText("every check")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Next: Before updating" })[0]);
    expect(screen.getByText("every check")).toBeInTheDocument();
    expect(screen.getAllByText("Pause MachineHealthChecks").length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: /Update 1 ·/ })).toBeNull();
  });
  it("after update 1 is marked completed, update 2 opens; a later update is a labelled preview that marks nothing", async () => {
    render(<InstructionsTab plan={plan([0])} readinessPanel={readiness} />);
    expect(await screen.findByRole("heading", { name: /Update 2 · 4.20.46 → 4.21.42/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Update 3 of 3/ }));
    expect(screen.getByText(/Preview: update 2 is next\. Reading this update marks nothing completed\./)).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
  it("the readiness summary and statement warnings stay visible in every section", async () => {
    const p = plan([0, 1, 2]);
    render(<InstructionsTab plan={p} readinessPanel={readiness} />);
    expect(await screen.findByRole("heading", { name: /Finish: after the last update/ })).toBeInTheDocument();
    for (const name of [/^Set up once/, /^Update 1 of 3/]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.getByText(/All 3 updates marked completed \(your statements\)/)).toBeInTheDocument();
      expect(screen.getByText(/These are statements only/)).toBeInTheDocument();
    }
  });
  it("without OSUS the update card says no channel change is needed (closed finding 2026-12-02); with OSUS the channel stays", async () => {
    render(<InstructionsTab plan={{ ...plan([0]), method: "no-osus" }} readinessPanel={readiness} />);
    expect(await screen.findByText(/route channel stable-4\.21 — no channel change without OSUS/)).toBeInTheDocument();
    cleanup();
    render(<InstructionsTab plan={{ ...plan([0]), method: "osus-cli" }} readinessPanel={readiness} />);
    expect(await screen.findByText(/channel stable-4\.21\)/)).toBeInTheDocument();
    expect(screen.queryByText(/no channel change without OSUS/)).toBeNull();
  });
});
