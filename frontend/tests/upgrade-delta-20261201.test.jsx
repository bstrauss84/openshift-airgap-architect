/**
 * v2.3.0 owner QA delta (2026-12-01): D02 received content, D03 local readiness evidence on a received plan, D05 the
 * update as one chronological checklist, U02 the picker stays open. Each failed at 1b9e35c (reproduced first: the
 * received plan said "0 operators selected", the bundle upload was disabled with no reason, operator steps sat inside
 * "2 · Update" after the readiness material, and the first pick closed "Add operators").
 */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, within, cleanup, waitFor, fireEvent } from "@testing-library/react";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
vi.mock("../src/upgrade/upgradeApi.js", async (orig) => ({ ...(await orig()), fetchInstructions: vi.fn(), fetchReadiness: vi.fn(), setClusterProgress: vi.fn() }));
import { fetchInstructions, fetchReadiness } from "../src/upgrade/upgradeApi.js";
import ReceivedContent from "../src/upgrade/ReceivedContent.jsx";
import ReadinessTab from "../src/upgrade/ReadinessTab.jsx";
import InstructionsTab from "../src/upgrade/InstructionsTab.jsx";

afterEach(cleanup);
const READY = { summary: { state: "incomplete", blocked: 1, pending: 0, notChecked: 2, warnings: 0, attested: 0, clusterReadiness: "not verified (no cluster evidence)" }, cpo: null,
  checks: [
    { id: "operator-compat", group: "cluster", state: "BLOCKED", title: "Installed Operators (OLM)", detail: "ODF 4.19 declares a maximum of 4.20; update it to 4.20 first." },
    { id: "etcd-backup", group: "cluster", state: "NOT_CHECKED", title: "etcd backup", detail: "State it.", attestable: true },
    { id: "mcp-health", group: "cluster", state: "NOT_CHECKED", title: "Machine config pools", detail: "Check it.", action: { kind: "import", inventoryKind: "bundle" } }
  ],
  attestable: { "etcd-backup": "A current etcd backup exists." }, inventoryCommands: {} };
beforeEach(() => { vi.mocked(fetchReadiness).mockResolvedValue(READY); });

describe("D02 — a received plan shows its verified transfer content", () => {
  it("counts per stage from the received configuration, labelled as not a local scan, with no editing control", () => {
    const views = [1, 2, 3].map((n) => ({ id: `s${n}`, release: ["4.20.46", "4.21.42", "4.22.22"][n - 1], receivedContent: { source: "received-transfer", planId: "u-x", configSha256: "a".repeat(64), release: ["4.20.46", "4.21.42", "4.22.22"][n - 1], operators: Array.from({ length: 18 }, (_, i) => ({ name: `op-${i}`, catalog: "registry.redhat.io/redhat/redhat-operator-index:v4.2" + n, channels: ["stable"] })), additionalImages: ["registry.example.com/team/tool:1.2"] } }));
    render(<ReceivedContent plan={{ id: "u-r", kind: "received" }} views={views} onPreviewStage={() => {}} />);
    expect(screen.getByRole("heading", { name: "Received content (verified transfer)" })).toBeInTheDocument();
    expect(screen.getAllByText(/18 operators · 1 extra image/)).toHaveLength(3);
    expect(screen.getByText(/not a catalog scan on this server and cannot be edited here/)).toBeInTheDocument();
    expect(screen.queryByText(/0 operators selected|of 3 OpenShift minors loaded/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Add operators|Catalog data|Remove/ })).toBeNull();
  });
});

describe("D03 — local readiness evidence on a received plan", () => {
  it("the bundle upload is enabled, and says the evidence stays on this server and never changes the transfer", async () => {
    render(<ReadinessTab plan={{ id: "u-r", kind: "received", inventory: null, readiness: { attestations: {} }, stageViews: [], stages: [], current: "4.20.46", target: "4.22.22", path: { path: ["4.20.46", "4.21.42", "4.22.22"], hops: [{ from: "4.20.46", to: "4.21.42", kind: "minor" }, { from: "4.21.42", to: "4.22.22", kind: "minor" }] } }} part="cluster" onPlanChanged={() => {}} credentialKey="k" onGoToStep={() => {}} />);
    await screen.findByText("Installed Operators (OLM)");
    const zone = document.getElementById("upgrade-bundle-file-u-r");
    expect(zone).toBeTruthy();
    const input = zone.matches("input") ? zone : zone.querySelector("input[type=file]") || document.querySelector('[id^="upgrade-bundle-file-u-r"] input[type=file], input#upgrade-bundle-file-u-r');
    expect(input).toBeTruthy();
    expect(input.disabled).toBe(false);
    expect(screen.getByText(/do not change the received transfer/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /A current etcd backup exists/ })).not.toBeDisabled();
  });
});

describe("D05 — each update is one chronological checklist", () => {
  it("blockers and unchecked items, then operator steps BEFORE, then the update, then operator steps AFTER and Confirm", async () => {
    const op = (t) => ({ title: t, kind: "info", body: t, operatorRules: null });
    const cmd = (t) => ({ title: t, kind: "command", commands: [{ label: t, text: "oc adm upgrade" }] });
    const hop = { index: 0, from: "4.20.46", to: "4.21.42", channel: "stable-4.21", kind: "minor", conditional: false, docs: [], steps: [cmd("Make the 4.21.42 content available to the cluster"), op("Operators before updating to 4.21"), cmd("Update to 4.21.42"), op("Operators after updating to 4.21")] };
    vi.mocked(fetchInstructions).mockResolvedValue({ ok: true, route: ["4.20.46", "4.21.42"], never: ["--force"], methods: Object.fromEntries(["osus", "cli", "web"].map((m) => [m, { method: m, note: "n", setup: [], before: [], after: [], cpo: null, hops: [hop] }])) });
    const plan = { id: "u-p", kind: "received", path: { path: ["4.20.46", "4.21.42"], hops: [hop] }, stageViews: [{ id: "s1", release: "4.21.42", content: { state: "transfer-received" } }], mirror: {}, strategy: "standard" };
    render(<InstructionsTab plan={plan} onPlanChanged={() => {}} onGoToStep={() => {}} />);
    // Owner QA final delta: one section at a time — open "Update 1 of 1" in the section navigator.
    fireEvent.click(await screen.findByRole("button", { name: /^Update 1 of 1/ }));
    const card = (await screen.findByRole("heading", { name: /Update 1 · 4.20.46 → 4.21.42/ })).closest("section");
    const text = card.textContent;
    const at = (s) => text.indexOf(s);
    expect(at("1 · Before you start")).toBeGreaterThan(-1);
    expect(at("Installed Operators (OLM):")).toBeGreaterThan(at("1 · Before you start"));
    expect(text).toMatch(/2 not checked\s*Not checked is not ready/);
    expect(at("Operators before updating to 4.21")).toBeLessThan(at("2 · Update"));
    expect(at("Update to 4.21.42")).toBeGreaterThan(at("2 · Update"));
    expect(at("Operators after updating to 4.21")).toBeGreaterThan(at("3 · After the update"));
    expect(at("Confirm:")).toBeGreaterThan(at("Operators after updating to 4.21"));
    expect(within(card).getByRole("checkbox")).not.toBeChecked();
  });
});

import ContentTab from "../src/upgrade/ContentTab.jsx";
import { apiFetch } from "../src/api.js";
describe("ContentTab keeps the hook order when the route appears (regression found in Chrome, 2026-12-01)", () => {
  it("rendering without a route, then with one, does not throw", async () => {
    vi.mocked(apiFetch).mockImplementation(async (p) => (p.startsWith("/api/mirroring") ? { profiles: [] } : p.startsWith("/api/operators/status") ? {} : {}));
    const base = { id: "u-h", kind: "planned", name: "h", stages: [], stageViews: [], operatorIntent: [], contentScope: null };
    const errors = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a) => errors.push(a.join(" ")));
    const { rerender } = render(<ContentTab plan={{ ...base, path: null }} onPlanChanged={() => {}} />);
    rerender(<ContentTab plan={{ ...base, path: { path: ["4.20.14", "4.21.40"], hops: [{ from: "4.20.14", to: "4.21.40", kind: "minor" }] } }} onPlanChanged={() => {}} />);
    await waitFor(() => expect(screen.getByText(/Content for each release on the route/)).toBeInTheDocument());
    spy.mockRestore();
    expect(errors.filter((e) => /order of Hooks|Rendered more hooks/.test(e))).toEqual([]);
  });
});
