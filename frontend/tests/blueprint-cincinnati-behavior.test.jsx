/**
 * OpenShift Airgap Architect - Test Suite
 *
 * @author Bill Strauss
 *
 * Developed with AI assistance from Claude (Anthropic) and Cursor AI.
 */

import React, { useState } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup, act } from "@testing-library/react";
import BlueprintStep from "../src/steps/BlueprintStep.jsx";
import { AppContext } from "../src/store.jsx";
import { apiFetch } from "../src/api.js";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn() }));

function patchChannelFromPath(path) {
  const q = String(path).includes("?") ? String(path).split("?")[1] : "";
  const m = q.match(/channel=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : "4.18";
}

/** Shared mocks: initial mount + optional Cincinnati refresh job + polling. */
function mockCincinnatiApis(channelList, opts = {}) {
  const { jobStatus = "completed", jobMessage = "" } = opts;
  let jobPollCount = 0;
  vi.mocked(apiFetch).mockImplementation((path, requestOpts) => {
    if (path === "/api/cincinnati/channels") {
      return Promise.resolve({ channels: [...channelList.channels] });
    }
    if (path === "/api/cincinnati/update" && requestOpts?.method === "POST") {
      return Promise.resolve({ channels: [...channelList.channels] });
    }
    if (path === "/api/cincinnati/refresh-job" && requestOpts?.method === "POST") {
      return Promise.resolve({ jobId: "job-cin-1" });
    }
    if (String(path) === "/api/jobs/job-cin-1") {
      jobPollCount += 1;
      return Promise.resolve({
        id: "job-cin-1",
        type: "cincinnati-refresh",
        status: jobStatus,
        message: jobMessage,
        output: jobStatus === "failed" ? "Error: upstream failed\n" : "ok\n",
        progress: 100
      });
    }
    if (String(path).startsWith("/api/cincinnati/patches?")) {
      const ch = patchChannelFromPath(path);
      return Promise.resolve({ versions: [`${ch}.1`, `${ch}.0`] });
    }
    if (path === "/api/cincinnati/patches/update") {
      const body = requestOpts?.body ? JSON.parse(requestOpts.body) : {};
      const ch = body.channel || "4.17";
      return Promise.resolve({ versions: [`${ch}.9`, `${ch}.8`] });
    }
    return Promise.resolve({});
  });
  return { getJobPollCount: () => jobPollCount };
}

describe("BlueprintStep Cincinnati", () => {
  beforeEach(() => {
    vi.mocked(apiFetch).mockReset();
  });
  afterEach(() => {
    cleanup();
  });

  function renderBlueprint(initialState, captureUpdates = null) {
    const Wrapper = () => {
      const [state, setState] = useState(initialState);
      const updateState = (patch) => {
        setState((prev) => {
          const next = { ...prev, ...patch };
          if (captureUpdates) {
            captureUpdates.push({ patch, state: next });
          }
          return next;
        });
      };
      return (
        <AppContext.Provider value={{ state, updateState, loading: false, startOver: vi.fn() }}>
          <BlueprintStep />
        </AppContext.Provider>
      );
    };
    return render(<Wrapper />);
  }

  function assertNo423InUpdates(updates, { allowNone = false } = {}) {
    if (!allowNone) expect(updates.length).toBeGreaterThan(0);
    const allValues = updates.flatMap(({ patch, state }) => {
      const fromPatch = [
        patch?.version?.selectedMinor,
        patch?.version?.selectedChannel,
        patch?.version?.selectedPatch,
        patch?.version?.selectedVersion,
        patch?.release?.channel,
        patch?.release?.selectedChannel,
        patch?.release?.patchVersion,
        patch?.release?.selectedVersion,
      ];
      const fromState = [
        state?.version?.selectedMinor,
        state?.version?.selectedChannel,
        state?.version?.selectedPatch,
        state?.version?.selectedVersion,
        state?.release?.channel,
        state?.release?.selectedChannel,
        state?.release?.patchVersion,
        state?.release?.selectedVersion,
      ];
      return [...fromPatch, ...fromState];
    });
    const contains423 = allValues.some((v) => {
      const str = String(v || "");
      return str === "4.23" || str.startsWith("4.23.") || str === "stable-4.23";
    });
    expect(contains423).toBe(false);
  }

  it("lists minor channels newest-first and defaults to newest on load", async () => {
    const channelList = { channels: ["4.20", "4.21", "4.22", "4.23"] };
    mockCincinnatiApis(channelList);

    const initial = {
      blueprint: { platform: "Bare Metal", arch: "x86_64", confirmed: false },
      release: { channel: null, patchVersion: null, confirmed: false, followLatestMinor: true },
      version: {},
      operators: { stale: false, selected: [], catalogs: {} }
    };
    const updates = [];
    renderBlueprint(initial, updates);

    const minorSelect = await waitFor(() => screen.getByLabelText(/Minor channel/i));
    await waitFor(() => {
      const opts = [...minorSelect.querySelectorAll("option")].map((o) => o.value).filter(Boolean);
      expect(opts).toEqual(["4.22", "4.21", "4.20"]);
    });
    expect(minorSelect.value).toBe("4.22");

    const patchSelect = screen.getByLabelText(/Patch version/i);
    await waitFor(() => {
      expect(patchSelect.value).toBe("4.22.1");
    });

    assertNo423InUpdates(updates);
  });

  it("Update keeps user-selected minor when followLatestMinor is false", async () => {
    const channelList = { channels: ["4.20", "4.21", "4.22", "4.23"] };
    mockCincinnatiApis(channelList);

    const initial = {
      blueprint: { platform: "Bare Metal", arch: "x86_64", confirmed: false },
      release: { channel: "4.20", patchVersion: "4.20.1", confirmed: false, followLatestMinor: false },
      version: {},
      operators: { stale: false, selected: [], catalogs: {} }
    };
    const updates = [];
    renderBlueprint(initial, updates);

    const minorSelect = await waitFor(() => screen.getByLabelText(/Minor channel/i));
    await waitFor(() => expect(minorSelect.value).toBe("4.20"));

    channelList.channels = ["4.20", "4.21", "4.22", "4.23"];
    fireEvent.click(screen.getByRole("button", { name: /^Update$/i }));

    await waitFor(() => {
      expect(minorSelect.value).toBe("4.20");
    });
    const patchSelect = screen.getByLabelText(/Patch version/i);
    await waitFor(() => expect(patchSelect.value).toBe("4.20.1"));

    // The user's 4.20.1 is pinned (followLatestMinor false), so mount and Update need not write at all.
    assertNo423InUpdates(updates, { allowNone: true });
  });

  it("Update advances to newest minor when followLatestMinor is true", async () => {
    const channelList = { channels: ["4.20", "4.21", "4.22", "4.23"] };
    mockCincinnatiApis(channelList);

    const initial = {
      blueprint: { platform: "Bare Metal", arch: "x86_64", confirmed: false },
      release: { channel: "4.20", patchVersion: null, confirmed: false, followLatestMinor: true },
      version: {},
      operators: { stale: false, selected: [], catalogs: {} }
    };
    const updates = [];
    renderBlueprint(initial, updates);

    const minorSelect = await waitFor(() => screen.getByLabelText(/Minor channel/i));
    await waitFor(() => expect(minorSelect.value).toBe("4.20"));

    channelList.channels = ["4.20", "4.21", "4.22", "4.23"];
    fireEvent.click(screen.getByRole("button", { name: /^Update$/i }));

    await waitFor(() => {
      expect(minorSelect.value).toBe("4.22");
    });
    const patchSelect = screen.getByLabelText(/Patch version/i);
    await waitFor(() => {
      expect(patchSelect.value).toBe("4.22.1");
    });

    assertNo423InUpdates(updates);
  });

  it("clears patches loading when patch fetch rejects", async () => {
    const channelList = { channels: ["4.17"] };
    vi.mocked(apiFetch).mockImplementation((path, requestOpts) => {
      if (path === "/api/cincinnati/channels") {
        return Promise.resolve({ channels: [...channelList.channels] });
      }
      if (path === "/api/cincinnati/update" && requestOpts?.method === "POST") {
        return Promise.resolve({ channels: [...channelList.channels] });
      }
      if (String(path).startsWith("/api/cincinnati/patches?")) {
        return Promise.reject(new Error("patches failed"));
      }
      return Promise.resolve({});
    });

    const initial = {
      blueprint: { platform: "Bare Metal", arch: "x86_64", confirmed: false },
      release: { channel: "4.17", patchVersion: null, confirmed: false, followLatestMinor: false },
      version: {},
      operators: { stale: false, selected: [], catalogs: {} }
    };
    renderBlueprint(initial);

    await waitFor(() => {
      expect(screen.queryByText(/Loading patches/i)).not.toBeInTheDocument();
    });
  });

  it("a failing initial channel fetch raises no unhandled rejection and keeps the selection", async () => {
    // The initial chain ended in `.finally` with no `.catch`, and `.finally`
    // re-raises. apiFetch rejects on a network failure and on any non-2xx, so
    // an unreachable backend produced an unhandled rejection on mount.
    // process, not window: measured in this jsdom setup, a `window`
    // "unhandledrejection" listener never fires, so a collector built on one
    // would pass whether or not the defect is present. The Node-level hook
    // does fire, and is what actually observes it.
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(String(reason?.message || reason));
    process.on("unhandledRejection", onUnhandled);

    vi.mocked(apiFetch).mockImplementation((path) => {
      if (path === "/api/cincinnati/channels") {
        return Promise.reject(new Error("Failed to fetch"));
      }
      return Promise.reject(new Error("Failed to fetch"));
    });

    const updates = [];
    const initial = {
      blueprint: { platform: "Bare Metal", arch: "x86_64", confirmed: false },
      release: { channel: "4.22", patchVersion: "4.22.16", confirmed: false, followLatestMinor: false },
      version: { selectedMinor: "4.22" },
      operators: { stale: false, selected: [], catalogs: {} }
    };

    try {
      renderBlueprint(initial, updates);

      // The loading flag is cleared in the `.finally`, so its disappearance is
      // the signal that the rejected chain has fully settled.
      await waitFor(() => {
        expect(screen.queryByText(/Loading channels/i)).not.toBeInTheDocument();
      });
      await act(async () => { await Promise.resolve(); });
      // An unhandled rejection is reported a turn after it is abandoned.
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(unhandled).toEqual([]);
      // And no fallback: a failed lookup must not clear or rewrite the
      // operator's existing release selection.
      const clearedChannel = updates.some((u) => u?.patch?.release && u.patch.release.channel === null);
      expect(clearedChannel).toBe(false);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("Update shows refresh error and sets highlightJobId when Cincinnati job fails", async () => {
    const channelList = { channels: ["4.17", "4.18"] };
    let capturedState = null;
    const Wrapper = () => {
      const [state, setState] = useState({
        ui: {},
        blueprint: { platform: "Bare Metal", arch: "x86_64", confirmed: false },
        release: { channel: "4.17", patchVersion: "4.17.1", confirmed: false, followLatestMinor: false },
        version: {},
        operators: { stale: false, selected: [], catalogs: {} }
      });
      const updateState = (patch) => {
        setState((prev) => {
          const next = { ...prev, ...patch };
          capturedState = next;
          return next;
        });
      };
      return (
        <AppContext.Provider value={{ state, updateState, loading: false, startOver: vi.fn() }}>
          <BlueprintStep />
        </AppContext.Provider>
      );
    };
    mockCincinnatiApis(channelList, { jobStatus: "failed", jobMessage: "upstream timeout" });
    render(<Wrapper />);

    await waitFor(() => screen.getByLabelText(/Minor channel/i));
    fireEvent.click(screen.getByRole("button", { name: /^Update$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/upstream timeout/i);
    });
    await waitFor(() => {
      expect(capturedState?.ui?.highlightJobId).toBe("job-cin-1");
    });
  });

  it("manual release Apply updates minor, patch, and patch list", async () => {
    // Supported minors only: an unsupported fixture minor (it was 4.17) is cleared by the channel load.
    const channelList = { channels: ["4.21", "4.20"] };
    mockCincinnatiApis(channelList);

    const initial = {
      blueprint: { platform: "Bare Metal", arch: "x86_64", confirmed: false },
      release: { channel: "4.21", patchVersion: "4.21.1", confirmed: false, followLatestMinor: false },
      version: {},
      operators: { stale: false, selected: [], catalogs: {} }
    };
    renderBlueprint(initial);

    await waitFor(() => screen.getByLabelText(/Minor channel/i));

    fireEvent.click(screen.getByText(/Advanced: set release manually/i));
    await screen.findByTestId("blueprint-manual-minor");
    await waitFor(() => expect(screen.getByTestId("blueprint-manual-minor")).toHaveValue("4.21"));
    await act(async () => {
      fireEvent.change(screen.getByTestId("blueprint-manual-minor"), { target: { value: "4.20" } });
      fireEvent.change(screen.getByTestId("blueprint-manual-patch"), { target: { value: "4.20.3" } });
    });
    expect(screen.getByTestId("blueprint-manual-minor")).toHaveValue("4.20");
    expect(screen.getByTestId("blueprint-manual-patch")).toHaveValue("4.20.3");
    fireEvent.click(screen.getByTestId("blueprint-manual-apply"));

    await waitFor(() => {
      const minorSelect = screen.getByLabelText(/Minor channel/i);
      const patchSelect = screen.getByLabelText(/Patch version/i);
      expect(minorSelect.value).toBe("4.20");
      expect(patchSelect.value).toBe("4.20.3");
    });
    const patchSelect = screen.getByLabelText(/Patch version/i);
    expect(patchSelect.querySelectorAll("option").length).toBeGreaterThanOrEqual(2);
  });

  it("changing minor channel from dropdown clears stale patch list for the prior channel", async () => {
    const channelList = { channels: ["4.17", "4.21"] };
    vi.mocked(apiFetch).mockImplementation((path, requestOpts) => {
      if (path === "/api/cincinnati/channels") {
        return Promise.resolve({ channels: [...channelList.channels] });
      }
      if (path === "/api/cincinnati/update" && requestOpts?.method === "POST") {
        return Promise.resolve({ channels: [...channelList.channels] });
      }
      if (path === "/api/cincinnati/refresh-job" && requestOpts?.method === "POST") {
        return Promise.resolve({ jobId: "job-cin-1" });
      }
      if (String(path) === "/api/jobs/job-cin-1") {
        return Promise.resolve({
          id: "job-cin-1",
          type: "cincinnati-refresh",
          status: "completed",
          message: "",
          output: "",
          progress: 100
        });
      }
      if (String(path).startsWith("/api/cincinnati/patches?")) {
        const ch = patchChannelFromPath(path);
        if (ch === "4.21") return Promise.resolve({ versions: ["4.21.3", "4.21.2"] });
        return Promise.resolve({ versions: [`${ch}.5`, `${ch}.4`] });
      }
      if (path === "/api/cincinnati/patches/update") {
        const body = requestOpts?.body ? JSON.parse(requestOpts.body) : {};
        const ch = body.channel || "4.17";
        return Promise.resolve({ versions: [`${ch}.9`, `${ch}.8`] });
      }
      return Promise.resolve({});
    });

    const initial = {
      blueprint: { platform: "Bare Metal", arch: "x86_64", confirmed: false },
      release: { channel: "4.17", patchVersion: "4.17.5", confirmed: false, followLatestMinor: false },
      version: {},
      operators: { stale: false, selected: [], catalogs: {} }
    };
    renderBlueprint(initial);

    await waitFor(() => expect(screen.getByLabelText(/Minor channel/i).value).toBe("4.17"));

    fireEvent.change(screen.getByLabelText(/Minor channel/i), { target: { value: "4.21" } });

    const patchSelect = screen.getByLabelText(/Patch version/i);
    await waitFor(() => {
      const opts = [...patchSelect.querySelectorAll("option")].map((o) => o.value).filter(Boolean);
      expect(opts.some((v) => v.startsWith("4.21"))).toBe(true);
      expect(opts.includes("4.17.5")).toBe(false);
    });
  });
});
