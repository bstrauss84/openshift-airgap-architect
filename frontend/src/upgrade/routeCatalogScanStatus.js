/**
 * Upgrade adapter for the shared catalog status cards (v2.4.0 U5c-3). Pure: for one catalog of one route minor it
 * reads what RouteCatalogScan already has (the job statuses routeScanSession.js polled for the minor, the minor's
 * session state, and the server's catalog cache from buildScanPlan) and returns `{ state, percent, detail }` for
 * components/CatalogStatusCard.jsx. It changes no queue, session, stop or scan behaviour.
 *
 * Truthfulness rules (owner approval 2026-12-09):
 *  - a percentage only for a job that is actually running, and it is the server's own progress;
 *  - a finished job is "Scanned" only when the catalog lists operators in the cache; a finished job whose catalog
 *    lists nothing is "Finished, nothing loaded";
 *  - cached results stay in use until a new scan succeeds, so a refresh that is running, stopped or failed says
 *    which results are in use and how old they are;
 *  - after a stop (or a timeout, which also stops), a job the server still reports as running is "Stop not
 *    confirmed", never "Stopped";
 *  - a job the server no longer has (404) is "No longer on the server", never "Failed".
 *
 * Developed with AI assistance from Claude (Anthropic).
 */

/** "N min ago", "N h ago", "N days ago" (the wording RouteCatalogScan has always used). */
export const ago = (when, now = Date.now()) => {
  const ms = now - (typeof when === "number" ? when : Date.parse(when));
  if (!Number.isFinite(ms)) return "";
  const h = Math.floor(ms / 3600000);
  return h >= 48 ? `${Math.floor(h / 24)} days ago` : h >= 1 ? `${h} h ago` : `${Math.max(1, Math.floor(ms / 60000))} min ago`;
};

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/**
 * @param {object} a
 * @param {string} a.minor                 the route minor
 * @param {object|undefined} a.job         this catalog's job as last read by the session: { status, progress, message }
 * @param {string|undefined} a.minorState  the minor's session state (queued, running, stopping, stop-unconfirmed,
 *                                         completed, failed, timeout, cancelled, skipped)
 * @param {{scannedAt: number|null, count: number}|undefined} a.cache  the server's cache for this catalog
 * @param {boolean} [a.checking]           the minor's cache status has not loaded yet
 * @param {number} [a.now]
 * @returns {{ state: string, percent?: number, detail?: string }}
 */
export function describeRouteCatalog({ minor, job, minorState, cache, checking = false, now = Date.now() }) {
  const usable = Boolean(cache?.scannedAt) && cache.count > 0;
  const kept = usable ? ` The results scanned ${ago(cache.scannedAt, now)} stay in use.` : "";
  const cached = () => {
    if (checking) return { state: "checking", detail: "Checking the cache…" };
    if (usable) return { state: "completed", detail: `${plural(cache.count, "operator")} listed, scanned ${ago(cache.scannedAt, now)}.` };
    if (cache?.scannedAt) return { state: "nothingLoaded", detail: `Scanned ${ago(cache.scannedAt, now)}, but this catalog lists no operators for OpenShift ${minor}.` };
    return { state: "notScanned" };
  };

  if (!job) {
    if (minorState === "queued") return { state: "queued", detail: `Waiting for its turn in the scan queue.${kept}` };
    // A partly scanned minor rescans only its missing catalogs; the others keep their cached state.
    if ((minorState === "running" || minorState === "stopping") && !usable) return { state: "queued", detail: "Starting…" };
    return cached();
  }
  if (job.missing) return { state: "missing", detail: `Scan job no longer exists.${kept} Scan again to refresh this catalog.` };
  const status = job.status;
  if (status === "completed" || status === "completed_with_warnings") {
    if (minorState === "running" || minorState === "stopping") {
      return { state: "completed", detail: `Finished. Results load when every catalog of OpenShift ${minor} has finished.` };
    }
    if (usable) return { state: "completed", detail: `${plural(cache.count, "operator")} listed, scanned ${ago(cache.scannedAt, now)}.` };
    return { state: "nothingLoaded", detail: `The job finished, but this catalog lists no operators for OpenShift ${minor}.` };
  }
  if (status === "cancelled") return { state: "cancelled", detail: usable ? `Stopped before it finished.${kept}` : "Stopped before it finished." };
  if (status === "failed") return { state: "failed", detail: `${job.message || "The server reported no reason."}${kept}` };
  // Not final.
  if (minorState === "stopping") return { state: "stopping", detail: "Waiting for the server to confirm the stop." };
  if (minorState === "stop-unconfirmed" || minorState === "timeout") {
    return { state: "unconfirmed", detail: `The server still reports this catalog as running; it may still finish.${kept}` };
  }
  if (status === "queued") return { state: "queued", detail: `Queued on the server.${kept}` };
  if (status === "running") {
    return {
      state: "running",
      percent: typeof job.progress === "number" ? job.progress : undefined,
      detail: usable ? `Refreshing. The results scanned ${ago(cache.scannedAt, now)} stay in use until this scan succeeds.` : (job.message || undefined),
    };
  }
  return { state: "checking", detail: "The job's status could not be read just now; trying again." };
}
