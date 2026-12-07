/**
 * v2.4.0 U5b: a Mirroring profile's full status, readiness explanations, latest activity and management actions are in
 * the collapsible "Profile details & activity". Tests that use them open it first, as a user does.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { screen, fireEvent } from "@testing-library/react";

const NAME = /^(Expand|Collapse) Profile details & activity$/;
const open = (b) => { if (b.getAttribute("aria-expanded") !== "true") fireEvent.click(b); return b; };
/** Waits for the summary, then opens "Profile details & activity" if it is closed. */
export const openProfileDetails = async () => open(await screen.findByRole("button", { name: NAME }));
/** The same, for synchronous tests (the summary is already rendered). */
export const openProfileDetailsNow = () => open(screen.getByRole("button", { name: NAME }));
