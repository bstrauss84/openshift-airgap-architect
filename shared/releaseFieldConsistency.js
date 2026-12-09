/**
 * OpenShift release field consistency (v2.4.0, backlog item 16).
 *
 * Install state names its OpenShift release in several fields. The canonical v3 pair is version.selectedMinor and
 * version.selectedPatch; version.selectedChannel, version.selectedVersion (v2), release.channel and
 * release.patchVersion (v1) are derived or legacy copies. Different readers prefer different copies, so when they
 * disagree — e.g. selectedMinor 4.22 with a leftover selectedVersion 4.20.46 — one part of the app loads 4.22 data
 * while another asks for 4.20 data and the app crashes on load.
 *
 * findReleaseFieldConflicts(state) reports whether every release field that is present names the same minor, and
 * every patch field that is present names the same patch. Absent, null, empty or "null" values are ignored (a release
 * may legitimately be unselected); a value that is present but is not a version is a conflict. It never chooses a
 * winner: callers refuse (import) or ask the user (recovery screen).
 *
 * Only release field paths and version strings are reported — never other state.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { getMinorVersion, normalizeVersion } from "./versionUtils.js";
import { normalizeChannelToMinor } from "./stateMigration.js";

const MINOR_FIELDS = [
  ["version.selectedMinor", (s) => s?.version?.selectedMinor],
  ["version.selectedChannel", (s) => s?.version?.selectedChannel],
  ["release.channel", (s) => s?.release?.channel]
];
const PATCH_FIELDS = [
  ["version.selectedPatch", (s) => s?.version?.selectedPatch],
  ["version.selectedVersion", (s) => s?.version?.selectedVersion],
  ["release.patchVersion", (s) => s?.release?.patchVersion]
];

const present = (v) => v !== undefined && v !== null && !(typeof v === "string" && (v.trim() === "" || v.trim().toLowerCase() === "null"));

/** "4.22", "stable-4.22", "eus-4.22" -> "4.22", read exactly as state migration reads a channel; null otherwise. */
function minorOfChannelOrMinor(value) {
  const minor = normalizeChannelToMinor(value.trim());
  if (!minor) return null;
  try { return getMinorVersion(minor); } catch { return null; }
}

/** "4.22.10" -> { patch: "4.22.10", minor: "4.22" }; null unless a full patch version ("4.22" alone is not one). */
function parsePatch(value) {
  const cleaned = value.trim();
  try {
    const patch = normalizeVersion(cleaned);
    // normalizeVersion pads a bare minor ("4.22" -> "4.22.0"); only an exact round trip was a full patch.
    if (cleaned !== patch && cleaned !== `v${patch}`) return null;
    return { patch, minor: getMinorVersion(patch) };
  } catch { return null; }
}

/**
 * @returns {{ ok: boolean, fields: Array<{path: string, value: string, minor: string|null, patch?: string|null}>,
 *            minors: string[], patches: string[], unreadable: string[] }}
 */
export function findReleaseFieldConflicts(state) {
  const fields = [];
  const unreadable = [];
  for (const [path, get] of MINOR_FIELDS) {
    const v = get(state);
    if (!present(v)) continue;
    const minor = minorOfChannelOrMinor(String(v));
    fields.push({ path, value: String(v), minor });
    if (!minor) unreadable.push(path);
  }
  for (const [path, get] of PATCH_FIELDS) {
    const v = get(state);
    if (!present(v)) continue;
    const parsed = parsePatch(String(v));
    fields.push({ path, value: String(v), minor: parsed?.minor || null, patch: parsed?.patch || null });
    if (!parsed) unreadable.push(path);
  }
  const minors = [...new Set(fields.map((f) => f.minor).filter(Boolean))];
  const patches = [...new Set(fields.map((f) => f.patch).filter(Boolean))];
  return { ok: unreadable.length === 0 && minors.length <= 1 && patches.length <= 1, fields, minors, patches, unreadable };
}

/** One line naming each release field and its value, for error messages (version strings only). */
export function describeReleaseFields(result) {
  return result.fields.map((f) => `${f.path} ${JSON.stringify(f.value)}`).join(", ");
}

export default { findReleaseFieldConflicts, describeReleaseFields };
