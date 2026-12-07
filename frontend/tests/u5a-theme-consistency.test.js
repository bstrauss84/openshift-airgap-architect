/**
 * v2.4.0 U5a — objective theme and component consistency fixes, pinned at source level (jsdom does no styling; the
 * visual result is covered by the owner's before/after screenshots). The undefined-variable guard is
 * css-custom-properties-defined.test.js.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "../src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
const css = read("styles.css");

describe("U5a consistency", () => {
  it("no button uses a size class that has no CSS (`small`); compact buttons use the design system's `mini`", () => {
    const offenders = walk(SRC).filter((f) => f.endsWith(".jsx")).flatMap((f) => {
      const t = fs.readFileSync(f, "utf8");
      return /className="[^"]*\bsmall\b[^"]*"/.test(t) ? [path.relative(SRC, f)] : [];
    });
    expect(offenders).toEqual([]);
    expect(/(^|\n)\s*\.small\s*[,{]/.test(css)).toBe(false); // still no such class: nothing silently relies on it
  });

  it("Mirroring's tab focus ring uses the theme's focus token (it was a fixed light-mode blue)", () => {
    expect(css).toMatch(/\.mirroring-tab:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--btn-focus-ring\)/);
  });

  it("the pill badges have dark-theme colours", () => {
    expect(css).toMatch(/body\[data-theme="dark"\] \.badge\s*\{/);
    expect(css).toMatch(/body\[data-theme="dark"\] \.badge\.warning\s*\{/);
  });

  it("no unstyled status modifier class is generated, and the duplicate Mirroring scroll-margin rule is gone", () => {
    expect(read("mirroring/ProfileWorkspace.jsx")).not.toMatch(/mirroring-status-\$\{/);
    expect((css.match(/\.mirroring-shell \[id\] \{ scroll-margin-top/g) || []).length).toBe(1);
  });

  it("dialog action rows use classes, not one-off inline flex styles", () => {
    expect(read("components/RunConfirmationModal.jsx")).toMatch(/className="run-confirmation-modal-footer">/);
    expect(css).toMatch(/\.run-confirmation-modal-footer \{ display: flex; justify-content: flex-end; gap: 12px; \}/);
    const app = read("App.jsx");
    expect(app).not.toMatch(/style=\{\{ display: ['"]flex['"], gap: ['"]1rem['"], marginTop/);
  });
});
