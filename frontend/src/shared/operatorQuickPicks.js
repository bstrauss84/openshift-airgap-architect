/**
 * OpenShift Airgap Architect - Operator Scenario Quick Picks (SHARED)
 *
 * A Quick Pick is a VERSION-AWARE PRESET: for a given OpenShift minor it names
 * the exact package set the preset stands for. It is therefore data that two
 * different layers need:
 *
 *   - `steps/OperatorsStep.jsx` renders the buttons and applies/removes a pick;
 *   - `shared/operatorMinorReconciliation.js` must RE-EVALUATE a pick's
 *     membership when the locked minor changes.
 *
 * It used to live module-private inside `OperatorsStep.jsx`, which exports only
 * the component. Reconciliation could not read it, so a cross-minor transition
 * re-stamped metadata on the ALREADY-SELECTED entries and never performed the
 * set difference against the destination minor's row. Switching 4.22 -> 4.20
 * with "OpenShift AI" selected therefore did not add the 4.20-only
 * `rhods-prometheus-operator` until the user toggled the pick off and on, and
 * 4.20 -> 4.22 left that package parked as unresolvable intent forever.
 *
 * This module is DATA ONLY and is moved VERBATIM. Nothing about any pick's
 * membership changed when it was lifted out of the step.
 *
 * @author Bill Strauss
 *
 * Developed with AI assistance from Claude (Anthropic) and Cursor AI.
 */

export const scenarios = [
  {
    id: "virtualization",
    label: "Virtualization",
    picks: {
      redhat: ["kubevirt-hyperconverged", "mtv-operator", "kubernetes-nmstate-operator"]
    }
  },
  {
    id: "local-storage",
    label: "Local Storage",
    picks: { redhat: ["lvms-operator", "local-storage-operator"] }
  },
  {
    id: "openshift-ai",
    label: "OpenShift AI",
    // Version-aware since the 4.22 flip: `rhods-prometheus-operator` is present in the
    // redhat catalog at 4.20 and 4.21 but ABSENT at 4.22, and applyScenario skips a
    // not-found package silently. 4.20/4.21 keep the shipped set unchanged; 4.22 omits
    // the package with NO replacement — the 4.22 rhods-operator FBC declares no OLM
    // dependency on it, never references it, and ships no Prometheus image.
    // Evidence: docs/minor-release/4.22/rhoai-package-evidence-4.22.json (finding B1).
    versionPicks: {
      "4.20": { redhat: ["rhods-operator", "rhods-prometheus-operator", "nfd"], certified: ["gpu-operator-certified"] },
      "4.21": { redhat: ["rhods-operator", "rhods-prometheus-operator", "nfd"], certified: ["gpu-operator-certified"] },
      "4.22": { redhat: ["rhods-operator", "nfd"], certified: ["gpu-operator-certified"] }
    }
  },
  {
    id: "compliance",
    label: "Compliance and Security",
    description: "File integrity monitoring (AIDE) and compliance scanning",
    picks: { redhat: ["compliance-operator", "file-integrity-operator"] }
  },
  {
    id: "disconnected",
    label: "Disconnected Update Support",
    picks: { redhat: ["cincinnati-operator"] }
  },
  {
    id: "qol",
    label: "Quality of Life",
    // devworkspace-operator: required by web-terminal (>=0.6.0) and devspaces (>=0.12.0) — olm.package.required on
    // their default-channel heads in the real 4.20, 4.21 and 4.22 redhat-operator-index catalogs (checked
    // 2026-11-30). oc-mirror v2 does not add required packages, so the pick must list it.
    description: "Web Terminal, DevSpaces, and Red Hat Developer Hub (Backstage-based internal developer platform). Includes the DevWorkspace Operator, which Web Terminal and DevSpaces require.",
    picks: { redhat: ["web-terminal", "devspaces", "rhdh", "devworkspace-operator"] }
  },
  {
    id: "node-health",
    label: "Node Health and Maintenance",
    picks: { redhat: ["self-node-remediation", "fence-agents-remediation", "node-healthcheck-operator", "node-maintenance-operator", "node-observability-operator"] }
  },
  {
    id: "gitops",
    label: "GitOps",
    picks: { redhat: ["openshift-gitops-operator"] }
  },
  {
    id: "cicd",
    label: "CI/CD",
    picks: { redhat: ["openshift-pipelines-operator-rh"] }
  },
  {
    id: "odf",
    label: "OpenShift Data Foundation (Base)",
    description: "Persistent storage with file, block, and object support - base packages for disconnected mirroring",
    versionPicks: {
      "4.16": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator"] },
      "4.17": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator"] },
      "4.18": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies"] },
      "4.19": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies"] },
      "4.20": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator"] },
      "4.21": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator"] },
      "4.22": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator", "ocs-tls-profiles"] }
    }
  },
  {
    id: "odf-local-storage",
    label: "ODF + Local Storage",
    description: "ODF base packages + local-storage-operator for internal mode deployments (Ceph on local disks)",
    versionPicks: {
      "4.16": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "local-storage-operator"] },
      "4.17": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "local-storage-operator"] },
      "4.18": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "local-storage-operator"] },
      "4.19": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "local-storage-operator"] },
      "4.20": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator", "local-storage-operator"] },
      "4.21": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator", "local-storage-operator"] },
      "4.22": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator", "ocs-tls-profiles", "local-storage-operator"] }
    }
  },
  {
    id: "odf-disaster-recovery",
    label: "ODF + Disaster Recovery",
    // 4.22: odr-volsync-plugin-operator requires the volsync.backube ReplicationSource/ReplicationDestination APIs
    // (olm.gvk.required); in the 4.22 catalog only volsync-product provides them (checked 2026-11-30).
    description: "ODF base packages + Regional-DR/Metro-DR operators for disaster recovery configurations. Includes VolSync where the catalog's ODF VolSync plugin requires it.",
    versionPicks: {
      "4.16": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "odf-multicluster-orchestrator", "odr-cluster-operator", "odr-hub-operator"] },
      "4.17": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-multicluster-orchestrator", "odr-cluster-operator", "odr-hub-operator"] },
      "4.18": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-multicluster-orchestrator", "odr-cluster-operator", "odr-hub-operator"] },
      "4.19": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-multicluster-orchestrator", "odr-cluster-operator", "odr-hub-operator"] },
      "4.20": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator", "odf-multicluster-orchestrator", "odr-cluster-operator", "odr-hub-operator"] },
      "4.21": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator", "odf-multicluster-orchestrator", "odr-cluster-operator", "odr-hub-operator"] },
      "4.22": { redhat: ["ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator", "ocs-tls-profiles", "odf-multicluster-orchestrator", "odr-cluster-operator", "odr-hub-operator", "odr-volsync-plugin-operator", "volsync-product"] }
    }
  },
  {
    id: "platform-plus",
    label: "OpenShift Platform Plus",
    description: "Multi-cluster management (ACM + MCE), security (ACS), registry (Quay), and storage (ODF base stack)",
    versionPicks: {
      "4.16": { redhat: ["advanced-cluster-management", "multicluster-engine", "rhacs-operator", "quay-operator", "ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator"] },
      "4.17": { redhat: ["advanced-cluster-management", "multicluster-engine", "rhacs-operator", "quay-operator", "ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator"] },
      "4.18": { redhat: ["advanced-cluster-management", "multicluster-engine", "rhacs-operator", "quay-operator", "ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies"] },
      "4.19": { redhat: ["advanced-cluster-management", "multicluster-engine", "rhacs-operator", "quay-operator", "ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies"] },
      "4.20": { redhat: ["advanced-cluster-management", "multicluster-engine", "rhacs-operator", "quay-operator", "ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator"] },
      "4.21": { redhat: ["advanced-cluster-management", "multicluster-engine", "rhacs-operator", "quay-operator", "ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator"] },
      "4.22": { redhat: ["advanced-cluster-management", "multicluster-engine", "rhacs-operator", "quay-operator", "ocs-operator", "odf-operator", "mcg-operator", "odf-csi-addons-operator", "ocs-client-operator", "odf-prometheus-operator", "recipe", "rook-ceph-operator", "cephcsi-operator", "odf-dependencies", "odf-external-snapshotter-operator", "ocs-tls-profiles"] }
    }
  },
  {
    id: "app-dev-suite",
    label: "App Development Suite",
    description: "GitOps, CI/CD pipelines, cloud IDE, and web terminal. Includes the DevWorkspace Operator, which the cloud IDE and web terminal require.",
    // The package set genuinely does not vary by minor, but it is still declared
    // per-minor: with `default` removed there is no fallback, so a supported minor
    // without a row has no Quick Pick at all.
    versionPicks: {
      "4.20": { redhat: ["openshift-gitops-operator", "openshift-pipelines-operator-rh", "devspaces", "web-terminal", "devworkspace-operator"] },
      "4.21": { redhat: ["openshift-gitops-operator", "openshift-pipelines-operator-rh", "devspaces", "web-terminal", "devworkspace-operator"] },
      "4.22": { redhat: ["openshift-gitops-operator", "openshift-pipelines-operator-rh", "devspaces", "web-terminal", "devworkspace-operator"] }
    }
  },
  {
    id: "logging",
    label: "Logging Stack",
    description: "Cluster logging with Loki log aggregation (Elasticsearch deprecated in 5.x+)",
    picks: { redhat: ["cluster-logging", "loki-operator"] }
  },
  {
    id: "service-mesh",
    label: "Service Mesh",
    // `jaeger-product` was removed here: Red Hat's own distributed-tracing
    // documentation states the Jaeger Operator is removed from the
    // redhat-operators catalog, support for Jaeger 3.5 ended 2025-11-03 —
    // before any minor this tool supports — and the real `oc-mirror --v2 list
    // operators` scan confirms it is absent at 4.20, 4.21 and 4.22 alike. It was
    // therefore a stale reference that `applyScenario` skipped silently, so this
    // Quick Pick promised three operators and mirrored two.
    //
    // NOT replaced by Tempo/OpenTelemetry. Service Mesh 3 no longer installs or
    // manages tracing components at all, and the OSSM distributed-tracing
    // chapter lists the Tempo and OpenTelemetry operators as prerequisites of an
    // OPTIONAL tracing integration, not of Service Mesh. Offering a tracing
    // Quick Pick is a separate product decision. See DOC-184.
    description: "Istio-based service mesh with Kiali observability",
    picks: { redhat: ["servicemeshoperator", "kiali-ossm"] }
  },
  {
    id: "serverless",
    label: "Serverless",
    description: "Knative-based serverless workloads (Serving and Eventing)",
    picks: { redhat: ["serverless-operator"] }
  },
  {
    id: "network-observability",
    label: "Network Observability",
    description: "eBPF-based network traffic monitoring and analysis",
    picks: { redhat: ["netobserv-operator"] }
  },
  {
    id: "cost-management",
    label: "Cost Management",
    description: "Cluster cost tracking and resource usage metrics",
    picks: { redhat: ["costmanagement-metrics-operator"] }
  },
  {
    id: "quay",
    label: "Red Hat Quay",
    description: "Enterprise container registry with enhanced RBAC",
    picks: { redhat: ["quay-operator"] }
  },
  {
    id: "quay-bridge",
    label: "Quay + OpenShift Integration",
    description: "Quay as default OpenShift registry with namespace sync and ImageStream mirroring",
    picks: { redhat: ["quay-operator", "quay-bridge-operator"] }
  }
];

/**
 * Resolve a Quick Pick's package set for one OpenShift minor.
 *
 * There is deliberately NO `default` fallback. A version-aware Quick Pick that
 * has no row for the selected minor returns `null` and fails closed, because
 * the alternative is worse than no Quick Pick: resolution used to fall through
 * to `default`, so enabling a new minor without authoring its rows made every
 * ODF Quick Pick silently serve the previous minor's package list, and
 * `applyScenario` skips a not-found package without warning. The user would
 * mirror a short set and be told nothing.
 *
 * Flat Quick Picks keep their minor-independent `picks`.
 *
 * @returns {Object|null} `{ catalogId: string[] }`, or null when undefined for this minor
 */
export const resolveScenarioPicks = (scenario, minor) => {
  if (scenario?.versionPicks) return scenario.versionPicks[minor] || null;
  return scenario?.picks || null;
};

/*
 * Selection logic shared by Install (OperatorsStep) and Mirroring
 * (OperatorsSection) — v2.2.0 R-UX07. Pure functions: callers own their state.
 * Ownership is the operator's `sources` (["manual"], a Quick Pick id, or an
 * "import:…" source); Install additionally records `scenarioAdded`.
 */

/** Adds `source` to an operator's sources; an operator without any counts as manually selected. */
export const ensureSources = (op, source) => {
  const sources = new Set(op.sources && op.sources.length ? op.sources : ["manual"]);
  if (source) sources.add(source);
  return { ...op, sources: Array.from(sources) };
};

const sameId = (item, found) => item.id === found.id;

/**
 * Adds a Quick Pick's operators for `minor`, taken only from the loaded
 * catalogs (never invented): a name the catalogs do not contain is reported
 * in `missing`, not added.
 * @returns {{ selected: object[], scenarioAdded: object, added: string[], missing: string[] } | null}
 *   null when the Quick Pick is not defined for `minor` (no fallback to another minor)
 */
export function applyScenarioPicks({ selected = [], scenarioAdded = {}, scenario, minor, catalogs = {}, catalogImages = {}, matches = sameId }) {
  const picks = resolveScenarioPicks(scenario, minor);
  if (!picks) return null;
  const nextSelected = [...selected];
  const nextAdded = { ...scenarioAdded };
  const added = [];
  const missing = [];
  Object.entries(picks).forEach(([catalogId, names]) => {
    const list = catalogs[catalogId] || [];
    names.forEach((name) => {
      const target = name.toLowerCase();
      const found = list.find((op) => op.name?.toLowerCase() === target);
      if (!found) { missing.push(name); return; }
      const existingIndex = nextSelected.findIndex((item) => matches(item, found));
      if (existingIndex >= 0) {
        const prevSources = selected.find((item) => matches(item, found))?.sources || [];
        nextSelected[existingIndex] = ensureSources(nextSelected[existingIndex], scenario.id);
        if (!prevSources.includes(scenario.id)) {
          nextAdded[found.id] = { ...(nextAdded[found.id] || {}), [scenario.id]: true };
        }
        return;
      }
      nextSelected.push({ ...found, catalogImage: catalogImages[catalogId], sources: [scenario.id] });
      nextAdded[found.id] = { ...(nextAdded[found.id] || {}), [scenario.id]: true };
      added.push(found.name);
    });
  });
  return { selected: nextSelected, scenarioAdded: nextAdded, added, missing };
}

/**
 * Removes a Quick Pick: drops its source from every operator and removes only
 * operators it added that no other source (manual, another Quick Pick, an
 * import) still holds. Without `scenarioAdded` (Mirroring keeps none),
 * ownership is decided by `sources` alone.
 * @returns {{ selected: object[], scenarioAdded: object|null }}
 */
export function removeScenarioPicks({ selected = [], scenarioAdded = null, scenarioId }) {
  const nextAdded = scenarioAdded ? { ...scenarioAdded } : null;
  const nextSelected = selected
    .map((op) => {
      const sources = (op.sources || ["manual"]).filter((source) => source !== scenarioId);
      const addedByScenario = nextAdded ? Boolean(nextAdded[op.id]?.[scenarioId]) : (op.sources || []).includes(scenarioId);
      if (nextAdded) {
        const entry = { ...(nextAdded[op.id] || {}) };
        delete entry[scenarioId];
        if (Object.keys(entry).length === 0) delete nextAdded[op.id];
        else nextAdded[op.id] = entry;
      }
      if (addedByScenario && sources.length === 0) return null;
      return { ...op, sources };
    })
    .filter(Boolean);
  return { selected: nextSelected, scenarioAdded: nextAdded };
}
