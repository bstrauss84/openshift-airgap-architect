/**
 * OpenShift Airgap Architect - what each chosen Operator needs around each platform update (v2.3.0 owner Quick Start
 * P0, 2026-11-30). Research: ~/oaa-investigations/v230/quickstart/research/operator-update-rules.md.
 *
 * Only products with VERIFIED rules get specific guidance. Everything else gets the generic, true rule (OLM blocks a
 * minor update only when an installed version declares a lower maximum OpenShift version; that is not proof of
 * support) and "unknown — check Red Hat's Operator Update Information Checker". Nothing here says catalog presence or a
 * default channel proves compatibility, and nothing implies mirroring performs an Operator update.
 *
 * Evidence used:
 *  - G1: openshift-docs cluster-operators-ref-olm-list.adoc @enterprise-4.20/4.22 ("operator-lifecycle-manager …
 *    informs cluster administrators if there are any installed Operators blocking cluster upgrade, based on their
 *    olm.maxOpenShiftVersion properties"); OLM manifest --writeStatusName operator-lifecycle-manager @release-4.22.
 *  - ODF / Local Storage: olm.maxOpenShiftVersion in the real 4.20/4.21/4.22 redhat-operator-index catalogs (4.y
 *    bundles allow up to 4.(y+1)); version-named channels stable-4.y.
 *  - Virtualization: openshift-docs virt-about-upgrading-virt.adoc / virt-about-control-plane-only-updates.adoc
 *    @enterprise-4.20/4.22 (each minor supported only with the corresponding OpenShift minor; updated after the
 *    platform; on a two-minor route it must reach the intermediate minor). It declares no maximum, so OLM does not
 *    enforce it.
 *  - Logging 6.5/6.6 and ACM/MCE 2.16/2.17: declared maxima in the catalogs allow 4.20–4.22 (moving to Logging 6.7
 *    or ACM/MCE 5.0 is optional and the user's decision).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { getMinorVersion } from "../../shared/versionUtils.js";

const minorNum = (m) => Number(String(m).split(".")[1]);
const ODF = ["odf-operator", "ocs-operator", "mcg-operator", "odf-dependencies", "ocs-client-operator", "odf-csi-addons-operator", "odf-prometheus-operator", "rook-ceph-operator", "cephcsi-operator", "recipe", "odf-external-snapshotter-operator", "ocs-tls-profiles"];

/** Product groups with verified rules, in the documented order of work after a platform update (storage first). */
export const PRODUCT_RULES = [
  {
    id: "odf", name: "OpenShift Data Foundation", packages: ODF, channel: (m) => `stable-${m}`,
    before: (from) => ({ need: "required", action: `must be on ${from} (channel stable-${from})`, reason: `ODF ${from} allows OpenShift up to 4.${minorNum(from) + 1}; an older ODF declares a lower maximum and OLM blocks this update.`, evidence: "olm.maxOpenShiftVersion in the 4.20–4.22 catalogs" }),
    after: (to, isLast) => ({ need: isLast ? "recommended" : "required", action: `update to ${to} (channel stable-${to}) after the platform update`, reason: isLast ? `Keeps ODF on the matching minor; ODF ${getPrevMinor(to)} is still allowed on ${to}.` : `Required before the next minor update: ODF ${getPrevMinor(to)} does not allow OpenShift 4.${minorNum(to) + 1}.`, evidence: "olm.maxOpenShiftVersion in the 4.20–4.22 catalogs; Red Hat: update OpenShift first, then ODF" })
  },
  {
    id: "lso", name: "Local Storage Operator", packages: ["local-storage-operator"], channel: () => "stable",
    before: (from) => ({ need: "required", action: `must be on its ${from} version`, reason: `Its ${getPrevMinor(from)} version does not allow OpenShift 4.${minorNum(from) + 1}; OLM blocks this update.`, evidence: "olm.maxOpenShiftVersion in the 4.20–4.22 catalogs" }),
    after: (to, isLast) => ({ need: isLast ? "recommended" : "required", action: `update to its ${to} version (channel stable from the ${to} catalog) after the platform update`, reason: isLast ? "Keeps it on the matching minor." : "Required before the next minor update (declared maximum).", evidence: "olm.maxOpenShiftVersion in the 4.20–4.22 catalogs" })
  },
  {
    id: "cnv", name: "OpenShift Virtualization", packages: ["kubevirt-hyperconverged"], channel: () => "stable",
    before: (from) => ({ need: "required", action: `must be on the latest ${from} z-stream, with HyperConverged Upgradeable=True`, reason: `Each Virtualization minor is supported only with the matching OpenShift minor and is updated after the platform. It declares no maximum, so OLM will NOT stop you: check it yourself.`, evidence: "openshift-docs virt-about-upgrading-virt.adoc, virt-about-control-plane-only-updates.adoc @4.20/4.22" }),
    after: (to) => ({ need: "required", action: `update to ${to} after the platform update`, reason: `Virtualization ${to} is the version supported on OpenShift ${to}. If the installed version is older than the ${to} channel head accepts, widen this stage's version range (minVersion) so the intermediate versions are mirrored.`, evidence: "openshift-docs virt-about-upgrading-virt.adoc @4.20/4.22; skipRange in the catalogs" })
  },
  {
    id: "logging", name: "Logging (cluster-logging, Loki)", packages: ["cluster-logging", "loki-operator"], channel: null,
    before: () => ({ need: "unnecessary", action: "no change needed for 6.5 or later", reason: "Logging 6.5 and 6.6 allow OpenShift 4.20–4.22; 6.4 and older declare a lower maximum and are blocked (the readiness check names them).", evidence: "olm.maxOpenShiftVersion in the 4.20–4.22 catalogs" }),
    after: () => ({ need: "optional", action: "moving to a newer Logging channel (for example 6.7) is your choice", reason: "Not required by the platform update.", evidence: "catalog default channels" })
  },
  {
    id: "acm", name: "Advanced Cluster Management / multicluster engine", packages: ["advanced-cluster-management", "multicluster-engine"], channel: null,
    before: () => ({ need: "unnecessary", action: "no change needed for 2.16 or later", reason: "ACM/MCE 2.16 and 2.17 allow OpenShift 4.20–4.22; 2.15 and older are blocked (the readiness check names them).", evidence: "olm.maxOpenShiftVersion in the 4.20–4.22 catalogs" }),
    after: () => ({ need: "optional", action: "moving to 5.0 (the 4.22 catalog's default channel) is your choice", reason: "Not required by the platform update; follow the product's own update documentation.", evidence: "catalog default channels" })
  }
];
function getPrevMinor(m) { return `4.${minorNum(m) - 1}`; }

/**
 * Guidance for one hop: what must be true BEFORE it and what to do AFTER it, for the operators chosen in the plan.
 * z-stream hops change nothing for operators. Unknown operators are listed once as "unknown".
 */
export function operatorGuidanceForHop(hop, { isLastMinorHop, chosen }) {
  const names = new Set(chosen || []);
  if (hop.kind !== "minor" || !names.size) return { before: [], after: [], unknown: [] };
  const from = getMinorVersion(hop.from);
  const to = getMinorVersion(hop.to);
  const before = [];
  const after = [];
  const known = new Set();
  for (const r of PRODUCT_RULES) {
    const hit = r.packages.filter((p) => names.has(p));
    if (!hit.length) continue;
    hit.forEach((p) => known.add(p));
    before.push({ product: r.name, packages: hit, ...r.before(from) });
    after.push({ product: r.name, packages: hit, ...r.after(to, isLastMinorHop) });
  }
  const unknown = [...names].filter((n) => !known.has(n)).sort();
  return { before, after, unknown };
}

/** The generic rule, true for every operator (G1), and the honest limit of what Architect knows. */
export const GENERIC_OPERATOR_RULE = "OLM blocks a minor update only when an installed operator's version declares a lower maximum OpenShift version (the operator-lifecycle-manager cluster operator reports Upgradeable=False; the readiness check names them). An operator that declares no maximum is not blocked — that does not mean it is supported on the new minor: check Red Hat's Operator Update Information Checker or the product's documentation. Mirroring content does not update any installed operator.";
