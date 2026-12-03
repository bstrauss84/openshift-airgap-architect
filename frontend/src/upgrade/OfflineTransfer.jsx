/**
 * OpenShift Airgap Architect - Upgrade offline transfer (v2.3.0 minimalist redesign, P01–P05).
 *
 * ONE folder carries everything across the air gap: the plan (instructions, collector, stage files) and every
 * stage's archives with checksums. Two actions, one per side:
 *  - PrepareOfflineTransfer (connected side, end of "Mirror & export"): assembles the folder.
 *  - ReceiveOfflineTransfer (disconnected side, "Receive & update" and the Plans panel): checks every file,
 *    opens the plan read-only and receives each stage. Running it again resumes.
 * Checksums prove the files are unchanged, not who made them: nothing here is signed.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useCallback, useEffect, useState } from "react";
import Button from "../components/Button.jsx";
import Modal from "../components/Modal.jsx";
import ServerFolderBrowser from "../components/ServerFolderBrowser.jsx";
import PathActions from "../components/PathActions.jsx";
import FieldLabelWithInfo from "../components/FieldLabelWithInfo.jsx";
import { useJobWatch } from "../mirroring/useJobWatch.js";
import { browseStorage } from "../mirroring/mirroringApi.js";
import { fmtBytes } from "../mirroring/TransferFilesBox.jsx";
import { fetchOfflineTransfer, prepareOfflineTransfer, receiveOfflineTransfer } from "./upgradeApi.js";
import { stageReadinessSig } from "./stageStatus.jsx";
import SideBadge from "./SideBadge.jsx";
import { OFFLINE_FOLDER_HINT } from "./upgradeCopy.js";

const metaOf = (job) => { try { return job?.metadata_json ? JSON.parse(job.metadata_json) : {}; } catch { return {}; } };
const ok = (s) => s === "completed" || s === "completed_with_warnings";

/** Connected side: one action that produces the one folder to carry. */
export function PrepareOfflineTransfer({ plan, onGoToStage = null }) {
  const [scope, setScope] = useState(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [allowCopy, setAllowCopy] = useState(false);
  const [jobId, setJobId] = useState(null);
  const load = useCallback(() => { fetchOfflineTransfer(plan.id).then(setScope).catch((e) => setError(String(e.message || e))); }, [plan.id]);
  // Runs finishing do not change the plan record, so refresh on what they DO change: each stage's content and output
  // (E2E 2026-11-20: after "Mirror all", the card still said 0 of 3 ready and Prepare stayed disabled).
  // The scope is computed by the server from each stage's readiness; re-fetch whenever any of it changes (B2).
  const stageSig = stageReadinessSig(plan);
  useEffect(() => { load(); }, [load, plan.updatedAt, stageSig]);
  const watch = useJobWatch(jobId, { onSettled: () => load() });
  const running = Boolean(jobId) && !watch.settled;
  if (!Array.isArray(scope?.stages)) return error ? <p className="note warning" role="alert">{error}</p> : null;
  const included = scope.stages.filter((s) => s.status === "included");
  const excluded = scope.stages.filter((s) => s.status === "excluded");
  const last = scope.last;
  const meta = metaOf(watch.job);
  const copyNeeded = (meta.stages || []).some((s) => /another filesystem/.test(s.reason || ""));
  const start = async () => {
    setConfirming(false);
    setError("");
    try { setJobId((await prepareOfflineTransfer(plan.id, allowCopy)).jobId); } catch (e) { setError(String(e.message || e)); }
  };
  return (
    <section className="card upgrade-offline" aria-labelledby={`upgrade-offline-${plan.id}`}>
      <div className="upgrade-card-head">
        <h3 id={`upgrade-offline-${plan.id}`}>Offline transfer</h3>
        <SideBadge side="connected" />
      </div>
      <p className="upgrade-offline-status">
        <strong>{included.length} of {scope.totals.stages} stages ready to carry</strong>
        {included.length ? <span className="subtle"> · {fmtBytes(scope.totals.bytes)} of archives</span> : null}
      </p>
      {excluded.length ? (
        <ul className="upgrade-offline-missing">
          {excluded.map((s) => (
            <li key={s.id}>
              Stage {s.id.slice(1)} · {s.release}: {s.reason}
              {s.nextAction && onGoToStage ? <> <Button variant="tertiary" className="mini" onClick={() => onGoToStage(s.id)}>{s.nextAction.replace(/\.$/, "")}</Button></> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="note warning" role="alert">{error}</p> : null}
      <div className="actions">
        <Button variant="primary" disabled={!included.length || running || scope.running} onClick={() => setConfirming(true)}>
          {running || scope.running ? "Preparing…" : last ? "Prepare offline transfer again…" : "Prepare offline transfer…"}
        </Button>
      </div>
      {jobId && watch.job ? (
        <div role="status" aria-live="polite" className={`note${watch.job.status === "failed" ? " warning" : ""}`}>
          <strong>{running ? "Preparing." : watch.job.status === "completed" ? "Ready." : watch.job.status === "failed" ? "Not prepared." : "Ready, with warnings."}</strong> {watch.job.message}
          {copyNeeded ? <div><Button variant="secondary" className="mini" onClick={() => { setAllowCopy(true); setConfirming(true); }}>Prepare again and allow copying…</Button></div> : null}
        </div>
      ) : null}
      {last && !running ? (
        <div className="upgrade-files-box" role="group" aria-label="The folder to carry">
          <p><strong>Carry this folder</strong> <span className="upgrade-badge" data-state={last.complete ? "VERIFIED" : "WARNING"}>{last.complete ? "complete" : `incomplete: ${last.totals?.included} of ${last.totals?.stages} stages`}</span></p>
          <PathActions path={last.rootDir} idPrefix={`upgrade-offline-root-${plan.id}`} list={browseStorage} />
          {/* D07: the instructions travel inside the folder; say exactly where, so no separate download is needed. */}
          <p className="upgrade-transfer-includes"><strong>Included in your transfer:</strong> the update instructions, one file per method: <code>plan/instructions/web-console-osus.md</code> and <code>command-line-osus.md</code> (with your OpenShift Update Service) and <code>without-osus.md</code> (advanced); the readiness script <code>plan/readiness/oaa-readiness-collector.sh</code>; each stage&apos;s configuration <code>stages/&lt;n&gt;-&lt;release&gt;/oaa-transfer/imageset-config.yaml</code>.</p>
          <p className="subtle">{last.totals?.archiveFiles} archive file(s), {fmtBytes(last.totals?.archiveBytes || 0)}, plus small text files. Open <code>README-FIRST.txt</code> in it first. Copy the whole folder, for example <code>rsync -a --info=progress2 {last.rootDir} /media/transfer/</code>.</p>
          <p className="subtle"><strong>Then, on the disconnected side:</strong> Upgrade → <em>Receive offline transfer…</em> and name the copied folder.</p>
        </div>
      ) : null}
      <Modal isOpen={confirming} onClose={() => setConfirming(false)} ariaLabelledBy={`upgrade-offline-confirm-${plan.id}`}>
        <h3 id={`upgrade-offline-confirm-${plan.id}`}>Prepare the offline transfer?</h3>
        <ul className="modal-copy">
          <li>Creates one new folder next to the stage archives: the plan, its instructions and {included.length} stage(s) with checksums.</li>
          <li>Archives are linked, not copied: no extra disk space. Nothing is moved or deleted.</li>
          {excluded.length ? <li><strong>Incomplete:</strong> {excluded.length} stage(s) will be listed as missing, with the reason.</li> : null}
        </ul>
        <label className="toggle-row">
          <input type="checkbox" checked={allowCopy} onChange={(e) => setAllowCopy(e.target.checked)} />
          <span>If some archives are on another filesystem, copy them (needs as much free space again)</span>
        </label>
        <div className="actions">
          <Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
          <Button variant="primary" onClick={start}>Prepare</Button>
        </div>
      </Modal>
    </section>
  );
}

const STAGE_RESULT = { received: ["VERIFIED", "received"], "already-received": ["VERIFIED", "already received"], failed: ["BLOCKED", "failed"], "not-in-transfer": ["WARNING", "not in this transfer"] };

/** Disconnected side: name the copied folder; Architect checks it and opens the plan. */
export function ReceiveOfflineTransfer({ idPrefix, onReceived = null, onOpenPlan = null }) {
  const [dir, setDir] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [error, setError] = useState("");
  const watch = useJobWatch(jobId, { onSettled: (job) => onReceived?.(job, metaOf(job)) });
  const busy = Boolean(jobId) && !watch.settled;
  const meta = metaOf(watch.job);
  const submit = async () => {
    setError("");
    const d = dir.trim();
    if (!d.startsWith("/")) { setError("Name the folder with an absolute path on the server, for example /mnt/media/oaa-upgrade-…"); return; }
    try { setJobId((await receiveOfflineTransfer(d)).jobId); } catch (e) { setError(String(e.message || e)); }
  };
  return (
    <div className="upgrade-receive">
      <div className="mirroring-receive-row">
        <div className="field-control-stack">
          <FieldLabelWithInfo label="Transfer folder on the server" hint={OFFLINE_FOLDER_HINT}>
            <input id={`${idPrefix}-dir`} type="text" value={dir} placeholder="/mnt/media/oaa-upgrade-u-…" spellCheck={false} autoComplete="off" onChange={(e) => setDir(e.target.value)} disabled={busy} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
          </FieldLabelWithInfo>
        </div>
        <Button variant="secondary" onClick={() => setBrowsing(true)} disabled={busy}>Browse…</Button>
        <Button variant="primary" onClick={submit} disabled={busy || !dir.trim()}>{busy ? "Checking…" : "Check and receive"}</Button>
      </div>
      {error ? <p className="note warning" role="alert">{error}</p> : null}
      {jobId && watch.job ? (
        <div role="status" aria-live="polite" className={`note${watch.job.status === "failed" ? " warning" : ""}`}>
          <strong>{busy ? "Checking." : watch.job.status === "completed" ? "Received." : watch.job.status === "failed" ? "Not received." : "Received, with warnings."}</strong> {watch.job.message}
          {Array.isArray(meta.stages) && meta.stages.length ? (
            <ul className="upgrade-receive-stages">
              {meta.stages.map((s) => {
                const [state, text] = STAGE_RESULT[s.status] || ["NOT_CHECKED", s.status];
                return (
                  <li key={s.id}>
                    Stage {s.id.slice(1)} · {s.release} <span className="upgrade-badge" data-state={state}>{text}</span>
                    {s.configMismatch ? <span className="upgrade-badge" data-state="WARNING">archive differs from the plan&apos;s configuration</span> : null}
                    {s.status === "failed" || s.status === "not-in-transfer" ? <span className="subtle"> {s.message}</span> : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {!busy && meta.receivedPlanId && onOpenPlan ? <div className="actions"><Button variant="primary" onClick={() => onOpenPlan(meta.receivedPlanId)}>Open the plan</Button></div> : null}
        </div>
      ) : null}
      <p className="subtle">Checksums show the files are unchanged since they were prepared; they do not prove who made them (nothing is signed).</p>
      <ServerFolderBrowser isOpen={browsing} onClose={() => setBrowsing(false)} idPrefix={`${idPrefix}-browse`} list={browseStorage} startPath={dir.trim().startsWith("/") ? dir.trim() : null}
        title="Choose the transfer folder" requireWritable={false} onSelect={(d) => { setBrowsing(false); setDir(d); }} />
    </div>
  );
}

/** The Plans panel entry: the same form in a dialog. */
export function ReceiveOfflineTransferDialog({ isOpen, onClose, onOpenPlan, onReceived }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} ariaLabelledBy="upgrade-receive-offline-title" className="modal upgrade-receive-dialog">
      <h3 id="upgrade-receive-offline-title">Receive an offline transfer</h3>
      <p className="modal-copy subtle">On the disconnected side: name the folder you copied from the connected side. Architect checks every file, opens the plan read-only, and receives each stage. If it stops part-way, run it again: stages already received are kept.</p>
      <ReceiveOfflineTransfer idPrefix="upgrade-receive-offline" onReceived={onReceived} onOpenPlan={(id) => { onClose(); onOpenPlan(id); }} />
      <div className="actions"><Button variant="secondary" onClick={onClose}>Close</Button></div>
    </Modal>
  );
}
