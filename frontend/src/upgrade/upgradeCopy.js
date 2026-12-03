/**
 * OpenShift Airgap Architect - Upgrade workflow help text (v2.3.0).
 *
 * Field hints follow the app's structured template (what, why it matters,
 * format/example, caveats), like mirroring/mirroringCopy.js.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */

export const ARCH_HINT = `The CPU architecture of the cluster's release payload.

**Why it matters:**
The OpenShift update graph is published separately for each architecture, and release images differ by architecture.

**Format:**
x86_64, aarch64 (arm64), s390x, ppc64le, or multi for heterogeneous clusters. With multi, Architect plans the route only: it does not prepare mirroring stages.

**Example:**
x86_64 for most clusters.`;

export const POLICY_HINT = `Which family of update channels this plan uses.

**Why it matters:**
Stable is the guided default. EUS channels (even-numbered minors) allow a Control Plane Only update from one EUS minor to the next, where worker pools update once at the end.

**Caveats:**
Fast receives releases earlier than stable. Those releases are fully supported but have had less time in the field, and a release that is only in fast cannot be staged for mirroring until it reaches stable.

**Example:**
Stable for a normal update.`;

export const SOURCE_HINT = `Where the update graph comes from.

**Why it matters:**
The graph decides which updates are recommended. On a disconnected system there is no access to api.openshift.com.

**Format:**
Public update graph (fetched by Architect from api.openshift.com only), or an imported graph: a snapshot from a plan package, or the JSON your own OpenShift Update Service returns.

**Caveats:**
Architect never fetches from an address you type; imported graphs are labelled as imported and are never presented as live.`;

export const CURRENT_CHANNEL_HINT = `The update channel the cluster is on now.

**Why it matters:**
The cluster's current release must be in this channel's graph for a route to be computed from it.

**Example:**
stable-4.y, the channel the cluster uses now. Read it with: oc get clusterversion version -o jsonpath='{.spec.channel}'

**Caveats:**
Only channels of the supported minors are offered.`;

export const CURRENT_RELEASE_HINT = `The exact release the cluster runs now.

**Why it matters:**
The route starts here; it is not mirrored again, because the cluster already runs it.

**Example:**
4.y.z. Read it with: oc get clusterversion version -o jsonpath='{.status.desired.version}'

**Caveats:**
Only releases of supported minors that are in the current channel's graph are listed.`;

export const TARGET_HINT = (channel) => `The release to end on.

**Why it matters:**
Only releases reachable from the current one through recommended updates are offered (computed in ${channel}).

**Caveats:**
Releases reachable only through an update with a known risk (a conditional update) appear only while “Include releases with known risks”, directly under this list, is on. Releases of unsupported minors are never offered.

**Example:**
4.y.z, the newest release you want to reach (within the supported minors).`;

export const CHANNEL_STRATEGY_HINT = `How the cluster's channel changes during the update.

**Why it matters:**
The cluster only sees updates that are in the channel it is on.

**Format:**
Per minor (guided, the default): set the channel to each update's minor before that update, as the update documentation describes. Single target channel: stay on the target channel throughout.

**What it changes:**
Only WHEN the channel is changed and which channel each step's check uses. The route itself is the same: both are computed on the target channel's graph.

**Caveats:**
Every update on the route is checked against the channel the cluster is on for it; a missing update blocks the route. EUS and Control Plane Only routes always stay on the EUS target channel.`;

export const SEQ_MODE_HINT = `How the stages are mirrored.

**Why it matters:**
Mirror to disk writes archives you carry across the air gap; mirror to mirror pushes straight into a registry this server can reach.

**Caveats:**
Disk to mirror loads one received transfer at a time, from each stage on the disconnected side.

**Example:**
Mirror to disk on a connected workstation.`;

export const SEQ_REGISTRY_HINT = `The registry and path oc-mirror pushes into.

**Why it matters:**
Every stage is checked against this registry after its run; the content counts as in the registry only when every image is confirmed there.

**Format:**
host[:port]/path, without a scheme.

**Example:**
mirror.example.com:8443/ocp`;

export const SEQ_SOURCE_HINT = `The Red Hat pull secret for every stage of this sequence.

**Why it matters:**
Release images and operator catalogs come from Red Hat registries.

**Caveats:**
Held in this browser tab, and in server memory only while the sequence runs. It is never written to disk, logs, job records or the plan.

**Example:**
The pull secret from console.redhat.com.`;

export const INSTRUCTIONS_REGISTRY_HINT = `Your disconnected registry, used to fill in the commands.

**Why it matters:**
Commands that name release images by digest need the registry and path they were mirrored to.

**Format:**
host[:port]/path, without credentials. Leave it empty to keep a placeholder.

**Example:**
mirror.example.com:8443/ocp`;

export const IMPORT_CHANNEL_HINT = `The channel this graph was requested for.

**Why it matters:**
A graph belongs to one channel and one architecture; it is stored and used under that channel.

**Example:**
stable-4.y (the channel parameter of the curl command).

**Caveats:**
Only channels of supported minors are accepted.`;

export const IMPORT_ORIGIN_HINT = `Where this graph came from.

**Why it matters:**
The origin is recorded with the graph and shown wherever a route uses it, so nobody mistakes an import for a live fetch.

**Format:**
Your own OpenShift Update Service, or a saved snapshot.

**Example:**
From my OpenShift Update Service.`;

export const JSON_INPUT_HINT = `A JSON document.

**Why it matters:**
Architect validates it before using it and keeps only the fields it needs.

**Format:**
Paste the JSON, choose a file, or drop it here.

**Caveats:**
Nothing here is a credential; do not paste kubeconfigs or Secrets (they are refused).`;

export const INVENTORY_KIND_HINT = `Which read-only export you are importing.

**Why it matters:**
Each kind fills different readiness checks (cluster version operator, operators, machine config pools).

**Format:**
Run the command shown below where the cluster is reachable, and paste its JSON output.

**Caveats:**
Each import replaces the previous one of the same kind.`;

export const PRESET_FILES_HINT = `One or more ImageSetConfiguration files you used before.

**Why it matters:**
They suggest operators, images and release hints so you do not start from nothing.

**Caveats:**
A file says what was asked to be mirrored. It is not evidence of what is installed, mirrored or in your registry; everything it suggests stays unverified until you or a cluster export confirms it.

**Format:**
oc-mirror v2 (v2alpha1) files are fully checked; v1 (v1alpha2) files are read for platform channels, operator packages and additional images only. Up to 10 files, 1 MiB each.`;

export const EXPLORE_SOURCE_HINT = `The exact release the cluster runs, from 4.1 on.

**Why it matters:**
The route starts here. It is found only in Red Hat's update graph as it is today.

**Format:**
x.y.z. Read it with: oc get clusterversion version -o jsonpath='{.status.desired.version}'

**Caveats:**
A release Red Hat no longer lists in any channel cannot be explored; Architect says so and suggests a next step.`;

export const EXPLORE_TARGET_HINT = (newest) => `The release to explore up to.

**Why it matters:**
An older target lets you inspect the route without choosing a supported release.

**Format:**
x.y.z, up to ${newest}. Newer minors are not supported by this version of Architect.

**Caveats:**
Exploration shows the route only. Configurations, commands and mirroring are prepared only within the planning range.`;

/** Receive offline transfer: the folder field (structured help template). */
export const OFFLINE_FOLDER_HINT = `The folder you copied from the connected side, as the Architect server sees it.

**What it looks like:**
• its name starts with oaa-upgrade- (for example oaa-upgrade-u-ab12cd34-20261120T101500Z)
• it holds README-FIRST.txt, manifest.json, SHA256SUMS, plan/ and stages/

**In a container:** name the path inside the container — a mounted volume such as /mnt/media/…, not the host path.

**If it arrived on several drives:** put the parts back into one folder, keeping its structure, then name that folder.`;


/** Choose content (U03): the one truthful rule, behind a helper icon instead of a permanent panel. */
export const OPERATORS_RULE_HINT = `Mirroring an operator is not the same as updating it on the cluster.

**Before each minor update:**
Every installed operator must allow the next minor. OLM blocks the update for any operator that declares a lower maximum OpenShift version; the readiness checks before each update show which.

**Some need action first:**
Operators whose channel is named after the OpenShift version (for example OpenShift Data Foundation stable-4.y), or that their vendor ties to the platform minor, are updated right after each platform minor — so each stage carries them from its own catalog.

**Dependencies:**
oc-mirror mirrors only the packages listed; it does not add packages an operator requires. Quick Picks include the packages Red Hat documents for that product; for other operators, check their documentation for required operators and add them.

**Not a compatibility check:**
"In catalog" means the stage's catalog publishes the package or channel. It does not mean it is installed or compatible with your cluster.`;

/** Choose content (U03): which toolbar button does what. */
export const CONTENT_BUTTONS_HINT = `Three different jobs, in this order.

**Catalog data (discover):**
Loads the list of operators Red Hat publishes for each OpenShift minor, so you can browse and pick them. Needed once per minor; several hundred MB each.

**Check selected operators (validate):**
Asks each stage's catalog whether the operators and channels you picked exist there. Run it after choosing.

**Mirroring (copy the content):**
Happens on the next phase, Mirror & export. Nothing here downloads operator images.`;

/** Choose content (U03): how to read a stage cell. */
export const CELL_LEGEND_HINT = `Each stage cell has three lines. A cell is filled only where that stage's own selection holds the operator — exactly what its ImageSetConfiguration mirrors.

**First line:**
The selected channel — what this stage mirrors.

**Second line:**
What this stage's own catalog says: ✓ in catalog · ≠ not this catalog's default · ? not confirmed here (run Check selected operators) · ○ not scanned · ✕ not in this catalog (or the channel is missing).

**Third line:**
This stage's catalog default when it differs, or "copied from stage N". Details on a row explains every stage.

**Not a compatibility check:**
None of these says the operator is compatible with your running cluster; that is a readiness check before each update.`;

/** Choose content (U06): what the three kinds of content are. */
export const EXTRA_IMAGES_HINT = `Each update mirrors three kinds of content.

**Platform:**
The OpenShift release for that update — chosen by the route, nothing to enter.

**Operators:**
From each update's own operator catalog — chosen in the table above.

**Extra images:**
Any other image your cluster needs from outside (by full reference, for example registry.example.com/team/tool:1.2). Entered once here, they go into every update; a stage that needs something different keeps its own under that stage.`;

/** D12: the terms a first-time user meets in Upgrade, in plain English (one structured help, reused). */
export const GLOSSARY_HINT = `Words used in this workflow.

**Update graph:**
Red Hat's list of which OpenShift release can update to which. Architect plans only along it.

**Known risk (conditional update):**
An update Red Hat lists with a risk that applies to every cluster or only to some. The cluster checks whether it applies (oc adm upgrade recommend).

**ImageSetConfiguration:**
The file that tells oc-mirror what to download for one stage: the release, operators and extra images.

**Archive:**
The mirror_000001.tar files oc-mirror writes; carried across, then loaded into your registry.

**OLM / CatalogSource:**
Operator Lifecycle Manager installs and updates operators; a CatalogSource is where it finds them (your mirrored catalog).

**IDMS / ITMS:**
ImageDigestMirrorSet / ImageTagMirrorSet: tell the cluster to pull images from your mirror registry instead of the internet.

**OSUS:**
OpenShift Update Service: serves the update graph inside the disconnected network so the cluster sees its updates.

**MachineHealthCheck (MHC):**
Replaces unhealthy nodes automatically; paused during updates so it does not replace nodes that are only rebooting.`;
