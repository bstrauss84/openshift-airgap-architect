/**
 * v2.2.2 owner decision: the frontend runtime image takes the fixed krb5-libs from the
 * UBI 9 BaseOS repository (14 HIGH CVEs in the 2026-11-12 ubi9/nginx-124 base image's
 * 1.21.1-10.el9_8.1 build are fixed in 1.21.1-10.el9_9.2). Guards that the update
 * stays in the runtime stage, uses the image's own repositories (no --nogpgcheck,
 * no extra repos), updates only that package, and returns to the non-root user.
 *
 * v2.4.0 owner decision (Option A, 2026-12-10): libzstd (CVE-2026-124851) and python3 /
 * python3-libs (CVE-2026-82049) join the same targeted update, and the step fails the
 * build if any other package is upgraded, installed or removed.
 * v2.4.0 Option A' (2026-12-10): openssl / openssl-libs (RHSA-2026:111466) join it.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const file = readFileSync(new URL("../frontend/Containerfile", import.meta.url), "utf8");
const directives = file.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
const runtime = directives.slice(directives.indexOf("FROM registry.access.redhat.com/ubi9/nginx-124"));

const UPDATE = "update ${OAA_SEC_PKGS}";

test("the runtime stage updates only the named security packages from the image's own UBI repositories", () => {
  assert.match(runtime, /OAA_SEC_PKGS="krb5-libs libzstd python3 python3-libs openssl openssl-libs"/);
  assert.match(runtime, /dnf -y \$\{OAA_DNF_CA\} --setopt=install_weak_deps=0 update \$\{OAA_SEC_PKGS\}/);
  assert.doesNotMatch(runtime, /--nogpgcheck|gpgcheck=0|--enablerepo|--repofrompath|sslverify=0/);
  assert.doesNotMatch(runtime, /dnf -y [^\n]*update\s*(&&|\\|$)/m, "no blanket update");
});

test("the update runs as root and the stage returns to UID 1001 before serving", () => {
  const i = runtime.indexOf(UPDATE);
  assert.ok(runtime.lastIndexOf("USER root", i) >= 0);
  const after = runtime.slice(i);
  assert.match(after, /^USER 1001$/m);
  assert.match(directives.trimEnd().split("\n").filter((l) => l.startsWith("USER ")).pop(), /^USER 1001$/);
});

test("/run keeps the base image's owner and mode across the secret-mount update step", () => {
  // Buildah recreates /run as root:root 0755 when a RUN uses --mount=type=secret,
  // and /run is a temporary mount inside that step. nginx as UID 1001 (or an
  // arbitrary OpenShift UID with gid 0) then cannot write /run/nginx.pid and exits.
  // Record and restore must therefore be separate plain RUN steps around it.
  const runs = runtime.slice(0, runtime.indexOf("COPY --from=builder")).split(/\n(?=RUN |USER |COPY |FROM )/);
  const iUpd = runs.findIndex((r) => r.includes(UPDATE));
  assert.match(runs[iUpd], /^RUN --mount=type=secret/);
  const rec = runs.findIndex((r) => r.includes("> /tmp/oaa-run-state"));
  const res = runs.findIndex((r) => r.includes('OAA_RUN_STATE="$(cat /tmp/oaa-run-state)"'));
  assert.ok(rec >= 0 && rec < iUpd, "/run state is recorded before the update step");
  assert.ok(res > iUpd, "/run is restored after the update step");
  for (const k of [rec, res]) assert.doesNotMatch(runs[k], /--mount/, "record/restore steps have no mounts");
  assert.match(runs[res], /chown "\$\{OAA_RUN_STATE% \*\}" \/run/);
  assert.match(runs[res], /chmod "\$\{OAA_RUN_STATE#\* \}" \/run/);
  assert.match(runs[res], /test "\$\(stat -c '%u:%g %a' \/run\)" = "\$\{OAA_RUN_STATE\}"/, "build fails if /run differs");
  assert.match(runs[res], /-perm -g=w/, "build fails unless group 0 can write /run");
});

// Behaviour, not text: run the Containerfile's own change guard (extracted verbatim)
// against synthetic `rpm -qa` listings.
function guard(before, after) {
  const step = runtime.split(/\n(?=RUN |USER |COPY |FROM )/).find((r) => r.includes(UPDATE));
  const lines = step.split("\n").map((l) => l.replace(/\\$/, "").trim());
  const start = lines.findIndex((l) => l.startsWith("OAA_CHANGED="));
  const end = lines.findIndex((l, i) => i > start && l.startsWith("test \"$(cut"));
  assert.ok(start > 0 && end > start, "guard found in the update step");
  const dir = mkdtempSync(join(tmpdir(), "oaa-rpm-guard-"));
  try {
    writeFileSync(join(dir, "before"), before.join("\n") + "\n");
    writeFileSync(join(dir, "after"), after.join("\n") + "\n");
    const body = ['OAA_SEC_PKGS="krb5-libs libzstd python3 python3-libs openssl openssl-libs"', ...lines.slice(start, end + 1)]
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
  "bash.x86_64 (none):5.1.8-9.el9",
  "libzstd.x86_64 (none):1.5.5-1.el9",
  "python3-libs.x86_64 (none):3.9.25-17.el9_9",
  "python3-pip-wheel.noarch (none):21.3.1-2.el9_8",
  "python3.x86_64 (none):3.9.25-17.el9_9",
];

test("the change guard accepts upgrades of the named packages only", () => {
  const ok = BASE.map((l) => l.replace("1.5.5-1.el9", "1.5.5-1.el9_9.1").replace("17.el9_9", "17.el9_9.1"));
  assert.equal(guard(BASE, ok), true);
  assert.equal(guard(BASE, BASE), true, "no-op update is fine");
});

test("the change guard fails the build on any other upgrade, install or removal", () => {
  assert.equal(guard(BASE, BASE.map((l) => l.replace("5.1.8-9.el9", "5.1.8-10.el9"))), false, "unrelated upgrade");
  assert.equal(guard(BASE, BASE.map((l) => l.replace("21.3.1-2.el9_8", "21.3.1-3.el9_9"))), false, "python3-pip-wheel is not python3");
  assert.equal(guard(BASE, [...BASE, "zlib.x86_64 (none):1.2.11-41.el9"].sort()), false, "new package");
  assert.equal(guard(BASE, BASE.filter((l) => !l.startsWith("bash"))), false, "removed package");
});
