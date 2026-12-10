/**
 * v2.4.0 owner decision "Option A'" (2026-12-10): the backend runtime image takes the fixed
 * openssl / openssl-libs (1:3.5.10-1.el9_9, RHSA-2026:111466; CVE-2026-107494 and
 * CVE-2026-124709) from the image's own UBI repositories. Guards that the update stays in
 * the runtime stage, updates only the named packages, uses no extra or unsigned repositories,
 * runs before the runtime package install, and that its change guard really fails the build
 * on any other package change (executed against synthetic `rpm -qa` listings).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const file = readFileSync(new URL("../backend/Containerfile", import.meta.url), "utf8");
const directives = file.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
const runtime = directives.slice(directives.indexOf("FROM registry.access.redhat.com/ubi9/nodejs-22-minimal"));
const UPDATE = "update -y --nodocs --setopt=install_weak_deps=0 ${OAA_DNF_CA} ${OAA_SEC_PKGS}";
const step = runtime.split(/\n(?=RUN |USER |COPY |FROM )/).find((r) => r.includes(UPDATE));

test("the runtime stage updates only openssl and openssl-libs, from the image's own repositories", () => {
  assert.ok(step, "targeted update step present in the runtime stage");
  assert.match(step, /OAA_SEC_PKGS="openssl openssl-libs"/);
  assert.match(step, /^RUN --mount=type=secret,id=oaa_build_ca,required=false/, "keeps the optional build CA");
  assert.doesNotMatch(runtime, /--nogpgcheck|gpgcheck=0|--enablerepo|--repofrompath|sslverify=0/);
  assert.doesNotMatch(runtime, /microdnf (-y )?(update|upgrade)\s*(-y\s*)?(&&|\\|$)/m, "no blanket update");
  assert.ok(step.indexOf(UPDATE) < step.indexOf("microdnf install"), "update runs before the runtime install");
});

function guard(before, after) {
  const lines = step.split("\n").map((l) => l.replace(/\\$/, "").trim());
  const start = lines.findIndex((l) => l.startsWith("OAA_CHANGED="));
  const end = lines.findIndex((l, i) => i > start && l.startsWith('test "$(cut'));
  assert.ok(start > 0 && end > start, "guard found in the update step");
  const dir = mkdtempSync(join(tmpdir(), "oaa-rpm-guard-be-"));
  try {
    writeFileSync(join(dir, "before"), before.join("\n") + "\n");
    writeFileSync(join(dir, "after"), after.join("\n") + "\n");
    const body = ['OAA_SEC_PKGS="openssl openssl-libs"', ...lines.slice(start, end + 1)]
      .join(" ")
      .replaceAll("/tmp/oaa-rpm-", `${dir}/`)
      .replace(/\s*&&\s*$/, "");
    execFileSync("bash", ["-ec", body], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BASE = [
  "glibc.x86_64 (none):2.34-290.el9_9",
  "openssl-fips-provider.x86_64 (none):3.5.9-1.el9_9",
  "openssl-libs.x86_64 1:3.5.9-1.el9_9",
  "openssl.x86_64 1:3.5.9-1.el9_9",
];

test("the backend change guard accepts the openssl upgrade, or no change", () => {
  assert.equal(guard(BASE, BASE.map((l) => l.replace("1:3.5.9-1.el9_9", "1:3.5.10-1.el9_9"))), true);
  assert.equal(guard(BASE, BASE), true, "a base that already has the fix");
});

test("the backend change guard fails the build on any other upgrade, install or removal", () => {
  assert.equal(guard(BASE, BASE.map((l) => l.replace("290.el9_9", "290.el9_9.2"))), false, "glibc is not named");
  assert.equal(guard(BASE, BASE.map((l) => l.replace("(none):3.5.9-1.el9_9", "(none):3.5.10-1.el9_9"))), false, "openssl-fips-provider is not openssl");
  assert.equal(guard(BASE, [...BASE, "zlib.x86_64 (none):1.2.11-41.el9"].sort()), false, "new package");
  assert.equal(guard(BASE, BASE.filter((l) => !l.startsWith("glibc"))), false, "removed package");
});
