/**
 * Shared catalog scan status cards (v2.4.0 U5c-1). Display only.
 *
 * One card per operator catalog: the catalog name, a text badge that states what is known about its scan, and an
 * optional detail line. Loaded on demand through components/LazyCatalogStatus.jsx (its own small chunk), so no
 * workflow's eager bundle carries it. The design is Upgrade's scan row (`.upgrade-scan-row` box, `.upgrade-badge[data-state]`
 * badge), approved by the owner at the U5c inventory. The badge is always words, so colour is never the only signal.
 *
 * This component owns no polling, session, credential, cancellation or navigation logic. Each workflow builds the plain
 * `{ id, label, state, percent, detail }` items with its own adapter from the job statuses it already has
 * (Install: shared/installCatalogScanStatus.js; Mirroring: mirroring/catalogScanStatus.js; Upgrade:
 * upgrade/routeCatalogScanStatus.js).
 *
 * States (the badge text and its data-state token):
 *   queued       "Waiting to start"         PENDING      the job exists but has not started, or is not known yet
 *   running      "Scanning… N%"             PENDING      the only state that shows a percentage
 *   checking     "Checking status…"         PENDING      the job could not be read just now; retried
 *   stopping     "Stopping…"                PENDING      a stop was asked for and is not confirmed yet
 *   completed    "Scanned"                  VERIFIED     the job finished (the detail says what is loaded)
 *   nothingLoaded "Finished, nothing loaded" WARNING      the job finished but no operators from it are loaded here
 *   cancelled    "Stopped"                  NOT_CHECKED
 *   failed       "Failed"                   WARNING
 *   missing      "No longer on the server"  WARNING      the job answered 404
 *   unconfirmed  "Stop not confirmed"       WARNING      after a stop, the server still reports it running
 *   notScanned   "Not scanned"              NOT_CHECKED
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useEffect, useRef, useState } from "react";
import Button from "./Button.jsx";

export const CATALOG_STATUS_STATES = Object.freeze({
  queued: { badge: "Waiting to start", tone: "PENDING" },
  running: { badge: "Scanning…", tone: "PENDING" },
  checking: { badge: "Checking status…", tone: "PENDING" },
  stopping: { badge: "Stopping…", tone: "PENDING" },
  completed: { badge: "Scanned", tone: "VERIFIED" },
  nothingLoaded: { badge: "Finished, nothing loaded", tone: "WARNING" },
  cancelled: { badge: "Stopped", tone: "NOT_CHECKED" },
  failed: { badge: "Failed", tone: "WARNING" },
  missing: { badge: "No longer on the server", tone: "WARNING" },
  unconfirmed: { badge: "Stop not confirmed", tone: "WARNING" },
  notScanned: { badge: "Not scanned", tone: "NOT_CHECKED" },
});

/** The badge text for an item. A percentage appears only while the job is actually running. */
export function catalogStatusBadge({ state, percent }) {
  const def = CATALOG_STATUS_STATES[state] || CATALOG_STATUS_STATES.notScanned;
  if (state === "running" && Number.isFinite(percent)) return `${def.badge} ${Math.max(0, Math.min(100, Math.round(percent)))}%`;
  return def.badge;
}

/**
 * `action` (optional, v2.4.0 U5c-4): `{ label, ariaLabel, jobId, onClick }` from shared/operationsLink.js
 * viewJobAction, the "View job in Operations" link. The workflow decides whether its Operations view lists the job;
 * the card only renders the button.
 */
export function CatalogStatusCard({ label, state, percent, detail, subject, action }) {
  const def = CATALOG_STATUS_STATES[state] || CATALOG_STATUS_STATES.notScanned;
  return (
    <li className="catalog-status-card" data-state={def.tone} data-status={state}>
      <div className="catalog-status-main">
        <strong>{label}</strong>
        <span className="upgrade-badge catalog-status-badge" data-state={def.tone}>{catalogStatusBadge({ state, percent })}</span>
        {action ? (
          <Button variant="secondary" className="mini catalog-status-action" aria-label={action.ariaLabel || action.label} data-job-id={action.jobId} onClick={action.onClick}>
            {action.label}
          </Button>
        ) : null}
      </div>
      {subject ? <div className="catalog-status-subject"><code>{subject}</code></div> : null}
      {detail ? <div className="subtle catalog-status-detail">{detail}</div> : null}
    </li>
  );
}

/** What a transition announces: the state in words, never a percentage. */
const spoken = (item) => `${item.label}: ${(CATALOG_STATUS_STATES[item.state] || CATALOG_STATUS_STATES.notScanned).badge}`;

/**
 * Announces state TRANSITIONS only (v2.4.0 U5c-2, owner decision): "Red Hat: Scanned", "Certified: Failed". A
 * percentage moving, or a detail line changing, is not announced. Nothing is announced for the states present when
 * it first renders. Visually hidden; keep it mounted where a collapsed section would otherwise remove it.
 * @param {{ items: Array<{id: string, label: string, state: string}> }} props
 */
export function CatalogStatusAnnouncer({ items }) {
  const previous = useRef(null);
  const [message, setMessage] = useState("");
  const key = items.map((i) => `${i.id}:${i.state}`).join("|");
  useEffect(() => {
    const before = previous.current;
    previous.current = Object.fromEntries(items.map((i) => [i.id, i.state]));
    if (!before) return;
    const changed = items.filter((i) => before[i.id] !== i.state);
    if (changed.length) setMessage(changed.map(spoken).join(". ") + ".");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{message}</div>;
}

/**
 * The list: a labelled group of cards, plus (unless `announce` is false) the transition announcer. The cards
 * themselves are not a live region, so a percentage update is never read out.
 * `subject` (optional) is shown as code under the name, e.g. the catalog image. `compact` tightens the spacing where
 * the list sits inside another row (Upgrade's "Catalog images").
 * @param {{ items: Array<{id: string, label: string, state: string, percent?: number, detail?: string, subject?: string}>, intro?: React.ReactNode, label?: string, announce?: boolean, compact?: boolean }} props
 */
export default function CatalogStatusList({ items, intro = null, label = "Catalog scan status", announce = true, compact = false }) {
  return (
    <div className={`catalog-status-region${compact ? " is-compact" : ""}`} role="group" aria-label={label}>
      {intro}
      <ul className="catalog-status-list">
        {items.map((item) => (
          <CatalogStatusCard key={item.id} label={item.label} state={item.state} percent={item.percent} detail={item.detail} subject={item.subject} action={item.action} />
        ))}
      </ul>
      {announce ? <CatalogStatusAnnouncer items={items} /> : null}
    </div>
  );
}
