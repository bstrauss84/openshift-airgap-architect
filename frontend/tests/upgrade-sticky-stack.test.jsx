/**
 * v2.3.0 owner QA correction (2026-12-01): no white strip across the sticky header after "Catalog data and pull secret".
 *
 * Root cause (measured in Chrome, evidence/sticky-gaps-before.txt): each sticky layer's offset was its measured height
 * rounded UP. The step row is 42.39px, so the route strip stuck at 43px and a 0.61px gap let the scrolled content
 * show through as a white line while the page was scrolled (the button scrolls it). Offsets are now rounded down and
 * the layers' z-order hides the sub-pixel overlap.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { stickyOffset } from "../src/upgrade/UpgradeShell.jsx";

const css = fs.readFileSync(path.resolve(__dirname, "../src/styles.css"), "utf8");
const z = (selector) => Number(new RegExp(`${selector.replace(/[.[\]]/g, (c) => `\\${c}`)}\\s*\\{[^}]*z-index:\\s*(\\d+)`).exec(css)?.[1]);

describe("sticky layers never leave a gap", () => {
  it("a fractional layer height gives the next layer an offset that overlaps it, never one that leaves a gap", () => {
    for (const h of [42.39, 42.01, 52, 26.5, 64.99]) {
      const off = parseFloat(stickyOffset({ getBoundingClientRect: () => ({ height: h }) }));
      expect(off).toBeLessThanOrEqual(h);
      expect(h - off).toBeLessThan(1);
    }
  });
  it("each lower layer is beneath the one above it, so the overlap is hidden", () => {
    expect(z(".mirroring-tabs")).toBeGreaterThan(z(".upgrade-route-strip"));
    expect(z(".upgrade-route-strip")).toBeGreaterThan(Number(/\.upgrade-stage-bar \{[\s\S]*?z-index:\s*(\d+)/.exec(css)[1]));
  });
});
