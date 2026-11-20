/**
 * v2.3.0 T02 — architectures. oc-mirror v2 (4.20–4.22 binaries) accepts mirror.platform.architectures values
 * amd64, arm64, ppc64le, s390x and multi (verified on 4.22.22). A profile mirrors one of the first four; importing a
 * valid ppc64le or s390x configuration must not be refused as unrepresentable. multi and several values at once
 * cannot be one profile and say so.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mapDocumentToProfile } from "../src/mirroringImport.js";

const doc = (archs) => ({
  apiVersion: "mirror.openshift.io/v2alpha1",
  kind: "ImageSetConfiguration",
  mirror: { platform: { architectures: archs, channels: [{ name: "stable-4.22", minVersion: "4.22.22", maxVersion: "4.22.22" }] } }
});
const archIssue = (r) => (r.unresolved || []).find((u) => u.path === "mirror.platform.architectures");

describe("importing mirror.platform.architectures", () => {
  for (const [mirror, profile] of [["amd64", "x86_64"], ["arm64", "aarch64"], ["ppc64le", "ppc64le"], ["s390x", "s390x"]]) {
    test(`${mirror} becomes a ${profile} profile`, () => {
      const r = mapDocumentToProfile(doc([mirror]), { importId: "i1", fileName: "a.yaml" });
      assert.equal(archIssue(r), undefined);
      assert.equal(r.platform.architecture, profile);
    });
  }
  test("multi is named as not supported (one profile mirrors one architecture)", () => {
    const issue = archIssue(mapDocumentToProfile(doc(["multi"]), { importId: "i1", fileName: "a.yaml" }));
    assert.equal(issue.code, "UNREPRESENTABLE");
    assert.match(issue.message, /amd64, arm64, ppc64le or s390x; multi is not supported/);
  });
});
