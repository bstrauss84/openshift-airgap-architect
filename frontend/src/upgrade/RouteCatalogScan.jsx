/**
 * OpenShift Airgap Architect - Upgrade › Content › "Catalogs for this route" (v2.3.0 owner QA).
 *
 * Coordinated operator catalog scanning across the route, on the EXISTING scan mechanism
 * (POST /api/operators/scan per catalog minor → one job per catalog: Red Hat, Certified,
 * Community; results cached per minor and reused by every stage and by Mirroring):
 *  - the plan is deduplicated by catalog minor and shown before anything starts;
 *  - nothing is downloaded without an explicit action; "scan new stage catalogs automatically"
 *    is an opt-in for this plan in this browser session only (memory, never persisted);
 *  - cached minors are skipped unless rescanned; one minor runs at a time (bounded), each job has
 *    a timeout, Stop cancels the running jobs and skips the rest, and one minor's failure does not
 *    stop the others;
 *  - "Refresh all catalogs" (explicit click only) rescans every minor; requests made while a scan runs are queued
 *    in minor order and shown, queued minors can be cancelled before they start, and cached results stay in use
 *    (labelled with their age) until a new scan succeeds (owner finding U09);
 *  - the Red Hat pull secret is the plan's in-memory credential (D-2), sent per request only.
 * Catalog availability is not compatibility with a running cluster; that stays a readiness item.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import Button from "../components/Button.jsx";
import Banner from "../components/Banner.jsx";
import OptionRow from "../components/OptionRow.jsx";
import Switch from "../components/Switch.jsx";
import SourceCredentialField from "../mirroring/SourceCredentialField.jsx";
import { useSourceCredential } from "../mirroring/sourceCredentialSession.js";
import { fetchJob, stopJob } from "../mirroring/mirroringApi.js";
import { startCatalogScan } from "./upgradeApi.js";
import { catalogKindLabel, CATALOG_KINDS } from "./routeCatalogs.js";
import { compareVersions } from "../../../shared/versionUtils.js";

export const scanTiming = { pollMs: 2000, jobTimeoutMs: 45 * 60 * 1000 };
/** planId → true: the user allowed automatic scans of new stage catalogs (memory only). */
const autoScanAllowed = new Map();
/** planId → Set(minor): minors automatic scanning already tried this session (never retried in a loop). */
const autoTried = new Map();
export const _resetAutoScanForTests = () => { autoScanAllowed.clear(); autoTried.clear(); };

const ago = (when) => {
  const ms = Date.now() - (typeof when === "number" ? when : Date.parse(when));
  if (!Number.isFinite(ms)) return "";
  const h = Math.floor(ms / 3600000);
  return h >= 48 ? `${Math.floor(h / 24)} days ago` : h >= 1 ? `${h} h ago` : `${Math.max(1, Math.floor(ms / 60000))} min ago`;
};
const TERMINAL = new Set(["completed", "completed_with_warnings", "failed", "cancelled", "error"]);

export default function RouteCatalogScan({ plan, scanPlan, credentialKey, scans, setScans, onScanned, onCheckChannels = null, checkStatus = null, hasSelections = false, embedded = false }) {
  const cred = useSourceCredential(credentialKey, "scan");
  const [error, setError] = useState("");
  const [auto, setAuto] = useState(() => autoScanAllowed.get(plan.id) === true);
  const runRef = useRef({ stop: false, jobs: [], active: false, queue: [], current: null, done: [], prev: {} });
  const [queueView, setQueueView] = useState({ done: [], current: null, pending: [] });
  const running = Object.values(scans).some((s) => s.state === "running" || s.state === "queued") || Boolean(queueView.current);
  const checking = scanPlan.some((e) => e.checking);
  const toScan = scanPlan.filter((e) => !e.cached && !e.checking);

  const setScan = useCallback((minor, patch) => setScans((all) => ({ ...all, [minor]: { ...(all[minor] || {}), ...patch } })), [setScans]);

  const scanOne = useCallback(async (entry) => {
    setScan(entry.minor, { state: "running", message: "Starting…", progress: 0, catalogs: {} });
    let jobs;
    try {
      // A partly scanned minor retries only its missing catalogs; the server attaches to any scan of
      // the same catalog already running instead of starting another.
      const subset = entry.partial && entry.missingCatalogs?.length && entry.missingCatalogs.length < CATALOG_KINDS.length ? { catalogs: entry.missingCatalogs } : {};
      const body = { catalogMinor: entry.minor, ...subset, ...(entry.profileId ? { profileId: entry.profileId } : {}), ...(cred.mounted ? { rhAuthSource: "mounted" } : { rhAuthSource: "inline", pullSecret: cred.secret }) };
      jobs = (await startCatalogScan(body)).jobs || {};
    } catch (err) {
      setScan(entry.minor, { state: "failed", message: String(err.message || err) });
      return;
    }
    runRef.current.jobs = Object.values(jobs);
    const started = Date.now();
    const done = {};
    while (true) {
      if (runRef.current.stop) {
        await Promise.all(Object.values(jobs).filter((id) => !done[id]).map((id) => stopJob(id).catch(() => {})));
        setScan(entry.minor, { state: "cancelled", message: "Stopped." });
        return;
      }
      if (Date.now() - started > scanTiming.jobTimeoutMs) {
        await Promise.all(Object.values(jobs).filter((id) => !done[id]).map((id) => stopJob(id).catch(() => {})));
        setScan(entry.minor, { state: "timeout", message: `No result within ${Math.round(scanTiming.jobTimeoutMs / 60000)} minutes.` });
        return;
      }
      const catalogs = {};
      for (const [kind, id] of Object.entries(jobs)) {
        try {
          const j = done[id] || await fetchJob(id);
          if (TERMINAL.has(j.status)) done[id] = j;
          catalogs[kind] = { status: j.status, progress: j.progress ?? null, message: j.message || "" };
        } catch (err) {
          done[id] = { status: "failed", message: String(err.message || err) };
          catalogs[kind] = { status: "failed", progress: null, message: String(err.message || err) };
        }
      }
      const vals = Object.values(catalogs);
      const progress = vals.length ? Math.round(vals.reduce((n, c) => n + (TERMINAL.has(c.status) ? 100 : Number(c.progress) || 0), 0) / vals.length) : 0;
      if (vals.length && vals.every((c) => TERMINAL.has(c.status))) {
        const failed = vals.filter((c) => !c.status.startsWith("completed"));
        setScan(entry.minor, failed.length
          ? { state: "failed", catalogs, progress: 100, message: `${failed.length} catalog(s) did not finish: ${Object.entries(catalogs).filter(([, c]) => !c.status.startsWith("completed")).map(([k, c]) => `${catalogKindLabel(k)} (${c.message || c.status})`).join("; ")}` }
          : { state: "completed", catalogs, progress: 100, message: "Scanned." });
        await onScanned(entry.minor);
        return;
      }
      setScan(entry.minor, { state: "running", catalogs, progress, message: `Scanning… ${progress}%` });
      await new Promise((r) => setTimeout(r, scanTiming.pollMs));
    }
  }, [cred.mounted, cred.secret, onScanned, setScan]);

  // Owner finding U09: one serial queue per panel. A request made while a scan runs is QUEUED (never refused and
  // never run in parallel); the queue runs in minor order (4.20 → 4.21 → 4.22); a queued minor can be cancelled
  // before it starts (its previous state, including cached results, is restored); Stop uses the existing job stop
  // (POST /api/jobs/:id/stop) for the running minor and drops the rest of the queue.
  const scanOneRef = useRef(scanOne);
  scanOneRef.current = scanOne;
  const syncQueue = useCallback(() => {
    const r = runRef.current;
    setQueueView({ done: [...r.done], current: r.current, pending: r.queue.map((q) => q.minor) });
  }, []);
  const restore = useCallback((minor) => {
    const r = runRef.current;
    const prev = r.prev[minor];
    delete r.prev[minor];
    setScans((all) => { const next = { ...all }; if (prev) next[minor] = prev; else delete next[minor]; return next; });
  }, [setScans]);

  const drain = useCallback(async () => {
    const r = runRef.current;
    r.active = true;
    try {
      while (r.queue.length) {
        const e = r.queue.shift();
        r.current = e.minor;
        r.stop = false;
        delete r.prev[e.minor];
        syncQueue();
        await scanOneRef.current(e); // one minor at a time; a failure is recorded and the next minor still runs
        r.done.push(e.minor);
        r.current = null;
        syncQueue();
      }
    } finally {
      r.active = false;
      r.current = null;
      r.stop = false;
      syncQueue();
    }
  }, [syncQueue]);

  const run = useCallback((entries) => {
    if (!entries.length) return;
    setError("");
    if (!cred.usable) { setError("Enter the Red Hat pull secret for this plan first."); return; }
    const r = runRef.current;
    // A minor already running or queued is not added again (StrictMode double effect, double click,
    // automatic + manual): the same catalogs are never downloaded twice.
    const fresh = entries.filter((e) => e.minor !== r.current && !r.queue.some((q) => q.minor === e.minor));
    if (!fresh.length) return;
    if (!r.active) r.done = [];
    for (const e of fresh) {
      r.prev[e.minor] = scans[e.minor];
      setScan(e.minor, { state: "queued", message: "Waiting", progress: 0, catalogs: {} });
    }
    r.queue = [...r.queue, ...fresh].sort((a, b) => compareVersions(a.minor, b.minor));
    syncQueue();
    if (!r.active) drain();
  }, [cred.usable, drain, scans, setScan, syncQueue]);

  const cancelQueued = (minor) => {
    const r = runRef.current;
    const before = r.queue.length;
    r.queue = r.queue.filter((q) => q.minor !== minor);
    if (r.queue.length !== before) restore(minor);
    syncQueue();
  };
  const cancelAllQueued = () => {
    const r = runRef.current;
    const dropped = r.queue.map((q) => q.minor);
    r.queue = [];
    for (const m of dropped) restore(m);
    syncQueue();
  };
  const stopAll = () => {
    const r = runRef.current;
    for (const q of r.queue) { delete r.prev[q.minor]; setScan(q.minor, { state: "cancelled", message: "Not started (stopped)." }); }
    r.queue = [];
    r.stop = true;
    syncQueue();
  };

  // Opt-in only: scan catalogs of new stages automatically for this plan in this session.
  const autoKey = toScan.map((e) => e.minor).join(",");
  useEffect(() => {
    // Only once every minor's cache status is known, and each minor at most once per session.
    if (!auto || running || checking || !cred.usable || !toScan.length) return;
    const tried = autoTried.get(plan.id) || new Set();
    const fresh = toScan.filter((e) => !tried.has(e.minor));
    if (!fresh.length) return;
    for (const e of fresh) tried.add(e.minor);
    autoTried.set(plan.id, tried);
    run(fresh);
  }, [auto, autoKey, checking, cred.usable]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cached results stay in use until a new scan succeeds (the server writes the cache only for a scan that lists
  // packages), so a refresh that is running, queued, stopped or failed says which results are in use and how old
  // they are; an old scan is never presented as fresh (owner finding U09).
  const stateText = (e) => {
    const s = scans[e.minor];
    const kept = e.cached ? `results scanned ${ago(e.scannedAt)}` : "";
    if (s?.state === "running") return e.cached ? `Refreshing… ${s.progress ?? 0}% — the ${kept} stay in use until this scan succeeds` : `Scanning… ${s.progress ?? 0}%`;
    if (s?.state === "queued") return e.cached ? `Queued for refresh — the ${kept} stay in use until the refresh succeeds` : "Waiting to start";
    if (s?.state === "failed" || s?.state === "timeout") return e.cached ? `Refresh failed: ${s.message} — not refreshed: still using the ${kept}` : `Failed: ${s.message}`;
    if (s?.state === "cancelled") return e.cached ? `${s.message} Not refreshed: still using the ${kept}.` : s.message;
    if (e.checking) return "Checking the cache…";
    if (e.cached) return `Scanned ${ago(e.scannedAt)}`;
    if (e.emptyCatalogs?.length) return `Scan listed no operators (${e.emptyCatalogs.map(catalogKindLabel).join(", ")}) — not usable; scan again`;
    if (e.partial) return `Partly scanned — ${e.missingCatalogs.map(catalogKindLabel).join(", ")} missing`;
    return "Not scanned";
  };
  const queueResult = (minor) => {
    const s = scans[minor];
    const cached = scanPlan.some((e) => e.minor === minor && e.cached);
    if (s?.state === "completed") return "Scanned";
    if (s?.state === "failed" || s?.state === "timeout") return cached ? "Failed — previous results kept" : "Failed";
    if (s?.state === "cancelled") return "Stopped";
    return "Finished";
  };
  const inQueue = (minor) => queueView.current === minor || queueView.pending.includes(minor);
  const refreshable = scanPlan.filter((e) => !e.checking && !inQueue(e.minor));
  const hasResults = scanPlan.some((e) => e.cached);
  const showQueue = Boolean(queueView.current || queueView.pending.length || queueView.done.length);
  const stateToken = (e) => {
    const s = scans[e.minor]?.state;
    return s === "running" || s === "queued" ? "PENDING" : s === "failed" || s === "timeout" || (!e.cached && e.emptyCatalogs?.length) ? "WARNING" : e.cached ? "VERIFIED" : "NOT_CHECKED";
  };

  // Embedded (v2.3.0 consolidation): the Content step's "Catalog data and pull secret" panel; no card
  // or heading of its own, and the channel check lives in the Content toolbar.
  const Wrapper = embedded ? "div" : "section";
  return (
    <Wrapper className={embedded ? "upgrade-route-scan is-embedded" : "card upgrade-route-scan"} aria-labelledby={embedded ? undefined : `upgrade-route-scan-${plan.id}`} id={embedded ? `upgrade-route-scan-${plan.id}` : undefined} role={embedded ? "region" : undefined} aria-label={embedded ? "Catalog data and pull secret" : undefined}>
      {embedded ? null : <h3 id={`upgrade-route-scan-${plan.id}`}>Catalogs for this route</h3>}
      {embedded ? null : <p className="subtle">The one place for this plan&apos;s operator catalogs and its Red Hat pull secret. Every stage uses what is scanned and checked here.</p>}
      <details className="upgrade-scan-about">
        <summary>What each action does (and what it downloads)</summary>
        <ul>
          <li><strong>Scan</strong> — downloads the Red Hat, Certified and Community catalog indexes for one OpenShift minor (several hundred megabytes) and records every operator and its <em>default</em> channel. Cached on this server for every stage of that minor and for Mirroring; rescan only to refresh.</li>
          <li><strong>Check channels in every stage</strong> — asks each stage&apos;s catalog whether the channels (and version ranges) you selected exist. The first check of a catalog downloads that catalog image once; it is verified and reused until Red Hat publishes a new catalog. Results appear in the operator table.</li>
          <li><strong>Already known</strong> — each minor below says when it was scanned; table cells say whether a channel was confirmed by a check or only by a scan. Neither says an operator is compatible with your running cluster; that is a readiness item.</li>
        </ul>
      </details>
      <div className="upgrade-scan-cred">
        <h4>Red Hat pull secret for this plan</h4>
        <SourceCredentialField profileId={credentialKey} site="scan" idPrefix={`upgrade-route-scan-cred-${plan.id}`} label="Red Hat pull secret" />
      </div>
      {error ? <Banner variant="error">{error}</Banner> : null}
      <ul className="upgrade-scan-plan">
        {scanPlan.map((e) => (
          <li key={e.minor} className="upgrade-scan-row" data-state={stateToken(e)}>
            <div className="upgrade-scan-row-main">
              <strong>OpenShift {e.minor}</strong>
              <span className="upgrade-badge" data-state={stateToken(e)}>{stateText(e)}</span>
              {!e.checking && !inQueue(e.minor) ? <Button variant="secondary" className="mini" disabled={!cred.usable} onClick={() => run([e])}>{running ? (e.cached ? "Queue rescan" : e.partial ? "Queue missing catalogs" : "Queue scan") : e.cached ? "Rescan" : e.partial ? "Scan missing" : "Scan"}</Button> : null}
            </div>
            <div className="subtle upgrade-scan-why">{e.reason}</div>
            <details className="upgrade-scan-details">
              <summary>Catalog images</summary>
              <ul>
                {CATALOG_KINDS.map((k) => (
                  <li key={k}><code>{e.catalogs[k]}</code>{scans[e.minor]?.catalogs?.[k] ? <span className="subtle"> — {scans[e.minor].catalogs[k].status}{scans[e.minor].catalogs[k].progress != null && !TERMINAL.has(scans[e.minor].catalogs[k].status) ? ` ${scans[e.minor].catalogs[k].progress}%` : ""}</span> : null}</li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      {showQueue ? (
        <div className="upgrade-scan-queue-wrap">
          <h4 id={`upgrade-scan-queue-${plan.id}`}>{running ? "Scan queue (one minor at a time)" : "Last scan run"}</h4>
          <ol className="upgrade-scan-queue" aria-label="Catalog scan queue" aria-live="polite">
            {queueView.done.map((m, i) => (
              <li key={`done-${m}-${i}`} data-state={scans[m]?.state === "completed" ? "VERIFIED" : "WARNING"}><span>{`OpenShift ${m} — ${queueResult(m)}`}</span></li>
            ))}
            {queueView.current ? (
              <li key={`current-${queueView.current}`} data-state="PENDING"><span>{`OpenShift ${queueView.current} — Scanning… ${scans[queueView.current]?.progress ?? 0}%`}</span></li>
            ) : null}
            {queueView.pending.map((m, i) => (
              <li key={`pending-${m}`} data-state="NOT_CHECKED">
                <span>{`OpenShift ${m} — Queued${i === 0 && queueView.current ? " (next)" : ""}`}</span>
                {" "}<Button variant="secondary" className="mini" onClick={() => cancelQueued(m)} aria-label={`Cancel queued scan of OpenShift ${m}`}>Cancel</Button>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <div className="actions">
        {!running ? (
          <Button variant="primary" disabled={!cred.usable || !toScan.length} onClick={() => run(toScan)}>
            {toScan.length ? `Scan ${toScan.length} catalog set${toScan.length === 1 ? "" : "s"} not yet scanned` : "Every catalog on the route is scanned"}
          </Button>
        ) : (
          <>
            <Button variant="destructive" onClick={stopAll} title="Stops the running scan's jobs on the server and drops every queued minor.">Stop scanning</Button>
            {queueView.pending.length ? <Button variant="secondary" onClick={cancelAllQueued}>{`Cancel queued scans (${queueView.pending.length})`}</Button> : null}
          </>
        )}
        {hasResults ? (
          <Button variant="secondary" disabled={!cred.usable || !refreshable.length} onClick={() => run(refreshable)}
            aria-describedby={`upgrade-scan-refresh-help-${plan.id}`}>
            Refresh all catalogs
          </Button>
        ) : null}
        {onCheckChannels ? (
          <Button variant="secondary" disabled={Boolean(checkStatus) || !hasSelections || !cred.usable} onClick={onCheckChannels}
            title="Asks each stage's catalog whether every selected channel (and version range) exists.">
            {checkStatus ? checkStatus.message : "Check channels in every stage"}
          </Button>
        ) : null}
      </div>
      {hasResults ? (
        <p className="subtle" id={`upgrade-scan-refresh-help-${plan.id}`}>
          Refresh all catalogs re-downloads every catalog on the route (Red Hat, Certified and Community for each OpenShift minor, hundreds of megabytes each), one minor at a time, only when you click it. A request made while a scan runs is queued. The current results stay in use until each new scan succeeds; a failed or stopped refresh keeps them, labelled with their age.
        </p>
      ) : null}
      {onCheckChannels && !hasSelections ? <p className="subtle">Choose operators for a stage before checking channels.</p> : null}
      <OptionRow title="Scan new stage catalogs automatically" description={auto
        ? "On for this plan in this browser session: a stage minor whose catalogs are not cached is scanned once, without asking again. Cached catalogs are never rescanned automatically."
        : "Off: nothing is scanned unless you click Scan. Turn on to scan, once, catalogs of new stage minors that are not cached (this plan, this browser session). Scans download several hundred megabytes per minor."}>
        <Switch checked={auto} disabled={!cred.usable} onChange={(on) => { setAuto(on); if (on) autoScanAllowed.set(plan.id, true); else autoScanAllowed.delete(plan.id); }} aria-label="Scan new stage catalogs automatically" />
      </OptionRow>
    </Wrapper>
  );
}
