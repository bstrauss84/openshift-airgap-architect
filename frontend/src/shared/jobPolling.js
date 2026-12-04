/**
 * When a polled async job has stopped existing.
 *
 * WHAT WENT WRONG. Two places polled `/api/jobs/<id>` on a timer and neither
 * treated a 404 as an answer:
 *
 *   - `OperatorsStep` wrapped the fetch in `catch { /* ignore *\/ }`, so a
 *     missing job produced no status entry, `allDone` could never become true,
 *     and the loop re-armed every 4 seconds until a 150-iteration safety cap
 *     ten minutes later.
 *   - `RunOcMirrorStep` had no `.catch` at all on its 2-second `setInterval`,
 *     so a missing job produced an unhandled rejection twice a second for as
 *     long as the step stayed mounted.
 *
 * A human saw exactly that during manual QA: the same few job IDs returning
 * `404 Job not found` over and over in the browser console.
 *
 * THE CONTRACT. A 404 for a job we were already polling is TERMINAL. The job
 * is gone — the backend restarted, its history was cleared, or the run was
 * pruned — and no amount of asking again will bring it back. That is different
 * from a network error or a 5xx, which are transient and worth retrying.
 *
 * Suppressing the console error while continuing to poll would have hidden the
 * symptom and kept the wasted traffic, so this deliberately keys on the status
 * code rather than on the message.
 */

/** True when a polled job no longer exists and polling must stop. */
export function isJobGone(error) {
  return error?.status === 404;
}

/**
 * True when polling for a set of job ids should stop.
 *
 * @param {string[]} ids every job id being polled
 * @param {(id: string) => string|undefined} statusOf terminal status, if known
 * @param {Set<string>} goneIds ids that answered 404
 */
export function allJobsSettled(ids, statusOf, goneIds) {
  // Every final status settles (v2.4.0): "cancelled" used to be missing, so a scan job stopped from another workflow
  // or from Operations — scan jobs are shared — was polled until the 10-minute cap.
  return ids.every((id) => goneIds.has(id) || isTerminalJobStatus(statusOf(id)));
}

/** Statuses after which a job will not change again. */
export const TERMINAL_JOB_STATUSES = Object.freeze([
  "completed",
  "completed_with_warnings",
  "failed",
  "cancelled",
]);

export function isTerminalJobStatus(status) {
  return TERMINAL_JOB_STATUSES.includes(status);
}

/**
 * One catalog job's status line, the same in every workflow (v2.4.0): the server's status, with its progress only
 * while the job is still running — a final status never carries a stale percentage — and "stopping…" while a stop
 * the user asked for has not been confirmed yet.
 */
export function jobStatusText(job, { stopping = false } = {}) {
  if (!job) return "";
  if (isTerminalJobStatus(job.status)) return job.status;
  if (stopping) return "stopping…";
  return `${job.status}${typeof job.progress === "number" ? ` • ${job.progress}%` : ""}`;
}

/** What a stop actually ended: by catalog, from the jobs' own final statuses. */
export function classifyStoppedJobs(statuses) {
  const entries = Object.entries(statuses || {});
  const pick = (test) => entries.filter(([, j]) => test(j?.status)).map(([k]) => k);
  const running = pick((st) => !isTerminalJobStatus(st));
  const cancelled = pick((st) => st === "cancelled");
  const finished = pick((st) => st === "completed" || st === "completed_with_warnings");
  const failed = pick((st) => st === "failed");
  const outcome = running.length ? "unconfirmed" : cancelled.length ? "cancelled" : failed.length ? "failed" : "completed";
  return { outcome, running, cancelled, finished, failed };
}

/**
 * Stop a scan's jobs and CONFIRM the result (v2.4.0, owner QA 2026-12-04), shared by Upgrade and Mirroring.
 *
 * Asks the server to stop each job, then reads every job until all report a final status or `confirmMs` passes. A
 * stop request's own answer proves nothing (404 "not running" can mean completed, failed or already cancelled); only
 * the job's status does. Returns null if `isAborted()` turned true (the caller stopped caring, e.g. the plan was
 * deleted), else `{ statuses, confirmed, ...classifyStoppedJobs(statuses) }`.
 *
 * @param {object} o
 * @param {string[]} o.jobIds        jobs to stop (those already known to be final may be left out)
 * @param {(id: string) => Promise} o.stop   POST /api/jobs/:id/stop
 * @param {() => Promise<object>} o.read     every job of the scan: { catalogKind: job }
 */
export async function stopAndConfirmJobs({ jobIds, stop, read, confirmMs, pollMs, isAborted = () => false }) {
  await Promise.all(jobIds.map((id) => Promise.resolve().then(() => stop(id)).catch(() => {})));
  const deadline = Date.now() + confirmMs;
  for (;;) {
    if (isAborted()) return null;
    const statuses = await read();
    if (isAborted()) return null;
    const values = Object.values(statuses);
    const confirmed = values.length > 0 && values.every((j) => isTerminalJobStatus(j?.status));
    if (confirmed || Date.now() > deadline) return { statuses, confirmed, ...classifyStoppedJobs(statuses) };
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
