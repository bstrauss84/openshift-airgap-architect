/**
 * Every CSS custom property the frontend reads is defined (v2.4.0 U5a).
 *
 * Before U5a, 16 properties were read but never defined. Those with a fallback always rendered the fallback — in dark
 * mode too, so dark overrides were the only thing standing between them and light colours on dark surfaces — and those
 * without one (`--border-subtle`, `--surface-raised`, `--bg-highlight`) silently dropped the border or background. A
 * DOC-130 alias (`--text-primary`) had also come back. This guard reads styles.css and every source file: a
 * `var(--x)` is fine only if `--x` is declared in styles.css or set from code (`setProperty("--x", …)` or a style
 * object key `"--x"`).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "../src");
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));

describe("CSS custom properties", () => {
  it("every var(--x) read by the frontend is defined", () => {
    const css = fs.readFileSync(path.join(SRC, "styles.css"), "utf8");
    const code = walk(SRC).filter((f) => /\.(jsx?|tsx?)$/.test(f)).map((f) => [f, fs.readFileSync(f, "utf8")]);
    const defined = new Set([...css.matchAll(/(--[A-Za-z0-9-]+)\s*:/g)].map((m) => m[1]));
    for (const [, t] of code) {
      for (const m of t.matchAll(/setProperty\(\s*["'](--[A-Za-z0-9-]+)["']/g)) defined.add(m[1]);
      for (const m of t.matchAll(/["'](--[A-Za-z0-9-]+)["']\s*:/g)) defined.add(m[1]);
    }
    const missing = [];
    const scan = (name, text) => text.split("\n").forEach((line, i) => {
      for (const m of line.matchAll(/var\(\s*(--[A-Za-z0-9-]+)/g)) if (!defined.has(m[1])) missing.push(`${name}:${i + 1} ${m[1]}`);
    });
    scan("styles.css", css);
    for (const [f, t] of code) scan(path.relative(SRC, f), t);
    expect(missing).toEqual([]);
  });
});
