/**
 * v2.3.0 bundle budget classification (owner decision 2026-12-03, Option B with conditions).
 *
 * origin CI 47173747087 on 97b8e8d failed "Frontend bundle budget (FQ-10)": the only lazy limit (150 KB, derived for
 * scenario catalogs) caught the Upgrade workflow chunk (246 KB). The fix adds a SEPARATE workflow-code limit and
 * classifies chunks by the build manifest's SOURCE module — never by output file name — while every catalog, shared
 * or unclassified chunk stays under 150 KB and the eager 1320 KB limit is unchanged.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { evaluateBudget } from "../scripts/check-bundle-size.js";

const budget = JSON.parse(fs.readFileSync(path.join(__dirname, "../scripts/bundle-budget.json"), "utf8"));
const KB = 1024;
const html = '<script type="module" src="/assets/index-A.js"></script><link rel="stylesheet" href="/assets/index-A.css">';
const base = () => ({
  files: [{ path: "index.html", bytes: 600 }, { path: "assets/index-A.js", bytes: 900 * KB }, { path: "assets/index-A.css", bytes: 100 * KB }],
  manifest: { "index.html": { file: "assets/index-A.js", src: "index.html", isEntry: true } },
});
const withChunk = (s, file, kb, src, dynamic = true) => {
  s.files.push({ path: file, bytes: kb * KB });
  s.manifest[src || `_${file}`] = { file, ...(src ? { src } : {}), ...(dynamic ? { isDynamicEntry: true } : {}) };
  return s;
};
const withWorkflow = (s, kb = 246) => withChunk(s, "assets/UpgradeShell-x.js", kb, "src/upgrade/UpgradeShell.jsx");
const run = (s, b = budget) => evaluateBudget({ files: s.files, indexHtml: html, manifest: s.manifest, budget: b });
const byId = (r, id) => r.results.find((x) => x.id === id);

describe("budget limits (owner conditions)", () => {
  it("keeps the eager 1320 KB and catalog/lazy 150 KB limits unchanged and adds a measured 280 KB workflow limit", () => {
    expect(budget.eagerAppJsCssKb).toBe(1320);
    expect(budget.largestLazyChunkKb).toBe(150);
    expect(budget.largestWorkflowChunkKb).toBe(280);
    expect(budget.workflowEntries).toEqual(["src/upgrade/UpgradeShell.jsx"]);
    expect(budget.derivation.D_largestWorkflowChunk.measuredBytes).toBe(251582);
  });
});

describe("classification by source module", () => {
  it("the real-sized Upgrade chunk passes its own limit; catalogs under 150 KB pass", () => {
    const r = run(withChunk(withWorkflow(base()), "assets/vsphere-agent-y.js", 105, "src/data/catalogs/4.22/vsphere-agent.json"));
    expect(r.pass).toBe(true);
    expect(byId(r, "D").actualKb).toBe(246);
    expect(byId(r, "B").actualKb).toBe(105);
  });

  it("an oversized CATALOG chunk still fails the 150 KB limit", () => {
    const r = run(withChunk(withWorkflow(base()), "assets/bare-metal-agent-z.js", 160, "src/data/catalogs/4.22/bare-metal-agent.json"));
    expect(r.pass).toBe(false);
    expect(r.failures.map((f) => f.id)).toEqual(["B"]);
  });

  it("an oversized WORKFLOW chunk fails its own 280 KB limit", () => {
    const r = run(withWorkflow(base(), 300));
    expect(r.failures.map((f) => f.id)).toEqual(["D"]);
  });

  it("an unclassified lazy chunk cannot use the workflow limit: it is held to 150 KB", () => {
    const r = run(withChunk(withWorkflow(base()), "assets/SomethingNew-q.js", 200, "src/other/SomethingNew.jsx"));
    expect(r.failures.map((f) => f.id)).toEqual(["B"]);
  });

  it("renaming does not help: a chunk named like the Upgrade shell but built from another source is held to 150 KB", () => {
    const s = withWorkflow(base());
    const r = run(withChunk(s, "assets/UpgradeShell-evil.js", 200, "src/evil/Payload.jsx"));
    expect(r.failures.map((f) => f.id)).toEqual(["B"]);
  });

  it("a registered source that is NOT a dynamic entry gets no workflow limit", () => {
    const s = base();
    withChunk(s, "assets/UpgradeShell-x.js", 246, "src/upgrade/UpgradeShell.jsx", false);
    const r = run(s);
    expect(r.pass).toBe(false);
    expect(r.errors.join(" ")).toMatch(/registered workflow entry src\/upgrade\/UpgradeShell\.jsx is not a dynamic entry/);
    expect(r.failures.map((f) => f.id)).toEqual(["B"]);
  });

  it("a shared (non-entry) chunk over 150 KB fails B", () => {
    const r = run(withChunk(withWorkflow(base()), "assets/shared-abc.js", 151, null, false));
    expect(r.failures.map((f) => f.id)).toEqual(["B"]);
  });
});

describe("fail closed: nothing bypasses enforcement", () => {
  it("a lazy chunk the manifest does not describe fails", () => {
    const s = withWorkflow(base());
    s.files.push({ path: "assets/orphan-1.js", bytes: 10 * KB });
    const r = run(s);
    expect(r.pass).toBe(false);
    expect(r.errors.join(" ")).toMatch(/orphan-1\.js is not described by the build manifest/);
  });

  it("a missing manifest fails (no silent fallback to unclassified)", () => {
    const s = withWorkflow(base());
    const r = evaluateBudget({ files: s.files, indexHtml: html, manifest: null, budget });
    expect(r.pass).toBe(false);
    expect(r.errors.join(" ")).toMatch(/build manifest .* not found/);
  });

  it("a stale workflow registration fails", () => {
    const r = run(withChunk(base(), "assets/x-1.js", 20, "src/data/catalogs/4.22/x.json"));
    expect(r.pass).toBe(false);
    expect(r.errors.join(" ")).toMatch(/registered workflow entry .* is not a dynamic entry/);
  });

  it("a budget without a workflow limit fails rather than skipping D", () => {
    const { largestWorkflowChunkKb, ...noD } = budget;
    const r = run(withWorkflow(base()), noD);
    expect(r.pass).toBe(false);
    expect(r.errors.join(" ")).toMatch(/budget D has no valid limit/);
  });

  it("the eager limit still applies", () => {
    const s = withWorkflow(base());
    s.files[1].bytes = 1400 * KB;
    expect(run(s).failures.map((f) => f.id)).toEqual(["A"]);
  });
});
