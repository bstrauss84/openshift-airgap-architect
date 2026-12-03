# Contributing to OpenShift Airgap Architect

## UI Contract (North Star)

- **`docs/DESIGN_SYSTEM.md`** is the tracked UI contract for this project.
- If a change conflicts with it, the change must **STOP** and propose an alternative.
- No new tabs or steps should be added unless they map to the documented workflow.
- For version-gated parameter fields, complete every item in **`docs/VERSION_AWARE_UI_FIELD_CHECKLIST.md`** before opening a PR.

## Run and build

- **Docker:** `docker compose up --build`
- **Podman:** `podman compose up --build`
- **UI:** http://localhost:5173  
- **Backend:** http://localhost:4000

On **Apple Silicon or other non-x86_64 hosts**, follow **README** (“Platform and architecture”) as the product source of truth for current runtime behavior. Use **`docs/OPERATOR_SCAN_ARCHITECTURE_PLAN.md`** as historical/working context.

Rebuild with `scripts/deploy/oaa-deploy.sh build && scripts/deploy/oaa-deploy.sh up --recreate` (or `compose build` then `compose up -d`). Do not prune or reset Podman as part of a rebuild: `podman image prune`, `podman container prune` and especially `podman system reset` act on **every** project of that user, not just this one. In the frontend container, *Re-optimizing dependencies because lockfile has changed* is normal when the lockfile or mounts differ from Vite’s cache and is safe to ignore.

## Verify before pushing

Run these from the repo root. They are the same checks CI runs.

```bash
# Frontend: install, build, and test
cd frontend && npm ci && npm run test
# REQUIRED: the bundle budget CI enforces (FQ-10). Build, then check.
cd frontend && npm run build && npm run check-size

# Backend: install and test (use npm install if npm ci cannot be used yet)
cd backend && npm ci && npm test
```

**Bundle budget (required before pushing).** `npm run check-size` gates three sizes, all in
`frontend/scripts/bundle-budget.json` with their derivation: **A** the eager JS+CSS (1320 KB), **B** the largest lazy
chunk that is not a registered workflow — catalogs, shared and unclassified chunks (150 KB), and **D** the largest
lazily loaded workflow chunk (280 KB, measured from the Upgrade shell). A chunk counts as a workflow chunk only when
the Vite build manifest (`dist/.vite/manifest.json`) marks it as a dynamic entry built from a source module listed in
`workflowEntries`; file names are never used. Do not raise a limit to go green: a limit changes only with a measured,
recorded reason. Install the pre-push hook with `pre-commit install --hook-type pre-push` to run it automatically.

**Secret scan (optional):** `./scripts/check-secrets.sh` from the repo root. If **gitleaks** is installed, it runs the full scan; otherwise the script falls back to a ripgrep scan for high-confidence patterns. To install gitleaks:

- **Fedora / RHEL:** `sudo dnf install gitleaks`
- **macOS:** `brew install gitleaks`
- **Other:** [gitleaks releases](https://github.com/gitleaks/gitleaks/releases) (place the binary in your PATH)

CI always runs gitleaks on push/PR; the local script is for pre-push checks.

## Preparing a release

Before a release is tagged, complete the **mandatory release-time backlog reconciliation** in
[`docs/BACKLOG_STATUS.md`](BACKLOG_STATUS.md#release-time-backlog-reconciliation-mandatory): every non-closed item
(including unnumbered entries and `FQ-*` findings) is reconciled against the exact release candidate, statuses the
evidence contradicts are corrected with citations, and new release-run findings are recorded without inventing IDs.
A release whose notes or CHANGELOG claim closure of an item the backlog still shows open is not ready to tag.

Release documentation follows a fixed lifecycle, checked by `scripts/check-release-doc-status.mjs`:

1. **Before tagging:** `docs/releases/v<version>.md` and a `## [<version>]` CHANGELOG section exist, and
   `node scripts/check-release-doc-status.mjs --phase pre` passes. Pre-release wording ("Coming in", "not yet
   released", an undated CHANGELOG heading) is correct at this stage; the check lists it as what the closeout must
   switch. The tagged commit is never edited afterwards.
2. **After the GitHub Release is public:** a separate docs-only commit switches that wording, dates the CHANGELOG
   heading with the tag date, and adds the version to the README release-notes list, documentation table and
   "At a glance". `node scripts/check-release-doc-status.mjs --phase post --tag-date <YYYY-MM-DD>` must pass.
3. **Closeout:** that commit is on `main` and `develop` on every remote, with CI green, before the release is
   recorded as closed. The backlog reconciliation updates ship in the same post-release commit.
   With that commit checked out (clean), run
   `node scripts/release/verify-release-closeout.mjs --allowed-signers <release allowed-signers file> --write`.
   It checks live: the post-release documentation check, the tag on every remote (and its signature), `main` and
   `develop` equal to that commit on every remote, CI and Versioned Copy Guard green for it on both branches, and
   the GitHub Release published with every asset digest matching its `SHA256SUMS`. Only when everything passes does
   it write `docs/releases/closeout/v<version>.json`; a remote that is not the public repository is recorded
   without its name. Commit that record together with the statement that the release is closed.
   `check-release-doc-status.mjs` (both phases, and the tooling tests in CI) fails on any document that records a
   release as closed without a passing record.

### Build methods tested for every release

**Two gates are mandatory for every release (owner requirement since v2.2.2), and a release that fails either one
is not certified or published:**

1. **Non-containerized local build.** In a clean checkout of the exact candidate commit: `npm ci` (root, backend,
   frontend) with the supported Node, the complete frontend, backend, tooling and documentation tests, the
   production frontend build (`npm run build`), and the backend started in an isolated environment, answering
   `/api/health` and `/api/ready`.
2. **Local Podman container build of BOTH images** from the repository-root context (as compose and Tekton use):
   at least one clean `--no-cache` build of each; `oc` and `oc-mirror` downloaded, SHA-256-verified and built for
   the build architecture; both readable, hashable and executable as UID 1001 / GID 0; backend and frontend
   containers started together, healthy, with the UI reaching the API; a representative Mirroring preflight;
   the frontend image started and serving as UID 1001 **and** as an arbitrary UID with GID 0; and
   `backend/test/deployment-identity/identity-matrix.sh <backend-image>` ALL PASS. The matrix covers root, UID
   1001, an arbitrary UID, and the PVC group cases: a `0:G 2775` volume with and without the kubelet's fsGroup,
   emulated with `--group-add`. A built image is not a working image: candidate f76afc0 built cleanly, and its
   frontend exited at start.

Record the results in `docs/releases/build-matrix/v<version>.json`, schema `oaa.release.build-matrix/v1`:

- the tagged commit;
- `local-npm`, `podman-backend` and `podman-frontend`, each with `result: "PASS"`;
- for the container methods, `uncached: true` and their `imageId`;
- for `podman-backend`, `toolsAsUid1001: "PASS"` and `identityMatrix: "PASS"`;
- for `podman-frontend`, `startsNonRoot: "PASS"`.

`scripts/release/verify-release-closeout.mjs` refuses to close a release without a passing record for the tagged
commit.

CI also runs on every push to main and develop:

- it builds the backend image (`scripts/smoke-backend-container.sh`);
- it builds and starts the frontend image with both Docker and Podman/Buildah (`scripts/smoke-frontend-container.sh`);
- it runs the identity matrix under Podman.

So a broken image build or start cannot go unnoticed between releases. **All of this is Podman/Docker evidence.
Nothing here deploys to a Kubernetes or OpenShift cluster**, and the rendered manifests are checked only
statically (`scripts/validate-openshift-manifests.test.mjs`).

Beyond those two gates, every release candidate is built and run with **every supported build method**, not
only the certification build, and the results are recorded with the release evidence. The minimum matrix, run from the exact
candidate source in isolated container storage, with its own project names and ports (never the
maintainer's running app or its images):

| Method | Build | Must show |
|---|---|---|
| `podman compose up --build -d` | both images | backend and frontend answer HTTP; `/api/build-info` shows the candidate version |
| `scripts/deploy/oaa-deploy.sh all` | both images | "Deployment started and verified" |
| `podman build -f <role>/Containerfile .` (certification, `scripts/release/buildImages.mjs`) | both images | the `containers` axis passes, including the application-user probes |
| local npm (`npm ci` in root, backend, frontend; `node src/index.js`; `vite`; `npm run build`) | — | backend and UI answer HTTP; the frontend build succeeds |

For each method's backend, a real mirror to disk of a small public image, Prepare transfer and Install
generation must succeed. For each container-built backend, the application-user probes (read, hash and execute
`oc-mirror` and `oc`; backend resolve-and-hash) must pass. `docker compose` is tested where Docker is
available; otherwise it is recorded as not tested. OpenShift / Kubernetes in-cluster builds are not part of
this matrix.

### Release procedure notes (learned in v2.3.0)

- **Keep test and runtime data outside the checkout.** The server refuses transfer folders inside the application's
  own folder (`TRANSFER_DIR_INVALID`), so a gate that sets `DATA_DIR` under the worktree fails 40 backend tests and the
  real transfer path. Use a separate directory (for example `/var/tmp/<release>-data`).
- **The production frontend build runs in `frontend/`** (`cd frontend && npm run build`); the repository root has no
  `build` script. `scripts/check-secrets.sh` is run with `bash`.
- **Seed the scanner database before certifying.** An empty scanner cache makes `image-vulnerabilities` INCOMPLETE;
  seeding is an operator step, and the axis records the exact command in its evidence
  (`podman run --rm -v /tmp/oaa-scanner-cache:/root/.cache/trivy:z <pinned trivy> image --download-db-only`).
- **`ci-integrity` needs CI on the exact commit.** CI and the Versioned Copy Guard run only on pushes to `main` and
  `develop`; the axis reads the public repository's runs (`gh run list --commit`). Certify again after CI.
- **Build-matrix image IDs are the Podman gate's uncached builds**, not the certification images: the certification
  build (`buildImages.mjs --no-cache`) is a separate uncached build with different IDs, bound to the run by
  `release-build-manifest.json`.
- **A disposable registry for the real path:** a pinned `registry` image with TLS from a throwaway CA, trusted by the
  backend through `SSL_CERT_FILE` pointing at the system bundle plus that CA; disk to mirror and mirror to mirror into
  it with `destinationAuth: "anonymous"`. Never a customer registry.
- **QA must run one commit.** Build the frontend and start the backend from the same `git archive <sha>` export (set
  `APP_GIT_SHA`), and verify `/api/build-info` and the served assets; a dev server on the worktree beside an older
  backend process mixes commits.
- The continuity repository's own CI fails its reachable-history secret scan (stale baseline, no unexpected finding);
  `verify-release-closeout.mjs` checks CI on the public repository only. Tracked in `docs/BACKLOG_STATUS.md`.

## Data and frontend copies

**Canonical** parameter catalogs and docs index live at repo root in `data/params/` and `data/docs-index/`. The frontend keeps **copies** under **`frontend/src/data/`** only (`data/catalogs/` and `data/docs-index/`) so the app works in Docker and standalone builds. Do not add copies in other locations. See **`docs/DATA_AND_FRONTEND_COPIES.md`** for the full convention and sync rules.

## Doc index (data/docs-index)

The versioned docs index (`data/docs-index/*.json`) drives which OCP doc links are shown for each scenario. The **canonical base URL is docs.redhat.com** (e.g. `https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/`). The index is the **source of truth** and is **not auto-generated in CI**; CI only runs schema validation. See `docs/DOC_INDEX_RULES.md` for structure and inclusion rules. **Run these from the repo root** (not from `frontend/` or `backend/`):

- **Refresh the index (validate URLs, prune dead links):**
  ```bash
  node scripts/refresh-doc-index.js
  ```
  This reads `data/docs-index/4.20.json`, checks each doc URL, and overwrites the file with only live URLs. Use `node scripts/refresh-doc-index.js --dry-run` to print a summary without writing.

- **Validate schema (required keys, scenarios object, doc shape):**
  ```bash
  node scripts/validate-docs-index.js
  ```
  CI runs this on every push/PR. All documentation links must use docs.redhat.com (docs.openshift.com is shut down). Run it locally after editing any `data/docs-index/*.json` by hand.

## Optional: secret scan (pre-commit)

To avoid committing secrets, run the secret checker before committing:

```bash
./scripts/check-secrets.sh
```

This runs **gitleaks** if installed; otherwise it skips (CI runs gitleaks on every push/PR). Install: [gitleaks](https://github.com/gitleaks/gitleaks#installation).

## Optional: pre-commit hooks

```bash
pip install pre-commit   # or: brew install pre-commit
pre-commit install
```

Hooks run on `git commit`; the secret check is included when gitleaks is available.

## Optional: lint and format

- **Lint:** From repo root, `npx eslint backend frontend` (uses `.eslintrc.cjs`). Fix issues before committing if you touch linted files.
- **Format:** `npx prettier --check .` to check; `npx prettier --write .` to format (respects `.prettierignore`). Not enforced in CI.

## Feedback feature local configuration (DOC-041)

Feedback submission generates a structured GitHub issue draft; do not hardcode maintainer contact details in code or docs.

- `FEEDBACK_MODE=disabled|github|offline`
- `FEEDBACK_GITHUB_REPO` (optional override, defaults to `APP_REPO`)
- `FEEDBACK_CHALLENGE_SECRET` (optional; fallback used for local/dev if unset)

Default local behavior:

```bash
FEEDBACK_MODE=github
```

`offline` mode still generates/copies markdown and exports a handoff JSON, but does not provide an auto-open GitHub URL.
High-side/disconnected deployments should set mode/operating profile so feedback is hidden and submission is disabled.

## Tests (for agents and contributors)

- **Frontend:** `cd frontend && npm run test` — runs Vitest once (`vitest run`). Frontend tests can live in **`frontend/tests/`** (e.g. routing, step UI, fixtures) or next to source in `frontend/src` (e.g. `LandingPage.smoke.test.jsx`). Add `*.test.jsx` / `*.spec.jsx` in either location for new coverage.
- **Backend:** `cd backend && npm test` — runs Node `node --test` on `backend/test/`. Add `*.test.js` there; no app code changes required.

When to run: before committing, and after changing backend `src/` or frontend `src/`. CI runs both on push/PR.

Testing guardrails:

- Keep `App.jsx` null-state guards (`state?.ui`, `state?.ui?.activeStepId`, and early-return effects) intact; they prevent boot/hydration/import crashes and reduce async test flakiness.
- Keep theme readability checks in place (`frontend/tests/theme-readability.test.jsx`) to protect light/dark contrast regressions.

**Lockfile and audit:** Do not run `npm audit fix --force` unless explicitly requested; it can cause lockfile churn and breaking dependency upgrades.

## Key outputs (reference)

- `install-config.yaml`
- `agent-config.yaml` (Bare Metal + Agent-Based only)
- `imageset-config.yaml` (oc-mirror v2)
- `FIELD_MANUAL.md`
- NTP MachineConfigs when NTP is set: `99-chrony-ntp-master.yaml`, `99-chrony-ntp-worker.yaml`
- Mirror-source install-config key is version-gated: `imageDigestSources` for OCP `4.14+`, `imageContentSources` for OCP `4.13` and earlier.
- If this is questioned, use installer source for the target release branch as tie-breaker (for 4.20: `pkg/asset/agent/joiner/clusterinfo.go` has `ImageDigestSources` plus `DeprecatedImageContentSources`).

## Project rules

See `.cursor/rules/` and `AGENTS.md` for AI/agent guidance. Align to official OpenShift docs for the selected version (4.20–4.21); do not store or export credentials by default.

## Governance docs map

For canonical ownership and status tracking:

- `docs/INDEX.md` (documentation authority map)
- `docs/BACKLOG_STATUS.md` (canonical backlog/status registry)
- `docs/HELPER_USAGE.md` (helper selection and usage)
- `AI_GOVERNANCE.md` (AI-assisted workflow policy)
