# OpenShift Airgap Architect — Claude Agent Instructions

This file provides durable rules and current status for AI agents working on this codebase.

---

## Product Scope

**OpenShift Airgap Architect** (workflows: Install, Mirroring, Upgrade; current release line v2.x) supports exactly these
OpenShift target minors:

- **4.20** (baseline — the version-awareness baseline, deliberately unmoved)
- **4.21**
- **4.22** (current)

4.22 was onboarded by the v2.1 Tranche 5 atomic support flip. **4.23 is unsupported.** Onboarding 4.18, 4.19 or 5.0
is planned separately and is not supported until its own atomic flip.
Cincinnati availability does not equal product support.

No fallback from an unsupported version to a supported one is allowed for catalogs, validation, preview, generated artifacts, bundle preparation, or bundle downloads.

Adding a minor is **cumulative** and never removes one. Retiring a supported minor is a standalone, human-authorized decision, never a side effect of onboarding a newer minor.

### Tool version is not target support

A CLI binary distributed from a newer Red Hat client stream does **not** extend Architect's target OpenShift support. Architect may ship or execute an `oc-mirror` labelled newer than any supported target while still supporting only the targets listed above.

Target-version rejection must remain enforced independently of tool versions, at every boundary: release selection, imported state, catalog selection, generated configuration, preview, validation, Field Guide behavior, persisted state, and the operator workflow.

Never relax a target-version guard because a tool binary came from a newer stream.

### Historical exploration is not support (v2.3.0, owner decision D-1)

The Upgrade workflow may **explore** routes between historical releases, source **and** target,
from **4.1** up to the newest supported minor (`POST /api/upgrade/explore`, "Explore older
releases"). Exploration is display only:

- It uses only real recommended edges, each from the graph of the channel the cluster is on for
  that hop (`stable-<destination minor>`), fetched from the same allowlisted host
  (`api.openshift.com`). It never synthesizes an edge or reconstructs past recommendations; it is
  labelled "as Red Hat's update graph lists it today".
- Its graphs live in a separate `explore` cache that planning, stages, ImageSetConfigurations,
  instructions, readiness and packages never read. Planning endpoints still refuse unsupported
  channels (for example `stable-4.12` → 422).
- It produces **no** stages, configurations, commands, runs or package content for releases outside
  the supported range. A route that reaches the supported range may hand its first supported
  release to normal planning ("Plan the supported part").
- Targets above the newest supported minor stay refused (422 `UNSUPPORTED_VERSION`), exactly as at
  every other boundary.

The support boundary above is unchanged by this tier.

---

## Version State Invariants

The canonical v3 state schema version fields are:

- `version.selectedMinor` (e.g., "4.21")
- `version.selectedPatch` (e.g., "4.21.20")
- `version.selectedChannel` (e.g., "stable-4.21")
- `version.locked` (boolean)

`release` is backward compatibility only.

Unknown or future schema versions (`_schemaVersion > 3`) block.

---

## Version-Aware Rules

### No Fallback Rule

If the user selects 4.23 (or any unsupported version):

- Return HTTP 422 UNSUPPORTED_VERSION
- Display recovery UI with a clear "Switch to <newest supported minor>" button
- Do not silently fall back to a supported version in any pipeline

### Shared Utilities Only

Use `shared/versionUtils.js`, `frontend/src/shared/catalogVersion.js`, and `frontend/src/shared/versionHelpers.js` for all version parsing and comparison.

**Do not** add ad hoc version parsers (split("."), substring, local regex) in production logic.

### Schema Migration Rule

Unknown schemas block at all boundaries:

- Backend: `shared/stateMigration.js` throws on `_schemaVersion > 3`
- Frontend: `frontend/src/shared/versionHelpers.js detectUnknownSchema` blocks
- API: `/api/state` validates migration before persist

---

## External tool version policy

`oc` and `oc-mirror` follow **deliberately different** rules. Do not collapse them during future maintenance.

| Tool | Policy | Channel |
|---|---|---|
| `oc-mirror` | Latest patch of the **newest supported minor**, independent of target minor | `clients/ocp/latest-<newest SUPPORTED_MINORS entry>` |
| `oc` | Latest patch **within the selected supported target minor** | `clients/ocp/latest-<minor>` |

Rationale: Red Hat directs users to a recent `oc-mirror` v2 regardless of which OpenShift versions are mirrored, whereas `oc` carries a client/server compatibility expectation tied to the target cluster release. Operator discovery additionally *requires* a recent `oc-mirror`: `--v2 list operators` does not exist in 4.21.x. Do **not** use the global `clients/ocp/latest`: on 2026-11-19 it moved to OpenShift 5.0.1, which publishes no oc-mirror artifact, and every image build failed (`docs/BUILD_TROUBLESHOOTING.md`). The oc-mirror channel is derived from `SUPPORTED_MINORS`, so it advances when a new minor is onboarded.

Both tools must always be:

1. Resolved from the official Red Hat mirror (never a hardcoded z-stream default)
2. Verified against that channel's own `sha256sum.txt` **before** use or packaging
3. Recorded with exact resolved version, SHA256, architecture, and source URL

Fail closed on download failure, missing/unparseable checksum metadata, checksum mismatch, or unsupported architecture. Never silently fall back to an older cached binary, to `--v1`, or to unverified bytes. A later rebuild legitimately resolving a newer `oc-mirror` is **intentional**, not a reproducibility defect.

Do not rewrite Field Guide guidance to claim arbitrary future `oc` clients are supported against older clusters; Field Guide target-release compatibility guidance remains authoritative.

---

## OAA Implementation-Agent Execution Contract

Follow this for any non-trivial implementation tranche.

1. **Requirement Ledger before edits.** For each requirement record: current behavior → authoritative evidence → planned change → deterministic test → manual verification.
2. **Identifiers are immutable.** Keep the user's requirement IDs (R1, R2, …) exactly as given. Never rename, renumber, merge, or reconstruct them from memory.
3. **Verify external CLI/API behavior twice.** Check authoritative upstream docs/source **and** the exact binary actually shipped or executed. Documentation alone is not evidence that the bundled binary implements the documented contract.
4. **Hypothesis ≠ root cause.** Label unproven mechanisms as hypotheses and say so.
5. **"Edited" is not "fixed."** Only claim a fix after the real user-facing path is exercised and passes.
6. **Behavior-level tests** for user-facing behavior wherever practical, not just string assertions.
7. **Findings Queue.** Record unrelated discoveries for the backlog instead of silently expanding scope.
8. **Reconcile docs last.** README and `docs/BACKLOG_STATUS.md` updates happen only after final tested behavior.
9. **No final report while background work is running.** Wait for every shell/agent task to finish.
10. **Final report maps:** requirement → implementation → test → manual verification → remaining work.
11. **Never invent or reuse backlog IDs** without reading canonical `docs/BACKLOG_STATUS.md` first.
12. **The human controls Git mutations** unless explicitly instructed otherwise.
13. **When vendor behavior varies across versions**, exact-binary validation is mandatory.

If a requirement conflicts with another requirement or with proven upstream behavior, **stop and report the conflict before editing**.

### Backlog-item relevance review (before implementing ANY canonical item)

1. Read the item's original requirement, history, evidence and existing tests.
2. Inspect current code, UI, generated outputs and the supported OCP minors.
3. Search for existing, newer or equivalent implementation.
4. Decide whether the original problem is still relevant and actually persists.
5. Reproduce what remains, or give concrete behavioral/code evidence — an untested hypothesis is not established.
6. Classify it explicitly: **still needed** · **partially implemented; narrow remaining gap** · **already implemented; verification only** · **obsolete/superseded** · **needs further evidence or owner decision**.
7. Implement only confirmed remaining work; prefer zero product-code changes when the existing implementation is already correct.
8. Preserve stronger existing architecture, security, version gates, accessibility and UX.
9. Provide regression evidence that fails on the relevant defective baseline.
10. Never change canonical statuses or create duplicate IDs merely to show progress.

### Owner UX acceptance walkthrough (every user-visible tranche)

Any tranche that changes visible UI, navigation, validation, imported/exported content, workflows or
user-facing generated documentation ships ONE brief, consolidated walkthrough for the whole tranche:

`Where to go | What to do | Previous behavior | Expected new behavior | PASS/CHANGE NEEDED`

- Group related changes; prefer representative checks over exhaustive matrices.
- Give exact steps and safe synthetic example data; cover light/dark and responsive appearance where material.
- Separate automated verification from owner approval, and name every untested scenario.
- Owner QA is complete only on the owner's actual feedback — never mark it complete otherwise.

---

## Evidence and Testing Discipline

- Mark work `done_pending_verification` until tests pass and manual checks complete
- Move to `verified_done` only after evidence is committed to git
- Cite commit SHAs, file paths, test results, and manual verification
- Never claim completion without code evidence

---

## Documentation Authority Hierarchy

1. **`docs/BACKLOG_STATUS.md`** — Single source of truth for all status claims
2. **`CLAUDE.md`** (this file) — Durable agent rules and current immediate task
3. **`docs/IMPLEMENTATION_ROADMAP_2026-05-14.md`** — Versioned roadmap

> A previous revision listed `docs/HANDOFF_PACKET.md` at position 3. That file
> has never been tracked in this repository, and `docs/LOCAL_IGNORED_DOCS_TRIAGE.md`
> classifies it as a local handoff note, "non-canonical by design", triaged
> `archive_now`. The dangling entry is removed rather than replaced: no
> substitute document is invented to satisfy a stale link.

**UI contract:** `docs/DESIGN_SYSTEM.md` is the canonical UI consistency contract.
Before adding or modifying version-gated UI fields, read `docs/VERSION_AWARE_UI_FIELD_CHECKLIST.md`.

When docs conflict, trust the order above.

---

## Git Safety Rules

### Before Committing

1. Review `git status` and `git diff`
2. Stage specific files (avoid `git add -A`)
3. Write meaningful commit message
4. Ensure tests pass
5. Check for sensitive data (`.env`, credentials)

### Destructive Operations Require User Approval

- `git reset --hard`, `git push --force`, `git checkout --` (on files)
- Deleting branches, dropping database tables, killing processes
- Force-pushing, amending published commits
- Removing or downgrading packages
- Modifying CI/CD pipelines

Run `git status` before any command that could discard uncommitted work. Stop and ask the user how to proceed.

### Never Skip Hooks

Do not use `--no-verify` or `--no-gpg-sign` unless explicitly requested. If a hook fails, investigate and fix.

---

## Claude Session Rules

### Do Not Stage or Commit Unless Requested

The user controls the commit workflow. Provide exact `git add` and `git commit` commands in your response, but do not execute them.

### Do Not Stash, Reset, Restore, or Clean Without Explicit Request

`git stash`, `git reset`, `git restore`, `git clean` are destructive. Only run after user approval.

### Do Not Discard Working-Tree Changes

If the user asks for a new task and the working tree is dirty, stop and report status. Ask the user how to proceed.

---

## Testing Requirements

### Before Marking Work Complete

1. Frontend tests pass: `cd frontend && npm test`
2. Backend tests pass: `cd backend && npm test`
3. Build succeeds: `npm run build`, and the bundle budget passes: `cd frontend && npm run check-size`
   (limits in `frontend/scripts/bundle-budget.json`; never raise them to make room, and keep at least 50 KB of eager
   headroom — load single-use code lazily instead)
4. No console errors in development mode
5. Manual verification if UI changes

### Test Coverage Expectations

- New features require tests
- Bug fixes should include regression tests
- UI changes: manual verification required
- API changes: integration tests required

### QA Environment Lifecycle

The owner's normal Compose app (project `openshift-airgap-architect-v211`, ports 4000/5173,
volume `openshift-airgap-architect-v211_backend-data`) is **protected**: never test against,
reset, rebuild, restart, stop or reuse it, its volumes or its project name.

Every QA run that creates containers, images, networks, volumes or temporary servers must:

1. Use a unique, clearly labelled QA identity (e.g. `oaa-qa-<version>-<sha7>-*`) and ports distinct from 4000/5173.
2. Use synthetic, isolated state and storage — never the owner's project or persistent volumes.
3. Record what was created (names, image IDs, ports, data paths, PIDs) and the exact cleanup command.
4. Clean up automatically when testing finishes, unless deliberately retained for owner manual QA.
5. When retained, say so prominently in the report, with the URL, tested commit SHA and a specific cleanup command.
6. Keep at most one current owner-QA environment unless more are genuinely required; never leave historical QA environments running.
7. Run E2E tests only against an explicitly selected isolated environment; fail closed rather than default to the owner's app.

Cleanup removes only the recorded QA resources; images, volumes and anything unlisted need separate owner approval.

---

**Last Updated:** 2026-12-09
**Revision:** v2.4.0 U6 — removed the stale "v2.1 (in progress)" scope line (the supported targets are unchanged:
4.20, 4.21, 4.22) and added the bundle-budget check. The v2.1 Tranche 5 note stands: the baseline is still 4.20, tool
version is still not target support, and the unsupported-version guard is unchanged.
