/**
 * Backlog item 16 (v2.4.0): saved Install state whose OpenShift release fields disagree.
 *
 * Before: the app loaded 4.22 data (version.selectedMinor) while a catalog reader asked for 4.20 data (a leftover
 * version.selectedVersion), threw CatalogNotLoadedError and showed a permanent "Something went wrong" with only
 * "Refresh page". Now VersionSupportGate shows a recovery screen that lists the fields, changes nothing until the user
 * chooses, and offers one button per supported release named in the fields (plus New Install… and Open Mirroring).
 *
 * Also: the import error for INCONSISTENT_RELEASE_FIELDS shows the server's message and applies nothing.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../src/App.jsx";
import { releaseCandidates, releasePatchFor } from "../src/components/ReleaseFieldConflictRecovery.jsx";
import { findReleaseFieldConflicts } from "../../shared/releaseFieldConsistency.js";

const CONFLICTED = {
  version: { _schemaVersion: 3, selectedMinor: "4.22", selectedPatch: "4.22.3", selectedChannel: "stable-4.22", selectedVersion: "4.20.46", locked: true },
  release: { channel: "4.22", patchVersion: "4.22.3", confirmed: true },
  blueprint: { platform: "Bare Metal", arch: "x86_64", clusterName: "kept-cluster-name" },
  methodology: { method: "Agent-Based Installer" },
  operators: { version: "4.20", selected: [{ name: "kept-operator" }] },
  ui: { segmentedFlowV1: true }
};

const posts = [];
let serverState;

function respond(data, ok = true, status = 200) {
  return Promise.resolve({ ok, status, statusText: ok ? "OK" : "Error", headers: new Headers({ "content-type": "application/json" }), json: async () => data, text: async () => JSON.stringify(data) });
}

beforeEach(() => {
  posts.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  serverState = JSON.parse(JSON.stringify(CONFLICTED));
  global.fetch = vi.fn((url, options = {}) => {
    const pathname = new URL(String(url), "http://localhost").pathname;
    if (pathname === "/api/state" && options.method === "POST") {
      const body = JSON.parse(options.body);
      posts.push(body);
      return respond(body);
    }
    if (pathname === "/api/state") return respond(serverState);
    if (pathname === "/api/schema/stepMap") return respond({ mvpSteps: [] });
    if (pathname === "/api/build-info") return respond({ version: "test" });
    if (pathname === "/api/update-info") return respond({});
    if (pathname === "/api/feedback/config") return respond({ visible: false, enabled: false });
    if (pathname.startsWith("/api/cincinnati")) return respond({ channels: ["4.20", "4.21", "4.22"], versions: [], timestamp: Date.now() });
    return respond({}, false, 404);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("recovery screen for saved state with disagreeing release fields", () => {
  it("shows the fields instead of crashing, and changes nothing until the user chooses", async () => {
    render(<App />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { name: /names more than one OpenShift release/ })).toBeTruthy();
    const list = within(alert).getByRole("list", { name: "OpenShift release fields" });
    expect(list.textContent).toContain("version.selectedVersion: 4.20.46");
    expect(list.textContent).toContain("version.selectedMinor: 4.22");
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    expect(within(alert).getByRole("button", { name: "Use OpenShift 4.22.3" })).toBeTruthy();
    expect(within(alert).getByRole("button", { name: "Use OpenShift 4.20.46" })).toBeTruthy();
    expect(within(alert).getByRole("button", { name: "New Install…" })).toBeTruthy();
    // Nothing written on load.
    await new Promise((r) => setTimeout(r, 50));
    expect(posts.filter((p) => p.version || p.release)).toEqual([]);
  });

  it("choosing a release sets every release field to it, unlocks the Blueprint, keeps other settings", async () => {
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Use OpenShift 4.22.3" }));
    await waitFor(() => expect(posts.some((p) => p.version?.selectedMinor === "4.22")).toBe(true));
    const sent = posts.find((p) => p.version?.selectedMinor === "4.22");
    expect(sent.version).toMatchObject({ selectedMinor: "4.22", selectedPatch: "4.22.3", selectedChannel: "stable-4.22", selectedVersion: "4.22.3", locked: false });
    expect(sent.release).toMatchObject({ channel: "4.22", patchVersion: "4.22.3", confirmed: false });
    expect(sent.blueprint?.clusterName).toBe("kept-cluster-name");
    expect(sent.operators?.selected).toEqual([{ name: "kept-operator" }]);
    expect(sent.operators?.stale).toBe(true);
    expect(findReleaseFieldConflicts(sent).ok).toBe(true);
    await waitFor(() => expect(screen.queryByText(/names more than one OpenShift release/)).toBeNull());
  });
});

describe("candidates", () => {
  it("offers supported releases only; a minor alone when no patch names it", () => {
    const r = findReleaseFieldConflicts({ version: { selectedMinor: "4.23", selectedPatch: "4.23.1", selectedVersion: "4.21.5" }, release: { channel: "4.20" } });
    expect(releaseCandidates(r)).toEqual([{ minor: "4.20", patch: null }, { minor: "4.21", patch: "4.21.5" }]);
  });
  it("does not mark operators stale when they belong to the chosen minor", () => {
    expect(releasePatchFor({ operators: { version: "4.22" } }, { minor: "4.22", patch: null }).operators).toBeUndefined();
  });
});
