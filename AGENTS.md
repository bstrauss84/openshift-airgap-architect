# AGENTS — OpenShift Airgap Architect

This file is a quick "README for AI" to keep work consistent.

## Run & Build

- Docker: `docker compose up --build`
- Podman: `podman compose up --build`
- UI: http://localhost:5173
- Backend: http://localhost:4000

## Key Outputs

- `install-config.yaml`
- `agent-config.yaml` (Bare Metal + Agent-Based only)
- `imageset-config.yaml` (oc-mirror v2)
- `FIELD_MANUAL.md`
- NTP MachineConfigs: `99-chrony-ntp-master.yaml`, `99-chrony-ntp-worker.yaml` (only when NTP set)

## Project Constraints

- Align to official OpenShift docs for selected version (4.20–4.22) and encode version differences explicitly.
- **Parameter authority:** `data/params/<version>/*.json` is canonical; `frontend/src/data/catalogs/<version>/` must match. Before changing YAML field names or validation for a cataloged path, confirm against the params file.
- No credentials stored or exported by default. Helpers are user-initiated; do not persist secrets.
- Long-running operations must be observable (logs/progress/history) and safe (path validation, disk checks).

## Where Things Live

- Frontend: `frontend/src`
- Backend: `backend/src`
- Docs cache: `docs/` (saved reference docs and review notes)
- **Frontend copies of repo data:** `frontend/src/data/` only — `data/catalogs/<version>/<scenario>.json` (param catalogs, a versioned **directory**) and `data/docs-index/<version>.json` (scenario doc links, a flat **file** per minor, not a directory). Canonical sources are `data/params/<version>/<scenario>.json` and `data/docs-index/<version>.json` at repo root. Both frontend trees are **generated mirrors**: regenerate with `npm run sync-catalogs` and `npm run sync-docs-index`; never hand-edit one and never copy a mirror back over canonical.

## Architecture notes (v2.2–v2.3)

Pointers only; the contracts live in the linked documents.

- **Three workflows, separate state.** Install (wizard state), Mirroring (server-side profiles,
  `backend/src/mirroringState.js`, `docs/MIRRORING_WORKFLOW.md`) and Upgrade (server-side plans,
  `backend/src/upgradeRoutes.js` + `upgrade*.js`, `frontend/src/upgrade/`, `docs/UPGRADE_WORKFLOW.md`). Resets are scoped
  to one workflow; never add a global reset.
- **Upgrade reuses Mirroring.** Each stage is an Upgrade-owned Mirroring profile with one pinned release; runs, preflight,
  transfers and receipt go through Mirroring's handlers. Do not add a second run or transfer engine.
- **One effective operator selection per stage** (`backend/src/upgradeStageSelection.js`): the route selection evaluated
  against that stage's own scanned catalog. Every surface (YAML preview, run input, transfer, matrix verdicts) reads it.
  Unscanned or empty catalogs never exclude anything.
- **Server state drives the UI.** Components that cache a server-computed stage list re-fetch on
  `stageReadinessSig(plan)` (`frontend/src/upgrade/stageStatus.jsx`), not on `plan.updatedAt` alone: operator choices
  change stage profiles, not the plan record.
- **oc-mirror selection** (`backend/src/ocMirrorRuntime.js`): `OC_MIRROR_BIN` (admin/QA override, e.g. the QA stand-in)
  → the verified binary baked into the image → a checksum-verified download → fail. Shipping paths never set
  `OC_MIRROR_BIN`; stand-in archives are labelled SIMULATED in Upgrade. `MOCK_MODE` (development) never bypasses the
  supported-version check.
- **Bundle budget:** `cd frontend && npm run build && npm run check-size` is required before pushing (CI enforces it).
  A new lazily loaded workflow must be registered in `frontend/scripts/bundle-budget.json` `workflowEntries`, with its
  measurement; every other lazy chunk stays under the 150 KB limit.
- **Buttons** come from the `--btn-*` tokens and `components/Button.jsx` (`docs/DESIGN_SYSTEM.md` "Buttons"); never
  give a variant a per-screen background.
- **Release work** follows `docs/CONTRIBUTING.md` "Preparing a release", including its release procedure notes.

## Documentation Hierarchy

See **CLAUDE.md** for rules and **docs/BACKLOG_STATUS.md** for status.
UI contract: **docs/DESIGN_SYSTEM.md**. Version-gated field checklist: **docs/VERSION_AWARE_UI_FIELD_CHECKLIST.md**.

## Git Workflow

**User controls commits.** Provide `git add` and `git commit` commands in your response, but do not execute them.

**Do not stage or commit unless requested.**

**Do not stash, reset, restore, or clean without explicit user request.**

---

**Last Updated:** 2026-12-03
**Revision:** v2.3.0 architecture notes (Mirroring, Upgrade, oc-mirror selection, buttons)
