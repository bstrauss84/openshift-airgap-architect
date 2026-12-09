/**
 * Install Operators: a read-only line names the credential source the next scan will use, and the scan request
 * itself is unchanged for every source (v2.4.0 U5c-0, owner decision 3).
 *
 * Install keeps its own credential handling: an Operators paste, else the Blueprint pull secret when "Retain" is
 * ticked, else the Identity & Access pull secret, else nothing in the request, so the server uses its
 * REGISTRY_AUTH_FILE. The new line is derived from that same precedence (one shared resolver) and never shows a
 * secret. The request-body expectations below are the bodies the pre-U5c code sent, written out literally.
 *
 * F-2: the server's mounted Red Hat pull secret (`GET /api/secrets/rh-pull-secret`, used by Run oc-mirror's
 * "mounted" option) is NOT an Install scan credential; only REGISTRY_AUTH_FILE (`GET /api/operators/credentials`)
 * is. The line and the help text say so, and a mounted secret alone does not enable scanning.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup, screen, fireEvent } from "@testing-library/react";
import React from "react";

import { makeStoreMock } from "./helpers/store-harness.jsx";

const handle = vi.hoisted(() => ({ initialState: null }));
vi.mock("../src/store.jsx", async (importOriginal) => makeStoreMock(await importOriginal(), handle));
vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const { AppProvider } = await import("../src/store.jsx");
const { default: OperatorsStep } = await import("../src/steps/OperatorsStep.jsx");
const { apiFetch } = await import("../src/api.js");
const { resolveInstallScanCredential } = await import("../src/shared/installScanCredential.js");

const MINOR = "4.22";
const S = (tag) => `{"auths":{"registry.redhat.io":{"auth":"${tag}"}}}`;
const PASTED = S("UEFTVEVELXN5bnRoZXRpYw==");
const BLUEPRINT = S("QkxVRVBSSU5ULXN5bnRoZXRpYw==");
const IDENTITY = S("SURFTlRJVFktc3ludGhldGlj");
const ALL_SECRETS = [PASTED, BLUEPRINT, IDENTITY];

function state({ blueprint = {}, credentials = {} } = {}) {
  return {
    _schemaVersion: 3,
    version: { _schemaVersion: 3, selectedMinor: MINOR, selectedPatch: `${MINOR}.16`, selectedChannel: `stable-${MINOR}`, locked: true, confirmedByUser: true },
    release: { channel: MINOR, patchVersion: `${MINOR}.16`, confirmed: true },
    blueprint: { platform: "Bare Metal", arch: "x86_64", clusterName: "c", baseDomain: "example.com", confirmed: true, ...blueprint },
    methodology: { method: "Agent-Based Installer" },
    credentials,
    // Results are present so the mount-time auto-scan never fires: the only scan request is the button's.
    operators: { selected: [], scenarios: {}, pendingScenarios: {}, scenarioAdded: {}, catalogs: { redhat: [{ id: "op-1", name: "cluster-logging", defaultChannel: "stable" }], certified: [], community: [] }, version: MINOR, scanJobs: {}, stale: false, fastMode: false },
    imagesetConfig: {},
    reviewFlags: {},
    ui: { visitedSteps: { operators: true }, activeStepId: "operators" },
  };
}

let posts;
function wire({ registryAuth = false, mounted = false } = {}) {
  posts = [];
  apiFetch.mockImplementation((path, opts = {}) => {
    if (path === "/api/operators/scan") { posts.push(JSON.parse(opts.body)); return Promise.resolve({ jobs: { redhat: "j1", certified: "j2", community: "j3" } }); }
    if (path.startsWith("/api/operators/credentials")) return Promise.resolve({ available: registryAuth });
    if (path.startsWith("/api/secrets/rh-pull-secret")) return Promise.resolve({ available: mounted });
    if (path.startsWith("/api/jobs/")) return Promise.resolve({ id: path.split("/").pop(), status: "running", progress: 5 });
    if (path.startsWith("/api/operators/status")) return Promise.resolve({ redhat: [], certified: [], community: [] });
    return Promise.resolve({});
  });
}
async function flush(rounds = 20) {
  for (let i = 0; i < rounds; i++) {
    // eslint-disable-next-line no-await-in-loop
    await act(async () => { await Promise.resolve(); });
  }
}
async function mountOpen(initial, apiOpts) {
  wire(apiOpts);
  handle.initialState = initial;
  render(<AppProvider><OperatorsStep /></AppProvider>);
  await flush();
  for (const name of ["Expand Operator Catalog Selection", "Expand Discovery options"]) {
    const b = screen.queryByRole("button", { name });
    if (b) fireEvent.click(b);
  }
}
const sourceLine = () => screen.getByTestId("install-scan-credential-source").textContent;
const scanButton = () => screen.getByRole("button", { name: /^(Scan catalogs|Rescan catalogs)$/ });
function paste(value) {
  const field = screen.getByLabelText("Red Hat pull secret JSON for operator discovery");
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

const CASES = [
  {
    name: "an Operators paste wins over every other source",
    initial: state({ blueprint: { blueprintRetainPullSecret: true, blueprintPullSecretEphemeral: BLUEPRINT }, credentials: { pullSecretPlaceholder: IDENTITY } }),
    api: { registryAuth: true },
    paste: PASTED,
    line: /the pull secret entered on this page/,
    body: { pullSecret: PASTED },
  },
  {
    name: "Blueprint pull secret with Retain ticked comes next",
    initial: state({ blueprint: { blueprintRetainPullSecret: true, blueprintPullSecretEphemeral: BLUEPRINT }, credentials: { pullSecretPlaceholder: IDENTITY } }),
    api: { registryAuth: true },
    line: /the pull secret retained from Blueprint/,
    body: { pullSecret: BLUEPRINT },
  },
  {
    name: "a Blueprint pull secret without Retain is not used; Identity & Access is",
    initial: state({ blueprint: { blueprintRetainPullSecret: false, blueprintPullSecretEphemeral: BLUEPRINT }, credentials: { pullSecretPlaceholder: IDENTITY } }),
    api: { registryAuth: true },
    line: /the installation pull secret from Identity & Access/,
    body: { pullSecret: IDENTITY },
  },
  {
    name: "Identity & Access alone",
    initial: state({ credentials: { pullSecretPlaceholder: IDENTITY } }),
    api: {},
    line: /the installation pull secret from Identity & Access/,
    body: { pullSecret: IDENTITY },
  },
  {
    name: "the empty Identity & Access placeholder is ignored: the server's REGISTRY_AUTH_FILE is used",
    initial: state({ credentials: { pullSecretPlaceholder: "{\"auths\":{}}" } }),
    api: { registryAuth: true, mounted: true },
    line: /the server's registry auth file \(REGISTRY_AUTH_FILE\)/,
    body: {},
  },
  {
    name: "REGISTRY_AUTH_FILE alone: the request carries no secret",
    initial: state(),
    api: { registryAuth: true },
    line: /the server's registry auth file \(REGISTRY_AUTH_FILE\)/,
    body: {},
  },
];

describe("Install scan credential source", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  for (const c of CASES) {
    it(`${c.name}: the line names it and the request body is unchanged`, async () => {
      await mountOpen(c.initial, c.api);
      if (c.paste) paste(c.paste);
      expect(sourceLine()).toMatch(c.line);
      for (const secret of ALL_SECRETS) expect(sourceLine()).not.toContain(secret);
      fireEvent.click(scanButton());
      await flush();
      expect(posts).toEqual([c.body]);
      // Install never names a Mirroring credential source or catalog minor.
      expect(posts[0]).not.toHaveProperty("rhAuthSource");
      expect(posts[0]).not.toHaveProperty("catalogMinor");
    });
  }

  it("F-2: a mounted pull secret alone is not a scan credential — the line says nothing is available and Scan stays disabled", async () => {
    await mountOpen(state(), { registryAuth: false, mounted: true });
    expect(sourceLine()).toMatch(/No credential is available for scanning/);
    expect(sourceLine()).toMatch(/mounted pull secret.*Run oc-mirror.*not used for catalog scans/);
    expect(scanButton()).toBeDisabled();
    expect(posts).toEqual([]);
  });

  it("no source at all: disabled, with what to do", async () => {
    await mountOpen(state(), {});
    expect(sourceLine()).toMatch(/No credential is available for scanning/);
    expect(scanButton()).toBeDisabled();
  });

  it("the line follows the paste immediately (it is derived, not stored)", async () => {
    await mountOpen(state({ credentials: { pullSecretPlaceholder: IDENTITY } }), {});
    expect(sourceLine()).toMatch(/Identity & Access/);
    paste(PASTED);
    expect(sourceLine()).toMatch(/entered on this page/);
  });

  it("labels: 'Scan catalogs' with nothing cached, 'Rescan catalogs' with results; timing lives in the supporting text", async () => {
    const empty = state({ credentials: { pullSecretPlaceholder: IDENTITY } });
    empty.operators.catalogs = { redhat: [], certified: [], community: [] };
    await mountOpen(empty, {});
    expect(screen.getByRole("button", { name: "Scan catalogs" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /5-10 min/ })).toBeNull();
    expect(screen.getByText(/usually takes 5–10 minutes/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Prefetch catalogs" })).toBeTruthy();
    cleanup();
    await mountOpen(state({ credentials: { pullSecretPlaceholder: IDENTITY } }), {});
    expect(screen.getByRole("button", { name: "Rescan catalogs" })).toBeEnabled();
  });
});

describe("resolveInstallScanCredential (the one precedence both the request and the line use)", () => {
  const legacySecret = ({ pastedSecret, blueprint, credentials }) => {
    // The pre-U5c startScan expression, verbatim.
    const hasBlueprintRetainedSecret = Boolean(blueprint?.blueprintRetainPullSecret && blueprint?.blueprintPullSecretEphemeral?.trim());
    const hasRetainedPullSecret = Boolean(credentials?.pullSecretPlaceholder && credentials.pullSecretPlaceholder.trim() && credentials.pullSecretPlaceholder !== "{\"auths\":{}}");
    return pastedSecret || (hasBlueprintRetainedSecret ? blueprint?.blueprintPullSecretEphemeral : "") || (hasRetainedPullSecret ? credentials?.pullSecretPlaceholder : "");
  };
  const pastes = ["", "  ", PASTED];
  const blueprints = [undefined, {}, { blueprintRetainPullSecret: true, blueprintPullSecretEphemeral: "  " }, { blueprintRetainPullSecret: false, blueprintPullSecretEphemeral: BLUEPRINT }, { blueprintRetainPullSecret: true, blueprintPullSecretEphemeral: BLUEPRINT }];
  const creds = [undefined, {}, { pullSecretPlaceholder: "" }, { pullSecretPlaceholder: "   " }, { pullSecretPlaceholder: "{\"auths\":{}}" }, { pullSecretPlaceholder: IDENTITY }];

  it("sends exactly what the pre-U5c expression sent, for every combination", () => {
    let n = 0;
    for (const pastedSecret of pastes) for (const blueprint of blueprints) for (const credentials of creds) for (const registryAuthAvailable of [false, true]) {
      const r = resolveInstallScanCredential({ pastedSecret, blueprint, credentials, registryAuthAvailable });
      expect(r.secret).toBe(legacySecret({ pastedSecret, blueprint, credentials }));
      expect(r.source === "none").toBe(!(registryAuthAvailable || pastedSecret || r.secret));
      n++;
    }
    expect(n).toBe(180);
  });
});
