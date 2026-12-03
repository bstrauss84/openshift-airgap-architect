/**
 * OpenShift Airgap Architect - Upgrade › 3 Mirror & export (v2.3.0 minimalist redesign).
 *
 * Exactly two choices on the connected side (M01): "Make an offline transfer" (mirror to disk, then one
 * folder to carry) or "Copy directly to registry" (mirror to mirror). Loading carried content into the
 * registry (disk to mirror) is an arrival action on a received plan, not a third choice here.
 * Run history and options open in a dialog (M04), so the page shows status, output and the next action.
 *
 * Gets each stage's content into the disconnected registry, with Mirroring's own engine:
 *  - ONE setup card: method, mirror registry, catalog-tag choice and the plan's credentials
 *    (memory only, this tab, this plan — D-2). Nothing else on this page asks for them again.
 *  - A stage table: what each stage holds, where it stands (content only), and its actions.
 *  - "Mirror this stage…" = one oc-mirror job; "Mirror all N stages…" = N jobs, one after another,
 *    each after its own server preflight, stopping at the first failure. Both use the same
 *    reviewed confirmation. Neither updates or contacts the cluster.
 *  - Stage details embed Mirroring's run panel (preflight, options, log, prepare transfer,
 *    received transfers) in managed mode; "Open in Mirroring" offers the full workspace with a
 *    way straight back to this plan and stage.
 *
 * Mirror to mirror never replaces an existing catalog tag silently (owner refinement 4): the
 * confirmation lists every catalog tag that exists (or could not be checked) and each needs its
 * own acknowledgement; the server checks again at start. Placing content in a registry does not
 * activate it in any cluster.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Button from "../components/Button.jsx";
import Banner from "../components/Banner.jsx";
import Modal from "../components/Modal.jsx";
import Switch from "../components/Switch.jsx";
import OptionRow from "../components/OptionRow.jsx";
import FieldLabelWithInfo from "../components/FieldLabelWithInfo.jsx";
import MirroringRunPanel from "../mirroring/MirroringRunPanel.jsx";
import SourceCredentialField from "../mirroring/SourceCredentialField.jsx";
import DestinationCredentialsField from "../mirroring/DestinationCredentialsField.jsx";
import { ReceiveTransferForm } from "../mirroring/HighSideControls.jsx";
import { useSourceCredential, useDestinationCredential } from "../mirroring/sourceCredentialSession.js";
import { useJobWatch } from "../mirroring/useJobWatch.js";
import { fetchMirroring, stopJob } from "../mirroring/mirroringApi.js";
import { normalizeRegistryReference } from "../../../shared/registryReference.js";
import { SEQ_REGISTRY_HINT, SEQ_SOURCE_HINT } from "./upgradeCopy.js";
import { previewSequence, startSequence, destinationCheck, saveMirrorSettings } from "./upgradeApi.js";
import { StageProgress, contentStateText, stageReadinessSig } from "./stageStatus.jsx";
import ReadinessTab from "./ReadinessTab.jsx";
import SideBadge from "./SideBadge.jsx";
import { StorageSummary } from "../mirroring/MirroringRunPanel.jsx";
import TransferFilesBox, { fmtBytes } from "../mirroring/TransferFilesBox.jsx";
import { PrepareOfflineTransfer } from "./OfflineTransfer.jsx";
import { OC_MIRROR_CLI_LIMITS, isWithinCliLimit } from "../../../shared/ocMirrorCliLimits.js";

export const METHODS = [
  ["mirrorToDisk", "Make an offline transfer", "Most sites", "Download each stage here, carry one folder across the air gap, load it into the registry there."],
  ["mirrorToMirror", "Copy directly to registry", "Only if this machine reaches both", "Copy each stage straight into your mirror registry. Nothing to carry."],
  ["diskToMirror", "Load into registry", "Disconnected side", "Load the received stages into your mirror registry."]
];

export { fmtBytes };
const when = (ms) => (ms ? new Date(ms).toLocaleString() : "");

/**
 * QA only (owner QA correction 2026-12-01). Shown only when the server reports that the oc-mirror in use — or the one
 * that made a run or a received archive — is the isolated QA STAND-IN (its own reported version). That binary
 * downloads nothing, so the archives hold no container images; production binaries never trigger it.
 */
/** Owner item 1: the approved example placeholder, and a shorter one where the field is narrower than the example. */
export const REGISTRY_PLACEHOLDER = "e.g. registry.example.com:8443/ocp";
export const REGISTRY_PLACEHOLDER_NARROW = "e.g. registry.example.com";
const NARROW_QUERY = "(max-width: 600px)";
function useNarrowViewport() {
  const mq = () => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(NARROW_QUERY) : null);
  const [narrow, setNarrow] = useState(() => Boolean(mq()?.matches));
  useEffect(() => {
    const m = mq();
    if (!m) return undefined;
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);
  return narrow;
}

export const SIMULATED_MIRROR_TEXT = "SIMULATED MIRROR — Test archives only; no container images were downloaded.";
export function SimulatedMirrorNote({ compact = false }) {
  return (
    <p className={`upgrade-simulated-mirror${compact ? " is-compact" : ""}`} role="note">
      <strong>SIMULATED MIRROR</strong> — Test archives only; no container images were downloaded.
    </p>
  );
}

/**
 * Where a stage's files are, and what to do with them next (owner item 8) — on the stage row, not
 * behind Details: the archive folder, what to carry, how to check it on arrival, and a stale-content
 * warning when the stage changed after it was mirrored.
 */
export function StageFiles({ plan, view, profile, onOpenRun, onProfileChanged, method, simulatedNote = true }) {
  const out = view.output;
  const cc = view.content?.state === "content-changed" ? view.content.contentChanged : null;
  const t = out?.transfer;
  const m = out?.mirrored;
  const lacks = cc?.change?.notMirrored || [];
  const simulated = Boolean(out?.simulated || view.receivedSimulated);
  return (
    <div className="upgrade-stage-files">
      {simulatedNote && simulated && (t || m || view.receivedSimulated) ? <SimulatedMirrorNote compact /> : null}
      {cc ? (
        <div className="note warning" role="status">
          <strong>This stage changed after it was mirrored{cc.mirroredAt ? ` (${when(cc.mirroredAt)})` : ""}.</strong>{" "}
          {lacks.length ? <>The existing archive does not contain {lacks.length} operator{lacks.length === 1 ? "" : "s"} selected now ({lacks.slice(0, 6).join(", ")}{lacks.length > 6 ? `, and ${lacks.length - 6} more` : ""}). </> : cc.change?.graphChanged ? null : "Its existing content no longer matches the stage. "}
          {cc.change?.graphChanged === "added" ? "This stage now carries the update-graph image for the OpenShift Update Service; the existing archive does not. " : cc.change?.graphChanged === "removed" ? "The update-graph image moved to another stage; this archive still carries it. " : null}
          {cc.archiveDir ? <>Old archive: <code>{cc.archiveDir}</code>. </> : null}Mirror this stage again before carrying it across; the old files are kept until you remove them.
        </div>
      ) : null}
      {plan.kind === "received" && t && !cc ? (
        <TransferFilesBox dir={t.dir} archives={t.archives} preparedAt={t.preparedAt} badge={<SideBadge side="carry" />}
          warning={t.offlineReady === false ? "Not offline-ready: oc-mirror could not pin every catalog to a digest. Prefer mirroring this stage again." : null}
          next={<>Next: load it into your registry.</>} />
      ) : (t || m) && !cc ? (
        <p className="upgrade-stage-output subtle">
          {m ? <>Mirrored to disk{m.finishedAt ? ` on ${when(m.finishedAt)}` : ""} · {m.files.length} file(s), {fmtBytes(m.files.reduce((n, f) => n + (f.bytes || 0), 0))} · <code>{m.dir}</code></> : <>Transfer prepared · <code>{t.dir}</code></>}
          {t?.offlineReady === false ? <span className="upgrade-badge" data-state="WARNING">not offline-ready: a catalog is not pinned to a digest</span> : null}
          {onOpenRun ? <> <Button variant="tertiary" className="mini" onClick={onOpenRun}>Files and history</Button></> : null}
        </p>
      ) : null}
      {!out && !cc && profile && method === "mirrorToDisk" && plan.kind !== "received" ? (
        <details className="upgrade-storage-where">
          <summary>Where this stage&apos;s archives will be written{profile?.paths?.archivePath ? <> — <code>{profile.paths.archivePath}/</code> <span className="subtle">(this stage only; each run in its own sub-folder)</span></> : null}</summary>
          <StorageSummary profile={profile} idPrefix={`upgrade-storage-${plan.id}-${view.id}`} onProfileChanged={onProfileChanged} />
        </details>
      ) : null}
    </div>
  );
}
const METHOD_NAME = Object.fromEntries(METHODS.map(([k, l]) => [k, l]));
const JOB_STATE = { pending: "waiting", running: "running", "mirrored-to-disk": "✓ mirrored to disk", "registry-verified": "✓ in the registry, verified", "preflight-blocked": "✕ preflight blocked", refused: "✕ refused", failed: "✕ failed", stopped: "■ stopped", "not-run": "not run", "registry-unverified": "✕ not verified in the registry" };

const BLANK_OPTS = { parallelImages: "", parallelLayers: "", retryTimes: "", imageTimeout: "" };
const OPT_FIELDS = [["parallelImages", "Parallel images", `${OC_MIRROR_CLI_LIMITS.parallelImages.min}–${OC_MIRROR_CLI_LIMITS.parallelImages.max}`], ["parallelLayers", "Parallel layers", `${OC_MIRROR_CLI_LIMITS.parallelLayers.min}–${OC_MIRROR_CLI_LIMITS.parallelLayers.max}`], ["retryTimes", "Retries per image", "0–10"], ["imageTimeout", "Image timeout", "e.g. 10m"]];
/** Run options as typed → { errors, advanced } (blank = oc-mirror's default). Validated again on the server. */
export const validateRunOptions = (opts) => {
  const errors = [];
  const advanced = {};
  for (const k of ["parallelImages", "parallelLayers"]) {
    if (opts[k] === "" || opts[k] == null) continue;
    const n = Number(opts[k]);
    if (!isWithinCliLimit(k, n)) errors.push(`${k === "parallelImages" ? "Parallel images" : "Parallel layers"}: a whole number from ${OC_MIRROR_CLI_LIMITS[k].min} to ${OC_MIRROR_CLI_LIMITS[k].max}.`); else advanced[k] = n;
  }
  if (opts.retryTimes !== "" && opts.retryTimes != null) { const n = Number(opts.retryTimes); if (!Number.isInteger(n) || n < 0 || n > 10) errors.push("Retries: a whole number from 0 to 10."); else advanced.retryTimes = n; }
  if (opts.imageTimeout !== "" && opts.imageTimeout != null) { if (!/^\d{1,4}(s|m|h)$/.test(String(opts.imageTimeout).trim())) errors.push("Image timeout: a duration such as 10m, 600s or 1h."); else advanced.imageTimeout = String(opts.imageTimeout).trim(); }
  return { errors, advanced };
};
function RunOptionFields({ opts, onChange, idPrefix }) {
  return (
    <div className="upgrade-run-options-grid">
      {OPT_FIELDS.map(([k, label, ph]) => (
        <label key={k} className="upgrade-run-option" htmlFor={`${idPrefix}-${k}`}>
          <span>{label}</span>
          <input id={`${idPrefix}-${k}`} type="text" inputMode={k === "imageTimeout" ? "text" : "numeric"} value={opts[k]} placeholder={ph} onChange={(e) => onChange({ ...opts, [k]: e.target.value })} />
        </label>
      ))}
    </div>
  );
}

/** The reviewed confirmation for one or several stage jobs (replaces the old "Running work that will be stopped" dialog). */
export function MirrorJobsDialog({ plan, review, sourceReady, destReady, destAnonymous, busy, error, onCancel, onConfirm }) {
  const [acks, setAcks] = useState({});
  const [showPaths, setShowPaths] = useState(false);
  const [opts, setOpts] = useState(BLANK_OPTS);
  // M03: optional per-stage overrides, merged over the options above for that stage only.
  const [stageOpts, setStageOpts] = useState({});
  useEffect(() => { setAcks({}); setShowPaths(false); setOpts(BLANK_OPTS); setStageOpts({}); }, [review?.preview?.token]);
  const { errors: globalErrors, advanced } = validateRunOptions(opts);
  const stageChecks = Object.entries(stageOpts).map(([id, o]) => ({ id, ...validateRunOptions(o) }));
  const optErrors = [...globalErrors, ...stageChecks.flatMap((c) => c.errors.map((e) => `Stage ${c.id.slice(1)}: ${e}`))];
  const stageAdvanced = Object.fromEntries(stageChecks.filter((c) => Object.keys(c.advanced).length).map((c) => [c.id, c.advanced]));
  if (!review) return null;
  const { preview, catalogs = [] } = review;
  const m2m = preview.mode === "mirrorToMirror";
  const n = preview.stages.length;
  const replaceable = catalogs.filter((c) => c.exists !== false);
  const allAcked = replaceable.every((c) => acks[c.destination]);
  const problems = preview.stages.filter((s) => s.problem);
  const verb = m2m ? "mirror-to-mirror" : "mirror-to-disk";
  const title = `${m2m ? "Mirror" : "Mirror"} ${n === 1 ? `stage ${preview.stages[0].stageId.slice(1)}` : `${n} stages`} ${m2m ? "to the registry" : "to disk"}?`;
  return (
    <Modal isOpen onClose={onCancel} ariaLabelledBy={`upgrade-jobs-${plan.id}`} className="modal upgrade-jobs-dialog">
      <h3 id={`upgrade-jobs-${plan.id}`}>{title}</h3>
      {plan.simulatedMirror ? <SimulatedMirrorNote /> : null}
      {error ? <Banner variant="error">{error}</Banner> : null}
      {problems.length ? <Banner variant="error">{problems.map((p) => `Stage ${p.stageId.slice(1)}: ${p.problem}`).join(" ")}</Banner> : null}
      <h4>{n === 1 ? "Job that will run" : "Jobs that will run (one after another)"}</h4>
      <ol className="upgrade-jobs-list">
        {preview.stages.map((s) => (
          <li key={s.stageId}>
            <strong>{s.release}</strong> · platform{s.operators ? ` + ${s.operators} operator${s.operators === 1 ? "" : "s"} (catalog ${s.catalogMinor})` : ""}
          </li>
        ))}
      </ol>
      <h4>Where the output goes</h4>
      {m2m ? (
        <p className="modal-copy">{[...new Set(preview.stages.map((s) => s.destination).filter(Boolean))].map((d) => <code key={d}>{d}</code>)}</p>
      ) : (
        <p className="modal-copy">One archive folder per stage, on this server. <Button variant="secondary" className="mini" aria-expanded={showPaths} onClick={() => setShowPaths((v) => !v)}>{showPaths ? "Hide paths" : "Show paths"}</Button></p>
      )}
      {!m2m && showPaths ? <ul className="upgrade-paths">{preview.stages.map((s) => <li key={s.stageId}>Stage {s.stageId.slice(1)}: <code>{s.destination}</code></li>)}</ul> : null}
      {!m2m ? <p className="modal-copy subtle">Another disk? Before a stage&apos;s first run, choose its location under <em>Where this stage&apos;s archives will be written</em> on the stage row (any folder the server can write; in a container, a mounted volume).</p> : null}
      <h4>What each job mirrors</h4>
      <p className="modal-copy">Each stage&apos;s own ImageSetConfiguration, structure-checked against the oc-mirror v2 schema — the file <em>Show YAML</em> displays for that stage.</p>
      {m2m && replaceable.length ? (
        <div className="upgrade-overwrite">
          <h4>Catalog tags that would be replaced</h4>
          <p className="modal-copy">oc-mirror replaces a catalog tag&apos;s content with this stage&apos;s selection. Clusters whose CatalogSource polls one of these tags may see the change. Acknowledge each one, or cancel and turn on “Write catalogs under a plan-specific tag”.</p>
          <ul className="upgrade-check-list">
            {replaceable.map((c) => (
              <li key={c.destination}>
                <label className="toggle-row">
                  <input type="checkbox" checked={Boolean(acks[c.destination])} onChange={(e) => setAcks((a) => ({ ...a, [c.destination]: e.target.checked }))} />
                  <span><code>{c.destination}</code> — {c.exists === true ? "already in the registry; it will be replaced" : "could not be checked (treated as existing)"}{c.problem ? ` (${c.problem})` : ""}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <h4>Before each job starts: preflight</h4>
      <p className="modal-copy">Architect checks, right before each job: the oc-mirror tool, free space where the {m2m ? "workspace" : "archives"} go, the Red Hat pull secret{m2m ? ", and that your registry answers and is trusted" : ""}. If a check fails, that job does not start and nothing is downloaded{n > 1 ? "; later stages are not started either" : ""}. The reason is shown on the stage.</p>
      <details className="upgrade-run-options">
        <summary>Run options for {n === 1 ? "this job" : "these jobs"} (advanced, optional)</summary>
        <p className="subtle">Leave blank to use oc-mirror&apos;s defaults (parallel images {OC_MIRROR_CLI_LIMITS.parallelImages.default}, parallel layers {OC_MIRROR_CLI_LIMITS.parallelLayers.default}). Slow or unreliable links: fewer parallel downloads and more retries.</p>
        <p className="upgrade-run-options-scope"><strong>{n === 1 ? "For this job" : `For all ${n} jobs`}</strong></p>
        <RunOptionFields opts={opts} onChange={setOpts} idPrefix={`upgrade-runopt-${plan.id}-all`} />
        {n > 1 ? (
          <div className="upgrade-stage-overrides">
            <p className="upgrade-run-options-scope"><strong>Different options for one stage</strong> <span className="subtle">(optional; replaces the values above for that stage only)</span></p>
            {Object.keys(stageOpts).map((id) => (
              <div key={id} className="upgrade-stage-override">
                <p>Stage {id.slice(1)} · {preview.stages.find((x) => x.stageId === id)?.release} <Button variant="tertiary" className="mini" onClick={() => setStageOpts((m) => { const c = { ...m }; delete c[id]; return c; })}>Remove override</Button></p>
                <RunOptionFields opts={stageOpts[id]} onChange={(o) => setStageOpts((m) => ({ ...m, [id]: o }))} idPrefix={`upgrade-runopt-${plan.id}-${id}`} />
              </div>
            ))}
            {preview.stages.some((x) => !stageOpts[x.stageId]) ? (
              <label className="upgrade-stage-override-add">
                <span className="sr-only">Add an override for a stage</span>
                <select value="" aria-label="Add an override for a stage" onChange={(e) => { if (e.target.value) setStageOpts((m) => ({ ...m, [e.target.value]: { ...BLANK_OPTS } })); }}>
                  <option value="">Add an override for a stage…</option>
                  {preview.stages.filter((x) => !stageOpts[x.stageId]).map((x) => <option key={x.stageId} value={x.stageId}>Stage {x.stageId.slice(1)} · {x.release}</option>)}
                </select>
              </label>
            ) : null}
          </div>
        ) : null}
        {optErrors.length ? <p className="field-error" role="alert">{optErrors.join(" ")}</p> : null}
      </details>
      <h4>Credentials used</h4>
      <ul className="modal-copy">
        <li>Red Hat pull secret: {sourceReady ? "entered for this plan" : "not entered — the preflight will stop the first job"}. Held in server memory for these jobs only; never saved.</li>
        {m2m ? <li>Registry credentials: {destReady ? (destAnonymous ? "anonymous access (your choice)" : "entered for this plan") : "not entered — the preflight will stop the first job"}.</li> : null}
      </ul>
      <h4>If a job fails</h4>
      <p className="modal-copy">{n === 1 ? "Nothing else is started. Its log stays in Operations." : "The remaining jobs do not start. Finished stages keep their output."} Each job&apos;s preflight runs right before it.</p>
      <h4>What will not happen</h4>
      <p className="modal-copy">Your cluster is not updated or contacted. {m2m ? "Content placed in the registry is not activated in any cluster. " : ""}Other plans and Mirroring profiles are not changed.</p>
      <div className="actions">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button variant="primary" disabled={busy || problems.length > 0 || !allAcked || optErrors.length > 0} onClick={() => onConfirm(replaceable.map((c) => c.destination), Object.keys(advanced).length ? advanced : null, Object.keys(stageAdvanced).length ? stageAdvanced : null)}>
          {busy ? "Starting…" : `Start ${n} ${verb} job${n === 1 ? "" : "s"}`}
        </Button>
      </div>
    </Modal>
  );
}

export default function MirrorTab({ plan, highSide, onPlanChanged, credentialKey, onShowOperation = null, onOpenStageInMirroring = null, initialStageId = null, onGoToStep = null, onProfilesSeen = null }) {
  const [profiles, setProfiles] = useState({});
  // Report every loaded or saved stage profile to the shell (live YAML preview), without re-running loads.
  const seenRef = useRef(onProfilesSeen);
  seenRef.current = onProfilesSeen;
  const [error, setError] = useState("");
  const [registryDraft, setRegistryDraft] = useState(plan.mirror?.registryUrl || "");
  const narrowViewport = useNarrowViewport();
  const [registryError, setRegistryError] = useState("");
  const [details, setDetails] = useState(initialStageId);
  const [review, setReview] = useState(null);
  const [reviewError, setReviewError] = useState("");
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const received = plan.kind === "received";
  // Connected side: two choices only. An older plan saved with "Disk to mirror" shows as an offline transfer.
  const stored = plan.mirror?.method || (received || highSide ? "diskToMirror" : "mirrorToDisk");
  // A received plan is on the disconnected side: its only job here is loading into the registry (E2E 2026-11-20:
  // it kept the connected plan's "offline transfer" method, so the card said "Connected side" and the load dialog
  // said the method was unavailable).
  const method = received ? "diskToMirror" : stored === "diskToMirror" ? "mirrorToDisk" : stored;
  const sourceCred = useSourceCredential(credentialKey, "run");
  const destCred = useDestinationCredential(credentialKey);
  const { job } = useJobWatch(jobId, { onSettled: () => { onPlanChanged(null); loadProfiles(); } });
  const meta = job?.metadata_json ? JSON.parse(job.metadata_json) : null;
  const running = Boolean(job && ["queued", "running"].includes(job.status));

  const loadProfiles = useCallback(async () => {
    try {
      const m = await fetchMirroring();
      setProfiles(Object.fromEntries((m.profiles || []).map((p) => [p.id, p])));
      seenRef.current?.(m.profiles || []);
    } catch (err) {
      setError(`Could not load the stage profiles: ${String(err.message || err)}`);
    }
  }, []);
  useEffect(() => { loadProfiles(); }, [loadProfiles, plan.stages.length, plan.updatedAt, stageReadinessSig(plan)]);
  useEffect(() => { setRegistryDraft(plan.mirror?.registryUrl || ""); }, [plan.mirror?.registryUrl]);
  useEffect(() => { if (initialStageId) setDetails(initialStageId); }, [initialStageId]);

  const saveSettings = async (body) => {
    setError("");
    try {
      const r = await saveMirrorSettings(plan.id, body);
      onPlanChanged(r.plan);
      loadProfiles();
      return true;
    } catch (err) {
      if (err.payload?.code === "REGISTRY_REFERENCE_INVALID") setRegistryError(String(err.message || err));
      else setError(String(err.message || err));
      return false;
    }
  };
  const commitRegistry = async () => {
    const v = registryDraft.trim();
    if ((v || null) === (plan.mirror?.registryUrl || null)) { setRegistryError(""); return; }
    if (v) {
      const r = normalizeRegistryReference(v);
      if (!r.ok) { setRegistryError(r.reason); return; }
    }
    setRegistryError("");
    await saveSettings({ registryUrl: v || null });
  };

  const views = plan.stageViews || [];
  const canRunAll = !received && !plan.stagesStale && (method === "mirrorToDisk" || method === "mirrorToMirror") && views.length > 0;
  const needsRegistry = method !== "mirrorToDisk";
  const notReady = views.filter((v) => v.configBlockers?.length || !v.linkedProfileId);
  // QA stand-in archives (simulated): which stages have them, and whether the stages differ.
  const simStages = views.map((v) => Boolean(v.output?.simulated || v.receivedSimulated));
  const withFiles = views.map((v, i) => [Boolean(v.output || v.receivedSimulated), simStages[i]]).filter(([has]) => has).map(([, sim]) => sim);
  const simMixed = withFiles.some(Boolean) && !withFiles.every(Boolean);

  const openReview = async (stageIds = null) => {
    setReviewError("");
    setError("");
    try {
      const scope = { mode: method, ...(stageIds ? { stageIds } : {}) };
      const preview = await previewSequence(plan.id, scope);
      let catalogs = [];
      if (method === "mirrorToMirror") {
        const check = await destinationCheck(plan.id, { ...scope, ...destCred.body });
        catalogs = check.catalogs || [];
      }
      setReview({ scope, preview, catalogs });
    } catch (err) {
      setError(String(err.message || err));
    }
  };
  const start = async (acknowledgedOverwrites, advanced = null, stageAdvanced = null) => {
    setBusy(true);
    setReviewError("");
    try {
      const r = await startSequence(plan.id, {
        ...review.scope,
        ...sourceCred.body,
        ...(method === "mirrorToMirror" ? destCred.body : {}),
        previewToken: review.preview.token,
        ...(acknowledgedOverwrites.length ? { acknowledgedOverwrites } : {}),
        ...(advanced ? { advanced } : {}),
        ...(stageAdvanced ? { stageAdvanced } : {})
      });
      setJobId(r.jobId);
      setReview(null);
    } catch (err) {
      if (err.payload?.code === "CATALOG_OVERWRITE_NOT_ACKNOWLEDGED" && err.payload.catalogs) setReview((rv) => ({ ...rv, catalogs: err.payload.catalogs }));
      setReviewError(String(err.message || err));
    } finally {
      setBusy(false);
    }
  };

  const detailView = views.find((v) => v.id === details) || null;
  const detailProfile = detailView?.linkedProfileId ? profiles[detailView.linkedProfileId] : null;
  const managed = useMemo(() => ({
    method,
    credentialKey,
    // P0 (owner QA final delta): the plan's Mirror registry is the stage's destination unless the stage has its own.
    registryUrl: plan.mirror?.registryUrl || "",
    settingsHint: received
      ? "The registry and its credentials come from “Load into your registry” on Receive & update (this plan’s settings)."
      : `${METHOD_NAME[method]}, the registry and the credentials come from the Mirror & export page (this plan’s settings).`
  }), [method, credentialKey, received, plan.mirror?.registryUrl]);

  if (!plan.path) {
    return (
      <section className="card">
        <h3>Mirror &amp; transfer</h3>
        <p className="subtle">Compute the route and prepare the stages first.</p>
        {onGoToStep ? <div className="actions"><Button variant="primary" onClick={() => onGoToStep("route")}>Go to Route</Button></div> : null}
      </section>
    );
  }

  return (
    <div className="upgrade-mirror">
      {error ? <Banner variant="error">{error}</Banner> : null}
      {!received ? <ReadinessTab part="mirror" plan={plan} onPlanChanged={onPlanChanged} credentialKey={credentialKey} onGoToStep={onGoToStep} /> : null}
      <section className="card" aria-labelledby={`upgrade-setup-${plan.id}`}>
        <div className="upgrade-card-head">
          <h3 id={`upgrade-setup-${plan.id}`}>{received ? "Load into your registry" : "How will the content reach the disconnected registry?"}</h3>
          <SideBadge side={method === "diskToMirror" ? "disconnected" : "connected"} />
        </div>
        {received ? null : <div className="upgrade-method-cards" role="radiogroup" aria-label="How the content reaches the disconnected registry">
          {METHODS.filter(([k]) => (received ? k === "diskToMirror" : k !== "diskToMirror")).map(([k, label, side, desc]) => (
            <button key={k} type="button" role="radio" aria-checked={method === k} className={`select-card upgrade-method-card${method === k ? " selected" : ""}`} disabled={running} onClick={() => method !== k && saveSettings({ method: k })}>
              <span className="card-title">{label}</span>
              <span className="mirroring-profile-meta">{side}</span>
              <span className="subtle">{desc}</span>
              {method === k ? <span className="select-card-check" aria-hidden="true">✓ Selected</span> : null}
            </button>
          ))}
        </div>}
        <div className="field-grid upgrade-fields">
          <div className="field-control-stack upgrade-registry-field">
            <FieldLabelWithInfo label="Mirror registry" hint={SEQ_REGISTRY_HINT}>
              <input id={`upgrade-registry-${plan.id}`} type="text" autoComplete="off" spellCheck={false} value={registryDraft} placeholder={narrowViewport ? REGISTRY_PLACEHOLDER_NARROW : REGISTRY_PLACEHOLDER}
                className={`upgrade-registry-input${registryError ? " input-error" : ""}`} aria-invalid={registryError ? "true" : undefined} aria-describedby={registryError ? `upgrade-registry-err-${plan.id}` : undefined}
                onChange={(e) => setRegistryDraft(e.target.value)} onBlur={commitRegistry} onKeyDown={(e) => { if (e.key === "Enter") commitRegistry(); }} disabled={running} />
            </FieldLabelWithInfo>
            <div className="field-control-support">
              {registryError ? <span id={`upgrade-registry-err-${plan.id}`} className="field-error" role="alert">{registryError}</span>
                : <span className="field-helper">{narrowViewport && !registryDraft ? <>Example: <code>registry.example.com:8443/ocp</code>. </> : null}Entered once: used by every stage{needsRegistry ? "" : " (when you load them)"}, the update instructions and the OSUS templates. Never put credentials here.</span>}
            </div>
          </div>
        </div>
        {needsRegistry ? (
          <OptionRow title="Write catalogs under a plan-specific tag" description="oc-mirror replaces a catalog tag's content with each stage's selection. A plan-specific tag leaves the tags existing clusters use untouched (the generated CatalogSource then names the new tag).">
            <Switch checked={plan.mirror?.catalogTag === "plan"} disabled={running || received} onChange={(on) => saveSettings({ catalogTag: on ? "plan" : "source" })} aria-label="Write catalogs under a plan-specific tag" />
          </OptionRow>
        ) : null}
        <h4>Credentials <span className="subtle">(this browser tab only — never saved)</span></h4>
        {method !== "diskToMirror" ? (
          <SourceCredentialField profileId={credentialKey} site="run" idPrefix={`upgrade-src-${plan.id}`} hint={SEQ_SOURCE_HINT} />
        ) : <p className="subtle">Disk to mirror pulls nothing from Red Hat registries: no Red Hat pull secret is needed.</p>}
        {needsRegistry ? (
          <div id={`upgrade-dest-${plan.id}`}>
          <DestinationCredentialsField
            idPrefix={`upgrade-dest-${plan.id}`}
            registryUrl={plan.mirror?.registryUrl || registryDraft}
            value={destCred.secret}
            onChange={(v) => destCred.set({ secret: v, anonymous: false })}
            anonymous={destCred.anonymous}
            onAnonymousChange={(on) => destCred.set({ secret: on ? "" : destCred.secret, anonymous: on })}
            onDestinationChange={(v) => { setRegistryDraft(v); }}
            disabled={running}
          />
          </div>
        ) : null}
      </section>

      <section className="card" aria-labelledby={`upgrade-stagetable-${plan.id}`}>
        <div className="upgrade-card-head upgrade-stages-head">
          <h3 id={`upgrade-stagetable-${plan.id}`}>Stages</h3>
          {/* Owner Quick Start P1: the one "Mirror all" action, at the top right; it opens the review dialog. */}
          {canRunAll ? (
            <div className="upgrade-stages-head-actions">
              {notReady.length ? <span className="subtle upgrade-mirror-all-why" id={`upgrade-mirror-all-why-${plan.id}`}>{notReady.length === views.length ? "No stage is ready yet (see each stage)." : `${notReady.length} stage(s) not ready — the review shows why.`}</span> : null}
              {running ? <Button variant="destructive" onClick={() => stopJob(jobId)}>Stop</Button> : null}
              <Button variant="primary" disabled={running || notReady.length === views.length} aria-describedby={notReady.length ? `upgrade-mirror-all-why-${plan.id}` : undefined} onClick={() => openReview(null)}>{running ? "Mirroring…" : `Mirror all ${views.length} stage${views.length === 1 ? "" : "s"} ${method === "mirrorToMirror" ? "to the registry" : "to disk"}…`}</Button>
            </div>
          ) : null}
        </div>
        {/* One note for the card; a stage repeats it only when the stages differ (some real, some simulated). */}
        {plan.simulatedMirror || simStages.some(Boolean) ? <SimulatedMirrorNote /> : null}
        {plan.stagesStale ? (
          <Banner variant="warning">These stages were prepared for a different route, so they cannot be mirrored as this plan&apos;s content. {onGoToStep ? <Button variant="secondary" className="mini" onClick={() => onGoToStep("content")}>Prepare them again on Content</Button> : null}</Banner>
        ) : null}
        {!views.length ? (
          <p className="subtle">No stages yet. Prepare them on the Content step. {onGoToStep ? <Button variant="secondary" className="mini" onClick={() => onGoToStep("content")}>Go to Content</Button> : null}</p>
        ) : (
          <ul className="upgrade-stage-rows">
            {views.map((v) => {
              const [state, text] = contentStateText(v.content?.state);
              const p = v.linkedProfileId ? profiles[v.linkedProfileId] : null;
              return (
                <li key={v.id} className={`upgrade-stage-row${details === v.id ? " open" : ""}`}>
                  <div className="upgrade-stage-row-main">
                    <div className="upgrade-stage-row-title">
                      <strong>Stage {v.id.slice(1)} · {v.release}</strong>
                      <span className="subtle">platform{v.operatorsSelected ? ` + ${v.operatorsSelected} operator${v.operatorsSelected === 1 ? "" : "s"}` : ""}{p?.execution?.registryUrl && needsRegistry && p.execution.registryUrl !== plan.mirror?.registryUrl ? ` · own registry ${p.execution.registryUrl}` : ""}</span>
                    </div>
                    <span className="upgrade-badge" data-state={state}>{text}</span>
                    <div className="upgrade-stage-row-actions">
                      {canRunAll ? <Button variant="secondary" disabled={running} onClick={() => openReview([v.id])}>Mirror this stage…</Button> : null}
                      {received && v.linkedProfileId ? <Button variant="primary" onClick={() => setDetails(v.id)}>Load into registry…</Button> : null}
                      <Button variant="tertiary" aria-haspopup="dialog" onClick={() => setDetails(v.id)}>History &amp; options</Button>
                    </div>
                  </div>
                  <StageProgress view={v} compact />
                  {v.configBlockers?.length && !received ? <p className="note warning" role="status">Not ready to mirror: {v.configBlockers.map((b) => b.message).join(" ")}{v.configBlockers.some((b) => /operator/i.test(b.message)) ? " Choose operators, or choose “OpenShift releases only” on Choose content." : ""} {onGoToStep ? <Button variant="secondary" className="mini" onClick={() => onGoToStep("content")}>Fix on Choose content</Button> : null}</p> : null}
                  <StageFiles plan={plan} view={v} profile={p} method={method} simulatedNote={simMixed} onProfileChanged={(np) => { setProfiles((all) => ({ ...all, [np.id]: np })); seenRef.current?.([np]); onPlanChanged(null); }}
                    onOpenRun={() => setDetails(v.id)} />
                </li>
              );
            })}
          </ul>
        )}
        <div className="actions">
          {running && !canRunAll ? <Button variant="destructive" onClick={() => stopJob(jobId)}>Stop</Button> : null}
          {received ? <Button variant="tertiary" onClick={() => setReceiveOpen(true)}>Receive one stage folder only…</Button> : null}
        </div>
        {received ? <p className="subtle">Load each received stage into your registry, in update order. Each load runs its own preflight first.</p> : null}
        {meta?.stages ? (
          <div role="status" aria-live="polite" className="upgrade-job-status">
            <p><strong>{job.status === "completed" ? "Finished." : running ? "Running." : `${job.status}.`}</strong> {job.message}</p>
            <ol>{meta.stages.map((s) => <li key={s.stageId}>Stage {s.stageId.slice(1)} ({s.release}): {JOB_STATE[s.state] || s.state}{s.detail ? ` — ${s.detail}` : ""}{s.jobId && onShowOperation ? <> <Button variant="secondary" className="mini" onClick={() => onShowOperation(s.jobId)}>Log</Button></> : null}</li>)}</ol>
          </div>
        ) : null}
      </section>

      {!received && method === "mirrorToDisk" && views.length && !plan.stagesStale ? (
        <PrepareOfflineTransfer plan={plan} onGoToStage={(id) => { const v = views.find((x) => x.id === id); if (v?.configBlockers?.length || !v?.linkedProfileId) onGoToStep?.("content"); else openReview([id]); }} />
      ) : null}

      {/* Run history, logs and per-stage options: a dialog, so the page itself stays short (M04). */}
      <Modal isOpen={Boolean(detailView)} onClose={() => setDetails(null)} ariaLabelledBy={`upgrade-stage-details-h-${plan.id}`} className="modal upgrade-stage-dialog">
        {detailView ? (
          <div className="upgrade-stage-details" id={`upgrade-stage-details-${plan.id}`}>
            <h3 id={`upgrade-stage-details-h-${plan.id}`}>Stage {detailView.id.slice(1)} · {detailView.release}: {received ? "load, history and checks" : "history, files and options"}</h3>
            {!detailProfile ? <p className="subtle" role="status">{detailView.linkedProfileId ? "Loading this stage's profile…" : "This stage has no Mirroring profile on this server yet."}</p> : null}
            {detailProfile ? <MirroringRunPanel key={detailProfile.id} profile={detailProfile} onProfileChanged={(p) => { setProfiles((all) => ({ ...all, [p.id]: p })); seenRef.current?.([p]); }} onProfilesChanged={() => { loadProfiles(); onPlanChanged(null); }} onShowOperation={onShowOperation} requestDestinationCheck managed={managed} /> : null}
            <div className="actions">
              {onOpenStageInMirroring && detailView.linkedProfileId ? <Button variant="tertiary" onClick={() => onOpenStageInMirroring(detailView)}>Open in Mirroring ↗ <span className="subtle">(advanced)</span></Button> : null}
              <Button variant="secondary" onClick={() => setDetails(null)}>Close</Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <MirrorJobsDialog
        plan={plan}
        review={review}
        sourceReady={sourceCred.usable}
        destReady={destCred.ready}
        destAnonymous={destCred.anonymous}
        busy={busy}
        error={reviewError}
        onCancel={() => setReview(null)}
        onConfirm={start}
      />

      <Modal isOpen={receiveOpen} onClose={() => setReceiveOpen(false)} ariaLabelledBy={`upgrade-receive-${plan.id}`}>
        <h3 id={`upgrade-receive-${plan.id}`}>Receive a stage transfer</h3>
        <p className="modal-copy subtle">Name the folder on this server where you copied one stage&apos;s transfer (the mirror_*.tar archives, SHA256SUMS and oaa-transfer). Architect verifies every file, then links it to its stage. {highSide ? "" : "This is normally done on the disconnected side."}</p>
        <ReceiveTransferForm idPrefix={`upgrade-receive-form-${plan.id}`} onReceived={() => { loadProfiles(); onPlanChanged(null); }} />
        <div className="actions"><Button variant="secondary" onClick={() => setReceiveOpen(false)}>Close</Button></div>
      </Modal>
    </div>
  );
}
