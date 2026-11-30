/**
 * Owner Quick Start P0 (2026-11-30): a catalog listing with NO packages was stored as a completed scan. On the QA pair
 * the oc-mirror stand-in answered `list operators` with one line and exit 0; Architect saved an empty catalog and every
 * view treated the minor as "scanned". A real catalog always lists packages: an empty listing is a failed scan, the
 * cache is not written, and the reason names the binary. A normal listing still completes and is cached.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runScanJob, getResults } from "../src/operators.js";
import { setCatalogOpenerForTests } from "../src/verifiedCatalog.js";
import { getJob, getJobMetadata } from "../src/utils.js";
import { isTerminalJobStatus } from "../src/jobStatus.js";

setCatalogOpenerForTests(async () => ({ localReference: "registry.example.test/x:v4.22", resolvedDigest: `sha256:${"e".repeat(64)}`, manifestDigest: `sha256:${"e".repeat(64)}`, fetchedAt: Date.now(), close: async () => {} }));
let scratch;
before(() => { scratch = fs.mkdtempSync(path.join(os.tmpdir(), "oaa-empty-scan-")); });
after(() => { fs.rmSync(scratch, { recursive: true, force: true }); });
const bin = (name, out) => {
  const p = path.join(scratch, name);
  fs.writeFileSync(p, `#!/bin/sh\nprintf '%s' '${out.replace(/'/g, "")}'\n`, { mode: 0o755 });
  return p;
};
const settle = async (id) => { for (let i = 0; i < 1500; i++) { const j = getJob(id); if (j && isTerminalJobStatus(j.status)) return j; await new Promise((r) => setTimeout(r, 10)); } throw new Error("not settled"); };

describe("catalog scan listing", () => {
  it("an empty listing fails and saves nothing (the QA stand-in's one line is not a catalog)", async () => {
    const minor = "4.98"; // a key no other test writes
    const id = runScanJob({ version: minor, catalogId: "redhat", catalogImage: "registry.example.test/redhat-operator-index:v4.22", ocMirrorPath: bin("standin", "QA stand-in oc-mirror: --v2 list operators\n") });
    const job = await settle(id);
    assert.equal(job.status, "failed");
    assert.match(job.message, /listed no operators: nothing was saved/);
    assert.equal(getJobMetadata(id).failure.code, "LIST_EMPTY");
    assert.equal(getResults(minor, "redhat"), null, "no empty catalog is cached");
  });
  it("a real listing completes and is cached", async () => {
    const minor = "4.97";
    const table = "NAME  DISPLAY NAME  DEFAULT CHANNEL\nweb-terminal  Web Terminal  fast\nodf-operator  OpenShift Data Foundation  stable-4.22\n";
    const id = runScanJob({ version: minor, catalogId: "redhat", catalogImage: "registry.example.test/redhat-operator-index:v4.22", ocMirrorPath: bin("real", table) });
    const job = await settle(id);
    assert.equal(job.status, "completed", job.message);
    assert.equal(getResults(minor, "redhat").results.length, 2);
  });
});
