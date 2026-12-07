/**
 * OpenShift Airgap Architect - Utilities
 *
 * State management, job tracking, and temporary auth file helpers.
 * All state and job data persisted to SQLite. Pull secrets never persisted to disk.
 *
 * @author Bill Strauss
 *
 * Developed with AI assistance from Claude (Anthropic) and Cursor AI.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { nanoid } from "nanoid";
import { db, dataDir } from "./db.js";
import logger from "./logger.js";
import { trackTempArtifact, untrackTempArtifact } from "./tempArtifacts.js";
import { isTerminalJobStatus } from "./jobStatus.js";
import { planInstallClear, planRetention, parseJobMetadata, DELETABLE_STATUSES } from "./jobRetention.js";
import { recordJobStart, recordJobComplete, recordJobError, stateOperationsTotal } from "./metrics.js";

const now = () => Date.now();

const REDACTED = "[REDACTED]";

/**
 * Best-effort log redaction for auth-bearing output persisted to job history.
 * Keeps non-sensitive logs readable while preventing accidental secret storage.
 */
const redactJobOutputForStorage = (text) => {
  if (typeof text !== "string" || text.length === 0) return text;
  return text
    // Docker/OCI pull-secret auth payloads.
    .replace(/("auth"\s*:\s*")[^"]+(")/gi, `$1${REDACTED}$2`)
    // Common password/token fields in JSON-ish or key-value output.
    .replace(/("?(?:password|passwd|token|access_token|refresh_token|client_secret)"?\s*[:=]\s*")[^"]*(")/gi, `$1${REDACTED}$2`)
    .replace(/((?:password|passwd|token|access_token|refresh_token|client_secret)\s*[:=]\s*)([^\s,;]+)/gi, `$1${REDACTED}`)
    // HTTP Authorization headers.
    .replace(/(Authorization\s*:\s*Bearer\s+)[^\s]+/gi, `$1${REDACTED}`)
    .replace(/(Authorization\s*:\s*Basic\s+)[^\s]+/gi, `$1${REDACTED}`)
    // URLs with embedded credentials.
    .replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^@\s/]+)@/gi, `$1${REDACTED}:${REDACTED}@`);
};

const getCache = (key) => {
  const row = db.prepare("SELECT value, updated_at FROM cache WHERE key = ?").get(key);
  if (!row) return null;
  return { value: JSON.parse(row.value), updatedAt: row.updated_at };
};

const setCache = (key, value) => {
  db.prepare(
    "INSERT INTO cache (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  ).run(key, JSON.stringify(value), now());
};

const createJob = (type, message = "") => {
  const id = nanoid();
  const ts = now();
  db.prepare(
    "INSERT INTO jobs (id, type, status, progress, message, output, created_at, updated_at, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(id, type, "queued", 0, message, null, ts, ts, "");

  if (process.env.NODE_ENV !== "test") {
    logger.info({ tag: "job:create", jobId: id, type, message, status: "queued" }, "Job created");
  }

  return id;
};

const updateJob = (id, patch) => {
  const current = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id);
  if (!current) return null;
  const sanitizedOutput = patch.output !== undefined
    ? redactJobOutputForStorage(String(patch.output ?? ""))
    : current.output;
  const metadataJson =
    patch.metadata_json !== undefined
      ? (typeof patch.metadata_json === "string" ? patch.metadata_json : JSON.stringify(patch.metadata_json))
      : current.metadata_json;
  const updated = {
    status: patch.status ?? current.status,
    progress: patch.progress ?? current.progress,
    message: patch.message ?? current.message,
    output: sanitizedOutput,
    updated_at: now(),
    metadata_json: metadataJson ?? ""
  };
  db.prepare(
    "UPDATE jobs SET status = ?, progress = ?, message = ?, output = ?, updated_at = ?, metadata_json = ? WHERE id = ?"
  ).run(
    updated.status,
    updated.progress,
    updated.message,
    updated.output,
    updated.updated_at,
    updated.metadata_json,
    id
  );

  // Log terminal state transitions (completed, failed, cancelled) and running state
  if (process.env.NODE_ENV !== "test") {
    const statusChanged = updated.status !== current.status;
    const isTerminalState = ["completed", "failed", "cancelled"].includes(updated.status);
    const isRunning = updated.status === "running" && current.status !== "running";

    if (statusChanged && (isTerminalState || isRunning)) {
      const duration = updated.updated_at - current.created_at;
      logger.info({ tag: "job:update", jobId: id, type: current.type, status: updated.status, progress: updated.progress, message: updated.message, duration: isTerminalState ? `${(duration / 1000).toFixed(1)}s` : undefined }, "Job status changed");

      // Record Prometheus metrics
      const jobType = current.type; // e.g., "cincinnati-refresh", "operator-scan", "oc-mirror-run"

      if (isRunning) {
        // Job started running
        recordJobStart(jobType);
      } else if (isTerminalState) {
        // Job completed/failed/cancelled
        const durationSeconds = duration / 1000;
        recordJobComplete(jobType, updated.status, durationSeconds);

        // Record error if job failed
        if (updated.status === "failed") {
          // Try to classify error type from message
          const message = updated.message?.toLowerCase() || "";
          let errorType = "unknown";
          if (message.includes("network") || message.includes("timeout") || message.includes("connection")) {
            errorType = "network";
          } else if (message.includes("auth") || message.includes("unauthorized") || message.includes("forbidden")) {
            errorType = "auth";
          } else if (message.includes("disk") || message.includes("space") || message.includes("storage")) {
            errorType = "storage";
          }
          recordJobError(jobType, errorType);
        }
      }
    }
  }

  return updated;
};

/** Merge object into job metadata_json (for oc-mirror-run). Existing keys preserved if not in patch. */
const updateJobMetadata = (id, patch) => {
  const row = db.prepare("SELECT metadata_json FROM jobs WHERE id = ?").get(id);
  if (!row) return null;
  let meta = {};
  try {
    if (row.metadata_json) meta = JSON.parse(row.metadata_json);
  } catch (err) {
    logger.debug({ err }, "Job metadata JSON parse failed");
  }
  const merged = { ...meta, ...patch };
  const str = JSON.stringify(merged);
  db.prepare("UPDATE jobs SET metadata_json = ?, updated_at = ? WHERE id = ?").run(str, now(), id);
  return merged;
};

const getJob = (id) => db.prepare("SELECT * FROM jobs WHERE id = ?").get(id);

/**
 * Parsed job metadata, or {} when the job has none or it is unreadable.
 *
 * `getJob` returns the raw row, which carries `metadata_json` as a STRING and
 * has no `metadata` property at all. Several call sites in index.js read
 * `getJob(id)?.metadata`, which is therefore always `undefined`:
 *
 *   - the oc-mirror signature smart-retry resolved its config path from it, so
 *     the retry could only ever work when the caller had passed an explicit
 *     `configPath` — i.e. never for a generated ImageSetConfig, whose path is
 *     recorded only in metadata. It logged "Cannot retry: no config path
 *     available" and gave up. The whole feature was inert.
 *   - a retry's duration was computed against `metadata.startedAt`, so it was
 *     always reported as 0 ms.
 *   - two metadata updates spread `...getJob(id)?.metadata` before their patch,
 *     intending a merge and in fact spreading nothing.
 *
 * This reads the same column `updateJobMetadata` already writes and parses, so
 * it introduces no new storage and no new disclosure. What is stored there is
 * credential-stripped at the writer (`sanitizeCredentialFields`); parsing it
 * here must never become a reason to put raw request bodies back.
 */
const getJobMetadata = (id) => {
  const row = db.prepare("SELECT metadata_json FROM jobs WHERE id = ?").get(id);
  if (!row || !row.metadata_json) return {};
  try {
    const parsed = JSON.parse(row.metadata_json);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (err) {
    logger.debug({ err, jobId: id }, "Job metadata JSON parse failed");
    return {};
  }
};

/**
 * Write a job's outcome only if it does not already have one.
 *
 * Opt-in at the writer rather than inside `updateJob`, which must stay able
 * to amend a finished job (progress ticks, message rewrites). Use this
 * wherever a LATE callback could land after the job's fate was already
 * recorded — a child's `error`/`close` arriving after a stop or a shutdown
 * wrote `cancelled`, which otherwise comes back as `failed` because a
 * SIGTERMed child reports `code === null`.
 *
 * Returns the row it wrote, or null when it declined.
 */
const updateJobUnlessTerminal = (id, patch) => {
  const current = getJob(id);
  if (current && isTerminalJobStatus(current.status)) return null;
  return updateJob(id, patch);
};

const listJobs = () => db.prepare("SELECT * FROM jobs ORDER BY created_at DESC").all();

const listJobsByType = (type) => db.prepare("SELECT * FROM jobs WHERE type = ?").all(type);

/** Newest jobs of one workflow (metadata `workflow`), without their output. */
const listWorkflowJobSummaries = (workflow, limit = 200) => db
  .prepare("SELECT id, type, status, message, progress, created_at, updated_at, metadata_json FROM jobs WHERE metadata_json LIKE ? ORDER BY created_at DESC LIMIT ?")
  .all(`%"workflow":${JSON.stringify(String(workflow))}%`, limit);

/**
 * Job deletion goes through ONE retention policy (jobRetention.js, v2.4.0): a job that saved state, an existing
 * profile or plan, or another kept job still needs is never deleted. The state and the job table are read and the
 * rows deleted in one synchronous transaction, so no request can add a reference in between. If the saved state
 * cannot be read, nothing is deleted (`skipped` says why).
 */
const retentionInputs = () => {
  const row = db.prepare("SELECT state_json FROM app_state WHERE id = 'singleton'").get();
  const state = row ? JSON.parse(row.state_json) : {};
  const jobs = db.prepare("SELECT id, type, status, updated_at, metadata_json FROM jobs").all()
    .map((j) => ({ id: j.id, type: j.type, status: j.status, updated_at: j.updated_at, metadata: parseJobMetadata(j.metadata_json) }));
  return { state, jobs };
};
const deleteFinishedJobsById = (ids) => {
  const del = db.prepare(`DELETE FROM jobs WHERE id = ? AND status IN (${DELETABLE_STATUSES.map(() => "?").join(", ")})`);
  let n = 0;
  for (const id of ids) n += del.run(id, ...DELETABLE_STATUSES).changes;
  return n;
};
const unreadable = (err) => ({ skipped: `Nothing was deleted: ${err?.message || "the saved application state could not be read."}` });

/** What Install Operations "Clear completed" would delete now (nothing is deleted). */
const previewInstallClear = () => {
  try {
    const { remove, ...counts } = planInstallClear(retentionInputs());
    return counts;
  } catch (err) {
    return { scope: "install", eligible: 0, protected: 0, outOfScope: 0, ...unreadable(err) };
  }
};

/**
 * Install Operations "Clear completed": deletes only finished, Install-owned, unprotected jobs.
 * Returns { scope, deleted, protected, outOfScope } (and `skipped` when nothing could safely be deleted).
 */
const clearInstallCompletedJobs = db.transaction(() => {
  let plan;
  try { plan = planInstallClear(retentionInputs()); } catch (err) { return { scope: "install", deleted: 0, protected: 0, outOfScope: 0, ...unreadable(err) }; }
  return { scope: "install", deleted: deleteFinishedJobsById(plan.remove), protected: plan.protected, outOfScope: plan.outOfScope };
});

/**
 * Retention sweep (startup and daily). Finished, unprotected jobs older than `retentionDays`, then the oldest
 * finished unprotected jobs while more than `maxCount` unprotected jobs remain. Protected jobs are exempt from both
 * limits (the table may hold more than `maxCount` jobs). Running and queued jobs are never removed.
 *
 * Note on the cutoff: `updated_at` is `INTEGER NOT NULL` (`Date.now()`) and is compared as a number (Tranche 8C fix:
 * an ISO-string cutoff once made every comparison true and deleted the whole history).
 *
 * @param {Object} options
 * @param {number} [options.retentionDays=7]
 * @param {number} [options.maxCount=100]
 * @returns {{deletedByAge:number, deletedByCount:number, totalDeleted:number, protected:number, skipped?:string}}
 */
const cleanupOldJobs = db.transaction((options = {}) => {
  const retentionDays = options.retentionDays ?? 7;
  const maxCount = options.maxCount ?? 100;
  let plan;
  try { plan = planRetention({ ...retentionInputs(), now: Date.now(), retentionDays, maxCount }); } catch (err) {
    return { deletedByAge: 0, deletedByCount: 0, totalDeleted: 0, protected: 0, ...unreadable(err) };
  }
  const deletedByAge = deleteFinishedJobsById(plan.byAge);
  const deletedByCount = deleteFinishedJobsById(plan.byCount);
  return { deletedByAge, deletedByCount, totalDeleted: deletedByAge + deletedByCount, protected: plan.protected };
});

const getJobsCount = () => {
  const row = db.prepare("SELECT COUNT(*) AS count FROM jobs").get();
  return row?.count ?? 0;
};

const markStaleJobs = () => {
  db.prepare("UPDATE jobs SET status = ?, message = ?, updated_at = ? WHERE status = ?")
    .run("failed", "Server restarted; job marked stale.", now(), "running");
};

const getState = () => {
  const row = db.prepare("SELECT state_json FROM app_state WHERE id = 'singleton'").get();
  if (process.env.NODE_ENV !== "test") {
    stateOperationsTotal.inc({ operation: "load" });
  }
  if (!row) return null;
  return JSON.parse(row.state_json);
};

const setState = (state) => {
  db.prepare(
    "INSERT INTO app_state (id, state_json, updated_at) VALUES ('singleton', ?, ?) ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at"
  ).run(JSON.stringify(state), now());
  if (process.env.NODE_ENV !== "test") {
    stateOperationsTotal.inc({ operation: "save" });
  }
};

const ensureTempDir = () => {
  const dir = path.join(dataDir, "tmp");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

/**
 * Where a run's temporary registry auth file is written: memory-backed when
 * possible, so a credential never reaches the persistent data volume.
 *   1. OAA_SECRET_TMPDIR, when set (administrator's choice; must be ours, 0700);
 *   2. /dev/shm/oaa-secrets-<uid>-<hash of DATA_DIR> (tmpfs; unique to this
 *      instance, so the boot sweep never touches another instance's files);
 *   3. DATA_DIR/tmp (persistent) when neither is usable — reported by the
 *      preflight, never silent.
 * A directory is used only when it is a real directory (not a link), owned by
 * this process's user and not accessible to others.
 */
let secretDirCache = null;
const privateDir = (dir) => {
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(dir);
    const uid = typeof process.getuid === "function" ? process.getuid() : null;
    if (!st.isDirectory() || st.isSymbolicLink() || (uid !== null && st.uid !== uid)) return false;
    if ((st.mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
    return true;
  } catch {
    return false;
  }
};
const secretTempLocation = () => {
  if (secretDirCache) return secretDirCache;
  const configured = process.env.OAA_SECRET_TMPDIR;
  const uid = typeof process.getuid === "function" ? process.getuid() : "u";
  const tag = crypto.createHash("sha256").update(path.resolve(dataDir)).digest("hex").slice(0, 12);
  const candidates = [
    ...(configured && path.isAbsolute(configured) ? [{ dir: path.resolve(configured), memoryBacked: null, source: "OAA_SECRET_TMPDIR" }] : []),
    { dir: `/dev/shm/oaa-secrets-${uid}-${tag}`, memoryBacked: true, source: "/dev/shm" }
  ];
  for (const c of candidates) {
    if (privateDir(c.dir)) { secretDirCache = c; return c; }
  }
  secretDirCache = { dir: ensureTempDir(), memoryBacked: false, source: "DATA_DIR/tmp" };
  logger.warn({ tag: "credentials", dir: secretDirCache.dir }, "No memory-backed directory for temporary registry credentials; using DATA_DIR/tmp");
  return secretDirCache;
};
const secretTempDir = () => secretTempLocation().dir;
// Leave no empty private directory behind on a normal exit (files are released by their owners).
process.once("exit", () => {
  if (!secretDirCache || secretDirCache.source === "DATA_DIR/tmp") return;
  try { if (!fs.readdirSync(secretDirCache.dir).length) fs.rmdirSync(secretDirCache.dir); } catch { /* best effort */ }
});

const writeTempAuth = (contents) => {
  const dir = secretTempDir();
  const filePath = path.join(dir, `registry-auth-${nanoid()}.json`);
  fs.writeFileSync(filePath, contents, { mode: 0o600, encoding: "utf8", flag: "wx" });
  // Its owner unlinks it from the child's `close` handler, which a
  // terminating process never reaches, so shutdown needs to know it exists;
  // the boot sweep removes any that survived a crash.
  return trackTempArtifact(filePath, "file", "registry-auth");
};

const mergePullSecrets = (a, b) => {
  const parsedA = JSON.parse(a);
  const parsedB = JSON.parse(b);
  return JSON.stringify({ auths: { ...parsedA.auths, ...parsedB.auths } });
};

const safeUnlink = (filePath) => {
  try {
    fs.unlinkSync(filePath);
    // Gone, so nothing is left for shutdown to clean. Deregistering here is
    // what keeps every existing owner-side cleanup path accurate without
    // touching any of its call sites; it is a no-op for untracked paths.
    untrackTempArtifact(filePath);
  } catch (err) {
    // ENOENT means something else already removed it — also gone.
    if (err?.code === "ENOENT") {
      untrackTempArtifact(filePath);
      return;
    }
    // Any other failure (EACCES, EPERM, EBUSY) means the file is STILL ON
    // DISK. Best-effort cleanup may give up, but tracking must not: a
    // registry pull secret that outlived its owner has to stay registered so
    // shutdown gets another attempt at it.
  }
};

const appendJobOutput = (id, chunk, maxBytes = 500000) => {
  const current = getJob(id);
  if (!current) return null;
  const next = redactJobOutputForStorage(`${current.output || ""}${String(chunk ?? "")}`);
  const trimmed = next.length > maxBytes ? next.slice(next.length - maxBytes) : next;
  return updateJob(id, { output: trimmed });
};

export {
  now,
  getCache,
  setCache,
  createJob,
  updateJob,
  updateJobUnlessTerminal,
  updateJobMetadata,
  getJob,
  getJobMetadata,
  listJobs,
  listJobsByType,
  listWorkflowJobSummaries,
  previewInstallClear,
  clearInstallCompletedJobs,
  cleanupOldJobs,
  getJobsCount,
  markStaleJobs,
  getState,
  setState,
  redactJobOutputForStorage,
  writeTempAuth,
  secretTempDir,
  secretTempLocation,
  mergePullSecrets,
  safeUnlink,
  appendJobOutput
};
