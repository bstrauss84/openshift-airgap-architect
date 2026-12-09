/**
 * OpenShift Airgap Architect - Operations & Background Jobs Step
 *
 * Monitors and manages background jobs (operator scans, oc-mirror runs, Cincinnati
 * refreshes, documentation updates). Displays job status, progress, output logs,
 * and provides job cancellation capabilities.
 *
 * @author Bill Strauss
 *
 * Developed with AI assistance from Claude (Anthropic) and Cursor AI.
 */
import React, { useEffect, useState, useRef } from "react";
import { useApp } from "../store.jsx";
import { apiFetch, API_BASE } from "../api.js";
import { JOB_NO_LONGER_AVAILABLE } from "../shared/operationsLink.js";

const formatJobTime = (createdAt) => {
  if (!createdAt) return "";
  const d = new Date(Number(createdAt));
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
};

const JOB_TYPE_LABELS = {
  "operator-scan": "Operator scan",
  // F-7 (v2.4.0 U5c-4): was shown as the raw type.
  "operator-prefetch": "Operator prefetch",
  "docs-update": "Docs update",
  "oc-mirror-run": "oc-mirror run",
  "cincinnati-refresh": "Cincinnati refresh"
};

const TERMINAL_STATUSES = ["completed", "failed", "cancelled"];

function getOcMirrorMeta(job) {
  if (job?.type !== "oc-mirror-run" || !job?.metadata_json) return null;
  try {
    const raw = job.metadata_json;
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
}

function downloadTextFile(filename, content) {
  const blob = new Blob([String(content || "")], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 60000);
}

function downloadJsonFile(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 60000);
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The real scope of Install's "Clear" (v2.4.0 retention policy): only finished jobs Install started, never a job a
 * saved profile, plan or setting still needs, never Mirroring, Upgrade or unclassified jobs. Counts come from the
 * server's preview of the same policy the deletion uses.
 */
const ClearScope = ({ preview }) => {
  if (!preview) return <p className="modal-copy subtle" role="status">Checking which jobs can be cleared…</p>;
  if (preview.error || preview.skipped) return <p className="modal-copy subtle" role="status">{preview.skipped || `The jobs that can be cleared could not be determined: ${preview.error}`} Nothing will be cleared.</p>;
  return (
    <div className="modal-copy subtle" role="status">
      <p style={{ marginTop: 0 }}>
        {preview.eligible > 0
          ? <>This permanently removes <strong>{plural(preview.eligible, "finished Install job", "finished Install jobs")}</strong> and their logs.</>
          : <>There are no finished Install jobs that can be cleared.</>}
      </p>
      <ul style={{ margin: "0 0 0 1.1rem", padding: 0 }}>
        {preview.protected > 0 ? <li>{plural(preview.protected, "Install job is", "Install jobs are")} kept because a saved profile, plan or setting still needs {preview.protected === 1 ? "it" : "them"}.</li> : null}
        {preview.outOfScope > 0 ? <li>{plural(preview.outOfScope, "finished job", "finished jobs")} from Mirroring, Upgrade or an unknown origin {preview.outOfScope === 1 ? "is" : "are"} never cleared here.</li> : null}
        <li>Running jobs are not affected.</li>
      </ul>
    </div>
  );
};

const OperationsStep = () => {
  const { state, updateState } = useApp();
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const [streamingJob, setStreamingJob] = useState(null);
  const [streamEnded, setStreamEnded] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);
  // v2.4.0: what "Clear" would actually delete, asked of the server when the dialog opens (never the global count).
  const [clearPreview, setClearPreview] = useState(null);
  const logPreRef = useRef(null);
  const eventSourceRef = useRef(null);

  const loadJobs = async () => {
    try {
      const data = await apiFetch("/api/jobs");
      setJobs(data.jobs || []);
    } catch {
      setJobs([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadJobs();
    const interval = setInterval(loadJobs, 10000);
    return () => clearInterval(interval);
  }, []);

  // Arrival from a link ("View job in Operations", Run oc-mirror, a failed refresh; v2.4.0 U5c-4): once the list has
  // loaded, the job is selected, scrolled into view and focused. A job the server no longer has is said to be no
  // longer available instead of selecting nothing. A job not in the list yet (just started) is asked for directly.
  const [arrivalJobId, setArrivalJobId] = useState(null);
  const [focusJobId, setFocusJobId] = useState(null);
  const [unavailableJobId, setUnavailableJobId] = useState(null);
  const unavailableRef = useRef(null);
  useEffect(() => {
    const jobId = state?.ui?.highlightJobId;
    if (!jobId) return;
    setArrivalJobId(jobId);
    setUnavailableJobId(null);
    updateState({ ui: { ...state.ui, highlightJobId: undefined } });
  }, [state?.ui?.highlightJobId]); // eslint-disable-line react-hooks/exhaustive-deps

  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  useEffect(() => {
    if (!arrivalJobId || loading) return;
    const jobId = arrivalJobId;
    setArrivalJobId(null);
    const select = () => { setSelectedJobId(jobId); setFocusJobId(jobId); };
    if (jobs.some((j) => j.id === jobId)) { select(); return; }
    apiFetch(`/api/jobs/${jobId}`)
      .then(() => { if (mountedRef.current) { select(); loadJobs(); } })
      .catch((err) => {
        if (!mountedRef.current) return;
        if (err?.status === 404) setUnavailableJobId(jobId);
        else select(); // not proven gone: keep the link's selection, as before
      });
  }, [arrivalJobId, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!focusJobId) return;
    const el = typeof document !== "undefined" ? document.getElementById(`operations-job-${focusJobId}`) : null;
    if (!el) return;
    el.scrollIntoView?.({ block: "nearest" });
    el.focus?.({ preventScroll: true });
    setFocusJobId(null);
  }, [focusJobId, jobs]);

  useEffect(() => {
    if (unavailableJobId) unavailableRef.current?.focus?.();
  }, [unavailableJobId]);

  // When a job is selected, fetch its latest snapshot immediately so logs show without waiting for SSE
  useEffect(() => {
    if (!selectedJobId) {
      setStreamingJob(null);
      setStreamEnded(false);
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      return;
    }
    setStreamEnded(false);
    let cancelled = false;
    apiFetch(`/api/jobs/${selectedJobId}`)
      .then((job) => {
        if (!cancelled) setStreamingJob(job);
      })
      .catch(() => {});
    const es = new EventSource(`${API_BASE}/api/jobs/${selectedJobId}/stream`);
    eventSourceRef.current = es;
    const MAX_OUTPUT_SIZE = 1024 * 1024; // 1MB max display (safety against memory exhaustion)
    es.addEventListener("update", (event) => {
      try {
        const payload = JSON.parse(event.data);
        // Truncate output if too large (prevents browser memory issues with massive logs)
        if (payload.output && payload.output.length > MAX_OUTPUT_SIZE) {
          const truncated = payload.output.slice(0, MAX_OUTPUT_SIZE);
          const remaining = payload.output.length - MAX_OUTPUT_SIZE;
          payload.output = truncated + `\n\n[... output truncated, ${remaining} bytes not shown for performance ...]`;
        }
        setStreamingJob(payload);
      } catch {}
    });
    es.addEventListener("done", (event) => {
      try {
        const payload = JSON.parse(event.data);
        // Truncate output if too large
        if (payload.output && payload.output.length > MAX_OUTPUT_SIZE) {
          const truncated = payload.output.slice(0, MAX_OUTPUT_SIZE);
          const remaining = payload.output.length - MAX_OUTPUT_SIZE;
          payload.output = truncated + `\n\n[... output truncated, ${remaining} bytes not shown for performance ...]`;
        }
        setStreamingJob(payload);
      } catch {}
      setStreamEnded(true);
      es.close();
    });
    es.onerror = () => {
      setStreamEnded(true);
      es.close();
    };
    return () => {
      cancelled = true;
      es.close();
      eventSourceRef.current = null;
    };
  }, [selectedJobId]);

  useEffect(() => {
    const el = logPreRef.current;
    if (el && streamingJob?.output) el.scrollTop = el.scrollHeight;
  }, [streamingJob?.output]);

  const stopJob = async (jobId) => {
    try {
      await apiFetch(`/api/jobs/${jobId}/stop`, { method: "POST" });
      loadJobs();
      if (selectedJobId === jobId) setStreamingJob((prev) => (prev ? { ...prev, status: "cancelled" } : null));
    } catch (err) {
      console.error(err);
    }
  };

  const canStop = (job) => job.type === "oc-mirror-run" && job.status === "running";

  const downloadJobLogs = (job) => {
    if (!job || !job.output || job.output.trim().length === 0) {
      alert("No logs available to download for this job.");
      return;
    }

    // Create filename: jobType_YYYY-MM-DD_HH-MM-SS.txt
    const timestamp = job.created_at
      ? new Date(Number(job.created_at)).toISOString()
          .replace(/:/g, '-')
          .replace(/\..+/, '')
          .replace('T', '_')
      : new Date().toISOString()
          .replace(/:/g, '-')
          .replace(/\..+/, '')
          .replace('T', '_');

    const jobTypeLabel = JOB_TYPE_LABELS[job.type] || job.type;
    const sanitizedType = jobTypeLabel.replace(/\s+/g, '-').toLowerCase();
    const filename = `${sanitizedType}_${timestamp}.txt`;

    downloadTextFile(filename, job.output);
  };

  const completedCount = jobs.filter((j) => TERMINAL_STATUSES.includes(j.status)).length;

  const openClearConfirm = async () => {
    setClearPreview(null);
    setShowClearConfirm(true);
    try {
      setClearPreview(await apiFetch("/api/jobs/clear-preview"));
    } catch (err) {
      setClearPreview({ error: String(err?.message || err) });
    }
  };

  const clearCompletedJobs = async () => {
    setClearing(true);
    try {
      await apiFetch("/api/jobs?completed=true", { method: "DELETE" });
      setShowClearConfirm(false);
      setClearPreview(null);
      await loadJobs();
      if (selectedJobId && TERMINAL_STATUSES.includes(jobs.find((j) => j.id === selectedJobId)?.status)) {
        setSelectedJobId(null);
        setStreamingJob(null);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setClearing(false);
    }
  };

  const exportOperationsData = async () => {
    try {
      const data = await apiFetch("/api/jobs");
      const payload = {
        exportedAt: new Date().toISOString(),
        jobCount: (data.jobs || []).length,
        jobs: (data.jobs || []).map((j) => ({
          id: j.id,
          type: j.type,
          status: j.status,
          message: j.message,
          created_at: j.created_at,
          updated_at: j.updated_at,
          output: j.output || ""
        }))
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `operations-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      window.setTimeout(() => {
        URL.revokeObjectURL(url);
        a.remove();
      }, 60000);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="step-body">
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Operations</h2>
          <div className="card-subtitle">
            All background jobs: operator scans, docs link updates, and oc-mirror runs. View logs and stop when safe.
          </div>
          {!loading && jobs.length > 0 ? (
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "8px" }}>
              <button type="button" className="ghost" onClick={exportOperationsData}>
                Export operations data
              </button>
              {completedCount > 0 ? (
                <button type="button" className="ghost" onClick={openClearConfirm}>
                  Clear finished Install jobs…
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="card-body">
          {unavailableJobId ? (
            <div className="note operations-job-unavailable" role="status" tabIndex={-1} ref={unavailableRef}>
              <strong>{JOB_NO_LONGER_AVAILABLE}.</strong> The server no longer has this job; it may have been cleared. The jobs it still has are listed below.
            </div>
          ) : null}
          {loading ? (
            <div className="loading">Loading operations…</div>
          ) : jobs.length === 0 ? (
            <div className="note">No operations yet. Run an operator scan, update docs links, or run oc-mirror from their respective steps.</div>
          ) : (
            <div className="list">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  id={`operations-job-${job.id}`}
                  tabIndex={-1}
                  role="group"
                  aria-label={`${JOB_TYPE_LABELS[job.type] || job.type}, ${job.status}${job.created_at ? `, ${formatJobTime(job.created_at)}` : ""}`}
                  className={`card ${selectedJobId === job.id ? "active" : ""}`}
                  style={{ marginBottom: "12px" }}
                >
                  <div className="card-header" style={{ flexDirection: "row", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                    <span className="badge">{JOB_TYPE_LABELS[job.type] || job.type}</span>
                    <span className="badge" style={{ backgroundColor: job.status === "running" ? "#0ea5e9" : job.status === "completed" ? "#22c55e" : job.status === "failed" ? "#dc2626" : "#6b7280", color: "#fff" }}>
                      {job.status}
                    </span>
                    {getOcMirrorMeta(job)?.mode ? (
                      <span className="subtle">{getOcMirrorMeta(job).mode}</span>
                    ) : null}
                    <span className="subtle">{job.created_at ? formatJobTime(job.created_at) : ""}</span>
                    {job.message ? <span className="subtle">{job.message}</span> : null}
                    <div style={{ marginLeft: "auto", display: "flex", gap: "8px" }}>
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => setSelectedJobId(selectedJobId === job.id ? null : job.id)}
                      >
                        {selectedJobId === job.id ? "Hide logs" : "View logs"}
                      </button>
                      {job.output && job.output.trim().length > 0 ? (
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => downloadJobLogs(job)}
                          title="Download logs as text file"
                        >
                          💾 Download
                        </button>
                      ) : null}
                      {canStop(job) ? (
                        <button type="button" className="danger" onClick={() => stopJob(job.id)}>
                          Stop
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {selectedJobId === job.id ? (
                    <div className="card-body" style={{ paddingTop: 0 }}>
                      {job.type === "oc-mirror-run" && (() => {
                        const meta = getOcMirrorMeta(streamingJob || job);
                        if (!meta) return null;
                        return (
                          <div className="oc-mirror-job-summary" style={{ marginBottom: "12px", padding: "10px", background: "var(--card-bg-subtle)", borderRadius: "6px", fontSize: "0.9rem" }}>
                            <strong>oc-mirror run</strong>
                            <dl className="summary-dl" style={{ marginTop: "6px", marginBottom: 0 }}>
                              <dt>Mode</dt><dd>{meta.mode}</dd>
                              {meta.exitCode != null ? <><dt>Exit code</dt><dd>{meta.exitCode}</dd></> : null}
                              {meta.archiveDir ? <><dt>Archive dir</dt><dd><code style={{ fontSize: "0.85em" }}>{meta.archiveDir}</code></dd></> : null}
                              {meta.workspaceDir ? <><dt>Workspace dir</dt><dd><code style={{ fontSize: "0.85em" }}>{meta.workspaceDir}</code></dd></> : null}
                              {meta.cacheDir ? <><dt>Cache dir</dt><dd><code style={{ fontSize: "0.85em" }}>{meta.cacheDir}</code></dd></> : null}
                              {meta.registryUrl ? <><dt>Registry</dt><dd><code style={{ fontSize: "0.85em" }}>{meta.registryUrl}</code></dd></> : null}
                              {meta.clusterResourcesPath ? <><dt>Cluster-resources</dt><dd><code style={{ fontSize: "0.85em" }}>{meta.clusterResourcesPath}</code></dd></> : null}
                              {meta.dryRunMappingPath ? <><dt>Dry-run mapping</dt><dd><code style={{ fontSize: "0.85em" }}>{meta.dryRunMappingPath}</code></dd></> : null}
                              {meta.dryRunMissingPath ? <><dt>Dry-run missing</dt><dd><code style={{ fontSize: "0.85em" }}>{meta.dryRunMissingPath}</code></dd></> : null}
                              {meta.startedAt && meta.finishedAt ? <><dt>Elapsed</dt><dd>{Math.round((meta.finishedAt - meta.startedAt) / 1000)}s</dd></> : null}
                              {meta.fullCommand ? <><dt>Command</dt><dd><code style={{ fontSize: "0.82em", wordBreak: "break-all" }}>{meta.fullCommand}</code></dd></> : null}
                            </dl>
                          </div>
                        );
                      })()}
                      {streamEnded && (streamingJob?.output || job.output) ? (
                        <p className="note subtle" style={{ marginBottom: "6px", fontSize: "0.85rem" }}>Live stream ended. Log content below is final.</p>
                      ) : null}
                      <pre ref={logPreRef} className="preview log-stream" style={{ maxHeight: "320px", overflow: "auto" }}>
                        {(streamingJob && streamingJob.output) || job.output || "No logs yet."}
                      </pre>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {showClearConfirm ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="clear-jobs-title">
          <div className="modal">
            <h3 id="clear-jobs-title">Clear finished Install jobs?</h3>
            <ClearScope preview={clearPreview} />
            <div className="actions" style={{ marginTop: "1rem" }}>
              <button type="button" className="ghost" onClick={() => { setShowClearConfirm(false); setClearPreview(null); }} disabled={clearing}>
                Cancel
              </button>
              <button type="button" className="primary" onClick={clearCompletedJobs} disabled={clearing || !(clearPreview?.eligible > 0)}>
                {clearing ? "Clearing…" : clearPreview?.eligible > 0 ? `Clear ${clearPreview.eligible} job${clearPreview.eligible !== 1 ? "s" : ""}` : "Clear"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default OperationsStep;
