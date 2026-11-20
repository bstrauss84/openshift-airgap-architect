/**
 * v2.3.0 T03 — the OSUS update-graph image (graph: true) is carried by stage 1 only.
 *
 * Verified in oc-mirror release-4.22 (7860a5e): graph: true builds ONE image, openshift/graph-image:latest,
 * from the whole public graph-data tarball (no channel or version filter), so the stage that carries it does not
 * matter, except for when the snapshot was taken. updateService.yaml is written only by mirror-to-mirror and
 * disk-to-mirror, is named update-service-oc-mirror and has no namespace. So: stage 1 only (never every stage for
 * visual uniformity); when the flag moves between stages the change is named; oc-mirror's file is applied in
 * openshift-update-service; the template is not called "equivalent".
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { summarizeConfigChange, stageSpecs } from "../src/upgradeStages.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const cfg = (graph) => `apiVersion: mirror.openshift.io/v2alpha1
kind: ImageSetConfiguration
mirror:
  platform:
${graph ? "    graph: true\n" : ""}    channels:
    - name: stable-4.21
      minVersion: 4.21.40
      maxVersion: 4.21.40
`;

describe("OSUS graph data", () => {
  test("only the first stage carries graph: true", () => {
    const specs = stageSpecs({ path: { hops: [{ from: "4.20.14", to: "4.20.44" }, { from: "4.20.44", to: "4.21.40" }, { from: "4.21.40", to: "4.22.22" }] } });
    assert.deepEqual(specs.map((s) => s.graph), [true, false, false]);
  });

  test("moving the graph flag is named in the change summary (not an empty 'changed')", () => {
    assert.equal(summarizeConfigChange(cfg(false), cfg(true)).graphChanged, "added");
    assert.equal(summarizeConfigChange(cfg(true), cfg(false)).graphChanged, "removed");
    assert.equal(summarizeConfigChange(cfg(true), cfg(true)).graphChanged, null);
  });

  test("oc-mirror's updateService.yaml is applied in openshift-update-service; the template is not called equivalent", () => {
    const src = fs.readFileSync(path.join(here, "..", "src", "upgradeInstructions.js"), "utf8");
    assert.match(src, /oc apply -n openshift-update-service -f \$\{clusterResources\.s1/);
    assert.doesNotMatch(src, /The template in the artifacts is equivalent/);
    assert.match(src, /Only stage 1 \(\$\{plan\.stages\[0\]\.release\}\) carries the update-graph image/);
    const index = fs.readFileSync(path.join(here, "..", "src", "index.js"), "utf8");
    assert.match(index, /named update-service-oc-mirror, no namespace/);
  });
});
