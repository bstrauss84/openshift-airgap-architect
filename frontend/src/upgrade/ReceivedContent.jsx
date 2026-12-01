/**
 * OpenShift Airgap Architect - Upgrade › Choose content on a RECEIVED plan (owner QA delta D02, 2026-12-01).
 *
 * A received plan's content is the verified transfer: each stage's imageset-config.yaml, checked when it was received.
 * The editable selection and the local catalog scans are not involved (a received stage profile has no editable
 * selection), so showing "0 operators selected · 0 of 3 catalogs loaded" made it look as if the transfer lost its
 * operators. This view shows what each received stage carries, from the server's reading of that verified file, and
 * offers no control that could change it.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import Button from "../components/Button.jsx";
import SideBadge from "./SideBadge.jsx";

const when = (t) => (t ? new Date(t).toLocaleString() : null);

export default function ReceivedContent({ plan, views, onPreviewStage = null }) {
  const [open, setOpen] = useState(() => new Set());
  const toggle = (id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <section className="card upgrade-received-content" aria-labelledby={`upgrade-received-content-${plan.id}`}>
      <div className="upgrade-card-head">
        <h3 id={`upgrade-received-content-${plan.id}`}>Received content (verified transfer)</h3>
        <SideBadge side="disconnected" />
      </div>
      <p className="subtle">
        What each stage carries, read from the configuration in its received transfer (checked when it was received). It is
        not a catalog scan on this server and cannot be edited here: to change the content, change the plan on the connected
        side and carry a new transfer.
      </p>
      <ul className="upgrade-received-stages">
        {views.map((v) => {
          const rc = v.receivedContent;
          const ops = rc?.operators || [];
          const imgs = rc?.additionalImages || [];
          return (
            <li key={v.id} className="upgrade-received-stage">
              <div className="upgrade-received-stage-head">
                <strong>Stage {v.id.slice(1)} · {v.release}</strong>
                {!rc ? <span className="subtle">No transfer for this stage has been received on this server yet.</span>
                  : rc.problem ? <span className="upgrade-badge" data-state="BLOCKED">{rc.problem}</span>
                  : <span className="subtle">OpenShift {rc.release || v.release} · {ops.length} operator{ops.length === 1 ? "" : "s"} · {imgs.length} extra image{imgs.length === 1 ? "" : "s"}{rc.receivedAt ? ` · received ${when(rc.receivedAt)}` : ""}</span>}
                <span className="upgrade-received-stage-actions">
                  {rc && !rc.problem && (ops.length || imgs.length) ? <Button variant="tertiary" className="mini" aria-expanded={open.has(v.id)} onClick={() => toggle(v.id)}>{open.has(v.id) ? "Hide list" : "Show list"}</Button> : null}
                  {rc && !rc.problem && onPreviewStage ? <Button variant="tertiary" className="mini" onClick={() => onPreviewStage(v.id)}>Show YAML</Button> : null}
                </span>
              </div>
              {open.has(v.id) && rc && !rc.problem ? (
                <div className="upgrade-received-stage-list">
                  {ops.length ? <ul>{ops.map((o) => <li key={`${o.catalog}|${o.name}`}><code>{o.name}</code> <span className="subtle">{o.channels.join(", ")}{o.minVersion || o.maxVersion ? ` · ${o.minVersion || "…"}–${o.maxVersion || "…"}` : ""} · {o.catalog.replace(/^registry\.redhat\.io\/redhat\//, "")}</span></li>)}</ul> : null}
                  {imgs.length ? <><p className="subtle">Extra images:</p><ul>{imgs.map((i) => <li key={i}><code>{i}</code></li>)}</ul></> : null}
                  {rc.configSha256 ? <p className="subtle">Configuration SHA-256 <code>{rc.configSha256.slice(0, 16)}…</code> (from plan <code>{rc.planId}</code>).</p> : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
