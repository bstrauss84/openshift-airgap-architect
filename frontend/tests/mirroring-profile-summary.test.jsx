/**
 * v2.4.0 U5b — the compact Mirroring profile summary (owner-approved 2026-12-07): name, release and lock state, content
 * counts, a readiness indicator and the latest activity above the section tabs; the full status, readiness
 * explanations with their "Go to" links, latest activity with Operations navigation and the management actions in
 * "Profile details & activity", collapsed by default. Presentation only: the same actions and confirmations, normal /
 * Upgrade-owned / received profiles kept distinct. Plus the header "Profiles" button on narrow screens.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import ProfileWorkspace, { _resetProfileDetailsMemoryForTests } from "../src/mirroring/ProfileWorkspace.jsx";
import MirroringShell from "../src/mirroring/MirroringShell.jsx";
import { _resetSourceCredentialsForTests } from "../src/mirroring/sourceCredentialSession.js";
import { _resetScanSessionsForTests } from "../src/mirroring/useProfileCatalogs.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const paths = { root: "/d", archivePath: "/d/a", workspacePath: "/d/w", cachePath: "/d/c", receivedPath: "/d/r" };
const profileOf = (id, content, extra = {}) => ({
  id, name: `Profile ${id}`, updatedAt: 1, kind: "planned", content,
  platform: { release: { channel: "4.22", patchVersion: "4.22.20" }, version: { selectedMinor: "4.22", locked: false }, graph: true },
  operators: { catalogMinor: "4.22", catalogMinorSource: "platform", selected: [{ name: "a", catalogImage: "registry.redhat.io/redhat/redhat-operator-index:v4.22", defaultChannel: "stable", verifiedMinor: "4.22" }] },
  additionalImages: [{ id: "i1", name: "quay.io/a/b:1", source: "user" }, { id: "i2", name: "quay.io/a/c:1", source: "user" }],
  options: {}, execution: { mode: "mirrorToDisk", registryUrl: "", options: {} }, history: [], transfers: [], received: [], imports: [],
  readiness: [], paths, catalogReconciliation: null, ...extra
});
const LOCK = { path: "platform.version.locked", message: "Lock the selected OpenShift release before generating platform content." };
const ORIGIN = { profileId: "p-low0000001", profileName: "Site A", planId: "plan-20261104T000000Z-abcdef" };

let operations;
beforeEach(() => {
  _resetSourceCredentialsForTests();
  _resetScanSessionsForTests();
  _resetProfileDetailsMemoryForTests();
  sessionStorage.clear();
  operations = [];
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation((path) => {
    if (path === "/api/mirroring/operations") return Promise.resolve({ operations });
    if (path === "/api/secrets/rh-pull-secret") return Promise.resolve({ available: false });
    if (/\/runs$/.test(path)) return Promise.resolve({ runs: [], activeVerification: null });
    if (path.startsWith("/api/operators/status")) return Promise.resolve({});
    if (path.startsWith("/api/mirroring/storage")) return Promise.resolve({ configured: { base: "/d", source: "default", ok: true }, profile: { base: "/d", source: "default", ok: true, paths } });
    return Promise.resolve({});
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const mount = (profile, props = {}) => render(<ProfileWorkspace profile={profile} onEditContent={props.onEditContent || vi.fn()} onDelete={props.onDelete || vi.fn()} onProfileChanged={vi.fn()} onProfilesChanged={vi.fn()} onShowOperation={vi.fn()} />);
const summary = () => screen.getByRole("heading", { level: 3, name: /^Profile p-/ }).closest("section");
const details = () => screen.getByRole("button", { name: /Profile details & activity$/ });

describe("compact profile summary", () => {
  it("collapsed by default: name, release and lock state, counts, readiness and latest activity; details hidden", async () => {
    operations = [{ jobId: "j1", kind: "run", status: "running", title: "Mirror to disk", profileId: "p-normal01", createdAt: 1 }];
    mount(profileOf("p-normal01", { platform: true, operators: true, additionalImages: true }, { readiness: [LOCK] }));
    const s = within(summary());
    expect(s.getByText("OpenShift 4.22.20 (not locked) · Operators 1 · Additional images 2")).toBeTruthy();
    expect(s.getByRole("button", { name: /1 to fix/ })).toBeTruthy();
    expect(await s.findByText("Mirror to disk · Running")).toBeTruthy();
    expect(details()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/Before this profile/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete profile…" })).toBeNull();
    // The tabs and their badges are unchanged.
    expect(screen.getByRole("tab", { name: "Platform · 1 to fix" })).toBeTruthy();
  });

  it("the readiness indicator opens the details and moves focus to what needs attention", async () => {
    mount(profileOf("p-normal02", { platform: true, operators: true, additionalImages: false }, { readiness: [LOCK] }));
    const badge = within(summary()).getByRole("button", { name: /1 to fix/ });
    // It only opens (the disclosure toggle is "Profile details & activity"), so it is not announced as one.
    expect(badge).not.toHaveAttribute("aria-expanded");
    expect(badge).toHaveAttribute("aria-controls", details().getAttribute("aria-controls"));
    fireEvent.click(badge);
    expect(details()).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(document.activeElement?.id).toBe("mirroring-readiness-p-normal02"));
    expect(document.activeElement).toHaveClass("mirroring-readiness-note", "is-revealed");
    expect(screen.getByRole("button", { name: "Go to release lock" })).toBeTruthy();
    // Already open: a second press keeps the details open and reveals the list again.
    document.activeElement.classList.remove("is-revealed");
    badge.focus();
    fireEvent.click(badge);
    expect(details()).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(document.activeElement).toHaveClass("is-revealed"));
  });

  it("expanded: the same status, content summary, activity and actions as before; the choice survives a remount", () => {
    const onDelete = vi.fn();
    const p = profileOf("p-normal03", { platform: false, operators: true, additionalImages: false });
    const first = mount(p, { onDelete });
    expect(within(summary()).getByText("✓ Ready")).toBeTruthy(); // a ready profile: a plain badge, not a button
    expect(within(summary()).queryByRole("button", { name: /Ready/ })).toBeNull();
    fireEvent.click(details());
    expect(screen.getByText(/^Status: Structure valid — ready to mirror to disk\./)).toBeTruthy();
    expect(screen.getByLabelText("Generated content")).toHaveTextContent(/Catalog 4\.22: 1 included/);
    const actions = screen.getByRole("button", { name: "Delete profile…" }).closest(".actions");
    expect(within(actions).getAllByRole("button").map((b) => b.textContent)).toEqual(["Change name or content", "Delete profile…"]);
    // v2.4.0 U5d-1 (D-U5d-4): an outlined destructive entry, as Upgrade's "Delete plan…" — not the filled red button.
    const entry = screen.getByRole("button", { name: "Delete profile…" });
    expect(entry.className.split(" ")).toEqual(expect.arrayContaining(["ghost", "destructive"]));
    expect(entry.className).not.toMatch(/\bdanger\b/);
    fireEvent.click(screen.getByRole("button", { name: "Delete profile…" }));
    expect(onDelete).toHaveBeenCalledTimes(1); // the shell's existing confirmation dialog handles it
    first.unmount();
    mount(p);
    expect(details()).toHaveAttribute("aria-expanded", "true");
  });

  it("owner decision 2026-12-07: every kind starts collapsed; the choice is remembered per profile while the page is open", () => {
    const normal = profileOf("p-normal09", { platform: true, operators: true, additionalImages: false });
    const upgrade = profileOf("p-upgrade9", { platform: true, operators: true, additionalImages: false }, { ownedBy: { workflow: "upgrade", planId: "u-1", stageId: "s1" } });
    const received = profileOf("p-recvd009", { platform: true, operators: false, additionalImages: false }, {
      kind: "received", origin: ORIGIN, execution: { mode: "diskToMirror", registryUrl: "", options: {} },
      received: [{ planId: ORIGIN.planId, origin: ORIGIN, configSha256: "c".repeat(64), receivedAt: 1, summary: "platform release", archives: [] }]
    });
    // The shell keys the workspace by profile id, so switching profiles remounts it; the same here.
    const show = (p, r) => (r ? r.rerender(<ProfileWorkspace key={p.id} profile={p} onEditContent={vi.fn()} onDelete={vi.fn()} onProfileChanged={vi.fn()} onProfilesChanged={vi.fn()} onShowOperation={vi.fn()} />) : mount(p));
    const r = show(normal);
    for (const p of [normal, upgrade, received]) {
      show(p, r);
      expect(details(), `${p.id} starts collapsed`).toHaveAttribute("aria-expanded", "false");
      expect(summary().querySelector(".mirroring-summary-badges")?.textContent.trim(), `${p.id}: readiness visible while collapsed`).toBeTruthy();
    }
    show(normal, r);
    fireEvent.click(details()); // expand only the normal profile
    show(upgrade, r);
    expect(details()).toHaveAttribute("aria-expanded", "false");
    show(received, r);
    expect(details()).toHaveAttribute("aria-expanded", "false");
    show(normal, r);
    expect(details()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(details()); // collapse it again: remembered too
    show(upgrade, r);
    show(normal, r);
    expect(details()).toHaveAttribute("aria-expanded", "false");
  });

  it("Upgrade-owned profile: says so, adds no action, and keeps the usual ones", () => {
    mount(profileOf("p-upgrade1", { platform: true, operators: true, additionalImages: false }, { ownedBy: { workflow: "upgrade", planId: "u-1", stageId: "s1" }, platform: { release: { channel: "4.21", patchVersion: "4.21.42" }, version: { selectedMinor: "4.21", locked: true }, graph: true } }));
    const s = within(summary());
    expect(s.getByText("OpenShift 4.21.42 (locked) · release set by its Upgrade plan · Operators 1")).toBeTruthy();
    expect(s.getByText("Upgrade stage 1")).toBeTruthy();
    fireEvent.click(details());
    const actions = screen.getByRole("button", { name: "Delete profile…" }).closest(".actions");
    expect(within(actions).getAllByRole("button").map((b) => b.textContent)).toEqual(["Change name or content", "Delete profile…"]);
  });

  it("received profile: where it came from, read-only content, no content editing", () => {
    mount(profileOf("p-recvd01", { platform: true, operators: false, additionalImages: false }, {
      kind: "received", origin: ORIGIN, execution: { mode: "diskToMirror", registryUrl: "", options: {} },
      received: [{ planId: ORIGIN.planId, origin: ORIGIN, configSha256: "c".repeat(64), receivedAt: 1, summary: "platform release", archives: [] }]
    }));
    const s = within(summary());
    expect(s.getByText("Received from Site A · OpenShift 4.22.20 (not locked)")).toBeTruthy();
    expect(s.getByText("✓ Received — ready")).toBeTruthy();
    fireEvent.click(details());
    expect(screen.getByText(/Site A \(p-low0000001\)/)).toBeTruthy();
    const actions = screen.getByRole("button", { name: "Delete profile…" }).closest(".actions");
    expect(within(actions).getAllByRole("button").map((b) => b.textContent)).toEqual(["Delete profile…"]);
  });
});

describe("header Profiles button on narrow screens", () => {
  const slice = () => ({ profiles: [profileOf("p-aaa000001", { platform: false, operators: true, additionalImages: false }), profileOf("p-bbb000001", { platform: false, operators: true, additionalImages: false })], activeProfileId: "p-bbb000001" });
  const shell = async (narrow) => {
    const s = slice();
    vi.mocked(apiFetch).mockImplementation((path) => {
      if (path === "/api/mirroring") return Promise.resolve(s);
      if (path === "/api/mirroring/operations") return Promise.resolve({ operations: [] });
      if (/\/runs$/.test(path)) return Promise.resolve({ runs: [], activeVerification: null });
      return Promise.resolve({});
    });
    window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: narrow && q === "(max-width: 900px)", media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    render(<MirroringShell onExit={() => {}} />);
    await screen.findByRole("tablist");
  };
  it("narrow: pressing Profiles while Profiles is shown focuses the open profile's card (selection unchanged)", async () => {
    await shell(true);
    fireEvent.click(screen.getByRole("button", { name: "Profiles", pressed: true }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Profile p-bbb000001/, pressed: true }));
  });
  it("wide: the same press changes nothing (the list is beside the workspace)", async () => {
    await shell(false);
    const before = document.activeElement;
    fireEvent.click(screen.getByRole("button", { name: "Profiles", pressed: true }));
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: /Profile p-bbb000001/, pressed: true }));
    expect(document.activeElement === before || document.activeElement?.textContent === "Profiles").toBe(true);
  });
});
