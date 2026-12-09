/**
 * OpenShift Airgap Architect - Upgrade › Content: one route catalog scan session per plan (v2.4.0, U1-a).
 *
 * Owner decision D-9 (option A, 2026-12-04). The serial scan queue of "Catalog data and pull secret" used to live
 * inside the panel, so leaving the plan orphaned it: it kept polling and starting queued minors for a panel that no
 * longer existed, a returning panel could not see it, and after the plan was deleted it still sent the plan's pull
 * secret. The queue now lives here, outside any component:
 *  - navigation never cancels: the already-requested queue keeps running, one minor at a time, as before;
 *  - panels subscribe (useSyncExternalStore) and unsubscribe; nothing ever updates an unmounted component, and a
 *    returning panel reconnects to the plan's running scan and shows its real progress;
 *  - Stop is still the only explicit cancellation (it stops the running jobs and drops the queue). Its outcome is
 *    read back from the server, never assumed (owner QA 2026-12-04): the minor says "Stopping…" until every job of it
 *    reports a final state, then shows each catalog's real status (a catalog that finished first stays completed and
 *    its results are loaded); a stop the server does not confirm in time is reported as unconfirmed, not as stopped;
 *    queued minors that never started are labelled as such;
 *  - deleting the plan ends its session: unstarted queued minors are dropped, polling ends, running server jobs are
 *    left to finish (never stopped), and no further request is made for that plan;
 *  - the pull secret is NEVER held here. Each minor reads the plan's memory-only credential
 *    (sourceCredentialSession.js) when it starts, so a forgotten credential is never sent again;
 *  - bounded lifetime: a session is discarded as soon as it is idle with no subscriber, when its plan is deleted, and
 *    on page reload (memory only, never persisted). Each minor still has the 45-minute job timeout.
 * The server job contract (POST /api/operators/scan, GET /api/jobs/:id, POST /api/jobs/:id/stop) is unchanged.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { fetchJob, stopJob } from "../mirroring/mirroringApi.js";
import { getSourceCredential } from "../mirroring/sourceCredentialSession.js";
import { isTerminalJobStatus, stopAndConfirmJobs } from "../shared/jobPolling.js";
import { jobWorkflowOf } from "../shared/operationsLink.js";
import { startCatalogScan } from "./upgradeApi.js";
import { catalogKindLabel, CATALOG_KINDS } from "./routeCatalogs.js";
import { compareVersions } from "../../../shared/versionUtils.js";

export const scanTiming = { pollMs: 2000, jobTimeoutMs: 45 * 60 * 1000, stopConfirmMs: 15000 };
const EMPTY = Object.freeze({ scans: Object.freeze({}), queueView: Object.freeze({ done: [], current: null, pending: [] }) });

/** planId → session. Memory of this page only. */
const sessions = new Map();

const create = (planId) => ({
  planId, credentialKey: null, scans: {}, queue: [], current: null, done: [], prev: {},
  stop: false, active: false, ended: false, listeners: new Set(), scannedListeners: new Set(), view: EMPTY
});
const ensure = (planId) => {
  let s = sessions.get(planId);
  if (!s) { s = create(planId); sessions.set(planId, s); }
  return s;
};
const emit = (s) => {
  if (s.ended) return;
  s.view = { scans: s.scans, queueView: { done: [...s.done], current: s.current, pending: s.queue.map((q) => q.minor) } };
  for (const l of [...s.listeners]) l();
};
/** Idle and unobserved: nothing to show and nothing running, so nothing is kept. */
const maybeDispose = (s) => {
  if (s.active || s.queue.length || s.listeners.size || s.scannedListeners.size) return;
  if (sessions.get(s.planId) === s) sessions.delete(s.planId);
};
const setScan = (s, minor, patch) => {
  if (s.ended) return;
  s.scans = { ...s.scans, [minor]: { ...(s.scans[minor] || {}), ...patch } };
  emit(s);
};
const restore = (s, minor) => {
  const prev = s.prev[minor];
  delete s.prev[minor];
  const next = { ...s.scans };
  if (prev) next[minor] = prev; else delete next[minor];
  s.scans = next;
};
/** What one scan request sends for the plan's credential, read at the moment it starts (never cached here). */
const credentialBody = (key) => {
  const c = getSourceCredential(key);
  if (!c) return null;
  if (c.mounted) return { rhAuthSource: "mounted" };
  return c.secret ? { rhAuthSource: "inline", pullSecret: c.secret } : null;
};
/** A poll wait that Stop can cut short, so "Stopping…" is acted on at once rather than after the next poll. */
const pollWait = (s, ms) => new Promise((resolve) => {
  const finish = () => { clearTimeout(t); if (s.wake === finish) s.wake = null; resolve(); };
  const t = setTimeout(finish, ms);
  s.wake = finish;
});
const failedText = (catalogs) => Object.entries(catalogs).filter(([, c]) => !c.status.startsWith("completed")).map(([k, c]) => `${catalogKindLabel(k)} (${c.message || c.status})`).join("; ");

/** One read of every job of a minor; jobs already final are not asked again. */
async function readJobs(jobs, done) {
  const catalogs = {};
  for (const [kind, id] of Object.entries(jobs)) {
    try {
      const j = done[id] || await fetchJob(id);
      if (isTerminalJobStatus(j.status)) done[id] = j;
      // `id` and `workflow` are carried for display only ("View job in Operations", v2.4.0 U5c-4); nothing here reads them.
      catalogs[kind] = { status: j.status, progress: j.progress ?? null, message: j.message || "", id, workflow: jobWorkflowOf(j) };
    } catch (err) {
      done[id] = { status: "failed", message: String(err.message || err) };
      catalogs[kind] = { status: "failed", progress: null, message: String(err.message || err), id, workflow: null, ...(err?.status === 404 ? { missing: true } : {}) };
    }
  }
  return catalogs;
}
const allFinal = (catalogs) => { const v = Object.values(catalogs); return v.length > 0 && v.every((c) => isTerminalJobStatus(c.status)); };
const progressOf = (catalogs) => { const v = Object.values(catalogs); return v.length ? Math.round(v.reduce((n, c) => n + (isTerminalJobStatus(c.status) ? 100 : Number(c.progress) || 0), 0) / v.length) : 0; };
const notifyScanned = (s, minor) => Promise.all([...s.scannedListeners].map((fn) => Promise.resolve().then(() => fn(minor)).catch(() => {})));

/**
 * Stop the minor's jobs that are not final and confirm the outcome from the jobs themselves (shared with Mirroring:
 * shared/jobPolling.js stopAndConfirmJobs, bounded by scanTiming.stopConfirmMs). Null when the plan was deleted
 * meanwhile; otherwise the per-catalog statuses read last and whether every job is final.
 */
async function stopAndConfirm(s, jobs, done) {
  const r = await stopAndConfirmJobs({
    jobIds: Object.values(jobs).filter((id) => !done[id]),
    stop: stopJob,
    read: () => readJobs(jobs, done),
    confirmMs: scanTiming.stopConfirmMs,
    pollMs: scanTiming.pollMs,
    isAborted: () => s.ended
  });
  return r ? { catalogs: r.statuses, unconfirmed: !r.confirmed } : null;
}

async function scanOne(s, entry) {
  setScan(s, entry.minor, { state: "running", message: "Starting…", progress: 0, catalogs: {} });
  const auth = credentialBody(s.credentialKey);
  if (!auth) {
    setScan(s, entry.minor, { state: "failed", message: "Not started: the Red Hat pull secret for this plan is no longer available. Enter it again and scan." });
    return;
  }
  let jobs;
  try {
    // A partly scanned minor retries only its missing catalogs; the server attaches to any scan of
    // the same catalog already running instead of starting another.
    const subset = entry.partial && entry.missingCatalogs?.length && entry.missingCatalogs.length < CATALOG_KINDS.length ? { catalogs: entry.missingCatalogs } : {};
    jobs = (await startCatalogScan({ catalogMinor: entry.minor, ...subset, ...(entry.profileId ? { profileId: entry.profileId } : {}), ...auth })).jobs || {};
  } catch (err) {
    setScan(s, entry.minor, { state: "failed", message: String(err.message || err) });
    return;
  }
  const started = Date.now();
  const done = {};
  while (true) {
    // Plan deleted: stop observing; the server jobs finish on their own (deletion is not cancellation).
    if (s.ended) return;
    if (s.stop) {
      const r = await stopAndConfirm(s, jobs, done);
      if (!r) return;
      const { catalogs, unconfirmed } = r;
      if (unconfirmed) {
        const still = Object.entries(catalogs).filter(([, c]) => !isTerminalJobStatus(c.status)).map(([k]) => catalogKindLabel(k)).join(", ");
        setScan(s, entry.minor, { state: "stop-unconfirmed", catalogs, progress: progressOf(catalogs), message: `Stop not confirmed: the server still reports ${still} as running. It may still finish; see Operations.` });
        return;
      }
      if (!Object.values(catalogs).some((c) => c.status === "cancelled")) {
        // Every job had already finished on its own before the stop reached it: report that outcome, not a stop.
        const failed = Object.values(catalogs).filter((c) => !c.status.startsWith("completed"));
        setScan(s, entry.minor, failed.length
          ? { state: "failed", catalogs, progress: 100, message: `${failed.length} catalog(s) did not finish: ${failedText(catalogs)}` }
          : { state: "completed", catalogs, progress: 100, message: "Scanned." });
        await notifyScanned(s, entry.minor);
        return;
      }
      const finished = Object.entries(catalogs).filter(([, c]) => c.status.startsWith("completed")).map(([k]) => catalogKindLabel(k));
      setScan(s, entry.minor, { state: "cancelled", catalogs, progress: 100, message: finished.length ? `Stopped. ${finished.join(", ")} finished before the stop; ${finished.length === 1 ? "its results are" : "their results are"} kept.` : "Stopped." });
      if (finished.length) await notifyScanned(s, entry.minor);
      return;
    }
    if (Date.now() - started > scanTiming.jobTimeoutMs) {
      const r = await stopAndConfirm(s, jobs, done);
      if (!r) return;
      setScan(s, entry.minor, { state: "timeout", catalogs: r.catalogs, progress: progressOf(r.catalogs), message: `No result within ${Math.round(scanTiming.jobTimeoutMs / 60000)} minutes.${r.unconfirmed ? " The stop was not confirmed by the server; see Operations." : ""}` });
      return;
    }
    const catalogs = await readJobs(jobs, done);
    if (s.ended) return;
    if (s.stop) continue; // Stop was clicked during the read: show nothing stale, confirm the stop instead.
    const vals = Object.values(catalogs);
    if (allFinal(catalogs)) {
      const failed = vals.filter((c) => !c.status.startsWith("completed"));
      setScan(s, entry.minor, failed.length
        ? { state: "failed", catalogs, progress: 100, message: `${failed.length} catalog(s) did not finish: ${failedText(catalogs)}` }
        : { state: "completed", catalogs, progress: 100, message: "Scanned." });
      // Only panels that are mounted refresh their cache status; an unmounted one loads it when it returns.
      await notifyScanned(s, entry.minor);
      return;
    }
    const progress = progressOf(catalogs);
    setScan(s, entry.minor, { state: "running", catalogs, progress, message: `Scanning… ${progress}%` });
    await pollWait(s, scanTiming.pollMs);
  }
}

// Owner finding U09 (unchanged): one serial queue per plan, in minor order; a failure is recorded and the next
// minor still runs.
async function drain(s) {
  s.active = true;
  try {
    while (s.queue.length && !s.ended) {
      const e = s.queue.shift();
      s.current = e.minor;
      s.stop = false;
      delete s.prev[e.minor];
      emit(s);
      await scanOne(s, e);
      if (s.ended) break;
      s.done.push(e.minor);
      s.current = null;
      emit(s);
    }
  } finally {
    s.active = false;
    s.current = null;
    s.stop = false;
    emit(s);
    maybeDispose(s);
  }
}

/** Queue `entries` for the plan. A minor already running or queued is not added again (no double download). */
export function runRouteScans(planId, credentialKey, entries) {
  if (!entries.length) return;
  const s = ensure(planId);
  s.credentialKey = credentialKey;
  const fresh = entries.filter((e) => e.minor !== s.current && !s.queue.some((q) => q.minor === e.minor));
  if (!fresh.length) return;
  if (!s.active) s.done = [];
  for (const e of fresh) {
    s.prev[e.minor] = s.scans[e.minor];
    s.scans = { ...s.scans, [e.minor]: { ...(s.scans[e.minor] || {}), state: "queued", message: "Waiting", progress: 0, catalogs: {} } };
  }
  s.queue = [...s.queue, ...fresh].sort((a, b) => compareVersions(a.minor, b.minor));
  emit(s);
  if (!s.active) drain(s);
}

/** Cancel one queued minor before it starts; its previous state (including cached results) is restored. */
export function cancelQueuedRouteScan(planId, minor) {
  const s = sessions.get(planId);
  if (!s) return;
  const before = s.queue.length;
  s.queue = s.queue.filter((q) => q.minor !== minor);
  if (s.queue.length !== before) restore(s, minor);
  emit(s);
  maybeDispose(s);
}

export function cancelAllQueuedRouteScans(planId) {
  const s = sessions.get(planId);
  if (!s) return;
  const dropped = s.queue.map((q) => q.minor);
  s.queue = [];
  for (const m of dropped) restore(s, m);
  emit(s);
  maybeDispose(s);
}

/**
 * Stop: queued minors that never started are dropped and labelled as such; the running minor shows "Stopping…" until
 * the server confirms its jobs reached a final state (scanOne → stopAndConfirm).
 */
export function stopRouteScans(planId) {
  const s = sessions.get(planId);
  if (!s) return;
  for (const q of s.queue) {
    delete s.prev[q.minor];
    s.scans = { ...s.scans, [q.minor]: { ...(s.scans[q.minor] || {}), state: "skipped", message: "Not started — stopped before it began", catalogs: {} } };
  }
  s.queue = [];
  if (s.active && s.current) {
    s.stop = true;
    s.scans = { ...s.scans, [s.current]: { ...(s.scans[s.current] || {}), state: "stopping", message: "Stopping… waiting for the server to confirm." } };
    s.wake?.();
  }
  emit(s);
}

/**
 * The plan was deleted: end its session. Unstarted queued minors never start, polling ends, the running server jobs
 * are left to finish, and nothing about the plan is kept here.
 */
export function endRouteScanSession(planId) {
  const s = sessions.get(planId);
  if (!s) return;
  s.ended = true;
  s.queue = [];
  s.prev = {};
  s.credentialKey = null;
  s.listeners.clear();
  s.scannedListeners.clear();
  sessions.delete(planId);
}

const subscribe = (planId, listener) => {
  const s = ensure(planId);
  s.listeners.add(listener);
  return () => { s.listeners.delete(listener); maybeDispose(s); };
};
const snapshot = (planId) => sessions.get(planId)?.view || EMPTY;

/** The plan's scan state and queue, for any number of mounted panels. */
export function useRouteScanSession(planId) {
  const sub = useCallback((l) => subscribe(planId, l), [planId]);
  const snap = useCallback(() => snapshot(planId), [planId]);
  return useSyncExternalStore(sub, snap, snap);
}

/** Calls `onScanned(minor)` when a minor's scan completes, only while the calling component is mounted. */
export function useRouteScanCompleted(planId, onScanned) {
  const ref = useRef(onScanned);
  ref.current = onScanned;
  useEffect(() => {
    const s = ensure(planId);
    const fn = (minor) => ref.current?.(minor);
    s.scannedListeners.add(fn);
    return () => { s.scannedListeners.delete(fn); maybeDispose(s); };
  }, [planId]);
}

/** Tests only: what a page reload does. */
export const _resetRouteScanSessionsForTests = () => { for (const id of [...sessions.keys()]) endRouteScanSession(id); };
export const _routeScanSessionCountForTests = () => sessions.size;
