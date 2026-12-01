/**
 * v2.3.0 minimalist redesign — Choose content (T09, U03, U04).
 *
 * An operator chosen for the route but not published in a later stage's (scanned) catalog is a visible state, left
 * out of that stage automatically (owner QA correction 2026-12-01: no decision click), never a "—" that looks like
 * "not chosen". Unscanned catalogs exclude nothing. "In catalog" never reads as "verified to work".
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

  it("is left out automatically: compact row status, no decision buttons (owner QA correction 2026-12-01)", () => {
    const plan = { id: "u-c", operatorIntent: [], omittedOperators: [] };
    render(<OperatorMatrix plan={plan} views={views} profiles={profiles} readOnly={false} onSaveIntent={() => {}} statusByMinor={statusByMinor} scans={{}} />);
    const row = screen.getByText("rhods-prometheus-operator").closest("tr");
    const cell = within(row).getAllByRole("cell").at(-1);
    expect(cell.textContent).toMatch(/not in 4\.22 catalog/);
    expect(cell.textContent).toMatch(/excluded automatically/);
    expect(within(row).getByText("Available in 4.20 and 4.21 only. Automatically excluded from 4.22.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Leave (it|them) out/ })).toBeNull();
    expect(screen.queryByText(/decide/)).toBeNull();
    // Safety: exclusion from mirror content is not a statement that an installed operator can be skipped.
    expect(screen.getByRole("note").textContent).toMatch(/does not mean an installed operator can be skipped/);
  });

  it("the server's effective selection wins: an entry the stage's verified catalog lacks shows as excluded (the owner's ocs-tls-profiles)", () => {
    const tls = (m) => op("ocs-tls-profiles", m, "stable-4.22");
    const prof = { p1: profile("p1", [tls("4.20")]), p2: profile("p2", []), p3: profile("p3", [tls("4.22")]) };
    const sv = [
      { ...views[0], operatorSelection: { entries: [{ name: "ocs-tls-profiles", catalog: "redhat", status: "package-missing", included: false, reason: "ocs-tls-profiles is not published in the 4.20 redhat catalog (scan); this stage does not mirror it." }], excluded: ["ocs-tls-profiles"] } },
      { ...views[1], operatorSelection: { entries: [], excluded: [] } },
      { ...views[2], operatorSelection: { entries: [{ name: "ocs-tls-profiles", catalog: "redhat", status: "available", included: true }], excluded: [] } }
    ];
    const st = { "4.20": scanned(["odf-operator"]), "4.21": scanned(["odf-operator"]), "4.22": { redhat: { updatedAt: 1, results: [{ name: "ocs-tls-profiles", defaultChannel: "stable-4.22" }] } } };
    render(<OperatorMatrix plan={{ id: "u-c", operatorIntent: [] }} views={sv} profiles={prof} readOnly={false} onSaveIntent={() => {}} statusByMinor={st} scans={{}} />);
    const row = screen.getByText("ocs-tls-profiles").closest("tr");
    expect(within(row).getByText("Available in 4.22 only. Automatically excluded from 4.20 and 4.21.")).toBeInTheDocument();
    const cells = within(row).getAllByRole("cell");
    expect(cells[0].textContent).toMatch(/excluded automatically/);
    expect(cells[1].textContent).toMatch(/excluded automatically/);
    expect(cells[2].textContent).toMatch(/stable-4\.22/);
    expect(screen.queryByText(/Channel suggestions/)).toBeNull();
  });

  it("an unscanned catalog never excludes anything", () => {
    const st = { "4.20": scanned(["rhods-prometheus-operator"]), "4.21": scanned(["rhods-prometheus-operator"]) };
    render(<OperatorMatrix plan={{ id: "u-c", operatorIntent: [] }} views={views} profiles={profiles} readOnly={false} onSaveIntent={() => {}} statusByMinor={st} scans={{}} />);
    expect(screen.queryByText(/Automatically excluded/)).toBeNull();
    expect(screen.queryByRole("note")).toBeNull();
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

import { stageDifferences } from "../src/upgrade/StageDifferences.jsx";
import RouteImages, { splitImages } from "../src/upgrade/RouteImages.jsx";
import { apiFetch } from "../src/api.js";
import { waitFor } from "@testing-library/react";

describe("one stage's differences, not a second picker (U05)", () => {
  it("lists only what differs: only here, missing here, version range", () => {
    const a = profile("pa", [op("web-terminal", "4.20", "fast"), { ...op("kiali-ossm", "4.20", "stable"), minVersion: "1.2.0" }, op("only-here", "4.20", "stable")]);
    const b = profile("pb", [op("web-terminal", "4.21", "fast"), op("kiali-ossm", "4.21", "stable"), op("everywhere-else", "4.21", "stable")]);
    const c = profile("pc", [op("web-terminal", "4.22", "fast"), op("kiali-ossm", "4.22", "stable"), op("everywhere-else", "4.22", "stable")]);
    const d = stageDifferences(a, [b, c]);
    expect(d.onlyHere.map((x) => x.name)).toEqual(["only-here"]);
    expect(d.notHere.map((x) => x.name)).toEqual(["everywhere-else"]);
    expect(d.ranged.map((x) => x.name)).toEqual(["kiali-ossm"]);
    expect(stageDifferences(b, [c]).onlyHere).toEqual([]);
  });
});

describe("extra images: one editor, two scopes (U06; owner Quick Start P1)", () => {
  const img = (n) => ({ id: `i-${n}`, name: n, source: "user" });
  const withImages = (id, names) => ({ id, content: { platform: true, operators: false, additionalImages: names.length > 0 }, additionalImages: names.map(img), operators: { selected: [] } });
  it("splits shared images from stage-only ones", () => {
    const profs = { p1: withImages("p1", ["r.io/a/x:1", "r.io/a/y:1"]), p2: withImages("p2", ["r.io/a/x:1"]), p3: withImages("p3", ["r.io/a/x:1"]) };
    const { sharedNames, differences } = splitImages(views, profs);
    expect(sharedNames).toEqual(["r.io/a/x:1"]);
    expect(differences.map((d) => [d.view.id, d.only])).toEqual([["s1", ["r.io/a/y:1"]]]);
  });
  it("U06 default: a new image goes to the final release only (one copy), not to every stage", async () => {
    const profs = { p1: withImages("p1", []), p2: withImages("p2", []), p3: withImages("p3", []) };
    const bodies = [];
    vi.mocked(apiFetch).mockImplementation((p, o = {}) => { const b = JSON.parse(o.body || "{}"); bodies.push([p, b]); return Promise.resolve({ ...profs[p.split("/").pop()], ...b }); });
    const changed = vi.fn();
    render(<RouteImages views={views} profiles={profs} readOnly={false} onProfilesChanged={changed} />);
    expect(screen.getByText(/For the final release \(4\.22\.22\)/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Add image" })[0]);
    const input = screen.getByLabelText(/Image 1/, { selector: "input" });
    fireEvent.change(input, { target: { value: "registry.example.com/team/tool:1.2" } });
    fireEvent.blur(input);
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(bodies.map(([p]) => p.split("/").pop())).toEqual(["p3"]);
    expect(bodies[0][1].additionalImages.map((i) => i.name)).toEqual(["registry.example.com/team/tool:1.2"]);
  });
  it("every update (explicit): Add image / Add several / Remove, written to every stage; the last removal switches each section off", async () => {
    const profs = { p1: withImages("p1", []), p2: withImages("p2", []), p3: withImages("p3", []) };
    const bodies = [];
    vi.mocked(apiFetch).mockImplementation((p, o = {}) => { const b = JSON.parse(o.body || "{}"); bodies.push([p, b]); return Promise.resolve({ ...profs[p.split("/").pop()], ...b }); });
    const changed = vi.fn();
    const { rerender } = render(<RouteImages views={views} profiles={profs} readOnly={false} onProfilesChanged={changed} />);
    const every = screen.getByText(/Needed at every update/).closest("details");
    expect(every.open).toBe(false);
    expect(every.textContent).toMatch(/3 copies/);
    every.open = true;
    expect(within(every).getByRole("button", { name: "Add several…" })).toBeInTheDocument();
    fireEvent.click(within(every).getByRole("button", { name: "Add image" }));
    const input = within(every).getByLabelText(/Image 1/, { selector: "input" });
    fireEvent.change(input, { target: { value: "registry.example.com/team/tool:1.2" } });
    fireEvent.blur(input);
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(bodies.map(([p]) => p.split("/").pop())).toEqual(["p1", "p2", "p3"]);
    expect(bodies.every(([, b]) => b.content.additionalImages === true && b.additionalImages[0].name === "registry.example.com/team/tool:1.2")).toBe(true);
    // An existing plan with the image in every stage is shown under "every update", unchanged (no silent move).
    const after = Object.fromEntries(Object.keys(profs).map((k) => [k, withImages(k, ["registry.example.com/team/tool:1.2"])]));
    bodies.length = 0;
    rerender(<RouteImages views={views} profiles={after} readOnly={false} onProfilesChanged={changed} />);
    const every2 = screen.getByText(/Needed at every update \(1\)/).closest("details");
    fireEvent.click(await within(every2).findByRole("button", { name: "Remove image 1" }));
    await waitFor(() => expect(bodies).toHaveLength(3));
    expect(bodies.every(([, b]) => b.content.additionalImages === false && b.additionalImages.length === 0)).toBe(true);
  });
  it("this stage only: the same editor keeps the shared images and adds the exception", async () => {
    const { StageImageExceptions } = await import("../src/upgrade/RouteImages.jsx");
    const profs = { p1: withImages("p1", ["r.io/a/x:1"]), p2: withImages("p2", ["r.io/a/x:1"]), p3: withImages("p3", ["r.io/a/x:1"]) };
    const bodies = [];
    vi.mocked(apiFetch).mockImplementation((p, o = {}) => { const b = JSON.parse(o.body || "{}"); bodies.push([p, b]); return Promise.resolve({ ...profs.p2, ...b }); });
    const changed = vi.fn();
    render(<StageImageExceptions view={views[1]} profile={profs.p2} views={views} profiles={profs} readOnly={false} onProfileChanged={changed} />);
    expect(screen.getByText(/Extra images for stage 2 only/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add image for this stage" }));
    const input = screen.getByLabelText(/Image 1/, { selector: "input" });
    fireEvent.change(input, { target: { value: "r.io/a/only-s2:1" } });
    fireEvent.blur(input);
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(bodies[0][0]).toMatch(/p2$/);
    expect(bodies[0][1].additionalImages.map((i) => i.name)).toEqual(["r.io/a/x:1", "r.io/a/only-s2:1"]);
  });
  it("refuses an invalid reference with a message", async () => {
    render(<RouteImages views={views} profiles={{ p1: withImages("p1", []), p2: withImages("p2", []), p3: withImages("p3", []) }} readOnly={false} onProfilesChanged={() => {}} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Add image" })[0]);
    const input = screen.getByLabelText(/Image 1/, { selector: "input" });
    fireEvent.change(input, { target: { value: "no spaces allowed" } });
    fireEvent.blur(input);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
