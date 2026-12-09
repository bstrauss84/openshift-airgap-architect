/**
 * Backlog item 16 (v2.4.0): POST /api/run/import refuses a run whose OpenShift release fields disagree.
 *
 * Before: a v3 file with version.selectedMinor 4.22 and a leftover version.selectedVersion (or release.patchVersion)
 * on 4.20 was accepted (HTTP 200) and persisted; the Install wizard then asked for 4.20 catalog data while 4.22 was
 * loaded and the app showed a permanent "Something went wrong".
 *
 * Now: 400 INCONSISTENT_RELEASE_FIELDS with an actionable message, nothing written (the complete previous state is
 * still served), and only release paths and version strings in the response. Valid v1, v2 and v3 imports and an
 * export → import round trip are unchanged; a v2 file is checked as written, so migration never silently picks one
 * of two releases.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { closeTestServer } from "./helpers/httpServerLifecycle.js";
import { findReleaseFieldConflicts } from "../../shared/releaseFieldConsistency.js";

const TEST_DATA_DIR = path.join(process.env.TMPDIR || "/tmp", `airgap-import-release-fields-${Date.now()}-${process.pid}`);
const SECRET = "SYNTHETIC-not-a-real-secret-7f3a";

let testServer = null;
let baseUrl = null;
let originalDataDir = null;
let originalNodeEnv = null;

function baseState() {
  return {
    blueprint: { arch: "x86_64", platform: "Bare Metal", clusterName: "item16-cluster", baseDomain: "example.com", confirmed: true },
    methodology: { method: "Agent-Based Installer" },
    credentials: { pullSecretPlaceholder: SECRET, sshPublicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI test" },
    platformConfig: {},
    globalStrategy: { networking: {} },
    hostInventory: { nodes: [], schemaVersion: 3 },
    operators: { selected: [] },
    trust: {},
    ui: { segmentedFlowV1: true }
  };
}

function v3Bundle(version, release) {
  return {
    schemaVersion: 2,
    state: {
      ...baseState(),
      version: { _schemaVersion: 3, locked: false, ...version },
      release: { confirmed: false, ...release }
    }
  };
}

function v2Bundle(release, version) {
  return { schemaVersion: 2, state: { ...baseState(), release: { confirmed: true, ...release }, version } };
}

async function postImport(bundle) {
  const response = await fetch(`${baseUrl}/api/run/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bundle)
  });
  return { status: response.status, body: await response.json() };
}

async function getState() {
  return (await fetch(`${baseUrl}/api/state`)).json();
}

const GOOD_421 = () => v3Bundle(
  { selectedMinor: "4.21", selectedPatch: "4.21.5", selectedChannel: "stable-4.21" },
  { channel: "4.21", patchVersion: "4.21.5" }
);

describe("POST /api/run/import: OpenShift release fields must agree (item 16)", () => {
  before(async () => {
    originalDataDir = process.env.DATA_DIR;
    originalNodeEnv = process.env.NODE_ENV;
    process.env.DATA_DIR = TEST_DATA_DIR;
    process.env.NODE_ENV = "test";
    fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
    const { app } = await import("../src/index.js");
    const { createTestServer } = await import("./helpers/httpServerLifecycle.js");
    const result = await createTestServer(app);
    testServer = result.server;
    baseUrl = result.baseUrl;
  });

  after(async () => {
    await closeTestServer(testServer);
    process.env.DATA_DIR = originalDataDir || "";
    process.env.NODE_ENV = originalNodeEnv || "";
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  });

  const REFUSED = [
    ["v3: selectedVersion on another minor (the reported crash)",
      v3Bundle({ selectedMinor: "4.22", selectedPatch: "4.22.3", selectedChannel: "stable-4.22", selectedVersion: "4.20.46" }, { channel: "4.22", patchVersion: "4.22.3" })],
    ["v3: release.patchVersion on another minor",
      v3Bundle({ selectedMinor: "4.22", selectedPatch: null, selectedChannel: "stable-4.22" }, { channel: "4.22", patchVersion: "4.20.46" })],
    ["v3: selectedPatch outside selectedMinor",
      v3Bundle({ selectedMinor: "4.22", selectedPatch: "4.21.5", selectedChannel: "stable-4.22" }, {})],
    ["v3: selectedChannel on another minor",
      v3Bundle({ selectedMinor: "4.22", selectedPatch: "4.22.3", selectedChannel: "stable-4.21" }, {})],
    ["v3: release.channel on another minor",
      v3Bundle({ selectedMinor: "4.22", selectedPatch: "4.22.3" }, { channel: "4.20" })],
    ["v3: two patches of the same minor",
      v3Bundle({ selectedMinor: "4.22", selectedPatch: "4.22.3", selectedVersion: "4.22.1" }, {})],
    ["v3: a patch field that is not a version",
      v3Bundle({ selectedMinor: "4.22", selectedPatch: "latest" }, {})],
    ["v2: release.channel and version.selectedVersion disagree (migration would keep one silently)",
      v2Bundle({ channel: "4.21", patchVersion: "4.21.5" }, { selectedChannel: "stable-4.21", selectedVersion: "4.22.3" })],
    ["v1: patch outside the channel",
      { schemaVersion: 1, state: { ...baseState(), release: { channel: "4.20", patchVersion: "4.21.5", confirmed: false } } }]
  ];

  for (const [name, bundle] of REFUSED) {
    test(`refuses ${name}; nothing written; only release fields reported`, async () => {
      const seeded = await postImport(GOOD_421());
      assert.equal(seeded.status, 200);
      await fetch(`${baseUrl}/api/state`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blueprint: { clusterName: "previous-run-marker" } })
      });
      const before = await getState();

      const result = await postImport(bundle);
      assert.equal(result.status, 400);
      assert.equal(result.body.code, "INCONSISTENT_RELEASE_FIELDS");
      assert.match(result.body.error, /names more than one OpenShift release/);
      assert.match(result.body.error, /Nothing was imported and your current run is unchanged/);
      assert.ok(Array.isArray(result.body.fields) && result.body.fields.length > 0);
      for (const f of result.body.fields) {
        assert.match(f.path, /^(version|release)\.(selectedMinor|selectedPatch|selectedChannel|selectedVersion|channel|patchVersion)$/);
        assert.deepEqual(Object.keys(f).sort(), ["path", "value"]);
      }
      const raw = JSON.stringify(result.body);
      assert.ok(!raw.includes(SECRET), "no credentials in the error response");
      assert.ok(!raw.includes("item16-cluster"), "no other imported state in the error response");

      assert.deepEqual(await getState(), before, "the complete previous state is unchanged");
    });
  }

  const ACCEPTED = [
    ["current v3 file", GOOD_421()],
    ["v3 with no release selected", v3Bundle({ selectedMinor: null, selectedPatch: null, selectedChannel: null }, { channel: null, patchVersion: null })],
    ["v3 with a minor but no patch yet", v3Bundle({ selectedMinor: "4.22", selectedPatch: null, selectedChannel: "stable-4.22", selectedVersion: null }, { channel: "4.22", patchVersion: null })],
    ["v3 with a matching legacy selectedVersion", v3Bundle({ selectedMinor: "4.20", selectedPatch: "4.20.0", selectedChannel: "stable-4.20", selectedVersion: "4.20.0" }, { channel: "4.20", patchVersion: "4.20.0" })],
    ["v2 file", v2Bundle({ channel: "4.20", patchVersion: "4.20.8" }, { selectedChannel: "stable-4.20", selectedVersion: "4.20.8" })],
    ["v1 file", { schemaVersion: 1, state: { ...baseState(), release: { channel: "stable-4.21", patchVersion: "4.21.5", confirmed: false } } }]
  ];

  for (const [name, bundle] of ACCEPTED) {
    test(`accepts ${name}, and the persisted state is consistent`, async () => {
      const result = await postImport(bundle);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const persisted = await getState();
      assert.equal(findReleaseFieldConflicts(persisted).ok, true, JSON.stringify(findReleaseFieldConflicts(persisted).fields));
    });
  }

  test("the selected patch is kept exactly (no different patch chosen)", async () => {
    const result = await postImport(v3Bundle({ selectedMinor: "4.20", selectedPatch: "4.20.0", selectedChannel: "stable-4.20" }, { channel: "4.20", patchVersion: "4.20.0" }));
    assert.equal(result.status, 200);
    const persisted = await getState();
    assert.equal(persisted.version.selectedMinor, "4.20");
    assert.equal(persisted.version.selectedPatch, "4.20.0");
  });

  test("export → import round trip is accepted", async () => {
    assert.equal((await postImport(GOOD_421())).status, 200);
    const exported = await (await fetch(`${baseUrl}/api/run/export`)).json();
    const result = await postImport({ schemaVersion: exported.schemaVersion || 2, state: exported.state });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal((await getState()).version.selectedPatch, "4.21.5");
  });

  test("an unsupported minor in consistent fields still gets 422 UNSUPPORTED_VERSION", async () => {
    const result = await postImport(v3Bundle({ selectedMinor: "4.23", selectedPatch: "4.23.1", selectedChannel: "stable-4.23" }, { channel: "4.23", patchVersion: "4.23.1" }));
    assert.equal(result.status, 422);
    assert.equal(result.body.code, "UNSUPPORTED_VERSION");
  });
});

describe("findReleaseFieldConflicts", () => {
  test("ignores absent, null, empty and \"null\" values", () => {
    const r = findReleaseFieldConflicts({ version: { selectedMinor: "4.21", selectedPatch: "", selectedVersion: "null" }, release: { channel: null } });
    assert.equal(r.ok, true);
    assert.deepEqual(r.minors, ["4.21"]);
  });
  test("accepts channel prefixes and a v-prefixed patch", () => {
    assert.equal(findReleaseFieldConflicts({ version: { selectedChannel: "eus-4.22", selectedPatch: "v4.22.3" }, release: { channel: "stable-4.22" } }).ok, true);
  });
  test("handles an empty or missing state", () => {
    assert.equal(findReleaseFieldConflicts(undefined).ok, true);
    assert.equal(findReleaseFieldConflicts({}).ok, true);
  });
  test("reports unreadable values", () => {
    const r = findReleaseFieldConflicts({ version: { selectedMinor: "four" } });
    assert.equal(r.ok, false);
    assert.deepEqual(r.unreadable, ["version.selectedMinor"]);
  });
});
