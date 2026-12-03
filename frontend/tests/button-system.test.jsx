/**
 * v2.3.0 button system (owner decision 2026-12-02; docs/DESIGN_SYSTEM.md "Buttons").
 *
 * Defects on the baseline (e443bc1):
 * - the global secondary (.ghost) was #ffffff on white cards (light) and #1f2937 on #131e35 / #1e293b (dark);
 *   the Upgrade-scoped secondary was white (light) and TRANSPARENT (dark) — the colour of the panel beneath;
 * - the help popover's Close was transparent on its actions bar;
 * - <Button variant="danger"> (Mirroring's Stop run) rendered as a neutral secondary;
 * - destructive was #ef4444 under white text (3.76:1).
 *
 * The checks resolve the stylesheet's --btn-* tokens per theme and assert the contract.
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import Button from "../src/components/Button.jsx";

const rawCss = fs.readFileSync(path.join(__dirname, "../src/styles.css"), "utf8");
const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
  const decls = {};
  for (const d of m[2].split(";")) {
    const i = d.indexOf(":");
    if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
  return { selectors: m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")), decls };
});
const declsFor = (sel) => {
  const out = {};
  for (const r of rules) if (r.selectors.includes(sel)) Object.assign(out, r.decls);
  return out;
};
const tokens = { light: declsFor("body"), dark: { ...declsFor("body"), ...declsFor('body[data-theme="dark"]') } };
const resolve = (v, theme) => {
  let out = String(v || "").trim();
  for (let i = 0; i < 5 && out.includes("var("); i++) out = out.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, n) => tokens[theme][n] ?? "");
  return out.trim().toLowerCase();
};
const rgb = (hex) => {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const hex = /^#[0-9a-f]{6}$/;

afterEach(() => cleanup());

describe("button tokens", () => {
  for (const theme of ["light", "dark"]) {
    const t = (n) => resolve(`var(${n})`, theme);
    const surfaces = () => [t("--card-bg"), t("--card-bg-subtle"), resolve(declsFor(theme === "dark" ? 'body[data-theme="dark"]' : "body").background, theme)];

    it(`${theme}: every required token is defined as a colour`, () => {
      for (const n of ["--btn-primary-bg", "--btn-primary-bg-hover", "--btn-primary-fg", "--btn-secondary-bg", "--btn-secondary-bg-hover",
        "--btn-secondary-border", "--btn-secondary-fg", "--btn-danger-bg", "--btn-danger-fg", "--btn-disabled-bg", "--btn-disabled-fg",
        "--btn-tertiary-fg", "--btn-focus-ring"]) {
        expect(t(n), `${theme} ${n}`).toMatch(hex);
      }
    });

    it(`${theme}: text contrast >= 4.5:1 for primary, secondary (normal + hover), destructive`, () => {
      expect(contrast(t("--btn-primary-fg"), t("--btn-primary-bg"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("--btn-primary-fg"), t("--btn-primary-bg-hover"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("--btn-secondary-fg"), t("--btn-secondary-bg"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("--btn-secondary-fg"), t("--btn-secondary-bg-hover"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("--btn-danger-fg"), t("--btn-danger-bg"))).toBeGreaterThanOrEqual(4.5);
      for (const s of surfaces()) expect(contrast(t("--btn-tertiary-fg"), s), `tertiary on ${s}`).toBeGreaterThanOrEqual(4.5);
    });

    it(`${theme}: the secondary surface is never a surface colour, and its border stands out (>= 3:1) on every surface`, () => {
      for (const s of surfaces()) {
        expect(t("--btn-secondary-bg")).not.toBe(s);
        expect(contrast(t("--btn-secondary-border"), s), `border on ${s}`).toBeGreaterThanOrEqual(3);
        expect(contrast(t("--btn-focus-ring"), s), `focus ring on ${s}`).toBeGreaterThanOrEqual(3);
      }
      // Tinted blue: blue channel dominant.
      const [r, g, b] = rgb(t("--btn-secondary-bg"));
      expect(b > r && b >= g).toBe(true);
    });

    it(`${theme}: disabled is distinct from enabled and still legible`, () => {
      expect(t("--btn-disabled-bg")).not.toBe(t("--btn-secondary-bg"));
      expect(contrast(t("--btn-disabled-fg"), t("--btn-disabled-bg"))).toBeGreaterThanOrEqual(3);
    });
  }
});

describe("variant rules use the tokens (no per-variant hard-coded or transparent fill)", () => {
  it("secondary, primary and destructive read their fills from tokens", () => {
    expect(declsFor(".ghost").background).toBe("var(--btn-secondary-bg)");
    expect(declsFor(".ghost:hover:not(:disabled)").background).toBe("var(--btn-secondary-bg-hover)");
    expect(declsFor(".primary").background).toBe("var(--btn-primary-bg)");
    expect(declsFor(".danger").background).toBe("var(--btn-danger-bg)");
  });

  it("no theme- or Upgrade-scoped rule repaints the secondary fill", () => {
    for (const sel of ['body[data-theme="dark"] .ghost', ".upgrade-shell .ghost", 'body[data-theme="dark"] .upgrade-shell .ghost']) {
      expect(declsFor(sel).background, sel).toBeUndefined();
    }
  });

  it("the help popover Close is a secondary button (not the actions bar colour)", () => {
    const CLOSE = ".field-help-popover .field-help-popover-actions .field-help-popover-close";
    expect(declsFor(CLOSE).background).toBe("var(--btn-secondary-bg)");
    expect(declsFor(CLOSE).border).toMatch(/var\(--btn-secondary-border\)/);
    expect(declsFor(`${CLOSE}:hover:not(:disabled)`).background).toBe("var(--btn-secondary-bg-hover)");
  });

  // Defect found in browser QA: `body[data-theme="dark"] button { color: #e2e8f0 }` (0,1,2) out-ranks `.danger`
  // (0,1,0), so dark destructive text was #e2e8f0 on #dc2626 (3.92:1). Each filled variant re-asserts its text token.
  it("dark theme: every filled variant re-asserts its own text colour over the generic dark button rule", () => {
    expect(declsFor('body[data-theme="dark"] button').color).toBeDefined();
    expect(declsFor('body[data-theme="dark"] .primary').color).toBe("var(--btn-primary-fg)");
    expect(declsFor('body[data-theme="dark"] .ghost').color).toBe("var(--btn-secondary-fg)");
    expect(declsFor('body[data-theme="dark"] .danger').color).toBe("var(--btn-danger-fg)");
  });

  // Defect found in browser QA: the header exception had no full hover rule, so .ghost:hover painted the blue
  // secondary text and border over the header's dark translucent fill (blue on black).
  it("the header exception keeps white text on its dark fill in both themes, at rest and on hover", () => {
    for (const sel of [".app-header .ghost", 'body[data-theme="dark"] .app-header .ghost']) {
      expect(declsFor(sel).color, sel).toBe("#f9fafb");
      expect(declsFor(`${sel}:hover:not(:disabled)`).color, `${sel}:hover`).toBe("#ffffff");
      expect(declsFor(`${sel}:hover:not(:disabled)`)["border-color"], `${sel}:hover`).toMatch(/rgba\(255, 255, 255/);
    }
  });

  // B1: "mini" is a size modifier with one definition for every filled variant (it existed for .ghost only).
  it("the mini size is identical for primary, secondary and destructive", () => {
    const rule = rules.find((r) => r.selectors.includes(".ghost.mini"));
    expect(rule?.selectors).toEqual(expect.arrayContaining([".primary.mini", ".ghost.mini", ".danger.mini"]));
    for (const k of ["padding", "font-size", "min-height"]) expect(rule.decls[k], k).toBeDefined();
    for (const sel of [".primary.mini", ".danger.mini"]) {
      const own = rules.filter((r) => r.selectors.includes(sel) && r !== rule);
      for (const r of own) for (const k of ["padding", "font-size", "min-height", "line-height"]) expect(r.decls[k], `${sel} overrides ${k}`).toBeUndefined();
    }
  });

  it("the secondary destructive has a visible hover state that out-ranks the generic secondary hover", () => {
    const base = declsFor(".ghost.destructive"), hov = declsFor(".ghost.destructive:hover:not(:disabled)");
    expect(hov.background && hov.background !== base.background).toBe(true);
    expect(contrast(hov.color.toLowerCase(), hov.background.toLowerCase())).toBeGreaterThanOrEqual(4.5);
    const dbase = declsFor('body[data-theme="dark"] .ghost.destructive'), dhov = declsFor('body[data-theme="dark"] .ghost.destructive:hover:not(:disabled)');
    expect(dhov.background && dhov.background !== dbase.background).toBe(true);
    expect(dhov.color).toBeDefined();
  });

  it("the secondary destructive keeps text contrast >= 4.5:1 in light and dark", () => {
    const light = declsFor(".ghost.destructive");
    expect(contrast(light.color.toLowerCase(), light.background.toLowerCase())).toBeGreaterThanOrEqual(4.5);
    const dark = declsFor('body[data-theme="dark"] .ghost.destructive');
    // rgba(127, 29, 29, 0.35) over the dark card #131e35 ≈ #3a1f2f
    expect(contrast(dark.color.toLowerCase(), "#3a1f2f")).toBeGreaterThanOrEqual(4.5);
  });

  it("every variant has a visible focus ring", () => {
    const rule = rules.find((r) => r.selectors.includes(".ghost:focus-visible"));
    expect(rule?.selectors).toEqual(expect.arrayContaining([".primary:focus-visible", ".danger:focus-visible", ".tertiary:focus-visible"]));
    expect(rule.decls.outline).toMatch(/2px solid var\(--btn-focus-ring\)/);
  });

  it("hover lift is pointer-only and reduced motion removes lift and press", () => {
    expect(rawCss).toMatch(/@media \(hover: hover\)\s*\{\s*\.primary:hover:not\(:disabled\),\s*\.ghost:hover:not\(:disabled\),\s*\.danger:hover:not\(:disabled\)\s*\{\s*transform: translateY\(-1px\)/);
    const rm = rawCss.slice(rawCss.indexOf("@media (prefers-reduced-motion: reduce)"));
    const block = rm.slice(0, rm.indexOf("transform: none !important"));
    for (const s of ["button:active", ".ghost:hover:not(:disabled)", ".primary:active:not(:disabled)", ".danger:hover:not(:disabled)"]) {
      expect(block, s).toContain(s);
    }
  });
});

describe("Button component variants", () => {
  it.each([
    ["primary", "primary"],
    ["secondary", "ghost"],
    ["tertiary", "tertiary"],
    ["destructive", "danger"],
    ["danger", "danger"]
  ])("variant=%s renders .%s", (variant, cls) => {
    render(<Button variant={variant}>Go</Button>);
    expect(screen.getByRole("button", { name: "Go" }).classList.contains(cls)).toBe(true);
  });

  it("defaults to secondary and keeps its accessible name", () => {
    render(<Button aria-label="Close dialog">×</Button>);
    const b = screen.getByRole("button", { name: "Close dialog" });
    expect(b.className).toBe("ghost");
    expect(b.getAttribute("type")).toBe("button");
  });
});
