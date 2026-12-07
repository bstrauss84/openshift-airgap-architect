/**
 * Job retention and protection policy (v2.4.0 reliability tranche, owner decisions 2026-12-07).
 *
 * One policy for both deletion paths — Install Operations "Clear completed" and the startup / daily retention sweep.
 * A job row is the only copy of an operation's status, metadata (run mode, plan, configuration identity, archive set,
 * incremental cycle) and sanitized log, while Mirroring profiles, transfers, recovery chains and Upgrade plans keep
 * only its id. So a job is PROTECTED, and neither path may delete it, when:
 *
 *   1. persisted state names it: any string anywhere in the saved application state equal to the job's id (profile
 *      history, prepared transfers, received origins, recovery chains, an Upgrade plan's last offline transfer,
 *      Install's displayed scans, and any future field — matching values, not field names, so a new reference is
 *      protected without changing this file);
 *   2. it is an operation record (not a discovery job, see EPHEMERAL_TYPES) whose metadata names a profile or
 *      Upgrade plan that still exists — that profile's or plan's Operations history (retries, transfers, recovery
 *      attempts, stage sequences, offline transfers and receipts);
 *   3. a protected job's own metadata names it (transitively): a transfer's source run, a retry's original, a
 *      sequence's stage runs.
 *
 * A deleted profile or plan does not by itself make its jobs disposable: they stay protected while anything else
 * (another profile's received origin, a kept job) still names them. Nothing here deletes history when a profile or
 * plan is deleted; the jobs simply become eligible for the normal retention rules once nothing needs them.
 *
 * Unknown means keep: unreadable state stops both paths (the caller deletes nothing), a job whose metadata cannot be
 * read is protected, and job types not listed as ephemeral are treated as operation records.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { workflowOfJobMetadata } from "./workflowSlices.js";

/**
 * Discovery and check jobs whose results live elsewhere (catalog cache, operator results, the profile's verified
 * operators, docs links). They are protected only when something names them directly (rule 1 or 3), never merely
 * because their metadata names a live profile — otherwise every scan of a profile would be kept for its lifetime.
 */
export const EPHEMERAL_JOB_TYPES = Object.freeze(new Set(["operator-scan", "operator-prefetch", "operator-verify", "cincinnati-refresh", "docs-update"]));

/** The statuses either path may delete (unchanged from before: completed_with_warnings jobs were never deleted). */
export const DELETABLE_STATUSES = Object.freeze(["completed", "failed", "cancelled"]);

/** Every string value in a JSON value (iterative; state and metadata are plain JSON). */
const stringsOf = (root) => {
  const out = [];
  const stack = [root];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) for (const x of v) stack.push(x);
    else if (v && typeof v === "object") for (const x of Object.values(v)) stack.push(x);
  }
  return out;
};

/**
 * Parses a job row's metadata_json. Empty means no metadata ({}); unparseable means UNKNOWN (null) — such a job is
 * protected rather than guessed about.
 */
export const parseJobMetadata = (raw) => {
  if (raw === null || raw === undefined || raw === "") return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : {};
  } catch {
    return null;
  }
};

/**
 * Which jobs must be kept, and why.
 * @param {object} p
 * @param {object} p.state - the persisted application state (parsed); must be an object
 * @param {Array<{id:string,type:string,status:string,metadata:object|null}>} p.jobs - every job, metadata parsed
 * @returns {Map<string,string>} job id -> reason
 */
export const protectedJobs = ({ state, jobs }) => {
  if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("The saved application state could not be read.");
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const reasons = new Map();
  const queue = [];
  const mark = (id, why) => {
    if (!byId.has(id) || reasons.has(id)) return;
    reasons.set(id, why);
    queue.push(id);
  };
  for (const j of jobs) if (j.metadata === null) mark(j.id, "metadata unreadable");
  for (const s of stringsOf(state)) mark(s, "named by saved state");
  const profiles = state.mirroring?.profiles && typeof state.mirroring.profiles === "object" ? Object.keys(state.mirroring.profiles) : [];
  const plans = Array.isArray(state.upgrade?.plans) ? state.upgrade.plans.map((p) => p?.id).filter((id) => typeof id === "string") : [];
  const live = new Set([...profiles, ...plans]);
  if (live.size) {
    for (const j of jobs) {
      if (reasons.has(j.id) || EPHEMERAL_JOB_TYPES.has(j.type) || !j.metadata) continue;
      if (stringsOf(j.metadata).some((s) => live.has(s))) mark(j.id, "operation of an existing profile or plan");
    }
  }
  while (queue.length) {
    const id = queue.pop();
    const meta = byId.get(id)?.metadata;
    if (meta) for (const s of stringsOf(meta)) mark(s, `named by kept job ${id}`);
  }
  return reasons;
};

const deletable = (j) => DELETABLE_STATUSES.includes(j.status);

/**
 * Install Operations "Clear completed": finished jobs positively identified as Install's (workflow tag "install"),
 * minus protected ones. Untagged (legacy, route scans) and other workflows' jobs are out of scope.
 */
export const planInstallClear = ({ state, jobs }) => {
  const kept = protectedJobs({ state, jobs });
  const finished = jobs.filter(deletable);
  const install = finished.filter((j) => j.metadata && workflowOfJobMetadata(j.metadata) === "install");
  const remove = install.filter((j) => !kept.has(j.id)).map((j) => j.id);
  return { scope: "install", remove, eligible: remove.length, protected: install.length - remove.length, outOfScope: finished.length - install.length };
};

/**
 * The retention sweep: finished, unprotected jobs older than `retentionDays`; then, while more than `maxCount`
 * unprotected jobs remain, the oldest finished unprotected ones. Protected jobs count toward neither limit, so the
 * table may hold more than `maxCount` jobs.
 */
export const planRetention = ({ state, jobs, now = Date.now(), retentionDays = 7, maxCount = 100 }) => {
  const kept = protectedJobs({ state, jobs });
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  const unprotected = jobs.filter((j) => !kept.has(j.id));
  const byAge = unprotected.filter((j) => deletable(j) && Number(j.updated_at) < cutoff).map((j) => j.id);
  const gone = new Set(byAge);
  const remaining = unprotected.filter((j) => !gone.has(j.id));
  const excess = Math.max(0, remaining.length - maxCount);
  const byCount = remaining.filter(deletable).sort((a, b) => Number(a.updated_at) - Number(b.updated_at)).slice(0, excess).map((j) => j.id);
  return { byAge, byCount, protected: kept.size };
};
