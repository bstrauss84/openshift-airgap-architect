/**
 * Frontend bundle budget (FQ-10).
 *
 * Replaces a single recursive byte count over dist/, which was misleading in two ways:
 * it counted static artwork as executable weight (three PNGs were 24.5% of the measured
 * total), and it could not distinguish code the browser must download before the app
 * runs from per-minor data fetched on demand.
 *
 * Metrics, three of them gating:
 *
 *   A  EAGER     (gating)  initial application JS + CSS: the entry chunk, every chunk
 *                          statically imported by it, and all CSS. This is what a user
 *                          waits for before the app is usable.
 *   B  LAZY      (gating)  the largest single on-demand chunk that is NOT a registered
 *                          workflow entry: per-minor catalog data, shared chunks and
 *                          anything unclassified. Gated per-chunk, not cumulatively,
 *                          because supported minors are cumulative by design (R8).
 *   D  WORKFLOW  (gating)  the largest lazily loaded workflow application chunk (v2.3.0):
 *                          a dynamic entry built from a source module registered in
 *                          bundle-budget.json `workflowEntries` (today: the Upgrade shell).
 *   C  TOTAL     (reported) every byte in dist/, artwork included. Informational.
 *
 * Classification (v2.3.0, owner decision): a lazy chunk is a workflow chunk ONLY when Vite's
 * build manifest (dist/.vite/manifest.json) says it is a dynamic entry whose SOURCE module is
 * registered in `workflowEntries`. Output file names are never consulted, so renaming a chunk
 * (or its source file) cannot move it into the larger budget: an unregistered chunk is held to
 * the strict B limit. A lazy code file the manifest does not describe, a registered workflow
 * entry absent from the build, or a missing manifest all fail closed.
 *
 * Thresholds and their derivation live in bundle-budget.json next to this script.
 *
 * Usage:  npm run build && npm run check-size
 *         --json   machine-readable output
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const KB = (bytes) => Math.round(bytes / 1024);

/** Files referenced by index.html: the eager set (cannot be gamed by renaming a chunk). */
export function eagerReferences(indexHtml) {
  const referenced = new Set();
  for (const re of [
    /<script[^>]+src="\/?([^"]+\.js)"/g,
    /<link[^>]+rel="modulepreload"[^>]+href="\/?([^"]+\.js)"/g,
    /<link[^>]+rel="stylesheet"[^>]+href="\/?([^"]+\.css)"/g,
  ]) {
    for (const m of indexHtml.matchAll(re)) referenced.add(m[1].replace(/^\.\//, ""));
  }
  return referenced;
}

/**
 * Pure evaluation. `files`: [{ path (relative to dist), bytes }]; `indexHtml`: string;
 * `manifest`: Vite manifest object (or null); `budget`: bundle-budget.json content.
 * Returns { results, failures, errors, ... }; never exits the process.
 */
export function evaluateBudget({ files, indexHtml, manifest, budget }) {
  const errors = [];
  const isCode = (f) => f.path.endsWith(".js") || f.path.endsWith(".css");
  const referenced = eagerReferences(indexHtml);
  const codeFiles = files.filter(isCode);
  const eagerFiles = codeFiles.filter((f) => referenced.has(f.path));
  const lazyFiles = codeFiles.filter((f) => !referenced.has(f.path));
  const strayCss = codeFiles.filter((f) => f.path.endsWith(".css") && !referenced.has(f.path));

  if (strayCss.length) errors.push(`stylesheet(s) not referenced from index.html: ${strayCss.map((f) => f.path).join(", ")}. Refusing to report a budget that silently excludes CSS.`);
  if (eagerFiles.length === 0) errors.push("no eager files resolved from index.html; the parser is wrong, not the bundle.");

  // Classify every lazy JS chunk from the manifest (source module + dynamic-entry flag).
  const workflowEntries = Array.isArray(budget.workflowEntries) ? budget.workflowEntries : [];
  const byFile = new Map();
  if (!manifest || typeof manifest !== "object") {
    errors.push("build manifest (dist/.vite/manifest.json) not found or unreadable; lazy chunks cannot be classified, so the budget refuses to run (vite.config.js must keep build.manifest: true).");
  } else {
    for (const [key, entry] of Object.entries(manifest)) {
      if (entry && typeof entry.file === "string") byFile.set(entry.file, { key, src: entry.src || null, isDynamicEntry: Boolean(entry.isDynamicEntry) });
    }
  }
  const classified = lazyFiles.filter((f) => f.path.endsWith(".js")).map((f) => {
    const m = byFile.get(f.path);
    if (manifest && !m) errors.push(`lazy chunk ${f.path} is not described by the build manifest; refusing to let it bypass classification.`);
    const isWorkflow = Boolean(m && m.isDynamicEntry && m.src && workflowEntries.includes(m.src));
    return { ...f, src: m?.src || null, category: isWorkflow ? "workflow" : "lazy" };
  });
  if (manifest) {
    for (const src of workflowEntries) {
      const hit = [...byFile.values()].find((m) => m.src === src && m.isDynamicEntry);
      if (!hit) errors.push(`registered workflow entry ${src} is not a dynamic entry in this build; update bundle-budget.json workflowEntries deliberately (stale registrations are refused).`);
    }
  }

  const largest = (list) => list.reduce((max, f) => (f.bytes > max.bytes ? f : max), { path: "(none)", bytes: 0, src: null });
  const largestLazy = largest(classified.filter((f) => f.category === "lazy"));
  const largestWorkflow = largest(classified.filter((f) => f.category === "workflow"));
  const eagerBytes = eagerFiles.reduce((n, f) => n + f.bytes, 0);
  const totalBytes = files.reduce((n, f) => n + f.bytes, 0);
  const nonCodeBytes = files.filter((f) => !isCode(f)).reduce((n, f) => n + f.bytes, 0);

  const results = [
    { id: "A", label: "eager app JS+CSS", actualKb: KB(eagerBytes), limitKb: budget.eagerAppJsCssKb, gating: true },
    { id: "B", label: `largest lazy chunk (${largestLazy.path})`, actualKb: KB(largestLazy.bytes), limitKb: budget.largestLazyChunkKb, gating: true, src: largestLazy.src },
    { id: "D", label: `largest workflow chunk (${largestWorkflow.path})`, actualKb: KB(largestWorkflow.bytes), limitKb: budget.largestWorkflowChunkKb, gating: true, src: largestWorkflow.src },
    { id: "C", label: "total dist (informational)", actualKb: KB(totalBytes), limitKb: null, gating: false },
  ];
  for (const r of results) {
    if (r.gating && !(Number.isFinite(r.limitKb) && r.limitKb > 0)) errors.push(`budget ${r.id} has no valid limit in bundle-budget.json`);
  }
  const failures = results.filter((r) => r.gating && Number.isFinite(r.limitKb) && r.actualKb > r.limitKb);
  return {
    results, failures, errors,
    eagerFiles: eagerFiles.map((f) => f.path).sort(),
    lazyChunkCount: lazyFiles.length,
    workflowChunks: classified.filter((f) => f.category === "workflow").map((f) => ({ path: f.path, src: f.src, kb: KB(f.bytes) })),
    nonCodeKb: KB(nonCodeBytes),
    pass: failures.length === 0 && errors.length === 0,
  };
}

function walk(dir, root, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, root, acc);
    else acc.push({ path: path.relative(root, full), bytes: st.size });
  }
  return acc;
}

function main() {
  const distDir = path.resolve(__dirname, "..", "dist");
  const budget = JSON.parse(fs.readFileSync(path.resolve(__dirname, "bundle-budget.json"), "utf8"));
  if (!fs.existsSync(distDir)) {
    console.error("check-bundle-size: dist/ not found. Run 'npm run build' first.");
    process.exit(1);
  }
  const indexHtmlPath = path.join(distDir, "index.html");
  if (!fs.existsSync(indexHtmlPath)) {
    console.error("check-bundle-size: dist/index.html not found; cannot determine the eager set.");
    process.exit(1);
  }
  const manifestPath = path.join(distDir, ".vite", "manifest.json");
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")); } catch { manifest = null; }
  const r = evaluateBudget({ files: walk(distDir, distDir), indexHtml: fs.readFileSync(indexHtmlPath, "utf8"), manifest, budget });

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    console.log("Frontend bundle budget");
    for (const x of r.results) {
      const limit = x.limitKb === null ? "reported" : `limit ${x.limitKb} KB`;
      const mark = !x.gating ? "·" : x.actualKb > x.limitKb ? "FAIL" : "ok";
      console.log(`  ${x.id}  ${x.label.padEnd(56)} ${String(x.actualKb).padStart(5)} KB  (${limit}) ${mark}`);
    }
    console.log(`     lazy chunks: ${r.lazyChunkCount}    workflow chunks: ${r.workflowChunks.map((w) => `${w.src} ${w.kb} KB`).join(", ") || "none"}    non-code assets: ${r.nonCodeKb} KB (not counted in A, B or D)`);
  }
  for (const e of r.errors) console.error(`check-bundle-size: ${e}`);
  if (r.failures.length) {
    for (const f of r.failures) console.error(`check-bundle-size: ${f.id} ${f.label} ${f.actualKb} KB exceeds limit ${f.limitKb} KB`);
    console.error(
      "\nDo not raise these limits to go green. See frontend/scripts/bundle-budget.json for the derivation,\n" +
        "and docs/minor-release/4.22/FQ10_BUNDLE_BUDGET_EVIDENCE.md for why the eager budget must stay flat\n" +
        "as supported minors accumulate."
    );
  }
  process.exit(r.pass ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
