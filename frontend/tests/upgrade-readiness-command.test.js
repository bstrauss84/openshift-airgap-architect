/**
 * v2.3.0 item 5: each update shows the collector command that evaluates THAT update on the
 * disconnected bastion. Values must pass the script's own validation; never anything else.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { describe, it, expect } from "vitest";
import { readinessCommand } from "../src/upgrade/InstructionsTab.jsx";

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
  it("never passes a value the script would refuse (shell metacharacters are dropped, not quoted)", () => {
    const cmd = readinessCommand({ index: 0, from: "4.20.8", to: "4.20.46", channel: "x; rm -rf /", conditional: true, risks: [{ name: "$(id)" }] }, 1, "cli", "standard");
    expect(cmd).not.toMatch(/rm -rf|\$\(id\)|--channel/);
    expect(cmd).toContain("--risks none");
  });
});
