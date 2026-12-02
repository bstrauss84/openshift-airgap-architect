/**
 * U11 (v2.3.0 owner finding): help popovers/tooltips must follow the page theme, and the
 * long-hint popover's Close control must stay readable in every state.
 *
 * Defect on the baseline: the popover panel was hardcoded dark (#1f2937 / #111827) in BOTH
 * themes, and the Close button kept the global light `.ghost` background (#ffffff; #f9fafb on
 * hover) while `.field-help-popover-actions .ghost:hover` set its text to #f9fafb — text equal
 * to background (1.00:1), so "Close" vanished on hover in the light theme.
 *
 * The checks resolve the shared stylesheet's custom properties for each theme and compute
 * WCAG contrast for: panel text, Close (normal / hover / focus), in light and dark.
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import FieldLabelWithInfo from "../src/components/FieldLabelWithInfo.jsx";

const css = fs
  .readFileSync(path.join(__dirname, "../src/styles.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");

/** Every innermost rule as { selectors: string[], decls: Record<string,string> }. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
  const decls = {};
  for (const d of m[2].split(";")) {
    const i = d.indexOf(":");
    if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return { selectors: m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")), decls };
});

function declsFor(selector) {
  const out = {};
  for (const r of rules) if (r.selectors.includes(selector)) Object.assign(out, r.decls);
  return out;
}

const tokens = {
  light: { ...declsFor("body") },
  dark: { ...declsFor("body"), ...declsFor('body[data-theme="dark"]') }
};
// :root tokens (if any) are the light defaults too.
Object.assign(tokens.light, { ...declsFor(":root"), ...tokens.light });
tokens.dark = { ...declsFor(":root"), ...tokens.dark };

function resolve(value, theme) {
  let v = String(value || "").trim();
  for (let i = 0; i < 5 && v.includes("var("); i++) {
    v = v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_, name, fb) => tokens[theme][name] ?? fb ?? "");
  }
  return v.trim();
}

function rgb(hex) {
  const h = hex.replace("#", "");
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
}
function lum(hex) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Effective property for `selectorChain` in a theme: base rules, then dark overrides. */
function prop(theme, property, selectors) {
  let val;
  for (const s of selectors) {
    const d = declsFor(s);
    if (d[property] !== undefined) val = d[property];
    if (theme === "dark") {
      const dd = declsFor(`body[data-theme="dark"] ${s}`);
      if (dd[property] !== undefined) val = dd[property];
    }
  }
  return val;
}

const bodyText = (theme) => (theme === "dark" ? declsFor('body[data-theme="dark"]').color : declsFor("body").color);
function textColor(theme, selectors) {
  const v = prop(theme, "color", selectors);
  return !v || v === "inherit" ? bodyText(theme) : resolve(v, theme);
}

const CLOSE = ".field-help-popover .field-help-popover-actions .field-help-popover-close";
const CLOSE_HOVER = `${CLOSE}:hover:not(:disabled)`;
const CLOSE_FOCUS = `${CLOSE}:focus-visible`;

afterEach(() => cleanup());

describe("U11 help popover theme parity", () => {
  for (const theme of ["light", "dark"]) {
    it(`${theme}: panels use the theme surface token, not a hardcoded dark colour`, () => {
      for (const sel of [".field-help-popover-content", ".field-tooltip-content", ".tooltip-info-content"]) {
        expect(prop(theme, "background", [sel]), sel).toMatch(/var\(--card-bg\)/);
        const bg = resolve(prop(theme, "background", [sel]), theme);
        expect(contrast(textColor(theme, [sel]), bg), `${sel} text`).toBeGreaterThanOrEqual(4.5);
      }
      // The light page must get a light panel.
      if (theme === "light") {
        expect(lum(resolve(prop(theme, "background", [".field-help-popover-content"]), theme))).toBeGreaterThan(0.8);
      }
    });

    it(`${theme}: Close is readable normal, hover and focus (>= 4.5:1)`, () => {
      const actionsBg = resolve(prop(theme, "background", [".field-help-popover-actions"]), theme);
      const normalBg = resolve(prop(theme, "background", [CLOSE]), theme);
      const effNormalBg = normalBg === "transparent" ? actionsBg : normalBg;
      expect(contrast(textColor(theme, [CLOSE]), effNormalBg)).toBeGreaterThanOrEqual(4.5);

      const hoverBg = resolve(prop(theme, "background", [CLOSE, CLOSE_HOVER]), theme);
      const hoverFg = textColor(theme, [CLOSE, CLOSE_HOVER]);
      expect(hoverFg.toLowerCase()).not.toBe(hoverBg.toLowerCase());
      expect(contrast(hoverFg, hoverBg === "transparent" ? actionsBg : hoverBg)).toBeGreaterThanOrEqual(4.5);

      const focus = declsFor(CLOSE_FOCUS);
      expect(focus.outline).toMatch(/solid/);
      const ring = resolve(focus.outline.replace(/^.*?solid\s+/, ""), theme);
      expect(contrast(ring, actionsBg)).toBeGreaterThanOrEqual(3); // non-text UI contrast
    });
  }

  // Owner decision (v2.3.0): the long-hint popover keeps an amber emphasis for **bold**
  // structure words, themed per mode. Defect on the plain-bold baseline: `strong` used
  // `color: inherit`, i.e. no emphasis colour at all.
  for (const theme of ["light", "dark"]) {
    it(`${theme}: **bold** emphasis is a themed amber token, distinct from body text, >= 4.5:1`, () => {
      const STRONG = ".field-help-popover-content strong";
      const raw = prop(theme, "color", [STRONG]);
      expect(raw, "emphasis uses the popover-scoped token").toMatch(/var\(--help-emphasis\)/);
      // Token is scoped to the popover (not a global body token).
      const scoped = {
        ...declsFor(".field-help-popover"),
        ...(theme === "dark" ? declsFor('body[data-theme="dark"] .field-help-popover') : {})
      };
      const emphasis = resolve(scoped["--help-emphasis"], theme);
      expect(emphasis).toMatch(/^#[0-9a-f]{6}$/i);
      const panel = resolve(prop(theme, "background", [".field-help-popover-content"]), theme);
      expect(contrast(emphasis, panel), `${theme} emphasis ${emphasis} on ${panel}`).toBeGreaterThanOrEqual(4.5);
      expect(emphasis.toLowerCase()).not.toBe(bodyText(theme).toLowerCase());
      // Amber hue: red > green > blue.
      const [r, g, b] = rgb(emphasis);
      expect(r > g && g > b, `${emphasis} is amber/brown`).toBe(true);
      expect(Number(resolve(prop(theme, "font-weight", [STRONG]).replace(/var\((--[\w-]+)\)/, (_, n) => scoped[n]), theme))).toBeGreaterThanOrEqual(600);
    });
  }

  // Owner approval 2026-12-02 (phase 2): the same themed emphasis in every shared helper surface. Defect on the
  // phase-1 baseline: the short hover tooltip and TooltipInfo rendered **bold** as plain bold (color: inherit).
  for (const theme of ["light", "dark"]) {
    it(`${theme}: the short tooltip and TooltipInfo use the approved emphasis (#92400e light / #fcd34d dark)`, () => {
      for (const [panel, strong] of [[".field-tooltip-content", ".field-tooltip-content strong"], [".tooltip-info-content", ".tooltip-info-content strong"]]) {
        expect(prop(theme, "color", [strong]), strong).toMatch(/var\(--help-emphasis\)/);
        const scoped = { ...declsFor(panel), ...(theme === "dark" ? declsFor(`body[data-theme="dark"] ${panel}`) : {}) };
        expect(scoped["--help-emphasis"].toLowerCase()).toBe(theme === "dark" ? "#fcd34d" : "#92400e");
        const bg = resolve(prop(theme, "background", [panel]), theme);
        expect(contrast(scoped["--help-emphasis"], bg)).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it("Close selectors out-rank the global .ghost theme rules (so they actually apply)", () => {
    // specificity (a,b,c): ids, classes/pseudo-classes/attributes, elements
    const spec = (s) => {
      const attrs = (s.match(/\[[^\]]+\]/g) || []).length;
      const cls = (s.match(/\.[\w-]+/g) || []).length;
      const pseudo = (s.match(/:(?!:)[\w-]+/g) || []).length;
      const els = (s.replace(/\[[^\]]+\]|\.[\w-]+|:[\w-]+(\([^)]*\))?/g, " ").match(/[a-z]+/gi) || []).length;
      return [0, attrs + cls + pseudo, els];
    };
    const gt = (a, b) => a[1] > b[1] || (a[1] === b[1] && a[2] > b[2]);
    expect(gt(spec(CLOSE), spec('body[data-theme="dark"] .ghost'))).toBe(true);
    expect(gt(spec(CLOSE), spec('body[data-theme="dark"] button'))).toBe(true);
    expect(gt(spec(CLOSE_HOVER), spec('body[data-theme="dark"] .ghost:hover:not(:disabled)'))).toBe(true);
  });

  it("the rendered long-hint popover's Close button carries the themed class", () => {
    render(<FieldLabelWithInfo label="Terms" hint={"x".repeat(400)} />);
    fireEvent.click(screen.getByRole("button", { name: /open help/i }));
    const close = screen.getByRole("button", { name: "Close" });
    expect(close.classList.contains("field-help-popover-close")).toBe(true);
    expect(close.closest(".field-help-popover-actions")).not.toBeNull();
  });
});
