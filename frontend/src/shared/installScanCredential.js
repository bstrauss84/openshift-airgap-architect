/**
 * Which credential an Install catalog scan sends (v2.4.0 U5c-0).
 *
 * This is the precedence `OperatorsStep.startScan` has always used, moved here unchanged so that the request and
 * the read-only "next scan uses" line on the Operators page are computed by ONE function and cannot disagree:
 *
 *   1. a pull secret pasted on the Operators page (component state; never stored);
 *   2. the Blueprint pull secret, only while "Retain pull secret for use on subsequent pages" is ticked;
 *   3. the Identity & Access pull secret (`credentials.pullSecretPlaceholder`), unless it is empty or `{"auths":{}}`;
 *   4. nothing: the request carries no secret and the server authenticates with REGISTRY_AUTH_FILE, if configured.
 *
 * The server's mounted Red Hat pull secret (PULL_SECRET_FILE and friends, `GET /api/secrets/rh-pull-secret`) is
 * deliberately absent: Install scans have never used it. Run oc-mirror's "mounted" option does.
 *
 * Values are passed through exactly as before (no trimming, no parsing), so the request body is byte-identical.
 * The returned `source` names a source only; callers must never display `secret`.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */

const EMPTY_AUTHS = "{\"auths\":{}}";

/**
 * @param {object} input
 * @param {string} [input.pastedSecret] the Operators page paste
 * @param {object} [input.blueprint] `state.blueprint`
 * @param {object} [input.credentials] `state.credentials`
 * @param {boolean} [input.registryAuthAvailable] `GET /api/operators/credentials` → available (REGISTRY_AUTH_FILE)
 * @returns {{ source: "pasted" | "blueprint" | "identity" | "server" | "none", secret: string }}
 */
export function resolveInstallScanCredential({ pastedSecret, blueprint, credentials, registryAuthAvailable } = {}) {
  if (pastedSecret) return { source: "pasted", secret: pastedSecret };
  if (blueprint?.blueprintRetainPullSecret && blueprint?.blueprintPullSecretEphemeral?.trim()) {
    return { source: "blueprint", secret: blueprint.blueprintPullSecretEphemeral };
  }
  const placeholder = credentials?.pullSecretPlaceholder;
  if (placeholder && placeholder.trim() && placeholder !== EMPTY_AUTHS) return { source: "identity", secret: placeholder };
  return { source: registryAuthAvailable ? "server" : "none", secret: "" };
}

/** The read-only sentence for each source. Names the source, never its content. */
export const INSTALL_SCAN_CREDENTIAL_TEXT = {
  pasted: "Next scan uses: the pull secret entered on this page (for this scan only; not saved).",
  blueprint: "Next scan uses: the pull secret retained from Blueprint (kept in memory only).",
  identity: "Next scan uses: the installation pull secret from Identity & Access.",
  server: "Next scan uses: the server's registry auth file (REGISTRY_AUTH_FILE). No pull secret is sent from this page.",
  none: "No credential is available for scanning. Paste a pull secret above, or configure REGISTRY_AUTH_FILE on the server.",
};

/** Added to the "none" sentence when the server has a mounted pull secret, which scans do not use (F-2). */
export const MOUNTED_NOT_USED_FOR_SCANS =
  "The server's mounted pull secret is for Run oc-mirror's “mounted” option and is not used for catalog scans.";
