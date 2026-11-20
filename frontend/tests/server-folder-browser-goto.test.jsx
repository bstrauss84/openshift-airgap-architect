/**
 * v2.3.0 (owner, 2026-11-20): the server folder browser is not limited to a few shortcuts. Any folder can be
 * opened by path (a location bar, like a native picker), and a read-only folder can be chosen when the caller
 * only reads (receiving a transfer); choosing storage still requires a writable folder.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import ServerFolderBrowser from "../src/components/ServerFolderBrowser.jsx";

afterEach(cleanup);
const list = vi.fn(async (p) => (p ? { path: p, parent: "/srv", entries: ["2026-11-20"], writable: false } : { path: null, roots: ["/data", "/tmp", "/"], entries: [] }));

describe("server folder browser", () => {
  it("opens any typed folder and, for reading, lets a read-only folder be chosen", async () => {
    const onSelect = vi.fn();
    render(<ServerFolderBrowser isOpen onClose={() => {}} onSelect={onSelect} list={list} idPrefix="t" requireWritable={false} />);
    expect(await screen.findByRole("button", { name: "/" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Go to folder"), { target: { value: "/srv/media" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith("/srv/media"));
    expect(await screen.findByText("/srv/media")).toBeInTheDocument();
    expect(screen.queryByText(/the server cannot write here/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use this folder" }));
    expect(onSelect).toHaveBeenCalledWith("/srv/media");
  });
  it("for storage (writing), a read-only folder cannot be chosen", async () => {
    render(<ServerFolderBrowser isOpen onClose={() => {}} onSelect={() => {}} list={list} idPrefix="t2" />);
    await screen.findByRole("button", { name: "/" });
    fireEvent.change(screen.getByLabelText("Go to folder"), { target: { value: "/srv/media" } });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(await screen.findByText(/the server cannot write here/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use this folder" })).toBeDisabled();
  });
});
