/**
 * v2.4.0 U5d-2 (owner decision D-U5d-5): Install uses the shared StepFooter.
 *  - "Back" (or "Return to Landing Page" on the first step) and "Next: <next step>" instead of a bare "Proceed";
 *  - when Next is unavailable it is disabled AND the reason is written in the footer's status line, which the button
 *    points at with aria-describedby (before: a silently disabled "Confirm & Proceed" / "Finish");
 *  - "Confirm & Proceed" (Blueprint lock), "Finish" and "Back to Blueprint" keep their wording and handlers.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, waitFor, screen, within } from "@testing-library/react";

vi.mock("../src/api.js", async () => ({ apiFetch: vi.fn(() => Promise.resolve({})) }));
const { apiFetch } = await import("../src/api.js");
const { default: App } = await import("../src/App.jsx");

function setupAppMock(initialState) {
  let currentState = initialState;
  vi.mocked(apiFetch).mockImplementation((path, options) => {
    if (path === "/api/state") {
      if (options?.method === "POST") { currentState = JSON.parse(options.body); }
      return Promise.resolve(currentState);
    }
    if (String(path).startsWith("/api/cincinnati/patches")) return Promise.resolve({ versions: ["4.21.8", "4.21.3"] });
    if (String(path).startsWith("/api/cincinnati")) return Promise.resolve({ channels: ["4.20", "4.21"] });
    if (path === "/api/update-info") return Promise.resolve({ enabled: false });
    if (path === "/api/feedback/config") return Promise.resolve({ mode: "disabled" });
    return Promise.resolve({});
  });
}

function baseState({ blueprint, locked, activeStepId }) {
  return {
    _schemaVersion: 3,
    blueprint,
    release: { channel: "4.21", patchVersion: "4.21.8", confirmed: locked },
    version: { _schemaVersion: 3, selectedMinor: "4.21", selectedPatch: "4.21.8", selectedChannel: "stable-4.21", locked, confirmedByUser: locked },
    methodology: { method: "Agent-Based Installer" },
    globalStrategy: { networking: {}, mirroring: { registryFqdn: "registry.local:5000", sources: [] } },
    platformConfig: {}, hostInventory: { nodes: [], schemaVersion: 2 }, operators: { selected: [] }, credentials: {}, trust: {},
    ui: { segmentedFlowV1: true, showLanding: false, activeStepId, visitedSteps: { blueprint: true, methodology: true }, completedSteps: { blueprint: locked } }
  };
}
const footer = () => document.querySelector("footer.install-step-footer");

describe("Install step footer (U5d-2)", () => {
  beforeEach(() => { localStorage.clear(); vi.mocked(apiFetch).mockReset(); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("Blueprint without a platform: Confirm & Proceed is disabled and the footer says why", async () => {
    setupAppMock(baseState({ blueprint: { clusterName: "c", baseDomain: "example.com", confirmed: false }, locked: false, activeStepId: "blueprint" }));
    render(<App />);
    await waitFor(() => expect(footer()).toBeTruthy());
    const next = within(footer()).getByRole("button", { name: "Confirm & Proceed" });
    expect(next.disabled).toBe(true);
    const status = document.getElementById(next.getAttribute("aria-describedby"));
    expect(status).toBeTruthy();
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toMatch(/choose a platform/i);
    expect(within(footer()).getByRole("button", { name: "Return to Landing Page" })).toBeTruthy();
  });

  it("a middle step reads Back | Next: <next step>, enabled, with an empty status line", async () => {
    setupAppMock(baseState({ blueprint: { arch: "x86_64", platform: "Bare Metal", clusterName: "c", baseDomain: "example.com", confirmed: true, confirmationTimestamp: 1 }, locked: true, activeStepId: "methodology" }));
    render(<App />);
    await waitFor(() => expect(footer()).toBeTruthy());
    const f = within(footer());
    expect(f.getByRole("button", { name: "Back" })).toBeTruthy();
    const next = f.getByRole("button", { name: /^Next: \S/ });
    expect(next.disabled).toBe(false);
    expect(next.hasAttribute("aria-describedby")).toBe(false);
    expect(f.queryByRole("button", { name: /^Proceed$/ })).toBeNull();
    // The named step is a real step in the sidebar.
    const stepName = next.textContent.replace(/^Next:\s*/, "");
    expect(screen.getAllByRole("button", { name: new RegExp(`^${stepName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).length).toBeGreaterThan(0);
  });
});
