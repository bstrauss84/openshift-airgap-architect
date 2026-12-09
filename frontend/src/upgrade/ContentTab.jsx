/**
 * OpenShift Airgap Architect - Upgrade › 2 Content (v2.3.0 UX correction).
 *
 * What will be mirrored for each release on the route. A stage is one release: its platform
 * release (fixed by the route) plus operators from THAT minor's catalog. Operator selection is
 * Mirroring's own experience, embedded per stage (Quick Picks, catalog scan, browse, selected
 * operators, version constraints, Live catalog check) — no second operator UI. The plan's single
 * credential context (D-2) supplies the Red Hat pull secret. "Import previous configuration"
 * suggests operators from earlier ImageSetConfigurations; it never proves what is installed.
 *
 * Mirroring the stages is a later step (Mirror); nothing here runs oc-mirror.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Button from "../components/Button.jsx";
import FieldLabelWithInfo from "../components/FieldLabelWithInfo.jsx";
import RouteImages, { StageImageExceptions } from "./RouteImages.jsx";
import StageDifferences from "./StageDifferences.jsx";
import { OPERATORS_RULE_HINT, CONTENT_BUTTONS_HINT, CELL_LEGEND_HINT } from "./upgradeCopy.js";
import Banner from "../components/Banner.jsx";
import Modal from "../components/Modal.jsx";
import CollapsibleSection from "../components/CollapsibleSection.jsx";
import OperatorsSection from "../mirroring/OperatorsSection.jsx";
import { fetchMirroring, updateProfile, verifyCatalogs, fetchJob } from "../mirroring/mirroringApi.js";
import { useSourceCredential } from "../mirroring/sourceCredentialSession.js";
import { useProfilePreview } from "../mirroring/useProfilePreview.js";
import PresetImporter, { SOURCE_TO_KIND } from "./OperatorsTab.jsx";
import OperatorMatrix, { availabilityText, routeRow } from "./OperatorMatrix.jsx";
import RouteCatalogScan from "./RouteCatalogScan.jsx";
import { useRouteScanSession } from "./routeScanSession.js";
import { buildScanPlan, scannedAt, isScanBusy } from "./routeCatalogs.js";
import { prepareStages, saveOperatorIntent, copyStageOperators, fetchStageConfig, fetchCatalogStatus, fetchChannelEvidence, syncRouteOperators, updatePlan } from "./upgradeApi.js";
import SideBadge from "./SideBadge.jsx";
import ReceivedContent from "./ReceivedContent.jsx";

export const checkTiming = { pollMs: 1500 };
export const downloadText = (name, text, type = "application/yaml") => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export default function ContentTab({ plan, onPlanChanged, onShowOperation = null, credentialKey = null, onPreviewFiles = null, onGoToStep = null, onPreviewStage = null, onStageShown = null, onProfilesSeen = null }) {
  const [profiles, setProfiles] = useState({});
  // Report every loaded or saved stage profile to the shell (live YAML preview), without re-running loads.
  const seenRef = useRef(onProfilesSeen);
  seenRef.current = onProfilesSeen;
  const loadEvidenceRef = useRef(null);
  const [selected, setSelected] = useState(plan.stages[0]?.id || null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [statusByMinor, setStatusByMinor] = useState({});
  const [statusLoaded, setStatusLoaded] = useState(() => new Set());
  const [channelEvidence, setChannelEvidence] = useState({});
  const [checkAll, setCheckAll] = useState(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [stageAdvOpen, setStageAdvOpen] = useState(false);
  // U04: what the last pick did, shown inside the picker (the table may be off screen).
  const [lastChange, setLastChange] = useState(null);
  const [browseStageId, setBrowseStageId] = useState(null);
  const checkCred = useSourceCredential(credentialKey, "check");
  const loadEvidence = useCallback(async () => {
    try {
      const r = await fetchChannelEvidence(plan.id);
      setChannelEvidence(Object.fromEntries((r.evidence || []).map((e) => [`${e.catalogImage}|${e.name}`, e])));
    } catch { /* evidence stays unknown */ }
  }, [plan.id]);
  // Route catalog scans live in the plan's scan session (U1-a): they survive leaving and returning to the plan.
  const { scans } = useRouteScanSession(plan.id);
  const received = plan.kind === "received";
  const stageMinors = [...new Set((plan.stageViews || []).map((v) => v.minor).filter(Boolean))];
  const loadStatus = useCallback(async (minor) => {
    try { const st = await fetchCatalogStatus(minor); setStatusByMinor((all) => ({ ...all, [minor]: st })); } catch { /* shown as not scanned */ }
    setStatusLoaded((all) => (all.has(minor) ? all : new Set([...all, minor])));
  }, []);
  loadEvidenceRef.current = loadEvidence;
  const minorsKey = stageMinors.join(",");
  useEffect(() => { for (const m of stageMinors) loadStatus(m); }, [minorsKey, loadStatus]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadProfiles = useCallback(async () => {
    try {
      const m = await fetchMirroring();
      const map = Object.fromEntries((m.profiles || []).map((p) => [p.id, p]));
      setProfiles(map);
      seenRef.current?.(m.profiles || []);
      loadEvidenceRef.current?.();
      return map;
    } catch (err) {
      setError(`Could not load the stage profiles: ${String(err.message || err)}`);
    }
  }, []);
  useEffect(() => { loadProfiles(); }, [loadProfiles, plan.stages.length]);
  useEffect(() => { if (selected && !plan.stages.some((s) => s.id === selected)) setSelected(plan.stages[0]?.id || null); }, [plan.stages, selected]);
  useEffect(() => { if (!selected && plan.stages[0]) setSelected(plan.stages[0].id); }, [plan.stages, selected]);
  // The live YAML preview follows the stage shown here.
  useEffect(() => { if (selected && onStageShown) onStageShown(selected); }, [selected, onStageShown]);

  /** Apply reviewed channel changes, per stage profile; returns the reverse changes (Undo). */
  const applyChannels = async (changes) => {
    setError("");
    const undo = [];
    const byProfile = new Map();
    for (const c of changes) { if (!byProfile.has(c.profileId)) byProfile.set(c.profileId, []); byProfile.get(c.profileId).push(c); }
    try {
      for (const [pid, list] of byProfile) {
        const p = profiles[pid];
        if (!p) continue;
        const selectedOps = p.operators.selected.map((o) => {
          const c = list.find((x) => x.name === o.name);
          if (!c || c.channel === o.defaultChannel) return o;
          undo.push({ profileId: pid, name: o.name, channel: o.defaultChannel || null });
          return { ...o, defaultChannel: c.channel };
        });
        replaceProfile(await updateProfile(pid, { operators: { selected: selectedOps } }));
      }
    } catch (err) { setError(String(err.message || err)); }
    loadEvidence();
    return undo;
  };
  /** The existing Live catalog check, run for every stage with operators, one stage at a time. */
  const checkEveryStage = async () => {
    if (!checkCred.usable) { setError("Enter the plan's Red Hat pull secret first (Catalogs for this route, below)."); return; }
    const targets = (plan.stageViews || []).filter((v) => profiles[v.linkedProfileId]?.content?.operators && profiles[v.linkedProfileId].operators.selected.length);
    setError("");
    for (const v of targets) {
      setCheckAll({ stage: v, message: `Checking stage ${v.id.slice(1)} (${v.release})…` });
      try {
        const { jobId } = await verifyCatalogs(v.linkedProfileId, checkCred.body);
        for (let i = 0; i < 2000; i += 1) {
          const j = await fetchJob(jobId);
          if (["completed", "completed_with_warnings", "failed", "cancelled"].includes(j.status)) break;
          await new Promise((r) => setTimeout(r, checkTiming.pollMs));
        }
      } catch (err) { setError(`Stage ${v.id.slice(1)}: ${String(err.message || err)}`); }
    }
    setCheckAll(null);
    await loadProfiles();
    loadEvidence();
  };
  const prepare = async () => {
    setBusy("prepare");
    setError("");
    try {
      const r = await prepareStages(plan.id);
      onPlanChanged(r.plan);
      await loadProfiles();
      const parts = [];
      if (r.created?.length) parts.push(`${r.created.length} new stage profile(s)`);
      if (r.reused?.length) parts.push(`${r.reused.length} kept with their operators and mirrored data`);
      if (r.released?.length) parts.push(`${r.released.length} left the route and stay in Mirroring as ordinary profiles`);
      for (const c of r.carried || []) parts.push(`stage ${c.stageId.slice(1)} (${c.release}) took ${c.operators} operator(s)${c.images ? ` and ${c.images} image(s)` : ""} from the ${c.from} stage it replaces — review them`);
      if (parts.length) setNotice(`Stages prepared: ${parts.join("; ")}.`);
      setSelected(r.plan.stages[0]?.id || null);
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      setBusy("");
    }
  };
  const saveIntent = async (body) => {
    setError("");
    try { onPlanChanged((await saveOperatorIntent(plan.id, { ...body, replaceConfirmed: true })).plan); } catch (err) { setError(String(err.message || err)); throw err; }
  };
  const copyLater = async (stageId) => {
    setBusy("copy");
    setError("");
    try {
      const r = await copyStageOperators(plan.id, stageId);
      onPlanChanged(r.plan);
      await loadProfiles();
      const CHECK_TEXT = { "default-channel": "default channel there", "channel-not-checked": "channel not checked there", "not-in-catalog": "NOT in that catalog", "not-scanned": "catalog not scanned" };
      setNotice(`${r.report.map((x) => `Stage ${x.stageId.slice(1)}: ${x.added?.length || 0} added${x.kept?.length ? `, ${x.kept.length} already selected (unchanged)` : ""}${x.checks?.length ? ` — ${x.checks.map((c) => `${c.name}${c.channel ? ` ${c.channel}` : ""}: ${CHECK_TEXT[c.status] || c.status}`).join(", ")}` : ""}`).join("; ")}. Copied channels are your selection until each stage's catalog confirms them.`);
    } catch (err) {
      setError(String(err.message || err));
    } finally {
      setBusy("");
    }
  };
  const recordInstalled = async () => {
    const entries = (plan.inventory?.operators || [])
      .filter((o) => o.name && SOURCE_TO_KIND[o.source])
      .map((o) => ({ name: o.name, catalogKind: SOURCE_TO_KIND[o.source], channel: o.channel || null, category: "installed", confidence: "cluster-export", sources: [{ file: `cluster export ${plan.inventory.importedAt || ""}`.trim() }] }));
    setError("");
    try {
      onPlanChanged((await saveOperatorIntent(plan.id, { entries })).plan);
      setNotice(`${entries.length} installed operator(s) from the imported cluster export recorded as installed. Choose them for the stages that need them.`);
    } catch (err) { setError(String(err.message || err)); }
  };
  const stageConfig = async (profile, view, action) => {
    setError("");
    try {
      const r = await fetchStageConfig(profile.id);
      const name = `stage-${view.id.slice(1)}-${view.release}-imageset-config.yaml`;
      if (action === "download") downloadText(name, r.imagesetConfig);
      else if (onPreviewFiles) onPreviewFiles([{ name, content: r.imagesetConfig }]);
    } catch (err) {
      setError(`The configuration for stage ${view.id.slice(1)} is not ready yet: ${String(err.message || err)}`);
    }
  };

  // The shown stage's configuration, live (same hook and route as the YAML drawer and the Handoff
  // package): its Download is enabled only when a validated file exists (owner QA P7).
  const shownView = (plan.stageViews || []).find((v) => v.id === selected) || null;
  const shownProfile = shownView?.linkedProfileId ? profiles[shownView.linkedProfileId] || null : null;
  const stagePreview = useProfilePreview(plan.kind === "received" ? null : shownProfile);
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  // U02 (above every early return — hooks run in the same order on every render): with nothing chosen the picker
  // opens; it then stays open until the user closes it (the first pick used to close it).
  const profilesKnown = Object.keys(profiles).length > 0;
  const anyChosen = (plan.stageViews || []).some((v) => profiles[v.linkedProfileId]?.operators?.selected?.length);
  useEffect(() => { if (profilesKnown && !anyChosen) setAddOpen(true); }, [profilesKnown, anyChosen]);

  if (!plan.path) {
    return (
      <section className="card">
        <h3>Content</h3>
        <p className="subtle">Compute the update route first: each release on it becomes one stage of content.</p>
        {onGoToStep ? <div className="actions"><Button variant="primary" onClick={() => onGoToStep("route")}>Go to Route</Button></div> : null}
      </section>
    );
  }
  const views = plan.stageViews || [];
  const view = views.find((s) => s.id === selected) || null;
  const profile = view?.linkedProfileId ? profiles[view.linkedProfileId] : null;
  const replaceProfile = (p) => { setProfiles((all) => ({ ...all, [p.id]: p })); seenRef.current?.([p]); };
  const stageIndex = views.findIndex((v) => v.id === selected);

  // Route-wide editing (v2.3.0 consolidation): the picker edits one stage (the "browse" stage, the
  // target minor by default); every add or remove is then applied to every other stage from that
  // stage's own catalog. The route matrix is the one list of what is selected.
  const browseView = views.find((v) => v.id === browseStageId) || views[views.length - 1] || null;
  const browseProfile = browseView?.linkedProfileId ? profiles[browseView.linkedProfileId] || null : null;
  const opKey = (o) => `${o.catalog || "redhat"}|${o.name}`;
  const reportText = (report, verb) => report
    .filter((x) => x.added?.length || x.removed?.length || x.notInCatalog?.length)
    .map((x) => {
      const parts = [];
      if (x.added?.length) parts.push(`${x.added.length} added`);
      if (x.removed?.length) parts.push(`${x.removed.length} removed`);
      if (x.notInCatalog?.length) parts.push(`not in this stage's catalog: ${x.notInCatalog.join(", ")}`);
      if (x.unconfirmed?.length) parts.push(`channel not confirmed yet: ${x.unconfirmed.join(", ")}`);
      return `Stage ${x.stageId.slice(1)}: ${parts.join("; ")}`;
    }).join(" · ") || `Nothing else to ${verb}.`;
  const onRouteEdit = async (updated) => {
    const prev = profilesRef.current[updated.id];
    replaceProfile(updated);
    if (!browseView || received) return;
    const before = new Map((prev?.operators?.selected || []).map((o) => [opKey(o), o]));
    const after = new Map((updated.operators?.selected || []).map((o) => [opKey(o), o]));
    const add = [...after.values()].filter((o) => !before.has(opKey(o)) && o.catalogImage).map((o) => ({ name: o.name, catalog: o.catalog || "redhat" }));
    const remove = [...before.values()].filter((o) => !after.has(opKey(o))).map((o) => ({ name: o.name, catalog: o.catalog || "redhat" }));
    if (!add.length && !remove.length) return;
    try {
      const r = await syncRouteOperators(plan.id, { fromStageId: browseView.id, ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}) });
      onPlanChanged(r.plan);
      const fresh = await loadProfiles();
      setLastChange({ added: add, removed: remove, views: r.plan?.stageViews || null, profiles: fresh || null, at: Date.now() });
      setNotice(`Applied to every stage — ${reportText(r.report, "change")}`);
    } catch (err) { setError(`The change was saved for stage ${browseView.id.slice(1)} only: ${String(err.message || err)}`); }
  };
  const removeRoute = async (row) => {
    setError("");
    try {
      const r = await syncRouteOperators(plan.id, { remove: [{ name: row.name, catalog: row.catalog || "redhat" }] });
      onPlanChanged(r.plan);
      await loadProfiles();
      setNotice(`${row.display} removed from every stage. Add it again from "Add operators" if that was a mistake.`);
    } catch (err) { setError(String(err.message || err)); }
  };
  /** The one blocker Upgrade can fix for the user: an empty "Additional images" section left switched on. */
  const fixEmptyImages = async (p) => {
    try { replaceProfile(await updateProfile(p.id, { content: { ...p.content, additionalImages: false } })); onPlanChanged({ ...plan }); } catch (err) { setError(String(err.message || err)); }
  };

  // Owner Quick Start P0: what every stage mirrors — an explicit plan choice; older plans derive it from the stages.
  const selectionsCount = views.reduce((n, v) => n + (profiles[v.linkedProfileId]?.operators?.selected?.length || 0), 0);
  const operatorsOn = views.some((v) => profiles[v.linkedProfileId]?.content?.operators);
  const scope = plan.contentScope || (selectionsCount || operatorsOn ? "operators" : null);
  const keptSelections = scope === "platform" ? selectionsCount : 0;
  /** Scroll a section into view once (after it renders), honouring reduced motion; sticky offsets come from scroll-margin. */
  const reveal = (id) => setTimeout(() => {
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, 50);
  const chooseScope = async (k) => {
    setBusy("scope");
    setError("");
    try {
      onPlanChanged(await updatePlan(plan.id, { contentScope: k }));
      await loadProfiles();
      // U03: reveal the next thing to do, once, on this deliberate choice: catalog data when a stage's catalog has no
      // usable scan (nothing is downloaded until the user clicks Scan), otherwise the operator picker.
      if (k === "operators") {
        if (scansDone < scanPlan.length) openCatalogPanel();
        else { setAddOpen(true); reveal(`upgrade-add-operators-${plan.id}`); }
      }
    } catch (err) { setError(String(err.message || err)); } finally { setBusy(""); }
  };
  const scanPlan = buildScanPlan(views, profiles, statusByMinor, statusLoaded);
  const scansDone = scanPlan.filter((e) => e.cached).length;
  const scanBusy = Object.values(scans).some(isScanBusy);
  const anySelected = views.some((v) => profiles[v.linkedProfileId]?.operators?.selected?.length);
  // U02: with nothing chosen the picker opens; it then stays open (the first pick used to close it) until closed.

  const totalSelected = new Set(views.flatMap((v) => (profiles[v.linkedProfileId]?.operators?.selected || []).map(opKey))).size;
  // Open by itself only when catalog data is missing; the pull secret is needed only to scan or check.
  // Decided only once every minor's cache status is known (a still-loading status is not "missing").
  const needsCatalogPanel = !received && statusLoaded.size >= stageMinors.length && scansDone < scanPlan.length;
  const openCatalogPanel = () => { setCatalogOpen(true); reveal(`upgrade-route-scan-${plan.id}`); };
  const checkSelected = async () => {
    if (!checkCred.usable) { openCatalogPanel(); setError("Enter the plan's Red Hat pull secret first (Catalog data and pull secret)."); return; }
    await checkEveryStage();
  };

  // D02: a received plan shows its verified transfer content, never the (empty) editable selection or local scans.
  if (received) return <div className="upgrade-content"><ReceivedContent plan={plan} views={views} onPreviewStage={onPreviewStage} /></div>;
  return (
    <div className="upgrade-content">
      {error ? <Banner variant="error">{error}</Banner> : null}
      {notice ? <Banner variant="info">{notice}</Banner> : null}
      {plan.stagesStale || !plan.stages.length ? (
        <section className="card" aria-labelledby={`upgrade-stages-${plan.id}`}>
          <h3 id={`upgrade-stages-${plan.id}`}>Content for each release on the route</h3>
          <p className="subtle">
            Each release the cluster passes through ({plan.path.path.slice(1).join(", ")}) is one stage: its platform release and the operators you need from that minor&apos;s catalog.
          </p>
          {plan.stagesStale ? (
            <Banner variant="warning">
              <strong>These stages were prepared for a different route.</strong>{" "}
              {plan.stagesMismatch?.reason === "route-cleared"
                ? "The route was cleared by a change on Route; compute it again, then prepare the stages."
                : <>Prepared: {plan.stagesMismatch?.have?.join(", ")}. The route now needs: {plan.stagesMismatch?.want?.join(", ")}{plan.stagesMismatch?.missing?.length ? ` (missing ${plan.stagesMismatch.missing.join(", ")})` : ""}{plan.stagesMismatch?.extra?.length ? ` (no longer needed: ${plan.stagesMismatch.extra.join(", ")})` : ""}.</>}
              {" "}Mirroring is blocked until you prepare them again. Stages that stay keep their operators and mirrored data; a stage leaving the route becomes an ordinary Mirroring profile (nothing is deleted), and its operators are carried into the new stage of the same minor.
            </Banner>
          ) : null}
          {!received ? (
            <div className="actions">
              <Button variant="primary" disabled={busy === "prepare"} onClick={prepare}>{busy === "prepare" ? "Preparing…" : plan.stages.length ? "Prepare the stages again" : `Prepare ${plan.path.path.length - 1} stage(s)`}</Button>
            </div>
          ) : null}
        </section>
      ) : null}

      {views.length ? (
        <section className="card upgrade-scope" aria-labelledby={`upgrade-scope-${plan.id}`}>
          <div className="upgrade-card-head">
            <h3 id={`upgrade-scope-${plan.id}`}>What each update mirrors</h3>
            <SideBadge side="connected" />
          </div>
          <div className="upgrade-method-cards" role="radiogroup" aria-label="What each update mirrors">
            {[["platform", "OpenShift releases only", "Each update mirrors its OpenShift release. No operators. A complete, valid choice."], ["operators", "Releases and Operators", "Choose operators once; each update gets them from its own catalog."]].map(([k, title, desc]) => (
              <button key={k} type="button" role="radio" aria-checked={scope === k} disabled={received || busy === "scope"} className={`select-card upgrade-method-card${scope === k ? " selected" : ""}`} onClick={() => scope !== k && chooseScope(k)}>
                <span className="card-title">{title}</span>
                <span className="subtle">{desc}</span>
                {scope === k ? <span className="select-card-check" aria-hidden="true">✓ Selected</span> : null}
              </button>
            ))}
          </div>
          {!scope ? <p className="subtle" role="status">Choose one to continue. Extra images (below) can be added with either.</p> : null}
          {scope === "platform" && keptSelections ? <p className="subtle">{keptSelections} earlier operator selection{keptSelections === 1 ? " is" : "s are"} kept but not mirrored; choose “Releases and Operators” to use {keptSelections === 1 ? "it" : "them"} again.</p> : null}
        </section>
      ) : null}

      {views.length && scope === "operators" ? (
        <section className="card" aria-labelledby={`upgrade-matrix-${plan.id}`}>
          <div className="upgrade-card-head">
            <h3 id={`upgrade-matrix-${plan.id}`}>Operators for this update</h3>
            <SideBadge side="connected" />
          </div>
          <div className="upgrade-help-line">
            <span className="subtle">Choose each operator once; every stage gets it from its own catalog (when that catalog publishes it).</span>
            <FieldLabelWithInfo label="How operators and updates relate" hint={OPERATORS_RULE_HINT} />
          </div>

          <div className="upgrade-content-toolbar" role="region" aria-label="Catalog status and checks">
            <div className="upgrade-content-toolbar-status" role="status">
              <span><strong>{totalSelected}</strong> operator{totalSelected === 1 ? "" : "s"} selected</span>
              <span>Catalog data: {scanBusy ? "scanning…" : `${scansDone} of ${scanPlan.length} OpenShift minors loaded`}</span>
              <span>{checkAll ? checkAll.message : checkCred.usable ? "Red Hat pull secret: entered for this plan (memory only)" : "Red Hat pull secret: not entered"}</span>
            </div>
            <div className="upgrade-content-toolbar-actions">
              {!received ? <Button variant="primary" className="mini" disabled={Boolean(checkAll) || !anySelected} onClick={checkSelected}
                title="Asks each stage's catalog whether every selected operator and channel exists. Downloads each catalog image once.">{checkAll ? "Checking…" : "Check selected operators"}</Button> : null}
              {!received ? <Button variant="secondary" className="mini" aria-expanded={catalogOpen || needsCatalogPanel} aria-controls={`upgrade-catalog-panel-${plan.id}`} onClick={() => (catalogOpen ? setCatalogOpen(false) : openCatalogPanel())}>Catalog data and pull secret</Button> : null}
              {!received ? <Button variant="secondary" className="mini" onClick={() => setImportOpen(true)}>Import previous configuration…</Button> : null}
            </div>
          </div>
          <div className="upgrade-help-line upgrade-help-line-end">
            <FieldLabelWithInfo label="Which button does what" hint={CONTENT_BUTTONS_HINT} />
            <FieldLabelWithInfo label="Reading a stage cell" hint={CELL_LEGEND_HINT} />
          </div>

          {!received ? (
            <details id={`upgrade-catalog-panel-${plan.id}`} className="upgrade-content-panel" open={catalogOpen || needsCatalogPanel}>
              <summary onClick={(e) => { e.preventDefault(); setCatalogOpen(!(catalogOpen || needsCatalogPanel)); }}>Catalog data and pull secret{scansDone === scanPlan.length && checkCred.usable ? " — ready" : ""}</summary>
              <RouteCatalogScan embedded plan={plan} scanPlan={scanPlan} credentialKey={credentialKey} onScanned={loadStatus} onShowOperation={onShowOperation} />
            </details>
          ) : null}

          {!received && browseProfile ? (
            <details className="upgrade-content-panel upgrade-add-operators" open={addOpen} id={`upgrade-add-operators-${plan.id}`}>
              <summary onClick={(e) => { e.preventDefault(); setAddOpen(!addOpen); }}>Add operators{anySelected ? "" : " (start here)"}<span className="subtle"> — stays open while you choose; close it when you are done</span></summary>
              {lastChange && (lastChange.added.length || lastChange.removed.length) ? (
                <ul className="upgrade-last-change" role="status" aria-live="polite">
                  {lastChange.added.slice(0, 6).map((a) => {
                    const vs = lastChange.views || views;
                    const txt = availabilityText(routeRow(a.name, a.catalog, vs, lastChange.profiles || profiles), vs, statusByMinor);
                    return <li key={`a-${a.catalog}-${a.name}`}>Added <strong>{a.name}</strong> to every stage{txt ? ` — ${txt}` : " — in every stage's catalog."}</li>;
                  })}
                  {lastChange.added.length > 6 ? <li>…and {lastChange.added.length - 6} more added to every stage (the table below shows each).</li> : null}
                  {lastChange.removed.slice(0, 6).map((a) => <li key={`r-${a.catalog}-${a.name}`}>Removed <strong>{a.name}</strong> from every stage.</li>)}
                  {lastChange.removed.length > 6 ? <li>…and {lastChange.removed.length - 6} more removed.</li> : null}
                </ul>
              ) : null}
              <div className="upgrade-browse-from">
                <label htmlFor={`upgrade-browse-stage-${plan.id}`} className="subtle">Browse the operator catalog of</label>{" "}
                <select id={`upgrade-browse-stage-${plan.id}`} value={browseView.id} onChange={(e) => setBrowseStageId(e.target.value)}>
                  {views.map((v, i) => <option key={v.id} value={v.id}>Stage {v.id.slice(1)} · OpenShift {v.minor}{i === views.length - 1 ? " (target — recommended)" : ""}</option>)}
                </select>
                <span className="subtle"> · Whatever you add or remove here is applied to every stage.</span>
              </div>
              {browseProfile.content?.operators ? (
                <OperatorsSection routeMode key={`route-operators-${browseProfile.id}-${scannedAt(statusByMinor[browseView.minor]) || "none"}`} profile={browseProfile} onProfileChanged={onRouteEdit} onProfilesChanged={loadProfiles} onShowOperation={onShowOperation} credentialKey={credentialKey}
                  catalogManagedBy={{ label: "Catalog data and pull secret", onOpen: openCatalogPanel }} />
              ) : (
                <div className="actions"><Button variant="primary" onClick={async () => replaceProfile(await updateProfile(browseProfile.id, { content: { platform: true, operators: true, additionalImages: Boolean(browseProfile.content?.additionalImages) } }))}>Start choosing operators</Button></div>
              )}
            </details>
          ) : null}

          <OperatorMatrix plan={plan} views={views} profiles={profiles} readOnly={received} onSaveIntent={saveIntent} statusByMinor={statusByMinor} scans={scans} detailsFor={(op) => channelEvidence[`${op.catalogImage}|${op.name}`] || null} onApplyChannels={applyChannels}
            onRecordInstalled={!received && plan.inventory?.operators?.length ? recordInstalled : null} clusterOperatorCount={plan.inventory?.operators?.length || 0}
            onRemoveRoute={received ? null : removeRoute}
            emptyText="No operators chosen yet. Add them below (Quick Picks or the catalog list), or import a previous configuration." />

        </section>
      ) : null}

      {views.length ? (
        <section className="card" aria-label="Extra images">
          <RouteImages views={views} profiles={profiles} readOnly={received} onProfilesChanged={(list) => { list.forEach(replaceProfile); if (list.length) onPlanChanged(null); }} />
        </section>
      ) : null}

      {views.length ? (
        <section className="card upgrade-stage-advanced-card" aria-labelledby={`upgrade-stage-detail-${plan.id}`}>
          {/* U05: rarely needed, so collapsed; a stage that cannot be mirrored is still named here, on the main screen. */}
          {views.some((v) => v.configBlockers?.length) ? (
            <ul className="upgrade-stage-blockers" role="status">
              {views.filter((v) => v.configBlockers?.length).map((v) => (
                <li key={v.id} className="note warning">
                  <strong>Stage {v.id.slice(1)} · {v.release} is not ready to mirror:</strong> {v.configBlockers.map((b) => b.message).join(" ")}{" "}
                  <Button variant="tertiary" className="mini" onClick={() => { setSelected(v.id); setStageAdvOpen(true); }}>Open stage {v.id.slice(1)}</Button>
                </li>
              ))}
            </ul>
          ) : null}
          <details className="upgrade-stage-advanced" open={stageAdvOpen}>
          <summary id={`upgrade-stage-detail-${plan.id}`} onClick={(e) => { e.preventDefault(); setStageAdvOpen(!stageAdvOpen); }}>Advanced: one stage&apos;s file and stage-only settings <span className="subtle">— rarely needed; Show YAML (top right) previews every stage</span></summary>
          <p className="subtle">Each stage is mirrored from its own file (ImageSetConfiguration). Preview or download it here. Only change a single stage when it genuinely differs.</p>
          <nav className="upgrade-stage-bar" aria-label="Stages">
            <div className="upgrade-stage-chips" role="group" aria-label="Stage shown below">
              {views.map((s) => (
                <button key={s.id} type="button" className={`upgrade-stage-chip${selected === s.id ? " selected" : ""}`} aria-pressed={selected === s.id} onClick={() => setSelected(s.id)}>
                  Stage {s.id.slice(1)} · {s.release}{s.operatorsSelected ? <span className="subtle"> · {s.operatorsSelected} operator{s.operatorsSelected === 1 ? "" : "s"}</span> : null}{s.configBlockers?.length ? <span className="subtle"> · ⚠ not ready</span> : null}
                </button>
              ))}
            </div>
          </nav>
          {view ? (!profile ? (
            <p className="subtle">{received ? "No transfer for this stage has been received on this server yet." : "Prepare the stages to create this stage's content."}</p>
          ) : (
            <>
              <h4 className="upgrade-stage-title">Stage {view.id.slice(1)} · {view.release} <span className="subtle">· operator catalog {view.minor}</span></h4>
              <div className="actions">
                <Button variant="secondary" onClick={() => (onPreviewStage ? onPreviewStage(view.id) : stageConfig(profile, view, "preview"))} disabled={!onPreviewStage && !onPreviewFiles}>Preview this stage&apos;s ImageSetConfiguration</Button>
                <Button variant="secondary" disabled={!stagePreview.yaml || stagePreview.loading} aria-describedby={`upgrade-stage-dl-${plan.id}`}
                  onClick={async () => { try { downloadText(`stage-${view.id.slice(1)}-${view.release}-imageset-config.yaml`, await stagePreview.fetchForDownload()); } catch (err) { setError(String(err.message || err)); } }}>Download it</Button>
                <span id={`upgrade-stage-dl-${plan.id}`} className="subtle upgrade-dl-status" role="status">
                  {stagePreview.loading ? "Checking this stage's configuration…"
                    : stagePreview.yaml ? "Ready: structure checked against the oc-mirror v2 schema (the same file goes into the offline transfer)."
                    : stagePreview.notReady.length ? <>Not ready to download: {stagePreview.notReady.join(" ")}</>
                    : stagePreview.error ? `Not available: ${stagePreview.error}` : "Not ready to download yet."}
                </span>
              </div>
              {!received && profile.content?.additionalImages && !(profile.additionalImages || []).length ? (
                <div className="note warning upgrade-stage-blocker" role="status">
                  <span>This stage has <strong>Additional images</strong> switched on with no image in it, so it cannot be mirrored.</span>
                  <Button variant="secondary" className="mini" onClick={() => fixEmptyImages(profile)}>Switch off the empty Additional images section</Button>
                </div>
              ) : null}
              <StageImageExceptions view={view} profile={profile} views={views} profiles={profiles} readOnly={received} onProfileChanged={(p) => { replaceProfile(p); onPlanChanged(null); }} />
              {!received && scope === "operators" ? (
                <CollapsibleSection title={`Stage ${view.id.slice(1)} only: differences from the route`} subtitle="Only what differs in this stage; usually nothing" defaultCollapsed wrapInCard={false}>
                  <StageDifferences view={view} profile={profile} others={views.filter((v) => v.id !== view.id).map((v) => profiles[v.linkedProfileId]).filter(Boolean)} readOnly={received} onProfileChanged={replaceProfile}
                    statusByMinor={statusByMinor} />
                  <details className="upgrade-stage-full-controls">
                    <summary>Full catalog controls for this stage (only when you need a stage-only operator, channel or version range)</summary>
                  {profile.content?.operators ? (
                    <OperatorsSection key={`operators-${profile.id}-${scannedAt(statusByMinor[view.minor]) || "none"}`} profile={profile} onProfileChanged={replaceProfile} onProfilesChanged={loadProfiles} onShowOperation={onShowOperation} credentialKey={credentialKey}
                      catalogManagedBy={{ label: "Catalog data and pull secret", onOpen: openCatalogPanel }} />
                  ) : (
                    <div className="actions"><Button variant="secondary" onClick={async () => replaceProfile(await updateProfile(profile.id, { content: { platform: true, operators: true, additionalImages: Boolean(profile.content?.additionalImages) } }))}>Choose operators for this stage only ({view.minor} catalog)</Button></div>
                  )}
                  {stageIndex >= 0 && stageIndex < views.length - 1 ? (
                    <div className="actions">
                      <Button variant="secondary" disabled={busy === "copy" || !profile?.operators?.selected?.length} onClick={() => copyLater(view.id)}>Copy stage {view.id.slice(1)}&apos;s operators to later stages</Button>
                    </div>
                  ) : null}
                  </details>
                </CollapsibleSection>
              ) : null}
            </>
          )) : null}
          </details>
        </section>
      ) : null}

      <Modal isOpen={importOpen} onClose={() => setImportOpen(false)} ariaLabelledBy={`upgrade-import-config-${plan.id}`}>
        <h3 id={`upgrade-import-config-${plan.id}`}>Import previous configuration</h3>
        <PresetImporter plan={plan} onPlanChanged={(p) => { onPlanChanged(p); loadProfiles(); }} onClose={() => setImportOpen(false)} />
      </Modal>
    </div>
  );
}
