/**
 * components/StepFooter.jsx — the shared bottom Back / Next footer (v2.4.0 U3), tested on its own contract.
 * Upgrade's behaviour through it is covered by upgrade-step-nav-focus / upgrade-minimal-route / upgrade-ui.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import StepFooter from "../src/components/StepFooter.jsx";

afterEach(cleanup);

const footer = () => screen.getByRole("contentinfo", { name: "Step navigation" });
const press = (b) => { b.focus(); fireEvent.click(b); };

describe("StepFooter", () => {
  it("renders Back, an optional Next and a status line; adds the workflow class to `footer step-footer`", () => {
    const back = vi.fn();
    const go = vi.fn();
    render(<StepFooter className="x-footer" statusId="x-status" back={{ label: "Back", onClick: back }} next={{ label: "Next: Two", onClick: go }} />);
    expect(footer().className).toBe("footer step-footer x-footer");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Next: Two" }));
    expect(back).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
    const status = screen.getByRole("status");
    expect(status.id).toBe("x-status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status.textContent).toBe("");
  });

  it("a refused Next is disabled, points at the status line, and the reason is announced", () => {
    render(<StepFooter statusId="x-status" back={{ label: "Back", onClick: () => {} }} next={{ label: "Next: Two", onClick: () => {}, refusedReason: "Do the first thing first." }} status="Do the first thing first." />);
    const next = screen.getByRole("button", { name: "Next: Two" });
    expect(next).toBeDisabled();
    expect(next).toHaveAttribute("aria-describedby", "x-status");
    expect(screen.getByRole("status")).toHaveTextContent("Do the first thing first.");
  });

  it("Back is optional: a first step with nothing before it shows Next only", () => {
    render(<StepFooter statusId="s" back={null} next={{ label: "Next: Two", onClick: () => {} }} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Next: Two"]);
  });

  it("no Next on the last step; an advisory status does not refuse Next", () => {
    const { rerender } = render(<StepFooter statusId="s" back={{ label: "Back", onClick: () => {} }} next={null} />);
    expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull();
    rerender(<StepFooter statusId="s" back={{ label: "Back", onClick: () => {} }} next={{ label: "Next: Two", onClick: () => {} }} status="Operators: 2 to fix" />);
    expect(screen.getByRole("button", { name: "Next: Two" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Next: Two" })).not.toHaveAttribute("aria-describedby");
  });

  it("DOC-232 focus rule: Next into the last step or a refused step moves focus to Back; focus elsewhere is kept", () => {
    const STEPS = ["One", "Two", "Three"];
    function Host({ refuseAt = null }) {
      const [i, setI] = useState(0);
      const next = i < STEPS.length - 1 ? { label: `Next: ${STEPS[i + 1]}`, onClick: () => setI(i + 1), refusedReason: refuseAt === i + 1 ? "Not yet." : null } : null;
      return <><input aria-label="elsewhere" /><StepFooter statusId="s" back={{ label: i ? "Back" : "Home", onClick: () => setI(Math.max(0, i - 1)) }} next={next} /></>;
    }
    const { unmount } = render(<Host />);
    press(screen.getByRole("button", { name: "Next: Two" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Next: Three" })); // same button, new label
    press(screen.getByRole("button", { name: "Next: Three" }));
    expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Back" }));
    unmount();
    render(<Host refuseAt={2} />);
    press(screen.getByRole("button", { name: "Next: Two" }));
    expect(screen.getByRole("button", { name: "Next: Three" })).toBeDisabled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Back" }));
    // A click that did not focus the button never moves focus the user put elsewhere.
    cleanup();
    render(<Host />);
    const other = screen.getByRole("textbox", { name: "elsewhere" });
    other.focus();
    fireEvent.click(screen.getByRole("button", { name: "Next: Two" }));
    expect(document.activeElement).toBe(other);
  });
});
