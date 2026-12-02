/**
 * OpenShift Airgap Architect - the ONE effective operator selection of an Upgrade stage (v2.3.0 owner QA
 * correction, 2026-12-01).
 *
 * The route selection (every operator chosen for the plan, kept in the stage profiles) is never changed here.
 * What a stage MIRRORS is derived from it against that stage's own verified catalog, and every surface — YAML
 * preview, download, the oc-mirror run input, the pinned config, the stage status, the offline transfer and the
 * Handoff package — generates from this result (index.js `upgradeGenerationProfile`), so they cannot disagree.
 *
 * Per selected entry (statuses are distinct on purpose):
 *  - "package-missing"  the stage's catalog is VERIFIED (a completed scan of that catalog kind that listed
 *                       packages, or a current Live catalog check) and does not publish the package → left out of
 *                       this stage automatically; the route selection keeps it.
 *  - "channel-missing"  the package is there but the chosen channel is verified absent (Live catalog check
 *                       listing) → a blocker, never a guess. Exception (the existing approved rule, as
 *                       resolveStageChannel applies it when copying): a channel copied from another stage, where it
 *                       is that catalog's default, becomes this catalog's verified default ("catalog-default").
 *  - "range-empty"      a current Live catalog check found no version in the chosen range → reported (unchanged
 *                       semantics: the user judges), never excluded.
 *  - "catalog-unknown"  no usable scan of that catalog kind (never scanned, failed, empty, missing
 *                       authentication…) → NEVER excluded. A channel copied from a different minor cannot be
 *                       confirmed, so the stage is blocked until the catalog is scanned (no guessed channel is
 *                       written to a configuration).
 *  - "available" / "channel-unconfirmed"  included as chosen (the latter keeps the existing "not confirmed here"
 *                       warning: a scan records default channels only).
 *
 * Exclusion is about mirror content only. It is not evidence that an installed operator can be skipped during the
 * cluster update: readiness and the per-hop operator guidance are unchanged.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */

const lc = (s) => String(s || "").toLowerCase();
const COPIED = /^upgrade:copied-from-(s\d+)$/;

/** The stage id an entry was copied from, when ALL its sources are an Upgrade copy (else null: a direct choice). */
export const copiedFromStage = (op) => {
  const srcs = op?.sources || [];
  if (!srcs.length) return null;
  const ids = srcs.map((s) => COPIED.exec(s)?.[1] || null);
  return ids.every(Boolean) ? ids[0] : null;
};

/**
 * @param {object} profile           stage Mirroring profile (owned by the plan)
 * @param {object} ctx
 * @param {string} ctx.minor         the stage's catalog minor (e.g. "4.20")
 * @param {(minor:string, kind:string) => ({results:object[], updatedAt:number}|null)} ctx.catalog  cached scan results
 * @param {(catalogImage:string, name:string) => (object|null)} [ctx.details]  cached Live catalog check listing
 * @param {(op:object) => (string|null)} [ctx.sourceMinorOf]  minor of the stage an entry was copied from
 * @param {(op:object) => {status:string}} [ctx.liveVerdict]  current (non-stale) Live catalog check verdict
 */
export function effectiveStageSelection(profile, ctx) {
  const entries = [];
  const blockers = [];
  if (!profile?.content?.operators) return { entries, blockers, selected: profile?.operators?.selected || [], excluded: [] };
  const minor = ctx.minor;
  const usable = (kind) => {
    const c = ctx.catalog(minor, kind);
    return c && c.updatedAt && Array.isArray(c.results) && c.results.length ? c : null;
  };
  const selected = [];
  for (const op of profile.operators.selected) {
    const kind = op.catalog || "redhat";
    const ch = op.defaultChannel || null;
    const base = { name: op.name, catalog: kind, channel: ch };
    const live = ctx.liveVerdict ? ctx.liveVerdict(op) : null;
    const cat = usable(kind);
    const fromStage = copiedFromStage(op);
    const srcMinor = fromStage && ctx.sourceMinorOf ? ctx.sourceMinorOf(op) : null;
    const crossMinor = Boolean(srcMinor && srcMinor !== minor);
    // Evidence the package is absent: a verified scan of this catalog kind, or a current Live catalog check.
    const hit = cat ? cat.results.find((e) => lc(e.name) === lc(op.name)) || null : null;
    if ((cat && !hit) || live?.status === "package-not-found") {
      const evidence = cat && !hit ? { from: "scan", at: cat.updatedAt } : { from: "live check", at: op.verification?.checkedAt || null };
      entries.push({ ...base, status: "package-missing", included: false, evidence, reason: `${op.displayName || op.name} is not published in the ${minor} ${kind} catalog (${evidence.from}); this stage does not mirror it.` });
      continue;
    }
    if (!cat) {
      // Unknown: never excluded. A channel from another minor's catalog is not written as a guess.
      if (crossMinor || !ch) {
        const why = !ch ? "no channel is chosen for it yet" : `its channel ${ch} was copied from the ${srcMinor} catalog`;
        entries.push({ ...base, status: "catalog-unknown", included: true, blocking: true, reason: `The ${minor} ${kind} catalog has no usable scan, so ${op.name} cannot be confirmed for this stage (${why}). Scan the ${minor} catalogs; nothing is left out or guessed until then.` });
        blockers.push({ path: `operators.${op.name}`, code: "STAGE_CATALOG_UNKNOWN", message: `Scan the ${minor} ${kind} catalog: ${op.name}'s channel for this stage is not known yet (it is never guessed and the operator is never left out without a scan).` });
      } else {
        entries.push({ ...base, status: "catalog-unknown", included: true, reason: `The ${minor} ${kind} catalog has no usable scan; ${op.name} ${ch} is kept as chosen and not confirmed.` });
      }
      selected.push(op);
      continue;
    }
    const catalogDefault = hit.defaultChannel || null;
    const det = ctx.details ? ctx.details(op.catalogImage, op.name) : null;
    const listed = det?.listing?.channels ? det.listing.channels.map((c) => c.name) : null;
    const knownMissing = Boolean(ch && ((listed && !listed.includes(ch)) || live?.status === "channel-not-found"));
    const confirmed = Boolean(ch && (ch === catalogDefault || (listed && listed.includes(ch))));
    // Approved rule (resolveStageChannel): a channel copied from another minor's catalog, where it is that
    // catalog's default (or no channel at all), becomes THIS catalog's verified default.
    if (catalogDefault && crossMinor && !confirmed) {
      const srcHit = ctx.catalog(srcMinor, kind)?.results?.find((e) => lc(e.name) === lc(op.name)) || null;
      if (!ch || (srcHit && srcHit.defaultChannel === ch)) {
        entries.push({ ...base, status: "catalog-default", included: true, effectiveChannel: catalogDefault, reason: `${ch ? `${ch} is the ${srcMinor} catalog's default, copied from stage ${fromStage.slice(1)}` : "no channel was chosen"}; this stage mirrors the ${minor} catalog's default, ${catalogDefault}.` });
        selected.push({ ...op, defaultChannel: catalogDefault });
        continue;
      }
    }
    if (!ch) {
      entries.push({ ...base, status: "channel-missing", included: true, blocking: true, reason: `${op.name} is in the ${minor} catalog (default ${catalogDefault || "unknown"}) but no channel is chosen for this stage.` });
      blockers.push({ path: `operators.${op.name}`, code: "STAGE_CHANNEL_MISSING", message: `Choose a channel for ${op.name} in this stage (the ${minor} catalog's default is ${catalogDefault || "not recorded"}).` });
      selected.push(op);
      continue;
    }
    if (knownMissing) {
      entries.push({ ...base, status: "channel-missing", included: true, blocking: true, catalogDefault, reason: `The ${minor} catalog has ${op.name} but not channel ${ch}${listed ? ` (channels: ${listed.join(", ")})` : ""}. Choose a channel for this stage.` });
      blockers.push({ path: `operators.${op.name}`, code: "STAGE_CHANNEL_MISSING", message: `${op.name}: channel ${ch} is not in the ${minor} catalog${catalogDefault ? ` (its default there is ${catalogDefault})` : ""}. Choose a channel for this stage.` });
      selected.push(op);
      continue;
    }
    if (live?.status === "range-empty") {
      entries.push({ ...base, status: "range-empty", included: true, reason: `Live catalog check: no ${op.name} version in the chosen range in the ${minor} catalog.` });
      selected.push(op);
      continue;
    }
    entries.push({ ...base, status: confirmed ? "available" : "channel-unconfirmed", included: true, catalogDefault, reason: confirmed ? `${op.name} ${ch} is in the ${minor} catalog.` : `${op.name} is in the ${minor} catalog; channel ${ch} is not its default (${catalogDefault}) and is not confirmed there.` });
    selected.push(op);
  }
  return { entries, blockers, selected, excluded: entries.filter((e) => !e.included).map((e) => e.name) };
}

/**
 * RC-1 (v2.3.0 reconciliation): route operators that were NEVER added to this stage because its verified catalog
 * did not publish them when they were chosen. The matrix already shows them "excluded automatically" and the YAML
 * omits them; this names them so the YAML drawer's note can say so too. Same evidence rule as above: only a
 * usable scan of that catalog kind that does not list the package counts — unscanned is unknown, never "absent".
 *
 * @param {{name:string, catalog?:string}[]} routeOperators  every operator chosen for the route (any stage)
 * @param {object} profile  the stage profile
 * @param {string} minor    the stage's catalog minor
 * @param {(minor:string, kind:string) => ({results:object[], updatedAt:number}|null)} catalog  cached scan results
 * @returns {string[]} operator names, in route order
 */
export function routeOperatorsNotAdded(routeOperators, profile, minor, catalog) {
  if (!profile?.content?.operators || !minor) return [];
  const held = new Set((profile.operators?.selected || []).map((o) => `${o.catalog || "redhat"}|${lc(o.name)}`));
  const out = [];
  const seen = new Set();
  for (const op of routeOperators || []) {
    const kind = op.catalog || "redhat";
    const key = `${kind}|${lc(op.name)}`;
    if (held.has(key) || seen.has(key)) continue;
    seen.add(key);
    const c = catalog(minor, kind);
    const usable = c && c.updatedAt && Array.isArray(c.results) && c.results.length;
    if (usable && !c.results.some((e) => lc(e.name) === lc(op.name))) out.push(op.name);
  }
  return out;
}
