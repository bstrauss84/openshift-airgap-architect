/**
 * The large Install card opens Install (v2.4.0, owner QA 2026-12-07).
 *
 * Before: the upper part of the Install card lifted on hover like the Upgrade and Mirroring cards, but it was a plain
 * group, so clicking it did nothing; only the footer's "Start install →" / "Continue install →" and "New Install"
 * navigated. Now the upper part is one button ("Open Install") that runs the same handler as the footer's primary
 * action (App's handleInstallClick): resume exactly where Continue would, or Blueprint when nothing has started.
 * It is navigation only — never a reset — and the footer actions stay separate siblings (no nested or overlapping
 * buttons). New Install keeps its own confirmation.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LandingPage from "../src/LandingPage.jsx";
import App from "../src/App.jsx";
import { apiFetch } from "../src/api.js";
import { stateWithBlueprintCompleteMethodologyIncomplete } from "./fixtures/minimalState.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

afterEach(cleanup);

describe("LandingPage: Install card main area", () => {
  const handlers = () => ({ onStartInstall: vi.fn(), onStartNewInstall: vi.fn(), onStartMirroring: vi.fn(), onStartUpgrade: vi.fn() });

  it("is one button that opens Install, separate from (not around) the footer actions", () => {
    const h = handlers();
    render(<LandingPage hasProgress installStatus={{ step: "Methodology", version: "4.22.20" }} {...h} />);
    const main = screen.getByRole("button", { name: "Open Install" });
    expect(main.getAttribute("aria-describedby")).toBe("landing-install-status");
    // The card keeps a level-2 heading (outside the button) that names its group, like before.
    const heading = screen.getByRole("heading", { level: 2, name: "Install" });
    expect(heading.closest("button")).toBeNull();
    expect(screen.getByRole("group", { name: "Install" })).toBe(main.closest(".landing-card-install"));
    expect(document.getElementById("landing-install-status").textContent).toBe("In progress — Methodology · OpenShift 4.22.20");
    const cont = screen.getByRole("button", { name: "Continue install →" });
    const fresh = screen.getByRole("button", { name: "New Install" });
    // No nesting either way, and the footer is the main button's next sibling inside the same card.
    for (const b of document.querySelectorAll("button")) expect(b.parentElement.closest("button")).toBeNull();
    expect(main.contains(cont) || cont.contains(main)).toBe(false);
    expect(main.nextElementSibling).toBe(cont.parentElement);
    expect(main.closest(".landing-card-install")).toBe(cont.closest(".landing-card-install"));
    fireEvent.click(main);
    expect(h.onStartInstall).toHaveBeenCalledTimes(1);
    expect(h.onStartNewInstall).not.toHaveBeenCalled();
    expect(h.onStartMirroring).not.toHaveBeenCalled();
    expect(h.onStartUpgrade).not.toHaveBeenCalled();
    fireEvent.click(fresh);
    expect(h.onStartNewInstall).toHaveBeenCalledTimes(1);
    expect(h.onStartInstall).toHaveBeenCalledTimes(1); // New Install never opens Install by itself
  });

  it("no progress: the main area says Not started and there is no New Install", () => {
    const h = handlers();
    render(<LandingPage hasProgress={false} {...h} />);
    const main = screen.getByRole("button", { name: "Open Install" });
    expect(document.getElementById(main.getAttribute("aria-describedby")).textContent).toBe("Not started");
    expect(screen.queryByRole("button", { name: "New Install" })).toBeNull();
    fireEvent.click(main);
    expect(h.onStartInstall).toHaveBeenCalledTimes(1);
  });

  it("keyboard: Tab order is main area, footer actions, Upgrade, Mirroring; Enter and Space open Install", async () => {
    const user = userEvent.setup();
    const h = handlers();
    render(<LandingPage hasProgress {...h} />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open Install" }));
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(h.onStartInstall).toHaveBeenCalledTimes(2);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Continue install →" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "New Install" }));
    await user.keyboard("{Enter}");
    expect(h.onStartNewInstall).toHaveBeenCalledTimes(1);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Plan an upgrade" }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open Mirroring" }));
    expect(h.onStartInstall).toHaveBeenCalledTimes(2);
  });

  it("Upgrade and Mirroring cards are unchanged: whole-card buttons with their own handlers", () => {
    const h = handlers();
    render(<LandingPage hasProgress={false} {...h} />);
    const up = screen.getByRole("button", { name: "Plan an upgrade" });
    const mi = screen.getByRole("button", { name: "Open Mirroring" });
    expect(up.classList.contains("landing-card")).toBe(true);
    expect(mi.classList.contains("landing-card")).toBe(true);
    fireEvent.click(up);
    fireEvent.click(mi);
    expect(h.onStartUpgrade).toHaveBeenCalledTimes(1);
    expect(h.onStartMirroring).toHaveBeenCalledTimes(1);
    expect(h.onStartInstall).not.toHaveBeenCalled();
  });
});

describe("App: the main Install card area navigates exactly like the footer action and resets nothing", () => {
  let posted;
  let startOverCalls;
  const mock = (initial) => {
    posted = [];
    startOverCalls = [];
    vi.mocked(apiFetch).mockImplementation((path, opts = {}) => {
      if (String(path).startsWith("/api/start-over")) {
        startOverCalls.push({ path, method: opts.method || "GET" });
        return Promise.resolve({ clear: [], keep: [], stop: [] });
      }
      if (path === "/api/state") {
        if (opts.body) { const b = JSON.parse(opts.body); posted.push(b); return Promise.resolve(b); }
        return Promise.resolve(initial);
      }
      return Promise.resolve({});
    });
  };
  const draftWithoutProgress = () => {
    const s = stateWithBlueprintCompleteMethodologyIncomplete();
    // Draft content but no visited/completed flags: "Not started", and the draft must survive opening Install.
    s.blueprint = { ...s.blueprint, confirmed: false, clusterName: "draft-cluster" };
    s.ui = { activeStepId: "blueprint", segmentedFlowV1: false, visitedSteps: {}, completedSteps: {} };
    s.mirroring = { profiles: { "p-synthetic01": { id: "p-synthetic01", name: "Synthetic profile" } } };
    s.upgrade = { plans: [{ id: "u-synthetic01", name: "Synthetic plan" }] };
    return s;
  };
  const landingMain = () => screen.queryByRole("button", { name: "Open Install" });
  const lastPosted = () => posted[posted.length - 1];

  beforeEach(() => vi.mocked(apiFetch).mockReset());

  for (const via of ["Open Install", "Continue install →"]) {
    it(`progress exists: "${via}" resumes at the first incomplete step (Methodology)`, async () => {
      mock(stateWithBlueprintCompleteMethodologyIncomplete());
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: via }));
      await screen.findByRole("heading", { name: /Installation Methodology/i });
      expect(landingMain()).toBeNull();
      expect(startOverCalls).toEqual([]);
      const s = lastPosted();
      if (s) {
        expect(s.blueprint.clusterName).toBe("test-cluster");
        expect(s.ui.completedSteps).toEqual({ blueprint: true });
      }
    });
  }

  it("no progress (draft only): opens Blueprint, keeps the draft and every other workflow's state, calls no reset", async () => {
    mock(draftWithoutProgress());
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("landing-install-status").textContent).toBe("Not started"));
    fireEvent.click(landingMain());
    await waitFor(() => expect(landingMain()).toBeNull());
    await waitFor(() => expect(lastPosted()?.ui?.visitedSteps).toEqual({ blueprint: true }));
    const s = lastPosted();
    expect(s.ui.activeStepId).toBe("blueprint");
    expect(s.blueprint.clusterName).toBe("draft-cluster");
    expect(s.mirroring).toEqual(draftWithoutProgress().mirroring);
    expect(s.upgrade).toEqual(draftWithoutProgress().upgrade);
    expect(startOverCalls).toEqual([]);
  });

  it("New Install stays a separate action and only opens its confirmation (nothing is cleared until confirmed)", async () => {
    mock(stateWithBlueprintCompleteMethodologyIncomplete());
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "New Install" }));
    const dialog = await screen.findByRole("dialog");
    expect(landingMain()).not.toBeNull(); // still on the landing page: Install was not opened
    expect(startOverCalls.every((c) => c.method === "GET")).toBe(true); // at most the preview; no reset
    expect(within(dialog).getAllByRole("button").length).toBeGreaterThan(0);
  });
});
