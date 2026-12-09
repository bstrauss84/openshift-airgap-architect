/**
 * v2.4.0 U5d-1 (D-U5d-3): headings by level — CSS contract.
 *
 * The accent bar marks major section headings inside cards (h3) and nothing deeper: dialog titles and headings inside
 * dialogs are plain, and sub-section headings (h4) carry no bar and share one size. jsdom computes no layout, so the
 * rendered result is checked in the browser (U5d heading inventory, before/after screenshots); this pins the rules.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(path.join(__dirname, "..", "src", "styles.css"), "utf8");
const block = (selector) => {
  const i = css.indexOf(`${selector} {`);
  expect(i, selector).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf("}", i));
};

describe("headings by level", () => {
  it("major section headings (h3) keep the accent bar", () => {
    expect(block("h3:not(.card-title):not(.landing-card-title)")).toMatch(/border-left:\s*4px solid/);
  });
  it("dialog headings have no bar, one size, and come after the section rule", () => {
    const sel = '[role="dialog"] h3:not(.card-title):not(.landing-card-title)';
    const b = block(sel);
    expect(b).toMatch(/border-left:\s*0/);
    expect(b).toMatch(/font-size:\s*1\.125rem/);
    expect(css.indexOf(sel)).toBeGreaterThan(css.indexOf("h3:not(.card-title):not(.landing-card-title) {"));
    expect(css).toMatch(/\.modal h3:not\(\.card-title\):not\(\.landing-card-title\),/);
  });
  it("sub-section headings (h4) carry no bar and share one size", () => {
    for (const sel of [".networking-group-title", ".platform-specifics-subsection", ".trust-section-title"]) {
      const b = block(sel);
      expect(b, sel).not.toMatch(/border-left/);
      expect(b, sel).toMatch(/font-size:\s*1rem/);
    }
  });
});
