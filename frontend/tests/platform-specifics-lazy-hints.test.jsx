/**
 * Platform Specifics field help as a lazily loaded chunk (v2.4.0 U5d-0, bundle headroom).
 *
 *  - The two hint tables are plain text (no interpolation, nothing evaluated), every `hints.<key>` the step uses has
 *    text, and every text is used — so nothing was lost or orphaned in the move.
 *  - The tables are reached only through a dynamic import, so they stay out of the eager bundle.
 *  - Before the chunk is resident the hook returns an empty table (the field renders without its info icon); once
 *    it arrives the component re-renders with the full help and a keyboard-reachable info button. Preloading twice
 *    shares one load; a failed load is retried rather than remembered.
 *
 * Note: tests/setup.js preloads the tables for every other test, as the Install wizard does in the app; this file
 * resets the module graph to exercise the not-yet-loaded path.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, cleanup, fireEvent } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

const SRC = path.join(__dirname, "..", "src");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const TABLES = ["hints/platformSpecificsCloudHints.js", "hints/platformSpecificsOnPremHints.js"];

afterEach(() => {
  cleanup();
  vi.doUnmock("../src/hints/platformSpecificsCloudHints.js");
  vi.resetModules();
});

describe("hint tables", () => {
  it("are plain text: no interpolation or concatenation in the source", () => {
    for (const rel of TABLES) {
      const src = read(rel);
      expect(src, rel).not.toMatch(/\$\{/);
      expect(src, rel).not.toMatch(/`\s*\+|\+\s*`/);
    }
  });

  it("every reference in the step has text, and every text is referenced exactly once", async () => {
    const tables = await Promise.all(TABLES.map((rel) => import(`../src/${rel}`)));
    const all = Object.assign({}, ...tables.map((m) => m.default));
    const keysPerTable = tables.map((m) => Object.keys(m.default));
    expect(new Set(keysPerTable.flat()).size).toBe(keysPerTable.flat().length); // no key in both tables
    for (const [key, text] of Object.entries(all)) {
      expect(typeof text, key).toBe("string");
      expect(text.trim().length, key).toBeGreaterThan(100);
    }
    const refs = [...read("steps/PlatformSpecificsStep.jsx").matchAll(/hint=\{hints\.([A-Za-z0-9_]+)\}/g)].map((m) => m[1]);
    expect(refs.length).toBe(88);
    expect(refs.filter((k) => !(k in all))).toEqual([]);
    expect(Object.keys(all).filter((k) => refs.filter((r) => r === k).length !== 1)).toEqual([]);
  });

  it("are reached only through a dynamic import, so they stay out of the eager bundle", () => {
    for (const rel of ["steps/PlatformSpecificsStep.jsx", "App.jsx", "hints/platformSpecificsHints.js"]) {
      expect(read(rel), rel).not.toMatch(/import\s+[^;]*from\s+["'][^"']*platformSpecifics(Cloud|OnPrem)Hints\.js["']/);
    }
    const loader = read("hints/platformSpecificsHints.js");
    expect(loader).toMatch(/import\("\.\/platformSpecificsCloudHints\.js"\)/);
    expect(loader).toMatch(/import\("\.\/platformSpecificsOnPremHints\.js"\)/);
  });
});

async function freshLoader() {
  vi.resetModules();
  return import("../src/hints/platformSpecificsHints.js");
}

describe("usePlatformSpecificsHints", () => {
  it("empty until resident, then the full help with a keyboard-reachable info button", async () => {
    const { usePlatformSpecificsHints } = await freshLoader();
    const { default: FieldLabelWithInfo } = await import("../src/components/FieldLabelWithInfo.jsx");
    const Probe = () => {
      const hints = usePlatformSpecificsHints();
      return (
        <FieldLabelWithInfo label="AWS GovCloud region" hint={hints.awsAwsGovCloudRegion}>
          <select aria-label="region"><option>us-gov-west-1</option></select>
        </FieldLabelWithInfo>
      );
    };
    render(<Probe />);
    expect(document.querySelector(".field-info-icon")).toBeNull(); // not resident yet
    await act(async () => { await vi.dynamicImportSettled(); });
    const icon = document.querySelector(".field-info-icon");
    expect(icon).toBeTruthy();
    expect(icon.tagName).toBe("BUTTON");
    icon.focus();
    fireEvent.click(icon); // a long hint opens as a popover
    expect(await screen.findByText(/SEPARATE cloud partition/)).toBeTruthy();
  });

  it("is synchronous once loaded; preloading twice shares one load", async () => {
    const { preloadPlatformSpecificsHints, usePlatformSpecificsHints } = await freshLoader();
    const a = preloadPlatformSpecificsHints();
    expect(preloadPlatformSpecificsHints()).toBe(a);
    const table = await a;
    expect(await preloadPlatformSpecificsHints()).toBe(table);
    let seen = null;
    const Probe = () => { seen = usePlatformSpecificsHints(); return null; };
    render(<Probe />);
    expect(seen).toBe(table); // first render, no flash
  });

  it("a failed load is retried, not remembered", async () => {
    vi.resetModules();
    vi.doMock("../src/hints/platformSpecificsCloudHints.js", () => { throw new Error("chunk unavailable"); });
    const { preloadPlatformSpecificsHints } = await import("../src/hints/platformSpecificsHints.js");
    await expect(preloadPlatformSpecificsHints()).rejects.toThrow();
    vi.doUnmock("../src/hints/platformSpecificsCloudHints.js");
    const table = await preloadPlatformSpecificsHints();
    expect(typeof table.awsAwsGovCloudRegion).toBe("string");
  });
});
