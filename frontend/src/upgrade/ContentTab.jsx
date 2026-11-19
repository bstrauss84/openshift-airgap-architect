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
import Banner from "../components/Banner.jsx";
import Modal from "../components/Modal.jsx";
import CollapsibleSection from "../components/CollapsibleSection.jsx";
import OperatorsSection from "../mirroring/OperatorsSection.jsx";
import AdditionalImagesEditor from "../mirroring/AdditionalImagesEditor.jsx";
import { fetchMirroring, updateProfile, verifyCatalogs, fetchJob } from "../mirroring/mirroringApi.js";
import { useSourceCredential } from "../mirroring/sourceCredentialSession.js";
import { useProfilePreview } from "../mirroring/useProfilePreview.js";
import PresetImporter, { SOURCE_TO_KIND } from "./OperatorsTab.jsx";
import OperatorMatrix from "./OperatorMatrix.jsx";
import RouteCatalogScan from "./RouteCatalogScan.jsx";
import { buildScanPlan, scannedAt } from "./routeCatalogs.js";
import { prepareStages, saveOperatorIntent, copyStageOperators, fetchStageConfig, fetchCatalogStatus, fetchChannelEvidence, syncRouteOperators } from "./upgradeApi.js";
import SideBadge from "./SideBadge.jsx";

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
  const [browseStageId, setBrowseStageId] = useState(null);
  const checkCred = useSourceCredential(credentialKey, "check");
  const loadEvidence = useCallback(async () => {
    try {
      const r = await fetchChannelEvidence(plan.id);
      setChannelEvidence(Object.fromEntries((r.evidence || []).map((e) => [`${e.catalogImage}|${e.name}`, e])));
    } catch { /* evidence stays unknown */ }
  }, [plan.id]);
  const [scans, setScans] = useState({});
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
      setProfiles(Object.fromEntries((m.profiles || []).map((p) => [p.id, p])));
      seenRef.current?.(m.profiles || []);
      loadEvidenceRef.current?.();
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
      await loadProfiles();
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

  const scanPlan = buildScanPlan(views, profiles, statusByMinor, statusLoaded);
  const scansDone = scanPlan.filter((e) => e.cached).length;
  const scanBusy = Object.values(scans).some((x) => x.state === "running" || x.state === "queued");
  const anySelected = views.some((v) => profiles[v.linkedProfileId]?.operators?.selected?.length);
  const totalSelected = new Set(views.flatMap((v) => (profiles[v.linkedProfileId]?.operators?.selected || []).map(opKey))).size;
  // Open by itself only when catalog data is missing; the pull secret is needed only to scan or check.
  // Decided only once every minor's cache status is known (a still-loading status is not "missing").
  const needsCatalogPanel = !received && statusLoaded.size >= stageMinors.length && scansDone < scanPlan.length;
  const openCatalogPanel = () => { setCatalogOpen(true); setTimeout(() => document.getElementById(`upgrade-route-scan-${plan.id}`)?.scrollIntoView?.({ behavior: "smooth", block: "start" }), 50); };
  const checkSelected = async () => {
    if (!checkCred.usable) { openCatalogPanel(); setError("Enter the plan's Red Hat pull secret first (Catalog data and pull secret)."); return; }
    await checkEveryStage();
  };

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
        <section className="card" aria-labelledby={`upgrade-matrix-${plan.id}`}>
          <div className="upgrade-card-head">
            <h3 id={`upgrade-matrix-${plan.id}`}>Operators for this update</h3>
            <SideBadge side="connected" />
          </div>
          <p className="subtle">
            Choose each operator <strong>once</strong>. Architect adds it to every stage ({views.map((v) => v.release).join(", ")}) from that release&apos;s own catalog, so channels that follow OpenShift (for example OpenShift Data Foundation <code>stable-4.y</code>) follow each stage automatically. The table shows exactly what each stage will mirror.
          </p>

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
          <details className="upgrade-which-button">
            <summary>Which button do I need?</summary>
            <ul>
              <li><strong>Catalog data</strong> (discover) — loads the list of operators Red Hat publishes for each OpenShift minor, so you can browse and pick them. Needed once per minor; several hundred MB each.</li>
              <li><strong>Check selected operators</strong> (validate) — asks each stage&apos;s catalog whether the operators and channels you picked really exist there. Run it after choosing operators.</li>
              <li><strong>Mirroring</strong> (copy the content) — happens on the next step, <em>Mirror</em>. Nothing on this step downloads operator images.</li>
            </ul>
          </details>

          {!received ? (
            <details id={`upgrade-catalog-panel-${plan.id}`} className="upgrade-content-panel" open={catalogOpen || needsCatalogPanel}>
              <summary onClick={(e) => { e.preventDefault(); setCatalogOpen(!(catalogOpen || needsCatalogPanel)); }}>Catalog data and pull secret{scansDone === scanPlan.length && checkCred.usable ? " — ready" : ""}</summary>
              <RouteCatalogScan embedded plan={plan} scanPlan={scanPlan} credentialKey={credentialKey} scans={scans} setScans={setScans} onScanned={loadStatus} />
            </details>
          ) : null}

          <OperatorMatrix plan={plan} views={views} profiles={profiles} readOnly={received} onSaveIntent={saveIntent} statusByMinor={statusByMinor} scans={scans} detailsFor={(op) => channelEvidence[`${op.catalogImage}|${op.name}`] || null} onApplyChannels={applyChannels}
            onRecordInstalled={!received && plan.inventory?.operators?.length ? recordInstalled : null} clusterOperatorCount={plan.inventory?.operators?.length || 0}
            onRemoveRoute={received ? null : removeRoute} emptyText="No operators chosen yet. Add them below (Quick Picks or the catalog list), or import a previous configuration." />

          {!received && browseProfile ? (
            <details className="upgrade-content-panel" open={!anySelected || addOpen}>
              <summary onClick={(e) => { e.preventDefault(); setAddOpen(!(!anySelected || addOpen)); }}>Add operators{anySelected ? "" : " (start here)"}</summary>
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

          <details className="upgrade-op-sequencing">
            <summary>Do operators need updating at every minor?</summary>
            <p>No. Before each minor update, every installed operator must <em>allow</em> the next minor; the others may stay where they are. Plan an operator into the stages when:</p>
            <ul>
              <li>it declares a maximum OpenShift version below a stage&apos;s minor (OLM blocks the update — the readiness checks before each update show it);</li>
              <li>its channel is named after an OpenShift version (for example OpenShift Data Foundation <code>stable-4.y</code>);</li>
              <li>its vendor ties it to the platform minor (for example OpenShift Virtualization and OpenShift Data Foundation, updated right after each platform minor).</li>
            </ul>
            <p className="subtle">An operator without a declared maximum is not blocked, but that does not prove it is supported on the new minor — check its documentation. Mirrored catalogs contain channel heads only; if an installed version cannot reach the head in one update path, widen that operator&apos;s version range for that stage (Stage files and settings, below).</p>
          </details>
        </section>
      ) : null}

      {views.length ? (
        <section className="card" aria-labelledby={`upgrade-stage-detail-${plan.id}`}>
          <div className="upgrade-card-head">
            <h3 id={`upgrade-stage-detail-${plan.id}`}>Stage files and stage-only settings</h3>
          </div>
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
                    : stagePreview.yaml ? "Ready: validated against the oc-mirror v2 schema (the same file as in the Handoff package)."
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
              {!received ? (
                <CollapsibleSection title="Additional images" subtitle={profile.additionalImages?.length ? `${profile.additionalImages.length} for this stage` : "None for this stage"} defaultCollapsed wrapInCard={false}>
                  {profile.content?.additionalImages ? (
                    <AdditionalImagesEditor key={`images-${profile.id}`} profile={profile} onProfileChanged={async (p) => {
                      // Removing the last image switches the section off: an empty section would block the stage
                      // ("Add at least one additional image") with nothing the user meant to mirror (owner audit).
                      if (p.content?.additionalImages && !(p.additionalImages || []).length) {
                        try { replaceProfile(await updateProfile(p.id, { content: { ...p.content, additionalImages: false } })); return; } catch { /* keep the editor's copy */ }
                      }
                      replaceProfile(p);
                    }} />
                  ) : (
                    <div className="actions"><Button variant="secondary" onClick={async () => replaceProfile(await updateProfile(profile.id, { content: { ...profile.content, platform: true, additionalImages: true } }))}>Add additional images to this stage</Button></div>
                  )}
                </CollapsibleSection>
              ) : null}
              {!received ? (
                <CollapsibleSection title={`Stage ${view.id.slice(1)} only: operators, channels and version constraints (advanced)`} subtitle="Changes here apply to this stage only" defaultCollapsed wrapInCard={false}>
                  <p className="subtle">Use this only for a real exception — an operator needed in one release only, a different channel, or a version range. Everything else belongs in &quot;Operators for this update&quot; above.</p>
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
                </CollapsibleSection>
              ) : null}
            </>
          )) : null}
        </section>
      ) : null}

      <Modal isOpen={importOpen} onClose={() => setImportOpen(false)} ariaLabelledBy={`upgrade-import-config-${plan.id}`}>
        <h3 id={`upgrade-import-config-${plan.id}`}>Import previous configuration</h3>
        <PresetImporter plan={plan} onPlanChanged={(p) => { onPlanChanged(p); loadProfiles(); }} onClose={() => setImportOpen(false)} />
      </Modal>
    </div>
  );
}
