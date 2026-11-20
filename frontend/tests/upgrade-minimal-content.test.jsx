/**
 * v2.3.0 minimalist redesign — Choose content (T09, U03, U04).
 *
 * An operator chosen for the route but not published in a later stage's (scanned) catalog is a visible state with
 * a deliberate decision, not a "—" that looks like "not chosen". "In catalog" never reads as "verified to work".
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react";
import OperatorMatrix, { absentFromCatalog } from "../src/upgrade/OperatorMatrix.jsx";

vi.mock("../src/api.js", () => ({ apiFetch: vi.fn(), API_BASE: "" }));
afterEach(cleanup);

const img = (m) => `registry.redhat.io/redhat/redhat-operator-index:v${m}`;
const op = (name, minor, ch) => ({ id: `${img(minor)}::${name}`, name, catalog: "redhat", catalogImage: img(minor), defaultChannel: ch, sources: ["upgrade:route"] });
const views = [
  { id: "s1", release: "4.20.44", minor: "4.20", linkedProfileId: "p1" },
  { id: "s2", release: "4.21.40", minor: "4.21", linkedProfileId: "p2" },
  { id: "s3", release: "4.22.22", minor: "4.22", linkedProfileId: "p3" }
];
const profile = (id, ops) => ({ id, content: { operators: true }, operators: { selected: ops } });
const profiles = {
  p1: profile("p1", [op("rhods-prometheus-operator", "4.20", "beta")]),
  p2: profile("p2", [op("rhods-prometheus-operator", "4.21", "beta")]),
  p3: profile("p3", [])
};
const scanned = (names) => ({ redhat: { updatedAt: "2026-11-20T00:00:00Z", results: names.map((n) => ({ name: n, defaultChannel: "beta" })) } });
const statusByMinor = { "4.20": scanned(["rhods-prometheus-operator"]), "4.21": scanned(["rhods-prometheus-operator"]), "4.22": scanned(["rhods-operator"]) };

describe("an operator missing from a later stage's catalog (T09)", () => {
  it("is detected only when that catalog was scanned", () => {
    const row = { name: "rhods-prometheus-operator", catalog: "redhat" };
    expect(absentFromCatalog(row, "4.22", statusByMinor)).toBe(true);
    expect(absentFromCatalog(row, "4.21", statusByMinor)).toBe(false);
    expect(absentFromCatalog(row, "4.22", {})).toBe(false);
  });

  it("shows a persistent cell and asks for a decision; the decision is recorded per minor", () => {
    const onOmit = vi.fn();
    const plan = { id: "u-c", operatorIntent: [], omittedOperators: [] };
    render(<OperatorMatrix plan={plan} views={views} profiles={profiles} readOnly={false} onSaveIntent={() => {}} statusByMinor={statusByMinor} scans={{}} onOmit={onOmit} />);
    const row = screen.getByText("rhods-prometheus-operator").closest("tr");
    const cell = within(row).getAllByRole("cell").at(-1);
    expect(cell.textContent).toMatch(/not in 4\.22 catalog/);
    expect(cell.textContent).toMatch(/not mirrored here — decide/);
    expect(screen.getByText(/not in a later stage's catalog/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leave it out of that stage" }));
    expect(onOmit).toHaveBeenCalledWith([{ key: "redhat|rhods-prometheus-operator", minor: "4.22", reason: "Not published in the 4.22 catalog" }]);
  });

  it("once decided, the cell says so and the banner is gone", () => {
    const plan = { id: "u-c", operatorIntent: [], omittedOperators: [{ key: "redhat|rhods-prometheus-operator", minor: "4.22", reason: "x", at: "2026-11-20T00:00:00Z" }] };
    render(<OperatorMatrix plan={plan} views={views} profiles={profiles} readOnly={false} onSaveIntent={() => {}} statusByMinor={statusByMinor} scans={{}} onOmit={() => {}} />);
    expect(screen.getByText("left out (your decision)")).toBeInTheDocument();
    expect(screen.queryByText(/not in a later stage's catalog/)).toBeNull();
  });
});

describe("the installed note is quiet (U04)", () => {
  it("one small switch whose tooltip says it changes nothing generated", () => {
    render(<OperatorMatrix plan={{ id: "u-c", operatorIntent: [], omittedOperators: [] }} views={views} profiles={profiles} readOnly={false} onSaveIntent={() => {}} statusByMinor={statusByMinor} scans={{}} />);
    const sw = screen.getByRole("switch", { name: /Show personal notes/ });
    expect(sw.closest("label").getAttribute("title")).toMatch(/does not stop OLM from updating anything/);
    expect(screen.queryByText(/How to read a stage cell/)).toBeNull();
  });
});
