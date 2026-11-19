/**
 * OpenShift Airgap Architect - what to carry across, shown where a transfer is ready (v2.3.0 owner
 * item 8; used by Mirroring's Prepare transfer and Upgrade's Mirror / Carry across): the exact folder,
 * every archive with its size, the checksum file and the plan folder, how to verify on arrival, and
 * the next action. Paths are server paths; nothing here reads or moves files.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";

export const fmtBytes = (n) => (n == null ? "" : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GiB` : n >= 1024 ** 2 ? `${Math.round(n / 1024 ** 2)} MiB` : `${n} bytes`);

export default function TransferFilesBox({ dir, archives = [], preparedAt = null, title = "Ready to carry across.", badge = null, next = null, warning = null }) {
  const total = archives.reduce((n, a) => n + (a.bytes || 0), 0);
  return (
    <div className="oaa-files-box" role="group" aria-label="Files to carry across">
      <p><strong>{title}</strong> {badge}{" "}Copy this whole folder{preparedAt ? ` (prepared ${new Date(preparedAt).toLocaleString()})` : ""}:</p>
      <pre className="oaa-path"><code>{dir}</code></pre>
      <ul className="oaa-files-list">
        {archives.map((a) => <li key={a.file}><code>{a.file}</code> · {fmtBytes(a.bytes)}</li>)}
        <li><code>SHA256SUMS</code> · the checksum of every file</li>
        <li><code>oaa-transfer/</code> · the ImageSetConfiguration, the plan and a README</li>
      </ul>
      {archives.length > 1 ? <p className="subtle">{archives.length} archive files, {fmtBytes(total)} in total.</p> : null}
      {warning ? <p className="note warning">{warning}</p> : null}
      <p className="subtle">On arrival, check it is complete: <code>cd &lt;folder&gt; &amp;&amp; sha256sum -c SHA256SUMS</code> — every line must say <code>OK</code>.{next ? <> {next}</> : null}</p>
    </div>
  );
}
