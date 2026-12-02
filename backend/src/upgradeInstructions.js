/**
 * Disconnected update instructions (v2.3.0, RFC §9.1). Three methods, which keep
 * the update-service BACKEND apart from the INTERFACE that performs each update:
 *   osus-console  Web console, with your OpenShift Update Service (default)
 *   osus-cli      Command line, with your OpenShift Update Service
 *   no-osus       Without OpenShift Update Service (advanced): explicit release image
 * The two update-service methods share ONE update-service setup (identical steps);
 * they differ only in how each update is performed and confirmed. Red Hat's
 * disconnected procedure (4.20–4.22): "If you have a local OpenShift Update Service,
 * you can update by using the connected web console or CLI instructions instead of
 * this procedure" (modules/update-restricted.adoc).
 *
 * Rules:
 *  - The cluster's Cluster Version Operator performs the update; Architect
 *    only explains it. Nothing here runs against a cluster.
 *  - Each hop cites the documentation of the minor the cluster is updated
 *    INTO (data/upgrade-docs/upgrade-docs.json); 5.0 documentation is never
 *    cited for 4.20–4.22.
 *  - Never generated: --force, --allow-upgrade-with-warnings,
 *    --allow-not-recommended, `oc adm upgrade accept`.
 *  - A conditional hop gets no executable update command: its risk, any
 *    imported cluster evaluation, the administrator's recorded judgment and
 *    the version-matched documentation are shown instead.
 *  - The path without OSUS uses the release digest from the update graph
 *    (`--to-image <registry>/…@sha256:…`), as the disconnected procedure
 *    requires, never a tag.
 *  - Commands carry the readiness checks still open ("run only after …");
 *    a Control Plane Only procedure is withheld until its documented
 *    prerequisites are verified or (where only the administrator can know)
 *    attested.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import fs from "node:fs";
import path from "node:path";
import { operatorGuidanceForHop, GENERIC_OPERATOR_RULE } from "./upgradeOperatorRules.js";
import { getMinorVersion } from "../../shared/versionUtils.js";
import { canonicalDataRoot } from "./canonicalDataRoot.js";
import { UPDATE_METHODS } from "./upgradeState.js";

/**
 * One label and one "when to use it" description per method, shared by the UI and the transferred
 * Markdown so both use the same words.
 */
export const METHOD_INFO = Object.freeze({
  "osus-console": {
    label: "Web console (with your OpenShift Update Service)",
    description: "Suggested if you are new to OpenShift updates: set up your own OpenShift Update Service once, then start and watch each update in the web console. The cluster offers only the updates the service recommends and shows each known risk."
  },
  "osus-cli": {
    label: "Command line (with your OpenShift Update Service)",
    description: "The same one-time update service setup, then each update is checked and started with oc adm upgrade. Use it if you prefer the command line or keep a record of the commands you ran."
  },
  "no-osus": {
    label: "Without OpenShift Update Service (advanced)",
    description: "Only when you cannot run an OpenShift Update Service in the disconnected network: you apply each release's signature ConfigMap and name each release image by its digest. The cluster cannot evaluate update risks for you."
  }
});

let docsCache = null;
export const loadUpgradeDocs = () => {
  if (!docsCache) docsCache = JSON.parse(fs.readFileSync(path.join(canonicalDataRoot(), "upgrade-docs", "upgrade-docs.json"), "utf8"));
  return docsCache;
};

/** A documentation reference for one topic at one minor. */
export const docRef = (topic, minor) => {
  const d = loadUpgradeDocs();
  const t = d.topics[topic];
  if (!t || !d.supportedMinors.includes(minor)) return null;
  return {
    topic,
    minor,
    title: `${t.title} (OpenShift ${minor})`,
    url: `${d.base}/${minor}/${t.path}${t.anchor ? `#${t.anchor}` : ""}`,
    verification: d.verification?.[minor]?.[topic] || "unverified",
    humanVerified: Boolean(d.humanVerified?.[minor]?.[topic])
  };
};

const cmd = (label, text, extra = {}) => ({ label, text, ...extra });
const digestOf = (payload) => (typeof payload === "string" && payload.includes("@sha256:") ? payload.slice(payload.indexOf("@") + 1) : null);
const registryPath = (url) => String(url || "").replace(/^[a-z]+:\/\//i, "").replace(/\/+$/, "");

/**
 * @param {object} plan
 * @param {object} ctx
 * @param {object} ctx.readiness - evaluateReadiness() result
 * @param {string} [ctx.registry] - destination registry and path (no credentials), e.g. mirror.example.com:8443/ocp
 * @param {Record<string,string>} [ctx.clusterResources] - stage id → cluster-resources directory a completed run produced
 */
export function buildInstructions(plan, { readiness, registry = "", clusterResources = {}, operators = [] } = {}) {
  const path0 = plan.path;
  if (!path0?.hops?.length) return { ok: false, code: "PATH_REQUIRED", message: "Compute the update route first." };
  const reg = registryPath(registry) || "<mirror-registry>/<path>";
  const target = plan.target;
  const targetMinor = getMinorVersion(target);
  const open = (readiness?.checks || []).filter((c) => c.state === "BLOCKED" || c.state === "NOT_CHECKED" || c.state === "PENDING");
  const openIds = open.map((c) => c.id);
  const cpoRequested = plan.strategy === "cpo";
  const cpoAllowed = cpoRequested && readiness?.cpo?.eligible === true;
  const status = {
    state: readiness?.summary?.state || "incomplete",
    message: readiness?.summary?.state === "ready-to-proceed"
      ? "Every readiness check is verified or attested. Follow the steps in order."
      : `Before you run these steps: ${[
        open.filter((c) => c.state === "BLOCKED").length ? `${open.filter((c) => c.state === "BLOCKED").length} blocked` : null,
        open.filter((c) => c.state === "PENDING").length ? `${open.filter((c) => c.state === "PENDING").length} still to do in Architect` : null,
        open.filter((c) => c.state === "NOT_CHECKED").length ? `${open.filter((c) => c.state === "NOT_CHECKED").length} not checked yet` : null
      ].filter(Boolean).join(", ")} in the readiness checks (Mirror, and "Before updating the cluster" above the updates). Each step lists what must be confirmed before you run it.`,
    clusterReadiness: readiness?.summary?.clusterReadiness || "not verified (no cluster evidence)"
  };
  const stageFor = (release) => plan.stages.find((s) => s.release === release) || null;
  const releaseRepo = `${reg}/openshift/release-images`;

  // One-time OSUS setup, documented in the TARGET minor (procedures are identical in 4.20–4.22).
  const osusSetup = [
    { title: "Make the registry trusted for the update service", doc: docRef("disconnected-osus", targetMinor), kind: "template",
      body: "The OpenShift Update Service pulls release images from your mirror registry, so the registry's CA must be in the ConfigMap the cluster image configuration references, under the key updateservice-registry (next to any host..port keys already there). First see which ConfigMap is referenced. If one is, ADD the key to it — do not replace it, or existing registry trust is lost. Only if none is referenced, create one and reference it.",
      commands: [
        cmd("Which ConfigMap is referenced now? (read-only; empty = none)", "oc get image.config.openshift.io/cluster -o jsonpath='{.spec.additionalTrustedCA.name}{\"\\n\"}'"),
        cmd("If one is referenced: add the key to THAT ConfigMap", "oc -n openshift-config set data configmap/<referenced-name> --from-file=updateservice-registry=<path-to-registry-ca.crt>"),
        cmd("Only if none is referenced: create one", "oc create configmap registry-config --from-file=updateservice-registry=<path-to-registry-ca.crt> -n openshift-config"),
        cmd("…and reference it", `oc patch image.config.openshift.io/cluster --type merge -p '{"spec":{"additionalTrustedCA":{"name":"registry-config"}}}'`)
      ] },
    { title: "Let the cluster pull from your mirror registry", doc: docRef("disconnected-osus", targetMinor), kind: "command",
      body: "The global pull secret must include credentials for your mirror registry (documented step 2). Work on a copy outside Architect: export it, add your registry's entry, then set it. Never paste registry credentials into Architect.",
      commands: [
        cmd("Export the current pull secret (read-only)", "oc get secret/pull-secret -n openshift-config --template='{{index .data \".dockerconfigjson\" | base64decode}}' > pull-secret.json"),
        cmd("After adding your registry's entry to pull-secret.json: set it", "oc set data secret/pull-secret -n openshift-config --from-file=.dockerconfigjson=pull-secret.json"),
        cmd("Remove the local copy", "shred -u pull-secret.json || rm -f pull-secret.json")
      ] },
    { title: "Install the OpenShift Update Service Operator", doc: docRef("disconnected-osus", targetMinor), kind: "template",
      body: "Mirror the cincinnati-operator package (channel v1) from the redhat-operator-index catalog (add it to a stage's operators), then install it from the CatalogSource oc-mirror created, using the Namespace, OperatorGroup and Subscription templates in the files. The template uses Manual approval, so nothing installs until you approve the InstallPlan; Architect never approves it. In the web console instead: Operators → OperatorHub → OpenShift Update Service (from your mirrored Red Hat catalog) → Install, channel v1, namespace openshift-update-service; with Manual approval, Operators → Installed Operators → the pending InstallPlan → Approve.",
      commands: [
        cmd("Find the InstallPlan waiting for approval (read-only)", "oc get installplan -n openshift-update-service"),
        cmd("Approve it", "oc patch installplan <installplan-name> -n openshift-update-service --type merge -p '{\"spec\":{\"approved\":true}}'"),
        cmd("Check the operator is installed (read-only)", "oc get csv -n openshift-update-service")
      ] },
    { title: "Provide the graph data", doc: docRef("disconnected-osus", targetMinor), kind: "info",
      body: plan.stages[0] ? `Only stage 1 (${plan.stages[0].release}) carries the update-graph image (graph: true): one image, openshift/graph-image:latest, holding Red Hat's whole public update graph as of when stage 1 was mirrored. It serves every stage, because the update service only offers releases that are in your registry. Load stage 1 into the registry first; when it is loaded (disk to mirror) or mirrored straight into the registry, oc-mirror writes cluster-resources/updateService.yaml naming it. Loading an older stage 1 archive later rolls the graph back; if the route was re-planned or Red Hat published new risks since, mirror stage 1 again. Without it, build the graph-data image as the documentation describes.` : "Prepare the stages first; stage 1 carries the update-graph image." },
    { title: "Create the UpdateService", doc: docRef("disconnected-osus", targetMinor), kind: "template",
      body: "Use the updateService.yaml oc-mirror wrote when stage 1 was loaded (it names your registry and graph image), or the updateservice.yaml template in the plan files — not both: they create two UpdateServices with different names (update-service-oc-mirror and service). oc-mirror's file has no namespace, so apply it in openshift-update-service. In the web console instead: Operators → Installed Operators → OpenShift Update Service → Update Service → Create UpdateService (YAML view), paste that file; the name must be 63 characters or less.",
      commands: [
        cmd("Apply oc-mirror's UpdateService (in the update service's namespace)", `oc apply -n openshift-update-service -f ${clusterResources.s1 ? `${clusterResources.s1}/updateService.yaml` : "<stage-1 cluster-resources>/updateService.yaml"}`),
        cmd("Wait for the policy engine URI", "oc get updateservice -n openshift-update-service -o jsonpath='{.items[0].status.policyEngineURI}{\"\\n\"}'")
      ] },
    { title: "Point the cluster at the update service", doc: docRef("disconnected-osus", targetMinor), kind: "command",
      body: "The Cluster Version Operator reads update recommendations from this upstream. The route's TLS certificate must be trusted (cluster-wide proxy trustedCA when it is not signed by a trusted CA). In the web console instead: copy the UpdateService's Policy Engine URI from its details page, add /api/upgrades_info/v1/graph, then Administration → Cluster Settings → ClusterVersion details → YAML: set spec.upstream to that URL → Save.",
      commands: [
        cmd("Read the graph URL", "NAMESPACE=openshift-update-service; NAME=$(oc get updateservice -n $NAMESPACE -o jsonpath='{.items[0].metadata.name}'); POLICY_ENGINE_GRAPH_URI=\"$(oc -n $NAMESPACE get updateservice $NAME -o jsonpath='{.status.policyEngineURI}/api/upgrades_info/v1/graph{\"\\n\"}')\"; echo $POLICY_ENGINE_GRAPH_URI"),
        cmd("Set the upstream", "oc patch clusterversion version --type merge -p \"{\\\"spec\\\":{\\\"upstream\\\":\\\"${POLICY_ENGINE_GRAPH_URI}\\\"}}\""),
        cmd("Check the service answers for your channel (read-only; it can take a few minutes after the UpdateService is created)", `curl -sS --fail --cacert <route-ca.crt> "$POLICY_ENGINE_GRAPH_URI?channel=${path0.hops[0].channel}" | head -c 300`)
      ],
      requires: openIds.filter((id) => id === "osus-health") }
  ];

  const MHC_LIST = "oc get machinehealthcheck -n openshift-machine-api -o jsonpath='{.items[*].metadata.name}'";
  const mhcStep = (when, method) => (method === "osus-console"
    ? { title: when === "before" ? "Pause every MachineHealthCheck" : "Resume the MachineHealthChecks", kind: "console", doc: docRef("performing", targetMinor),
      body: when === "before"
        ? "Documented prerequisite: nodes rebooting during the update must not be replaced. Compute → MachineHealthChecks → each one → Edit annotations → add cluster.x-k8s.io/paused (empty value) → Save."
        : "After the last update: Compute → MachineHealthChecks → each one → Edit annotations → remove cluster.x-k8s.io/paused → Save." }
    : { title: when === "before" ? "Pause every MachineHealthCheck" : "Resume the MachineHealthChecks", kind: "command", doc: docRef("performing", targetMinor),
      body: when === "before" ? "Documented prerequisite: nodes rebooting during the update must not be replaced. Resume them after the last update." : "After the last update, remove the pause so unhealthy machines are remediated again.",
      commands: [cmd(when === "before" ? "Pause them" : "Resume them", `for mhc in $(${MHC_LIST}); do oc -n openshift-machine-api annotate machinehealthcheck $mhc cluster.x-k8s.io/paused${when === "before" ? "=\"\"" : "-"}; done`)] });
  // Where the reader acts (owner item 10): named for every method.
  const OC_WHERE = "Run these on a machine inside the disconnected network where oc is logged in to the cluster as cluster-admin, with an oc client of the target version (oc version --client). Commands marked read-only change nothing.";
  const WHERE = {
    "osus-console": "Use the cluster's web console as cluster-admin for each update. The one-time update service setup is the same as for the command line: run its commands where oc is logged in to the cluster as cluster-admin (some steps also name their web console form; registry trust and the pull secret have none).",
    "osus-cli": OC_WHERE,
    "no-osus": OC_WHERE
  };
  const cpoMinors = path0.hops.map((h) => getMinorVersion(h.to));
  const cpoFrom = getMinorVersion(path0.path[0]);
  const cpoVia = [...new Set(cpoMinors.slice(0, -1))].filter((m) => m !== cpoFrom && m !== targetMinor);
  const cpoSteps = (when) => (cpoAllowed ? [{
    title: when === "before" ? "Pause every pool except master (Control Plane Only)" : "Unpause the pools",
    doc: docRef("control-plane-only", targetMinor), kind: "command",
    body: when === "before" ? `Worker nodes stay on ${cpoFrom} while the control plane goes${cpoVia.length ? ` through ${cpoVia.join(", ")}` : ""} to ${targetMinor}; they update once, at the end.` : "The worker nodes now update directly to the final release.",
    commands: [cmd(when === "before" ? "Pause non-master pools" : "Unpause non-master pools", `for pool in $(oc get mcp -o jsonpath='{range .items[?(@.metadata.name!="master")]}{.metadata.name}{" "}{end}'); do oc patch mcp/$pool --type merge -p '{"spec":{"paused":${when === "before"}}}'; done`)]
  }] : []);

  const hopSteps = (method) => path0.hops.map((hop, i) => {
    const minor = getMinorVersion(hop.to);
    const stage = stageFor(hop.to);
    const prevChannel = i === 0 ? plan.currentChannel : path0.hops[i - 1].channel;
    const steps = [];
    let hopOperatorsAfter = null;
    const docs = [docRef(method === "no-osus" ? "disconnected-no-osus" : method === "osus-cli" ? "disconnected-osus" : "performing", minor), docRef("preparing", minor)].filter(Boolean);
    const requires = openIds.filter((id) => id === `content-${stage?.id}` || id === `signatures-${stage?.id}` || ["cvo-health", "cvo-upgradeable", "etcd-backup", "operator-compat", "mcp-health", "graph-freshness", "route", "current-version"].includes(id) || (id === "admin-acks" && minor === "4.22"));
    steps.push({ title: `Make the ${hop.to} content available to the cluster`, kind: "command",
      body: stage ? `Stage ${stage.id.slice(1)} must be in the registry (verified). Apply the cluster resources its disk-to-mirror or mirror-to-mirror run wrote: ImageDigestMirrorSet / ImageTagMirrorSet, the ${minor} CatalogSource, and the release signature ConfigMap.` : "Prepare this release as a stage first.",
      commands: stage ? [
        method === "no-osus"
          // Without the update service the UpdateService resource (written when the stage mirrored graph data) must not be applied: its CRD does not exist.
          ? cmd("Apply the stage's cluster resources (except updateService.yaml)", `find ${clusterResources[stage.id] || `<stage-${stage.id.slice(1)} cluster-resources directory>`} -maxdepth 1 -type f \\( -name '*.yaml' -o -name '*.json' \\) ! -name updateService.yaml -exec oc apply -f {} \\;`)
          : method === "osus-console"
            ? cmd("Apply the stage's cluster resources (or paste each file into the console's Import YAML (+) page)", `oc apply -f ${clusterResources[stage.id] || `<stage-${stage.id.slice(1)} cluster-resources directory>`}/`)
            : cmd("Apply the stage's cluster resources", `oc apply -f ${clusterResources[stage.id] || `<stage-${stage.id.slice(1)} cluster-resources directory>`}/`),
        cmd("Check they are in place (read-only)", "oc get imagedigestmirrorset,imagetagmirrorset && oc get catalogsource -n openshift-marketplace")
      ] : [],
      doc: docRef("oc-mirror-v2", minor) });
    if (hop.kind === "minor") {
      // Owner Quick Start P0: per chosen operator, what must be true BEFORE this update (verified product rules only),
      // then the generic rule. The AFTER part is its own step after the update (see below).
      const lastMinorIndex = path0.hops.map((h) => h.kind).lastIndexOf("minor");
      const g = operatorGuidanceForHop(hop, { isLastMinorHop: i === lastMinorIndex, chosen: operators });
      steps.push({ title: `Operators before updating to ${minor}`, kind: "info", doc: docRef("operators-admin", getMinorVersion(hop.from)),
        body: `${GENERIC_OPERATOR_RULE} Architect never approves InstallPlans.`,
        operatorRules: g.before.length || g.unknown.length ? { when: "before", items: g.before, unknown: g.unknown } : null });
      hopOperatorsAfter = g.after.length ? { when: "after", items: g.after, unknown: [] } : null;
    }
    if (hop.conditional) {
      const evaluate = method === "osus-console"
        ? "In the console, Administration → Cluster Settings → Select a version shows it only with “Include versions with known issues”, together with each risk and whether it applies to this cluster."
        : method === "no-osus"
          ? "Without the update service the cluster has no conditional-update data to evaluate: review each risk below against your cluster yourself."
          : "With the update service in place, the cluster evaluates each risk itself (read-only command below; it needs a token login, not certificate authentication).";
      steps.push({ title: `${hop.from} → ${hop.to} is a conditional update`, kind: "risk", doc: docRef("conditional-updates", minor),
        body: `No executable update command is generated for a conditional update. ${evaluate} Follow the documentation. Acknowledging a risk here records your judgment; it does not make the update safe for your cluster.`,
        risks: hop.risks,
        commands: method === "osus-cli" ? [cmd("Evaluate on the cluster (read-only)", `oc adm upgrade recommend --version ${hop.to}`)] : [] });
      // Owner Quick Start verification: the operator steps after the update apply to a conditional update too, if the
      // administrator takes it (the early return used to drop them).
      if (hopOperatorsAfter) steps.push({ title: `Operators after updating to ${minor}`, kind: "info", doc: docRef("operators-admin", minor),
        body: `If you take this update: update these from the ${minor} catalog (stage ${stage?.id?.slice(1) || "?"} carries their ${minor} channels). With Automatic approval OLM updates them by itself once the new catalog is in place; with Manual approval you approve each InstallPlan. Architect never approves InstallPlans.`,
        operatorRules: hopOperatorsAfter });
      return { index: i, from: hop.from, to: hop.to, channel: hop.channel, kind: hop.kind, conditional: true, docs, steps };
    }
    if (method === "osus-console") {
      if (hop.channel !== prevChannel) steps.push({ title: `Set the channel to ${hop.channel}`, kind: "console", doc: docRef("performing", minor), body: `Administration → Cluster Settings → Details → Channel → ${hop.channel} → Save.`, requires });
      steps.push({ title: `Update to ${hop.to}`, kind: "console", doc: docRef("performing", minor), body: `Administration → Cluster Settings → Details → Select a version → ${hop.to} → Update. The list shows only what the cluster's update service recommends; ${hop.to} appears once the update service and stage ${stage?.id?.slice(1) || "?"} content are in place.`, requires });
      steps.push({ title: "Watch the update", kind: "console", doc: docRef("performing", minor), body: "Administration → Cluster Settings shows progress; Compute → MachineConfigPools shows node updates. Wait for Completed before the next step." });
    } else if (method === "osus-cli") {
      if (hop.channel !== prevChannel) steps.push({ title: `Change the channel to ${hop.channel}`, kind: "command", doc: docRef("performing", minor), commands: [cmd("Set the channel", `oc adm upgrade channel ${hop.channel}`)], requires });
      steps.push({ title: `Update to ${hop.to}`, kind: "command", doc: docRef("performing", minor), requires,
        commands: [
          cmd("Confirm the cluster recommends it (read-only)", `oc adm upgrade recommend --version ${hop.to}`),
          cmd("Start the update", `oc adm upgrade --to=${hop.to}`)
        ] });
      steps.push({ title: "Watch the update", kind: "command", doc: docRef("performing", minor), commands: [cmd("Status", "oc adm upgrade status"), cmd("Cluster operators", "oc get clusteroperators")] });
    } else {
      const digest = digestOf(hop.payload);
      steps.push({ title: `Update to ${hop.to} by digest`, kind: "command", doc: docRef("disconnected-no-osus", minor), requires,
        // Closed finding (2026-12-02): Red Hat's without-OSUS procedure has no channel step, and --allow-explicit-upgrade
        // tells the cluster to skip its own recommendation check — so say what protects this update instead.
        body: `Without the update service, the cluster is told the exact release image. ${hop.to}'s digest comes from the update graph (${hop.payload || "unknown"}); the image must already be in your registry (stage ${stage?.id?.slice(1) || "?"}). No channel change is needed for this method. --allow-explicit-upgrade means the cluster skips its own check of whether this update is recommended: Architect generates this command only for updates Red Hat's update graph recommends on this route, never for a conditional update — if the route was computed some time ago, compute it again before you run it.`,
        commands: digest ? [
          cmd("Check the release image is in the registry (read-only)", `oc adm release info ${releaseRepo}@${digest} | head -5`),
          cmd("Start the update", `oc adm upgrade --allow-explicit-upgrade --to-image ${releaseRepo}@${digest}`)
        ] : [] });
      steps.push({ title: "Watch the update", kind: "command", doc: docRef("performing", minor), commands: [cmd("Status", "oc adm upgrade status"), cmd("Cluster version", "oc get clusterversion")] });
    }
    steps.push(method === "osus-console"
      ? { title: `Confirm ${hop.to} finished before going on`, kind: "console", doc: docRef("performing", minor),
        body: `Administration → Cluster Settings shows ${hop.to} with no update in progress; Compute → Nodes are all Ready; Compute → MachineConfigPools show Updated. Only then start the next update.` }
      : { title: `Confirm ${hop.to} finished before going on`, kind: "command", doc: docRef("performing", minor),
        body: `Done when oc adm upgrade reports “Cluster version is ${hop.to}”, every node is Ready, every pool is Updated, and no cluster operator is Degraded. Only then start the next update.`,
        commands: [cmd("Cluster version (read-only)", "oc adm upgrade"), cmd("Nodes and pools (read-only)", "oc get nodes && oc get mcp"), cmd("Cluster operators (read-only)", "oc get clusteroperators")] });
    if (hop.controlPlaneOnly) steps.push({ title: "Control plane only", kind: "info", doc: docRef("control-plane-only", targetMinor), body: `Only the control plane updates to ${minor} in this step; the paused pools stay on ${cpoFrom}.` });
    if (hopOperatorsAfter) steps.push({ title: `Operators after updating to ${minor}`, kind: "info", doc: docRef("operators-admin", minor),
      body: `Update these from the ${minor} catalog (stage ${stage?.id?.slice(1) || "?"} carries their ${minor} channels). With Automatic approval OLM updates them by itself once the new catalog is in place; with Manual approval you approve each InstallPlan. Architect never approves InstallPlans.`,
      operatorRules: hopOperatorsAfter });
    return { index: i, from: hop.from, to: hop.to, channel: hop.channel, kind: hop.kind, conditional: false, docs, steps };
  });

  const noOsusPrereqs = [
    { title: "Apply the release signature ConfigMap of each stage", kind: "command", doc: docRef("disconnected-no-osus", targetMinor),
      body: "Without the update service the cluster must already hold each release's signature. oc-mirror writes it as cluster-resources/signature-configmap.json in every disk-to-mirror or mirror-to-mirror run.",
      commands: plan.stages.map((s) => cmd(`Stage ${s.id.slice(1)} (${s.release})`, `oc apply -f ${clusterResources[s.id] || `<stage-${s.id.slice(1)} cluster-resources>`}/signature-configmap.json`)) },
    { title: "Pause MachineHealthChecks during the update", kind: "command", doc: docRef("disconnected-no-osus", targetMinor),
      body: "The documented prerequisite for updating without the update service; remove the annotation after the update.",
      commands: [cmd("Pause every MachineHealthCheck", "for mhc in $(oc get machinehealthcheck -n openshift-machine-api -o jsonpath='{.items[*].metadata.name}'); do oc -n openshift-machine-api annotate machinehealthcheck $mhc cluster.x-k8s.io/paused=\"\"; done")] }
  ];

  const methods = {};
  const NOTE = {
    "osus-console": "The web console updates through the cluster's update service, so the service is set up first (the same setup as for the command line). It cannot update to an explicit release image.",
    "osus-cli": "The update service gives the cluster the same recommendations a connected cluster gets, including its own evaluation of conditional-update risks (oc adm upgrade recommend). The setup is the same as for the web console.",
    "no-osus": "Use this when no OpenShift Update Service runs in the disconnected environment: each update names the exact release image by digest, and the cluster cannot evaluate conditional-update risks."
  };
  for (const method of UPDATE_METHODS) {
    const osus = method !== "no-osus";
    methods[method] = {
      method,
      label: METHOD_INFO[method].label,
      description: METHOD_INFO[method].description,
      osus,
      recommended: method === "osus-console",
      note: NOTE[method],
      where: WHERE[method],
      // ONE update-service setup for both update-service methods (the same step objects).
      setup: osus ? osusSetup : noOsusPrereqs,
      before: [...(osus ? [mhcStep("before", method)] : []), ...cpoSteps("before")],
      hops: hopSteps(method),
      after: [...cpoSteps("after"), mhcStep("after", method)],
      cpo: cpoRequested ? (cpoAllowed
        ? { state: "included", message: "The Control Plane Only steps are included because their documented prerequisites are verified or attested." }
        : { state: "withheld", message: `The Control Plane Only pause/unpause steps are withheld until these are verified or attested: ${(readiness?.cpo?.missing || []).join(", ")}. Without them, follow the standard per-step update.`, doc: docRef("control-plane-only", targetMinor) }) : null
    };
  }
  return {
    ok: true,
    status,
    target,
    targetMinor,
    route: path0.path,
    selectedBy: path0.selectedBy,
    tieBreakNote: path0.selectedBy === "default-convention" ? "Among equally short recommended routes, the one with the highest release at each step is shown by convention. That is not a safety ranking; you may choose another route." : "You chose this route.",
    methods,
    never: ["--force", "--allow-upgrade-with-warnings", "--allow-not-recommended", "oc adm upgrade accept"]
  };
}
