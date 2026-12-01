/**
 * OpenShift Airgap Architect - Upgrade › Choose content › Extra images (v2.3.0 U06; owner Quick Start P1 2026-11-30).
 *
 * One editor, two scopes — the same ImageListEditor Mirroring uses (Add image, Add several…, edit, Remove):
 *  - Final release (default since the owner QA delta U06): images written to the last stage only (one copy).
 *  - Every update (explicit): images written to every stage's ImageSetConfiguration (one copy per stage).
 *  - This stage only (StageImageExceptions, a small disclosure under the stage): extra images for one stage.
 * A stage's section is switched on exactly when it has images, so no stage is ever "enabled with no images" (which
 * blocks a run with "Add at least one additional image" and means nothing).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import FieldLabelWithInfo from "../components/FieldLabelWithInfo.jsx";
import { updateProfile } from "../mirroring/mirroringApi.js";
import { ImageListEditor } from "../mirroring/AdditionalImagesEditor.jsx";
import { EXTRA_IMAGES_HINT } from "./upgradeCopy.js";

const imagesOf = (p) => (p?.content?.additionalImages ? (p.additionalImages || []) : []);
const names = (list) => list.map((i) => i.name);

/** Images every stage has (shared) and, per stage, the ones only that stage has. */
export const splitImages = (views, profiles) => {
  const lists = views.map((v) => imagesOf(profiles[v.linkedProfileId]));
  const sharedNames = lists.length ? names(lists[0]).filter((n) => lists.every((l) => names(l).includes(n))) : [];
  const shared = lists.length ? lists[0].filter((i) => sharedNames.includes(i.name)) : [];
  const differences = views.map((v, i) => ({ view: v, only: names(lists[i]).filter((n) => !sharedNames.includes(n)), onlyImages: lists[i].filter((img) => !sharedNames.includes(img.name)) })).filter((d) => d.only.length);
  return { shared, sharedNames, differences };
};

/** Write one stage's full list; its section follows whether it has images. */
const writeStage = async (p, list) => {
  const seen = new Set();
  const next = list.filter((i) => (seen.has(i.name) ? false : (seen.add(i.name), true)));
  return updateProfile(p.id, { content: { ...p.content, platform: true, additionalImages: next.length > 0 }, additionalImages: next });
};

/**
 * Owner QA delta U06 (2026-12-01): each stage is mirrored with its OWN oc-mirror cache and workspace, so an image listed
 * for every update is downloaded and carried once per stage (3 stages = 3 copies of the same bytes). New images
 * therefore default to the FINAL update — mirrored once, in the registry when that stage is loaded — and "every update"
 * is an explicit choice for images needed earlier (for example by workloads that run on an intermediate release, or
 * before the first update). Existing plans are shown as they are: nothing is moved silently.
 */
export default function RouteImages({ views, profiles, readOnly, onProfilesChanged }) {
  const { shared, sharedNames } = splitImages(views, profiles);
  const stages = views.map((v) => profiles[v.linkedProfileId]).filter(Boolean);
  const last = views.length ? profiles[views[views.length - 1].linkedProfileId] : null;
  const lastView = views[views.length - 1] || null;
  const finalOnly = last && views.length > 1 ? imagesOf(last).filter((i) => !sharedNames.includes(i.name)) : [];
  const [everyOpen, setEveryOpen] = React.useState(shared.length > 0);
  const saveShared = async (payload) => {
    const updated = [];
    for (const p of stages) {
      const own = imagesOf(p).filter((i) => !sharedNames.includes(i.name));
      updated.push(await writeStage(p, [...payload.map((i) => ({ ...i, source: i.source === "user" ? "upgrade:route" : i.source })), ...own]));
    }
    onProfilesChanged(updated);
  };
  const saveFinal = async (payload) => {
    if (!last) return;
    onProfilesChanged([await writeStage(last, [...shared, ...payload.map((i) => ({ ...i, source: i.source === "user" ? "upgrade:final" : i.source }))])]);
  };
  const list = (imgs) => (imgs.length ? <ul className="upgrade-image-list">{imgs.map((i) => <li key={i.name}><code>{i.name}</code></li>)}</ul> : <p className="subtle">None.</p>);
  return (
    <div className="upgrade-route-images">
      <div className="upgrade-help-line">
        <strong>Extra images</strong>
        <span className="subtle">{shared.length + finalOnly.length ? `${shared.length + finalOnly.length} image${shared.length + finalOnly.length === 1 ? "" : "s"}` : "none (optional)"}</span>
        <FieldLabelWithInfo label="What goes here" hint={EXTRA_IMAGES_HINT} />
      </div>
      {views.length > 1 ? (
        <>
          <h4 className="upgrade-images-scope">For the final release{lastView ? ` (${lastView.release})` : ""} <span className="subtle">— mirrored once, with the last update; in your registry when that stage is loaded</span></h4>
          {readOnly ? list(finalOnly) : (
            <ImageListEditor key={`final:${names(finalOnly).join("|")}`} images={finalOnly} idPrefix="upgrade-final-images" emptyText="None — extra images are optional." onSave={saveFinal} />
          )}
          <details className="upgrade-images-every" open={everyOpen} onToggle={(e) => setEveryOpen(e.currentTarget.open)}>
            <summary>Needed at every update{shared.length ? ` (${shared.length})` : ""} <span className="subtle">— only if something needs the image before the final update; each stage downloads and carries its own copy ({views.length} copies)</span></summary>
            {readOnly ? list(shared) : (
              <ImageListEditor key={`route:${sharedNames.join("|")}`} images={shared} idPrefix="upgrade-route-images" emptyText="None." onSave={saveShared} />
            )}
          </details>
        </>
      ) : (
        readOnly ? list(shared) : <ImageListEditor key={`route:${sharedNames.join("|")}`} images={shared} idPrefix="upgrade-route-images" emptyText="None — that is fine: extra images are optional." onSave={saveShared} />
      )}
    </div>
  );
}

/** One stage's own extra images (exceptions), the same editor, behind a small disclosure under the stage. */
export function StageImageExceptions({ view, profile, views, profiles, readOnly, onProfileChanged }) {
  const { sharedNames, shared } = splitImages(views, profiles);
  const own = imagesOf(profile).filter((i) => !sharedNames.includes(i.name));
  return (
    <details className="upgrade-stage-images" open={own.length > 0 || undefined}>
      <summary>Extra images for stage {view.id.slice(1)} only{own.length ? ` (${own.length})` : ""} <span className="subtle">— exceptions{view.id === views[views.length - 1]?.id ? "; the last stage's own images are the “final release” list above" : ""}</span></summary>
      {readOnly ? (own.length ? <ul className="upgrade-image-list">{own.map((i) => <li key={i.name}><code>{i.name}</code></li>)}</ul> : <p className="subtle">None.</p>) : (
        <ImageListEditor key={`stage:${profile.id}:${names(own).join("|")}`} images={own} idPrefix={`upgrade-stage-images-${view.id}`} addLabel="Add image for this stage" emptyText="None for this stage only."
          onSave={async (payload) => onProfileChanged(await writeStage(profile, [...shared, ...payload]))} />
      )}
    </details>
  );
}
