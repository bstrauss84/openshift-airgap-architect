/**
 * Recovery screen for saved Install state whose OpenShift release fields disagree (v2.4.0, backlog item 16).
 *
 * A run imported before the import check existed could save, for example, version.selectedMinor 4.22 with a leftover
 * version.selectedVersion 4.20.46. Different parts of the wizard read different copies, so loading it crashed the app
 * with only "Refresh page", and refreshing crashed again. VersionSupportGate now shows this screen instead.
 *
 * Nothing is chosen or deleted automatically. The screen lists each field and offers:
 *  - one "Use OpenShift <release>" button per supported release named in the fields; it writes that release into
 *    every release field (canonical and legacy), unlocks the Blueprint so the user re-confirms it, and marks a saved
 *    operator selection for another minor as needing a re-scan. All other settings are kept.
 *  - "New Install…" (the usual confirmed, scoped reset) and "Open Mirroring" (Mirroring does not use this state).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import { SUPPORTED_MINORS } from "../shared/versionPolicy.js";
import InstallResetDialog from "../InstallResetDialog.jsx";

/** Supported releases the fields name: each patch on its own, and a minor alone when no patch names it. */
export function releaseCandidates(result) {
  const out = [];
  for (const minor of result.minors) {
    if (!SUPPORTED_MINORS.includes(minor)) continue;
    const patches = [...new Set(result.fields.filter((f) => f.patch && f.minor === minor).map((f) => f.patch))];
    if (patches.length) patches.forEach((patch) => out.push({ minor, patch }));
    else out.push({ minor, patch: null });
  }
  return out;
}

/** The state patch that makes every release field name `candidate`. */
export function releasePatchFor(state, { minor, patch }) {
  const operators = state?.operators;
  const operatorsForOtherMinor = operators?.version && operators.version !== minor && operators.version !== `stable-${minor}`;
  return {
    version: {
      _schemaVersion: 3,
      selectedMinor: minor,
      selectedPatch: patch,
      selectedChannel: `stable-${minor}`,
      selectedVersion: patch,
      locked: false,
      lockTimestamp: null,
      selectionTimestamp: Date.now(),
      versionConfirmed: false,
      confirmedByUser: false
    },
    release: { channel: minor, patchVersion: patch, confirmed: false, followLatestMinor: false },
    ...(operatorsForOtherMinor ? { operators: { ...operators, stale: true } } : {})
  };
}

export default function ReleaseFieldConflictRecovery({ result, state, updateState, startOver, setAppState, onOpenMirroring }) {
  const [resetOpen, setResetOpen] = useState(false);
  const candidates = releaseCandidates(result);
  return (
    <div className="app-loading" role="alert">
      <div style={{ maxWidth: "640px", textAlign: "left" }}>
        <h2>This run names more than one OpenShift release</h2>
        <p>
          The saved Install run has release fields that disagree, so the wizard cannot tell which release to use.
          This can happen with a run file imported by an earlier version of this tool. Nothing has been changed.
        </p>
        <ul aria-label="OpenShift release fields">
          {result.fields.map((f) => (
            <li key={f.path}>
              <code>{f.path}</code>: <strong>{f.value}</strong>
              {result.unreadable.includes(f.path) ? " (not a version)" : ""}
              {f.minor && !SUPPORTED_MINORS.includes(f.minor) ? " (not supported)" : ""}
            </li>
          ))}
        </ul>
        <p>
          {candidates.length
            ? "Choose the release this run is for. Every release field is set to it and all other settings are kept; you confirm the Blueprint again."
            : `None of these is a supported release (${SUPPORTED_MINORS.join(", ")}). Start a new Install, or open Mirroring.`}
        </p>
        <div className="actions">
          {candidates.map((c) => (
            <button
              key={`${c.minor}/${c.patch || ""}`}
              type="button"
              className="primary"
              onClick={() => updateState(releasePatchFor(state, c))}
            >
              {c.patch ? `Use OpenShift ${c.patch}` : `Use OpenShift ${c.minor} (choose the patch on Blueprint)`}
            </button>
          ))}
          <button type="button" className="ghost" onClick={() => setResetOpen(true)}>
            New Install…
          </button>
          <InstallResetDialog
            isOpen={resetOpen}
            onClose={() => setResetOpen(false)}
            startOver={startOver}
            onReset={(next) => { if (next) setAppState(next); setResetOpen(false); }}
          />
          {onOpenMirroring ? (
            <button type="button" className="ghost" onClick={onOpenMirroring}>
              Open Mirroring
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
