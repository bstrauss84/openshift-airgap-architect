/**
 * "View job in Operations" from a catalog status card (v2.4.0 U5c-4, owner approval 2026-12-09).
 *
 * A card links to a job only where that job is actually listed, so the link never lands on an empty view:
 *  - Install Operations lists every job on the server (GET /api/jobs); Install links any job it is following that the
 *    server still has.
 *  - Mirroring Operations lists only jobs tagged `workflow: "mirroring"` (GET /api/mirroring/operations, and
 *    /operations/:jobId for an older one). Mirroring and Upgrade link only such jobs; an Upgrade stage scan is tagged
 *    that way when its stage is prepared. An untagged route scan, or an Install-tagged job a Mirroring scan attached
 *    to, has no link: it is not a Mirroring operation, and it is never presented as an Install operation from there.
 *
 * Display rules only. Nothing here changes who owns, can stop, or can read a job, and no credential is involved.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */

export const VIEW_JOB_IN_OPERATIONS = "View job in Operations";
export const JOB_NO_LONGER_AVAILABLE = "Job no longer available";

/** The workflow the server recorded for a job (metadata_json.workflow), or null. */
export function jobWorkflowOf(job) {
  const raw = job?.metadata_json;
  if (!raw) return null;
  try {
    const meta = typeof raw === "string" ? JSON.parse(raw) : raw;
    return typeof meta?.workflow === "string" ? meta.workflow : null;
  } catch {
    return null;
  }
}

const present = (job) => Boolean(job && typeof job.id === "string" && job.id && !job.missing && !job.gone);

/** Install Operations lists every job the server still has. */
export const listedInInstallOperations = (job) => present(job);

/** Mirroring Operations lists only Mirroring-tagged jobs. */
export const listedInMirroringOperations = (job) => present(job) && (job.workflow ?? jobWorkflowOf(job)) === "mirroring";

/**
 * The card action for a job, or null when the destination would not list it.
 * @param {object|undefined} job                  { id, metadata_json | workflow, missing?, gone? }
 * @param {"install"|"mirroring"} destination
 * @param {string} label                          the catalog name, for the accessible name
 * @param {(jobId: string) => void} [open]
 */
export function viewJobAction(job, destination, label, open) {
  if (typeof open !== "function") return null;
  const listed = destination === "install" ? listedInInstallOperations(job) : destination === "mirroring" ? listedInMirroringOperations(job) : false;
  if (!listed) return null;
  return { label: VIEW_JOB_IN_OPERATIONS, ariaLabel: `${VIEW_JOB_IN_OPERATIONS} (${label})`, jobId: job.id, onClick: () => open(job.id) };
}
