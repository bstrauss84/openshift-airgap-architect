/**
 * OpenShift Airgap Architect - Upgrade › 5 Update the cluster (v2.3.0 UX correction).
 *
 * Version-specific instructions for an ADMINISTRATOR to run — Architect never connects to,
 * changes or updates the cluster. Web console or command line with your OpenShift Update Service
 * (one shared setup), or without it (advanced), grouped by update, each citing the documentation of the minor it updates into.
 * The registry comes from the plan (entered once on Mirror); nothing is asked again.
 * Conditional updates get no executable update command.
 *
 * Three different things are never shown as one another, per update:
 *  - content verified: the stage's release is in the registry (evidence from runs/checks);
 *  - your statement: "I have completed this update" (recorded as yours, never inferred);
 *  - cluster state: only what an imported ClusterVersion shows.
 * The instructions can be downloaded at any time — before any update is done.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useEffect, useState } from "react";
import Button from "../components/Button.jsx";
import Banner from "../components/Banner.jsx";
import { fetchInstructions, fetchReadiness, setClusterProgress } from "./upgradeApi.js";
import { contentStateText } from "./stageStatus.jsx";
import { downloadText } from "./ContentTab.jsx";

// Update methods (v2.3.0): the backend names each one (label + "when to use it" description, the same words as the
// transferred files). Web console with your OpenShift Update Service comes first and is the default.
const METHOD_KEYS = ["osus-console", "osus-cli", "no-osus"];
// Keys stored by earlier builds ("osus" was the default every plan carried; see backend upgradeState.js).
const LEGACY_METHOD = { osus: "osus-console", web: "osus-console", cli: "no-osus" };
export const methodKeysOf = (data) => { const keys = Object.keys(data?.methods || {}); return keys.length ? keys : METHOD_KEYS; };
/** The method to show: the stored/chosen one (earlier keys mapped), else the first the backend offers. */
export const resolveMethod = (data, stored) => { const keys = methodKeysOf(data); const k = LEGACY_METHOD[stored] || stored; return keys.includes(k) ? k : keys[0]; };
const methodLabel = (data, k) => data?.methods?.[k]?.label || k;
// The readiness collector's --method values (osus = command line with the update service).
const COLLECTOR_METHOD = { "osus-console": "console", "osus-cli": "osus", "no-osus": "no-osus", osus: "osus", web: "console", cli: "no-osus" };

function Command({ cmd }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(cmd.text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard unavailable */ }
  };
  return (
    <div className="upgrade-command">
      <div className="upgrade-command-head"><span>{cmd.label}</span><Button variant="secondary" className="mini" onClick={copy} aria-label={`Copy: ${cmd.label}`}>{copied ? "Copied" : "Copy"}</Button></div>
      <pre>{cmd.text}</pre>
    </div>
  );
}

function Step({ step }) {
  return (
    <li>
      <strong>{step.title}</strong>
      {step.kind === "template" ? <span className="upgrade-badge" data-state="NOT_CHECKED"> template</span> : null}
      {step.kind === "risk" ? <span className="upgrade-badge" data-state="WARNING">⚠ conditional</span> : null}
      {step.body ? <p>{step.body}</p> : null}
      {step.requires?.length ? <p className="note subtle">Run only after these readiness checks are confirmed: {step.requires.join(", ")}.</p> : null}
      {step.risks?.length ? <ul>{step.risks.map((r) => <li key={r.name}><strong>{r.name}</strong>: {r.message} {r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">details</a> : null}</li>)}</ul> : null}
      {step.operatorRules ? <OperatorRules rules={step.operatorRules} /> : null}
      {(step.commands || []).map((c) => <Command key={c.label + c.text} cmd={c} />)}
      {step.doc ? <p className="subtle">Documentation: <a href={step.doc.url} target="_blank" rel="noopener noreferrer" title={step.doc.humanVerified ? undefined : "Link resolved automatically; not yet confirmed by a person"}>{step.doc.title}</a></p> : null}
    </li>
  );
}

const NEED_TEXT = { required: ["BLOCKED", "required"], recommended: ["PENDING", "recommended"], optional: ["NOT_CHECKED", "optional"], unnecessary: ["VERIFIED", "no change needed"], unknown: ["NOT_CHECKED", "unknown"] };
/** Owner Quick Start P0: what each chosen operator needs at this update — concise, with the evidence on demand. */
function OperatorRules({ rules }) {
  return (
    <div className="upgrade-operator-rules">
      <ul className="upgrade-check-list">
        {rules.items.map((it) => {
          const [state, text] = NEED_TEXT[it.need] || ["NOT_CHECKED", it.need];
          return (
            <li key={it.product}>
              <span className="upgrade-badge" data-state={state}>{text}</span> <strong>{it.product}</strong>: {it.action}.
              <details className="upgrade-operator-rule-why"><summary>Why</summary><p>{it.reason}</p><p className="subtle">Evidence: {it.evidence}. Packages: {it.packages.join(", ")}.</p></details>
            </li>
          );
        })}
        {rules.unknown?.length ? <li><span className="upgrade-badge" data-state="NOT_CHECKED">unknown</span> No verified product rule for {rules.unknown.join(", ")} — check Red Hat&apos;s Operator Update Information Checker or each product&apos;s documentation.</li> : null}
      </ul>
    </div>
  );
}

/** Plain-text (Markdown) rendering of the chosen method, for download. */
/**
 * The collector command for ONE update (v2.3.0 item 5): run on the disconnected bastion, it prints
 * "Ready / Not ready / Unable to confirm" for that update there — nothing has to be carried back.
 * Every value matches the script's own validation (risk names outside it are left out, never passed).
 */
export const readinessCommand = (hop, hopCount, method, strategy) => {
  const names = (hop.risks || []).map((r) => String(r.name || "")).filter((n) => /^[A-Za-z0-9._-]+$/.test(n));
  const risks = hop.conditional ? (names.length ? names.join(",") : "none") : "none";
  return [
    "bash oaa-readiness-collector.sh",
    `--from ${hop.from}`, `--target ${hop.to}`, `--stage ${hop.index + 1}/${hopCount}`,
    /^[a-z]+-\d+\.\d+$/.test(hop.channel || "") ? `--channel ${hop.channel}` : null,
    `--risks ${risks}`, COLLECTOR_METHOD[method] ? `--method ${COLLECTOR_METHOD[method]}` : null,
    strategy === "cpo" ? "--strategy cpo" : null,
    "--format text"
  ].filter(Boolean).join(" ");
};

export const instructionsMarkdown = (data, method, onlyHop = null) => {
  const m = data.methods[method];
  const lines = [`# Update ${data.route.join(" → ")} — ${methodLabel(data, method)}`, "", ...(m.description ? [m.description, ""] : []), "Instructions for an administrator to run. Architect never connects to, changes or updates the cluster.", "", ...(m.where ? [`**Where:** ${m.where}`, ""] : []), data.status.message, ""];
  const step = (s) => {
    lines.push(`- **${s.title}**${s.kind === "template" ? " (template)" : ""}`);
    if (s.body) lines.push(`  ${s.body}`);
    if (s.requires?.length) lines.push(`  Run only after: ${s.requires.join(", ")}.`);
    for (const it of s.operatorRules?.items || []) lines.push(`  - ${it.product} (${it.packages.join(", ")}): ${it.action} — ${it.need}. ${it.reason}`);
    if (s.operatorRules?.unknown?.length) lines.push(`  - No verified product rule for: ${s.operatorRules.unknown.join(", ")} — check Red Hat's Operator Update Information Checker.`);
    for (const c of s.commands || []) lines.push("", `  ${c.label}:`, "", "  ```", ...c.text.split("\n").map((l) => `  ${l}`), "  ```");
    if (s.doc) lines.push(`  Documentation: ${s.doc.url}`);
  };
  if (onlyHop === null) {
    lines.push("## Before the first update", "");
    [...m.setup, ...m.before].forEach(step);
  }
  for (const hop of m.hops) {
    if (onlyHop !== null && hop.index !== onlyHop) continue;
    lines.push("", `## Update ${hop.index + 1}: ${hop.from} → ${hop.to} (${m.osus === false ? `route channel ${hop.channel}; not set on the cluster without OSUS` : `channel ${hop.channel}`})`, "");
    lines.push("- **First: check the cluster right before this update** (read-only, where oc is logged in). It prints Ready / Not ready / Unable to confirm for this update:", "", "  ```", `  ${readinessCommand(hop, m.hops.length, method, data.strategy)}`, "  ```", "");
    hop.steps.forEach(step);
  }
  if (onlyHop === null && m.after.length) { lines.push("", "## After the last update", ""); m.after.forEach(step); }
  lines.push("", `Never used: ${data.never.join(", ")}.`);
  return lines.join("\n");
};

export default function InstructionsTab({ plan, onPlanChanged = () => {}, onGoToStep = null, readinessPanel = null }) {
  const [chosenMethod, setMethod] = useState(plan.method || METHOD_KEYS[0]);
  const [data, setData] = useState(null);
  const [ready, setReady] = useState(null);
  const [error, setError] = useState("");
  // Owner QA final delta: one instruction section at a time (Set up once · Before updating · Update k of n · Finish).
  const [section, setSection] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (!plan.path) return undefined;
    setError("");
    fetchInstructions(plan.id).then((r) => { if (!cancelled) setData(r); }).catch((err) => { if (!cancelled) setError(String(err.message || err)); });
    fetchReadiness(plan.id).then((r) => { if (!cancelled) setReady(r); }).catch(() => { /* the readiness card reports its own errors */ });
    return () => { cancelled = true; };
  }, [plan.id, plan.updatedAt, plan.mirror?.registryUrl]);

  const note = <p className="note upgrade-admin-note" role="note"><strong>Instructions for an administrator to run.</strong> Architect never connects to, changes or updates your cluster.</p>;
  if (!plan.path) return <section className="card"><h3>Update the cluster</h3>{note}<p className="subtle">Compute the update route first.</p></section>;
  // The readiness checks never depend on the instructions loading: they stay visible if instructions fail or load.
  if (error) return <><Banner variant="error">{error}</Banner>{readinessPanel}</>;
  if (!data) return <><div className="loading" role="status">Loading instructions…</div>{readinessPanel}</>;
  const method = resolveMethod(data, chosenMethod);
  const methodKeys = methodKeysOf(data);
  const m = data.methods[method];
  const stageFor = (release) => (plan.stageViews || []).find((s) => s.release === release) || null;
  const clusterVersion = plan.inventory?.clusterVersion?.version || null;
  const registry = plan.mirror?.registryUrl || null;
  const fileBase = `upgrade-${data.route[0]}-to-${data.route[data.route.length - 1]}-${method}`;
  // R01: one update at a time — the first one not yet marked completed is "next".
  const nextIndex = m.hops.findIndex((h) => stageFor(h.to)?.clusterUpdated !== "attested");
  const allDone = nextIndex < 0;
  const next = allDone ? null : m.hops[nextIndex];
  const s = ready?.summary || {};
  const blockers = s.blocked || 0;
  const toCheck = (s.notChecked || 0) + (s.pending || 0) + (s.warnings || 0);
  const setupCount = m.setup.length;
  // The sections, in the order the work happens. "Before updating" holds the one-time pre-update steps AND every
  // readiness check, so they come before the operations they govern (they used to follow all the updates).
  const sections = [
    ...(setupCount ? [{ key: "setup", label: "Set up once" }] : []),
    { key: "before", label: "Before updating" },
    ...m.hops.map((h) => ({ key: `u${h.index}`, label: `Update ${h.index + 1} of ${m.hops.length}`, hop: h })),
    { key: "finish", label: "Finish" }
  ];
  const defaultSection = allDone ? "finish" : nextIndex > 0 ? `u${nextIndex}` : setupCount ? "setup" : "before";
  const active = sections.some((x) => x.key === section) ? section : defaultSection;
  const activeIdx = sections.findIndex((x) => x.key === active);
  const go = (k) => { setSection(k); setTimeout(() => document.getElementById(`upgrade-ins-nav-${plan.id}`)?.scrollIntoView?.({ block: "nearest" }), 0); };
  const sectionState = (x) => (x.hop ? (stageFor(x.hop.to)?.clusterUpdated === "attested" ? "done" : x.hop.index === nextIndex ? "next" : "later") : null);
  const nav = (
    <nav className="upgrade-ins-nav" id={`upgrade-ins-nav-${plan.id}`} aria-label="Update instruction sections">
      <ol className="upgrade-ins-nav-list">
        {sections.map((x) => {
          const st = sectionState(x);
          return (
            <li key={x.key}>
              <button type="button" className={`upgrade-ins-nav-item${x.key === active ? " active" : ""}`} aria-current={x.key === active ? "step" : undefined} data-state={st || undefined} onClick={() => go(x.key)}>
                {st === "done" ? <span aria-hidden="true">✓ </span> : st === "next" ? <span aria-hidden="true">● </span> : null}{x.label}{x.hop?.conditional ? <span className="upgrade-ins-nav-risk"> ⚠<span className="sr-only"> known risk</span></span> : null}{st === "done" ? <span className="sr-only"> (you marked it completed)</span> : st === "next" ? <span className="sr-only"> (next)</span> : null}
              </button>
            </li>
          );
        })}
      </ol>
      <span className="upgrade-ins-nav-moves">
        <Button variant="tertiary" className="mini" disabled={activeIdx <= 0} onClick={() => go(sections[activeIdx - 1].key)}>Back</Button>
        <Button variant="secondary" className="mini" disabled={activeIdx >= sections.length - 1} onClick={() => go(sections[activeIdx + 1].key)}>{activeIdx < sections.length - 1 ? `Next: ${sections[activeIdx + 1].label}` : "Next"}</Button>
      </span>
    </nav>
  );
  return (
    <div className="upgrade-instructions">
      <section className="card upgrade-next-update" aria-labelledby={`upgrade-ins-${plan.id}`}>
        <div className="upgrade-card-head">
          <h3 id={`upgrade-ins-${plan.id}`}>{allDone ? `All ${m.hops.length} updates marked completed (your statements)` : `Next: update ${next.index + 1} of ${m.hops.length} — ${next.from} → ${next.to}`}</h3>
        </div>
        {note}
        {(() => {
          // Safety review (owner QA final delta): a completion statement is the administrator's word, never cluster
          // verification, and it unlocks nothing. Say so when statements outrun what this server recorded.
          const ahead = m.hops.filter((h) => stageFor(h.to)?.clusterUpdated === "attested" && !["in-registry-unverified", "registry-verified"].includes(stageFor(h.to)?.content?.state));
          return ahead.length ? <p className="note warning upgrade-statement-ahead" role="note">Marked completed by you, but this server has no record of {ahead.length === 1 ? "that update's" : "those updates'"} content being loaded into the registry: {ahead.map((h) => `update ${h.index + 1} (${h.to})`).join(", ")}. These are statements only — Architect never checks the cluster, and a statement does not skip any readiness or content step.</p> : null;
        })()}
        {!allDone ? (
          <p className="upgrade-next-status" role="status">
            <strong>Before you start:</strong>{" "}
            {ready ? <>{blockers ? <span className="upgrade-badge" data-state="BLOCKED">{blockers} blocker{blockers === 1 ? "" : "s"}</span> : <span className="upgrade-badge" data-state="VERIFIED">no blockers</span>} {toCheck ? <span className="upgrade-badge" data-state="NOT_CHECKED">{toCheck} to check</span> : null}</> : "…"}
            {" "}<span className="subtle">(each update's “1 · Before you start” lists them; every check is in the “Before updating” section)</span>
          </p>
        ) : null}
        {!allDone && nextIndex === 0 ? <p className="subtle">First time: {setupCount ? <><strong>Set up once</strong>, then </> : null}<strong>Before updating</strong>, then each update in order — one section at a time below.</p> : null}
        <div className="upgrade-method-switch" role="radiogroup" aria-label="Update method">
          {methodKeys.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={method === k} className={`upgrade-method-option${method === k ? " selected" : ""}`} onClick={() => setMethod(k)}
              onKeyDown={(e) => { const n = methodKeys.length; const i = methodKeys.indexOf(method); if (e.key === "ArrowRight") setMethod(methodKeys[(i + 1) % n]); if (e.key === "ArrowLeft") setMethod(methodKeys[(i + n - 1) % n]); }}>
              {methodLabel(data, k)}
            </button>
          ))}
        </div>
        {m.description ? <p className="upgrade-method-description">{m.description}</p> : null}
        <p className="subtle">{m.note} Mirror registry in the commands: {registry ? <code>{registry}</code> : <em>not set — commands show a placeholder</em>}
          {onGoToStep && plan.kind !== "received" ? <> <Button variant="tertiary" className="mini" onClick={() => onGoToStep("mirror")}>{registry ? "Change" : "Set it"}</Button></> : null}</p>
        {m.where ? <p className="note upgrade-where"><strong>Where:</strong> {m.where}</p> : null}
        {m.cpo ? <Banner variant={m.cpo.state === "included" ? "info" : "warning"}>{m.cpo.message}</Banner> : null}
      </section>

      {nav}
      {active === "setup" ? (
        <section className="card upgrade-ins-section" aria-labelledby={`upgrade-ins-setup-${plan.id}`}>
          <h4 id={`upgrade-ins-setup-${plan.id}`}>{m.osus ? "Set up once: OpenShift Update Service" : "Set up once"} <span className="subtle">({setupCount} step{setupCount === 1 ? "" : "s"}; done once, before the first update — not repeated for each update)</span></h4>
          <ol className="upgrade-steps upgrade-setup-once">{m.setup.map((st) => <Step key={st.title} step={st} />)}</ol>
        </section>
      ) : null}
      {active === "before" ? (
        <section className="card upgrade-ins-section" aria-labelledby={`upgrade-ins-before-${plan.id}`}>
          <h4 id={`upgrade-ins-before-${plan.id}`}>Before updating the cluster</h4>
          <p className="subtle">Done before update 1; each update repeats its own short check in “1 · Before you start”.</p>
          {m.before.length ? <ol className="upgrade-steps">{m.before.map((st) => <Step key={st.title} step={st} />)}</ol> : null}
        </section>
      ) : null}
      {active === "before" && readinessPanel ? readinessPanel : null}
      {m.hops.filter((hop) => active === `u${hop.index}`).map((hop) => {
        const stage = stageFor(hop.to);
        const [cstate, ctext] = contentStateText(stage?.content?.state);
        const done = stage?.clusterUpdated === "attested";
        const open = true;
        return (
          <section className={`card upgrade-update${hop.index === nextIndex ? " upgrade-update-next" : ""}`} key={`${hop.from}-${hop.to}`} aria-labelledby={`upgrade-ins-hop-${plan.id}-${hop.index}`}>
            <div className="upgrade-update-head">
              <h4 id={`upgrade-ins-hop-${plan.id}-${hop.index}`}>Update {hop.index + 1} · {hop.from} → {hop.to} {hop.conditional ? <span className="upgrade-badge" data-state="WARNING">⚠ known risk</span> : null}</h4>
              <span className="upgrade-badge" data-state={done ? "ATTESTED" : hop.index === nextIndex ? "PENDING" : "NOT_CHECKED"}>{done ? "you marked it completed" : hop.index === nextIndex ? "next" : "later"}</span>
              <span className="upgrade-badge" data-state={cstate} title="The content this update needs, in your registry">content: {stage ? ctext : "no stage"}</span>
            </div>
            {!allDone && hop.index > nextIndex ? <p className="note upgrade-preview-later" role="note">Preview: update {nextIndex + 1} is next. Reading this update marks nothing completed.</p> : null}
            {open ? (
              <>
                {(() => {
                  // D05 (owner QA delta 2026-12-01): one chronological checklist per update — what must be true first
                  // (blockers with their fix, what is still unchecked, the operator steps that come BEFORE the platform
                  // update), then the update, then what follows it (operator steps AFTER, then your confirmation).
                  const isOpBefore = (st) => /^Operators before updating/.test(st.title);
                  const isOpAfter = (st) => /^Operators after updating/.test(st.title);
                  const before = hop.steps.filter(isOpBefore);
                  const after = hop.steps.filter(isOpAfter);
                  const core = hop.steps.filter((st) => !isOpBefore(st) && !isOpAfter(st));
                  const checks = ready?.checks || [];
                  const blocked = checks.filter((c) => c.state === "BLOCKED" && c.group !== "mirror");
                  const contentTodo = checks.filter((c) => c.group === "content" && c.state !== "VERIFIED" && c.id === `content-${stage?.id}`);
                  const unchecked = checks.filter((c) => c.group === "cluster" && c.state === "NOT_CHECKED");
                  const statements = unchecked.filter((c) => ready?.attestable?.[c.id]);
                  const warnings = checks.filter((c) => c.group === "cluster" && c.state === "WARNING");
                  return (
                    <>
                      <div className="upgrade-hop-check" role="group" aria-label={`Before update ${hop.index + 1}`}>
                        <p><strong>1 · Before you start</strong></p>
                        <ul className="upgrade-hop-prereqs">
                          {blocked.map((c) => <li key={c.id}><span className="upgrade-badge" data-state="BLOCKED">✕ blocked</span> <strong>{c.title}:</strong> {c.detail}</li>)}
                          {contentTodo.map((c) => <li key={c.id}><span className="upgrade-badge" data-state="PENDING">to do</span> <strong>{c.title}:</strong> {c.detail}</li>)}
                          {warnings.map((c) => <li key={c.id}><span className="upgrade-badge" data-state="WARNING">⚠</span> <strong>{c.title}:</strong> {c.detail}</li>)}
                          {unchecked.length ? <li><span className="upgrade-badge" data-state="NOT_CHECKED">? {unchecked.length} not checked</span> Not checked is not ready: the readiness command below checks {unchecked.length - statements.length ? "most of them" : "none of them"}{statements.length ? `; ${statements.length} need${statements.length === 1 ? "s" : ""} your statement (${statements.map((c) => c.title).join(", ")})` : ""}. <Button variant="tertiary" className="mini" onClick={() => { setSection("before"); setTimeout(() => document.getElementById(`upgrade-ready-cluster-${plan.id}`)?.scrollIntoView?.({ block: "start" }), 50); }}>Open every check</Button></li> : null}
                          {!blocked.length && !contentTodo.length && !warnings.length && !unchecked.length && ready ? <li><span className="upgrade-badge" data-state="VERIFIED">no open checks</span></li> : null}
                        </ul>
                        {before.length ? <ol className="upgrade-steps upgrade-ops-before">{before.map((st) => <Step key={st.title} step={st} />)}</ol> : null}
                        <p className="subtle">Run the read-only readiness check on the disconnected side, where <code>oc</code> is logged in:</p>
                        <Command cmd={{ label: "Readiness check for this update", text: readinessCommand(hop, m.hops.length, method, plan.strategy) }} />
                        <p className="subtle">It prints <strong>Ready</strong> (automated checks passed — still confirm the manual items it lists), <strong>Not ready</strong> (what failed and how to fix it, then run it again) or <strong>Unable to confirm</strong> (for example no <code>oc</code> login or missing permission). Nothing has to be brought back.</p>
                      </div>
                      <p><strong>2 · Update</strong> <span className="subtle">({core.length} step{core.length === 1 ? "" : "s"}, {m.osus === false ? <>route channel {hop.channel} — no channel change without OSUS</> : <>channel {hop.channel}</>})</span></p>
                      <ol className="upgrade-steps">{core.map((st) => <Step key={st.title} step={st} />)}</ol>
                      <p><strong>3 · After the update</strong></p>
                      {after.length ? <ol className="upgrade-steps upgrade-ops-after">{after.map((st) => <Step key={st.title} step={st} />)}</ol> : null}
                      <p className="subtle">Cluster evidence: {clusterVersion ? `the uploaded readiness file shows ${clusterVersion}.` : "none uploaded."}</p>
                      {stage ? (
                        <label className="toggle-row upgrade-attest">
                          <input type="checkbox" checked={done} onChange={async (e) => onPlanChanged(await setClusterProgress(plan.id, stage.id, e.target.checked ? "attested" : "none"))} />
                          <span><strong>Confirm:</strong> I have completed this update to {hop.to}. <em className="subtle">(Your statement — Architect never infers it and never checks the cluster. Opening a later update to read it does not mark anything completed.)</em></span>
                        </label>
                      ) : null}
                    </>
                  );
                })()}
              </>
            ) : null}
          </section>
        );
      })}
      {active === "finish" ? (
        <section className="card upgrade-ins-section" aria-labelledby={`upgrade-ins-finish-${plan.id}`}>
          <h4 id={`upgrade-ins-finish-${plan.id}`}>Finish: after the last update</h4>
          {m.after.length ? <ol className="upgrade-steps">{m.after.map((st) => <Step key={st.title} step={st} />)}</ol> : <p className="subtle">Nothing more is needed after the last update.</p>}
        </section>
      ) : null}
      {activeIdx < sections.length - 1 ? <div className="actions upgrade-ins-next"><Button variant="secondary" onClick={() => go(sections[activeIdx + 1].key)}>Next: {sections[activeIdx + 1].label}</Button></div> : null}
      <p className="subtle upgrade-instructions-foot">
        Never used by these instructions: {data.never.join(", ")}.{" "}
        The offline transfer already carries these instructions (plan/instructions/).{" "}
        <Button variant="tertiary" className="mini" onClick={() => downloadText(`${fileBase}.md`, instructionsMarkdown(data, method), "text/markdown")}>Download a copy</Button>
      </p>
    </div>
  );
}
