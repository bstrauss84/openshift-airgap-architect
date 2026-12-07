/**
 * Install Operations "Clear" states its real scope (v2.4.0 job-retention tranche, owner decision 2026-12-07).
 *
 * Before: the button read "Clear completed jobs" and the confirmation promised to remove N jobs, N being every
 * finished job of every workflow in the list, while the server deleted exactly that — Mirroring and Upgrade history
 * included. Now the server clears only finished, Install-owned, unreferenced jobs, and the dialog shows the server's
 * preview of that policy: what will be removed, what is kept because something needs it, what is out of scope.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import { AppContext } from "../src/store.jsx";
import OperationsStep from "../src/steps/OperationsStep.jsx";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const JOBS = [
  { id: "i1", type: "oc-mirror-run", status: "completed", message: "done", progress: 100, created_at: 1, updated_at: 2 },
  { id: "m1", type: "operator-scan", status: "completed", message: "done", progress: 100, created_at: 1, updated_at: 2 },
  { id: "m2", type: "oc-mirror-run", status: "failed", message: "failed", progress: 100, created_at: 1, updated_at: 2 },
  { id: "u1", type: "upgrade-sequence", status: "cancelled", message: "stopped", progress: 100, created_at: 1, updated_at: 2 }
];
let preview;
beforeEach(() => {
  preview = { scope: "install", eligible: 1, protected: 2, outOfScope: 3 };
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((path, opts = {}) => {
    if (path === "/api/jobs" && !opts.method) return Promise.resolve({ jobs: JOBS });
    if (path === "/api/jobs/clear-preview") return Promise.resolve(preview);
    if (path === "/api/jobs?completed=true" && opts.method === "DELETE") return Promise.resolve({ scope: "install", deleted: preview.eligible, protected: preview.protected, outOfScope: preview.outOfScope });
    return Promise.resolve({});
  });
});
afterEach(cleanup);

const mount = () => render(<AppContext.Provider value={{ state: { ui: {} }, updateState: vi.fn() }}><OperationsStep /></AppContext.Provider>);

describe("Install Operations Clear", () => {
  it("names its scope and shows the server's eligible count, not the number of finished jobs in the list", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Clear finished Install jobs…" }));
    const dialog = screen.getByRole("dialog", { name: "Clear finished Install jobs?" });
    await waitFor(() => expect(within(dialog).getByText(/permanently removes/)).toBeTruthy());
    expect(dialog.textContent).toMatch(/permanently removes 1 finished Install job and their logs/);
    expect(dialog.textContent).toMatch(/2 Install jobs are kept because a saved profile, plan or setting still needs them/);
    expect(dialog.textContent).toMatch(/3 finished jobs from Mirroring, Upgrade or an unknown origin are never cleared here/);
    expect(dialog.textContent).not.toMatch(/\b4\b/); // the list's finished-job count is never presented as what will go
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear 1 job" }));
    await waitFor(() => expect(vi.mocked(apiFetch).mock.calls.some(([p, o]) => p === "/api/jobs?completed=true" && o?.method === "DELETE")).toBe(true));
  });

  it("nothing eligible: says so and offers no destructive action", async () => {
    preview = { scope: "install", eligible: 0, protected: 1, outOfScope: 3 };
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Clear finished Install jobs…" }));
    const dialog = screen.getByRole("dialog");
    await waitFor(() => expect(dialog.textContent).toMatch(/no finished Install jobs that can be cleared/));
    expect(within(dialog).getByRole("button", { name: "Clear" })).toBeDisabled();
  });

  it("the server could not decide (unreadable state): nothing will be cleared", async () => {
    preview = { scope: "install", eligible: 0, protected: 0, outOfScope: 0, skipped: "Nothing was deleted: The saved application state could not be read." };
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Clear finished Install jobs…" }));
    const dialog = screen.getByRole("dialog");
    await waitFor(() => expect(dialog.textContent).toMatch(/could not be read\. Nothing will be cleared/));
    expect(within(dialog).getByRole("button", { name: "Clear" })).toBeDisabled();
  });
});
