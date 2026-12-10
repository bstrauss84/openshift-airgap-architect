# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.4.0] - Unreleased *(not yet released — set the date when the release is tagged; it must match the tag)*

> Detailed notes: [docs/releases/v2.4.0.md](docs/releases/v2.4.0.md)

Supported OpenShift targets are unchanged: 4.20, 4.21 and 4.22.

### Added
- **Mirroring Back / Next:** a bottom footer moves through an open profile's tabs (Platform, Operators, Additional
  images, Run & transfers), like Install and Upgrade.
- **Shared step footer in every workflow:** "Back" and "Next: \<step\>". When Next is unavailable the footer says why,
  and the disabled button is linked to that text for screen readers. Install keeps "Confirm & Proceed", "Finish" and
  "Continue to Operations" where they do more than move on.
- **Compact Mirroring profile summary:** name, release, content counts, a readiness badge and the latest activity; the
  full status, readiness explanations, activity and actions are under "Profile details & activity".
- **Shared catalog status cards** in Install, Mirroring and Upgrade: one card per catalog with a text badge (Scanning… N%,
  Scanned, Finished, nothing loaded, Stopped, Failed, No longer on the server, Stop not confirmed, …) and, where the job
  is listed there, "View job in Operations".
- **Install:** a credential-source line on Operators names which pull secret the next scan uses (never the secret);
  a workspace heading; the large landing-page Install card opens Install, like Upgrade and Mirroring.

### Changed
- **Phones:** Mirroring's header scrolls away; the section tabs stay pinned with an edge fade where more tabs are
  hidden, and the selected tab is always shown in full.
- **Consistency:** headings by level (no accent bar on dialog or nested headings); flat collapsible headers with a
  hover tint and a keyboard focus ring; "Delete profile…" is an outlined red button like "Delete plan…" (the
  confirmation is unchanged); undefined colour variables, compact buttons, focus rings, dark badges and dialog action
  rows made consistent; Install's simulated scan percentage is replaced by the server's real progress.
- **README:** release announcements newest first; the historical oc-mirror build failure moved to Troubleshooting.
- **Performance:** Platform Specifics field help loads on demand (about 120 KB less code at start-up).

### Fixed
- **Job history is never deleted while something refers to it.** Install Operations "Clear completed" deleted every
  workflow's finished jobs (Mirroring runs, transfers, Upgrade history), and the automatic retention sweep deleted the
  same jobs once old. Now jobs that profiles, transfers, recovery chains or plans reference are kept, and the Install
  button ("Clear finished Install jobs…") removes only finished Install jobs and shows the real count first.
- **Imports with conflicting OpenShift release fields** (for example a 4.21 minor with a 4.22 patch) are refused with an
  explanation instead of crashing the app; a saved run already in that state opens a recovery screen.
- **A manually entered OpenShift patch** (for example 4.20.0) is kept instead of being replaced by the newest patch when
  the minor changes, and is no longer cleared when release lists are unavailable.
- **Catalog scans:** Stop is confirmed from the server in every workflow (no stale "running • 5%" after Stop); Upgrade
  route scans keep running and reconnect after navigation, and end when the plan is deleted; Install shows cancelled
  and missing scan jobs correctly, keeps scan buttons disabled while scanning, and resumes a scan after leaving the step.
- **Accessibility and layout:** keyboard focus no longer falls to the page at the last Upgrade step; no sub-pixel line
  under Mirroring's sticky header; the workflow heading and footer are no longer displaced.

### Security
- **Frontend image:** takes the fixed `libzstd` (CVE-2026-124851) and `python3` / `python3-libs` (CVE-2026-82049)
  packages from the UBI 9 BaseOS repository, alongside the existing targeted `krb5-libs` update. The build fails if any
  other package changes. Backend, JavaScript dependencies and application behaviour are unchanged.
- **Frontend and backend images:** take the fixed `openssl` / `openssl-libs` 3.5.10 (CVE-2026-107494, CVE-2026-124709;
  RHSA-2026:111466) from the UBI 9 BaseOS repository through the same guarded, targeted update. The backend update is a
  no-op on base images that already include it.

## [2.3.0] - 2026-12-03

> Detailed notes: [docs/releases/v2.3.0.md](docs/releases/v2.3.0.md)

### Fixed / Changed (owner retest, 2026-12-03)
- **Mirror & export no longer reports chosen Operators as missing:** the Offline transfer panel could keep saying
  "0 of 3 stages ready to carry … Not ready to mirror: Select at least one operator" after Operators were chosen, while
  Choose content showed them in every stage. The panel (and the stage-profile cache) fetched once when the stages were
  prepared and did not refresh when stage readiness changed; they now follow every stage's readiness as the server
  reports it. **Choose content ✓** now means every stage's content generates (no configuration blocker), not just
  "stages prepared". Generated YAML, the server's selection and the screen agree for every stage.
- **Upgrade plan header:** Rename and Delete plan… have the same size; Delete plan… is an outlined red (secondary
  destructive) button, with the same confirmation as before. Compact (`mini`) buttons have one size for every variant
  (the rename Save button was full size beside a compact Cancel).
- **Landing page:** card descriptions are never cut off (the Upgrade description was clipped at every width, and all
  three on phones); the cards grow with their text.
- **Build checks:** the frontend bundle budget distinguishes lazily loaded workflow code (the Upgrade shell, 280 KB
  limit measured from its 246 KB size) from catalog and other lazy chunks (still 150 KB), classifying chunks by the
  build manifest's source module rather than file names; the eager limit is unchanged. `npm run check-size` is now a
  required local check before pushing (a pre-push hook is provided).
- **Documentation:** README Upgrade section and screenshots for the v2.3.0 workflow (landing, route, Operators per
  minor, Mirror & export, Receive & update, light and dark); `docs/UPGRADE_OPERATOR_SEQUENCING.md` names the blocking
  cluster operator `operator-lifecycle-manager` (it said `olm`).

### Fixed / Changed (final owner corrections and release audit, 2026-12-02)
- **Buttons, one system in every workflow:** primary = filled blue; secondary = a tinted blue surface with a blue
  border that never takes the colour of the card, panel or bar beneath it (it was white on white cards, the panel's
  colour in dark mode, and transparent in Upgrade's dark theme); tertiary = blue link style; destructive = filled red
  (`#dc2626`, AA with white text; was `#ef4444`, 3.76:1). Colours come from `--btn-*` theme tokens; every variant has a
  visible focus ring; filled buttons lift 1px on hover (pointer devices only) and press on click, with no movement
  under reduced motion. `<Button variant="danger">` (Mirroring's **Stop**) now renders as destructive instead of a
  neutral secondary. Contract: `docs/DESIGN_SYSTEM.md` "Buttons".
- **Help popovers and tooltips:** bold terms are amber in every shared helper surface (light `#92400e`, dark
  `#fcd34d`); the popover's **Close** is a secondary button.
- **Upgrade Mirror registry field:** the placeholder is an example (`e.g. registry.example.com:8443/ocp`), not "Not
  set (example: …)", and the field no longer overflows or clips (its old placeholder triggered placeholder-based
  width rules); narrow screens show a shorter placeholder and the full example under the field.
- **YAML drawer:** "Left out of this stage automatically" also names route operators never added to a stage because
  its scanned catalog does not publish them (the table and the YAML already agreed).
- **Build host:** the test-only `ws` (via `jsdom`, never shipped) is 8.23.1, fixing GHSA-37g9-w4hg-h9qr (memory
  exhaustion via unbounded pong responses), found by release certification.
- **Version boundary:** with the opt-in development `MOCK_MODE`, operator scans now meet the supported-version check
  first (a persisted unsupported minor got canned "completed" scans) and mock jobs say they are not real scans.

### Fixed / Changed (owner Quick Start corrections, 2026-11-30)
- **Catalog scans:** a scan whose listing returned no packages was stored as a success, so Content said "3 of 3
  loaded" while the picker said "not scanned" and Quick Picks stayed disabled. An empty listing now fails the scan
  (nothing saved); a minor counts as scanned only when it lists packages; after a real scan the picker fills
  without a reload.
- **Platform releases only:** "What each update mirrors" — OpenShift releases only / Releases and Operators — is an
  explicit plan choice; release-only stages are valid and runnable with no dummy content (YAML, run and offline
  transfer carry the release only); empty enabled sections no longer block a stage.
- **Operators across minors:** per chosen operator, "Operators before/after updating to 4.y" from verified rules
  (ODF and Local Storage on the current minor before the next minor update; Virtualization updated after each
  platform minor, not OLM-enforced; Logging 6.5+/ACM-MCE 2.16+ no change needed); everything else stays unknown
  with a pointer to Red Hat's Operator Update Information Checker. The blocking cluster operator is
  `operator-lifecycle-manager` (not `olm`). Quick Picks include their catalog-required packages
  (devworkspace-operator; volsync-product on 4.22 ODF + DR).
- **Extra images:** one editor (Add image, Add several…, edit, Remove) for every update and for stage exceptions.
- **Route:** graph drag no longer selects text; rail arrowheads meet their line; Compute route scrolls to and focuses
  the result once.
- **Mirror & export:** one "Mirror all" at the top right of Stages; "Storage root" vs each stage's own folder shown.
- **Offline transfer:** proven to hold only allowlisted files (no workspace, cache, logs or credentials) and to stay
  verifiable after later runs.

### Changed (minimalist redesign, 2026-11-20 — supersedes the five steps below)
- **Four phases:** Plan route · Choose content · Mirror & export · Receive & update, with Back / Next that respect
  each phase's blocker and a plain-English **Terms** help. Carry across is gone: its two jobs became actions.
- **One offline transfer:** **Prepare offline transfer** builds one self-describing folder (README-FIRST.txt,
  manifest.json, SHA256SUMS, plan/, stages/<n>-<release>/; archives hard-linked; missing stages named, folder marked
  INCOMPLETE). **Receive offline transfer** (Plans panel and Receive & update) checks every file, opens the plan
  read-only and receives each stage; running it again resumes. Never signed: checksums prove integrity only.
- **Plan route:** only the chosen route's own risks, each with the affected update, who it applies to, how to check
  and what to do; a route needing an every-cluster risk is replaced by one that avoids it when possible; a changed
  graph names what changed for the route; details behind one disclosure; text wraps (it could not before); channel
  graph drag/pinch zoom; an uncached channel loads by itself on the connected side.
- **Choose content:** operators missing from a later stage's catalog are shown and decided (recorded); helper icons
  replace three explanation panels and state the operator rule truthfully (oc-mirror v2 does not add dependencies);
  extra images once for the route; a stage's differences instead of a second full picker; "in catalog" never reads
  as "verified".
- **Mirror & export:** two choices (Make an offline transfer / Copy directly to registry); one review with run
  options for all jobs plus per-stage overrides; history in a dialog; same-page "Go" actions focus their field.
- **Receive & update:** the next update leads (1 Check readiness · 2 Update · 3 Confirm, also on the disconnected
  side); one-time OSUS setup collapsed; the method choice is no longer sticky; one optional download; platform
  cluster operators vs installed OLM Operators kept apart with why / inspect / who / recheck; synthetic evidence
  labelled.
- **oc-mirror authority:** schema provenance on clients/ocp/latest-4.22 (4.22.22 verified; 37 probes re-run);
  previews no longer claim "verified with oc-mirror 4.22.19"; ppc64le/s390x configurations import; OSUS graph image
  on stage 1 explained, `updateService.yaml` applied in openshift-update-service.
- **Folders:** browsing and receiving work in any readable folder (Go to folder; system folders refused), in
  Mirroring and Upgrade.
- **Accessibility:** WCAG AA text contrast in both themes (primary buttons restored to the documented #2563eb;
  muted text darkened/lightened per theme).

### Changed (owner consolidation pass, 2026-11-19)
- **Five chronological Upgrade steps:** Route, Content, Mirror, Carry across, Update the cluster. Each says where it
  happens (connected side / carry across / disconnected side). Readiness is no longer a step: "Before mirroring" opens
  Mirror, "Before updating the cluster" opens Update the cluster. Handoff became Carry across, before the updates.
- **Content:** operators are chosen once for the whole route, through Mirroring's editor in route mode; each stage
  takes them from its own catalog. The route table is the one selected list, and can remove an operator from every
  stage. One toolbar holds the catalog status, **Check selected operators**, catalog data and pull secret, import and
  "Which button do I need?". The per-stage editor is a collapsed, stage-only advanced section.
- **Mirror:** each stage shows its archive folder, files, sizes, what to carry, the `sha256sum -c` check and the next
  action. The run review states the preflight and offers advanced run options (parallel images and layers, retries,
  timeout). A stage's storage location can be chosen before its first run. Mirroring's Prepare transfer shows the same
  "what to carry" panel.
- **Update the cluster:** checked against openshift-docs 4.20–4.22. Every method says where to run it.
  MachineHealthChecks are paused and resumed, registry trust is added to the existing ConfigMap, and the OSUS setup
  has the global pull secret step and InstallPlan approval. The CLI method skips `updateService.yaml`. Each update
  ends with a completion check. The web console tab now has real console steps.
- **Readiness on the disconnected side:** the read-only collector prints Ready / Not ready / Unable to confirm for one
  update on the bastion (`--from/--target`), so no file has to come back. Each update shows its exact command;
  without options the collector behaves exactly as before.

### Fixed (owner consolidation pass, 2026-11-19)
- **A stage that changed after it was mirrored no longer counts as mirrored.** Example: the owner's platform-only stage
  1 archive, mirrored 8 minutes before 18 operators were added. The stage now shows what the old archive lacks.
- **One gate for every stage file.** The artifacts list and Handoff package no longer label a stage "validated" when a
  run would refuse it. The package names any stage it leaves out, and now carries the readiness collector.
- Removing the last additional image switches the empty section off instead of blocking the stage.
- In a container, a storage location that is not on a mounted volume is flagged; files there are lost when the
  container is recreated.
- The 15 Versioned Copy Guard findings are resolved. Control Plane Only eligibility is now one rule in
  `shared/upgradePath.js`, instead of hard-coded minors in three places.

### Added
- **Upgrade workflow** (landing page → Upgrade): plan a supported disconnected update of OpenShift 4.20/4.21/4.22 from the
  OpenShift update graph (recommended edges only; conditional updates only in a deliberate review; one minor per update;
  per-step channel validation; Control Plane Only for eus 4.20 → 4.22), stage the release content as Upgrade-owned
  Mirroring profiles with one pinned release per ImageSetConfiguration, run them (single stage or a reviewed sequence)
  through the existing Mirroring engine with a post-run destination check, and follow OSUS (recommended), CLI or web
  console instructions that cite version-matched documentation. Evidence-based readiness, optional read-only cluster
  inventory import, labelled artifacts, and a plan package with verified offline import. See `docs/UPGRADE_WORKFLOW.md`.
- `GET /api/start-over/preview`: the exact scope of a New Install reset.
- Upgrade **Operators** tab: earlier ImageSetConfigurations (several at once; oc-mirror v2, and v1 for the basic
  fields) as optional, editable presets with per-file provenance, always labelled unverified; operator intent
  (previously mirrored / installed / requested / kept) with its confidence; add accepted operators to every stage.
- Per-stage progress steps from recorded evidence (no percentages; reduced motion respected).
- **Upgrade redesign (owner UX review):** six steps — Route, Content, Readiness, Mirror & transfer, Update the cluster,
  Handoff — with a sticky route strip; Mirroring's own operator experience embedded per stage; one plan registry and
  one memory-only credential context per plan (entered once); "Mirror this stage…" / "Mirror all N stages…" through one
  reviewed confirmation; "Open in Mirroring" with "Back to Upgrade plan"; readiness split into before mirroring /
  before updating the cluster, each check with its next action; administrator-run instructions grouped by update;
  downloads available before any update. "Import previous configuration…" replaces the Operators tab.
- **Explore older releases** (Upgrade › Route): routes between releases from 4.1 to the newest supported minor from real
  edges of each step's stable channel, exploration only — nothing is generated for unsupported releases.
- **Check my cluster's readiness** (Upgrade › Readiness): one read-only collector script (`oc get` only; no Secrets,
  tokens, pull secrets, kubeconfig contents, user names, cluster ID or server URLs) and one uploaded file populate the
  cluster checks, now including cluster operators, removed-API usage, administrator acknowledgements, operator
  maximum OpenShift versions and evidence age. Individual exports stay available under Advanced. Every check has a
  "How to check" guide with exact commands, success and failure guidance and version-matched Red Hat documentation.
- Upgrade › Content: one catalog workspace ("Catalogs for this route") for scans, channel checks and the plan's pull
  secret; the operator table is one aligned matrix with per-row details; the operator "category" is replaced by an
  optional installed/new note (it changed nothing Architect generates); clearer secondary and tertiary buttons.
- Upgrade › Content: channel suggestions from each stage's own catalog listing, reviewed and applied with Undo;
  "Check channels in every stage"; a compact sticky stage bar with catalog-scan status.
- Mirror to mirror protects existing catalog tags: oc-mirror replaces a catalog tag's content (verified on the exact
  binary), so each existing or unchecked tag needs its own acknowledgement, or the plan writes catalogs under a
  plan-specific `targetTag`.

### Changed
- **Landing page:** no global Start Over; each card shows what exists and offers only its own actions (Install:
  "Continue install →" and "New Install" in the card's footer bar). "New Install…"
  (landing, Tools, Review, unsupported-version recovery) opens one scoped confirmation rendered from the server preview.
  Opening a workflow is navigation only (the Install card no longer resets Install state when no step was visited).
- **Install reset** cancels only jobs positively tagged as Install's; Mirroring, Upgrade and unclassified running jobs are
  never cancelled; in-use temporary files are never swept; server-owned slices (Mirroring, Upgrade) are preserved by one
  shared list at every Install boundary.
- `POST /api/mirroring/start-over` is retired: 410 Gone, nothing changed (it had no UI caller).

### Fixed
- **Backend image build failed with `FATAL: no SHA256 for oc-mirror.tar.gz` (Tekton and local Podman).** Red Hat's global
  channel `clients/ocp/latest` moved to OpenShift 5.0.1, whose `sha256sum.txt` publishes no oc-mirror artifact on any
  architecture. oc-mirror is now resolved from `latest-<newest supported minor>` (today `latest-4.22`) in the image and
  for downloaded bundles. A new resolver (`backend/scripts/resolve-ocp-tool.sh`):
  - binds `release.txt` to the same `sha256sum.txt` as the tarball;
  - checks that the version belongs to the channel's minor, and that the checksum exists and is 64 hex digits;
  - verifies `--strict`;
  - extracts only the expected regular file, at mode 0755;
  - checks the ELF architecture and runs the binary.

  The image also runs `oc` and `oc-mirror` as UID 1001 during the build. Nothing falls back to unverified bytes, and TLS
  verification is unchanged. See `docs/BUILD_TROUBLESHOOTING.md`. (Same fix as the maintenance branch
  `fix/oc-mirror-channel-5.0`.)
- The Field Guide's oc-mirror download command (`…/clients/ocp/latest/oc-mirror.tar.gz`) became a 404 for the same
  reason. It now uses the guide's own minor (`latest-<minor>`).
- Upgrade: stages prepared for an earlier route were shown and could be mirrored as the current route after the route
  changed without a target change; staleness is now derived on every read, mirroring refuses a mismatched set, and
  re-preparing carries the operators of a released same-minor stage into its replacement.
- Upgrade: "Copy stage N's operators to later stages" (and adding imported operators to every stage) copied an
  earlier minor's channel verbatim, so later stages' ImageSetConfigurations asked for e.g. ODF `stable-4.20` from
  the 4.22 catalog; channels now resolve against each stage's own catalog, and the operator table shows each stage's
  selected channel, its catalog default and the verdict separately, flagging earlier copies for review.
- Upgrade: among equally short conditional routes the solver ignored risk; it now prefers routes whose risks apply only
  to matching clusters over risks that apply to every cluster, and target labels and a note on Route explain why a
  target is reachable only through a conditional update (verified against the live graph, 2026-11-19).
- Upgrade: catalog scans restarted on revisits and duplicated (automatic scanning before the cache status loaded, no
  in-flight guard, failed minors retried); the server also reuses a running scan of the same catalog.
- Upgrade: the stage's "Download it" was enabled for a stage that could not generate; it now says why and enables
  itself when the stage becomes valid. The registry credential helper no longer looks like a login form to browser
  password managers.
- **N4:** every oc-mirror run path re-applies the preflight's destination-credential and trust rules on the server;
  anonymous destination access is an explicit choice (`destinationAuth: "anonymous"`).
- Runs also enforce the preflight's **source (Red Hat) pull-secret** rule on the server for Red Hat content; disk to
  mirror needs none.
- **N7:** the export-streaming scaling test is robust to concurrent allocations.
- A stage's operator selection could be saved into another stage's profile after switching stages (F1).
- Upgrade release dropdowns could look as if only their arrow opened them (the Target list was disabled during a
  round trip and then replaced, closing a just-opened popup); reachable targets are now computed immediately.
- Registry references are validated wherever they enter the server: a scheme, `@`/user name, password, token, query or
  spaces is refused, so a credential can never be stored or printed as part of one.
- The Upgrade YAML drawer showed "No ImageSet configuration available yet" although every stage had a validated
  configuration (stage-named files were passed to a drawer mode that reads only `imageset-config.yaml`). It now
  previews the selected stage live — the same file as its download and the Handoff package.
- The Upgrade operator matrix no longer shows "New: requested for installation" for operators nobody classified (a
  hardcoded fallback), and no longer shows a selected or copied channel as if it were catalog data: each stage cell
  shows that stage's catalog evidence. Bulk classification with Undo and coordinated catalog scans across the route
  were added.
- Upgrade checkboxes sit beside their labels; Upgrade labels sit next to their controls; long select values are not
  truncated; no sideways scrolling at 390/375 px.

### Documentation
- README: the v2.0.0 repository-root build context for existing Tekton/OpenShift Builds pipelines.
- `docs/MIRRORING_WORKFLOW.md`: M1–M7 recorded as released in v2.2.0; v2.3.0 changes affecting Mirroring.
- `docs/N5_TOOL_REDISTRIBUTION_ASSESSMENT.md`: third-party notice assessment for oc/oc-mirror (no redistribution enabled).

### Deployment diagnostics and documentation
- In a Kubernetes pod (`KUBERNETES_SERVICE_HOST` set), a loopback-only backend bind now logs a warning that the
  probes and the Service will get "connection refused", and names the fix. What is bound is unchanged.
- `DATA_DIR … is not writable` now explains the common OpenShift case: the volume is group-writable for a GID the
  pod does not carry, so there is no fsGroup. It points to the OpenShift overlay or a pod-level `fsGroup`. The check
  still fails closed.
- The README's production quick start applied the base manifests on OpenShift too. It now separates
  `oc apply -k manifests/openshift/` from the plain-Kubernetes base. `manifests/README.md` gains
  "Troubleshooting in-cluster startup".
- No release has been validated on a real Kubernetes or OpenShift cluster; see the release notes.

### Release tooling
- CI builds the backend image on every push to `main` and `develop` (`scripts/smoke-backend-container.sh`) and checks
  `oc` / `oc-mirror` as UID 1001; it used to build only the frontend image.
- Every release must pass both the non-containerized local build and the local Podman build of both images;
  `verify-release-closeout.mjs` refuses a release without `docs/releases/build-matrix/v<version>.json` for the tagged
  commit. The record must also show the frontend image starting as UID 1001 and as an arbitrary UID
  (`startsNonRoot`), and `identity-matrix.sh` passing (`identityMatrix`).
- CI also builds and starts the frontend image with Podman/Buildah, not only Docker. It runs the backend
  startup-identity matrix, which now includes PVC group cases (a `0:G 2775` volume with and without the kubelet's
  fsGroup, emulated with `--group-add`), under Podman.

### Security
- The frontend image installs `krb5-libs` `1.21.1-10.el9_9.2` from the UBI 9 repositories. The `ubi9/nginx-124` base
  image ships `1.21.1-10.el9_8.1` (14 HIGH CVEs).

## [2.2.2] - 2026-11-19

> Detailed notes: [docs/releases/v2.2.2.md](docs/releases/v2.2.2.md)
>
> An emergency PATCH release on top of 2.2.1: backend image builds failed because Red Hat's global `latest` client
> channel (now OpenShift 5.0.1) publishes no oc-mirror. OpenShift support is unchanged (4.20, 4.21, 4.22), and so are
> dependencies and base images. Rebuild the images with `podman compose up --build -d` / `docker compose up --build -d`.

### Fixed
- **Backend image build failed with `FATAL: no SHA256 for oc-mirror.tar.gz` (Tekton and local Podman).** Red Hat's global
  channel `clients/ocp/latest` moved to OpenShift 5.0.1, whose `sha256sum.txt` publishes no oc-mirror artifact on any
  architecture. oc-mirror is now resolved from `latest-<newest supported minor>` (today `latest-4.22`) in the image and
  for downloaded bundles. A new resolver (`backend/scripts/resolve-ocp-tool.sh`):
  - binds `release.txt` to the same `sha256sum.txt` as the tarball;
  - checks that the version belongs to the channel's minor, and that the checksum exists and is 64 hex digits;
  - verifies `--strict`;
  - extracts only the expected regular file, at mode 0755;
  - checks the ELF architecture and runs the binary.

  The image also runs `oc` and `oc-mirror` as UID 1001 during the build. Nothing falls back to unverified bytes, and TLS
  verification is unchanged. See `docs/BUILD_TROUBLESHOOTING.md`.
- The Field Guide's oc-mirror download command (`…/clients/ocp/latest/oc-mirror.tar.gz`) became a 404 for the same
  reason. It now uses the guide's own minor (`latest-<minor>`).

### Deployment diagnostics and documentation
- In a Kubernetes pod (`KUBERNETES_SERVICE_HOST` set), a loopback-only backend bind now logs a warning that the
  probes and the Service will get "connection refused", and names the fix. What is bound is unchanged.
- `DATA_DIR … is not writable` now explains the common OpenShift case: the volume is group-writable for a GID the
  pod does not carry, so there is no fsGroup. It points to the OpenShift overlay or a pod-level `fsGroup`. The check
  still fails closed.
- The README's production quick start applied the base manifests on OpenShift too. It now separates
  `oc apply -k manifests/openshift/` from the plain-Kubernetes base. `manifests/README.md` gains
  "Troubleshooting in-cluster startup".
- No release has been validated on a real Kubernetes or OpenShift cluster; see the release notes.

### Release tooling
- CI builds the backend image on every push to `main` and `develop` (`scripts/smoke-backend-container.sh`) and checks
  `oc` / `oc-mirror` as UID 1001; it used to build only the frontend image.
- Every release must pass both the non-containerized local build and the local Podman build of both images;
  `verify-release-closeout.mjs` refuses a release without `docs/releases/build-matrix/v<version>.json` for the tagged
  commit. The record must also show the frontend image starting as UID 1001 and as an arbitrary UID
  (`startsNonRoot`), and `identity-matrix.sh` passing (`identityMatrix`).
- CI also builds and starts the frontend image with Podman/Buildah, not only Docker. It runs the backend
  startup-identity matrix, which now includes PVC group cases (a `0:G 2775` volume with and without the kubelet's
  fsGroup, emulated with `--group-add`), under Podman.

### Security
- The frontend image installs `krb5-libs` `1.21.1-10.el9_9.2` from the UBI 9 repositories. The `ubi9/nginx-124` base
  image ships `1.21.1-10.el9_8.1` (14 HIGH CVEs).

## [2.2.1] - 2026-11-06

> Detailed notes: [docs/releases/v2.2.1.md](docs/releases/v2.2.1.md)
>
> A PATCH release on top of 2.2.0 that corrects the 2.2.0 known issue. OpenShift support is unchanged (4.20, 4.21,
> 4.22), and so are dependencies and base images. Rebuild the images with `podman compose up --build -d` /
> `docker compose up --build -d`.
>
> **Certification.** No certification result is stated here. The 2.2.0 verdict and risk acceptance do not carry over.

### Fixed

- **Mirroring runs failed in the backend container (2.2.0 known issue).** `oc-mirror` was installed as `0751` owned by
  uid 984. The non-root backend user could execute it but not read it, so each run's plan failed with `EACCES`. The
  image now installs `oc` and `oc-mirror` owned by root with mode `0755`; downloads, checksums and binaries are
  unchanged.
- The backend test scripts run on Node 22 as well as Node 20 (they passed a bare directory to `node --test`).

### Added

- A certification gate on the final backend image, run as the application user: read, hash and execute `oc-mirror`
  and `oc`, and the backend's own resolve-and-hash path.
- `scripts/release/verify-release-closeout.mjs`: live release-closeout verification. Release documents can record a
  release as closed only with its passing record (`docs/releases/closeout/`).

### Changed

- The certification `tests` axis runs the suites without the candidate image-name variables.

## [2.2.0] - 2026-11-05

> Detailed notes: [docs/releases/v2.2.0.md](docs/releases/v2.2.0.md)
>
> **Known issue (added 2026-11-06):** Mirroring runs fail in the backend container with `EACCES` on
> `/usr/local/bin/oc-mirror` (the non-root backend user can execute it but not read it). Install and scans are not
> affected. **Fixed in 2.2.1** (released 2026-11-06); see the release notes.
>
> A MINOR feature release on top of 2.1.2: it adds **Mirroring**, a second workflow beside Install that plans and
> runs oc-mirror v2 without an install. OpenShift support is unchanged (4.20, 4.21, 4.22; later versions are
> refused). Plain `podman compose up --build -d` / `docker compose up --build -d` is still the supported way to build
> and run it. Full guide: [docs/MIRRORING_WORKFLOW.md](docs/MIRRORING_WORKFLOW.md#part-a--user-guide).
>
> **Lab-tested, not yet customer-accepted.** The three Mirroring workflows passed lab tests with the real oc-mirror
> 4.22.19 against synthetic registries. Mirroring an OpenShift release payload or real Red Hat operator content end to
> end, production registries as destinations, and customer RHEL 9 / Podman 4.9.4 / FIPS hosts have not been
> demonstrated.
>
> **Certification.** This file does not state a certification result for 2.2.0. Any verdict belongs to a run bound to
> the exact released commit and is published with that release's evidence on the Releases page. Earlier verdicts and
> owner risk acceptances do **not** carry over. The base images are unchanged, so earlier image findings are **not**
> resolved by this release.

### Added

- **Mirroring workflow**:
  - **Profiles** — independent profiles, separate from Install, each with its own content, its own locked OpenShift
    release, its own storage location and its own history.
  - **Content** — the OpenShift platform release, operators and additional images, in any combination.
  - **Operators** — catalog discovery (scan of the Red Hat, Certified and Community catalogs) and a live catalog check
    of the selected packages, channels and version ranges. The same Scenario Quick Picks as Install.
  - **Import** — existing ImageSetConfiguration files can be imported, with bounded, strict validation.
- **ImageSetConfiguration preview** — a labelled DRAFT while a profile is incomplete, then the validated file. Install
  and Mirroring share one oc-mirror v2 structural check.
- **Three oc-mirror workflows** — mirror to disk, disk to mirror and mirror to mirror. Each sits behind a structured
  preflight and writes an immutable run plan. One oc-mirror run at a time per server.
- **Connected → disconnected transfer:**
  - **Prepare transfer** writes `SHA256SUMS`, the exact configuration and its provenance, and checks archived blobs and
    catalog pinning.
  - **Receive transfer** verifies every file before anything is loaded.
  - **Order checks** — gaps and rollbacks are refused; **Full transfer** repairs a gap.
  - **Disk to mirror** uses the received configuration byte for byte, with network confinement.
- **oc-mirror build check on receipt** — compares the disconnected side's oc-mirror with the SHA-256 recorded in the
  transfer. It is advisory and never blocking, and it is not a FIPS statement. Tools are not bundled into transfers.
- **Credentials:**
  - the Red Hat pull secret stays in page memory per profile (or the mounted secret, when switched on);
  - destination credentials are entered per run, and **Help me generate** builds them in the browser;
  - anonymous access is available for registries without login;
  - nothing is stored.
- **Storage location per profile** — any directory the server can write, with **Browse…**. `OAA_MIRROR_STORAGE_ROOT`
  sets the default.
- **Operations** for Mirroring:
  - every run, transfer, receipt, catalog check and profile-started scan, with outcome, checksums, command (credentials
    hidden), related operations and log;
  - **Run the same again** for runs that stopped for a temporary reason, with result checks and scoped signature
    retries.
- **Enterprise deployment:**
  - `docs/ENTERPRISE_PODMAN_DEPLOYMENT.md` and `scripts/deploy/oaa-deploy.sh` (staged preflight, build, up and verify);
  - an optional `oaa_build_ca` build secret for HTTPS-inspecting proxies;
  - clearer tool-download failure messages;
  - an optional Mirroring storage volume in `docker-compose.yml`.

### Changed

- The landing page offers **Mirroring**. The Install recovery screen for an unsupported minor also offers **Open
  Mirroring**. Install and Mirroring share the Tools drawer and **Home**.
- Field Manual FIPS checklist: points to Red Hat's FIPS-capable installation program (`openshift-install-fips`) and no
  longer claims oc-mirror builds are FIPS-capable. Only that sentence changes, and only for FIPS-enabled configurations.
- Generated SSH public keys carry the neutral comment `openshift-airgap-architect-generated` instead of the server's
  `user@hostname`. Pasted keys keep their own comment.

### Fixed

- **Run oc-mirror (Install):**
  - the cache directory is used for every workflow;
  - `--since` is passed for mirror to disk only, and its hint names the accepted `yyyy-MM-dd` format;
  - external ImageSetConfiguration files are no longer always blocked by preflight;
  - parallel images and layers are limited to 1–10.
- Archive size must be a whole number of GiB, at least 1. oc-mirror refuses fractions.
- Locking the Install release saves pending selections first, and an incomplete selection is refused.
- Install Start Over no longer cancels Mirroring runs or touches Mirroring profiles.
- The Trust & Proxy proxy fields no longer scroll sideways off the screen.
- Tall dialogs scroll inside themselves.

### Security

- Backend dependency updates for published advisories: `undici` 7.30.1, `zod` 4 (from 3), `body-parser` 1.20.9
  (override). Request schemas now bound every collection.
- Catalog downloads verify TLS against the same trust oc-mirror uses and check every manifest and blob against its
  digest. Mirroring credentials are never persisted.

## [2.1.2] - 2026-10-22 *(provisional date — set at release preparation; confirm it matches the tag)*

> Detailed notes: [docs/releases/v2.1.2.md](docs/releases/v2.1.2.md)
>
> A PATCH release on top of 2.1.1: two credential-exposure fixes and seven maintenance
> fixes. OpenShift support is unchanged (4.20, 4.21, 4.22). Plain
> `podman compose up --build -d` / `docker compose up --build -d` is still the supported
> way to build and run it.
>
> **Credential exposure in exported files.** Bundles or files exported with 2.1.0 or
> 2.1.1 in the situations described under *Security* may contain real credentials.
> Securely delete those copies, including any that were already distributed, and rotate
> the credentials they contained.
>
> **Certification.** This file does not state a certification result for 2.1.2. Any
> verdict belongs to a run bound to the exact released commit and is published with that
> release's evidence on the Releases page. The 2.1.1 certification verdict and the owner
> risk acceptance do **not** carry over to 2.1.2. This patch changes no base images or
> dependencies, so the earlier image findings are **not** resolved by it.

### Security

- **Per-file Download in the YAML preview ignored Export Options (DOC-230, Medium).**
  This is reachable in the normal UI. The **Download** button on a single file in the
  preview drawer saved the file with the pull secret, BMC/vCenter/Nutanix passwords,
  proxy `user:password` and SSH key included. This happened even with every credential
  switch off and the values masked on screen. Downloads now follow the same Export Options
  as the bundle, produce the same bytes as the bundle copy, and fail closed. Affects 2.1.0
  and 2.1.1.
- **Proxy credentials in the high-side runtime package (DOC-229, Low).** The runtime
  package switch is **hidden** in 2.1.x, so this was reachable only through imported or
  API-supplied state that already had the package enabled. In that case, a
  `user:password` embedded in a proxy URL was written in plaintext to
  `runtime-package/payloads/imported-run.bundle.json` in the bundle. It is now removed
  unless credentials are explicitly included. Affects 2.1.0 and 2.1.1.

### Fixed

- **Export Options "Proxy values" and "SSH public key" switches now take effect**
  (DOC-177). Turning off Proxy values replaces the configured proxy values in the bundle
  with `REPLACE_WITH_…` markers. Turning off SSH public key omits the optional `sshKey`.
  Both switches still default to on.
- **Imported host addresses in a disabled IP family are reported, not silently
  dropped** (DOC-219). A warning offers "Remove unused IPv4/IPv6 values". An IPv6-only
  cluster's `rendezvousIP` now comes from the IPv6 address. Previously it used a
  leftover IPv4 address or a generic fallback.
- **No fabricated OpenShift "4.0" documentation links** (DOC-203). Documentation links
  appear only for a selected, supported version.
- **The Field Guide no longer treats an unanswered ping as proof that a VIP is free**
  (DOC-148). It now asks you to confirm the address reservation in your IP address
  management records, citing Red Hat's guidance.
- **AWS GovCloud region dropdown stays single-line** after a region is selected
  (DOC-228).
- **The post-import notice lists exactly what an imported run must re-enter**, above
  every step (PHX-033, PHX-035). It replaces a Blueprint-only note that falsely claimed
  the SSH key and certificates were dropped. Every configured vCenter must now have
  credentials.
- **Installer extraction that runs out of disk space now says so.** The message names
  the directory, instead of showing raw `tar` output such as "Wrote only 2048 of 10240
  bytes". This affects the AWS AMI lookup, for example.

### Developer

- End-to-end tests refuse to run unless an isolated environment is explicitly
  selected, so a plain `npm run test:e2e` can no longer reset a running instance on
  ports 4000/5173.
- Regression tests for cloud availability-zone entry (DOC-115). No production change.

## [2.1.1] - 2026-10-21 *(provisional date — set at release preparation; confirm it matches the tag)*

> Detailed notes: [docs/releases/v2.1.1.md](docs/releases/v2.1.1.md)
>
> A PATCH release on top of 2.1.0. OpenShift support is unchanged (4.20, 4.21, 4.22).
> Plain `podman compose up --build -d` / `docker compose up --build -d` remains the
> supported way to build and run it, with no Git revision required for any feature.
>
> **Existing v2.1.0 installations may not automatically detect v2.1.1.** Their update
> check was incomplete and could not raise the update banner. Update manually using
> [docs/UPDATING.md](docs/UPDATING.md).
>
> **Certification.** This file does not state a certification result for 2.1.1. Any
> verdict for 2.1.1 belongs to a run bound to the exact released commit, and it is
> published with that release's evidence on the Releases page. The v2.1.0 certification
> evidence, verdict and owner risk acceptance do **not** carry over to 2.1.1. The patch
> changes no base images or dependencies, so the v2.1.0 findings (including the failing
> `image-vulnerabilities` axis) are **not** resolved by it.

### Fixed

- **Update notifications restored.** The installed version is compared with the newest
  published, stable GitHub Release of `APP_REPO`.
  - Drafts, prereleases, older or equal releases, and data naming another repository are
    never offered.
  - The Git revision and branch heads are not consulted.
  - Offline, timeout, rate-limit and malformed responses report "unavailable", never
    "up to date".
  - `CHECK_UPDATES=false` makes no request.
  - This trusts GitHub's published-release API state; no signature or checksum
    verification is performed.
- **Update banner and Tools → About** name the published and installed versions. The
  About status no longer disappears inside the wizard. A failed status request reads
  "unavailable" rather than "disabled".
- **Truthful build identity.** About and Tools show the application version and build
  date. The revision appears only when it is known. A missing revision no longer produces
  "(dev)", "dev build" or "Build unknown". The configured `APP_BRANCH` is no longer shown
  as the build's branch. The startup banner and feedback issue drafts were corrected to
  match.
- **Repository address corrected.** The stale `billstrauss/` URL (a 404) is replaced by
  `bstrauss84/` in generated `install-config.yaml` / `agent-config.yaml` headers, the
  Field Guide footer, the banners and the About dialog.
- **Documentation.** README and `docs/UPDATING.md` no longer present `APP_GIT_SHA` as
  needed for update checks.

### Changed

- **`GET /api/update-info`:**
  - New field: `installedVersion`.
  - `releaseIdentity` now carries the newest eligible release.
  - The `development-branch-ahead` status is retired.
  - `latestSha` is always `null`, and `isOutdated` equals `urgent`.

### Known issues

- **AWS GovCloud region dropdown can render too tall** at some widths after a region is
  selected (DOC-228; also present in 2.1.0). It is cosmetic only.

## [2.1.0] - 2026-10-20 *(provisional date — set at freeze; confirm it matches the tag)*

> Detailed notes: [docs/releases/v2.1.0.md](docs/releases/v2.1.0.md)
>
> Delivered as **source plus a Docker/Podman Compose deployment** — build the two
> images locally and run `docker compose up --build`. No prebuilt images are
> published.
>
> API authentication is now **implemented**: the backend enforces identity, an origin
> allowlist and CSRF defence, and refuses to start in an unsafe configuration. Local
> Compose runs unauthenticated and bound to loopback by design — a single-user
> developer configuration, not something to publish on a network.
>
> The Kubernetes and OpenShift manifests under `manifests/` carry a full authenticated
> topology (built-in OpenShift OAuth in front of a single Route, a same-origin `/api`
> proxy, no backend Route, a NetworkPolicy and a shared secret so the proxy cannot be
> skipped). Applying them is **outside this release's delivery scope**; the procedure
> and the post-deploy checks are in `manifests/README.md`. Clusters configured for
> direct external OIDC are not supported by that mode and the backend refuses to start
> rather than failing at login.
>
> A review on **2026-10-19** found and closed five defects in that implementation
> before any of it shipped: the server bound every interface while the guard checked
> an unused variable; the overlay would have blanked the operator's proxy Secret on
> re-apply; nginx served the pre-authentication port on the pod IP while attaching the
> backend's shared secret; a Route annotation named a CA-injection mechanism that does
> not apply to Routes; and the nginx DNS resolver named a Service that does not exist
> on OpenShift. Details in
> [docs/BACKLOG_STATUS.md](docs/BACKLOG_STATUS.md) and the ledger at
> `docs/releases/evidence/REQUIREMENT_LEDGER_AUTH_CORRECTIONS_20261019.md`.
>
> **The shipped images carry unresolved vulnerabilities and the scan reports it.**
> The `image-vulnerabilities` axis **FAILs**, and that failure is reported rather than
> waived. The findings split two ways: some are inside Red Hat's `oc` and `oc-mirror`,
> which this project ships verbatim and cannot patch — owner-accepted inherited risk,
> recorded per artifact — and the rest are UBI base-image packages, accepted only on a
> dated no-fix classification. Neither is a clean scan.
>
> **The numbers move with the vulnerability database and with the commit being
> scanned.** The most recent measurement before this freeze, on the earlier candidate
> `bb9ace88` on 2026-10-20, was backend 1 critical / 110 high and frontend 0 critical /
> 48 high, of which 56 were vendor-owned. Those are **historical evidence from an
> earlier candidate, not certified counts for the released image** — the final figures
> come from the scan bound to the released commit.
>
> The raw scanner output, the SBOMs, the vendor risk disposition and a `SHA256SUMS`
> are the release evidence set. Check the GitHub Releases page for the tag to see
> whether they have been published and to verify them; see
> [SBOM and provenance](docs/security/SBOM_AND_PROVENANCE.md).
>
> No container images are published — build them locally. No signing exists.

### Added

**OpenShift 4.22 support** — the supported set is now **4.20, 4.21 and 4.22**. 4.23 and
later are rejected deterministically, as 4.22 previously was.

- Full 4.22 parameter catalogs for all twelve platform and install-method combinations
- 4.22 Field Guide content and documentation index, with 4.22-correct documentation links
- 4.22 operator catalog handling and trust-bundle policy support
- Built and verified against the exact released 4.22.16 installer, checksum-verified before use

**New bare-metal setting:** provisioning network gateway
(`platform.baremetal.provisioningNetworkGateway`) for installer-provisioned bare-metal
clusters on 4.22 and later. Applies only when the provisioning network is Managed.
Validated for IPv4 and IPv6 against Red Hat's documented rules — inside the provisioning
network, outside the DHCP range, and distinct from the cluster provisioning IP.

**Architecture enforcement at generation.** Unsupported platform/architecture
combinations are now refused when configuration is generated, not only hidden in the UI.
This affects configurations saved by v2.0.0 that contain combinations the product does
not support, such as vSphere on arm64.

### Fixed (upgrade safety)

- **Tools → Export Run no longer exports a stale snapshot.** Export downloads the
  server's copy of the run, but edits reached the server through a 600 ms debounce,
  so exporting immediately after an edit produced a file that silently predated it —
  precisely the file an operator would restore from after updating. The export now
  flushes any pending save first. Save failures, which were previously swallowed
  entirely, now surface and **cancel** the export rather than emit a backup that
  does not match what is on screen.

- **The update banner no longer reports an update that does not exist.** It fired on
  `isOutdated`, which only means "the configured branch head differs from this
  build". At the time no GitHub Release had been published and `APP_BRANCH` defaulted
  to `main`, which still pointed at the v1.7.1 commit — so a running v2.1 build was
  told to update to something five months *older* than itself. The check now reports a distinct state (`up-to-date`,
  `development-branch-ahead`, `offline`, `unknown`, `disabled`, or
  `published-supported-update`), and only a **verified published release** raises
  the urgent banner. No trusted release-identity source exists yet, so that state
  is unreachable and the urgent banner is fail-closed by design.

- **The urgent banner now carries the backup guidance it always should have.** It
  names Tools → Export Run before updating and Tools → Import Run afterwards, states
  that credentials are excluded and must be re-entered, and distinguishes the run
  JSON from the generated bundle ZIP. It previously said only "See Tools → About for
  update steps", and Tools → About contained no update steps.

- **Removed an unreachable second copy of the export path.** `ReviewStep.jsx` carried
  its own `exportRun()` that called `/api/run/export` without flushing. It was dead —
  the identifier appeared exactly once, its own declaration — so it was never a live
  defect, but it was a working copy of the bug waiting to be wired up. It and its
  now-unused helpers are gone, and a guard test pins that exactly one source file
  reads that endpoint and that it flushes first.

- **Corrected the documented build-SHA mechanism.** `README.md`, `docs/UPDATING.md`
  and `docs/API.md` claimed that building from a git clone yields a real build SHA.
  It does not: `.dockerignore` excludes `.git/`, so `APP_GIT_SHA` must be passed from
  the host or the SHA is `unknown` and update checks cannot run at all. `docs/API.md`
  also documented `/api/update-info` response fields that the endpoint has never
  returned.

### Changed

- **Operator Quick Picks follow the selected OpenShift version.** The ODF presets gain
  the packages Red Hat's 4.22 documentation adds (`ocs-tls-profiles`, and
  `odr-volsync-plugin-operator` for disaster recovery).
- **OpenShift AI preset at 4.22** no longer requests `rhods-prometheus-operator`, which
  does not exist in Red Hat's 4.22 catalog. 4.20 and 4.21 are unchanged. No replacement
  was substituted.
- **Service Mesh preset** no longer requests `jaeger-product`. Red Hat removed the
  Jaeger operator from its catalog and ended support before any version this tool
  supports. The preset is now `servicemeshoperator` and `kiali-ossm`; distributed
  tracing is a separate, optional concern.
- **Switching OpenShift versions** consistently re-applies the new version across
  catalogs, documentation, architecture options, operator state and the preview.
  Settings that exist only in a newer release are retained in your configuration but
  neither shown nor written out while an older version is selected.
- Configurations whose version fields contradict each other now produce a readable
  configuration error instead of a generic server error. Nothing is generated either
  way.

### Fixed

- Corrected Day-1 SR-IOV host network generation: the virtual-function count is now
  emitted under the documented `ethernet.sr-iov` structure. It was previously placed at
  the wrong level, which OpenShift rejects for the whole host network configuration, so
  an Agent-based install would fail. Saved configurations regenerate correctly with no
  user action. Affected v2.0.0 equally.
- A stale provisioning-network-gateway value no longer blocks generation after the
  provisioning network is switched to Unmanaged or Disabled — modes in which OpenShift
  ignores the field and the UI hides the control, leaving no way to correct it.
- Operator presets no longer silently drop packages missing from a catalog; every
  package a preset names now resolves.
- The end-to-end test harness verifies which application build it is testing and
  refuses to run against a mismatched one.

### Security

- Credential handling and export sanitisation re-certified across all three supported
  versions.
- Error responses for invalid configurations verified to contain no credentials, server
  file paths or stack traces.
- Production dependency audits clean for backend and frontend.

**Removed: `POST /api/bundle.import`** (now `410 ENDPOINT_WITHDRAWN`). The archive
validation endpoint was an unauthenticated decompression denial of service: the only
ingress exempt from the 10 MB JSON cap, it accepted 512 MiB and inflated every entry
into memory synchronously, so a small compressed body cost roughly a gigabyte of RSS
and seconds of blocked event loop, starving the `/api/health` liveness probe. No UI,
CLI or documented workflow used it, so there is no user-visible loss. The validator
itself is unchanged and still covered by tests; re-exposing it is tracked as DOC-127
and requires much lower limits, a compression-ratio cap and a concurrency bound.

**Removed: `GET /api/secrets/rh-pull-secret/content`** (now `410 ENDPOINT_WITHDRAWN`).
It returned the operator's full mounted Red Hat pull secret to any caller, and the
OpenShift overlay publishes the backend on a Route with no authentication. The secret
is no longer sent to the browser at all. The `{ available: boolean }` probe is kept, so
the UI still reports that a mounted secret exists; mirror operations authenticate with
it server-side via `rhAuthSource: "mounted"`.

**Fixed: directory read via bundle export.** `mirrorWorkflow.archivePath` (or
`.outputPath`) from the request body was archived verbatim into the returned ZIP with no
boundary check, which could exfiltrate the data directory — where a mounted pull secret
lives — `/run/secrets`, or a service-account token directory.

The export boundary is now a filesystem boundary rather than a string comparison. Every
path is canonicalised with `realpath` before comparison, the target must be a strict
subdirectory of the **application data directory**, and the whole tree is walked: any
symbolic link and any file whose name looks like credential material is refused. An
unsafe path now fails the request with a `400` **before any response headers commit**,
instead of returning a ZIP with a silent omission.

Two deliberate narrowings, which may affect existing setups:

- `/tmp` is no longer an exportable root. It is still browsable, but recursively
  archiving a world-writable directory into an unauthenticated download is not
  defensible. Point `mirrorWorkflow.archivePath` at a subdirectory of the data
  directory (the product default already does).
- A mirror-output directory that contains credential-shaped filenames is refused
  outright, naming the offending entry, rather than being exported without it.

The earlier changelog entry for this claimed "arbitrary directory read" was closed by a
lexical prefix check plus a four-name blacklist. That was not accurate: a symlink
lexically inside an allowed root, a symlinked parent, and any differently-named
credential all defeated it. Each is now covered by an end-to-end test that inspects the
returned bytes.

**Fixed: pull secrets stored in plaintext and served by `/api/jobs`.** The oc-mirror run
request body was persisted verbatim into job metadata in SQLite — contradicting the
"pull secrets never persisted to disk" contract — and `GET /api/jobs` and
`GET /api/jobs/:id` returned the whole row to unauthenticated callers. Request bodies
are now credential-stripped before storage, and the shared sanitiser now recognises the
`rhPullSecret` and `mirrorPullSecret` spellings it previously missed.

**Fixed: JSON Run import persisted credentials.** `POST /api/run/import` sanitised with
the *export* sanitiser before persisting, which only blanks four `credentials.*` fields.
An imported run therefore wrote `credentials.sshPrivateKey`, every `platformConfig.*`
password, `hostInventory.nodes[].bmc.password` and userinfo embedded in a proxy URL into
stored state, from which `GET /api/state`, `GET /api/run/export` and
`POST /api/run/duplicate` served them back. It now uses the same persistence-grade
sanitiser as `POST /api/state`. This matters for upgrades specifically, because the
recommended path is Export Run → upgrade → Import Run.

Consequence for operators: **a re-imported run no longer carries credentials, so
credentials must be re-entered after importing.** Non-sensitive configuration, proxy
*endpoints* (minus any embedded userinfo) and v1/v2 → v3 migration are unaffected.

> **Not fixed, and release-blocking:** the backend still has **no authentication on any
> route** and unrestricted CORS, while the OpenShift overlay publishes it on a public
> Route. Several endpoints remain able to run privileged work with mounted credentials
> for an anonymous caller. See the Tranche 8 handoff; this requires a deployment-topology
> decision and is not closed by the fixes above.

### Known limitations

- Human QA is not yet complete; this release is not final.
- Host networking supports a documented subset of NMState, not all of it. Advanced bond
  options beyond bond mode and bond members (for example `xmit_hash_policy`,
  `lacp_rate`, `updelay`, `downdelay`) remain unavailable, as does the `balance-xor`
  bond mode. Unchanged from v2.0.0 and identical across 4.20, 4.21 and 4.22.
- Bare-metal IPI host networking is limited to a single ethernet interface with an IPv4
  address, DNS and a default route; bond, VLAN, IPv6 and MTU are Agent-based only.
- The Service Mesh preset no longer includes distributed tracing; add the Tempo and
  OpenTelemetry operators manually if you need it.

---

## [2.0.0] - 2026-09-18

> Detailed notes: [docs/releases/v2.0.0.md](docs/releases/v2.0.0.md) ·
> Upgrading from v1.x: [Migration Guide](docs/MIGRATION_GUIDE_v1_to_v2.md)
>
> **Date correction.** The 2026-09-18 above is the date v2.0 scope was declared closed
> (commit `8cb53ad`). The annotated `v2.0.0` tag was created **2026-10-06** and points
> at `09703fa`. The heading date is left as written to preserve the historical entry.
> There is **no GitHub Release** for v2.0.0 — a tag is not a release page, and no
> artifact, SBOM or checksum file was ever published. See
> [SBOM and provenance](docs/security/SBOM_AND_PROVENANCE.md).

### Breaking Changes

**Version Support Scope:** OpenShift Airgap Architect v2.0.0 supports exactly:
- **4.20** (baseline)
- **4.21** (current)
- **4.22 and later are unsupported** — deterministic rejection at all boundaries (UI, HTTP 422, generation, Field Guide)

**State Schema:** v3 (automatic migration from v1/v2). Exports use manifest schema 1.0.0 with state schema v3 and are not backward-compatible with v1.x.

**Version Lock Required:** An explicit version lock is required before generation. The locked version determines parameter catalogs, Field Guide content, and validation rules.

### Added

**Version-Awareness Architecture:**
- Version-aware parameter catalogs with per-minor-version field visibility (4.20 baseline, 4.21 additions)
- Version-specific Field Guide content with version-correct documentation URLs and strict version resolution (no fallback)
- Canonical version state handling with v3 schema (version lock, unlock/relock workflow)
- State schema migration system (v1→v3, v2→v3, automatic at all boundaries)
- Unsupported-version recovery UI (4.22 rejection with "Switch to 4.21" button)
- Version-manifest in exported ZIP archives with integrity checksums
- Archive validation endpoint (POST /api/bundle.import) with validation-only semantics

**4.21 Parameter Support:**
- AWS EBS root volume throughput (controlPlane and compute)
- AWS Confidential Compute (SEV-SNP)
- Azure shared key access control (allowSharedKeyAccess)
- Azure BYO VNet named subnets (subnets[].name with role assignment)
- Bare Metal BMC CA certificate verification (bmcVerifyCA)

**UI/UX Enhancements:**
- Metadata-driven "New in 4.21" annotations for introduced fields
- Deprecation annotations for vSphere legacy placement fields
- Version-neutral user-facing copy with CI guard enforcement
- Field Guide provenance certification with version-correct docRef URLs

**vSphere Improvements:**
- Full inventory path support for failure-domain topology fields (computeCluster, datastore)
- Automatic legacy-to-failure-domain path conversion in backend generation
- Updated UI placeholders and hints with correct path format guidance

### Fixed

**Backend:**
- Canonical version state handling repaired (commit 60862a0)
- Frontend shared-module container runtime fixed (commit db4a526)
- Unsupported-version HTTP boundaries enforced (commit d995e2f)
- vSphere legacy mode now constructs full inventory paths for computeCluster and datastore

**Frontend:**
- Minor-version frontend coverage stabilized (commit 9b3327e)
- Unsupported-version recovery button styling fixed (commit 2c15e82)
- vSphere failure-domain placeholders corrected to show full inventory paths

### Security

- Backend dependency vulnerabilities remediated (commit 436135f — undici updated)
- Backend credential persistence sanitized (commit f1f50a2 — platform/BMC/proxy credentials)

## [1.7.0] - 2026-05-28

### Fixed

**Regression Fixes (7 items)**

#### **Compute (Worker) Replicas Not Writing to YAML**
- Fixed compute replicas field changes not appearing in live YAML preview or final asset YAML files
- Bug affected: vSphere IPI, Azure Government IPI, IBM Cloud IPI
- Root cause: Backend generation logic only checked `platformConfig.computeReplicas` for AWS and Nutanix, not other IPI scenarios
- Fix: Added compute replicas logic for all IPI scenarios without host inventory
- vSphere IPI, Azure IPI, IBM Cloud IPI now use `platformConfig.computeReplicas` from Platform Specifics step
- Defaults to 3 workers if not specified (standard IPI default)
- Supports 0 workers for compact cluster (3 control plane, 0 compute)
- Supports 1 control plane + 0 workers for SNO
- Files: `backend/src/generate.js`
- Tests: `backend/test/compute-replicas-fix.test.js` (18 tests covering all IPI scenarios)

#### **Version Display Regression**
- Fixed `AboutModal.jsx` showing hardcoded "1.1.0" instead of `appVersion` prop
- Fixed "Invalid Date" display when `buildTime` is "unknown"
- Fixed missing "dev" fallback when `gitSha` is "unknown"
- Now shows "1.7.0-dev" instead of hardcoded "1.1.0" when version unavailable
- Files: `frontend/src/components/AboutModal.jsx`
- Tests: `frontend/tests/regressions-v1.7.0.test.jsx` (5 tests covering version display)

#### **Feedback Button Missing**
- Fixed feedback button not displaying in header
- Removed conditional rendering based on `feedbackConfig.visible`
- Button now always visible regardless of config fetch status
- Files: `frontend/src/App.jsx`

#### **Assets & Guide Tab Badge Regression**
- Fixed "Assets & Guide" tab showing incorrect "Needs review" badge
- Updated `isOperationalTab()` to exclude "review", "run-oc-mirror", and "operations" tabs from completion indicators
- Operational tabs no longer show checkmarks or validation badges
- Files: `frontend/src/components/Sidebar.jsx`
- Tests: `frontend/tests/regressions-v1.7.0.test.jsx` (5 tests covering sidebar badge behavior)

#### **IP Address Field Validation Display Regression**
- Fixed IP Address (CIDR), Gateway, and DNS fields not showing validation errors
- Applied v1.2.2 inline validation pattern (red border + inline error message)
- Added `className="input-error"`, `title={errorMessage}`, and `aria-invalid` attributes
- Added inline `<span className="note warning inline">` error messages below fields
- Files: `frontend/src/components/NodeDrawerIpiContent.jsx`
- Tests: `frontend/tests/regressions-v1.7.0.test.jsx` (7 tests covering IP validation display)

#### **IPv6/Dual-Stack VIP Placeholder and Validation Regression**
- Fixed IPv6-only mode showing IPv4 VIP placeholders instead of IPv6
- Fixed dual-stack mode showing hardcoded placeholders instead of deriving from machine network
- Fixed vSphere IPI missing IPv6 VIP fields for dual-stack deployments
- Fixed VIP validation incorrectly showing "Required for IPv4-only mode" errors for vSphere IPI and Nutanix IPI
- Created `getVipPlaceholdersV6()` helper to derive IPv6 VIP placeholders from machine network IPv6 CIDR
- VIP placeholders now dynamically generated from machine network CIDRs (both IPv4 and IPv6)
- Example: Machine network `10.90.0.0/24` → API VIP placeholder `e.g. 10.90.0.2`, Ingress VIP `e.g. 10.90.0.3`
- Example: Machine network IPv6 `fd10:90::/64` → API VIP placeholder `e.g. fd10:90::2`, Ingress VIP `e.g. fd10:90::3`
- Updated VIP validation logic to check correct field location based on scenario:
  - vSphere IPI: `platformConfig.vsphere.apiVIPs` / `ingressVIPs` (arrays)
  - Nutanix IPI: `platformConfig.nutanix.apiVIP` / `ingressVIP` / `apiVIPV6` / `ingressVIPV6`
  - Bare metal/vSphere Agent: `hostInventory.apiVip` / `ingressVip` / `apiVipV6` / `ingressVipV6`
- Files: `frontend/src/steps/NetworkingV2Step.jsx`, `frontend/src/validation.js`
- Tests: `frontend/tests/ipv6-vip-placeholders.test.jsx` (16 tests for IPv6 placeholder derivation)

#### **IPv6 Field Tooltips and NTP Server Validation**
- Fixed IPv6 network field tooltips lacking comprehensive gold standard format
- Updated IPv6 Machine Network, Cluster Network, and Service Network tooltips to match IPv4 quality:
  - Added "What is this", "When is this required", "Requirements", "Common prefix lengths", "Important", "Examples" sections
  - Documented IPv6-only mode support (bare metal, vSphere - Agent, IPI, UPI)
  - Added ULA (Unique Local Address) vs GUA (Global Unicast Address) guidance
  - Explained IPv6 prefix length choices (/48, /56, /64)
  - Documented default values (fd01::/48 cluster, fd02::/112 service)
- Added NTP server validation (comma-separated FQDNs or IP addresses):
  - Validates each server as valid FQDN, IPv4, or IPv6 address
  - Rejects invalid characters (only alphanumeric, dots, colons, hyphens allowed)
  - Validates IPv4 octets (0-255 range)
  - Validates IPv6 format (catches multiple :: abbreviations)
  - Warns if more than 4 NTP servers configured (OpenShift typically uses up to 4)
  - Documents IPv6 NTP support (NTP over IPv6 is supported by OpenShift)
- Updated NTP field tooltip to document all address types (FQDN, IPv4, IPv6) with examples
- Added inline validation display for NTP field (red border + error message)
- Files: `frontend/src/steps/NetworkingV2Step.jsx`, `frontend/src/steps/ConnectivityMirroringStep.jsx`, `frontend/src/validation.js`
- Tests: `frontend/tests/ntp-validation.test.js` (27 tests covering all validation scenarios)

#### **vSphere IPI IPv6 VIP Fields Duplicating IPv4 Values**
- Fixed vSphere IPI IPv6 VIP fields showing IPv4 values in dual-stack mode
- Created separate React state variables for IPv6 VIPs:
  - `localVsphereApiVIPsV6` for IPv6 API VIPs
  - `localVsphereIngressVIPsV6` for IPv6 Ingress VIPs
- Fixed onChange and onBlur handlers to update correct state (IPv6 fields were wired to IPv4 state)
- IPv6 fields now properly manage their own values independent of IPv4 fields
- Files: `frontend/src/steps/NetworkingV2Step.jsx`
- Commit: b1f25f1

#### **Password Field Size Regression**
- Fixed password input fields changing width when toggling between hidden (type="password") and shown (type="text") states
- Root cause: CSS rule `.platform-specifics .field-grid input[type="password"] { max-width: 400px }` applied to type="password" but not type="text"
- When user clicked "Show" button, input type changed to "text", max-width constraint removed, field expanded to fill flex container
- Fix: Applied `password-input-with-toggle` CSS class to password field containers
- Added CSS override: `.password-input-with-toggle input[type="password"], .password-input-with-toggle input[type="text"] { max-width: none }`
- Password inputs now use `flex: 1` without max-width constraint, maintaining consistent width in both hidden and shown states
- Updated vSphere and Nutanix password fields to use semantic CSS classes instead of inline styles
- Affected fields: vCenter password (vSphere IPI), Prism Central password (Nutanix IPI)
- Files: `frontend/src/styles.css`, `frontend/src/steps/PlatformSpecificsStep.jsx`

#### **File Upload Button Styling Inconsistency**
- Fixed "Upload file" button in pull secret fields having different styling than "Browse..." buttons
- Root cause: SecretInput component used `<button className="ghost pull-secret-upload">` with custom padding (8px 14px)
- Other file selection buttons used `<Button variant="secondary">` component with standard padding (10px 20px)
- Inconsistent padding made buttons appear visually different despite same ghost styling
- Fix: Replaced raw button element with Button component in SecretInput
- All file upload/browse buttons now use `<Button variant="secondary">` for consistent styling
- Affected buttons: "Upload file" (pull secret fields), "Browse..." (oc-mirror paths), "Import Run" (tools drawer)
- Files: `frontend/src/components/SecretInput.jsx`

#### **VIP IP Address Validation**
- Added comprehensive VIP IP address validation for all scenarios
- Validates IPv4 addresses (octets 0-255, proper format)
- Validates IPv6 addresses (proper format, single :: abbreviation)
- Supports comma-separated VIP arrays (vSphere IPI)
- Supports single VIPs (bare metal, Nutanix, vSphere Agent)
- Scenario-specific validation:
  - vSphere IPI: `platformConfig.vsphere.apiVIPs` / `ingressVIPs` / `apiVIPsV6` / `ingressVIPsV6` (arrays)
  - Nutanix IPI: `platformConfig.nutanix.apiVIP` / `ingressVIP` / `apiVIPV6` / `ingressVIPV6` (single values)
  - Bare metal/vSphere Agent: `hostInventory.apiVip` / `ingressVip` / `apiVipV6` / `ingressVipV6` (single values)
- Applied inline validation display to all VIP fields:
  - Red border (`className="input-error"`)
  - Hover tooltip (`title={errorMessage}`)
  - Accessibility (`aria-invalid="true"`)
  - Inline error message (`<span className="note warning inline">`)
- **SNO (Single Node OpenShift) support:**
  - VIP validation automatically skipped when SNO configuration detected
  - Agent-based SNO detection: 1 master node, 0 worker nodes
  - IPI SNO detection: controlPlane.replicas === 1 && compute.replicas === 0
  - Validation errors clear when user selects SNO configuration
  - UI text near VIP fields already explains SNO can skip VIPs (no changes needed)
- Files: `frontend/src/steps/NetworkingV2Step.jsx`, `frontend/src/validation.js`
- Tests: `frontend/tests/vip-validation.test.js` (39 tests: 28 validation + 11 SNO scenarios)

### Added

**UX Enhancements**

#### **Auto-Select Default Values on First Focus**
- Added auto-select behavior for cluster name and base domain fields in Identity & Access step
- When user first focuses a field containing a default value, text is automatically selected
- Enables quick replacement by immediately typing new value (no need to manually select text)
- Selection only happens on first focus (before user has edited the field)
- Once user has typed in the field, subsequent focuses do not auto-select
- State resets when field value changes externally (e.g., importing a run)
- Improves workflow for users who want to replace default "agent-cluster" with their cluster name
- Does not interfere with users who want to click to position cursor (selection only on first touch)
- Affected fields:
  - Cluster Name (Identity & Access step) - defaults to "agent-cluster" or catalog default
  - Base Domain (Identity & Access step) - defaults to imported value or user-provided
- Files: `frontend/src/steps/IdentityAccessStep.jsx`

#### **Host Settings Apply Confirmation Modal (PHX-031)**
- Added confirmation dialog before applying host settings to multiple nodes
- Prevents accidental overwrites of host-specific network/storage configurations
- Confirmation modal shows:
  - Source host name (the host being copied from)
  - Number of target hosts that will be modified
  - Warning that operation will overwrite existing settings
  - Cancel and Confirm buttons
- Modal appears when clicking "Apply" button in replicate settings drawer
- User must explicitly confirm before bulk apply operation executes
- Clicking outside modal or "Cancel" dismisses without applying changes
- Clicking "Confirm and Apply" proceeds with replication
- Reduces risk of accidental configuration mistakes in multi-node deployments
- Particularly important for network settings (IPs, VLANs, bonds) which are often host-specific
- Files: `frontend/src/steps/HostInventoryV2Step.jsx`

#### **Post-Import Credentials Warning (PHX-033, PHX-035)**
- Added prominent dismissible warning on Blueprint step after importing saved state
- Explains that credentials and certificates were excluded from export for security
- Lists all credential types that need to be re-entered after import:
  - Pull secrets (Red Hat, mirror registry, operators)
  - SSH keys (public and private)
  - Certificates (mirror registry CA, proxy CA)
  - Platform credentials (vCenter password, BMC credentials, etc.)
  - Proxy credentials (username/password if using authenticated proxy)
- Warning appears automatically when `state.ui.isImported` flag is true
- User can dismiss warning with X button in top-right corner
- Warning includes step names where each credential type should be entered
- Helps users understand why imported configurations may be incomplete
- Reduces confusion about missing credentials after import
- Files: `frontend/src/steps/BlueprintStep.jsx`

### Changed

**Build and Infrastructure**

#### **Archiver Upgrade (Memory Leak Fix)**
- Upgraded `archiver` from 6.0.1 to 8.0.0
- Eliminates `inflight` dependency (known memory leak, deprecated package)
- Breaking change: Updated import from default export to named export
  - Old: `import archiver from "archiver"; const archive = archiver("zip", ...);`
  - New: `import { ZipArchive } from "archiver"; const archive = new ZipArchive(...);`
- Files: `backend/package.json`, `backend/src/index.js`
- Tests: `backend/test/archiver-upgrade.test.js` (3 integration tests)

#### **Build Performance Optimization**
- Added `.dockerignore` exclusions for large local directories
- Excluded: `local-docs/` (3.0GB), `.research/`, `.archive/`, `.claude/`, `e2e/`, `playwright-report/`, `test-results/`
- Significantly reduced Docker build context size
- Files: `.dockerignore`

**Production Readiness (continued from v1.6.0)**

#### **PROD-009: Formal Database Migration System**
- Implemented versioned migration framework with transaction support
- Replaced inline schema creation with formal migration files
- Migration discovery and sequential execution
- Rollback support for safe production schema changes
- Migration status tracking in `migrations` table
- Files:
  - `backend/src/migrationRunner.js` - Migration execution engine
  - `backend/src/migrations/001_initial_schema.js` - Base schema migration
  - `backend/src/migrations/002_add_jobs_metadata.js` - Jobs metadata column
  - `backend/src/db.js` - Integration with migration system
  - `docs/DATABASE_MIGRATIONS.md` - 625-line comprehensive migration guide
- Tests: `backend/test/migrations.test.js` (16 tests covering all migration operations)

#### **PROD-012: Automated Job Cleanup and Retention Policy**
- Implemented automated job cleanup to prevent unbounded database growth
- Configurable retention policy with two cleanup criteria:
  - **Age-based**: Delete jobs older than `JOB_RETENTION_DAYS` (default: 7 days)
  - **Count-based**: Delete oldest jobs if total exceeds `JOB_MAX_COUNT` (default: 100 jobs)
- Running jobs never deleted regardless of age or count limits
- Scheduled cleanup execution:
  - Initial cleanup 60 seconds after server startup (allows startup jobs to complete)
  - Daily cleanup every 24 hours thereafter
- Only terminal state jobs eligible for deletion: `completed`, `failed`, `cancelled`
- Cleanup logic:
  1. Delete terminal jobs where `updated_at < NOW - retention_days`
  2. If total jobs > max_count, delete oldest terminal jobs until within limit
  3. Running jobs (`status = 'running'`) excluded from both passes
- Environment variables:
  - `JOB_RETENTION_DAYS` (default: 7) - Keep jobs newer than this many days
  - `JOB_MAX_COUNT` (default: 100) - Keep at most this many total jobs
- Structured logging for cleanup events (success/failure with deletion stats)
- Manual cleanup API still available: `DELETE /api/jobs?completed=true`
- SQLite VACUUM strategy documentation:
  - When to VACUUM (disk space reclamation, defragmentation)
  - Performance impact (locks database, requires 2x space, best during low usage)
  - Manual VACUUM procedures (SQLite CLI and Node.js scripts)
  - Best practices (backup first, checkpoint WAL, verify integrity)
  - Future automation plans (automatic VACUUM after threshold deletions)
- Files:
  - `backend/src/utils.js` - `cleanupOldJobs()` function with retention policy
  - `backend/src/index.js` - Scheduled cleanup on startup and daily interval
  - `docs/JOB_CLEANUP_AND_VACUUM.md` - Complete cleanup and VACUUM strategy guide
- Integration with existing manual cleanup endpoint (backwards compatible)
- Tests: `backend/test/server-lifecycle.test.js` (5 comprehensive startup regression tests):
  - Server starts successfully without const reassignment errors
  - Cleanup interval is scheduled on startup
  - Shutdown handler clears cleanup interval without errors
  - Server can start, run, and shutdown multiple times without errors
  - Cleanup interval uses global scope correctly
  - Prevents regression of critical backend startup crash (TypeError: Assignment to constant variable)

#### **PROD-013: Updated Capacity Planning Documentation**
- Updated `docs/CAPACITY_PLANNING.md` to v1.1 with comprehensive database maintenance guidance
- Integrated automated job cleanup (PROD-012) into capacity planning:
  - Database size projections with cleanup enabled vs. disabled
  - Steady-state database size: 30-50MB (with default 7-day / 100-job retention)
  - Growth rate tables by usage pattern (light/medium/heavy)
  - Cleanup effectiveness metrics (20-40% size reduction after VACUUM)
- Enhanced storage requirements section:
  - Database size ranges updated to reflect automated cleanup
  - Maximum size with cleanup: 50-100MB (bounded)
  - Maximum size without cleanup: 500MB+ (unbounded growth)
- Added database maintenance subsection with tuning guidance:
  - Environment-specific retention policy examples (high-volume, audit/compliance)
  - When to adjust JOB_RETENTION_DAYS and JOB_MAX_COUNT
  - VACUUM recommendations (weekly during low-usage, after bulk deletions)
  - Database size monitoring commands with kubectl exec examples
- Expanded disk space monitoring cleanup strategies:
  1. Automated job cleanup (runs daily)
  2. Manual job cleanup API (immediate)
  3. SQLite VACUUM (disk space reclamation)
  4. oc-mirror workspace cleanup (large directories)
  5. Archive old configurations (disaster recovery)
- Cross-referenced related documentation:
  - `docs/JOB_CLEANUP_AND_VACUUM.md` - Cleanup and VACUUM strategy guide
  - `docs/BACKUP_RESTORE.md` - SQLite backup procedures before VACUUM
- Updated version to 1.1 and last updated date to 2026-05-28
- Files: `docs/CAPACITY_PLANNING.md`

### Deprecated

None.

### Removed

None.

### Security

**Container Security Verification**
- Verified root user in Dockerfile entrypoint is NOT a security issue
- Entrypoint runs as root ONLY to chown bind-mount permissions
- Node.js process runs as non-root UID 1001 (appuser)
- Complies with OpenShift restricted-v2 Security Context Constraints (SCC)
- Will pass security scanners and organizational policy checks

> **Correction (2026-10-16), retained rather than rewritten.** The last two bullets
> above were not verified when written and remain unverified. No `restricted-v2`
> admission test has ever been performed against a live OpenShift cluster, and no
> scanner result was recorded. The non-root UID 1001 claim is accurate for the
> process; the SCC-compliance and scanner claims are not evidence-backed. Tracked as
> **PROD-039** (`active`) and **PROD-003** (`done_pending_verification`). See the
> Security section of `README.md` for why the shipped manifests are unlikely to be
> admitted under `restricted-v2` as written.

## [1.6.0] - 2026-05-20

### Added

**PROD Phase 1: Production Readiness (6 Critical Items)**

All items verified_done and tested. This release makes OpenShift Airgap Architect production-ready for deployment to Kubernetes and OpenShift clusters.

#### **PROD-002: Structured Logging Framework**
- Pino logging library (v10.3.1) with JSON output for log aggregation (ELK, Splunk, CloudWatch)
- Request correlation using AsyncLocalStorage (X-Request-ID header propagation)
- Error ID generation for client-to-server log correlation (`generateErrorId()`)
- Log levels: trace, debug, info, warn, error, fatal
- Environment-aware configuration: JSON in production, pretty-print in development
- Automatic request/response logging with duration tracking
- 87 console statements replaced across 5 backend files
- New files:
  - `backend/src/logger.js` - Pino logger utility with error ID generation
  - `backend/src/middleware/logging.js` - Request correlation middleware with AsyncLocalStorage
  - `backend/test/logger.test.js` - 14 tests (all passing)

#### **PROD-003: Kubernetes/OpenShift Deployment Manifests**
- Complete manifest set for production deployment (13 files)
- Kustomize structure for environment overlays
- Base manifests (`manifests/base/`):
  - `backend-deployment.yaml` - 1 replica (SQLite single-writer), Recreate strategy, health probes, resource limits
  - `frontend-deployment.yaml` - 2 replicas (horizontally scalable), RollingUpdate strategy
  - `backend-service.yaml` / `frontend-service.yaml` - ClusterIP Services (ports 4000, 5173)
  - `pvc.yaml` - 250Gi ReadWriteOnce storage for SQLite + oc-mirror archives
  - `configmap.yaml` - All environment variables (LOG_LEVEL, DATA_DIR, VITE_API_BASE, etc.)
  - `secret.yaml` - Template for pull secrets and mirror registry credentials
- OpenShift-specific (`manifests/openshift/`):
  - `route-backend.yaml` / `route-frontend.yaml` - TLS edge Routes for external access
- Security: Restricted-v2 SCC compatible (UID 1001, fsGroup 1001, non-root execution)
  — **unverified; see the correction under 1.7.0 above.** Hardcoding `runAsUser: 1001`
  and `fsGroup: 1001` is in tension with `restricted-v2`, which assigns both from the
  namespace UID range. PROD-039 / PROD-003.
- Resource limits defined (see PROD-004)
- Health probes configured (see PROD-006)
- Comprehensive deployment guide: `manifests/README.md`
- Validated with `kubectl kustomize manifests/`

#### **PROD-004: Resource Limits and Capacity Planning**
- Backend resource limits:
  - Requests: 500m CPU, 1Gi RAM
  - Limits: 2000m CPU, 4Gi RAM
  - Rationale: Node.js event loop baseline + oc-mirror burst capacity
- Frontend resource limits:
  - Requests: 100m CPU, 256Mi RAM
  - Limits: 500m CPU, 512Mi RAM
  - Rationale: Vite dev server lightweight, minimal overhead
- Load test script with 5 test scenarios: `scripts/load-test.sh`
  - Scenarios: wizard completion, operator scan, YAML generation, export bundle, oc-mirror job
  - Metrics: response time, memory usage, concurrent users, job duration
- Comprehensive capacity planning documentation: `docs/CAPACITY_PLANNING.md` (40KB, 13 sections)
  - Sizing tables for workload types (small/medium/large deployments)
  - Monitoring alerts and thresholds (CPU, memory, disk, response time)
  - Performance tuning recommendations
  - Scaling guidance (backend vertical only, frontend horizontal)
  - Storage requirements (50GB database + 200GB oc-mirror archives)

#### **PROD-005: SQLite Backup/Restore Procedures**
- Comprehensive backup/restore documentation: `docs/BACKUP_RESTORE.md` (703 lines)
- Three backup methods documented:
  1. **Online backup (VACUUM INTO)** - No downtime, consistent snapshot, single file
  2. **Kubernetes VolumeSnapshot** - Fast, storage-layer snapshots
  3. **File copy with WAL checkpoint** - Simple, requires brief pause
- Four executable scripts:
  - `scripts/backup-sqlite.sh` - Kubernetes-aware automated backup using VACUUM INTO
  - `scripts/verify-backup.sh` - 6 integrity checks (PRAGMA integrity_check, table counts)
  - `scripts/restore-sqlite.sh` - Safe restore with confirmation prompts, pod scaling
  - `scripts/test-backup-restore.sh` - Backup/restore test suite (7/7 tests passing)
- Disaster recovery procedures with RTO/RPO guidance:
  - RTO (Recovery Time Objective): < 15 minutes
  - RPO (Recovery Point Objective): Daily backups recommended
- Retention policy recommendations (7 daily, 4 weekly, 12 monthly)
- Backup validation and integrity checks
- Quarterly restore testing procedure

#### **PROD-006: Enhanced Health Probes**
- Enhanced liveness probe (`/api/health`):
  - Returns process health only (no dependencies checked)
  - Response includes: status, timestamp, uptime
  - 200 OK: process alive, 503: shutting down
- Enhanced readiness probe (`/api/ready`):
  - DB read check (getState())
  - DB write check (cache table insert + delete)
  - Response includes: ready boolean, checks object, timestamp
  - 200 OK: all checks pass, 503: DB unavailable
- Kubernetes probe configurations in deployment manifests:
  - Liveness: initialDelaySeconds 10, periodSeconds 10, failureThreshold 3
  - Readiness: initialDelaySeconds 5, periodSeconds 10, failureThreshold 3
- Health probe documentation: `docs/HEALTH_PROBES.md` (400+ lines)
  - Probe purpose and behavior
  - Failure scenarios and K8s responses
  - Tuning recommendations
  - Troubleshooting guide
- Test suite: `backend/test/health-probes.test.js` (13 tests passing)
  - Tests for healthy state, DB unavailable, error handling

#### **PROD-007: Backend Request Schema Validation**
- 12 new Zod schemas for previously unvalidated routes:
  - `operatorsConfirmSchema` - Operator confirmation with validation
  - `bundlePrepareSchema` - Export bundle preparation options
  - `bundleZipSchema` - Bundle zip request validation
  - `startOverSchema` - Start over with explicit confirmation
  - `runDuplicateSchema` - Run duplication with optional UUID
  - `jobStopSchema` - Job stop request validation
  - `docsUpdateSchema` - Docs update with version regex
  - `cincinnatiUpdateSchema` - Cincinnati update with arch/channel
  - `cincinnatiRefreshJobSchema` - Refresh job validation
  - `awsWarmInstallerSchema` - AWS installer warming
  - `trustAnalyzeSchema` - Trust bundle analysis
  - `operatorsPrefetchSchema` - Operator prefetch validation
- Enhanced `validateBody()` middleware:
  - Error ID generation and logging
  - Request correlation (requestId from logging middleware)
  - Structured error responses: `{ error, errorId, details: [...] }`
- Applied to all 22 POST routes in `backend/src/index.js`
- API contract documentation: `docs/API_SCHEMA.md`
  - All endpoints documented with request/response schemas
  - Validation rules and constraints
  - Error response formats
  - Examples for each endpoint
- Test suite: `backend/test/validation.test.js` (63 tests passing)
  - Valid input tests for all schemas
  - Invalid input tests (missing fields, wrong types, extra fields)
  - Error response format validation
  - Backward compatibility tests

### Changed

#### Logging
- All console.log/error/warn statements replaced with structured Pino logging
- Error responses now include correlation IDs for debugging
- Request/response logging with automatic duration tracking
- Log format: JSON in production (for aggregation), pretty-print in development

#### Health Endpoints
- `/api/health` enhanced with uptime and structured response
- `/api/ready` enhanced with DB read + write verification
- Both endpoints excluded from request logging to prevent log spam

#### Error Handling
- All API error responses include unique error IDs
- Error IDs correlate client errors to server logs
- Validation errors include detailed field-level feedback

### Documentation

#### New Documentation Files
- `docs/CAPACITY_PLANNING.md` - Resource requirements, sizing tables, monitoring alerts, performance tuning (40KB, 13 sections)
- `docs/BACKUP_RESTORE.md` - SQLite backup strategies, disaster recovery, restore procedures (703 lines)
- `docs/HEALTH_PROBES.md` - Kubernetes probe configuration, failure scenarios, tuning guide (400+ lines)
- `docs/API_SCHEMA.md` - API contract, request/response schemas, validation rules
- `manifests/README.md` - Kubernetes/OpenShift deployment guide with prerequisites, customization, troubleshooting

#### Updated Documentation Files
- `CLAUDE.md` - Added PROD Phase 1 completion section with implementation summary, testing status, critical files
- `docs/BACKLOG_STATUS.md` - Marked PROD-002 through PROD-007 as verified_done with implementation evidence and test results
- `docs/IMPLEMENTATION_ROADMAP_2026-05-14.md` - Marked Production Readiness Phase 1 as complete (6/6 items, 100%)
- `README.md` - Added "Production Deployment (Kubernetes/OpenShift)" section with quick start, features, configuration, troubleshooting

### Tests

#### Backend Tests
- **New tests:** 90 tests added for PROD Phase 1 features
  - `backend/test/logger.test.js` - 14 tests (logger utility, error IDs, middleware)
  - `backend/test/health-probes.test.js` - 13 tests (liveness, readiness, DB failure scenarios)
  - `backend/test/validation.test.js` - 63 tests (all 12 schemas, error handling, backwards compatibility)
- **Total backend tests:** 373 passing (up from 283)

#### Frontend Tests
- No changes to frontend tests (707 passing, unchanged)

#### Total Tests
- **1080 tests passing** (373 backend + 707 frontend)

#### Pre-existing Failures (not related to PROD Phase 1)
- `backend/test/openshiftInstaller.test.js` - 1 failure (Node.js test runner serialization issue)
- `frontend/tests/placeholderValuesHelpers.test.js` - 1 failure (IPv6 placeholder values)
- `frontend/tests/networking-v2-step.test.jsx` - 3 failures (dual-stack IPv6 VIP placeholders)

### Dependencies

#### Added
- **Backend:**
  - `pino ^10.3.1` - Fast structured logging library
  - `pino-pretty ^13.1.3` - Development pretty-printing

### Infrastructure

#### New Files (25 total)
**Backend:**
- `backend/src/logger.js` - Pino logger utility with error ID generation
- `backend/src/middleware/logging.js` - AsyncLocalStorage request correlation
- `backend/test/logger.test.js` - Logger test suite (14 tests)
- `backend/test/health-probes.test.js` - Health probe test suite (13 tests)
- `backend/test/validation.test.js` - Schema validation test suite (63 tests)

**Kubernetes Manifests:**
- `manifests/base/backend-deployment.yaml` - Backend Deployment with health probes, resource limits
- `manifests/base/backend-service.yaml` - Backend ClusterIP Service (port 4000)
- `manifests/base/frontend-deployment.yaml` - Frontend Deployment (2 replicas, horizontally scalable)
- `manifests/base/frontend-service.yaml` - Frontend ClusterIP Service (port 5173)
- `manifests/base/pvc.yaml` - 250Gi PersistentVolumeClaim for SQLite + archives
- `manifests/base/configmap.yaml` - Environment variables configuration
- `manifests/base/secret.yaml` - Template for pull secrets and credentials
- `manifests/openshift/route-backend.yaml` - TLS edge Route for backend
- `manifests/openshift/route-frontend.yaml` - TLS edge Route for frontend
- `manifests/kustomization.yaml` - Root Kustomize configuration
- `manifests/README.md` - Comprehensive deployment guide

**Scripts:**
- `scripts/backup-sqlite.sh` - Kubernetes-aware automated backup
- `scripts/verify-backup.sh` - Backup integrity validation (6 checks)
- `scripts/restore-sqlite.sh` - Safe restore with pod scaling
- `scripts/test-backup-restore.sh` - Backup/restore test suite
- `scripts/load-test.sh` - Load testing script (5 scenarios)

**Documentation:**
- `docs/BACKUP_RESTORE.md` - Backup/restore procedures (703 lines)
- `docs/HEALTH_PROBES.md` - Health probe configuration (400+ lines)
- `docs/API_SCHEMA.md` - API contract documentation
- `docs/CAPACITY_PLANNING.md` - Resource sizing and performance tuning (40KB)

### Breaking Changes

None. All changes are backward compatible.

### Migration Notes

No migration required from v1.5.0 to v1.6.0. Existing deployments will continue to work. New Kubernetes/OpenShift manifests are optional for users deploying to K8s clusters.

### Next Steps (PROD Phase 2)

After v1.6.0, the following PROD Phase 2 items become active for first 30 days in production:
- PROD-008: Prometheus metrics and instrumentation
- PROD-009: Formal database migration system
- PROD-010: End-to-end tests for critical workflows
- PROD-011: Load testing with documented results
- PROD-012: Automated job cleanup/retention policy
- PROD-013: Capacity planning validation
- PROD-014: Establish versioning and changelog maintenance

---

## [1.5.0] - 2026-05-19

### Added

**Smart Signature Retry for oc-mirror Operator Images (DOC-079)**
- Automatic per-image signature retry when oc-mirror fails on missing signature manifests
- Addresses production issue with certified/community operators (e.g., NetApp Trident)
- Three-tier signature strategy implementation:
  - **Tier 1 (Per-image, automatic):** Smart retry disables signatures only for failing images
  - **Tier 2 (Per-registry, manual):** UI toggles for certified/community registries
  - **Tier 3 (Global, emergency):** `--remove-signatures` flag (all signatures disabled)
- Smart retry workflow:
  - Detects `completed_with_warnings` status + signature failures in job output
  - Parses failing image paths with regex: `/error mirroring image docker:\/\/([^@\s]+)@sha256:[^\s]+.*error: reading signatures.*name unknown: Image not found/g`
  - Generates per-image registries.d configs: `docker: <image-path>: use-sigstore-attachments: false`
  - Auto-retries oc-mirror with same config + per-image signature disable
  - UI displays signature failures + retry status
- **Security benefit:** Example - NetApp Trident 11 images, 1 fails signature → retry disables 1 image only, 10 keep verification (91% security retained)

### Technical Details

**Backend**
- New functions in `backend/src/index.js` (lines 2101-2283, 2481-2494, 2585-2650):
  - `parseSignatureErrors()` - Extract failing image registry paths from logs
  - `writePerImageRegistriesDConfigs()` - Generate per-image registries.d configs
  - `retryWithPerImageSignatureDisable()` - Trigger auto-retry with signature disable
  - Smart retry trigger in job close handler (detects warnings + signature errors)
  - Request body storage for retry capability
- New test suite: `backend/test/signature-smart-retry.test.js` (10 unit tests passing)
  - Tests regex parsing, YAML generation, deduplication, edge cases

**Frontend**
- Modified: `frontend/src/steps/RunOcMirrorStep.jsx` (lines 1684-1707)
  - Signature failure UI (displays failed images, retry status)
- Signature verification toggles (from v1.4.0, lines 118-126, 1200-1257):
  - Per-registry manual toggles for certified/community operators
  - Generates registries.d configs per registry hostname
  - Sets CONTAINERS_REGISTRIES_D env var

**Documentation**
- New: `docs/FIELD_MANUAL_SIGNATURE_VERIFICATION.md`
  - Smart retry explanation and workflow
  - Three-tier strategy comparison
  - Troubleshooting guide
  - Security considerations
  - Version history

**Test Results**
- 10 new unit tests passing (signature parsing, config generation)
- 968 total tests passing (707 frontend + 261 backend)

### References
- Red Hat Solution Article 7139982 (per-image signature disable approach)
- oc-mirror developer guidance
- containers registries.d documentation

---

## [1.4.0] - 2026-05-19

### Added

**Per-Registry Signature Toggles for oc-mirror (DOC-079 Phase 1)**
- Manual signature verification toggles for oc-mirror operator mirroring
- UI toggles for certified/community operator registries
- Addresses signature verification failures for operators with missing signature manifests
- Three-tier signature strategy (Tier 2 implementation):
  - **Tier 2 (Per-registry, manual):** UI toggles generate per-registry registries.d configs
  - Certified operators: `registry.connect.redhat.com` toggle
  - Community operators: `registry.community.openshift.com` toggle
- Backend generates registries.d configs with `use-sigstore-attachments: false` per registry
- Sets CONTAINERS_REGISTRIES_D environment variable for oc-mirror execution
- Automatic cleanup on job completion

### Technical Details

**Backend**
- New functions in `backend/src/index.js` (lines 2016-2099):
  - Per-registry registries.d config generation
  - CONTAINERS_REGISTRIES_D environment variable handling
  - Cleanup on job completion
- Validation schema: `backend/src/schemas.js` (lines 87-119)

**Frontend**
- Modified: `frontend/src/steps/RunOcMirrorStep.jsx` (lines 118-126, 1200-1257)
  - Added signature verification toggles for certified/community registries
  - CollapsibleSection for signature options
  - State tracking for registry-level signature disable

**State Schema Changes**
```javascript
operatorMirrorSettings: {
  disableSignatureCertified: boolean,   // NEW: Disable signatures for certified operators
  disableSignatureCommunity: boolean    // NEW: Disable signatures for community operators
}
```

### Notes
- All signatures verified by default (safe)
- Manual toggles provide per-registry granularity
- Superseded by v1.5.0 automatic per-image retry (recommended approach)

---

## [1.3.0] - 2026-05-18

### Added

**IPv6-Only Single-Stack Support (DOC-074) - BREAKING CHANGE**
- IPv6-only single-stack network configuration support
- Platform support verified:
  - ✅ Bare Metal (Agent/IPI/UPI) - all methods supported
  - ✅ vSphere (Agent/IPI/UPI) - all methods supported
  - ❌ AWS GovCloud - IPv4-only enforced
  - ❌ IBM Cloud IPI - IPv4-only enforced
- IP stack mode selector (dropdown): IPv4 only / IPv6 only / Dual-stack
- Conditional field visibility:
  - IPv6-only mode: hides IPv4 fields (machine/cluster/service networks, VIPs)
  - Dual-stack mode: shows both IPv4 and IPv6 fields with (IPv4)/(IPv6) labels
  - IPv4-only mode: shows only IPv4 fields (legacy behavior)
- Backend generation handles IPv6-only configurations:
  - Single IPv6 network entries in install-config.yaml
  - No IPv4 networks when IPv6-only selected
  - VIP handling: IPv6-only uses apiVipV6/ingressVipV6 only
  - nmstate generation: IPv4 disabled, IPv6 enabled for IPv6-only nodes
  - Platform-specific VIP emission (bare metal, vSphere, Nutanix)
- Mode-specific validation:
  - IPv4-only: requires IPv4 machine network, cluster/service CIDRs, VIPs
  - IPv6-only: requires IPv6 machine network, cluster/service CIDRs, VIPs
  - Dual-stack: requires both IPv4 and IPv6 networks
  - Per-node validation: static mode requires address matching IP stack mode

**State Schema v3 Migration - BREAKING CHANGE**
- Replaced `hostInventory.enableIpv6` boolean with `ipStackMode` enum ('ipv4', 'ipv6', 'dual-stack')
- Automatic migration logic:
  - `enableIpv6=true` → `ipStackMode='dual-stack'`
  - `enableIpv6=false` → `ipStackMode='ipv4'`
- Backward compatibility: auto-detect dual-stack from IPv6 network presence

**Platform Support Matrix Documentation**
- New: `docs/IPV6_PLATFORM_SUPPORT_MATRIX.md`
- Documents IPv6-only support per platform and installation method
- Includes platform-specific limitations and requirements

### Fixed

**Critical: Pull Secret Not Showing in YAML Preview (DOC-075)**
- Fixed pull secret displaying as `{"auths":{}}` in YAML preview drawer
- Root cause: `buildPreviewFiles()` generated preview YAML without forcing `includeCredentials=true`
- Fix: Modified `buildPreviewFiles` to create previewState with `exportOptions.includeCredentials` forced to true
- Impact: Users can now verify pull secrets in preview before export
- File: `backend/src/index.js` (lines 2317-2339)

**VIP Validation UX Improvements (DOC-076)**
- Removed inline VIP error spans (too intrusive), kept hover-only tooltips
- Improved "needs review" badge logic after import:
  - Added `state.ui.isImported` flag when importing runs
  - Cleared `visitedSteps` on import (only track current session)
  - Modified Sidebar badge logic: show "needs review" if (visitedSteps[stepId] OR isImported) AND (reviewFlags OR errorFlags)
  - Enhanced `reconcileReviewFlagsForImportedState` to SET flags for errors AND clear flags for valid steps
- Better distinction between current session and imported state
- Files: `frontend/src/App.jsx`, `frontend/src/components/Sidebar.jsx`, `frontend/src/steps/NetworkingV2Step.jsx`, `frontend/src/validation.js`

**Operator Catalog Version Mismatch After Import (DOC-077)**
- Fixed operator catalog showing wrong version after import (e.g., 4.18 import showed 4.21 operators)
- Root cause: catalogs computed from cached state without version check
- Fix: Added version match check - only use cached catalogs if `state.operators.version === current version`
- Enhanced `removeOperator` to add removed operator to catalogs if missing (ensures unselected operators appear in available list)
- File: `frontend/src/steps/OperatorsStep.jsx` (lines 242-244, 615-667)

**Imageset Config Browse Button (DOC-078)**
- Fixed browse button in Run oc-mirror "Use external file" option (was directory-only, needed file selection)
- Root cause: Browse dialog hardcoded for directory selection - files visible but not clickable
- Fix: Added file mode detection: `isFileMode = browseTarget === "imageset-config"`
  - File mode: files clickable, selected file highlighted, button text "Select"
  - Directory mode: existing behavior unchanged
- Impact: Users can now select imageset config files from browse dialog (previously had to type full paths manually)
- File: `frontend/src/steps/RunOcMirrorStep.jsx` (lines 1718-1750)

### Changed

**Networking UI**
- NetworkingV2Step: IP stack mode selector with conditional field visibility
- Added comprehensive tooltip for Cluster Network IPv6 Host Prefix
- Fixed validation error display: removed className from FieldLabelWithInfo wrappers (prevented double red borders)

**Validation**
- New: `validateIpStackModeRequirements()` function enforces mode-specific network requirements
- Per-node validation: static mode requires address matching IP stack mode

### Technical Details

**Backend**
- Modified: `backend/src/index.js` (schema v3 migration logic)
- Modified: `backend/src/generate.js` (IPv6-only YAML generation)
  - `buildInstallConfig` / `buildAgentConfig` handle IPv6-only mode (single IPv6 entries, no IPv4)
  - `buildClusterNetwork` / `buildServiceNetwork` mode-specific CIDR generation
  - VIP handling per mode (IPv6-only, dual-stack, IPv4-only)
  - nmstate generation: IPv4 disabled, IPv6 enabled for IPv6-only
- Modified: `backend/src/fieldGuide/context.js` (added ipStackMode)
- Modified: `backend/test/fixtures/builders.js`, `backend/test/fixtures/base-states.js` (ipStackMode defaults)
- New test: `backend/test/nic-bond-vlan-ipv6.test.js` (IPv6-only cluster generation test)

**Frontend**
- Modified: `frontend/src/steps/NetworkingV2Step.jsx` (IP stack mode selector, conditional fields)
- Modified: `frontend/src/steps/GlobalStrategyStep.jsx`, `frontend/src/steps/HostInventoryV2Step.jsx`, `frontend/src/steps/HostInventoryStep.jsx`
- Modified: `frontend/src/validation.js` (mode validation)
- Modified: `frontend/src/placeholderValuesHelpers.js`

**State Schema Changes**
```javascript
// BEFORE (schema v2):
hostInventory: {
  enableIpv6: boolean
}

// AFTER (schema v3):
hostInventory: {
  ipStackMode: 'ipv4' | 'ipv6' | 'dual-stack'
}
```

**Test Results**
- All 232 backend tests passing
- Updated test fixtures: withDualStack uses ipStackMode, bond/VLAN node structures fixed
- Added IPv6-only cluster generation test (3-node HA, single IPv6 entries, nmstate IPv4 disabled)

**Migration Notes**
- State schema v3 migration runs automatically on app load
- Old states with `enableIpv6` boolean auto-converted to `ipStackMode` enum
- Dual-stack auto-detected from presence of IPv6 networks in imported states

### Commits
- `70a4433` IPv6-only single-stack support (state schema v3, ipStackMode enum, conditional UI)
- `5db9ba9` Critical bug fixes (pull secret preview, VIP validation UX, operator catalog version mismatch, imageset browse)

### Known Issues
- None

---

## [1.2.2] - 2026-05-17

### Fixed

**VIP Validation Error Display**
- Added visible inline error messages for VIP validation failures
- VIP fields now show validation errors as inline warning spans (not just hover tooltips)
- Pattern matches overlap warnings: `<span className="note warning inline">{fieldErrors.apiVip}</span>`
- Covers all VIP fields across scenarios:
  - bare-metal-agent/ipi: API VIP, Ingress VIP (IPv4 + IPv6 when dual-stack enabled)
  - vsphere-agent/ipi: API VIPs, Ingress VIPs (IPv4 + IPv6 when dual-stack enabled)
  - nutanix-ipi: API VIP, Ingress VIP (IPv4 + IPv6 when dual-stack enabled)
- Added missing error className and title attributes to vSphere IPI VIP inputs

**Node Drawer Tooltips Enhanced to Gold Standard**
- Upgraded 6 tooltips in NodeDrawerAgentContent.jsx to gold standard format:
  - Primary Interface Type
  - IP assignment
  - Ethernet interface
  - Ethernet MAC
  - Bond name
  - Bond mode
- Each tooltip now includes comprehensive sections:
  - **What is this:** Concept explanation
  - **When needed:** Required/optional context
  - **Format:** Expected input format and constraints
  - **How it's used:** Where written in agent-config.yaml, how NetworkManager uses it
  - **Important:** Warnings about failures, misconfiguration consequences
  - **Example:** Real-world concrete examples
- Tooltips now match quality standard of NetworkingV2Step subnet fields
- Fixed syntax errors (backticks inside template literals replaced with single quotes)

### Technical Notes
- VIP validation logic unchanged (from v1.2.1), only error display improved
- Tooltip content focuses on bare metal/Agent-based installer patterns
- All 707 frontend tests passing

## [1.2.1] - 2026-05-17

### Changed

**Node Drawer Comprehensive Redesign (LOCAL #33 + #55 + #56)**
- Extracted Agent/IPI drawer content into separate components
  - New: `frontend/src/components/NodeDrawerAgentContent.jsx` (578 lines)
  - New: `frontend/src/components/NodeDrawerIpiContent.jsx` (215 lines)
  - Reduced `HostInventoryV2Step.jsx` from 1662 to 940 lines (-43% / -722 lines)
- Added visual grouping for like-configurations using Run oc-mirror mirror strategy pattern:
  - Root Device Hints (8 fields) in `.workflow-group`
  - Ethernet/Bond/VLAN configs in `.option-subgroup` (conditional on interface type)
  - Static IP Configuration in `.workflow-group` (conditional on mode=static)
  - DNS Configuration in `.workflow-group`
  - BMC Configuration in `.workflow-group` (conditional)
  - Advanced section in `.workflow-group` (collapsible)
- Reordered sections: **Advanced now appears above Additional Interfaces**
  - Fixes LOCAL #33 JSX parse error blocking section reorder
  - Eliminated problematic nested ternary structure
- Applied consistent visual hierarchy and spacing:
  - Top-level sections use `.workflow-group` (border, header, description)
  - Nested/conditional sections use `.option-subgroup` (left-border accent)
  - Dividers between major sections
- Responsive across drawer width range (400-800px resizable)
- Dark mode support for all new groups (existing CSS)
- Preserves all existing functionality:
  - Validation, handlers, conditional rendering (arbiter, type-based, mode-based)
  - Bond member styling, additional interfaces cards, advanced routes
- **Field alignment fixes (LOCAL #56):**
  - Fixed visual misalignment in Primary Network section
  - Converted fields to use `FieldLabelWithInfo` consistently (Primary Interface Type + IP assignment, Bond name + Bond mode, Ethernet interface + MAC)
  - Added tooltips to previously unlabeled fields (IP assignment, Bond name, Ethernet interface, Ethernet MAC)

**VIP Validation & Dynamic Placeholders (LOCAL #57 + #58)**
- **Added VIP validation for bare-metal-agent** (LOCAL #57):
  - Extended `validateVipsInMachineNetwork` to include bare-metal-agent scenarios
  - API VIP and Ingress VIP must now be within machine network CIDR for all platforms (bare-metal-ipi/agent, vsphere-ipi/agent, nutanix-ipi)
  - Validation error: "API VIPs must be within the machine network (e.g. 10.90.0.0/24)"
- **Dynamic VIP placeholders** (LOCAL #58):
  - VIP input placeholders now dynamically reflect machine network CIDR
  - Example: If machine network is 192.168.1.0/24 → API VIP placeholder shows "e.g. 192.168.1.2", Ingress VIP shows "e.g. 192.168.1.3"
  - Created `getVipPlaceholders(cidr)` helper function (suggests start+2 for API, start+3 for Ingress)
  - Defaults to "e.g. 10.90.0.2" and "e.g. 10.90.0.3" if machine network not configured
  - Updated all VIP fields in NetworkingV2Step (bare-metal, vsphere, nutanix)

### Added

- Comprehensive test suite: `frontend/tests/node-drawer-redesign.test.jsx`
  - Component extraction tests (Agent/IPI content renders without errors)
  - Visual grouping tests (8 logical sections wrapped correctly)
  - Section order tests (Advanced before Additional Interfaces)
  - Conditional rendering tests (arbiter nodes, interface types, IP modes)
  - Responsive behavior tests

### Technical Details

**Frontend**
- New components: `NodeDrawerAgentContent.jsx`, `NodeDrawerIpiContent.jsx`
- Modified: `frontend/src/steps/HostInventoryV2Step.jsx` (refactored to use components)
- Modified: `frontend/src/components/NodeDrawerAgentContent.jsx` (field alignment fixes)
- Modified: `frontend/src/steps/NetworkingV2Step.jsx` (dynamic VIP placeholders, `getVipPlaceholders` helper)
- Modified: `frontend/src/validation.js` (bare-metal-agent VIP validation)
- New test: `frontend/tests/node-drawer-redesign.test.jsx`
- No new CSS required (reused `.workflow-group` and `.option-subgroup` from Run oc-mirror)

**Benefits**
- Improved visual scannability with clear section boundaries
- Easier maintenance (smaller component files vs 1600+ line monolith)
- Consistent with app-wide grouping patterns
- Better user experience: like-configs grouped together regardless of drawer width
- Better VIP validation: catches configuration errors early (VIPs outside machine network)
- Better UX: dynamic placeholders provide contextually relevant examples

**Roadmap Updates**
- Phase 4 (Testing & Validation) deferred to v2.0.0 (post version-aware system)
- Reasoning: ~180 fields × 5 OCP versions = 900+ test cases; better to test after app structure stabilizes with version-aware work
- Current 707 frontend + 261 backend unit tests provide adequate safety net for v1.3.0

### Commits

1. `<pending>` Node drawer comprehensive redesign + VIP validation + alignment fixes (LOCAL #33 + #55 + #56 + #57 + #58)

---

## [1.2.0] - 2026-05-15

### Added

**FIPS Binary Selection (LOCAL #4 - v1.2.0 Phase 3 Complete)**
- Multi-variant `openshift-install` binary support with architecture selection
  - Linux standard, Linux FIPS RHEL 9, macOS (Intel + ARM64)
  - Supports x86_64, arm64, ppc64le, s390x architectures
- FIPS installer toggle in ReviewStep Advanced/Tools section
  - Auto-enables when FIPS mode enabled on Identity & Access tab
  - Auto-disables when FIPS mode disabled (respects user override)
- Platform/architecture dropdown with conditional options:
  - FIPS ON: Linux RHEL 9 FIPS variants only (amd64, arm64, ppc64le, s390x)
  - FIPS OFF: All standard variants (Linux + macOS Intel/ARM64)
- Binary caching by variant key: `export-{version}-{platform}-{arch}-{fips|standard}/`
- Automatic cleanup: Keeps last 2 versions, runs after successful download
- FIPS binaries preserve `-fips` suffix: `openshift-install-fips` vs `openshift-install`
- Comprehensive test suite: 11 tests validating binary URLs (OpenShift 4.21.15)
  - Partial downloads (first 6 MB) to verify accessibility
  - All variants tested: Linux FIPS (4 archs), Linux standard, macOS (2 variants)

**UI Enhancements**
- Option subgroup styling (`.option-subgroup`) for hierarchical/nested options
  - Left border (3px) + indentation (0.5rem) for visual hierarchy
  - Subtle background to group related controls
  - Dark mode support with appropriate color adjustments
  - Applied to FIPS toggle + platform/arch dropdown grouping

**AWS Platform Specifics (Partial - LOCAL #41/42)**
- Service endpoints configuration for custom VPC endpoints
  - Support for airgap/restricted AWS regions (GovCloud, Secret, Top Secret)
  - Name + URL pairs with validation
- Root volume advanced settings:
  - IOPS configuration for provisioned IOPS volumes
  - KMS key ARN for encryption-at-rest
- Enhanced tooltips for AWS-specific fields

### Fixed

**Critical: XDG_RUNTIME_DIR Template Literal Escape**
- Fixed `ReferenceError: XDG_RUNTIME_DIR is not defined` crash in RunOcMirrorStep
- Escaped `${XDG_RUNTIME_DIR}` shell variables in bash code examples
  - Affected lines: 1067, 1139 in `frontend/src/steps/RunOcMirrorStep.jsx`
  - Pattern: Shell variables in JSX template literals must use `\${VAR}` not `${VAR}`
- Added 5 regression tests (`frontend/tests/template-literal-escape-bug.test.jsx`)
  - Tests all steps with code examples
  - Documents correct escape pattern for shell variables in JSX
  - Lists 10 common shell variables that need escaping (XDG_RUNTIME_DIR, HOME, PATH, etc.)

**Critical: FIPS Binary Download (5 iterative fixes)**
1. **Corrected architecture normalization**: `x64 → x86_64` (not `amd64`) for mirror paths
   - Mirror structure: Path uses `x86_64`, filename uses `amd64`
   - URL: `https://mirror.openshift.com/pub/openshift-v4/x86_64/clients/ocp/{version}/openshift-install-rhel9-amd64.tar.gz`
2. **Fixed binary naming in archives**: FIPS binaries named `openshift-install-fips`, not `openshift-install`
   - Code now checks for both filenames after extraction
3. **Simplified download/extraction** to match proven `installer.js` pattern
   - Removed complex temp directory logic
   - Extract directly to cacheDir like oc/oc-mirror downloads
4. **Enhanced error diagnostics**:
   - Shows all attempted URLs on failure
   - Includes exact curl command, exit code, stderr output
   - Logs proxy configuration status
   - Provides troubleshooting checklist
5. **Environment variable inheritance**:
   - Subprocess now inherits HTTP_PROXY, HTTPS_PROXY, NO_PROXY
   - Critical for corporate proxy environments

**Lessons Learned (documented in CLAUDE.md handoff)**
- Binary archives can have different filenames than expected (e.g., `openshift-install-fips`)
- Mirror path conventions differ from filename conventions (x86_64 vs amd64)
- Always match proven patterns from working code (installer.js) before innovating
- Iterative debugging with enhanced error messages reveals root causes faster
- Test partial downloads (6 MB) to validate URLs without downloading full binaries

**UPI Prep Guide Links**
- Removed broken UPI prep guide links from scenario summary dropdown
  - Guides exist in `docs/UPI_PREP_GUIDES/` but cannot be served by frontend
  - Would require additional backend routes or external hosting
  - Comment added noting guides accessible in repository
- Prevents 404 errors in documentation dropdown

### Changed

- Merged main hotfix (v1.1.4) into develop to sync branches (commit daf2fef)
  - Resolves "1 commit behind main" status on GitHub
  - Preserves all develop features while incorporating hotfix
- Simplified binary download logic to match `installer.js` pattern (proven working)
- Enhanced error messages with comprehensive troubleshooting information

### Technical Details

**Backend**
- New module: `backend/src/openshiftInstaller.js` (266 lines)
  - Multi-variant installer binary management
  - Architecture normalization and URL building
  - Download with fallback, caching, cleanup
- New test suite: `backend/test/openshiftInstaller.test.js` (11 tests, ~4.4s)
  - Tests all binary variants for OpenShift 4.21.15
  - Partial downloads (first 6 MB) verify accessibility
- Enhanced: `backend/src/index.js` runtime-info endpoint
  - Added `detectedPlatform` and `detectedInstallerVariant`
- Backend tests: **261 passing** (11 new for installer)

**Frontend**
- Modified: `frontend/src/steps/ReviewStep.jsx` (lines 559-630)
  - FIPS toggle with auto-sync useEffect
  - Platform/architecture dropdown with conditional options
  - Option subgroup wrapper for visual grouping
- Modified: `frontend/src/steps/RunOcMirrorStep.jsx`
  - XDG_RUNTIME_DIR escaping (lines 1067, 1139)
- Modified: `frontend/src/styles.css`
  - Added `.option-subgroup` class (lines 5983-5996)
- New test: `frontend/tests/template-literal-escape-bug.test.jsx` (5 tests)
- Frontend tests: **697 passing** (5 new for template literal regression)

**State Schema Changes**
```javascript
exportOptions: {
  includeInstaller: boolean,
  installerUseFips: boolean,      // NEW: Use FIPS RHEL 9 variant
  installerPlatformArch: string   // NEW: "linux-amd64", "mac-arm64", "" = default
}
```

### Commits (in order)

1. `c024d58` Add FIPS binary selection + fix XDG_RUNTIME_DIR bug + UI grouping
2. `596afb9` AWS Platform Specifics + UPI prep guide cleanup + doc updates
3. `daf2fef` Merge main hotfix into develop to sync branches
4. `5eb47f1` CRITICAL FIX: Correct openshift-install binary download URLs
5. `f7af71f` Enhance openshift-install download error diagnostics
6. `14a1b9c` Simplify binary download/extraction to match working installer.js pattern
7. `1ddbb41` FIX: FIPS binary named 'openshift-install-fips' in archive
8. `f4f640d` Preserve FIPS binary name (openshift-install-fips) in cache and export

### Known Issues

None

### Migration Notes

- FIPS binaries now exported as `tools/openshift-install-fips` (not `tools/openshift-install`)
- Standard binaries exported as `tools/openshift-install`
- Cache directory structure: `export-{version}-{platform}-{arch}-{fips|standard}/`
- Old cached binaries auto-cleaned (keeps last 2 versions only)

### Documentation Updates

- Updated `docs/IMPLEMENTATION_ROADMAP_2026-05-14.md`: Marked LOCAL #4 complete
- Updated `docs/BACKLOG_STATUS.md`: DOC-LOCAL-004 marked verified_done
- Updated `docs/CLAUDE.md`: Added FIPS binary implementation lessons learned
- Updated `LOCAL_BACKLOG.md`: Marked #4 complete with implementation details

---

## [1.1.4] - 2026-05-15

### Fixed

**Critical: XDG_RUNTIME_DIR Template Literal Escape (Hotfix to main)**
- Fixed `ReferenceError: XDG_RUNTIME_DIR is not defined` crash in RunOcMirrorStep
- Escaped `${XDG_RUNTIME_DIR}` shell variables in bash code examples
  - Affected lines: 1067, 1139 in `frontend/src/steps/RunOcMirrorStep.jsx`
  - Changed `${XDG_RUNTIME_DIR}` to `\${XDG_RUNTIME_DIR}` in template literals
- Pattern: Shell variables in JSX template literals must use `\${VAR}` to prevent JavaScript interpolation
- Added 5 regression tests to prevent similar bugs (`frontend/tests/template-literal-escape-bug.test.jsx`)
  - Tests all steps with code examples (identity-access, connectivity-mirroring, trust-proxy, run-oc-mirror)
  - Documents correct escape pattern
  - Lists common shell variables that need escaping

### Technical Details

- Frontend tests: **696 passing** (5 new regression tests)
- Hotfix applied to **main branch** only (merged into develop as part of v1.2.0)

### Commits

- `6b9d4fc` CRITICAL FIX: Escape ${XDG_RUNTIME_DIR} template literal in bash examples

---

## [1.1.3] - 2026-05-14

### Fixed

- **Critical runtime error in ReviewStep.jsx** - Removed remaining `includeCredentials` variable reference
  - Error: `ReferenceError: includeCredentials is not defined` (line 372)
  - Replaced with `inclusion.pullSecret` in installConfigDisplay logic
  - Missed during v1.1.2 refactor from legacy checkboxes to granular controls
  - Tests: 682/682 frontend passing

## [1.1.2] - 2026-05-14

### Added

- **Granular export inclusion controls** (ReviewStep.jsx UI integration - highside phase 2)
  - Per-class credential inclusion controls replacing legacy includeCredentials checkbox:
    - Pull secret (install-config pullSecret)
    - Platform credentials (vSphere/Nutanix)
    - Mirror registry credentials
    - BMC credentials (for bare metal hosts)
    - Trust bundles and certificate material
    - SSH public key
    - Proxy values
  - Runtime package export option (includeHighSideRuntimePackage) - Bundle OCI-archive container images and docker-compose for disconnected deployment
  - Collapsible "Per-class inclusion controls" section for better UX organization
  - Integration with canonicalizeExportOptions and resolveSecretInclusion from v1.1.1 core modules

### Changed

- **Export Options UI redesign** - Replaced simple "Include credentials in export" and "Include certificates in export" toggles with granular per-class controls
- **State management** - Updated refresh() dependencies to track individual inclusion flags (pullSecret, mirrorRegistryCredentials, platformCredentials, bmcCredentials)
- **Pull secret preview logic** - Now checks inclusion.pullSecret instead of legacy includeCredentials flag

### Removed

- Legacy includeCredentials and includeCertificates checkboxes (replaced by granular controls)
- handleCredentialsToggle function (no longer needed with per-class UI)

### Notes

- Completes v1.1.1 phased highside integration (phase 2: UI layer)
- All v1.1.0 features preserved (YAML drawer, tooltips, scenario summary)
- Test suite: 927/927 passing (682 frontend, 245 backend)

## [1.1.1] - 2026-05-14

### Added

- **Highside infrastructure foundation** - Core backend/frontend modules for future airgap deployment workflows
  - Runtime package export system (backend/src/runtimePackage.js) - OCI-archive container image bundling for disconnected environments
  - Export inclusion framework (backend/src/exportInclusion.js, frontend/src/exportInclusion.js) - Granular credential and certificate inclusion controls
  - Placeholder engine (backend/src/placeholderEngine.js, frontend/src/placeholderEngine.js) - Safe deterministic placeholders for environment-specific fields
  - Integrated from feat/highside-lowside-packaging-foundation branch via selective cherry-pick

### Changed

- **Versioned implementation roadmap** - Created IMPLEMENTATION_ROADMAP_2026-05-14.md
  - Organizes backlog by semantic versioning (1.1.x patch, 1.x.0 minor, x.0.0 major)
  - Adds missing backlog items from BACKLOG_STATUS.md (PHX-* items)
  - Includes upgrade/mirror-only landing page flows (PHX-029) in v3.0.0 exploratory phase
  - Replaces REVISED_PHASED_PLAN_2026-05-10.md as active roadmap

- **Backlog status updates**
  - PROD-001 marked verified_done (all 927 tests passing)
  - DOC-063 marked verified_done (operator quick picks complete: Platform Plus, App Dev Suite, Quay, ODF)

### Notes

- v1.1.1 uses phased integration approach: core infrastructure only, UI integration deferred to v1.1.2
- All v1.1.0 features preserved (YAML drawer, tooltips, scenario summary, Cincinnati, proxy support)
- Test suite: 927/927 passing (682 frontend, 245 backend)

## [1.1.0] - 2026-05-14

### Added

- **Live-updating YAML drawer** (DOC-034) - Real-time YAML preview with security-first design
  - Install-config and agent-config split view with syntax highlighting (Prism.js)
  - Credential obfuscation by default (pullSecret, sshKey, passwords, tokens, proxy credentials)
  - "Show sensitive values" toggle for controlled visibility
  - Vertical drag-resize (350-800px width) and horizontal drag-resize for agent split view
  - Download buttons per YAML file with warnings for incomplete configurations
  - 100ms debounce for optimal performance
  - Mobile responsive design (tablet 90vw, mobile 100vw)
  - Tab visibility: all tabs except Landing, Blueprint, Assets & Guide, Operations
  - ImageSet preview on Operators/Run oc-mirror with source switching

- **Comprehensive tooltip expansion** (DOC-049) - 100% field coverage with gold standard formatting
  - 87/87 FieldLabelWithInfo tooltips enhanced with beginner-friendly explanations
  - **Bold** section headers with structured WHAT/WHY/WHEN/FORMAT/EXAMPLE/IMPORTANT sections
  - Real-world examples and security warnings where applicable
  - Covers all steps: Platform Specifics, Identity & Access, Networking, Connectivity, Trust, Operators, Run oc-mirror, Host Inventory

- **Live-updating scenario summary panel** (DOC-058) - Collapsible configuration overview
  - Dynamic configuration sections (Identity, Networking, Connectivity, Trust, Platform, Hosts, Operators)
  - Shows only confirmed tabs with real-time updates as user progresses
  - Dynamic documentation sources matching Field Guide logic
  - Resizable panel with drag handle (150-800px height)
  - Professional styling with bold uppercase labels, blue category headers, bullet points
  - Added replica count fields to vSphere IPI, Azure Gov IPI, IBM Cloud IPI

- **VERSION file** - Single source of truth for version tracking at repository root
- **CHANGELOG.md** - Release notes following Keep a Changelog format
- **release/1.0** branch - Preserves v1.0.0 baseline from main branch

### Fixed

- **Blueprint ↔ Operations navigation** (DOC-070) - Critical pre-lock navigation regression
  - Users can now navigate between Blueprint and Operations tabs before locking in foundational selections
  - Required for debugging Cincinnati "Update" button failures (proxy issues, network errors)
  - Operations logs accessible pre-lock for Cincinnati refresh troubleshooting
  - 7 passing tests confirm Cincinnati refresh logging integration

- **YAML drawer performance** - Reduced debounce from 500ms to 100ms for snappier real-time updates
- **YAML drawer visibility** - Fixed tab visibility on Run oc-mirror step
- **Import regression** - Removed guard blocking YAML generation on import

### Changed

- **Documentation organization** - Root directory minimized from 17 to 6 markdown files
  - Moved planning docs to `docs/` (COMPREHENSIVE_MASTER_PLAN, CATALOG_SYNC_GUIDE, SETUP_COMPLETE, TOOLTIP_EXPANSION_MASTER_PLAN)
  - Archived completed work summaries to `.archive/` (tooltip-work, scenario-summary, test-failures, yaml-drawer)
  - Updated all cross-references in CLAUDE.md and BACKLOG_STATUS.md

### Security

- **Git history cleanup** - Removed sensitive chat history file (`claude_chat_history.txt`) from all commits
  - Added to `.gitignore` to prevent future tracking
  - Complete purge from 395 commits using git-filter-repo

- **YAML drawer credential obfuscation** - All sensitive fields masked by default with opt-in visibility toggle

## [1.0.0] - 2026-05-14

### Added

- Initial stable release with core airgap installation wizard functionality
- Blueprint configuration wizard for OpenShift 4.17-4.20 disconnected installations
- Platform support: vSphere (IPI/UPI), Bare Metal (UPI), AWS, Azure, GCP, Nutanix
- Networking configuration: IPv4, IPv6, dual-stack with validation
- Cincinnati integration for release channel and patch version selection
- Operator catalog discovery and selection
- Host inventory management for bare metal deployments
- Trust bundle and proxy configuration
- Import/export configuration state
- Docker and Podman container support
- Comprehensive test suite (927 tests: 682 frontend, 245 backend)

[1.1.3]: https://github.com/bstrauss84/openshift-airgap-architect/compare/v1.1.2...v1.1.3
[1.1.2]: https://github.com/bstrauss84/openshift-airgap-architect/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/bstrauss84/openshift-airgap-architect/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/bstrauss84/openshift-airgap-architect/compare/release/1.0...v1.1.0
[1.0.0]: https://github.com/bstrauss84/openshift-airgap-architect/releases/tag/v1.0.0
