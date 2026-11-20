/**
 * OpenShift Airgap Architect - Upgrade › Choose content › one stage's differences from the route (v2.3.0 U05).
 *
 * The old stage-only editor repeated the whole operator picker. A stage normally differs from the route in a
 * few ways only; this shows exactly those — an operator only in this stage, one the other stages have but this
 * one does not, a version range — each with a one-click undo. The full catalog controls for this stage stay
 * available, collapsed, for the rare case that needs them.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import Button from "../components/Button.jsx";
import { updateProfile } from "../mirroring/mirroringApi.js";
import { absentFromCatalog } from "./OperatorMatrix.jsx";

const keyOf = (op) => `${op.catalog || "redhat"}|${op.name}`;

/** What makes this stage different from the others (names only; channels legitimately differ per minor). */
export const stageDifferences = (profile, others) => {
  const mine = profile?.content?.operators ? profile.operators.selected : [];
  const otherSets = others.map((p) => new Set((p?.content?.operators ? p.operators.selected : []).map(keyOf)));
  const mineKeys = new Set(mine.map(keyOf));
  const inAllOthers = (k) => otherSets.length > 0 && otherSets.every((s) => s.has(k));
  const onlyHere = otherSets.length ? mine.filter((op) => !otherSets.some((s) => s.has(keyOf(op)))) : [];
  const ranged = mine.filter((op) => op.minVersion || op.maxVersion);
  const firstOther = others.find((p) => p?.content?.operators);
  const notHere = firstOther ? firstOther.operators.selected.filter((op) => inAllOthers(keyOf(op)) && !mineKeys.has(keyOf(op))) : [];
  return { onlyHere, ranged, notHere };
};

export default function StageDifferences({ view, profile, others, readOnly, onProfileChanged, statusByMinor = {} }) {
  const [undo, setUndo] = useState(null);
  const [error, setError] = useState("");
  const { onlyHere, ranged, notHere } = stageDifferences(profile, others);
  // Not offered back when this stage's catalog does not publish it (that is decided in the operator table).
  const notHereShown = notHere.filter((op) => !absentFromCatalog({ name: op.name, catalog: op.catalog || "redhat" }, view.minor, statusByMinor));
  const save = async (selected, label) => {
    setError("");
    try {
      const before = profile.operators.selected;
      onProfileChanged(await updateProfile(profile.id, { operators: { selected } }));
      setUndo({ label, selected: before });
    } catch (e) { setError(String(e.message || e)); }
  };
  const none = !onlyHere.length && !ranged.length && !notHereShown.length;
  return (
    <div className="upgrade-stage-diff" aria-label={`Stage ${view.id.slice(1)}: differences from the route`}>
      {none ? <p className="subtle">No stage-only changes: this stage mirrors the route&apos;s operators from its own {view.minor} catalog.</p> : (
        <ul className="upgrade-check-list">
          {onlyHere.map((op) => (
            <li key={`only-${keyOf(op)}`}>
              <strong>{op.displayName || op.name}</strong> — only in this stage{op.defaultChannel ? ` (${op.defaultChannel})` : ""}.
              {!readOnly ? <> <Button variant="tertiary" className="mini" onClick={() => save(profile.operators.selected.filter((x) => keyOf(x) !== keyOf(op)), `${op.name} removed from this stage`)}>Remove from this stage</Button></> : null}
            </li>
          ))}
          {notHereShown.map((op) => (
            <li key={`not-${keyOf(op)}`}>
              <strong>{op.displayName || op.name}</strong> — in every other stage, not in this one.
              {!readOnly ? <> <Button variant="tertiary" className="mini" onClick={() => save([...profile.operators.selected, { ...op, id: `${op.catalogImage?.replace(/:v\d+\.\d+$/, `:v${view.minor}`) || op.catalog}::${op.name}`, catalogImage: op.catalogImage ? op.catalogImage.replace(/:v\d+\.\d+$/, `:v${view.minor}`) : op.catalogImage, minVersion: undefined, maxVersion: undefined, sources: ["upgrade:route"] }], `${op.name} added back to this stage`)}>Add it back</Button></> : null}
            </li>
          ))}
          {ranged.map((op) => (
            <li key={`range-${keyOf(op)}`}>
              <strong>{op.displayName || op.name}</strong> — version range {op.minVersion || "any"} to {op.maxVersion || "latest"} in this stage.
              {!readOnly ? <> <Button variant="tertiary" className="mini" onClick={() => save(profile.operators.selected.map((x) => (keyOf(x) === keyOf(op) ? { ...x, minVersion: undefined, maxVersion: undefined } : x)), `${op.name} range cleared`)}>Clear the range</Button></> : null}
            </li>
          ))}
        </ul>
      )}
      {undo ? <p className="upgrade-matrix-feedback" role="status">{undo.label}. <Button variant="tertiary" className="mini" onClick={async () => { const u = undo; setUndo(null); try { onProfileChanged(await updateProfile(profile.id, { operators: { selected: u.selected } })); } catch (e) { setError(String(e.message || e)); } }}>Undo</Button></p> : null}
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </div>
  );
}
