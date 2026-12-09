/**
 * OpenShift Airgap Architect - Mirroring profile workspace (v2.2.0 M2)
 *
 * The open profile: what it contains, the platform release when platform
 * content is selected, and where its data lives on the server. Sections that
 * later tranches deliver say so plainly instead of rendering controls that do
 * nothing.
 *
 * @author Bill Strauss
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Button from "../components/Button.jsx";
import CollapsibleSection from "../components/CollapsibleSection.jsx";
import PlatformReleaseSection from "./PlatformReleaseSection.jsx";
import OperatorsSection from "./OperatorsSection.jsx";
import AdditionalImagesEditor from "./AdditionalImagesEditor.jsx";
import ImportedFilesCard from "./ImportedFilesCard.jsx";
import { contentLabel } from "./mirroringCopy.js";
import { fetchOperations } from "./mirroringApi.js";

// Run controls (M5) load on demand: they are only needed once a profile is open.
const MirroringRunPanel = React.lazy(() => import("./MirroringRunPanel.jsx"));

/**
 * Where the profile stands (M4, M5), in the order a user must act:
 * needs review -> not ready -> structure valid, catalogs not verified ->
 * ready to mirror to disk. Structural validity is never shown as proof that
 * packages or channels exist.
 */
export const profileStatus = (profile) => {
  const readiness = profile.readiness || [];
  if (profile.kind === "received") {
    return profile.received?.length
      ? { key: "ready", label: "Received — ready for disk to mirror", detail: "Load the received transfer into your registry below. Its content is the transfer's and is not edited here." }
      : { key: "not-ready", label: "Waiting for a transfer", detail: "Receive a transfer from the low side below." };
  }
  if (readiness.some((r) => r.code === "IMPORT_REVIEW_REQUIRED" || r.code === "CATALOG_PLATFORM_MINOR_CONFLICT")) {
    return { key: "review", label: "Needs review", detail: "Resolve the items marked below before this profile can be generated." };
  }
  if (readiness.length) return { key: "not-ready", label: "Not ready", detail: "Complete the items listed below." };
  const ops = profile.content.operators ? profile.operators.selected.filter((op) => op.catalogImage && op.defaultChannel) : [];
  const missing = ops.filter((op) => op.verification && ["package-not-found", "channel-not-found"].includes(op.verification.status));
  if (missing.length) {
    return {
      key: "review",
      label: "Needs review — not in the live catalogs",
      detail: `${missing.length} operator(s) were not found with their channel in the live catalogs at the last check. Change the selection or check again; mirroring is blocked until then.`
    };
  }
  const unverified = ops.filter((op) => op.verifiedMinor !== profile.operators.catalogMinor);
  if (unverified.length) {
    return {
      key: "awaiting-verification",
      label: "Structure valid — catalogs not verified",
      detail: `${unverified.length} operator(s) have not been seen in the OpenShift ${profile.operators.catalogMinor} catalogs yet. Use Check catalogs below; on a machine without internet access this cannot be checked here, so verify on a connected machine before mirroring.`
    };
  }
  return { key: "ready", label: "Structure valid — ready to mirror to disk", detail: "Run the preflight below, then mirror to disk." };
};

/** What the generated file will contain, per content type (selected / not selected / unresolved). */
const contentRows = (profile) => {
  const c = profile.content;
  const ops = profile.operators?.selected || [];
  const resolved = ops.filter((op) => op.catalogImage && op.defaultChannel).length;
  return [
    ["OpenShift platform", c.platform
      ? (profile.platform.release.patchVersion
        ? `Included: release ${profile.platform.release.patchVersion}${profile.platform.version.locked ? " (locked)" : " (not locked yet)"}`
        : "Selected: no release chosen yet")
      : "Not selected"],
    ["Operators", c.operators
      ? `Catalog ${profile.operators.catalogMinor || "not chosen"}: ${resolved} included${ops.length - resolved ? `, ${ops.length - resolved} not resolved (left out)` : ""}`
      : "Not selected"],
    ["Additional images", c.additionalImages ? `${profile.additionalImages.length} included` : "Not selected"],
    ...(profile.options?.archiveSize ? [["Archive size", `${profile.options.archiveSize} GiB per archive file`]] : [])
  ];
};

/** A profile created from a low-side transfer (M6): where it came from; nothing to edit. */
const ReceivedOrigin = ({ profile }) => {
  const o = profile.origin;
  const latest = profile.received?.at(-1);
  return (
    <dl className="mirroring-paths mirroring-content-summary" aria-label="Received from">
      <dt>Low-side profile</dt><dd>{o.profileName || o.profileId} ({o.profileId})</dd>
      <dt>First plan</dt><dd>{o.planId}</dd>
      {latest ? <><dt>Latest transfer</dt><dd>{latest.planId}: {latest.summary || "content as recorded"}</dd></> : null}
      {latest?.toolVersion ? <><dt>Made with</dt><dd>oc-mirror {latest.toolVersion}</dd></> : null}
    </dl>
  );
};

const STATUS_WORDS = { queued: "Queued", running: "Running", completed: "Completed", completed_with_warnings: "Completed with warnings", failed: "Failed", cancelled: "Stopped" };

/** The selected tab per profile, for this page (switching profiles and back keeps it). */
const tabMemory = new Map();

/**
 * The workspace's tabs (R-UX01): one per selected content type plus Run &
 * transfers; a single-content profile gets Content | Run & transfers; a
 * received profile has nothing to edit, so no tabs.
 */
export const workspaceTabs = (profile) => {
  if (profile.kind === "received") return [];
  const c = profile.content;
  const ops = profile.operators?.selected?.length || 0;
  const imgs = profile.additionalImages?.length || 0;
  const content = [
    c.platform ? { id: "platform", label: "Platform" } : null,
    c.operators ? { id: "operators", label: `Operators · ${ops}` } : null,
    c.additionalImages ? { id: "additionalImages", label: `Additional images · ${imgs}` } : null
  ].filter(Boolean);
  const run = { id: "run", label: "Run & transfers" };
  if (content.length <= 1) return [{ id: "content", label: "Content", single: content[0]?.id || null }, run];
  return [...content, run];
};

/** Which tab (and element) a readiness item belongs to. */
export const readinessTarget = (profile, item) => {
  const tabs = workspaceTabs(profile);
  const tabFor = (contentId) => (tabs.some((t) => t.id === contentId) ? contentId : tabs.some((t) => t.single === contentId) ? "content" : null);
  const p = String(item.path || "");
  if (p === "platform.version.locked") return { tab: tabFor("platform"), target: `mirroring-lock-${profile.id}`, fallback: `mirroring-release-${profile.id}`, label: "Go to release lock" };
  if (p.startsWith("platform")) return { tab: tabFor("platform"), target: `mirroring-release-${profile.id}`, label: "Go to the release" };
  if (p.startsWith("operators")) return { tab: tabFor("operators"), target: `mirroring-operators-heading-${profile.id}`, label: "Go to operators" };
  if (p.startsWith("additionalImages")) return { tab: tabFor("additionalImages"), target: `mirroring-images-${profile.id}`, label: "Go to additional images" };
  if (p.startsWith("imports.")) return { tab: null, target: `mirroring-imports-${profile.id}`, label: "Go to the imported file" };
  return null;
};

/** Problems per tab, for the badge (visible blockers survive the tabs). */
const blockersPerTab = (profile) => {
  const out = {};
  for (const r of profile.readiness || []) {
    const t = readinessTarget(profile, r)?.tab;
    if (t) out[t] = (out[t] || 0) + 1;
  }
  return out;
};

/** The element that scrolls the page around `el` (Mirroring: #mirroring-main), or null. */
const scrollParentOf = (el) => {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    if (n.id === "mirroring-main" || n.id === "upgrade-main") return n;
    const oy = typeof window !== "undefined" ? window.getComputedStyle(n).overflowY : "";
    if (/(auto|scroll)/.test(oy) && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
};

/**
 * After a deliberate tab switch (owner, 2026-11-03): if the reader had scrolled
 * past the tab row, bring the row back to its natural place right under the
 * sticky header, so the new panel starts directly beneath it — a short panel
 * no longer leaves an empty screen. Near the top nothing moves. `anchor` is a
 * zero-height marker just above the (sticky) tab row, so it shows where the
 * row sits in the flow. Instant: no animation to reduce or wait for.
 * `align` (v2.4.0 U4, the bottom Previous / Next): the reader asked for the next section from the footer, so the tab
 * row is also brought UP to just under the sticky header when it sits further down the page (on a phone the profile
 * list stacks above the workspace and the new panel would otherwise stay out of sight).
 * @returns {boolean} whether it scrolled
 */
export function revealTabStart(anchor, { align = false } = {}) {
  const main = scrollParentOf(anchor);
  if (!anchor || !main) return false;
  const headerH = parseFloat(window.getComputedStyle(anchor).getPropertyValue("--mirroring-header-h")) || 0;
  const offset = anchor.getBoundingClientRect().top - (main.getBoundingClientRect().top + headerH);
  if (align && offset > 1) { main.scrollTop = main.scrollTop + offset; return true; }
  if (offset >= -1) return false; // the row is still in its own place: keep the reader's position
  main.scrollTop = Math.max(0, main.scrollTop + offset);
  return true;
}

/** Width of the overflow fade at each end of the tab row (keep in step with styles.css `.mirroring-tabs.is-overflow`). */
export const TAB_FADE_PX = 32;

/**
 * v2.4.0 U5d-3 (owner decision D-U5d-6): the section tab row scrolls sideways when the tabs do not fit (phones). It
 * shows a fade only on a side where more tabs are hidden, and keeps the selected tab fully visible, clear of the fade,
 * whenever the selection changes (click, arrow keys or the bottom footer); a fade never covers the selected tab.
 * Horizontal only: the page never scrolls.
 * @returns {{ more: { start: boolean, end: boolean } }}
 */
export function useTabRowOverflow(rowRef, activeKey, layoutKey) {
  const [more, setMore] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const max = row.scrollWidth - row.clientWidth;
    let start = row.scrollLeft > 1;
    let end = max - row.scrollLeft > 1;
    // A fade never covers the selected tab's label: on a very narrow screen, where the tab cannot clear both fades,
    // the fade on that side is left out (the clipped neighbouring tab still shows there is more).
    const tab = row.querySelector('[role="tab"][aria-selected="true"]');
    if (tab && tab.offsetWidth + 2 * TAB_FADE_PX > row.clientWidth) {
      const left = tab.offsetLeft - row.scrollLeft;
      const right = left + tab.offsetWidth;
      if (left < TAB_FADE_PX - 1) start = false;
      if (right > row.clientWidth - TAB_FADE_PX + 1) end = false;
    }
    setMore((cur) => (cur.start === start && cur.end === end ? cur : { start, end }));
  }, [rowRef]);
  useLayoutEffect(() => {
    const row = rowRef.current;
    const tab = row?.querySelector('[role="tab"][aria-selected="true"]');
    if (row && tab && row.scrollWidth > row.clientWidth) {
      const left = tab.offsetLeft; // the row is positioned (sticky), so this is relative to it and ignores its scroll
      const right = left + tab.offsetWidth;
      const first = tab === row.querySelector('[role="tab"]');
      const last = tab === [...row.querySelectorAll('[role="tab"]')].pop();
      if (first) row.scrollLeft = 0;
      else if (last) row.scrollLeft = row.scrollWidth;
      else if (tab.offsetWidth + 2 * TAB_FADE_PX > row.clientWidth) row.scrollLeft = Math.max(0, left - (row.clientWidth - tab.offsetWidth) / 2);
      else if (left - TAB_FADE_PX < row.scrollLeft) row.scrollLeft = Math.max(0, left - TAB_FADE_PX);
      else if (right + TAB_FADE_PX > row.scrollLeft + row.clientWidth) row.scrollLeft = right + TAB_FADE_PX - row.clientWidth;
    }
    measure();
  }, [rowRef, activeKey, layoutKey, measure]);
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    row.addEventListener("scroll", measure, { passive: true });
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    ro?.observe(row);
    return () => { row.removeEventListener("scroll", measure); ro?.disconnect(); };
  }, [rowRef, measure, layoutKey]);
  return { more };
}

/**
 * This profile's newest operation, polled while the profile is open (R-UX08; one poll shared by the compact summary
 * badge and the full line in "Profile details & activity", v2.4.0 U5b). undefined while loading, null for none.
 */
function useLatestActivity(profileId) {
  const [latest, setLatest] = useState(undefined);
  useEffect(() => {
    let cancelled = false;
    let timer = null;
    const load = async () => {
      try {
        const data = await fetchOperations();
        if (cancelled) return;
        const mine = (data.operations || []).filter((o) => o.profileId === profileId);
        const newest = mine[0] || null;
        setLatest(newest);
        timer = setTimeout(load, newest && ["queued", "running"].includes(newest.status) ? 4000 : 15000);
      } catch {
        if (!cancelled) setLatest((cur) => (cur === undefined ? null : cur));
      }
    };
    load();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [profileId]);
  return latest;
}

/** One line about this profile's newest operation; the full history is in Operations (R-UX08). */
function LatestActivity({ latest, onShowOperation }) {
  if (latest === undefined) return null;
  return (
    <p className="subtle mirroring-latest-activity" role="status">
      {latest
        ? <><strong>Latest activity:</strong> {latest.title || latest.kind} · {STATUS_WORDS[latest.status] || latest.status} · {new Date(Number(latest.startedAt || latest.createdAt)).toLocaleString()}{" "}</>
        : <>No activity yet. Scans, catalog checks, runs and transfers of this profile are listed in Operations.{" "}</>}
      {latest && onShowOperation ? <Button variant="secondary" className="mini" onClick={() => onShowOperation(latest.jobId)}>View in Operations</Button> : null}
    </p>
  );
}

const ACTIVITY_STATE = { queued: "PENDING", running: "PENDING", completed: "VERIFIED", completed_with_warnings: "WARNING", failed: "BLOCKED", cancelled: "NOT_CHECKED" };

/** The compact summary's one line: release (or catalog), content counts, and where the profile comes from. */
const summaryLine = (profile) => {
  const c = profile.content;
  const parts = [];
  if (profile.kind === "received") parts.push(`Received from ${profile.origin?.profileName || profile.origin?.profileId || "the low side"}`);
  if (c.platform) {
    const v = profile.platform?.release?.patchVersion;
    parts.push(v ? `OpenShift ${v} ${profile.platform.version?.locked ? "(locked)" : "(not locked)"}` : "OpenShift release not chosen");
  } else if (c.operators) {
    parts.push(profile.operators?.catalogMinor ? `Catalog OpenShift ${profile.operators.catalogMinor}` : "Catalog not chosen");
  }
  if (profile.ownedBy?.workflow === "upgrade") parts.push("release set by its Upgrade plan");
  if (c.operators) parts.push(`Operators ${profile.operators?.selected?.length || 0}`);
  if (c.additionalImages) parts.push(`Additional images ${profile.additionalImages?.length || 0}`);
  return parts.join(" · ");
};

/** The readiness / status badge of the compact summary (state colours from the shared Upgrade badges). */
const readinessBadge = (profile, status) => {
  const n = (profile.readiness || []).length;
  if (profile.kind !== "received" && n) return { state: "WARNING", text: `● ${n} to fix`, opens: true };
  if (status.key === "review") return { state: "WARNING", text: "● Needs review", opens: true };
  if (status.key === "awaiting-verification") return { state: "PENDING", text: "Catalogs not verified", opens: true };
  if (status.key === "ready") return { state: "VERIFIED", text: profile.kind === "received" ? "✓ Received — ready" : "✓ Ready", opens: false };
  return { state: "NOT_CHECKED", text: status.label, opens: true };
};

/** "Profile details & activity" open or closed, per profile, for this page (collapsed by default). */
const detailsMemory = new Map();
/** Tests only: what a page reload does. */
export const _resetProfileDetailsMemoryForTests = () => detailsMemory.clear();

const ProfileWorkspace = ({ profile, onEditContent, onDelete, onProfileChanged, onProfilesChanged = null, onShowOperation = null, focusRequest = null, onNavModel = null }) => {
  const c = profile.content;
  const status = profileStatus(profile);
  const received = profile.kind === "received";
  const tabs = workspaceTabs(profile);
  const [tab, setTabState] = useState(() => {
    const remembered = tabMemory.get(profile.id);
    return tabs.some((t) => t.id === remembered) ? remembered : tabs[0]?.id || null;
  });
  // Content changed (e.g. a type removed): fall back to the first tab.
  const activeTab = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id || null;
  const setTab = useCallback((id) => { tabMemory.set(profile.id, id); setTabState(id); }, [profile.id]);
  // Deliberate tab activations (click, keyboard) reveal the new panel's start; programmatic
  // switches (Go to, focus requests) scroll to their own target instead.
  const tabAnchorRef = useRef(null);
  const [revealRequest, setRevealRequest] = useState({ n: 0, align: false });
  const activateTab = useCallback((id) => { setTab(id); setRevealRequest((r) => ({ n: r.n + 1, align: false })); }, [setTab]);
  // From the bottom footer: the same activation, and the new section is always brought into view (U4).
  const activateFromFooter = useCallback((id) => { setTab(id); setRevealRequest((r) => ({ n: r.n + 1, align: true })); }, [setTab]);
  useLayoutEffect(() => { if (revealRequest.n) revealTabStart(tabAnchorRef.current, { align: revealRequest.align }); }, [revealRequest]);
  const tabRefs = useRef({});
  const blockers = blockersPerTab(profile);
  const tabRowRef = useRef(null);
  const { more: tabsMore } = useTabRowOverflow(tabRowRef, activeTab, `${tabs.map((t) => t.id).join("|")}|${JSON.stringify(blockers)}`);
  const latest = useLatestActivity(profile.id);
  const badge = readinessBadge(profile, status);
  const detailsId = `mirroring-profile-details-${profile.id}`;
  const [detailsOpen, setDetailsOpenState] = useState(() => detailsMemory.get(profile.id) === true);
  const setDetailsOpen = useCallback((open) => { detailsMemory.set(profile.id, open); setDetailsOpenState(open); }, [profile.id]);
  // The readiness badge opens the details and brings what needs attention into view (focus moves there).
  const [revealNonce, setRevealNonce] = useState(0);
  const revealReadiness = useCallback(() => { setDetailsOpen(true); setRevealNonce((n) => n + 1); }, [setDetailsOpen]);
  useEffect(() => {
    if (!revealNonce) return;
    const el = document.getElementById(`mirroring-readiness-${profile.id}`) || document.getElementById(detailsId);
    if (!el) return;
    el.scrollIntoView?.({ block: "nearest" });
    if (el.tabIndex < 0 && el.id === detailsId) el.setAttribute("tabindex", "-1");
    el.focus?.({ preventScroll: true });
    // Visible even when the details were already open and the list already in view (owner QA: a click that only moved
    // focus looked like it did nothing). The focus ring stays while focused; the brief highlight replays on each click.
    el.classList.remove("is-revealed");
    void el.offsetWidth; // restart the highlight
    el.classList.add("is-revealed");
  }, [revealNonce, profile.id, detailsId]);

  // v2.4.0 U4: the shell's bottom Previous / Next footer navigates these same tabs. The tabs stay the owner of the
  // state (tabMemory, the active tab, every panel kept mounted); the footer only receives the sequence and activates a
  // tab as a click does, and brings the new section into view (revealTabStart align). A received profile has no tabs:
  // no footer.
  const navKey = tabs.map((t) => `${t.id}:${t.label}`).join("|");
  useEffect(() => {
    if (!onNavModel) return;
    onNavModel(received || !tabs.length ? null : { profileId: profile.id, tabs: tabs.map(({ id, label }) => ({ id, label })), active: activeTab, activate: activateFromFooter });
  }, [onNavModel, profile.id, received, navKey, activeTab, activateFromFooter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { onNavModel?.(null); }, [onNavModel]);

  /** Open the tab that holds `target`, then bring it into view and focus it. */
  const goTo = useCallback((where) => {
    if (!where) return;
    if (where.tab) setTab(where.tab);
    setTimeout(() => {
      // A disabled or not-yet-rendered control cannot take focus: use its section instead.
      let el = where.target ? document.getElementById(where.target) : null;
      if ((!el || el.disabled) && where.fallback) el = document.getElementById(where.fallback);
      if (!el) return;
      el.scrollIntoView?.({ block: "center" });
      if (typeof el.focus === "function") el.focus({ preventScroll: true });
    }, 0);
  }, [setTab]);

  // A request from outside (the YAML drawer's "Go to release lock").
  useEffect(() => {
    if (focusRequest?.profileId === profile.id) goTo(focusRequest);
  }, [focusRequest, profile.id, goTo]);

  const onTabKey = (e, index) => {
    const keys = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const next = tabs[(keys[e.key] + tabs.length) % tabs.length];
    activateTab(next.id);
    tabRefs.current[next.id]?.focus({ preventScroll: true });
  };

  const contentPanel = (id) => {
    if (id === "platform") return <div id={`mirroring-release-${profile.id}`} tabIndex={-1}><PlatformReleaseSection profile={profile} onProfileChanged={onProfileChanged} /></div>;
    if (id === "operators") return <OperatorsSection profile={profile} onProfileChanged={onProfileChanged} onProfilesChanged={onProfilesChanged} onShowOperation={onShowOperation} />;
    if (id === "additionalImages") return <div id={`mirroring-images-${profile.id}`} tabIndex={-1}><AdditionalImagesEditor profile={profile} onProfileChanged={onProfileChanged} /></div>;
    return null;
  };
  const runPanel = (
    <Suspense fallback={<section className="card"><p className="loading" role="status">Loading run controls…</p></section>}>
      <MirroringRunPanel profile={profile} onProfileChanged={onProfileChanged} onProfilesChanged={onProfilesChanged} onShowOperation={onShowOperation} />
    </Suspense>
  );

  return (
    <>
      {/* v2.4.0 U5b: a compact summary (name, release and counts, readiness, latest activity) with the full status,
          readiness explanations, activity and management actions in "Profile details & activity" (collapsed by
          default). Presentation only: the same data, the same "Go to" links, the same actions and confirmations. */}
      <section className="card mirroring-profile-summary" aria-labelledby="mirroring-profile-heading">
        <div className="mirroring-summary-head">
          <div className="mirroring-summary-title">
            <h3 id="mirroring-profile-heading" className="card-title">{profile.name}</h3>
            <p className="subtle mirroring-summary-line">{summaryLine(profile)}</p>
          </div>
          <div className="mirroring-summary-badges">
            {badge.opens
              ? <button type="button" className="upgrade-badge mirroring-summary-badge" data-state={badge.state} aria-controls={detailsId} onClick={revealReadiness} title="Show what needs attention">{badge.text}<span className="sr-only">{" "}— show details</span></button>
              : <span className="upgrade-badge" data-state={badge.state}>{badge.text}</span>}
            {profile.ownedBy?.workflow === "upgrade" ? <span className="upgrade-badge" data-state="ATTESTED">{`Upgrade stage ${profile.ownedBy.stageId?.slice(1) || ""}`.trim()}</span> : null}
            {latest === undefined ? null : latest
              ? <span className="upgrade-badge" data-state={ACTIVITY_STATE[latest.status] || "NOT_CHECKED"} title="Latest activity">{`${latest.title || latest.kind} · ${STATUS_WORDS[latest.status] || latest.status}`}</span>
              : <span className="upgrade-badge" data-state="NOT_CHECKED">No activity yet</span>}
          </div>
        </div>
        <CollapsibleSection title="Profile details & activity" wrapInCard={false} className="mirroring-summary-details" expanded={detailsOpen} onToggle={setDetailsOpen} bodyId={detailsId}>
          <p className="mirroring-status" role="status">
            <strong>Status: {status.label}.</strong> {status.detail}
          </p>
          {received ? <ReceivedOrigin profile={profile} /> : (
            <dl className="mirroring-paths mirroring-content-summary" aria-label="Generated content">
              {contentRows(profile).map(([k, v]) => (
                <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>
              ))}
            </dl>
          )}
          {profile.readiness?.length && !received ? (
            <div className="note mirroring-readiness-note" role="status" id={`mirroring-readiness-${profile.id}`} tabIndex={-1} onAnimationEnd={(e) => e.currentTarget.classList.remove("is-revealed")}>
              <strong>Before this profile&apos;s ImageSetConfiguration can be generated:</strong>
              <ul className="mirroring-readiness-list">
                {profile.readiness.map((r) => {
                  const where = readinessTarget(profile, r);
                  return (
                    <li key={`${r.path}:${r.code || ""}`}>
                      {r.message}{" "}
                      {where ? <Button variant="secondary" className="mini" onClick={() => goTo(where)}>{where.label}</Button> : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          <LatestActivity latest={latest} onShowOperation={onShowOperation} />
          <div className="actions">
            {!received ? <Button variant="secondary" onClick={onEditContent}>Change name or content</Button> : null}
            {/* v2.4.0 U5d-1 (D-U5d-4): outlined entry with an ellipsis, as Upgrade's "Delete plan…"; the filled red button stays in the confirmation. */}
            <Button variant="secondary" className="destructive" onClick={onDelete}>Delete profile…</Button>
          </div>
        </CollapsibleSection>
      </section>

      {!received ? <div id={`mirroring-imports-${profile.id}`} tabIndex={-1}><ImportedFilesCard profile={profile} onProfileChanged={onProfileChanged} /></div> : null}

      {tabs.length ? (
        <>
          <div ref={tabAnchorRef} className="mirroring-tabs-anchor" aria-hidden="true" />
          <div
            ref={tabRowRef}
            className={`mirroring-tabs is-overflow${tabsMore.start ? " has-more-start" : ""}${tabsMore.end ? " has-more-end" : ""}`}
            role="tablist"
            aria-label={`${profile.name}: sections`}
          >
            {tabs.map((t, index) => (
              <button
                key={t.id}
                ref={(el) => { tabRefs.current[t.id] = el; }}
                type="button"
                role="tab"
                id={`mirroring-tab-${profile.id}-${t.id}`}
                aria-selected={activeTab === t.id}
                aria-controls={`mirroring-tabpanel-${profile.id}-${t.id}`}
                tabIndex={activeTab === t.id ? 0 : -1}
                className={`mirroring-tab${activeTab === t.id ? " active" : ""}`}
                onClick={() => activateTab(t.id)}
                onKeyDown={(e) => onTabKey(e, index)}
              >
                {t.label}
                {blockers[t.id] ? <span className="mirroring-tab-badge"> · {blockers[t.id]} to fix</span> : null}
              </button>
            ))}
          </div>
          {tabs.map((t) => (
            // Every panel stays mounted (hidden, not removed): switching tabs keeps
            // typed values, running scans, checks and runs, and their polling.
            <div
              key={t.id}
              role="tabpanel"
              id={`mirroring-tabpanel-${profile.id}-${t.id}`}
              aria-labelledby={`mirroring-tab-${profile.id}-${t.id}`}
              hidden={activeTab !== t.id}
              className="mirroring-tabpanel"
            >
              {t.id === "run" ? runPanel : t.id === "content" ? contentPanel(t.single) : contentPanel(t.id)}
            </div>
          ))}
        </>
      ) : runPanel}
    </>
  );
};

export default ProfileWorkspace;
