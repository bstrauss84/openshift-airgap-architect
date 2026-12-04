/**
 * U1-b — Upgrade footer Back / Next keeps keyboard focus (v2.4.0).
 *
 * Defect on 885ae4e: activating "Next" into the last step removed the focused button (the last step has no Next,
 * an approved v2.3.0 behaviour that stays), so focus fell to <body>; activating "Next" into a step whose own Next is
 * blocked left focus on a disabled button, which browsers then drop. Keyboard users had to start again from the top
 * of the page. Focus now stays in the footer, on Back; the blocker reason is still announced by the status line.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { useState } from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { StepNav } from "../src/upgrade/UpgradeShell.jsx";

afterEach(cleanup);

const path = { path: ["4.20.8", "4.21.42", "4.22.22"], hops: [] };
const planned = (extra = {}) => ({ kind: "planned", path, stages: [{ id: "s1" }], stagesStale: false, contentScope: "platform", stageViews: [], ...extra });

function Harness({ plan, start }) {
  const [tab, setTab] = useState(start);
  return (
    <>
      <div data-testid="tab">{tab}</div>
      <StepNav plan={plan} tab={tab} onGo={setTab} onExit={() => {}} />
    </>
  );
}
const footer = () => screen.getByRole("contentinfo", { name: "Step navigation" });
/** Keyboard activation of a footer button: it has focus, then Enter/Space clicks it. */
const press = (button) => { button.focus(); expect(document.activeElement).toBe(button); fireEvent.click(button); };
const expectUsableFocusInFooter = () => {
  const el = document.activeElement;
  expect(el).not.toBe(document.body);
  expect(el.isConnected).toBe(true);
  expect(footer().contains(el)).toBe(true);
  expect(el.disabled).toBe(false);
};

describe("footer focus (U1-b)", () => {
  it("defect: Next into the last step keeps focus in the footer (on Back), and the last step still has no Next", () => {
    render(<Harness plan={planned()} start="mirror" />);
    press(screen.getByRole("button", { name: "Next: Receive & update" }));
    expect(screen.getByTestId("tab").textContent).toBe("update");
    expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull();
    expectUsableFocusInFooter();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Back" }));
  });

  it("defect: Next into a step whose Next is blocked keeps focus on an enabled control; the reason is announced", () => {
    render(<Harness plan={planned({ stagesStale: true })} start="route" />);
    press(screen.getByRole("button", { name: "Next: Choose content" }));
    expect(screen.getByTestId("tab").textContent).toBe("content");
    expect(screen.getByRole("button", { name: "Next: Mirror & export" })).toBeDisabled();
    expectUsableFocusInFooter();
    expect(screen.getByRole("status")).toHaveTextContent("Prepare the stages again for this route first.");
  });

  it("keeps: an ordinary Next keeps focus on Next (same button, new label)", () => {
    render(<Harness plan={planned()} start="route" />);
    const next = screen.getByRole("button", { name: "Next: Choose content" });
    press(next);
    expect(screen.getByTestId("tab").textContent).toBe("content");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Next: Mirror & export" }));
  });

  it("keeps: Back into the first step keeps focus on the same control, now Return to Home", () => {
    render(<Harness plan={planned()} start="content" />);
    press(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("tab").textContent).toBe("route");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Return to Home" }));
  });

  it("does not steal focus when Next was clicked but focus moved elsewhere on purpose", () => {
    render(<><input aria-label="elsewhere" /><Harness plan={planned()} start="mirror" /></>);
    const next = screen.getByRole("button", { name: "Next: Receive & update" });
    const other = screen.getByRole("textbox", { name: "elsewhere" });
    // A mouse click that does not focus the button (Safari) while focus is in a field: nothing is moved.
    other.focus();
    fireEvent.click(next);
    expect(document.activeElement).toBe(other);
  });
});
