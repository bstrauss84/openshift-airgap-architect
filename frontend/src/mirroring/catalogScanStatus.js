/**
 * Mirroring adapter for the shared catalog status cards (v2.4.0 U5c-1). Pure: it reads what useProfileCatalogs
 * already holds and returns `{ state, percent, detail }` for components/CatalogStatusCard.jsx. It changes no
 * scan, stop, reattach, cache or profile behaviour.
 *
 * Truthfulness rules (owner decision 2, 2026-12-07):
 *  - a percentage only for a job that is actually running;
 *  - a finished job is "Scanned" only when operators for that job's catalog minor are loaded in this profile; a
 *    job that finished for another minor, or whose catalog has no operators loaded, says "Finished, nothing loaded";
 *  - "Stop not confirmed" when a stop's confirmation window ended with the server still reporting the job running
 *    (useProfileCatalogs then ends the session, so a non-final status with no active scan can only mean that);
 *  - a job the server no longer has (404) is "No longer on the server", never "failed".
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { scanFailureReason } from "./useProfileCatalogs.js";

/** The catalog minor the server recorded for a scan job, or null. */
const jobMinor = (job) => {
  try {
    return (job?.metadata_json && JSON.parse(job.metadata_json)?.catalogMinor) || null;
  } catch {
    return null;
  }
};

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/**
 * @param {object} a
 * @param {string} a.catalogId          redhat | certified | community
 * @param {object|undefined} a.job      the job as last read (may carry `gone: true`)
 * @param {boolean} a.scanning          a scan is in flight for this profile
 * @param {boolean} a.stopping          a stop is being confirmed
 * @param {string|null} a.catalogMinor  the profile's current catalog minor
 * @param {object|null} a.catalogs      loaded catalogs ({ redhat: [], … }) and
 * @param {string|null} a.catalogsMinor the minor they belong to
 * @param {boolean} [a.showReason]      show a failed/cancelled job's reason on its card (the scan banner already
 *                                      states a reason shared by every catalog, so it is not repeated)
 * @returns {{ state: string, percent?: number, detail?: string }}
 */
export function describeMirroringCatalogScan({ catalogId, job, scanning, stopping, catalogMinor, catalogs, catalogsMinor, showReason = true }) {
  if (!job) {
    if (stopping) return { state: "stopping", detail: "Waiting for the server to confirm the stop." };
    if (scanning) return { state: "queued", detail: "Not started yet." };
    return { state: "notScanned" };
  }
  if (job.gone) return { state: "missing", detail: `${job.message || "Scan job no longer exists."} Scan again to refresh this catalog.` };
  const status = job.status;
  if (status === "completed" || status === "completed_with_warnings") {
    const warning = status === "completed_with_warnings" && job.message ? ` ${job.message}` : "";
    const minor = jobMinor(job) || catalogMinor;
    if (minor && catalogMinor && minor !== catalogMinor) {
      return { state: "nothingLoaded", detail: `This scan was for OpenShift ${minor}; the profile now uses the OpenShift ${catalogMinor} catalogs, so nothing from it is applied.` };
    }
    if (scanning) return { state: "completed", detail: `Finished. Results are loaded when every catalog has finished.${warning}` };
    const count = catalogsMinor === minor ? (catalogs?.[catalogId]?.length || 0) : 0;
    if (count > 0) return { state: "completed", detail: `${plural(count, "operator")} loaded for OpenShift ${minor}.${warning}` };
    return { state: "nothingLoaded", detail: `No operators from this catalog are loaded for OpenShift ${minor || "(no minor)"}.${warning}` };
  }
  if (status === "cancelled") return { state: "cancelled", detail: showReason ? scanFailureReason(job) : undefined };
  if (status === "failed") return { state: "failed", detail: showReason ? scanFailureReason(job) : undefined };
  // Not final: queued, running, or not readable just now ("unknown").
  if (stopping) return { state: "stopping", detail: "Waiting for the server to confirm the stop." };
  if (!scanning) {
    return { state: "unconfirmed", detail: "The server still reports this catalog as running; it may still finish. Nothing from it will be applied to this profile." };
  }
  if (status === "queued") return { state: "queued", detail: "Queued on the server; starts when a scan slot is free." };
  if (status === "running") return { state: "running", percent: typeof job.progress === "number" ? job.progress : undefined };
  return { state: "checking", detail: "The job's status could not be read just now; trying again." };
}
