/**
 * Install adapter for the shared catalog status cards (v2.4.0 U5c-2). Pure: it reads what OperatorsStep already
 * holds (the polled job, whether a job is tracked, the id-free expired record, the loaded catalogs for the selected
 * minor) and returns `{ state, percent, detail }` for components/CatalogStatusCard.jsx. It changes no scan,
 * polling, credential or reattachment behaviour.
 *
 * Owner decisions (2026-12-09): no simulated progress; the percentage is the server's own `progress`, and only
 * while the job is running; without it the badge says "Scanning…" with no number. A finished job is "Scanned" only
 * when operators for that catalog are loaded for the selected minor. A job the server no longer has is "No longer
 * on the server" (F-1). Install has no Stop, so it never shows stopping or stop-not-confirmed.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */

const MISSING_REASON = "Scan job no longer exists.";

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/**
 * @param {object} a
 * @param {object|undefined} a.job       the job as last polled; `missing: true` when it answered 404
 * @param {boolean} a.tracked            a job id for this catalog is being followed (polled, or about to be)
 * @param {boolean} a.expired            an earlier visit found this catalog's job gone (operators.expiredScans)
 * @param {number} a.loaded              operators loaded for this catalog for the selected minor
 * @param {string} a.version             the selected minor
 * @param {number} [a.now]               for "started N min ago"
 * @returns {{ state: string, percent?: number, detail?: string }}
 */
export function describeInstallCatalogScan({ job, tracked, expired, loaded = 0, version, now = Date.now() }) {
  if (job?.missing || (!job && !tracked && expired)) {
    return { state: "missing", detail: `${job?.error || MISSING_REASON} Scan again to refresh this catalog.` };
  }
  const forMinor = version ? ` for OpenShift ${version}` : "";
  if (!job) {
    if (tracked) return { state: "checking", detail: "Waiting for the server's first status." };
    if (loaded > 0) return { state: "completed", detail: `${plural(loaded, "operator")} loaded${forMinor} from the catalog cache.` };
    return { state: "notScanned", detail: `No catalog results${forMinor} yet.` };
  }
  const status = job.status;
  if (status === "completed" || status === "completed_with_warnings") {
    const warning = status === "completed_with_warnings" && job.message ? ` ${job.message}` : "";
    if (loaded > 0) return { state: "completed", detail: `${plural(loaded, "operator")} loaded${forMinor}.${warning}` };
    return { state: "nothingLoaded", detail: `The job finished, but no operators from this catalog are loaded${forMinor}.${warning}` };
  }
  if (status === "cancelled") {
    return { state: "cancelled", detail: "The scan was stopped (scan jobs are shared, so it may have been stopped from another workflow or from Operations)." };
  }
  if (status === "failed") {
    if (String(job.message || "").includes("Server restarted")) {
      return { state: "failed", detail: "Scan was interrupted by a server or page reload. Use Prefetch catalogs to run again." };
    }
    const reason = [job.message, job.output].filter(Boolean).join(" — ");
    return { state: "failed", detail: reason || "The server reported no reason." };
  }
  const createdAt = job.created_at ?? job.createdAt;
  const minutes = typeof createdAt === "number" ? Math.floor((now - createdAt) / 60_000) : null;
  const started = minutes != null && minutes >= 1 ? ` Started ${minutes} min ago.` : "";
  if (status === "queued") return { state: "queued", detail: `Queued on the server.${started}` };
  if (status === "running") {
    return {
      state: "running",
      percent: typeof job.progress === "number" ? job.progress : undefined,
      detail: `${job.message ? `${job.message}` : "Scanning."}${started}`.trim()
    };
  }
  return { state: "checking", detail: "The job's status could not be read just now; trying again." };
}

/** States that need the user's attention: Scan Status opens by itself when one appears. */
export const INSTALL_ATTENTION_STATES = Object.freeze(["failed", "missing", "nothingLoaded"]);
