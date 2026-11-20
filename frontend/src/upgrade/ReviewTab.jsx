/**
 * OpenShift Airgap Architect - Upgrade › plan files (v2.3.0 minimalist redesign).
 *
 * The former "Carry across" step is gone (P02): the offline transfer (Mirror & export) now carries the plan
 * and every stage together, and "Receive offline transfer" brings both in on the disconnected side. What is
 * left here is secondary, collapsed at the bottom of Mirror & export:
 *  - the plan on its own (no images) — what the "Copy directly to registry" path needs, and a standalone copy;
 *  - each file individually, with its provenance label (validated configuration / template / produced by a run).
 * Mirrored archives never travel through the browser. Nothing here is signed.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useEffect, useState } from "react";
import Button from "../components/Button.jsx";
import CollapsibleSection from "../components/CollapsibleSection.jsx";
import { fetchArtifacts, packageZipUrl } from "./upgradeApi.js";
import { downloadText } from "./ContentTab.jsx";

export const LABEL_TEXT = { VALIDATED: "validated configuration", TEMPLATE: "template — fill in", PRODUCED_BY_RUN: "produced by a completed run", NOT_READY: "not ready" };
const labelState = (l) => (l === "VALIDATED" || l === "PRODUCED_BY_RUN" ? "VERIFIED" : l === "NOT_READY" ? "BLOCKED" : "NOT_CHECKED");

/** Mounted only while expanded, so the file list is fetched only when someone looks. */
function FileList({ plan, onPreviewArtifacts }) {
  const [artifacts, setArtifacts] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetchArtifacts(plan.id).then((a) => { if (!cancelled) setArtifacts(a.files); }).catch((err) => { if (!cancelled) setError(String(err.message || err)); });
    return () => { cancelled = true; };
  }, [plan.id, plan.updatedAt]);
  if (error) return <p className="note warning" role="alert">{error}</p>;
  if (!artifacts) return <div className="loading" role="status">Loading files…</div>;
  return (
    <ul className="upgrade-file-list">
      {artifacts.map((f) => (
        <li key={f.name}>
          <code>{f.name}</code> <span className="upgrade-badge" data-state={labelState(f.label)}>{LABEL_TEXT[f.label] || f.label}</span>
          <span className="upgrade-file-actions">
            {f.content ? <Button variant="secondary" className="mini" onClick={() => onPreviewArtifacts([f])}>Preview</Button> : null}
            {f.content ? <Button variant="secondary" className="mini" onClick={() => downloadText(f.name, f.content)}>Download</Button> : null}
          </span>
          <span className="subtle upgrade-file-desc">{f.description}</span>
        </li>
      ))}
    </ul>
  );
}

export function PlanFiles({ plan, onPreviewArtifacts }) {
  const [listOpen, setListOpen] = useState(false);
  const direct = plan.mirror?.method === "mirrorToMirror";
  return (
    <CollapsibleSection title="Plan files only (no images)" subtitle={direct ? "What the disconnected side needs when the content goes straight into the registry." : "Already inside the offline transfer; here for a separate copy."} defaultCollapsed={!direct}>
      <div className="upgrade-plan-files">
        <div className="actions">
          <Button variant={direct ? "primary" : "secondary"} disabled={!plan.path} onClick={() => { const a = document.createElement("a"); a.href = packageZipUrl(plan.id); a.download = ""; document.body.appendChild(a); a.click(); a.remove(); }}>Download the plan (.zip)</Button>
          <Button variant="tertiary" aria-expanded={listOpen} onClick={() => setListOpen((v) => !v)}>{listOpen ? "Hide the files" : "Show each file"}</Button>
        </div>
        <p className="subtle">The plan, route, stage files, update instructions, readiness collector, templates and SHA256SUMS. Never archives or credentials. Checksums show the files are unchanged; they do not prove who made them (not signed).</p>
        {listOpen ? <FileList plan={plan} onPreviewArtifacts={onPreviewArtifacts} /> : null}
      </div>
    </CollapsibleSection>
  );
}
