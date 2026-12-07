/**
 * Mirroring profile summary: the "N to fix" readiness badge visibly reveals what needs attention (v2.4.0 U5b, owner QA
 * 2026-12-07).
 *
 * Defect: with "Profile details & activity" already open, or the readiness list already in view, pressing the badge
 * changed nothing visible. Focus did move to the readiness list, but that is a tabindex=-1 note with no focus style,
 * and a mouse click never makes programmatic focus show a ring, so it looked like a dead button. The badge also
 * claimed aria-expanded although it only ever opens (the disclosure toggle is "Profile details & activity").
 *
 * In a real browser, mouse and keyboard, collapsed and already open, light and dark, wide and narrow: the details are
 * open (never collapsed by the badge), the readiness list is inside the visible part of the workspace, it has focus,
 * and that focus is visibly indicated.
 *
 * Requires an isolated environment (playwright.config.js). Synthetic profile, removed afterwards.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, expect } from '@playwright/test';

const BACKEND = process.env.E2E_BACKEND_URL;
const HEADERS = { 'Content-Type': 'application/json', 'X-OAA-Request': '1', Origin: process.env.E2E_FRONTEND_URL };
const NAME = 'Readiness badge check';

let profileId;
test.beforeAll(async ({ request }) => {
  // Release chosen and locked, no operator selected: exactly one readiness item ("Select at least one operator").
  const created = await request.post(`${BACKEND}/api/mirroring/profiles`, { headers: HEADERS, data: { name: NAME, content: { platform: true, operators: true, additionalImages: false } } });
  expect(created.ok()).toBe(true);
  const body = await created.json();
  profileId = (body.profile || body).id;
  const set = await request.post(`${BACKEND}/api/mirroring/profiles/${profileId}`, { headers: HEADERS, data: {
    platform: { release: { channel: '4.22', patchVersion: '4.22.20', confirmed: true }, version: { _schemaVersion: 3, selectedMinor: '4.22', selectedPatch: '4.22.20', selectedChannel: 'stable-4.22', confirmedByUser: true }, architecture: 'x86_64' },
    operators: { catalogMinor: '4.22' },
  } });
  expect(set.ok()).toBe(true);
  const locked = await request.post(`${BACKEND}/api/mirroring/profiles/${profileId}/lock`, { headers: HEADERS, data: {} });
  expect(locked.ok()).toBe(true);
  const readiness = ((await locked.json()).profile || {}).readiness;
  if (readiness) expect(readiness.map((r) => r.path)).toEqual(['operators.selected']);
});
test.afterAll(async ({ request }) => {
  if (profileId) await request.delete(`${BACKEND}/api/mirroring/profiles/${profileId}`, { headers: HEADERS });
});

async function openProfile(page, { width, height, theme }) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((t) => { try { localStorage.setItem('airgap-theme', t); } catch { /* storage unavailable */ } }, theme);
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Mirroring' }).click();
  await page.getByRole('button', { name: new RegExp(NAME) }).first().click();
  await expect(page.getByRole('heading', { level: 3, name: NAME })).toBeVisible();
}

/** The readiness list is open, inside the visible part of the workspace, focused, and the focus is visible. */
async function expectRevealed(page) {
  const toggle = page.getByRole('button', { name: /Profile details & activity$/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const note = page.locator(`#mirroring-readiness-${profileId}`);
  await expect(note).toBeVisible();
  await expect(note).toBeFocused();
  await expect(note).toContainText('Select at least one operator');
  const g = await note.evaluate((el) => {
    const main = el.closest('main').getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { top: r.top, bottom: r.bottom, mainTop: main.top, mainBottom: main.bottom, outline: cs.outlineStyle, outlineWidth: parseFloat(cs.outlineWidth) };
  });
  expect(g.top, 'readiness list top inside the visible workspace').toBeGreaterThanOrEqual(g.mainTop - 1);
  expect(g.bottom, 'readiness list bottom inside the visible workspace').toBeLessThanOrEqual(g.mainBottom + 1);
  expect(g.outline, 'focus on the readiness list is visible').not.toBe('none');
  expect(g.outlineWidth).toBeGreaterThan(0);
}

const CASES = [
  { label: 'wide, light, mouse', width: 1440, height: 900, theme: 'light', press: 'mouse' },
  { label: 'wide, dark, keyboard', width: 1440, height: 900, theme: 'dark', press: 'keyboard' },
  { label: 'short window, dark, mouse', width: 1280, height: 600, theme: 'dark', press: 'mouse' },
  { label: 'narrow (phone), light, mouse', width: 390, height: 844, theme: 'light', press: 'mouse' },
  { label: 'narrow (phone), dark, keyboard', width: 390, height: 844, theme: 'dark', press: 'keyboard' },
];

test.describe('Mirroring "N to fix" badge reveals the readiness list', () => {
  for (const c of CASES) {
    test(`${c.label}: collapsed, then already open`, async ({ page }) => {
      await openProfile(page, c);
      const badge = page.getByRole('button', { name: /1 to fix/ });
      const toggle = page.getByRole('button', { name: /Profile details & activity$/ });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false'); // collapsed by default
      await expect(badge).toHaveAttribute('aria-controls', await toggle.getAttribute('aria-controls'));
      await expect.soft(badge, 'the badge only opens: not announced as a toggle').not.toHaveAttribute('aria-expanded', /.*/);
      const press = async () => { if (c.press === 'keyboard') { await badge.focus(); await page.keyboard.press('Enter'); } else { await badge.click(); } };

      await press();
      await expectRevealed(page);

      // Already open and in view: the badge must still visibly do something and never collapse the details.
      await page.locator('main').evaluate((m) => { m.scrollTop = m.scrollHeight; });
      await page.getByRole('heading', { level: 3, name: NAME }).click(); // move focus away, as a user would
      await press();
      await expectRevealed(page);
    });
  }
});
