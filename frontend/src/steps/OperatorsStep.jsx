/**
 * OpenShift Airgap Architect - Operators Selection Step
 *
 * RedHat and certified operator catalog scanning and selection. Scenario-based
 * quick-pick templates (virtualization, storage, AI, networking) and manual
 * operator search. Integrates with backend catalog scanning API.
 *
 * @author Bill Strauss
 *
 * Developed with AI assistance from Claude (Anthropic) and Cursor AI.
 */
import React, { useEffect, useLayoutEffect, useRef, useState, useMemo } from "react";
import { apiFetch } from "../api.js";
import { isJobGone, allJobsSettled, isTerminalJobStatus } from "../shared/jobPolling.js";
import { useApp } from "../store.jsx";
import { getVersionLocked } from "../shared/versionHelpers.js";
import { getOpenShiftMinorFromState } from "../shared/openShiftMinor.js";
import {
  catalogImagesForMinor,
  reconcileOperatorsForMinor,
  isOperatorResolved
} from "../shared/operatorMinorReconciliation.js";
// Quick Pick membership is a VERSION-AWARE PRESET, and reconciliation needs to
// read it too, so the table lives in shared/ rather than module-private here.
// See shared/operatorQuickPicks.js for why.
import ScenarioQuickPicks from "../components/operators/ScenarioQuickPicks.jsx";
import { scenarios, resolveScenarioPicks, ensureSources, applyScenarioPicks, removeScenarioPicks } from "../shared/operatorQuickPicks.js";
import { useCatalogScanProgress } from "../useCatalogScanProgress.js";
import { resolveInstallScanCredential, INSTALL_SCAN_CREDENTIAL_TEXT, MOUNTED_NOT_USED_FOR_SCANS } from "../shared/installScanCredential.js";
import SecretInput from "../components/SecretInput.jsx";
import CollapsibleSection from "../components/CollapsibleSection.jsx";
import Banner from "../components/Banner.jsx";
import Button from "../components/Button.jsx";
import Switch from "../components/Switch.jsx";
import OptionRow from "../components/OptionRow.jsx";
import FieldLabelWithInfo from "../components/FieldLabelWithInfo.jsx";
import OperatorCatalogBrowser from "../components/operators/OperatorCatalogBrowser.jsx";
import SelectedOperatorCard from "../components/operators/SelectedOperatorCard.jsx";
import OperatorVersionConstraints from "../components/operators/OperatorVersionConstraints.jsx";


const catalogImages = catalogImagesForMinor;

/** The catalog minor the server recorded for a scan job (job metadata), or null when it is not recorded. */
const jobCatalogMinor = (job) => {
  try {
    return JSON.parse(job?.metadata_json || "{}")?.catalogMinor || null;
  } catch {
    return null;
  }
};

/** Shown on a catalog row whose scan job the server no longer has (404). */
const MISSING_JOB_REASON = "Scan job no longer exists.";


const OperatorsStep = ({ previewControls, previewEnabled }) => {
  const { state, updateState, setState } = useApp();
  const [authAvailable, setAuthAvailable] = useState(false);
  // Whether the server has a mounted Red Hat pull secret. Boolean only; Install scans do not use it (F-2), so it
  // is read solely to explain that when no scan credential is available.
  const [mountedSecretAvailable, setMountedSecretAvailable] = useState(false);
  const [jobs, setJobs] = useState({});
  const [jobStatuses, setJobStatuses] = useState({});
  const { displayProgress, start, complete, fail } = useCatalogScanProgress();
  const prevStatusesRef = useRef({});
  // Job ids this mount has proved terminal (404). Survives re-renders, so a
  // late re-seed from persisted state cannot resurrect them inside one mount.
  const clearedJobIdsRef = useRef(new Set());
  const [loadingCatalogs, setLoadingCatalogs] = useState(false);
  const [pullSecretInput, setPullSecretInput] = useState("");
  const [scanError, setScanError] = useState("");
  const [prefetching, setPrefetching] = useState(false);
  const [discoveryEnabled, setDiscoveryEnabled] = useState(true);
  const [selectedGridRows, setSelectedGridRows] = useState(2);
  const selectedGridRef = useRef(null);
  const hasVisited = state.ui?.visitedSteps?.operators;

  // Local state for text inputs (onBlur pattern)
  const [additionalImagesLocal, setAdditionalImagesLocal] = useState(() => state.imagesetConfig?.additionalImages || "");
  const [archiveSizeLocal, setArchiveSizeLocal] = useState(() => state.imagesetConfig?.archiveSize || "");
  const [archiveSizeTouched, setArchiveSizeTouched] = useState(false);
  // oc-mirror reads archiveSize as an int64: "4.5" makes it refuse the whole
  // file, and 0 or a negative number is meaningless (v2.2.0 M4 finding).
  const archiveSizeError = String(archiveSizeLocal ?? "").trim() && !/^[1-9]\d*$/.test(String(archiveSizeLocal).trim())
    ? "Enter a whole number of GiB, 1 or more (for example 100). oc-mirror refuses fractions, so the ImageSetConfiguration is not generated until this is fixed."
    : "";

  // Sync local state when store changes
  useEffect(() => {
    setAdditionalImagesLocal(state.imagesetConfig?.additionalImages || "");
  }, [state.imagesetConfig?.additionalImages]);
  useEffect(() => {
    setArchiveSizeLocal(state.imagesetConfig?.archiveSize || "");
  }, [state.imagesetConfig?.archiveSize]);
  const needsReview = state.reviewFlags?.operators && hasVisited;
  const staleResults = state.operators?.stale && hasVisited;
  const hasScanJobs = Object.keys(jobs).length > 0;
  const hasScanJobsFromState = Object.keys(state.operators?.scanJobs || {}).length > 0;
  const hasBlueprintRetainedSecret = Boolean(
    state.blueprint?.blueprintRetainPullSecret &&
    state.blueprint?.blueprintPullSecretEphemeral?.trim()
  );
  const hasRetainedPullSecret = Boolean(
    state.credentials?.pullSecretPlaceholder &&
    state.credentials.pullSecretPlaceholder.trim() &&
    state.credentials.pullSecretPlaceholder !== "{\"auths\":{}}"
  );
  const hasCredentialSource = authAvailable || pullSecretInput || hasRetainedPullSecret || hasBlueprintRetainedSecret;
  // The credential the next scan sends, from the same precedence as the request (v2.4.0 U5c-0). Never displayed.
  const scanCredential = resolveInstallScanCredential({
    pastedSecret: pullSecretInput,
    blueprint: state.blueprint,
    credentials: state.credentials,
    registryAuthAvailable: authAvailable
  });
  const anyScanFailed = ["redhat", "certified", "community"].some((id) => jobStatuses[id]?.status === "failed");
  // v2.4.0: while any catalog job is still running, the scan buttons say so and cannot start another scan (as in
  // Mirroring and Upgrade). A second request would only have re-attached to the same server jobs.
  const scanRunning = Object.values(jobStatuses).some((job) => job && !isTerminalJobStatus(job.status) && job.status !== "unknown");
  const scansInProgressOrComplete = hasScanJobs && !anyScanFailed;
  const showStaleWarning = staleResults && !scansInProgressOrComplete;
  const discoveryAlreadyRunningOrDone = hasScanJobs || hasScanJobsFromState;

  const version = getOpenShiftMinorFromState(state) || "";
  const normalizeCatalogs = (data) => ({
    redhat: Array.isArray(data?.redhat) ? data.redhat : data?.redhat?.results || [],
    certified: Array.isArray(data?.certified) ? data.certified : data?.certified?.results || [],
    community: Array.isArray(data?.community) ? data.community : data?.community?.results || []
  });
  // Only use cached catalogs if version matches; prevents showing operators from wrong version after import
  const catalogsData = (state.operators?.version === version) ? (state.operators?.catalogs || {}) : {};
  const catalogs = normalizeCatalogs(catalogsData);
  const selected = state.operators?.selected || [];
  // Active (reconciled) quick-pick selection vs. preserved intent awaiting
  // reconciliation against the currently locked minor. Only the former may be
  // presented as currently selected.
  const scenarioSelections = state.operators?.scenarios || {};
  const pendingScenarioIntent = state.operators?.pendingScenarios || {};
  const unreconciledSelections = selected.filter((op) => !op.catalogImage || !op.defaultChannel);
  const confirmed = getVersionLocked(state);
  const selectionsKey = `${version}-${confirmed}`;
  const hasResults = catalogs.redhat.length || catalogs.certified.length || catalogs.community.length;
  const fastMode = Boolean(state.operators?.fastMode);
  const cachedAt = state.operators?.cachedAt || null;
  // Selected operators are listed in the Selected panel, not in the catalog
  // browser (OperatorCatalogBrowser excludes these ids; search never removes them).
  const selectedIds = useMemo(() => new Set(selected.map((op) => op.id)), [selected]);

  // Measured width of the selected-operators grid.
  //
  // This must come from a layout effect, not from reading the ref inside a memo:
  // a ref is not a reactive dependency and is null on the first render, so a memo
  // keyed on selected.length computed 0 before the node existed and never
  // re-ran unless the *count* changed. Reconciling onto a new minor replaces the
  // selected entries while keeping the count identical, so the stale 0 survived
  // and collapsed the grid wrapper to max-height: 0 — the operators were in the
  // DOM, in canonical state and in the generated ImageSet, but invisible until
  // the user toggled a selection and incidentally changed the count.
  const [selectedGridWidth, setSelectedGridWidth] = useState(0);
  useLayoutEffect(() => {
    const el = selectedGridRef.current;
    if (!el) return undefined;
    const measure = () => setSelectedGridWidth(el.offsetWidth);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [selected.length]);

  // Rows needed by the selected operators at the measured width. Floored at one
  // row whenever anything is selected: a not-yet-measured grid must never hide
  // operators that are part of the current selection and generated output.
  const actualRowCount = useMemo(() => {
    if (selected.length === 0) return 0;
    const cardMinWidth = 220; // From grid minmax(min(100%, 220px), 1fr)
    const gap = 12;
    const columnsPerRow = Math.max(1, Math.floor((selectedGridWidth + gap) / (cardMinWidth + gap)));
    return Math.max(1, Math.ceil(selected.length / columnsPerRow));
  }, [selected.length, selectedGridWidth]);

  const maxExpandableRows = Math.max(2, actualRowCount);
  const showScrollbar = actualRowCount > selectedGridRows;

  // Auto-expand Scan Status if any scan needs attention
  const shouldExpandScanStatus = useMemo(() => {
    const catalogIds = ["redhat", "certified", "community"];
    const hasJobs = Object.keys(jobs).length > 0;

    if (!hasJobs) return false; // No jobs, stay collapsed

    return catalogIds.some((catalogId) => {
      const status = jobStatuses[catalogId]?.status;
      // Expand if status is not "completed" or if job exists but status not loaded
      return !status || status !== "completed";
    });
  }, [jobStatuses, jobs]);

  // Resize handle drag handler
  const startResize = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startRows = selectedGridRows;

    const onMouseMove = (moveEvent) => {
      const deltaY = moveEvent.clientY - startY;
      const rowHeight = 140; // Estimated height per row
      const newRows = Math.max(2, Math.min(maxExpandableRows, startRows + Math.round(deltaY / rowHeight)));
      setSelectedGridRows(newRows);
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  useEffect(() => {
    apiFetch("/api/operators/credentials")
      .then((data) => setAuthAvailable(data.available))
      .catch(() => setAuthAvailable(false));
    apiFetch("/api/secrets/rh-pull-secret")
      .then((data) => setMountedSecretAvailable(Boolean(data?.available)))
      .catch(() => setMountedSecretAvailable(false));
  }, []);

  useEffect(() => {
    const fromState = state.operators?.scanJobs;
    if (fromState && typeof fromState === "object" && Object.keys(fromState).length > 0) {
      // Belt and braces for the terminal-404 clear below: a job id this mount
      // has already proved gone must never be seeded back, even if a slower
      // GET /api/state answers with the pre-clear scanJobs.
      const seedable = Object.fromEntries(
        Object.entries(fromState).filter(([, jobId]) => !clearedJobIdsRef.current.has(jobId))
      );
      if (Object.keys(seedable).length === 0) return;
      setJobs((prev) => (Object.keys(prev).length === 0 ? seedable : prev));
    }
  }, [state.operators?.scanJobs]);

  useEffect(() => {
    const catalogIds = ["redhat", "certified", "community"];
    for (const id of catalogIds) {
      const job = jobStatuses[id];
      const status = job?.status;
      const prev = prevStatusesRef.current[id];
      if (status === "running" || status === "queued") {
        if (prev !== "running" && prev !== "queued") {
          const createdAt = job?.created_at ?? job?.createdAt;
          start(id, typeof createdAt === "number" ? createdAt : null);
        }
      } else if (status === "completed") {
        complete(id);
      } else if (status === "failed" || status === "cancelled") {
        // A cancelled job (stopped from another workflow or from Operations: scan jobs are shared) ends the
        // simulated progress too, so its row never shows a growing percentage (v2.4.0).
        fail(id);
      }
      prevStatusesRef.current[id] = status;
    }
  }, [jobStatuses, start, complete, fail]);

  useEffect(() => {
    if (!confirmed || !version) return;
    // Unresolved intent must keep this effect eligible. The old guard skipped
    // whenever the minor was stamped and ANY catalog was present, which meant an
    // imported run whose selections were intent-only could never be reconciled
    // once a catalog list existed — the metadata stayed "unknown" and the
    // ImageSet stayed empty until the user removed and re-picked everything.
    const selectedNow = state.operators?.selected || [];
    const pendingNow = state.operators?.pendingScenarios || {};
    const hasUnresolvedIntent =
      selectedNow.some((op) => !isOperatorResolved(op)) || Object.keys(pendingNow).length > 0;
    if (state.operators?.version === version && catalogs.redhat.length && !hasUnresolvedIntent) return;
    // Superseded-response guard (v2.2.0 M3). This load used to have no
    // cancellation: if the locked minor changed while the request was in
    // flight, the late answer still stamped THAT minor's catalogs and
    // reconciled the selections against it, overwriting the current minor's
    // state. The poller below already guards its writes the same way.
    let cancelled = false;
    setLoadingCatalogs(true);
    apiFetch(`/api/operators/status?version=${version}`)
      .then((data) => {
        if (cancelled) return;
        setState((prev) => {
          const nextCatalogs = normalizeCatalogs(data);
          // Catalogs for the currently locked minor have landed: turn preserved
          // intent back into a reconciled, current active selection where the
          // package still exists. Anything unavailable stays pending intent.
          const reconciled = reconcileOperatorsForMinor(prev.operators, nextCatalogs, version);
          return {
            ...prev,
            operators: {
              ...prev.operators,
              ...(reconciled || {}),
              catalogs: nextCatalogs,
              version,
              cachedAt: Object.values(data || {}).find((item) => item?.updatedAt)?.updatedAt || null
            }
          };
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingCatalogs(false);
      })
      // Same shape as the initial Cincinnati channel load: apiFetch rejects on
      // a network failure and on any non-2xx, and `.finally` re-raises what it
      // was handed, so an unreachable backend on this step produced an
      // unhandled rejection. Behaviour is otherwise unchanged — the loading
      // flag is already cleared above and the existing catalogs are left
      // alone rather than being replaced with an empty set.
      .catch(() => {});
    return () => {
      cancelled = true;
      // This run set the flag, so it clears it: a superseded load must not
      // leave "Loading operators…" spinning when the next run returns early
      // (for example after Unlock). A run that does fetch sets it again.
      setLoadingCatalogs(false);
    };
  }, [selectionsKey]);

  useEffect(() => {
    if (!confirmed || !version) return;
    if (hasResults) return;
    if (!authAvailable) return;
    if (fastMode) return;
    if (Object.keys(state.operators?.scanJobs || {}).length > 0) return;
    startScan().catch(() => {});
  }, [authAvailable, confirmed, version, fastMode, state.operators?.scanJobs]);

  const canScan = confirmed;
  const scanEnabled = canScan && hasCredentialSource;
  const scenarioReady = hasResults;


  // Selection logic shared with Mirroring (shared/operatorQuickPicks.js, v2.2.0 R-UX07).
  const applyScenario = (scenario) => {
    setState((prev) => {
      // Version-specific picks, or a flat pick's static list. Never a fallback
      // to another minor's list — handleScenarioClick refuses before we get here.
      const result = applyScenarioPicks({
        selected: prev.operators?.selected || [],
        scenarioAdded: prev.operators?.scenarioAdded || {},
        scenario,
        minor: version,
        catalogs,
        catalogImages: catalogImages(version)
      });
      if (!result) return prev;
      const scenarios = { ...(prev.operators?.scenarios || {}), [scenario.id]: true };
      return {
        ...prev,
        operators: { ...prev.operators, selected: result.selected, scenarios, scenarioAdded: result.scenarioAdded, version }
      };
    });
  };

  const removeScenarioOperators = (scenarioId) => {
    setState((prev) => {
      const result = removeScenarioPicks({
        selected: prev.operators?.selected || [],
        scenarioAdded: prev.operators?.scenarioAdded || {},
        scenarioId
      });
      const scenarios = { ...(prev.operators?.scenarios || {}) };
      delete scenarios[scenarioId];
      return {
        ...prev,
        operators: { ...prev.operators, selected: result.selected, scenarios, scenarioAdded: result.scenarioAdded, version }
      };
    });
  };

  const handleScenarioClick = (scenario) => {
    if (!scenarioReady) {
      if (scanEnabled && !loadingCatalogs) {
        setScanError("Scanning catalogs before applying scenario...");
        startScan().catch(() => setScanError("Operator scan failed. Check pull secret and try again."));
      } else {
        setScanError("Scenario picks require operator catalogs. Run a scan first.");
      }
      return;
    }

    // Fail closed rather than serve another minor's package list.
    const picks = resolveScenarioPicks(scenario, version);
    if (!picks) {
      setScanError(
        `Quick Pick "${scenario.label}" is not defined for OpenShift ${version || "(no version selected)"}.`
      );
      return;
    }

    // Check if ALL operators from this scenario are currently selected
    const allPickNames = Object.values(picks).flat().map((name) => name.toLowerCase());
    const allOperatorsSelected = allPickNames.every((name) =>
      selected.some((op) => op.name?.toLowerCase() === name)
    );

    if (allOperatorsSelected) {
      // All operators are selected, so remove them
      removeScenarioOperators(scenario.id);
    } else {
      // Some operators are missing, so add them (applyScenario handles existing ones gracefully)
      applyScenario(scenario);
    }
  };

  /**
   * Record the job ids of a scan this page started, so that leaving Operators and coming back resumes monitoring
   * them (F-3, v2.4.0 U5c-0). The lock-time scan in App.jsx has always written `operators.scanJobs`; the page's own
   * Scan and Prefetch buttons kept the ids only in component state, which an unmount discards. Job ids only: the
   * credential is never written. A new job also replaces that catalog's "no longer on the server" record.
   */
  const rememberScanJobs = (newJobs) => {
    const catalogIds = Object.keys(newJobs || {});
    if (!catalogIds.length) return;
    setState((prev) => {
      const prevOperators = prev.operators || {};
      const expiredScans = { ...(prevOperators.expiredScans || {}) };
      for (const catalogId of catalogIds) delete expiredScans[catalogId];
      return {
        ...prev,
        operators: { ...prevOperators, scanJobs: { ...newJobs }, expiredScans }
      };
    });
  };

  const startScan = async () => {
    setLoadingCatalogs(true);
    setScanError("");
    updateState({ operators: { ...state.operators, stale: false } });
    // Same precedence as always (shared/installScanCredential.js): paste, Blueprint (Retain), Identity & Access,
    // else no secret and the server's REGISTRY_AUTH_FILE.
    const secretToUse = scanCredential.secret;
    const payload = secretToUse ? { pullSecret: secretToUse } : {};
    try {
      const data = await apiFetch("/api/operators/scan", { method: "POST", body: JSON.stringify(payload) });
      setJobs(data.jobs || {});
      rememberScanJobs(data.jobs);
      setLoadingCatalogs(false);
    } catch (err) {
      setScanError("Operator scan failed. Check pull secret and try again.");
      setLoadingCatalogs(false);
    }
  };

  const prefetchCatalogs = async () => {
    setPrefetching(true);
    setScanError("");
    try {
      const data = await apiFetch("/api/operators/prefetch", { method: "POST" });
      setJobs(data.jobs || {});
      rememberScanJobs(data.jobs);
    } catch (err) {
      setScanError("Operator prefetch failed. Check registry auth and try again.");
    } finally {
      setPrefetching(false);
    }
  };

  /**
   * One or more catalog scan jobs answered 404: they are gone for good.
   *
   * Drop every reference that could cause it to be requested again — the local
   * `jobs` map the poller iterates, and the persisted `operators.scanJobs` the
   * seeding effect re-reads on mount — and mark the operator results stale so
   * the existing banner explains why the catalog tables are not current.
   *
   * What is deliberately KEPT is `operators.expiredScans`: a purely
   * informational "this catalog's scan expired, at this time" record. It
   * carries no job id, precisely so that nothing downstream can turn it back
   * into a request. This mirrors RunOcMirrorStep's
   * `updateMirrorWorkflow({ lastRunJobId: null })`.
   */
  const forgetGoneScanJobs = (catalogIds) => {
    if (!catalogIds.length) return;
    setJobs((prev) => {
      if (!catalogIds.some((catalogId) => catalogId in prev)) return prev;
      const next = { ...prev };
      for (const catalogId of catalogIds) delete next[catalogId];
      return next;
    });
    setState((prev) => {
      const prevOperators = prev.operators || {};
      const nextScanJobs = { ...(prevOperators.scanJobs || {}) };
      const nextExpired = { ...(prevOperators.expiredScans || {}) };
      const expiredAt = new Date().toISOString();
      for (const catalogId of catalogIds) {
        delete nextScanJobs[catalogId];
        nextExpired[catalogId] = { expiredAt };
      }
      return {
        ...prev,
        operators: { ...prevOperators, scanJobs: nextScanJobs, expiredScans: nextExpired, stale: true }
      };
    });
  };

  /**
   * Scan jobs the server recorded for a different catalog minor than the one now selected (v2.4.0 U5c-0). They
   * are not this minor's scan, so they are dropped from the polled and the persisted ids without being shown or
   * applied, and without an "expired" record: the job may well still exist, it is simply not relevant here.
   * A change of minor through the UI already clears `scanJobs` (buildInvalidatedOperatorState); this covers ids
   * that reach the step any other way.
   */
  const forgetOtherMinorScanJobs = (catalogIds) => {
    if (!catalogIds.length) return;
    setJobs((prev) => {
      const next = { ...prev };
      for (const catalogId of catalogIds) delete next[catalogId];
      return next;
    });
    setState((prev) => {
      const prevOperators = prev.operators || {};
      const nextScanJobs = { ...(prevOperators.scanJobs || {}) };
      for (const catalogId of catalogIds) delete nextScanJobs[catalogId];
      return { ...prev, operators: { ...prevOperators, scanJobs: nextScanJobs } };
    });
  };

  useEffect(() => {
    // A job id already proved terminal in this mount is never requested again,
    // even if `jobs` has not re-rendered yet. The clear below is applied once
    // per request round rather than per job precisely so that a mid-round
    // re-render cannot re-arm polling for the jobs that have not answered yet.
    const ids = Object.values(jobs).filter((id) => !clearedJobIdsRef.current.has(id));
    if (!ids.length) return;
    let cancelled = false;
    let prevPolledStatuses = {};
    // Jobs that answered 404. A missing job is TERMINAL — it will not come
    // back — so it must stop counting against "all done". Without this the
    // catch below swallowed the 404, no status was recorded, `allDone` could
    // never become true, and the loop re-armed every 4 seconds until the
    // 150-iteration cap ten minutes later. A human saw exactly that as a wall
    // of `404 Job not found` in the browser console.
    const goneIds = new Set();
    let pollCount = 0;
    let retryTimer = null;
    const MAX_POLLS = 150; // 150 * 4s = 10 minutes max polling time
    const startTime = Date.now();
    const MAX_DURATION_MS = 10 * 60 * 1000; // 10 minutes

    const poll = async () => {
      // An already-scheduled tick must not fire after unmount. `cancelled` was
      // only consulted around the state writers, so the request round itself
      // still went out and a full set of /api/jobs/<id> calls was issued by a
      // component that no longer exists.
      if (cancelled) return;
      pollCount++;
      const elapsed = Date.now() - startTime;

      // Safety: stop polling after max iterations or time
      if (pollCount > MAX_POLLS || elapsed > MAX_DURATION_MS) {
        if (process.env.NODE_ENV !== "production") {
          console.warn(`[AirgapArchitect] Catalog scan polling stopped: max ${pollCount > MAX_POLLS ? 'iterations' : 'duration'} reached`);
        }
        return;
      }

      const nextStatuses = {};
      /** Catalogs whose job answered 404 during THIS round. */
      const goneCatalogIds = [];
      /** Catalogs whose job belongs to another catalog minor (see forgetOtherMinorScanJobs). */
      const otherMinorCatalogIds = [];
      for (const id of ids) {
        try {
          const job = await apiFetch(`/api/jobs/${id}`);
          const catalogId = Object.entries(jobs).find(([, jobId]) => jobId === id)?.[0];
          const recordedMinor = jobCatalogMinor(job);
          if (recordedMinor && version && recordedMinor !== version) {
            goneIds.add(id); // settled as far as this page is concerned
            clearedJobIdsRef.current.add(id);
            if (catalogId) otherMinorCatalogIds.push(catalogId);
            continue;
          }
          if (catalogId) {
            nextStatuses[catalogId] = job;

            // Log status transitions
            const prev = prevPolledStatuses[catalogId];
            if (prev?.status !== job.status && process.env.NODE_ENV !== "production") {
              if (typeof window !== "undefined" && window.console?.info) {
                window.console.info(`[AirgapArchitect] Job status changed`, {
                  catalogId,
                  jobId: id,
                  from: prev?.status || "unknown",
                  to: job.status,
                  progress: job.progress
                });
              }
            }
          }
          if (job.status === "completed" || job.status === "failed") {
            const data = await apiFetch(`/api/operators/status?version=${version}`);
            if (!cancelled) {
              setState((prev) => {
                const nextCatalogs = normalizeCatalogs(data);
                // RECONCILE HERE TOO. This writer used to assign catalogs and
                // nothing else, so operator metadata was only ever re-derived by
                // the mount-time effect. A user who imported a run and THEN
                // scanned got populated catalog tables beside selections still
                // reading "Default channel: unknown", with those operators
                // missing from imageset-config.yaml — recoverable only by
                // removing and re-picking each one. reconcileOperatorsForMinor
                // returns null when there is nothing to do, so calling it on
                // every catalog write is safe.
                const reconciled = reconcileOperatorsForMinor(prev.operators, nextCatalogs, version);
                return {
                  ...prev,
                  operators: {
                    ...prev.operators,
                    ...(reconciled || {}),
                    catalogs: nextCatalogs,
                    version
                  }
                };
              });
            }
          }
        } catch (err) {
          if (isJobGone(err)) {
            // Terminal. Record it so `allDone` can settle, and surface it on
            // the matching catalog row rather than leaving the UI claiming a
            // scan is still in flight.
            goneIds.add(id);
            // `goneIds` is a local of THIS effect run, so it dies on unmount.
            // Without also dropping the id from component state AND from the
            // persisted `operators.scanJobs`, the seeding effect re-read it on
            // the next mount and the whole round of 404s started again — which
            // is exactly what a human saw on every return to this step. Same
            // remedy RunOcMirrorStep already applies to
            // `mirrorWorkflow.lastRunJobId`.
            clearedJobIdsRef.current.add(id);
            const catalogId = Object.entries(jobs).find(([, jobId]) => jobId === id)?.[0];
            if (catalogId) {
              // `missing` distinguishes this from a scan that ran and failed: the row says the job is gone and
              // why, instead of "failed • 0%" with no reason (F-1). Status stays "failed" for everything else
              // that already treats a gone job as final and as needing attention.
              nextStatuses[catalogId] = { id, status: "failed", missing: true, error: MISSING_JOB_REASON };
              goneCatalogIds.push(catalogId);
            }
          }
          // Anything else is transient; the next tick retries.
        }
      }

      // One clear for the whole round: see the note on `ids` above.
      forgetGoneScanJobs(goneCatalogIds);
      forgetOtherMinorScanJobs(otherMinorCatalogIds);

      // Update previous statuses for next poll
      prevPolledStatuses = { ...nextStatuses };
      if (!cancelled) {
        setJobStatuses(nextStatuses);
      }
      const allDone = allJobsSettled(
        ids,
        (jobId) => Object.values(nextStatuses).find((item) => item?.id === jobId)?.status,
        goneIds
      );
      const anyFailed = Object.values(nextStatuses).some((item) => item?.status === "failed");
      // A round with no status of this minor's own (every job belonged to another minor) proves nothing.
      if (allDone && !anyFailed && Object.keys(nextStatuses).length > 0) {
        setState((prev) => ({
          ...prev,
          credentials: { ...prev.credentials, redHatPullSecretConfigured: true }
        }));
        if (pullSecretInput) setPullSecretInput("");
      }

      // Stop polling if all jobs are done or cancelled
      if (!cancelled && !allDone) {
        retryTimer = setTimeout(poll, 4000);
      }
    };
    poll();
    return () => {
      cancelled = true;
      // The handle was never captured, so cleanup could not cancel an armed
      // tick. Compare RunOcMirrorStep, which uses setInterval/clearInterval.
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
    };
  }, [jobs, version]);

  const selectOperator = (op) => {
    setState((prev) => {
      const prevSelected = prev.operators?.selected || [];
      const existing = prevSelected.find((item) => item.id === op.id);
      if (existing) {
        const nextSelected = prevSelected.map((item) =>
          item.id === op.id ? ensureSources(item, "manual") : item
        );
        return { ...prev, operators: { ...prev.operators, selected: nextSelected, version } };
      }
      const images = catalogImages(version);
      const next = [...prevSelected, { ...op, catalogImage: images[op.catalog], sources: ["manual"] }];
      return { ...prev, operators: { ...prev.operators, selected: next, version } };
    });
  };

  const removeOperator = (id) => {
    setState((prev) => {
      const prevSelected = prev.operators?.selected || [];
      const removedOp = prevSelected.find((op) => op.id === id);
      const next = prevSelected.filter((op) => op.id !== id);
      const scenarioAdded = { ...(prev.operators?.scenarioAdded || {}) };
      const scenarioStates = { ...(prev.operators?.scenarios || {}) };

      // Check if this operator was added by any scenarios
      const operatorScenarios = Object.keys(scenarioAdded[id] || {});
      operatorScenarios.forEach((scenarioId) => {
        // Find the scenario definition
        const scenarioDef = scenarios.find((s) => s.id === scenarioId);
        if (!scenarioDef) return;

        // Get version-aware or static picks
        const picks = resolveScenarioPicks(scenarioDef, version);
        if (!picks) return;
        const allPickNames = Object.values(picks).flat().map((name) => name.toLowerCase());

        // Check if ALL operators from this scenario are still selected
        const allOperatorsStillSelected = allPickNames.every((name) =>
          next.some((op) => op.name?.toLowerCase() === name)
        );

        // If not all operators are selected, deselect the scenario
        if (!allOperatorsStillSelected) {
          delete scenarioStates[scenarioId];
        }
      });

      // Clean up scenarioAdded tracking for this operator
      delete scenarioAdded[id];

      // Add removed operator to catalogs if not already present (e.g., operator from imported run with no cached catalog data)
      let updatedCatalogs = prev.operators?.catalogs ? { ...prev.operators.catalogs } : {};
      if (removedOp) {
        const catalogId = removedOp.catalog; // 'redhat', 'certified', or 'community'
        if (catalogId && updatedCatalogs[catalogId]) {
          const catalogList = Array.isArray(updatedCatalogs[catalogId])
            ? updatedCatalogs[catalogId]
            : (updatedCatalogs[catalogId]?.results || []);
          const exists = catalogList.some((op) => op.id === id);
          if (!exists) {
            // Add to catalog so it appears in available operators
            const updatedList = [...catalogList, removedOp];
            updatedCatalogs[catalogId] = Array.isArray(updatedCatalogs[catalogId])
              ? updatedList
              : { ...updatedCatalogs[catalogId], results: updatedList };
          }
        } else if (catalogId) {
          // Catalog doesn't exist at all, create it
          updatedCatalogs[catalogId] = [removedOp];
        }
      }

      return {
        ...prev,
        operators: {
          ...prev.operators,
          selected: next,
          scenarios: scenarioStates,
          scenarioAdded,
          catalogs: updatedCatalogs,
          version
        }
      };
    });
  };

  const clearAllSelections = () => {
    setState((prev) => {
      return {
        ...prev,
        operators: {
          ...prev.operators,
          selected: [],
          scenarios: {},
          pendingScenarios: {},
          scenarioAdded: {},
          version
        }
      };
    });
  };

  const warnVersionChange = state.operators?.version && state.operators?.version !== version;
  const keepCurrent = () => {
    updateState({ operators: { ...state.operators, version } });
  };
  const restartScans = () => {
    updateState({ operators: { ...state.operators, catalogs: { redhat: [], certified: [], community: [] }, selected: [], version } });
    startScan().catch(() => {});
  };

  return (
    <div className="step">
      <div className="step-header">
        <div className="step-header-main">
          <h2>Operator Catalog Strategy</h2>
          <p className="subtle">Select Day 2 operators to mirror into the disconnected registry.</p>
        </div>
      </div>

      <div className="step-body">
        {needsReview ? (
          <Banner variant="warning">
            Version or upstream selections changed. Operator selections and scan results may be stale.
            <div className="actions">
              <Button variant="secondary" onClick={() => updateState({ reviewFlags: { ...state.reviewFlags, operators: false } })}>
                Re-evaluate this page
              </Button>
            </div>
          </Banner>
        ) : null}
        {!canScan ? (
          <Banner variant="warning">Operator discovery is disabled until you confirm versions in Release Management.</Banner>
        ) : null}
        {!hasCredentialSource && !discoveryAlreadyRunningOrDone ? (
          <Banner variant="info">Operator discovery disabled; provide registry.redhat.io credentials to populate catalogs.</Banner>
        ) : null}
        {hasResults && unreconciledSelections.length > 0 ? (
          <Banner variant="warning">
            {unreconciledSelections.length} previously selected{" "}
            {unreconciledSelections.length === 1 ? "operator is" : "operators are"} not available in the
            OpenShift {version} catalogs and {unreconciledSelections.length === 1 ? "has" : "have"} not been
            re-selected: {unreconciledSelections.map((op) => op.displayName || op.name).join(", ")}.
            They are excluded from the generated ImageSet configuration until resolved.
          </Banner>
        ) : null}
        {warnVersionChange ? (
          <Banner variant="warning">
            Version changed after scans started. Re-run scans to align catalogs with {version}.
            <div className="actions">
              <Button variant="secondary" onClick={keepCurrent}>Keep Current Selection</Button>
              <Button variant="secondary" onClick={restartScans}>Restart Scans</Button>
            </div>
          </Banner>
        ) : null}
        {showStaleWarning ? (
          <Banner variant="warning">
            Existing operator scan results are marked stale. Re-scan to ensure results match this version.
          </Banner>
        ) : null}
        <div className="sticky-panel">
          <CollapsibleSection title="Operator Catalog Selection" defaultCollapsed={true}>
            <OptionRow
              title="Enable Operator Discovery"
              description="Use pull secret and scan to populate operator catalogs from Red Hat."
            >
              <Switch
                checked={discoveryEnabled}
                onChange={(checked) => setDiscoveryEnabled(checked)}
                aria-label="Enable Operator Discovery"
              />
            </OptionRow>
            {!discoveryEnabled ? (
              <Banner variant="info">Operator discovery is disabled. Enable it above to scan and select operators.</Banner>
            ) : (
              <CollapsibleSection title="Discovery options" defaultCollapsed={discoveryAlreadyRunningOrDone && (hasCredentialSource || hasResults)} wrapInCard={false}>
                    <div className="credentials-field-constrained">
                      <SecretInput
                        value={pullSecretInput}
                        onChange={setPullSecretInput}
                        label="Red Hat pull secret (optional)"
                        labelEmphasis="Red Hat pull secret (optional)"
                        hint={`Red Hat pull secret for scanning Operator catalogs (optional).

**What is this:**
Authentication credentials for pulling Operator catalog metadata from Red Hat registries (registry.redhat.io and quay.io) when you click "Scan" below.

**When needed:**
**Optional** - only required if you want to populate Operator catalogs by scanning Red Hat registries:
• No other scan credential is available (see "Pull secret sources" below)
• You want fresh operator catalog metadata from Red Hat
• You're using the "Scan" feature to discover available operators

**When NOT needed:**
• The backend has a registry auth file (\`REGISTRY_AUTH_FILE\`) configured
• You retained a pull secret from the Blueprint tab, or entered one on Identity & Access
• You're manually uploading catalog files
• You're not using operators in your installation

**Pull secret sources:**

The scan uses the first of these that is available. The line above the Scan button names the one the next scan will use.

**1. Paste for this scan only:**
Paste a fresh pull secret just for this operator scan. It's not stored or exported.

**2. Retained from Blueprint:**
If you provided a pull secret on the Blueprint tab and ticked "Retain pull secret for use on subsequent pages", it's carried forward here.

**3. Identity & Access:**
The installation pull secret entered on the Identity & Access tab.

**4. Server registry auth file:**
If none of the above is set and the backend has \`REGISTRY_AUTH_FILE\` configured, the scan sends no pull secret and the server uses that file.

A pull secret mounted on the server (\`PULL_SECRET_FILE\`, the "mounted pull secret" Blueprint mentions) is a different file: Run oc-mirror can use it, but catalog scans do not.

**Where to get it:**
Download from OpenShift Cluster Manager at console.redhat.com:
1. Log in with your Red Hat account
2. Navigate to OpenShift → Downloads
3. Click "Download pull secret" or "Copy pull secret"

**How it's used:**
• Authenticates to registry.redhat.io and quay.io when clicking "Scan"
• Retrieves latest Operator catalog index images
• Extracts operator bundle metadata for selection
• **Not stored** - used only for this scan, not persisted or exported

**Format:**
Standard Red Hat pull secret JSON:
\`\`\`json
{
  "auths": {
    "cloud.openshift.com": {"auth": "...", "email": "..."},
    "quay.io": {"auth": "...", "email": "..."},
    "registry.redhat.io": {"auth": "...", "email": "..."}
  }
}
\`\`\`

**Fast mode:**
Enable "Fast mode" below to use cached catalog data from previous scans instead of fetching fresh data (skips pull secret requirement if cache exists).

**Important:**
• Requires active Red Hat subscription or trial
• This is separate from the install-config pull secret (Identity & Access tab)
• Only used for catalog scanning, not for cluster installation`}
                        getPullSecretUrl="https://console.redhat.com/openshift/downloads#tool-pull-secret"
                        placeholder="Paste Red Hat pull secret JSON"
                        rows={4}
                        aria-label="Red Hat pull secret JSON for operator discovery"
                      />
                    </div>
                    <OptionRow
                      title="Fast mode"
                      description="Use cached catalogs when available"
                      note={fastMode && cachedAt ? `Using cached catalogs from ${new Date(cachedAt).toLocaleString()}.` : null}
                      style={{ marginTop: "1rem" }}
                    >
                      <Switch
                        checked={fastMode}
                        onChange={(checked) => updateState({ operators: { ...state.operators, fastMode: checked } })}
                        aria-label="Fast mode"
                      />
                    </OptionRow>
                    {scanError ? <Banner variant="warning">{scanError}</Banner> : null}
                    <p className="note subtle" data-testid="install-scan-credential-source" style={{ marginBottom: 4 }}>
                      {INSTALL_SCAN_CREDENTIAL_TEXT[scanCredential.source]}
                      {scanCredential.source === "none" && mountedSecretAvailable ? ` ${MOUNTED_NOT_USED_FOR_SCANS}` : ""}
                    </p>
                    <p className="note subtle" style={{ marginTop: 0 }}>
                      Scanning reads the Red Hat, Certified and Community catalogs{version ? ` for OpenShift ${version}` : ""} and usually takes 5–10 minutes.
                    </p>
                    <div className="actions">
                      <Button variant="primary" onClick={startScan} disabled={!scanEnabled || scanRunning}>
                        {loadingCatalogs || scanRunning ? "Scanning…" : hasResults ? "Rescan catalogs" : "Scan catalogs"}
                      </Button>
                      <Button variant="secondary" onClick={prefetchCatalogs} disabled={!authAvailable || prefetching || scanRunning}>
                        {prefetching ? "Prefetching…" : "Prefetch catalogs"}
                      </Button>
                    </div>
              </CollapsibleSection>
            )}
          </CollapsibleSection>

          <CollapsibleSection title="Scan Status" defaultCollapsed={!shouldExpandScanStatus}>
              <div className="scan-status-list">
                {["redhat", "certified", "community"].map((catalogId) => {
                  const status = jobStatuses[catalogId];
                  // The job is gone from the server: reported now (404 this visit) or recorded earlier (expiredScans,
                  // which carries no job id), unless a newer job for this catalog is being tracked (F-1).
                  const isMissing = Boolean(status?.missing) ||
                    (!status && !jobs[catalogId] && Boolean(state.operators?.expiredScans?.[catalogId]));
                  const isFailed = status?.status === "failed" && !isMissing;
                  const isStale = isFailed && status?.message?.includes("Server restarted");
                  const failedOutput = isFailed && !isStale ? status?.output : "";
                  const failedLine = isMissing
                    ? `${status?.error || MISSING_JOB_REASON} Scan again to refresh this catalog.`
                    : isStale
                    ? "Scan was interrupted by a server or page reload. Use Prefetch catalogs to run again."
                    : isFailed
                      ? (status?.message || "") + (failedOutput ? ` — ${failedOutput}` : "")
                      : (status?.message || "");
                  const progressPercent =
                    status?.status === "completed"
                      ? 100
                      : (displayProgress[catalogId] ?? status?.progress ?? 0);
                  const createdAt = status?.created_at ?? status?.createdAt;
                  const elapsedMin = typeof createdAt === "number" && (status?.status === "running" || status?.status === "queued")
                    ? Math.floor((Date.now() - createdAt) / 60_000)
                    : null;
                  const elapsedLabel = elapsedMin != null && elapsedMin >= 1
                    ? ` (started ${elapsedMin} min ago)`
                    : "";
                  return (
                    <div key={catalogId} className="scan-status-card">
                      <div className="scan-status-card-main">
                        <strong>{catalogId === "redhat" ? "Red Hat" : catalogId === "certified" ? "Certified" : "Community"}</strong>
                        <span className="subtle scan-status-progress">
                          {/* A percentage only where it means something: no "failed • 0%" (F-1). */}
                          {isMissing
                            ? "no longer on the server"
                            : !status
                              ? "Waiting to scan"
                              : status.status === "cancelled" || status.status === "failed"
                                ? status.status
                                : `${status.status} • ${progressPercent}%${elapsedLabel}`}
                        </span>
                      </div>
                      {failedLine ? <div className="subtle scan-status-card-detail">{failedLine}</div> : null}
                    </div>
                  );
                })}
              </div>
          </CollapsibleSection>
        </div>

        <CollapsibleSection title="ImageSet options" defaultCollapsed={false}>
          <OptionRow
            title="Include update graph"
            description="Add graph: true under mirror.platform in ImageSetConfiguration. Required for disconnected clusters to determine upgrade paths via the Cincinnati graph (oc-mirror v2)."
          >
            <Switch
              checked={state.imagesetConfig?.graph !== false}
              onChange={(checked) => updateState({ imagesetConfig: { ...(state.imagesetConfig || {}), graph: checked } })}
              aria-label="Include update graph in ImageSetConfiguration"
            />
          </OptionRow>
          <div style={{ marginTop: 12 }}>
            <FieldLabelWithInfo
              label="Additional images to mirror (optional)"
              hint={`Manually specify additional container images to mirror beyond OpenShift and Operator catalogs.

**What is this:**
A list of container images to include in the mirror operation. Each image is specified by its full registry path and tag.

**When needed:**
**Optional** - only needed if you have custom or third-party images to mirror:
• Internal applications or tools not available in Red Hat catalogs
• Third-party container images required by your workloads
• Custom-built images from your development teams
• Partner applications not available as Operators

**When NOT needed:**
• You're only mirroring OpenShift platform images
• You're only using Red Hat Operator catalog images
• All your workloads use images from Red Hat registries

**Format:**
One image reference per line in the format: \`registry.example.com/repository/image:tag\`

**How it's used:**
Added to the \`mirror.additionalImages\` array in the ImageSetConfiguration YAML. oc-mirror will download these images along with platform and operator images, then push them to your disconnected registry during the mirror operation.

**Example:**
\`\`\`
quay.io/myorg/app:v1.2.3
registry.example.com/tools/monitoring:latest
gcr.io/vendor/database:stable
\`\`\``}
            />
            <textarea
              rows={4}
              style={{ width: "100%", resize: "vertical", fontFamily: "monospace", fontSize: "0.875rem", marginTop: 6 }}
              value={additionalImagesLocal}
              onChange={(e) => setAdditionalImagesLocal(e.target.value)}
              onBlur={(e) => updateState({ imagesetConfig: { ...(state.imagesetConfig || {}), additionalImages: e.target.value } })}
              placeholder={"quay.io/org/app:tag\nregistry.example.com/repo/image:v1.0"}
              aria-label="Additional images to mirror"
            />
          </div>
          <div className="field-control-stack" style={{ marginTop: 12 }}>
            <FieldLabelWithInfo
              label="Archive chunk size — GiB (optional)"
              hint={`Maximum size for each archive file when mirroring to disk for transfer.

**What is this:**
The size limit (in GiB) for individual tar archive files created by oc-mirror when mirroring to disk. When the mirror exceeds this size, oc-mirror splits it into multiple numbered archive files.

**When needed:**
**Optional** - only needed if you need smaller archive files:
• Physical media has size limits (USB drives, portable hard drives)
• File system limits (FAT32 has 4 GiB file limit)
• Network transfer limits
• Easier to manage smaller chunks for sneakernet transfer

**When NOT needed:**
• Default 500 GiB chunks work for your transfer method
• Mirroring directly between registries (not to disk)
• Your transfer media supports files larger than 500 GiB

**Format:**
Positive integer representing GiB (gibibytes). Common values: 100, 200, 500.

**How it's used:**
Sets the top-level \`archiveSize\` field in the ImageSetConfiguration YAML. oc-mirror will split the mirrored content into files named \`mirror_000001.tar\`, \`mirror_000002.tar\`, etc., each up to this size limit.

**Important:**
⚠️ Smaller chunks mean more files to manage during transfer. Balance between file size limits and number of files.

**Example:**
100 — Split into 100 GiB chunks for USB hard drives
200 — Split into 200 GiB chunks for portable storage
(blank) — Use default 500 GiB chunk size`}
            />
            <input
              type="number"
              min={1}
              style={{ maxWidth: 120, marginTop: 6 }}
              value={archiveSizeLocal}
              onChange={(e) => setArchiveSizeLocal(e.target.value)}
              onBlur={(e) => {
                setArchiveSizeTouched(true);
                updateState({ imagesetConfig: { ...(state.imagesetConfig || {}), archiveSize: e.target.value } });
              }}
              placeholder="e.g. 100"
              aria-label="Archive chunk size in GiB"
              className={archiveSizeTouched && archiveSizeError ? "input-error" : ""}
              aria-invalid={archiveSizeTouched && archiveSizeError ? "true" : undefined}
              aria-describedby={archiveSizeTouched && archiveSizeError ? "error-imageset-archive-size" : undefined}
            />
            <div className="field-control-support">
              {archiveSizeTouched && archiveSizeError ? (
                <span id="error-imageset-archive-size" className="field-error" role="alert">{archiveSizeError}</span>
              ) : null}
            </div>
          </div>
        </CollapsibleSection>

        <section className="card">
          <h3 className="card-title">Scenario Quick Picks</h3>
          <p className="card-subtitle">One-click presets for common operator sets.</p>
          <ScenarioQuickPicks
            scenarios={scenarios}
            version={version}
            ready={scenarioReady}
            isActive={(id) => scenarioSelections?.[id]}
            isPending={(id) => pendingScenarioIntent?.[id]}
            onToggle={handleScenarioClick}
          />
        </section>

        <section className="card">
        <div className="selected-operators-header">
          <div className="selected-operators-title">
            <h3>Selected Operators</h3>
            {selected.length > 0 && <span className="operator-count">({selected.length})</span>}
          </div>
          {selected.length > 0 && (
            <Button variant="ghost" onClick={clearAllSelections}>
              Clear selections
            </Button>
          )}
        </div>
        <div
          className="selected-grid-wrapper"
          style={{
            maxHeight: `${Math.min(selectedGridRows, actualRowCount) * 140}px`
          }}
        >
          <div ref={selectedGridRef} className="selected-grid">
            {selected.length === 0 ? <div className="subtle">No operators selected.</div> : null}
            {selected.map((op) => (
              <SelectedOperatorCard key={op.id} op={op} onRemove={removeOperator} />
            ))}
          </div>
        </div>
        {actualRowCount > 2 && (
          <div
            className="selected-grid-resize-handle"
            onMouseDown={startResize}
          >
            <div className="resize-handle-bar"></div>
          </div>
        )}
        </section>

        {selected.length > 0 && (
          <CollapsibleSection
            title="Advanced: Version Constraints (Optional)"
            className="card"
            defaultOpen={false}
          >
            <p className="note">
              Specify minimum and maximum operator versions to mirror. Leave blank to mirror all versions from the default channel.
            </p>
            <OperatorVersionConstraints
              selected={selected}
              onChange={(id, patch) => {
                setState((prev) => ({
                  ...prev,
                  operators: {
                    ...prev.operators,
                    selected: prev.operators.selected.map((item) =>
                      item.id === id ? { ...item, ...patch } : item
                    )
                  }
                }));
              }}
            />
          </CollapsibleSection>
        )}

        <section className="card">
          <OperatorCatalogBrowser
            catalogs={catalogs}
            selectedIds={selectedIds}
            onSelect={selectOperator}
            loading={loadingCatalogs}
            idPrefix="install"
          />
        </section>
      </div>
    </div>
  );
};

export default OperatorsStep;
