/**
 * U1-c — Mirroring's sticky step header offset is rounded down, like Upgrade's (v2.4.0).
 *
 * Defect on 885ae4e: MirroringShell published --mirroring-header-h as the header height rounded UP (Math.ceil). With a
 * fractional header (it wraps on narrow screens and at browser zoom), the content tabs stuck up to a pixel below it
 * and the scrolled content showed through the gap as a white line — the same defect Upgrade fixed on 2026-12-01
 * (upgrade-sticky-stack.test.jsx). Both shells now use the one shared, tested helper.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";
import { apiFetch } from "../src/api.js";
import MirroringShell from "../src/mirroring/MirroringShell.jsx";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));

const HEADER_H = 52.39;
beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(apiFetch).mockReset();
  vi.mocked(apiFetch).mockImplementation(() => Promise.resolve({ profiles: [], activeProfileId: null, jobs: [] }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function rect() {
    const h = this.classList?.contains("step-header") ? HEADER_H : 0;
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: h, width: 0, height: h, toJSON() {} };
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Mirroring sticky header offset (U1-c)", () => {
  it("defect: a fractional header height gives the tabs an offset that overlaps the header, never a gap", async () => {
    const { container } = render(<MirroringShell onExit={() => {}} />);
    await waitFor(() => expect(container.querySelector(".step-header")).not.toBeNull());
    const shell = [...container.querySelectorAll("*")].find((el) => el.style.getPropertyValue("--mirroring-header-h"));
    expect(shell).toBeTruthy();
    const off = parseFloat(shell.style.getPropertyValue("--mirroring-header-h"));
    expect(off).toBeLessThanOrEqual(HEADER_H);
    expect(HEADER_H - off).toBeLessThan(1);
    expect(off).toBe(52);
  });
});
