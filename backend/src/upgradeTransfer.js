/**
 * OpenShift Airgap Architect - Upgrade offline transfer: ONE folder to carry across (v2.3.0, owner items P01–P04).
 *
 * Before this, an Upgrade needed three separate objects: the plan package (zip, no images), one Mirroring
 * transfer set per stage (mirror_*.tar + SHA256SUMS + oaa-transfer/), and stage YAML downloads. This module
 * defines one self-describing folder that holds them all, without changing either underlying format:
 *
 *   oaa-upgrade-<plan-id>-<stamp>/
 *     README-FIRST.txt              what this is, what to copy, how to verify, what to do on arrival
 *     manifest.json                 oaa.upgrade.transfer/v1: plan, route, every stage (included or excluded + why)
 *     SHA256SUMS                    every file EXCEPT the image archives (those are covered by each stage's own
 *                                   SHA256SUMS, whose hash is listed here — one chain of integrity)
 *     plan/                         the unpacked plan package (oaa-upgrade-package.json, instructions, collector…)
 *     stages/<n>-<release>/         each included stage's Mirroring transfer set, untouched
 *
 * Archives are hard-linked from the stage's transfer folder when on the same filesystem (no extra space);
 * otherwise copied only with the user's explicit consent after a space check. Originals are never moved or
 * deleted. Checksums prove integrity, not authenticity: nothing here is signed.
 *
 * Everything in this file is pure (no filesystem writes) so the layout, manifest and checks are testable.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import path from "node:path";

export const TRANSFER_SCHEMA = "oaa.upgrade.transfer/v1";
export const ROOT_PREFIX = "oaa-upgrade-";
export const MANIFEST_MAX_BYTES = 2 * 1024 * 1024;
export const SUMS_MAX_BYTES = 4 * 1024 * 1024;

const RELEASE_RE = /^\d+\.\d+\.\d+$/;
const STAGE_ID_RE = /^s\d{1,2}$/;
/** The folder name of a stage inside the transfer: `1-4.20.46`. */
export const stageFolder = (stageId, release) => {
  if (!STAGE_ID_RE.test(String(stageId)) || !RELEASE_RE.test(String(release))) throw new Error("Invalid stage identity.");
  return `${String(stageId).slice(1)}-${release}`;
};
const STAGE_FOLDER_RE = /^\d{1,2}-\d+\.\d+\.\d+$/;
const PLAN_ID_RE = /^u-[A-Za-z0-9_-]{4,40}$/;
export const rootFolderName = (planId, date = new Date()) => {
  if (!PLAN_ID_RE.test(String(planId))) throw new Error("Invalid plan id.");
  return `${ROOT_PREFIX}${planId}-${date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`;
};

/**
 * Relative paths a transfer may contain, as fixed patterns. Nothing read from a manifest or SHA256SUMS is
 * ever used as a path unless it matches one of these (no traversal, no absolute paths, no surprises).
 */
const ALLOWED = [
  /^README-FIRST\.txt$/,
  /^manifest\.json$/,
  /^plan\/(oaa-upgrade-package\.json|README\.txt|readiness\.json|SHA256SUMS)$/,
  // Current names, and earlier v2.3.0 builds' names (osus, cli, web) so their transfers are still received.
  /^plan\/instructions\/(web-console-osus|command-line-osus|without-osus|osus|cli|web)\.md$/,
  /^plan\/stages\/stage-\d{1,2}-\d+\.\d+\.\d+\/imageset-config\.yaml$/,
  /^plan\/stages\/NOT_READY\.txt$/,
  /^plan\/templates\/[a-z0-9][a-z0-9.-]{0,80}\.yaml$/,
  /^plan\/readiness\/oaa-readiness-collector\.sh$/,
  /^plan\/tools\/ACQUIRE_TOOLS\.md$/,
  /^stages\/\d{1,2}-\d+\.\d+\.\d+\/SHA256SUMS$/,
  /^stages\/\d{1,2}-\d+\.\d+\.\d+\/oaa-transfer\/(transfer-manifest\.json|plan\.json|imageset-config\.yaml|README-TRANSFER\.txt)$/
];
export const isAllowedTransferPath = (rel) => typeof rel === "string" && !rel.includes("\\") && !rel.split("/").some((s) => s === ".." || s === "" || s === ".") && ALLOWED.some((re) => re.test(rel));

/** Parse a sha256sum-style file, refusing anything that is not "<64 hex>  <allowed path>". */
export const parseRootSums = (text) => {
  const entries = [];
  const problems = [];
  for (const [i, raw] of String(text || "").split("\n").entries()) {
    const line = raw.replace(/\r$/, "");
    if (!line.trim()) continue;
    const m = /^([a-f0-9]{64}) [ *](.+)$/.exec(line);
    if (!m) { problems.push(`SHA256SUMS line ${i + 1} is not "<sha256>  <file>".`); continue; }
    if (!isAllowedTransferPath(m[2])) { problems.push(`SHA256SUMS line ${i + 1} names a path that is not part of an Architect transfer (${m[2].slice(0, 80)}).`); continue; }
    entries.push({ sha256: m[1], path: m[2] });
  }
  if (new Set(entries.map((e) => e.path)).size !== entries.length) problems.push("SHA256SUMS lists the same file twice.");
  return { entries, problems };
};

/**
 * The manifest for one transfer. `stages` comes from the server: each with its status, and for included stages
 * the transfer record of the stage (archives with size and SHA-256, the configuration's SHA-256).
 */
export const buildTransferManifest = ({ plan, stages, planPackageSha256, architect, createdAt = new Date().toISOString() }) => {
  const included = stages.filter((s) => s.status === "included");
  return {
    schema: TRANSFER_SCHEMA,
    createdAt,
    architect: architect || null,
    plan: {
      id: plan.id,
      name: String(plan.name || "").slice(0, 120),
      route: plan.path?.path || [],
      arch: plan.arch || null,
      packageSha256: planPackageSha256 || null
    },
    complete: included.length === stages.length && stages.length > 0,
    totals: {
      stages: stages.length,
      included: included.length,
      archiveFiles: included.reduce((n, s) => n + s.archives.length, 0),
      archiveBytes: included.reduce((n, s) => n + s.archives.reduce((m, a) => m + (a.bytes || 0), 0), 0)
    },
    stages: stages.map((s) => (s.status === "included"
      ? { id: s.id, release: s.release, folder: stageFolder(s.id, s.release), status: "included", configSha256: s.configSha256, transferManifestSha256: s.transferManifestSha256, offlineReady: s.offlineReady ?? null, archives: s.archives.map((a) => ({ file: a.file, bytes: a.bytes, sha256: a.sha256 })) }
      : { id: s.id, release: s.release, status: "excluded", reason: s.reason, nextAction: s.nextAction || null }))
  };
};

const gib = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GiB` : n >= 1024 ** 2 ? `${Math.round(n / 1024 ** 2)} MiB` : `${Math.max(1, Math.round(n / 1024))} KiB`);
/** README-FIRST.txt: the entry point a person opens first, on either side. */
export const readmeFirst = (manifest, rootName) => [
  `OpenShift Airgap Architect — offline transfer for "${manifest.plan.name}"`,
  `Route: ${manifest.plan.route.join(" -> ")}   (${manifest.plan.arch || "?"})`,
  `Created: ${manifest.createdAt}`,
  "",
  manifest.complete
    ? `COMPLETE: all ${manifest.totals.stages} stages are included.`
    : `INCOMPLETE: ${manifest.totals.included} of ${manifest.totals.stages} stages are included. Missing stages are listed below; this folder alone is not enough for the whole route.`,
  "",
  "WHAT TO COPY",
  `  Copy this whole folder (${rootName}/) to the disconnected side: ${manifest.totals.archiveFiles} image archive file(s), ${gib(manifest.totals.archiveBytes)} in total, plus small text files.`,
  "  It may travel on several drives: keep the folder structure; put the parts back together in one folder on arrival.",
  "",
  "CHECK IT ARRIVED COMPLETE (every line must say OK)",
  `  cd ${rootName} && sha256sum -c SHA256SUMS`,
  ...manifest.stages.filter((s) => s.status === "included").map((s) => `  (cd stages/${s.folder} && sha256sum -c SHA256SUMS)`),
  "  These checksums show the files are unchanged; they do not prove who made them (nothing here is signed).",
  "",
  "ON THE DISCONNECTED SIDE",
  "  In Architect: Upgrade > Receive offline transfer... and name this folder (as the Architect server sees it;",
  "  in a container, a mounted volume). Architect checks every file, opens the plan read-only, and receives each",
  "  stage. Then load each stage into your mirror registry and follow Receive & update for each cluster update.",
  "  Without Architect: plan/instructions/ has the update instructions, one file per method (web-console-osus.md and",
  "  command-line-osus.md use your OpenShift Update Service; without-osus.md is the advanced explicit-image method);",
  "  stages/<n>-<release>/oaa-transfer/README-TRANSFER.txt",
  "  explains each stage's archives (oc-mirror --from file://... disk to mirror).",
  "",
  "STAGES",
  ...manifest.stages.map((s) => (s.status === "included"
    ? `  ${s.id.slice(1)}. ${s.release}: included (stages/${s.folder}/, ${s.archives.length} archive file(s), ${gib(s.archives.reduce((n, a) => n + (a.bytes || 0), 0))})`
    : `  ${s.id.slice(1)}. ${s.release}: NOT INCLUDED — ${s.reason}${s.nextAction ? ` Next: ${s.nextAction}` : ""}`)),
  ""
].join("\n");

/** Validate a manifest read from disk; returns { manifest, problems }. Never trusts its paths. */
export const validateTransferManifest = (text) => {
  let m;
  try { m = JSON.parse(text); } catch { return { manifest: null, problems: ["manifest.json is not valid JSON."] }; }
  const problems = [];
  if (m?.schema !== TRANSFER_SCHEMA) problems.push(`manifest.json is not an Architect Upgrade transfer (${TRANSFER_SCHEMA}).`);
  if (!PLAN_ID_RE.test(String(m?.plan?.id || ""))) problems.push("manifest.json has no valid plan id.");
  if (!Array.isArray(m?.stages) || !m.stages.length || m.stages.length > 12) problems.push("manifest.json lists no stages.");
  for (const s of Array.isArray(m?.stages) ? m.stages : []) {
    if (!STAGE_ID_RE.test(String(s.id)) || !RELEASE_RE.test(String(s.release))) { problems.push("manifest.json has a stage with an invalid identity."); continue; }
    if (s.status === "included") {
      if (s.folder !== stageFolder(s.id, s.release) || !STAGE_FOLDER_RE.test(s.folder)) problems.push(`Stage ${s.id.slice(1)}: unexpected folder name.`);
      if (!Array.isArray(s.archives) || s.archives.some((a) => !/^mirror_\d{6}\.tar$/.test(String(a.file)) || !/^[a-f0-9]{64}$/.test(String(a.sha256)))) problems.push(`Stage ${s.id.slice(1)}: archive list is invalid.`);
    } else if (s.status !== "excluded") problems.push(`Stage ${s.id.slice(1)}: unknown status.`);
  }
  return { manifest: problems.length ? null : m, problems };
};

/** Where a stage's files sit inside a transfer root (validated names only). */
export const stageDir = (root, stage) => path.join(root, "stages", stageFolder(stage.id, stage.release));
