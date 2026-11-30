/**
 * OpenShift Airgap Architect - Upgrade › Choose content › Extra images (v2.3.0 U06; owner Quick Start P1 2026-11-30).
 *
 * One editor, two scopes — the same ImageListEditor Mirroring uses (Add image, Add several…, edit, Remove):
 *  - Every update (default, prominent): images written to every stage's ImageSetConfiguration.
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

export default function RouteImages({ views, profiles, readOnly, onProfilesChanged }) {
  const { shared, sharedNames } = splitImages(views, profiles);
  const stages = views.map((v) => profiles[v.linkedProfileId]).filter(Boolean);
  const saveShared = async (payload) => {
    const updated = [];
    for (const p of stages) {
      const own = imagesOf(p).filter((i) => !sharedNames.includes(i.name));
      updated.push(await writeStage(p, [...payload.map((i) => ({ ...i, source: i.source === "user" ? "upgrade:route" : i.source })), ...own]));
    }
    onProfilesChanged(updated);
  };
  return (
    <div className="upgrade-route-images">
      <div className="upgrade-help-line">
        <strong>Extra images for every update</strong>
        <span className="subtle">{shared.length ? `${shared.length} image${shared.length === 1 ? "" : "s"}` : "none (optional)"}</span>
        <FieldLabelWithInfo label="What goes here" hint={EXTRA_IMAGES_HINT} />
      </div>
      {readOnly ? (
        shared.length ? <ul className="upgrade-image-list">{shared.map((i) => <li key={i.name}><code>{i.name}</code></li>)}</ul> : null
      ) : (
        <ImageListEditor key={`route:${sharedNames.join("|")}`} images={shared} idPrefix="upgrade-route-images" emptyText="None — that is fine: extra images are optional." onSave={saveShared} />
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
      <summary>Extra images for stage {view.id.slice(1)} only{own.length ? ` (${own.length})` : ""} <span className="subtle">— exceptions; most images belong in “every update”</span></summary>
      {readOnly ? (own.length ? <ul className="upgrade-image-list">{own.map((i) => <li key={i.name}><code>{i.name}</code></li>)}</ul> : <p className="subtle">None.</p>) : (
        <ImageListEditor key={`stage:${profile.id}:${names(own).join("|")}`} images={own} idPrefix={`upgrade-stage-images-${view.id}`} addLabel="Add image for this stage" emptyText="None for this stage only."
          onSave={async (payload) => onProfileChanged(await writeStage(profile, [...shared, ...payload]))} />
      )}
    </details>
  );
}
