/**
 * v2.4.0 U5d-3 (owner decisions D-U5d-6 and D-U5d-1).
 *  - Mirroring on a phone: the step header scrolls away (no longer pinned below 600 px, as Upgrade's), the section tab
 *    row stays reachable; when its tabs do not fit, a fade shows only on a side where more tabs are hidden, the selected
 *    tab is kept fully visible and clear of the fades (click, keys, footer), and a fade never covers the selected tab.
 *  - Collapsible headers are flat: the card's surface, a token hover tint and their own keyboard focus ring.
 * jsdom does no layout: useTabRowOverflow runs against a fixed geometry here, and the real-browser check (390, 320 and
 * 1280 px, arrow keys / Home / End) is in the U5d evidence (kbd-tabs-u5d3.txt).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect, afterEach } from "vitest";
import React, { useRef, useState } from "react";
import fs from "node:fs";
import path from "node:path";
import { render, cleanup, fireEvent, act } from "@testing-library/react";
import { useTabRowOverflow, TAB_FADE_PX } from "../src/mirroring/ProfileWorkspace.jsx";

const css = fs.readFileSync(path.join(__dirname, "..", "src", "styles.css"), "utf8");

// A row 300 px wide holding tabs of the given widths laid out side by side.
function geometry(row, widths) {
  let scroll = 0;
  const total = widths.reduce((a, b) => a + b, 0);
  Object.defineProperty(row, "clientWidth", { configurable: true, get: () => 300 });
  Object.defineProperty(row, "scrollWidth", { configurable: true, get: () => total });
  Object.defineProperty(row, "scrollLeft", { configurable: true, get: () => scroll, set: (v) => { scroll = Math.max(0, Math.min(total - 300, v)); } });
  let x = 0;
  [...row.querySelectorAll('[role="tab"]')].forEach((t, i) => {
    const left = x; x += widths[i];
    Object.defineProperty(t, "offsetLeft", { configurable: true, get: () => left });
    Object.defineProperty(t, "offsetWidth", { configurable: true, get: () => widths[i] });
  });
}

function Harness({ widths, initial = 0 }) {
  const rowRef = useRef(null);
  const [active, setActive] = useState(initial);
  const setRow = (el) => { if (el && !el.dataset.geo) { el.dataset.geo = "1"; rowRef.current = el; geometry(el, widths); } };
  const { more } = useTabRowOverflow(rowRef, active, widths.join(","));
  return (
    <div ref={setRow} role="tablist" className={`mirroring-tabs is-overflow${more.start ? " has-more-start" : ""}${more.end ? " has-more-end" : ""}`}>
      {widths.map((w, i) => (
        <button key={i} type="button" role="tab" aria-selected={active === i} onClick={() => setActive(i)}>tab {i}</button>
      ))}
    </div>
  );
}
const row = () => document.querySelector('[role="tablist"]');
const tabs = () => [...document.querySelectorAll('[role="tab"]')];
const visibleClear = (i) => {
  const r = row(), t = tabs()[i];
  const left = t.offsetLeft - r.scrollLeft, right = left + t.offsetWidth;
  const fs_ = r.classList.contains("has-more-start") ? TAB_FADE_PX : 0, fe = r.classList.contains("has-more-end") ? TAB_FADE_PX : 0;
  return left >= fs_ && right <= r.clientWidth - fe;
};

describe("Mirroring section tabs on a narrow screen (D-U5d-6)", () => {
  afterEach(cleanup);

  it("fades only where more tabs are hidden, and keeps the selected tab clear of them", () => {
    render(<Harness widths={[110, 150, 160, 130]} />);
    expect(row().classList.contains("has-more-start")).toBe(false);
    expect(row().classList.contains("has-more-end")).toBe(true);
    for (const i of [1, 2, 3, 0, 2]) {
      act(() => { fireEvent.click(tabs()[i]); });
      expect(visibleClear(i), `tab ${i}`).toBe(true);
    }
    act(() => { fireEvent.click(tabs()[3]); });
    expect(row().classList.contains("has-more-start")).toBe(true);
    expect(row().classList.contains("has-more-end")).toBe(false);
  });

  it("follows a manual sideways scroll", () => {
    render(<Harness widths={[110, 150, 160, 130]} />);
    act(() => { row().scrollLeft = 100; fireEvent.scroll(row()); });
    expect(row().classList.contains("has-more-start")).toBe(true);
    expect(row().classList.contains("has-more-end")).toBe(true);
  });

  it("a tab too wide to clear both fades is centred and no fade covers it", () => {
    render(<Harness widths={[100, 260, 100]} initial={0} />);
    act(() => { fireEvent.click(tabs()[1]); });
    const r = row(), t = tabs()[1];
    const left = t.offsetLeft - r.scrollLeft;
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + t.offsetWidth).toBeLessThanOrEqual(300);
    expect(visibleClear(1)).toBe(true);
  });

  it("no fade when everything fits", () => {
    render(<Harness widths={[80, 80, 80]} />);
    expect(row().className).not.toMatch(/has-more/);
  });
});

describe("CSS contract", () => {
  const phone = css.slice(css.indexOf("Phones: the Mirroring step header scrolls away"));
  it("below 600 px the Mirroring header is not pinned and the tab row sits at the top", () => {
    expect(phone).toMatch(/@media \(max-width: 600px\) \{\s*\.mirroring-shell \.step-header \{ position: static; \}\s*\.mirroring-shell \{ --mirroring-header-h: 0px !important; \}/);
  });
  it("the fades take no space, never take clicks and use the row's own background", () => {
    expect(css).toMatch(/\.mirroring-tabs\.is-overflow::before, \.mirroring-tabs\.is-overflow::after \{[^}]*pointer-events: none;[^}]*opacity: 0;/);
    expect(css).toMatch(/\.mirroring-tabs\.is-overflow::before \{[^}]*margin-right: -36px;[^}]*var\(--mirroring-tabs-bg\)/);
    expect(css).toMatch(/\.mirroring-tabs\.has-more-start::before, \.mirroring-tabs\.has-more-end::after \{ opacity: 1; \}/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.mirroring-tabs\.is-overflow::before/);
  });
  it("collapsible headers are flat, with a token hover and a keyboard focus ring (D-U5d-1)", () => {
    const head = css.slice(css.indexOf(".host-inventory-v2-gather-info-header {"), css.indexOf(".host-inventory-v2-gather-info-title {"));
    expect(head).toMatch(/background: transparent;/);
    expect(head).toMatch(/:hover \{\s*background: var\(--card-bg-subtle\);/);
    expect(head).toMatch(/:focus-visible \{\s*outline: 2px solid var\(--btn-focus-ring\);/);
    expect(head).not.toMatch(/#1e293b|#f8fafc|#334155/);
  });
});
