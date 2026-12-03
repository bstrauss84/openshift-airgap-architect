/**
 * OpenShift Airgap Architect - Upgrade stage content status (v2.3.0 UX correction).
 *
 * A stage is one release's content: platform release + that minor's operators, mirrored into
 * the disconnected registry. Its tracker covers CONTENT ONLY — whether the cluster was updated
 * is the administrator's statement on the "Update the cluster" step, never inferred from
 * mirroring. Every step comes from recorded evidence (runs, transfers, receipts, destination
 * checks); no percentages. Steps a mirror-to-mirror stage does not need show "not needed".
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";

/** Content state → [badge state, text]. Text carries the meaning; colour only repeats it. */
export const CONTENT_STATE_TEXT = {
  planned: ["NOT_CHECKED", "○ not mirrored yet"],
  running: ["NOT_CHECKED", "… mirroring now"],
  "mirrored-to-disk": ["PENDING", "▣ mirrored to disk — next: Prepare offline transfer"],
  "transfer-prepared": ["PENDING", "⇢ ready to carry — in the offline transfer"],
  "transfer-received": ["PENDING", "⇢ received — next: load it into the registry"],
  "in-registry-unverified": ["WARNING", "⚠ in the registry, not confirmed by a destination check"],
  "registry-verified": ["VERIFIED", "✓ in the registry, every image confirmed"],
  "content-changed": ["WARNING", "⚠ changed since it was mirrored — mirror this stage again"],
  "profile-missing": ["BLOCKED", "✕ no stage profile (prepare the stages, or receive this stage's transfer)"]
};

/**
 * B2 (owner retest 2026-12-03): everything the server reports about a stage that can change what Mirror & export says
 * about it — readiness (config blockers, effective operator count and blocking entries), content state, mirror and
 * transfer outputs. Components that cache a server-computed stage list (the offline-transfer scope, the stage
 * profiles) re-fetch when this changes. Choosing operators changes the stage profiles, not plan.updatedAt, so a key
 * built from plan.updatedAt alone kept "Select at least one operator" on screen after operators were chosen.
 */
export const stageReadinessSig = (plan) => (plan?.stageViews || []).map((v) => [
  v.id, v.linkedProfileId || "", v.content?.state || "", v.output?.mirrored?.finishedAt || "", v.output?.transfer?.dir || "",
  v.operatorsSelected ?? "", v.operatorSelection?.blocking ?? "", (v.operatorSelection?.excluded || []).join(","),
  (v.configBlockers || []).map((b) => `${b.path || ""}:${b.code || ""}:${b.message || ""}`).join(";")
].join("~")).join("|");

export const contentStateText = (state) => (CONTENT_STATE_TEXT[state] || ["NOT_CHECKED", state || "unknown"]);

export function StageProgress({ view, compact = false }) {
  // Content from an earlier configuration is not this stage's content: its progress starts over
  // (the "changed since it was mirrored" warning names the old run).
  const stale = view.content?.state === "content-changed";
  const kinds = new Set(stale ? [] : (view.content?.evidence || []).map((e) => e.kind));
  const direct = kinds.has("mirrored-to-registry");
  const steps = [
    { id: "disk", label: "Mirrored to disk", done: kinds.has("mirrored-to-disk"), skip: direct && !kinds.has("mirrored-to-disk") },
    { id: "transfer", label: "Transfer prepared", done: kinds.has("transfer-prepared"), skip: direct && !kinds.has("transfer-prepared") },
    { id: "received", label: "Received", done: kinds.has("transfer-received"), skip: direct && !kinds.has("transfer-received") },
    { id: "registry", label: "In the registry", done: kinds.has("mirrored-to-registry") || kinds.has("loaded-into-registry") },
    { id: "verified", label: "Verified in the registry", done: kinds.has("registry-verified") }
  ];
  const running = view.content?.state === "running";
  const next = steps.findIndex((st) => !st.done && !st.skip);
  return (
    <ol className={`upgrade-stage-progress${compact ? " compact" : ""}`} aria-label={`Stage ${view.id.slice(1)} content progress`}>
      {steps.map((st, i) => {
        const state = st.done ? "done" : st.skip ? "skipped" : running && i === next ? "active" : "todo";
        return (
          <li key={st.id} className="upgrade-stage-progress-step" data-state={state} aria-current={i === next ? "step" : undefined}>
            <span className="upgrade-stage-progress-dot" aria-hidden="true">{state === "done" ? "✓" : state === "skipped" ? "–" : state === "active" ? "●" : "○"}</span>
            <span>{st.label}{state === "skipped" ? " (not needed)" : state === "active" ? " (in progress)" : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}
