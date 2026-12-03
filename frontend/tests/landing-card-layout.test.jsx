/**
 * v2.3.0 release QA (2026-12-03): landing card descriptions were cut off. `.landing-card-desc` was absolutely
 * positioned (top 66.67% + translateY(-50%) + bottom 52px), giving it a fixed height that could not grow the card:
 * the Upgrade description was clipped at every width (13–130 px) and all three on phones (Chrome measurement,
 * release/scripts/landing-clip.mjs). The text now flows inside a column layout and the card grows with it.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const css = fs.readFileSync(path.join(__dirname, "../src/styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (sel) => {
  const out = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(sel)) continue;
    for (const d of m[2].split(";")) { const i = d.indexOf(":"); if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim(); }
  }
  return out;
};

describe("landing card text is in normal flow (never clipped)", () => {
  it("the description and title block are static, unclipped flow items of a column layout", () => {
    expect(rule(".landing-card .landing-card-inner")).toMatchObject({ display: "flex", "flex-direction": "column" });
    expect(rule(".landing-card .landing-card-desc")).toMatchObject({ position: "static", transform: "none", overflow: "visible" });
    expect(rule(".landing-card .landing-card-top")).toMatchObject({ position: "static", transform: "none" });
  });
  it("the footer rail's space is reserved so it never covers the description", () => {
    const pad = parseInt(rule(".landing-card .landing-card-inner")["padding-bottom"], 10);
    expect(pad).toBeGreaterThanOrEqual(52);
  });
});
