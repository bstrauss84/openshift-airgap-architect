/**
 * v2.3.0 item 5: each update shows the collector command that evaluates THAT update on the
 * disconnected bastion. Values must pass the script's own validation; never anything else.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect } from "vitest";
import { readinessCommand, instructionsMarkdown, resolveMethod } from "../src/upgrade/InstructionsTab.jsx";

describe("readinessCommand", () => {
  it("a normal update: from, target, stage, channel, no risks, method", () => {
    expect(readinessCommand({ index: 1, from: "4.20.46", to: "4.21.42", channel: "stable-4.21" }, 3, "osus", "standard"))
      .toBe("bash oaa-readiness-collector.sh --from 4.20.46 --target 4.21.42 --stage 2/3 --channel stable-4.21 --risks none --method osus --format text");
  });
  it("a conditional update passes its risk names; the web console method is 'console'; CPO adds the strategy", () => {
    const cmd = readinessCommand({ index: 0, from: "4.20.8", to: "4.20.46", channel: "stable-4.20", conditional: true, risks: [{ name: "VSphereConfigCloudControllerCrash" }, { name: "Other.Risk-2" }] }, 3, "web", "cpo");
    expect(cmd).toContain("--risks VSphereConfigCloudControllerCrash,Other.Risk-2");
    expect(cmd).toContain("--method console");
    expect(cmd).toContain("--strategy cpo");
  });
  it("the v2.3.0 method keys map to the script's --method values; an unknown key is left out, never passed", () => {
    const hop = { index: 0, from: "4.20.8", to: "4.20.46", channel: "stable-4.20" };
    expect(readinessCommand(hop, 1, "osus-console", "standard")).toContain("--method console");
    expect(readinessCommand(hop, 1, "osus-cli", "standard")).toContain("--method osus");
    expect(readinessCommand(hop, 1, "no-osus", "standard")).toContain("--method no-osus");
    expect(readinessCommand(hop, 1, "cli", "standard")).toContain("--method no-osus");
    expect(readinessCommand(hop, 1, "x; id", "standard")).not.toMatch(/--method|id/);
  });
  it("never passes a value the script would refuse (shell metacharacters are dropped, not quoted)", () => {
    const cmd = readinessCommand({ index: 0, from: "4.20.8", to: "4.20.46", channel: "x; rm -rf /", conditional: true, risks: [{ name: "$(id)" }] }, 1, "cli", "standard");
    expect(cmd).not.toMatch(/rm -rf|\$\(id\)|--channel/);
    expect(cmd).toContain("--risks none");
  });
  it("the downloaded copy is titled with the backend's method label and carries its description", () => {
    const m = { label: "Command line (with your OpenShift Update Service)", description: "When to use it.", where: "w", setup: [], before: [], after: [], hops: [] };
    const data = { route: ["4.20.8", "4.20.46"], status: { message: "s" }, never: ["--force"], methods: { "osus-console": { ...m, label: "Web console (with your OpenShift Update Service)" }, "osus-cli": m, "no-osus": { ...m, label: "Without OpenShift Update Service (advanced)" } } };
    const md = instructionsMarkdown(data, "osus-cli");
    expect(md.split("\n")[0]).toBe("# Update 4.20.8 → 4.20.46 — Command line (with your OpenShift Update Service)");
    expect(md).toContain("When to use it.");
    // Plans that never chose (or stored an earlier key) open on the web console with the update service.
    expect(resolveMethod(data, undefined)).toBe("osus-console");
    expect(resolveMethod(data, "osus")).toBe("osus-console");
    expect(resolveMethod(data, "web")).toBe("osus-console");
    expect(resolveMethod(data, "cli")).toBe("no-osus");
    expect(resolveMethod(data, "osus-cli")).toBe("osus-cli");
  });
});
