/**
 * Manual OpenShift release: a chosen patch is never replaced by the channel's latest patch (v2.4.0).
 *
 * Defect: Blueprint → Advanced → manual minor 4.20 / patch 4.20.0 → Apply was saved as 4.20.49 (connected), or the
 * patch was cleared (disconnected: empty patch list). Root cause (reproduced): changing the minor makes
 * VersionSupportGate reload that minor's data, which remounts BlueprintStep; on mount useOpenShiftRelease's
 * channel-keyed effect called fetchPatches(channel), which wrote versions[0] (or null for an empty list) over any
 * selection. The per-instance suppress counter that applyManualRelease set did not survive the remount.
 *
 * Rule now: a patch already selected for the channel is kept, unless the user follows the latest release
 * (release.followLatestMinor === true), in which case the newest patch is still selected. An empty patch list never
 * clears a selected patch. Picking a patch (dropdown or manual) is a pinned selection. Locked releases are untouched.
 *
 * The store here is a plain object the adapter writes to, and a remount is an unmount + a fresh render from that
 * stored state — exactly what the gate's reload does.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup, waitFor } from "@testing-library/react";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn() }));
const { apiFetch } = await import("../src/api.js");
const { useOpenShiftRelease } = await import("../src/hooks/useOpenShiftRelease.js");

const LISTS = {
  "4.20": ["4.20.49", "4.20.48", "4.20.1", "4.20.0"],
  "4.21": ["4.21.20", "4.21.7"],
  "4.22": ["4.22.25", "4.22.3"]
};
let lists;
let channelList;
let patchCalls;

function makeStore(release, version = {}) {
  const store = { release: { ...release }, version: { ...version } };
  const adapter = {
    writeRelease: (next) => { store.release = { ...next }; },
    writeVersion: (next) => { store.version = { ...store.version, ...next }; }
  };
  return { store, adapter };
}

function mount({ store, adapter }, locked = false) {
  return renderHook(() => useOpenShiftRelease({ release: store.release, version: store.version, locked, ...adapter }));
}

async function settle() {
  await act(async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); });
  await waitFor(() => expect(apiFetch).toHaveBeenCalled());
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

beforeEach(() => {
  lists = { ...LISTS };
  channelList = ["4.20", "4.21", "4.22"];
  patchCalls = [];
  vi.mocked(apiFetch).mockImplementation((path, options) => {
    if (path === "/api/cincinnati/channels") return Promise.resolve({ channels: [...channelList] });
    if (path === "/api/cincinnati/update") return Promise.resolve({ channels: [...channelList] });
    if (String(path).startsWith("/api/cincinnati/patches")) {
      const channel = new URL(String(path), "http://x").searchParams.get("channel") || JSON.parse(options?.body || "{}").channel;
      patchCalls.push(channel);
      return Promise.resolve({ versions: lists[channel] || [] });
    }
    if (path === "/api/cincinnati/refresh-job") return Promise.resolve({ jobId: "j1" });
    if (path === "/api/jobs/j1") return Promise.resolve({ status: "completed" });
    return Promise.resolve({});
  });
});

afterEach(() => {
  cleanup();
  vi.mocked(apiFetch).mockReset();
});

describe("manual release survives the remount that follows a minor change", () => {
  async function applyManual(s, minor, patch) {
    const h = mount(s);
    await settle();
    act(() => { h.result.current.setManualMinor(minor); h.result.current.setManualPatch(patch); });
    act(() => { h.result.current.applyManualRelease(); });
    expect(h.result.current.manualApplyError).toBe("");
    h.unmount(); // VersionSupportGate reloads the new minor's data and remounts BlueprintStep
    return s;
  }

  it("connected: 4.20.0 is kept, not replaced by 4.20.49", async () => {
    const s = makeStore({ channel: "4.22", patchVersion: "4.22.25", confirmed: false, followLatestMinor: true }, { selectedMinor: "4.22", selectedPatch: "4.22.25" });
    await applyManual(s, "4.20", "4.20.0");
    const h = mount(s);
    await settle();
    expect(patchCalls).toContain("4.20");
    expect(s.store.release.patchVersion).toBe("4.20.0");
    expect(s.store.version).toMatchObject({ selectedMinor: "4.20", selectedPatch: "4.20.0", selectedVersion: "4.20.0" });
    expect(h.result.current.patches).toContain("4.20.0");
  });

  it("disconnected (empty patch list): 4.20.0 is kept, not cleared", async () => {
    lists = {};
    const s = makeStore({ channel: "4.22", patchVersion: null, confirmed: false, followLatestMinor: true }, { selectedMinor: "4.22" });
    await applyManual(s, "4.20", "4.20.0");
    const h = mount(s);
    await settle();
    expect(s.store.release.patchVersion).toBe("4.20.0");
    expect(s.store.version.selectedPatch).toBe("4.20.0");
    expect(h.result.current.patches).toEqual(["4.20.0"]);
  });

  it("disconnected (no channels and no patches known): 4.20.0 is kept, not cleared by the channel load", async () => {
    lists = {};
    channelList = [];
    const s = makeStore({ channel: "4.22", patchVersion: null, confirmed: false, followLatestMinor: true }, { selectedMinor: "4.22" });
    await applyManual(s, "4.20", "4.20.0");
    mount(s);
    await settle();
    expect(s.store.release).toMatchObject({ channel: "4.20", patchVersion: "4.20.0" });
    expect(s.store.version).toMatchObject({ selectedMinor: "4.20", selectedPatch: "4.20.0", selectedChannel: "stable-4.20" });
  });

  it("no channels known: a release that is not a supported minor is still cleared", async () => {
    channelList = [];
    const s = makeStore({ channel: "4.17", patchVersion: "4.17.1", confirmed: false, followLatestMinor: true }, {});
    mount(s);
    await settle();
    expect(s.store.release.channel).toBeNull();
  });

  it("a pinned patch that is not in the list stays selected and is offered", async () => {
    const s = makeStore({ channel: "4.21", patchVersion: "4.21.3", confirmed: false, followLatestMinor: false }, { selectedMinor: "4.21", selectedPatch: "4.21.3" });
    const h = mount(s);
    await settle();
    expect(s.store.release.patchVersion).toBe("4.21.3");
    expect(h.result.current.patches).toEqual(["4.21.20", "4.21.7", "4.21.3"]);
  });

  it("Refresh keeps a pinned patch", async () => {
    const s = makeStore({ channel: "4.20", patchVersion: "4.20.0", confirmed: false, followLatestMinor: false }, { selectedMinor: "4.20", selectedPatch: "4.20.0" });
    const h = mount(s);
    await settle();
    await act(async () => { await h.result.current.refresh(); });
    expect(s.store.release).toMatchObject({ channel: "4.20", patchVersion: "4.20.0" });
  });
});

describe("follow latest and explicit changes are unchanged", () => {
  it("following latest: a remount still selects the newest patch", async () => {
    const s = makeStore({ channel: "4.22", patchVersion: "4.22.3", confirmed: false, followLatestMinor: true }, { selectedMinor: "4.22", selectedPatch: "4.22.3" });
    mount(s);
    await settle();
    expect(s.store.release.patchVersion).toBe("4.22.25");
  });

  it("following latest: Refresh moves to the newest minor and patch", async () => {
    const s = makeStore({ channel: "4.21", patchVersion: "4.21.7", confirmed: false, followLatestMinor: true }, { selectedMinor: "4.21", selectedPatch: "4.21.7" });
    const h = mount(s);
    await settle();
    await act(async () => { await h.result.current.refresh(); });
    expect(s.store.release).toMatchObject({ channel: "4.22", patchVersion: "4.22.25" });
  });

  it("following latest with an empty list: the selected patch is not cleared", async () => {
    lists = {};
    const s = makeStore({ channel: "4.22", patchVersion: "4.22.3", confirmed: false, followLatestMinor: true }, { selectedMinor: "4.22", selectedPatch: "4.22.3" });
    mount(s);
    await settle();
    expect(s.store.release.patchVersion).toBe("4.22.3");
  });

  it("choosing a minor from the list selects its newest patch", async () => {
    const s = makeStore({ channel: "4.22", patchVersion: "4.22.25", confirmed: false, followLatestMinor: true }, { selectedMinor: "4.22", selectedPatch: "4.22.25" });
    const h = mount(s);
    await settle();
    act(() => { h.result.current.updateChannel("4.21"); });
    h.unmount();
    mount(s);
    await settle();
    expect(s.store.release).toMatchObject({ channel: "4.21", patchVersion: "4.21.20", followLatestMinor: false });
  });

  it("choosing a patch from the list pins it across a remount", async () => {
    const s = makeStore({ channel: "4.22", patchVersion: "4.22.25", confirmed: false, followLatestMinor: true }, { selectedMinor: "4.22", selectedPatch: "4.22.25" });
    const h = mount(s);
    await settle();
    act(() => { h.result.current.updatePatch("4.22.3"); });
    expect(s.store.release).toMatchObject({ patchVersion: "4.22.3", followLatestMinor: false });
    h.unmount();
    mount(s);
    await settle();
    expect(s.store.release.patchVersion).toBe("4.22.3");
  });

  it("a locked release is never changed", async () => {
    const s = makeStore({ channel: "4.20", patchVersion: "4.20.0", confirmed: true, followLatestMinor: true }, { selectedMinor: "4.20", selectedPatch: "4.20.0", locked: true });
    mount(s, true);
    await settle();
    expect(s.store.release.patchVersion).toBe("4.20.0");
  });
});
