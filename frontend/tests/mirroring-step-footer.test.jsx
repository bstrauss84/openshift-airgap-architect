/**
 * v2.4.0 U4 — Mirroring bottom Previous / Next, through the shared StepFooter (owner decisions 2026-12-07):
 *  1. first tab: Next only (owner correction 2026-12-07: "Back to profiles" removed — the profile list is not a
 *     previous step; it stays reachable in the page and in keyboard order before the workspace);
 *  2. middle tabs: "Previous" and "Next: <tab>"; 3. last tab: Previous only;
 *  4. advisory: Next is never refused for readiness; 5. tab badges stay;
 *  6. no footer in Operations; 7. none for a received profile; 8. dynamic tabs (one content section);
 *  9. typed input and tab state survive; 10. keyboard focus stays in the footer (DOC-232 rule).
 * The tab bar keeps working and the footer follows it.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import MirroringShell from "../src/mirroring/MirroringShell.jsx";
import { revealTabStart } from "../src/mirroring/ProfileWorkspace.jsx";
import { _resetSourceCredentialsForTests } from "../src/mirroring/sourceCredentialSession.js";
import { _resetScanSessionsForTests } from "../src/mirroring/useProfileCatalogs.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const paths = { root: "/d", archivePath: "/d/a", workspacePath: "/d/w", cachePath: "/d/c", receivedPath: "/d/r" };
const profileOf = (id, name, content, extra = {}) => ({
  id, name, updatedAt: 1, kind: "planned", content,
  platform: { release: { channel: "4.22", patchVersion: "4.22.20" }, version: { selectedMinor: "4.22", locked: false }, graph: true },
  operators: { catalogMinor: "4.22", catalogMinorSource: "platform", selected: [] },
  additionalImages: [{ id: "i1", name: "quay.io/a/b:1", source: "user" }],
  options: {}, execution: { mode: "mirrorToDisk", registryUrl: "", options: {} }, history: [], transfers: [], received: [], imports: [],
  readiness: [], paths, catalogReconciliation: null, ...extra
});
const THREE = profileOf("p-three000001", "Three sections", { platform: true, operators: true, additionalImages: true }, {
  readiness: [{ path: "platform.version.locked", message: "Lock the selected OpenShift release before generating platform content." }]
});
const SINGLE = profileOf("p-single00001", "Images only", { platform: false, operators: false, additionalImages: true });
const ORIGIN = { profileId: "p-low0000001", profileName: "Site A", planId: "plan-20261104T000000Z-abcdef" };
const RECEIVED = profileOf("p-recvd000001", "Received", { platform: true, operators: false, additionalImages: false }, {
  kind: "received", origin: ORIGIN, execution: { mode: "diskToMirror", registryUrl: "", options: {} },
  received: [{ planId: ORIGIN.planId, origin: ORIGIN, configSha256: "c".repeat(64), receivedAt: 1, summary: "platform release", archives: [] }]
});
const EMPTY = profileOf("p-empty000001", "No content yet", { platform: false, operators: false, additionalImages: false });

let slice;
let posts;
beforeEach(() => {
  _resetSourceCredentialsForTests();
  _resetScanSessionsForTests();
  sessionStorage.clear();
  slice = { profiles: [THREE, SINGLE, RECEIVED, EMPTY], activeProfileId: THREE.id };
  posts = [];
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((path, opts = {}) => {
    if ((opts.method || "GET") !== "GET") posts.push([path, opts.body]);
    if (path === "/api/mirroring") return Promise.resolve(slice);
    if (path === "/api/mirroring/active") { slice = { ...slice, activeProfileId: JSON.parse(opts.body).profileId }; return Promise.resolve(slice); }
    if (path === "/api/mirroring/operations") return Promise.resolve({ operations: [] });
    if (path === "/api/secrets/rh-pull-secret") return Promise.resolve({ available: false });
    if (/\/runs$/.test(path)) return Promise.resolve({ runs: [], activeVerification: null });
    if (path.startsWith("/api/operators/status")) return Promise.resolve({});
    if (path.startsWith("/api/mirroring/storage")) return Promise.resolve({ configured: { base: "/d", source: "default", ok: true }, profile: { base: "/d", source: "default", ok: true, paths } });
    if (/\/preview/.test(path)) return Promise.resolve({ imagesetConfig: "", warnings: [] });
    return Promise.resolve({});
  });
});
afterEach(cleanup);

const footer = () => screen.queryByRole("contentinfo", { name: "Section navigation" });
const selectedTab = () => screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")?.textContent;
const mount = async () => {
  render(<MirroringShell onExit={() => {}} />);
  await screen.findByRole("tablist");
  await screen.findByRole("contentinfo", { name: "Section navigation" }); // the workspace publishes its tabs in an effect
  // The workspace remembers each profile's tab for the page (existing behaviour): start every test on the first tab.
  fireEvent.click(screen.getAllByRole("tab")[0]);
};
const press = (b) => { b.focus(); fireEvent.click(b); };

describe("Mirroring Previous / Next", () => {
  it("walks the open profile's tabs: Next only → Previous and Next → Previous only", async () => {
    await mount();
    const f = () => within(footer());
    expect(selectedTab()).toBe("Platform · 1 to fix");
    expect(f().getAllByRole("button").map((b) => b.textContent)).toEqual(["Next: Operators · 0"]);
    press(f().getByRole("button", { name: "Next: Operators · 0" }));
    expect(selectedTab()).toBe("Operators · 0");
    expect(f().getByRole("button", { name: "Previous" })).toBeTruthy();
    press(f().getByRole("button", { name: "Next: Additional images · 1" }));
    press(f().getByRole("button", { name: "Next: Run & transfers" }));
    expect(selectedTab()).toBe("Run & transfers");
    expect(f().queryByRole("button", { name: /^Next/ })).toBeNull();
    // DOC-232 rule through the shared footer: focus did not fall to the page.
    expect(document.activeElement).toBe(f().getByRole("button", { name: "Previous" }));
    fireEvent.click(f().getByRole("button", { name: "Previous" }));
    expect(selectedTab()).toBe("Additional images · 1");
  });

  it("advisory: Next is never refused for readiness, and the tab badge stays", async () => {
    await mount();
    const next = within(footer()).getByRole("button", { name: "Next: Operators · 0" });
    expect(next).toBeEnabled();
    expect(next).not.toHaveAttribute("aria-describedby");
    expect(screen.getByRole("tab", { name: /Platform/ }).textContent).toMatch(/1 to fix/);
  });

  it("the first tab has no Back; the profile list stays reachable, before the workspace in keyboard order", async () => {
    await mount();
    expect(within(footer()).queryByRole("button", { name: /Back|Previous|profiles/i })).toBeNull();
    const card = screen.getByRole("button", { name: /Three sections/, pressed: true });
    const firstTab = screen.getAllByRole("tab")[0];
    expect(card.compareDocumentPosition(firstTab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card).not.toHaveAttribute("tabindex", "-1");
  });

  it("the tab bar still works and the footer follows it", async () => {
    await mount();
    fireEvent.click(screen.getByRole("tab", { name: "Run & transfers" }));
    expect(within(footer()).getByRole("button", { name: "Previous" })).toBeTruthy();
    expect(within(footer()).queryByRole("button", { name: /^Next/ })).toBeNull();
  });

  it("what was typed survives footer navigation (every panel stays mounted)", async () => {
    await mount();
    fireEvent.click(screen.getByRole("tab", { name: "Run & transfers" }));
    const creds = (await screen.findByRole("heading", { name: /^Credentials/ })).closest("section");
    fireEvent.change(within(creds).getByRole("textbox", { name: /pull secret/i }), { target: { value: '{"auths":{"quay.io":{"auth":"eDp5"}}}' } });
    fireEvent.click(within(footer()).getByRole("button", { name: "Previous" }));
    fireEvent.click(within(footer()).getByRole("button", { name: "Next: Run & transfers" }));
    expect(within(creds).getByRole("textbox", { name: /pull secret/i }).value).not.toBe("");
  });

  it("a profile with one content section: Content → Run & transfers", async () => {
    slice = { ...slice, activeProfileId: SINGLE.id };
    await mount();
    expect(selectedTab()).toBe("Content");
    expect(within(footer()).getAllByRole("button").map((b) => b.textContent)).toEqual(["Next: Run & transfers"]);
    fireEvent.click(within(footer()).getByRole("button", { name: "Next: Run & transfers" }));
    expect(selectedTab()).toBe("Run & transfers");
  });

  it("no footer for a received profile, while content is being chosen, or in Operations", async () => {
    slice = { ...slice, activeProfileId: RECEIVED.id };
    render(<MirroringShell onExit={() => {}} />);
    await screen.findByRole("heading", { name: "Received" });
    expect(footer()).toBeNull();
    cleanup();
    slice = { ...slice, activeProfileId: EMPTY.id };
    render(<MirroringShell onExit={() => {}} />);
    await screen.findByRole("button", { name: /No content yet/, pressed: true });
    await waitFor(() => expect(screen.queryByRole("tablist")).toBeNull());
    expect(footer()).toBeNull();
    cleanup();
    slice = { ...slice, activeProfileId: THREE.id };
    await mount();
    expect(footer()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Operations" }));
    await waitFor(() => expect(footer()).toBeNull());
  });

  it("footer navigation brings the new section into view; a tab click keeps the reader's position (unchanged)", () => {
    // A scroll container with a sticky header of 100px; the tab row's anchor sits 600px further down (a phone, where
    // the profile list is stacked above the workspace).
    const main = document.createElement("div");
    main.id = "mirroring-main";
    const anchor = document.createElement("div");
    anchor.style.setProperty("--mirroring-header-h", "100px");
    main.appendChild(anchor);
    document.body.appendChild(main);
    main.getBoundingClientRect = () => ({ top: 0 });
    let anchorTop = 700;
    anchor.getBoundingClientRect = () => ({ top: anchorTop });
    main.scrollTop = 0;
    expect(revealTabStart(anchor)).toBe(false); // tab click: the row is below, nothing moves
    expect(main.scrollTop).toBe(0);
    expect(revealTabStart(anchor, { align: true })).toBe(true); // footer: the row comes up under the header
    expect(main.scrollTop).toBe(600);
    // Already in place: nothing moves either way.
    anchorTop = 100;
    expect(revealTabStart(anchor, { align: true })).toBe(false);
    // Scrolled past the row: both bring it back (the existing tab-click rule).
    anchorTop = -50;
    main.scrollTop = 900;
    expect(revealTabStart(anchor)).toBe(true);
    expect(main.scrollTop).toBe(750);
    main.remove();
  });
});
