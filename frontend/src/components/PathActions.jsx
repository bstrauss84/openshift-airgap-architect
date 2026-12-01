/**
 * OpenShift Airgap Architect - one way to show a server path (owner QA delta U10, 2026-12-01): the path, "Copy path",
 * and — where a server-side folder listing exists — "Browse files in Architect".
 *
 * Honest about where the path is: it is on the Architect SERVER (inside its container when Architect runs in Podman),
 * not necessarily on the machine running this browser, and a web page cannot open the visitor's native file manager.
 * Nothing here runs a command on the server; browsing uses the same allowlisted, read-only folder listing as the
 * transfer pickers.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import Button from "./Button.jsx";
import ServerFolderBrowser from "./ServerFolderBrowser.jsx";

/** Copies text; falls back to a hidden selection when the Clipboard API is unavailable (plain http, older browsers). */
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall back */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand?.("copy");
    ta.remove();
    return Boolean(ok);
  } catch { return false; }
}

export default function PathActions({ path, idPrefix, list = null, label = null, hint = true }) {
  const [copied, setCopied] = useState("");
  const [browsing, setBrowsing] = useState(false);
  if (!path) return null;
  const copy = async () => setCopied((await copyText(path)) ? "Copied." : "Copy failed: select the path and copy it.");
  return (
    <div className="oaa-path-actions">
      {label ? <span className="subtle oaa-path-label">{label}</span> : null}
      <code className="oaa-path-value">{path}</code>
      <span className="oaa-path-buttons">
        <Button variant="tertiary" className="mini" onClick={copy} aria-label={`Copy path ${path}`}>Copy path</Button>
        {list ? <Button variant="tertiary" className="mini" onClick={() => setBrowsing(true)}>Browse files in Architect</Button> : null}
        <span className="subtle" role="status">{copied}</span>
      </span>
      {hint ? <span className="subtle oaa-path-hint">On the Architect server (inside its container when it runs in Podman), which may not be this computer.</span> : null}
      {list ? <ServerFolderBrowser isOpen={browsing} onClose={() => setBrowsing(false)} onSelect={() => setBrowsing(false)} list={list} startPath={path} idPrefix={`${idPrefix}-browse`} title="Files on the Architect server" requireWritable={false} /> : null}
    </div>
  );
}
