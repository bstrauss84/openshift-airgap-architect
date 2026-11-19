/**
 * v2.3.0 owner item 5: the readiness collector also prints a LOCAL report on the disconnected
 * bastion for one update (--from/--target), so a verdict never depends on carrying a file back:
 * "Ready for the next update (based on the evidence collected)", "Not ready" (failed checks and what
 * to resolve) or "Unable to confirm" (no oc login, missing permission, missing evidence) — never
 * ready on user statements or unavailable checks. Without --target it behaves exactly as before
 * (same bundle). Runs the 27-scenario harness against a fake `oc` (no cluster) built from the
 * synthetic bundle; also re-checks that the script stays read-only.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const harness = path.join(here, "fixtures", "readiness-collector", "run-tests.sh");
const script = path.join(here, "..", "src", "assets", "oaa-readiness-collector.sh");

describe("readiness collector: local report and compatibility", () => {
  test("jq and bash are available (the harness needs them; it must never be skipped)", () => {
    assert.match(execFileSync("jq", ["--version"], { encoding: "utf8" }), /jq-/);
    assert.equal(spawnSync("bash", ["-n", script]).status, 0, "bash -n");
  });
  test("all scenarios pass: outcomes, evidence, exit codes, no leak, bundle unchanged without --target", () => {
    const r = spawnSync("bash", [harness], { encoding: "utf8", timeout: 240000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /== \d+ passed, 0 failed/);
    for (const name of ["not-logged-in", "minor-ready", "minor-not-ready", "mcp-updating", "jq-missing", "bundle"]) assert.match(r.stdout, new RegExp(`PASS [^\\n]*${name}`), name);
  });
  test("the script stays read-only: only `oc get` and `oc whoami`, no network tools, no secrets", () => {
    const text = fs.readFileSync(script, "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    // Executable positions only (start of a bash line, optionally after `if` / `if !`, or inside $( )): the
    // report also PRINTS guidance such as "Run oc describe clusterversion version", which is text.
    const verbs = [...text.matchAll(/^\s*(?:if\s+!?\s*)?oc\s+([a-z-]+)/gm), ...text.matchAll(/\$\(\s*oc\s+([a-z-]+)/g)].map((m) => m[1]);
    assert.ok(verbs.length >= 2 && verbs.every((v) => v === "get" || v === "whoami"), verbs.join(","));
    const commands = text.split("\n").map((l) => l.trim().split(/\s+/)[0]);
    for (const tool of ["curl", "wget", "nc", "ncat", "ssh", "scp"]) assert.equal(commands.includes(tool), false, tool);
    assert.doesNotMatch(text, /\/dev\/tcp/);
    assert.doesNotMatch(text, /\boc\s+get\s+secrets?\b/i);
  });
});
