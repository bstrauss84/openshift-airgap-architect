/**
 * Install workspace heading (v2.4.0, owner QA 2026-12-04): Install gets the same compact workflow heading as Mirroring
 * and Upgrade — the workflow's name and one line saying what it is for — at the top of the content column beside the
 * sidebar (owner choice, after comparing a full-width band), outside the scrolling step area, and never on the landing
 * page.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent, within } from "@testing-library/react";
import React from "react";

const harness = vi.hoisted(() => ({ initialState: null }));
vi.mock("../src/store.jsx", async (importOriginal) => {
  const { makeStoreMock } = await import("./helpers/store-harness.jsx");
  return makeStoreMock(await importOriginal(), harness);
});
vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(() => Promise.resolve({})), API_BASE: "" }));
const { default: App } = await import("../src/App.jsx");
const { apiFetch } = await import("../src/api.js");

const partialInstall = () => ({
  _schemaVersion: 3,
  version: { _schemaVersion: 3, selectedMinor: "4.22", selectedPatch: "4.22.16", selectedChannel: "stable-4.22", locked: true },
  release: { channel: "4.22", patchVersion: "4.22.16", confirmed: true },
  blueprint: {
    platform: "Bare Metal", arch: "x86_64", clusterName: "edge-cluster", baseDomain: "example.com", confirmed: true,
    blueprintPullSecretEphemeral: "{\"auths\":{\"registry.example.invalid\":{\"auth\":\"dGVzdDp0ZXN0\"}}}"
  },
  methodology: { method: "Agent-Based Installer" },
  hostInventory: { nodes: [] },
  operators: { selected: [] },
  reviewFlags: {},
  ui: { activeStepId: "methodology", visitedSteps: { blueprint: true, methodology: true }, completedSteps: { blueprint: true } }
});


afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

const landing = () => screen.queryByRole("button", { name: /Start (new )?install|Continue install/i });

describe("Install workspace heading", () => {
  it("Install shows its workflow name and purpose above the step content, outside the scrolling area", async () => {
    harness.initialState = partialInstall();
    render(<App />);
    await waitFor(() => expect(landing()).not.toBeNull());
    // Not on the landing page (its "Install" card title is a different element).
    expect(document.querySelector(".workspace-header")).toBeNull();
    fireEvent.click(landing());
    await waitFor(() => expect(document.querySelector(".workspace-header")).not.toBeNull());
    const header = document.querySelector(".workspace-header");
    expect(within(header).getByRole("heading", { level: 2, name: "Install" })).toBeTruthy();
    expect(within(header).getByText("Plan and generate the configuration and assets for a disconnected OpenShift installation.")).toBeTruthy();
    // Owner choice (2026-12-04, after comparing it with a full-width band under the application header): the top of the
    // content column, beside the sidebar.
    const content = document.querySelector(".app > .content");
    expect(content.firstElementChild).toBe(header);
    expect(document.querySelector(".app > .sidebar")).not.toBeNull();
    // Outside <main>, so it neither scrolls away nor changes the step's own sticky header or scroll memory.
    const main = document.getElementById("main-content");
    expect(main.contains(header)).toBe(false);
    // The step keeps its own heading.
    await waitFor(() => expect(document.querySelector("#main-content h2")?.textContent).toBeTruthy());
  });
});
