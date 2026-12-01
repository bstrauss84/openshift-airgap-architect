# API Reference

This document provides comprehensive documentation for all backend API endpoints in the OpenShift Airgap Architect application.

**Base URL:** `http://localhost:4000/api` (configurable via `VITE_API_BASE`)

**Authentication:** Mode-dependent — **required** in the OpenShift deployment,
**absent** in local Compose. See [Security Model](#security-model). Set by
`OAA_AUTH_MODE`; the backend refuses to start in an unsafe combination.

**Content-Type:** All requests and responses use `application/json` unless otherwise specified

---

## Table of Contents

- [Health & Status](#health--status)
- [State Management](#state-management)
- [Cincinnati (Release Channels)](#cincinnati-release-channels)
- [Operator Catalog](#operator-catalog)
- [oc-mirror Integration](#oc-mirror-integration)
- [Asset Generation](#asset-generation)
- [Bundle Export](#bundle-export)
- [Job Management](#job-management)
- [SSH Key Generation](#ssh-key-generation)
- [AWS Integration](#aws-integration)
- [Documentation Cache](#documentation-cache)
- [Feedback System](#feedback-system)
- [System Utilities](#system-utilities)
- [Security Model](#security-model)
- [Error Responses](#error-responses)
- [Rate Limiting](#rate-limiting)

---

## Health & Status

### `GET /api/health`

Health check endpoint for liveness probes.

**Response:**
```json
{
  "ok": true
}
```

**Status Codes:**
- `200 OK` - Service is running

---

### `GET /api/ready`

Readiness check endpoint. Validates critical dependencies.

**Response:**
```json
{
  "ready": true,
  "authAvailable": true,
  "dataDir": "/data",
  "dataDirWritable": true
}
```

**Fields:**
- `ready` (boolean) - Overall readiness status
- `authAvailable` (boolean) - Whether pull secret is available
- `dataDir` (string) - Configured data directory path
- `dataDirWritable` (boolean) - Whether data directory is writable

**Status Codes:**
- `200 OK` - Service is ready
- `503 Service Unavailable` - Service is not ready (returns same JSON with `ready: false`)

---

### `GET /api/build-info`

Returns build metadata for UI display (Tools → About).

**Response:**
```json
{
  "version": "2.1.0",
  "gitSha": "a1b2c3d4e5f6",
  "buildTime": "2026-05-01T12:00:00Z",
  "repo": "bstrauss84/openshift-airgap-architect",
  "branch": "main"
}
```

`version` comes from `package.json` and is always present. `gitSha` and
`buildTime` are `"unknown"` when not supplied. `branch` is the configured
`APP_BRANCH` (documentation links), **not** the branch the build came from; the UI
does not display it as build provenance.

**Environment Variables:**
- `APP_GIT_SHA`
- `APP_BUILD_TIME`
- `APP_REPO`
- `APP_BRANCH`

---

### `GET /api/update-info`

Compares the **installed application version** (`backend/package.json`) with the
newest **published, stable GitHub Release** of `APP_REPO`
(`GET https://api.github.com/repos/:repo/releases`). The Git SHA and the branch are
**not** consulted, so an unknown `APP_GIT_SHA` (the Compose default) does not
disable update detection.

**Query Parameters:** none.

**Response:**
```json
{
  "enabled": true,
  "installedVersion": "2.1.0",
  "currentSha": "unknown",
  "latestSha": null,
  "isOutdated": true,
  "updateStatus": "published-supported-update",
  "urgent": true,
  "releaseIdentity": {
    "verified": true,
    "source": "github-releases-api",
    "repo": "bstrauss84/openshift-airgap-architect",
    "latest": {
      "version": "2.2.0",
      "tag": "v2.2.0",
      "name": "OpenShift Airgap Architect 2.2.0",
      "url": "https://github.com/bstrauss84/openshift-airgap-architect/releases/tag/v2.2.0",
      "publishedAt": "2026-11-01T00:00:00Z"
    }
  },
  "checkedAt": "2026-10-21T12:00:00.000Z",
  "error": null,
  "repo": "bstrauss84/openshift-airgap-architect"
}
```

**Fields:**
- `updateStatus` — the authoritative state, defined in `shared/updateStatus.js`:
  - `disabled` — `CHECK_UPDATES=false|0`; no request is made.
  - `unknown` — the installed version is missing or not a stable `X.Y.Z`; no request is made.
  - `offline` — the lookup produced no trustworthy answer: timeout, network error,
    non-OK response, rate limit, malformed payload, or release metadata naming a
    repository other than `APP_REPO`. No conclusion is drawn either way.
  - `up-to-date` — no eligible published release is newer than the installed version
    (including when the installed version is newer than every release: no downgrade prompt).
  - `published-supported-update` — an eligible release is semantically newer.
- `urgent` — true only for `published-supported-update`. Clients must use this or
  `updateStatus` to decide whether to prompt the operator.
- `releaseIdentity` — present when the lookup completed. `latest` is the
  highest-versioned eligible release, or `null` when none exists. A release is
  eligible only if it is not a draft, not a prerelease, has a stable
  `MAJOR.MINOR.PATCH` tag (optional `v`), a valid `published_at`, and API/HTML URLs
  under `APP_REPO`.
- `installedVersion` — the version being compared.
- `currentSha` — optional provenance only; plays no part in the decision.
- `isOutdated` — legacy; now equal to `urgent`. `latestSha` — legacy; always `null`.

**Trust boundary:** "verified" means the metadata came from the GitHub REST API
over HTTPS for the configured repository and passed the eligibility checks above.
No release signature or artifact checksum is verified.

**Status Codes:**
- `200 OK` — check completed, including when it failed (see `error` / `updateStatus: "offline"`)

**Notes:**
- `CHECK_UPDATES` is enabled by default; `false`/`0` disables it.
- Caches success for 6 hours, failure for 15 minutes. Uses the backend's
  `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY` handling and a 2 second timeout.
- Prereleases are never offered. See [UPDATING.md](UPDATING.md).

---

## State Management

The application state is a single JSON object stored in SQLite, tracking wizard progress and configuration.

### `GET /api/state`

Retrieves current application state.

**Response:**
```json
{
  "blueprint": { ... },
  "methodology": { ... },
  "globalStrategy": { ... },
  "hostInventory": { ... },
  "credentials": { ... },
  "trust": { ... },
  "platformConfig": { ... },
  "exportOptions": { ... },
  "version": { ... },
  "ocMirrorConfig": { ... }
}
```

**Status Codes:**
- `200 OK` - Returns state object (may be empty `{}` on first load)

---

### `POST /api/state`

Updates application state (partial updates supported).

**Request Body:**
```json
{
  "blueprint": {
    "platform": "Bare Metal",
    "baseDomain": "example.com"
  },
  "methodology": {
    "method": "Agent-Based Installer"
  }
}
```

**Response:**
```json
{
  "blueprint": {
    "platform": "Bare Metal",
    "baseDomain": "example.com"
  },
  "methodology": {
    "method": "Agent-Based Installer"
  }
  // ... merged with existing state
}
```

**Behavior:**
- Deep merges incoming changes with existing state
- Returns the full merged state
- Persists to SQLite immediately

**Status Codes:**
- `200 OK` - State updated successfully

---

### `POST /api/start-over`

Clears all application state and jobs.

**Response:**
```json
{
  "ok": true,
  "jobsDeleted": 5,
  "tmpFilesCleaned": true
}
```

**Side Effects:**
- Deletes all rows from `run_state` table (SQLite)
- Deletes all jobs from `jobs` table
- Cleans temporary files in `${DATA_DIR}/tmp`

**Status Codes:**
- `200 OK` - State cleared successfully

---

### `GET /api/run/export`

Exports current state as JSON download.

**Response:**
- `Content-Type: application/json`
- `Content-Disposition: attachment; filename="airgap-architect-run-YYYYMMDD-HHMMSS.json"`
- Body: Current state JSON

**Example:**
```json
{
  "blueprint": { ... },
  "methodology": { ... },
  // ... full state
}
```

**Status Codes:**
- `200 OK` - Export successful

---

### `POST /api/run/import`

Imports state from JSON file.

**Request Body:**
```json
{
  "blueprint": { ... },
  "methodology": { ... }
  // ... state to import
}
```

**Response:**
```json
{
  "blueprint": { ... },
  "methodology": { ... }
  // ... imported state
}
```

**Behavior:**
- Replaces entire state with imported data
- Returns the new state

**Status Codes:**
- `200 OK` - Import successful
- `400 Bad Request` - Invalid JSON format

---

### `POST /api/run/duplicate`

Creates a copy of current run state with new ID.

**Response:**
```json
{
  "ok": true
}
```

**Behavior:**
- Clears ephemeral fields (job IDs, operator scan results)
- Resets wizard completion state
- Preserves configuration (blueprint, networking, hosts, etc.)

**Status Codes:**
- `200 OK` - Duplicate created

---

## Cincinnati (Release Channels)

Cincinnati integration provides OpenShift release channel and patch version data from GitHub.

### `GET /api/cincinnati/channels`

Returns available OpenShift release channels.

**Query Parameters:**
- `force` (boolean, optional) - Bypass cache and fetch fresh data

**Response:**
```json
{
  "channels": ["4.17", "4.18", "4.19", "4.20"],
  "error": null
}
```

**Status Codes:**
- `200 OK` - Returns channels (may include error field if fetch failed)

**Notes:**
- Data cached for 1 hour
- `MOCK_MODE=true` uses bundled `mock-data/channels.json`
- Fetches from `github.com/openshift/cincinnati-graph-data`

---

### `POST /api/cincinnati/update`

Triggers asynchronous refresh of Cincinnati channels.

**Response:**
```json
{
  "jobId": "abc123xyz",
  "status": "queued"
}
```

**Status Codes:**
- `200 OK` - Refresh job created

**Polling:**
- Use `GET /api/jobs/:id` to check job status
- Job completes when `status === "completed"`
- On completion, call `GET /api/cincinnati/channels` for fresh data

---

### `GET /api/cincinnati/patches`

Returns patch versions for a specific channel.

**Query Parameters:**
- `channel` (string, required) - Release channel (e.g., "4.20")
- `force` (boolean, optional) - Bypass cache

**Response:**
```json
{
  "versions": ["4.20.0", "4.20.1", "4.20.2"],
  "error": null
}
```

**Status Codes:**
- `200 OK` - Returns versions
- `400 Bad Request` - Missing `channel` parameter

**Notes:**
- Data cached for 1 hour per channel
- Automatically filters versions matching the channel prefix
- Sorted descending (newest first)

---

### `POST /api/cincinnati/patches/update`

Triggers asynchronous refresh of patch versions for a channel.

**Request Body:**
```json
{
  "channel": "4.20"
}
```

**Response:**
```json
{
  "jobId": "def456uvw",
  "status": "queued"
}
```

**Status Codes:**
- `200 OK` - Refresh job created
- `400 Bad Request` - Missing channel

---

### `POST /api/cincinnati/refresh-job`

Creates a background job to refresh Cincinnati data.

**Response:**
```json
{
  "jobId": "ghi789rst"
}
```

**Status Codes:**
- `200 OK` - Job created

---

## Operator Catalog

Operator catalog scanning downloads each catalog over TLS verified by the backend (registry credentials are used for that download only) and lists the local, digest-pinned copy with `oc-mirror list operators`.

### `GET /api/operators/credentials`

Checks if operator scan credentials are available.

**Response:**
```json
{
  "available": true,
  "source": "environment"
}
```

**Fields:**
- `available` (boolean) - Whether pull secret is configured
- `source` (string) - Where credentials were found (`"environment"`, `"file"`, `"state"`, `"none"`)

**Status Codes:**
- `200 OK`

---

### `POST /api/operators/confirm`

Confirms that user wants to proceed with operator scan despite missing credentials.

**Response:**
```json
{
  "confirmed": true
}
```

**Status Codes:**
- `200 OK`

**Notes:**
- No actual state change; frontend uses this to track user acknowledgment
- Scan will use wizard-provided pull secret if available

---

### `POST /api/operators/scan`

Initiates operator catalog scan (synchronous for now, may become async).

**Request Body:**
```json
{
  "pullSecret": "{\"auths\":{...}}",
  "catalog": "registry.redhat.io/redhat/redhat-operator-index:v4.20"
}
```

**Response:**
```json
{
  "operators": [
    {
      "name": "advanced-cluster-management",
      "displayName": "Advanced Cluster Management",
      "defaultChannel": "release-2.11"
    }
  ],
  "catalog": "registry.redhat.io/redhat/redhat-operator-index:v4.20",
  "scannedAt": 1714569600000
}
```

**Status Codes:**
- `200 OK` - Scan completed successfully
- `400 Bad Request` - Missing pull secret in MOCK_MODE
- `500 Internal Server Error` - Scan failed

**Notes:**
- Downloads `<catalog>` over verified TLS, then runs `oc-mirror list operators` against the digest-pinned local copy (no credentials passed to oc-mirror)
- Requires pull secret with `registry.redhat.io` auth
- `MOCK_MODE=true` bypasses actual scan, returns mock data

---

### `POST /api/operators/prefetch`

Pre-fetches operator catalog data in background (future async implementation).

**Request Body:**
```json
{
  "catalog": "registry.redhat.io/redhat/redhat-operator-index:v4.20"
}
```

**Response:**
```json
{
  "jobId": "jkl012mno",
  "status": "queued"
}
```

**Status Codes:**
- `200 OK` - Prefetch job created

---

### `GET /api/operators/status`

Returns status of last operator scan.

**Response:**
```json
{
  "scanning": false,
  "lastScan": {
    "catalog": "registry.redhat.io/redhat/redhat-operator-index:v4.20",
    "scannedAt": 1714569600000,
    "operatorCount": 247
  }
}
```

**Status Codes:**
- `200 OK`

---

## oc-mirror Integration

oc-mirror operations for mirroring OpenShift releases and operator catalogs.

### `POST /api/ocmirror/preflight`

Validates oc-mirror configuration before execution.

**Request Body:**
```json
{
  "imageSetConfig": "...",  // YAML content
  "pullSecret": "{\"auths\":{...}}",
  "mirrorRegistryUrl": "mirror.example.com:5000"
}
```

**Response:**
```json
{
  "valid": true,
  "errors": [],
  "warnings": ["Destination registry not reachable (expected in disconnected workflow)"]
}
```

**Validation Checks:**
- ImageSetConfig YAML syntax
- Required fields presence
- Source registry reachability (if not MOCK_MODE)
- Mirror registry format (warning only for unreachable)

**Status Codes:**
- `200 OK` - Validation completed (check `valid` field)
- `400 Bad Request` - Missing required fields

---

### `POST /api/ocmirror/run`

Executes oc-mirror to create a mirror archive.

**Request Body:**
```json
{
  "imageSetConfig": "...",  // YAML content
  "pullSecret": "{\"auths\":{...}}",
  "mirrorRegistryUrl": "mirror.example.com:5000",
  "skipMetadata": false,
  "skipCleanup": false
}
```

**Response:**
```json
{
  "jobId": "pqr345stu",
  "status": "running",
  "message": "oc-mirror started"
}
```

**Status Codes:**
- `200 OK` - Job created and started
- `400 Bad Request` - Invalid configuration
- `500 Internal Server Error` - Failed to start oc-mirror

**Job Streaming:**
- Use `GET /api/jobs/:id/stream` to watch real-time output
- oc-mirror output is streamed to `${DATA_DIR}/jobs/${jobId}/output.log`

**Notes:**
- Creates temporary auth file with pull secret (mode 0o600)
- Runs `oc-mirror --config /tmp/isc.yaml file://output`
- On completion, archives are in `${DATA_DIR}/jobs/${jobId}/`

---

## Upgrade workflow (v2.3.0)

Full contract: [`docs/UPGRADE_WORKFLOW.md`](UPGRADE_WORKFLOW.md) (Part B). All routes use the standard access control;
bodies are strict (unknown fields are refused). Nothing here contacts a cluster.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/upgrade` | Plans (with route status, stage views, graph freshness), supported minors, high-side flag. Each stage view carries `operatorSelection` (`entries[]` with `status` `available` · `channel-unconfirmed` · `catalog-default` · `package-missing` · `channel-missing` · `range-empty` · `catalog-unknown`, `excluded[]`, `blocking`) — the effective selection every generated file uses — and `operatorsSelected` counts it. A received plan's stage views carry `receivedContent` (`source: "received-transfer"`, `release`, `operators[]` with channels, `additionalImages[]`, `configSha256`, `sourceDir`, or `problem`) read from the verified received configuration, and `operatorsSelected` counts it; its instructions use those operators for the per-operator guidance. QA only: `simulatedMirror` (plan) / `output.simulated` / `receivedSimulated` (stage) when the oc-mirror binary reports itself as the QA stand-in |
| POST | `/api/upgrade/plans` | Create a plan `{ name? }` |
| POST | `/api/upgrade/plans/:id` | Update selections (`arch`, `currentChannel`, `current`, `target`, `channelPolicy`, `strategy`, `channelStrategy`, `graphSource`, `conditionalReview`, v2.3.0 `omittedOperators: [{ key: "<catalog>|<package>", minor, reason? }]` — a recorded statement only, kept for older plans; since the 2026-12-01 correction a stage whose verified catalog does not publish an operator leaves it out automatically and the UI no longer writes this field, …); unsupported minors → 422 `UNSUPPORTED_VERSION`; a selection change clears the route |
| DELETE | `/api/upgrade/plans/:id?removeStageProfiles=true\|false` | Delete the plan record; stage profile records only when asked; refused while a stage or sequence runs |
| GET | `/api/upgrade/plans/:id/deletion-preview` | What deletion would touch (no change) |
| GET | `/api/upgrade/plans/:id/offline-transfer` | v2.3.0: what an offline transfer would contain now (each stage included / excluded with reason and next action), totals, running flag, the last prepared folder |
| POST | `/api/upgrade/plans/:id/offline-transfer` | v2.3.0: `{ allowCopy? }` → `{ jobId }`; prepares missing stage transfers, then assembles one folder (`oaa.upgrade.transfer/v1`); 409 `NOTHING_TO_CARRY` / `TRANSFER_RUNNING` / `PLAN_READ_ONLY` |
| POST | `/api/upgrade/offline-transfer/receive` | v2.3.0: `{ dir }` (strict) → `{ jobId }`; verifies the folder and receives the plan and each stage; 400 `TRANSFER_DIR_INVALID` (system folder, missing, unreadable) / `NOT_A_TRANSFER` |
| POST | `/api/upgrade/active` | Remember the open plan `{ planId }` |
| GET | `/api/upgrade/graph?channel&arch&source=public\|imported` | Cached normalized graph + provenance |
| POST | `/api/upgrade/graph/refresh` | Fetch from `api.openshift.com` `{ channel, arch }` (409 `GRAPH_OFFLINE_SIDE` on the high side) |
| POST | `/api/upgrade/graph/import` | Import a graph `{ channel, arch, origin: customer-osus\|snapshot, text, capturedAt?, sourceUrl? }` |
| GET | `/api/upgrade/plans/:id/targets?channel` | Reachable targets: recommended / conditional-only / unreachable (the UI computes the same with the shared solver from the loaded graph) |
| POST | `/api/upgrade/plans/:id/solve` | Compute (or validate a chosen `{ route }`) and persist the route |
| POST | `/api/upgrade/plans/:id/stages` | Create/reuse one Upgrade-owned Mirroring profile per required release |
| POST | `/api/upgrade/plans/:id/sequence/preview` | Exact scope for one stage (`stageIds`) or several + token (no secrets); mirror to mirror lists what each stage writes (`writes.releases`, `writes.catalogs`) |
| POST | `/api/upgrade/plans/:id/sequence` | Start a reviewed sequence (token required; credentials held in memory for the sequence only); mirror to mirror needs every existing-or-unchecked catalog tag in `acknowledgedOverwrites` (409 `CATALOG_OVERWRITE_NOT_ACKNOWLEDGED`); optional `advanced` run options for every stage and v2.3.0 `stageAdvanced: { s<n>: {…} }` per-stage overrides merged over them (each run validates the merged options) |
| GET | `/api/upgrade/plans/:id/readiness` | Checks (VERIFIED/BLOCKED/WARNING/ATTESTED/NOT_CHECKED/PENDING) with `group` and `action`, CPO eligibility |
| POST/DELETE | `/api/upgrade/plans/:id/inventory` | Import (projected) / remove read-only cluster exports `{ kind, text }` |
| POST | `/api/upgrade/plans/:id/attest` | Administrator statement for an attestable check `{ checkId, attested, note? }` |
| POST | `/api/upgrade/plans/:id/cluster-progress` | The administrator's record that the cluster reached a stage `{ stageId, state }` |
| GET | `/api/upgrade/plans/:id/instructions?registry` | OSUS / CLI / web steps; the registry is the plan's (an explicit `registry` is validated like any registry reference) |
| GET | `/api/upgrade/plans/:id/artifacts` | VALIDATED / TEMPLATE / PRODUCED_BY_RUN files |
| GET | `/api/upgrade/plans/:id/package.zip` · `package.json` | Plan package (no archives, no credentials) |
| POST | `/api/upgrade/import` | Verified import of `oaa-upgrade-package.json` `{ text }` → read-only received plan |
| POST | `/api/upgrade/plans/:id/presets/analyze` | Analyze up to 10 earlier ImageSetConfigurations `{ files: [{ name, text }] }` as unverified presets (nothing stored) |
| POST | `/api/upgrade/plans/:id/operator-intent` | Merge/remove operator intent `{ entries?, images?, remove?, replaceConfirmed? }` (presets never replace confirmed entries without consent) |
| POST | `/api/upgrade/plans/:id/operator-intent/apply-to-stages` | Add selected operators to every stage at its catalog minor `{ keys, includeImages? }` |
| POST | `/api/upgrade/plans/:id/mirror` | Plan mirroring settings `{ registryUrl?, method?, catalogTag?: source\|plan }`; the registry reference is validated and normalized (`host[:port][/path]`; schemes, `@`/userinfo, queries, spaces and token-like parts refused without echo → 400 `REGISTRY_REFERENCE_INVALID`); propagated to stages that follow the plan. Preflight and runs resolve a stage's destination as: the request's, else the stage's own registry, else its plan's Mirror registry — for planned stages and for RECEIVED stages (which never get the plan registry written into them). Mirror to disk, dry run included, never requires a registry; disk to mirror and mirror to mirror do, and the blocker names the mode and where to set it |
| POST | `/api/upgrade/plans/:id/stages/:stageId/copy-operators` | Copy a stage's operators to later stages (or `{ toStageIds }`), each from its own minor's catalog; existing selections never changed |
| POST | `/api/upgrade/plans/:id/sequence/destination-check` | Mirror to mirror: which catalog tags would be replaced (`exists`: true / false / `"unknown"`), using the request's destination credentials for read-only manifest GETs |
| POST | `/api/upgrade/explore` | Exploration only (4.1 → newest supported minor) `{ arch, source, target }`: route from real edges of each step's `stable-4.N` graph; never changes a plan; targets above the newest supported minor → 422 |

Related (v2.3.0): `GET /api/start-over/preview?cancelInstallRuns=true|false` returns the exact scope of "New Install";
`POST /api/start-over` accepts `{ cancelInstallRuns, previewToken }` (409 `RESET_SCOPE_CHANGED` when the scope changed).
`POST /api/mirroring/start-over` answers 410 Gone. Mirroring run/preflight bodies accept `destinationAuth` and
`verifyDestination`; every `registryUrl` (run, preflight, profile destination) must be a clean `host[:port][/path]` reference; a run the preflight would block on destination credentials, source (Red Hat) credentials for Red Hat content, or
trust → 409 `PREFLIGHT_BLOCKED`.

## Asset Generation

Generates OpenShift installation assets (install-config.yaml, agent-config.yaml, etc.).

### `GET /api/generate`

Retrieves current generation status.

**Response:**
```json
{
  "ready": true,
  "lastGenerated": 1714569600000,
  "files": ["install-config.yaml", "agent-config.yaml"]
}
```

**Status Codes:**
- `200 OK`

---

### `POST /api/generate`

Generates installation configuration files from current state.

**Request Body:**
```json
{
  "format": "yaml",  // or "json"
  "includeManifests": true
}
```

**Response:**
```json
{
  "files": {
    "install-config.yaml": "...",
    "agent-config.yaml": "..."
  },
  "generatedAt": 1714569600000
}
```

**Generated Files:**
- `install-config.yaml` - OpenShift installer configuration
- `agent-config.yaml` - Agent-based installer configuration (if applicable)
- Additional manifests based on platform and methodology

**Status Codes:**
- `200 OK` - Generation successful
- `400 Bad Request` - Invalid state or missing required fields
- `500 Internal Server Error` - Generation failed

---

## Bundle Export

Creates downloadable ZIP bundles of generated assets.

### `POST /api/bundle.prepare`

Prepares files for bundling.

**Response:**
```json
{
  "ready": true,
  "files": [
    "install-config.yaml",
    "agent-config.yaml",
    "field-guide.pdf"
  ],
  "totalSize": 524288
}
```

**Status Codes:**
- `200 OK` - Bundle preparation complete

---

### `GET /api/bundle.zip`

Downloads prepared bundle as ZIP file.

**Response:**
- `Content-Type: application/zip`
- `Content-Disposition: attachment; filename="airgap-architect-bundle-YYYYMMDD-HHMMSS.zip"`
- Body: ZIP archive

**Status Codes:**
- `200 OK` - Download successful
- `404 Not Found` - Bundle not prepared

---

### `POST /api/bundle.zip`

Creates and streams ZIP bundle in one request.

**Request Body:**
```json
{
  "includeFieldGuide": true,
  "includeOcMirrorOutput": true
}
```

**Response:**
- Streaming ZIP archive

**Status Codes:**
- `200 OK` - Streaming started
- `500 Internal Server Error` - Bundle creation failed

---

## Job Management

Background job tracking for long-running operations (oc-mirror, Cincinnati refresh, operator scan).

### `GET /api/jobs`

Lists all jobs.

**Query Parameters:**
- `type` (string, optional) - Filter by job type (`"ocmirror"`, `"cincinnati-refresh"`, etc.)
- `status` (string, optional) - Filter by status (`"queued"`, `"running"`, `"completed"`, `"failed"`)

**Response:**
```json
{
  "jobs": [
    {
      "id": "abc123",
      "type": "ocmirror",
      "status": "running",
      "progress": 45,
      "message": "Mirroring release images...",
      "created_at": 1714569600000,
      "updated_at": 1714569650000
    }
  ]
}
```

**Status Codes:**
- `200 OK`

---

### `GET /api/jobs/count`

Returns count of jobs by status.

**Response:**
```json
{
  "total": 10,
  "queued": 2,
  "running": 1,
  "completed": 5,
  "failed": 2
}
```

**Status Codes:**
- `200 OK`

---

### `DELETE /api/jobs`

Deletes all completed and failed jobs.

**Response:**
```json
{
  "deleted": 7
}
```

**Status Codes:**
- `200 OK`

---

### `GET /api/jobs/:id`

Retrieves details for a specific job.

**Response:**
```json
{
  "id": "abc123",
  "type": "ocmirror",
  "status": "completed",
  "progress": 100,
  "message": "Mirror completed successfully",
  "output": "/data/jobs/abc123/output.log",
  "created_at": 1714569600000,
  "updated_at": 1714569800000,
  "metadata_json": "{\"archiveSize\":1073741824}"
}
```

**Status Codes:**
- `200 OK`
- `404 Not Found` - Job ID not found

---

### `GET /api/jobs/:id/stream`

Streams job output in real-time (Server-Sent Events).

**Response:**
- `Content-Type: text/event-stream`
- Events: `data: <log line>\n\n`

**Example:**
```
data: Starting oc-mirror...
data: Downloading release manifests...
data: Progress: 25%
data: Mirror completed
```

**Status Codes:**
- `200 OK` - Streaming started
- `404 Not Found` - Job not found

**Notes:**
- Connection stays open until job completes or client disconnects
- Automatically sends keepalive comments every 30 seconds
- Closes stream when job reaches terminal state

---

### `POST /api/jobs/:id/stop`

Terminates a running job.

**Response:**
```json
{
  "ok": true,
  "status": "stopped"
}
```

**Status Codes:**
- `200 OK` - Job stopped
- `404 Not Found` - Job not found
- `400 Bad Request` - Job not in stoppable state

**Notes:**
- Sends `SIGTERM` to job process
- Updates job status to `"failed"` with message `"Stopped by user"`

---

## SSH Key Generation

Generates SSH key pairs for OpenShift node access.

### `POST /api/ssh/keypair`

Generates a new SSH key pair.

**Request Body:**
```json
{
  "algorithm": "ed25519"  // or "rsa", "ecdsa"
}
```

**Response:**
```json
{
  "privateKey": "-----BEGIN OPENSSH PRIVATE KEY-----\n...",
  "publicKey": "ssh-ed25519 AAAAC3... openshift-airgap-architect-generated"
}
```

Every generated public key carries the fixed comment `openshift-airgap-architect-generated` (v2.2.0). Earlier versions used
ssh-keygen's default, the server's `user@hostname`. There is no comment field in the request; keys you paste keep their own comment.

**Supported Algorithms:**
- `ed25519` (default) - Recommended
- `rsa` - 4096-bit
- `ecdsa` - 521-bit

**Status Codes:**
- `200 OK` - Key pair generated
- `400 Bad Request` - Invalid algorithm
- `500 Internal Server Error` - ssh-keygen failed

**Notes:**
- Uses `ssh-keygen` binary
- Keys generated in `/tmp` and immediately read into memory
- Temporary files deleted after response

---

## AWS Integration

AWS-specific utilities for GovCloud deployments.

### `POST /api/aws/warm-installer`

Pre-downloads openshift-install for AWS region queries.

**Response:**
```json
{
  "ready": true,
  "path": "/data/bin/openshift-install"
}
```

**Status Codes:**
- `200 OK` - Installer ready

---

### `GET /api/aws/regions`

Returns available AWS GovCloud regions.

**Response:**
```json
{
  "regions": [
    {
      "id": "us-gov-west-1",
      "displayName": "GovCloud (US-West)"
    },
    {
      "id": "us-gov-east-1",
      "displayName": "GovCloud (US-East)"
    }
  ]
}
```

**Status Codes:**
- `200 OK` - Regions retrieved
- `500 Internal Server Error` - Failed to query openshift-install

**Notes:**
- Runs `openshift-install coreos print-stream-json`
- Parses AWS region metadata from stream

---

### `GET /api/aws/ami`

Returns AMI ID for a specific region and architecture.

**Query Parameters:**
- `region` (string, required) - AWS region ID
- `version` (string, required) - OpenShift version (e.g., "4.20.1")
- `arch` (string, optional) - Architecture (`"x86_64"` or `"aarch64"`, default: `"x86_64"`)

**Response:**
```json
{
  "ami": "ami-0abc123def456",
  "region": "us-gov-west-1",
  "version": "4.20.1",
  "arch": "x86_64"
}
```

**Status Codes:**
- `200 OK` - AMI found
- `400 Bad Request` - Missing parameters
- `404 Not Found` - No AMI for region/version/arch
- `500 Internal Server Error` - Query failed

---

## Documentation Cache

Caches OpenShift documentation for offline field guide generation.

### `GET /api/docs`

Returns list of cached documentation files.

**Response:**
```json
{
  "cached": [
    {
      "url": "https://docs.redhat.com/en/documentation/...",
      "cachedAt": 1714569600000,
      "size": 524288
    }
  ],
  "totalSize": 524288
}
```

**Status Codes:**
- `200 OK`

---

### `POST /api/docs/update`

Fetches and caches documentation for a URL.

**Request Body:**
```json
{
  "url": "https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html/installing/index"
}
```

**Response:**
```json
{
  "ok": true,
  "cached": true,
  "size": 524288
}
```

**Status Codes:**
- `200 OK` - Documentation cached
- `400 Bad Request` - Invalid URL
- `500 Internal Server Error` - Fetch failed

---

## Feedback System

User feedback submission with rate limiting and CAPTCHA-like challenge.

### `GET /api/feedback/config`

Returns feedback system configuration.

**Response:**
```json
{
  "enabled": true,
  "mode": "github",
  "repo": "bstrauss84/openshift-airgap-architect",
  "maxSummaryChars": 200,
  "maxDetailsChars": 5000,
  "maxContactChars": 200
}
```

**Status Codes:**
- `200 OK`

---

### `GET /api/feedback/challenge`

Generates a challenge token (CAPTCHA-like protection).

**Response:**
```json
{
  "challenge": "What is 7 + 3?",
  "token": "eyJhbGciOiJIUzI1NiIs..."
}
```

**Status Codes:**
- `200 OK` - Challenge generated
- `429 Too Many Requests` - Challenge request rate limit exceeded

**Notes:**
- Token valid for 5 minutes (configurable via `FEEDBACK_CHALLENGE_TTL_MS`)
- Signed with `FEEDBACK_CHALLENGE_SECRET`

---

### `POST /api/feedback/submit`

Submits user feedback.

**Request Body:**
```json
{
  "summary": "Feature request: dark mode",
  "details": "It would be great to have...",
  "contact": "user@example.com",
  "category": "feature",
  "challengeToken": "eyJhbGci...",
  "challengeAnswer": "10"
}
```

**Response (github mode):**
```json
{
  "ok": true,
  "githubIssueUrl": "https://github.com/bstrauss84/openshift-airgap-architect/issues/new?title=..."
}
```

**Response (offline mode):**
```json
{
  "ok": true,
  "exportJson": {
    "summary": "...",
    "details": "...",
    "timestamp": 1714569600000
  }
}
```

**Status Codes:**
- `200 OK` - Feedback accepted
- `400 Bad Request` - Validation failed
- `403 Forbidden` - Challenge verification failed
- `429 Too Many Requests` - Rate limit exceeded

**Rate Limits:**
- 5 submissions per 15 minutes (configurable)
- 2 submissions per 1 minute burst (configurable)

---

## System Utilities

### `POST /api/system/path-check`

Validates that a path exists and is writable.

**Request Body:**
```json
{
  "path": "/mnt/usb-drive"
}
```

**Response:**
```json
{
  "exists": true,
  "writable": true,
  "path": "/mnt/usb-drive"
}
```

**Status Codes:**
- `200 OK` - Check completed
- `400 Bad Request` - Path not allowed (not under DATA_DIR)

**Security:**
- Only allows checking paths under `DATA_DIR` or `/tmp`
- Prevents path traversal attacks

---

### `GET /api/fs/ls`

Lists contents of a directory.

**Query Parameters:**
- `path` (string, required) - Directory path to list

**Response:**
```json
{
  "path": "/data/jobs",
  "entries": [
    {
      "name": "abc123",
      "type": "directory",
      "size": 4096,
      "modified": 1714569600000
    },
    {
      "name": "output.log",
      "type": "file",
      "size": 524288,
      "modified": 1714569700000
    }
  ]
}
```

**Status Codes:**
- `200 OK` - Directory listed
- `400 Bad Request` - Invalid path
- `403 Forbidden` - Path not allowed
- `404 Not Found` - Path does not exist

**Security:**
- **CRITICAL:** Path traversal vulnerability exists (see Phase 1 security fixes)
- Must implement path whitelist validation before production

---

### `GET /api/schema/stepMap`

Returns wizard step navigation schema.

**Response:**
```json
{
  "steps": [
    {
      "id": "blueprint",
      "label": "Blueprint",
      "order": 1
    },
    {
      "id": "methodology",
      "label": "Install Method",
      "order": 2
    }
  ]
}
```

**Status Codes:**
- `200 OK`

---

### `GET /api/runtime-info`

Returns runtime environment information.

**Response:**
```json
{
  "dataDir": "/data",
  "platform": "linux",
  "nodeVersion": "v20.11.0",
  "ocMirrorVersion": "v2.1.0",
  "mockMode": false
}
```

**Status Codes:**
- `200 OK`

---

### `GET /api/secrets/rh-pull-secret`

Checks if Red Hat pull secret is available.

**Response:**
```json
{
  "available": true
}
```

**Status Codes:**
- `200 OK`

---

### `GET /api/secrets/rh-pull-secret/content` — WITHDRAWN (v2.1)

Previously returned the raw mounted Red Hat pull secret. **Withdrawn**: it
disclosed the credential to unauthenticated callers, and the OpenShift overlay
publishes the backend on a Route with no authentication.

**Response:**
```json
{
  "error": "Raw mounted pull secret retrieval has been withdrawn.",
  "code": "ENDPOINT_WITHDRAWN"
}
```

**Status Codes:**
- `410 Gone` — for every method that reaches the route: `GET`, `POST`, `PUT`,
  `DELETE`, `PATCH`, `HEAD`
- `204 No Content` — for `OPTIONS`. The CORS middleware is registered ahead of
  this route and answers the preflight itself, so the route never runs. A
  preflight carries no body and discloses nothing; it is not a bypass.

**Migration:** nothing needs the secret in the browser. Use
`GET /api/secrets/rh-pull-secret` for the `{ available: boolean }` indication,
and `rhAuthSource: "mounted"` on `/api/ocmirror/preflight` and
`/api/ocmirror/run` to authenticate server-side without transferring the
credential. Install operator catalog scans authenticate via `REGISTRY_AUTH_FILE`; Mirroring scans
(`catalogMinor` + `profileId`) send `rhAuthSource: "inline"` with `pullSecret`, or `rhAuthSource: "mounted"`
for this mounted pull secret, and never fall back to `REGISTRY_AUTH_FILE`.

---

## Security Model

### Authentication

The security model is **mode-dependent**, selected by `OAA_AUTH_MODE`. The
backend validates the combination at startup and **refuses to start** rather
than serving in an unsafe one.

**`OAA_AUTH_MODE=proxy` — the OpenShift deployment. Authentication required.**

Every `/api` route requires a proven identity except `/api/health`,
`/api/ready` and `/api/metrics` (kubelet and Prometheus carry no identity, and
those three disclose liveness only). The chain:

1. One Route, `reencrypt` TLS, terminating at `oauth-proxy` on :8443.
2. `oauth-proxy` authenticates against the cluster's **built-in OpenShift
   OAuth** server, using the application ServiceAccount as the OAuth client,
   and authorizes with a SubjectAccessReview — so merely being able to log in
   to the cluster is not sufficient.
3. nginx proxies `/api` **same-origin** to the backend Service and attaches a
   shared secret from a Kubernetes Secret.
4. The backend accepts forwarded identity **only** when that shared secret is
   present, so a pod that reaches the backend Service directly and invents
   `X-Forwarded-User` is rejected with `PROXY_AUTH_REQUIRED`.
5. A NetworkPolicy restricts the backend to the frontend pod, because a
   sidecar that can be skipped is not a boundary.

Also enforced: an origin allowlist (`OAA_ALLOWED_ORIGINS`) in place of
wildcard CORS, and CSRF defence requiring both an accepted `Origin`/`Referer`
and the `X-OAA-Request` header on state-changing methods.

**Clusters using direct external OIDC are NOT supported** by this mode. OCP
4.22 with external OIDC removes the built-in OAuth server, so `oauth-proxy`
has nothing to authenticate against. Setting `OAA_OIDC_ISSUER` makes the
backend exit at startup with that explanation rather than failing at login.

**`OAA_AUTH_MODE=disabled` — local Compose. No authentication.**

The historical behaviour, for one developer on one machine. It is accepted
**only** on a loopback bind, and the server now **binds the address that was
checked**: `BIND_ADDRESS` (default `127.0.0.1` in this mode, `0.0.0.0` in
`proxy` mode) is resolved once and passed to `listen`. Until the AUTH-01
correction the server called `app.listen(port)` with no host, which binds the
unspecified address `::` — so the loopback guard validated a variable nothing
consumed, and unauthenticated mode served every interface while passing its
own check. Cross-site browser POSTs are still rejected by the `Origin` check,
which matters because a page on the internet can otherwise POST to a
developer's `localhost:4000`.

A non-loopback bind in `disabled` mode requires BOTH
`OAA_CONTAINER_NETWORK=isolated` **and** evidence that the process really is
in a container (`/run/.containerenv`, `/.dockerenv`, or a container cgroup).
That combination exists because a published port forwards to the container's
address, never to the container's loopback, so Compose needs a wildcard bind
*inside* the container. The declaration alone, on a host, is refused. What it
cannot see is how the ports were published: `--network=host`, or publishing
on `0.0.0.0`, exposes an unauthenticated API and no in-process check can
detect it — the shipped `docker-compose.yml` pins `127.0.0.1:4000:4000` for
exactly that reason.

**Identity fields.** `X-Forwarded-User` and `X-Forwarded-Email` are trusted
when the proxy shared secret is present, because `openshift/oauth-proxy`
strips and replaces both on an authenticated request. `X-Forwarded-Groups` is
**ignored**: oauth-proxy neither sets nor strips it, so any value is the
caller's own. `identity.groups` is therefore always empty, and the nginx hop
clears the header too.

**Status:** implemented, and **not yet verified on a cluster**. OAuth login,
`restricted-v2` admission and NetworkPolicy enforcement have not been
exercised against a live OpenShift cluster. See `manifests/README.md` for the
exact smoke commands.

### Rate Limiting

**Feedback Endpoints:**
- Challenge requests: 20 per minute per IP (configurable)
- Submissions: 5 per 15 minutes, 2 per minute burst (configurable)

**General Endpoints:**
- No rate limiting on most endpoints
- Trusted proxy configuration via `TRUSTED_PROXIES` for accurate IP detection

### Sensitive Endpoints

**Exposure now depends on the mode**, and the two are materially different:

- **`OAA_AUTH_MODE=proxy` (OpenShift).** Every endpoint below requires a
  proven identity. The wildcard CORS that made these responses readable
  cross-origin is gone, replaced by an origin allowlist. The backend is no
  longer published on a Route at all, and a NetworkPolicy refuses every pod
  but the frontend. The cross-origin *read* risk called out below for
  `/api/generate` and `/api/ssh/keypair` is closed in this mode.
- **`OAA_AUTH_MODE=disabled` (local Compose).** Unchanged and unauthenticated
  by design, which is why the backend refuses to start in this mode unless
  bound to loopback. Everything below is reachable by anything with local
  access; cross-site *writes* are blocked by the `Origin` check, but a local
  process has unrestricted access.

The per-endpoint notes below describe the data each route exposes, which is
what determines the blast radius if the boundary is misconfigured.

Endpoints that expose sensitive data or operations:
- `GET /api/secrets/rh-pull-secret/content` - **WITHDRAWN in v2.1** (410); used to return the pull secret
- `POST`/`GET /api/bundle.zip` - archives a caller-supplied `mirrorWorkflow.archivePath`; **restricted in v2.1** to subdirectories of the data dir, excluding credential files and rejecting symlinks. `/tmp` is **not** an allowed export root — it remains browsable via `GET /api/fs/ls` but was deliberately excluded here (`assertExportableMirrorOutput(..., [dataDir])`). An earlier revision of this line said "the data dir and `/tmp`", describing a weaker policy than the code implements.
- `GET /api/jobs`, `GET /api/jobs/:id`, `GET /api/jobs/:id/stream` - return whole job rows; request bodies are **credential-stripped before storage as of v2.1**
- `GET /api/state`, `GET /api/run/export` - sanitized. `POST /api/run/import` previously persisted through the weaker *export* sanitizer, laundering SSH private keys, platform and BMC passwords and proxy userinfo into stored state; it now persists through `sanitizeStateForPersistence`, the same path `POST /api/state` uses. Closed in v2.1; covered by `backend/test/run-import-sanitizer-boundary.test.js`.
- `POST /api/ocmirror/run`, `POST /api/ocmirror/preflight` - execute oc-mirror, optionally using the mounted pull secret, for an unauthenticated caller
- `POST /api/operators/scan`, `POST /api/operators/prefetch` - use the mounted `REGISTRY_AUTH_FILE` (Install); a Mirroring scan with `rhAuthSource: "mounted"` uses the mounted Red Hat pull secret instead
- `GET /api/fs/ls` - directory listing (allowlisted to the data dir and `/tmp`)
- `POST /api/system/path-check` - spawns `df` on a caller-supplied path, no allowlist
- `GET`/`POST /api/generate` - renders install-config, agent-config and imageset-config from server state with `includeCredentials` **forced on** for preview, so the response body carries the pull secret and any other configured credential. Combined with unrestricted CORS this is readable cross-origin.
- `POST /api/ssh/keypair` - returns a generated private key in the response body (also readable cross-origin)
- `POST /api/start-over`, `POST /api/jobs/:id/stop`, `DELETE /api/jobs` - destructive, unauthenticated

**Recommendations:**
- Do not expose the backend directly. Prefer a same-origin reverse proxy via the
  frontend, with the backend Route removed, and authentication in front of it.
- Implement path whitelisting for `POST /api/system/path-check`
- Treat anyone who can reach the API as fully privileged until authentication exists

---

## Error Responses

All endpoints return errors in consistent JSON format:

```json
{
  "error": "Descriptive error message",
  "details": "Additional context (optional)",
  "field": "fieldName (for validation errors)"
}
```

### Common Status Codes

- `200 OK` - Request successful
- `400 Bad Request` - Invalid request parameters or body
- `403 Forbidden` - Operation not allowed (rate limit, challenge failure)
- `404 Not Found` - Resource not found
- `429 Too Many Requests` - Rate limit exceeded
- `500 Internal Server Error` - Server-side error
- `503 Service Unavailable` - Service not ready

### Example Error Response

```json
{
  "error": "Invalid CIDR format",
  "field": "machineNetworkV4",
  "details": "Expected format: 10.0.0.0/24"
}
```

---

## Rate Limiting

### Feedback Submission

**Headers (when rate limited):**
```
X-RateLimit-Limit: 5
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1714569900000
Retry-After: 300
```

**Response:**
```json
{
  "error": "Too many requests. Please try again later.",
  "retryAfter": 300
}
```

### Configuration

Rate limits are configurable via environment variables:
- `FEEDBACK_RATE_LIMIT_WINDOW_MS` - Time window in milliseconds
- `FEEDBACK_RATE_LIMIT_MAX` - Max requests per window
- `FEEDBACK_BURST_WINDOW_MS` - Burst window
- `FEEDBACK_BURST_MAX` - Max burst requests

See [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) for details.

---

## Examples

### Complete Workflow Example

```bash
# 1. Check readiness
curl http://localhost:4000/api/ready

# 2. Get current state
curl http://localhost:4000/api/state

# 3. Update state with blueprint
curl -X POST http://localhost:4000/api/state \
  -H "Content-Type: application/json" \
  -d '{
    "blueprint": {
      "platform": "Bare Metal",
      "baseDomain": "example.com"
    }
  }'

# 4. Fetch release channels
curl http://localhost:4000/api/cincinnati/channels

# 5. Get patch versions for 4.20
curl "http://localhost:4000/api/cincinnati/patches?channel=4.20"

# 6. Generate install-config
curl -X POST http://localhost:4000/api/generate

# 7. Download bundle
curl http://localhost:4000/api/bundle.zip -o bundle.zip

# 8. Export run state
curl http://localhost:4000/api/run/export -o my-run.json
```

### oc-mirror Job with Streaming

```bash
# 1. Start oc-mirror job
JOB_ID=$(curl -X POST http://localhost:4000/api/ocmirror/run \
  -H "Content-Type: application/json" \
  -d '{
    "imageSetConfig": "...",
    "pullSecret": "{...}",
    "mirrorRegistryUrl": "mirror.example.com:5000"
  }' | jq -r '.jobId')

# 2. Stream output in real-time
curl "http://localhost:4000/api/jobs/$JOB_ID/stream"

# 3. Check job status
curl "http://localhost:4000/api/jobs/$JOB_ID"

# 4. Stop job if needed
curl -X POST "http://localhost:4000/api/jobs/$JOB_ID/stop"
```

---

## Versioning

This API is currently **unversioned**. All endpoints are subject to change.

**Future versioning strategy (proposed):**
- Version prefix: `/api/v1/...`
- Backward compatibility maintained within major version
- Deprecation notices 6 months before breaking changes

---

## See Also

- [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md) - Environment configuration
- [STATE_SCHEMA.md](STATE_SCHEMA.md) - Application state structure (TBD)
- [ARCHITECTURE.md](ARCHITECTURE.md) - System architecture (TBD)
- [README.md](../README.md) - Setup and deployment

### v2.3.0 notes (minimalist redesign, 2026-11-20)
- `GET /api/upgrade` plans carry `routeChanges` when the route's graph changed: per update `{ from, to, was, now: recommended|conditional|missing, newRisks }`, a `summary` and the next `action`.
- Solve: with conditional review on, a route needing an update whose risk applies to every cluster is replaced by a longer route that avoids it when one exists (reason `AVOIDS_ALWAYS_RISK`); `alternativesCapped` is true when more than 5000 equally short routes exist.
- `GET /api/mirroring/storage/browse` lists any folder the server can read except system folders (`/etc`, `/proc`, `/usr`, `/root`, …) and the application's folder; the listed locations are shortcuts. `POST /api/mirroring/receive` and the Upgrade receive accept any readable non-system folder (judged on the real path).
- Readiness checks: `cluster-operators` is titled "Cluster operators (OpenShift platform)", `operator-compat` "Installed Operators (OLM)"; blockers carry `fix: { why, inspect[], who, recheck }`; a bundle not produced by Architect's collector adds `evidence-source` (WARNING, `synthetic` when it says so).

### Owner Quick Start corrections (2026-11-30)
- `POST /api/upgrade/plans/:id` accepts `contentScope: "platform" | "operators"` (what every stage mirrors). "platform"
  switches every owned stage's Operators section off (selections kept) and switches off empty Additional images
  sections; "operators" switches the Operators section on. New stages follow the plan's choice.
- Catalog scans: a listing with no packages fails the job (`failure.code: "LIST_EMPTY"`) and caches nothing.
  `GET /api/operators/status` marks an older empty entry with `empty: true`.
- `GET /api/upgrade/plans/:id/instructions`: minor-hop steps "Operators before updating to 4.y" / "Operators after
  updating to 4.y" carry `operatorRules: { when, items: [{ product, packages, need, action, reason, evidence }],
  unknown: [] }` for the plan's chosen operators.

