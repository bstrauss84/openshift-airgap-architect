/**
 * Shared catalog scan status cards (v2.4.0 U5c-1). Display only.
 *
 * One card per operator catalog: the catalog name, a text badge that states what is known about its scan, and an
 * optional detail line. The design is Upgrade's scan row (`.upgrade-scan-row` box, `.upgrade-badge[data-state]`
 * badge), approved by the owner at the U5c inventory. The badge is always words, so colour is never the only signal.
 *
 * This component owns no polling, session, credential or cancellation logic. Each workflow builds the plain
 * `{ id, label, state, percent, detail }` items with its own adapter (Mirroring: mirroring/catalogScanStatus.js)
 * from the job statuses it already has. Only Mirroring uses it so far; Install and Upgrade keep their own rows
 * until they are migrated.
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
import React from "react";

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

export function CatalogStatusCard({ label, state, percent, detail }) {
  const def = CATALOG_STATUS_STATES[state] || CATALOG_STATUS_STATES.notScanned;
  return (
    <li className="catalog-status-card" data-state={def.tone} data-status={state}>
      <div className="catalog-status-main">
        <strong>{label}</strong>
        <span className="upgrade-badge catalog-status-badge" data-state={def.tone}>{catalogStatusBadge({ state, percent })}</span>
      </div>
      {detail ? <div className="subtle catalog-status-detail">{detail}</div> : null}
    </li>
  );
}

/**
 * The list, inside one polite live region so status changes are announced without moving focus.
 * @param {{ items: Array<{id: string, label: string, state: string, percent?: number, detail?: string}>, intro?: React.ReactNode, label?: string }} props
 */
export default function CatalogStatusList({ items, intro = null, label = "Catalog scan status" }) {
  return (
    <div className="catalog-status-region" role="status" aria-live="polite" aria-label={label}>
      {intro}
      <ul className="catalog-status-list">
        {items.map((item) => (
          <CatalogStatusCard key={item.id} label={item.label} state={item.state} percent={item.percent} detail={item.detail} />
        ))}
      </ul>
    </div>
  );
}
