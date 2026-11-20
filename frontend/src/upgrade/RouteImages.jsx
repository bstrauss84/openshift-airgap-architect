/**
 * OpenShift Airgap Architect - Upgrade › Choose content › Extra images for the route (v2.3.0 U06).
 *
 * Additional images are usually the same for every update, so they are entered ONCE here and written to every
 * stage (each stage's own ImageSetConfiguration `additionalImages`). A stage that genuinely differs keeps its own
 * extra images (shown here as a difference, edited under that stage). Removing the last image of a stage switches
 * its section off, so a stage is never left "enabled with no images" (which oc-mirror cannot run).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import Button from "../components/Button.jsx";
import FieldLabelWithInfo from "../components/FieldLabelWithInfo.jsx";
import { updateProfile } from "../mirroring/mirroringApi.js";
import { validateImageRef } from "../shared/imageRef.js";
import { EXTRA_IMAGES_HINT } from "./upgradeCopy.js";

const imagesOf = (p) => (p?.content?.additionalImages ? (p.additionalImages || []).map((i) => i.name) : []);

/** Images every stage has (shared) and, per stage, the ones only some stages have (differences). */
export const splitImages = (views, profiles) => {
  const lists = views.map((v) => imagesOf(profiles[v.linkedProfileId]));
  const shared = lists.length ? lists[0].filter((n) => lists.every((l) => l.includes(n))) : [];
  const differences = views.map((v, i) => ({ view: v, only: lists[i].filter((n) => !shared.includes(n)) })).filter((d) => d.only.length);
  return { shared, differences };
};

export default function RouteImages({ views, profiles, readOnly, onProfilesChanged }) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { shared, differences } = splitImages(views, profiles);
  const stages = views.map((v) => profiles[v.linkedProfileId]).filter(Boolean);

  const writeAll = async (change) => {
    setBusy(true);
    setError("");
    try {
      const updated = [];
      for (const p of stages) {
        const current = p.content?.additionalImages ? (p.additionalImages || []) : [];
        const next = change(current);
        if (JSON.stringify(next.map((i) => i.name)) === JSON.stringify(current.map((i) => i.name)) && Boolean(p.content?.additionalImages) === next.length > 0) continue;
        // Never leave a stage "enabled with no images": the section follows whether it has any.
        updated.push(await updateProfile(p.id, { content: { ...p.content, platform: true, additionalImages: next.length > 0 }, additionalImages: next }));
      }
      onProfilesChanged(updated);
    } catch (e) {
      setError(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    const name = draft.trim();
    const problem = validateImageRef(name);
    if (problem) { setError(problem); return; }
    await writeAll((cur) => (cur.some((i) => i.name === name) ? cur : [...cur, { id: `img-${Math.random().toString(36).slice(2, 12)}`, name, source: "upgrade:route" }]));
    setDraft("");
  };
  const remove = (name) => writeAll((cur) => cur.filter((i) => i.name !== name));

  return (
    <div className="upgrade-route-images">
      <div className="upgrade-help-line">
        <strong>Extra images</strong>
        <span className="subtle">{shared.length ? `${shared.length} for every update` : "none"}</span>
        <FieldLabelWithInfo label="What goes here" hint={EXTRA_IMAGES_HINT} />
      </div>
      {shared.length ? (
        <ul className="upgrade-image-list">
          {shared.map((n) => (
            <li key={n}><code>{n}</code>{!readOnly ? <> <Button variant="tertiary" className="mini" disabled={busy} onClick={() => remove(n)} aria-label={`Remove ${n} from every stage`}>Remove</Button></> : null}</li>
          ))}
        </ul>
      ) : null}
      {differences.length ? (
        <p className="subtle">Only some stages: {differences.map((d) => `stage ${d.view.id.slice(1)} also has ${d.only.join(", ")}`).join("; ")} (edit under that stage below).</p>
      ) : null}
      {!readOnly ? (
        <div className="upgrade-image-add">
          <label className="sr-only" htmlFor="upgrade-route-image">Image to add to every stage</label>
          <input id="upgrade-route-image" type="text" value={draft} placeholder="registry.example.com/team/tool:1.2" spellCheck={false} autoComplete="off"
            aria-invalid={error ? "true" : undefined} aria-describedby={error ? "upgrade-route-image-err" : undefined}
            onChange={(e) => { setDraft(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter") add(); }} disabled={busy} />
          <Button variant="secondary" className="mini" disabled={busy || !draft.trim()} onClick={add}>Add to every stage</Button>
        </div>
      ) : null}
      {error ? <p id="upgrade-route-image-err" className="field-error" role="alert">{error}</p> : null}
    </div>
  );
}
