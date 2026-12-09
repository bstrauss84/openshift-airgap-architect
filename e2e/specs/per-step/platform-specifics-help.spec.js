/**
 * Platform Specifics field help, now a lazily loaded chunk (v2.4.0 U5d-0), in a real browser.
 *
 *  - The help still opens from the keyboard with its full text, for a cloud field (AWS GovCloud) and an on-premises
 *    field (vSphere), and closes on Escape.
 *  - The help chunks come from the app's own frontend origin; nothing outside the app's two origins is requested.
 *  - The landing page and Mirroring do not load them; opening the Install wizard does, before Platform Specifics.
 *
 * Requires an isolated environment (playwright.config.js). Synthetic state; installer metadata answered in the
 * browser so no openshift-install download is involved.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, expect } from '@playwright/test';
import { resetState, importState } from '../../helpers/api.js';
import { navigateToStep } from '../../helpers/navigation.js';
import { stubInstallerMetadata } from '../../helpers/backend-stubs.js';
import * as scenarios from '../../fixtures/scenarios.js';

const FRONTEND = new URL(process.env.E2E_FRONTEND_URL).origin;
const BACKEND = new URL(process.env.E2E_BACKEND_URL).origin;
const HINT_CHUNK = /\/assets\/platformSpecifics(Cloud|OnPrem)Hints-[^/]+\.js$/;

function watchRequests(page) {
  const seen = [];
  page.on('request', (r) => seen.push(r.url()));
  return seen;
}

async function openHelpByKeyboard(page, label) {
  const icon = page.locator('.field-with-info-row', { hasText: label }).locator('.field-info-icon').first();
  await expect(icon).toBeVisible();
  await icon.focus();
  await page.keyboard.press('Enter');
  return icon;
}

test.describe('Platform Specifics help (lazily loaded)', () => {
  test.beforeEach(async ({ page, request }) => {
    await resetState(request);
    await stubInstallerMetadata(page);
  });

  test('AWS GovCloud: region help opens from the keyboard with its full text; chunks come from the app origin', async ({ page, request }) => {
    const seen = watchRequests(page);
    await importState(request, scenarios.awsGovcloudIpi());
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await navigateToStep(page, 'Platform');

    await openHelpByKeyboard(page, 'AWS GovCloud region');
    const popover = page.locator('.field-help-popover');
    await expect(popover).toBeVisible();
    await expect(popover).toContainText('AWS GovCloud is a SEPARATE cloud partition from AWS Commercial');
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);

    const chunks = seen.filter((u) => HINT_CHUNK.test(new URL(u).pathname));
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const u of chunks) expect(new URL(u).origin).toBe(FRONTEND);
    const foreign = seen.filter((u) => /^https?:/.test(u) && ![FRONTEND, BACKEND].includes(new URL(u).origin));
    expect(foreign).toEqual([]);
  });

  test('vSphere: an on-premises field help opens with its full text', async ({ page, request }) => {
    await importState(request, scenarios.vsphereIpi());
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await navigateToStep(page, 'Platform');
    await openHelpByKeyboard(page, 'vCenter username');
    const popover = page.locator('.field-help-popover');
    await expect(popover).toBeVisible();
    await expect(popover).toContainText(/vCenter/);
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
  });

  test('the landing page and Mirroring do not load the help; opening the Install wizard does', async ({ page, context }) => {
    const seen = watchRequests(page);
    const hintLoads = (list) => list.filter((u) => HINT_CHUNK.test(new URL(u).pathname)).length;
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    expect(hintLoads(seen)).toBe(0);
    await page.getByRole('button', { name: 'Open Mirroring' }).click();
    await page.waitForLoadState('networkidle');
    expect(hintLoads(seen)).toBe(0);
    // A fresh tab starts on the landing page (the open workflow is remembered per tab).
    const tab = await context.newPage();
    const tabSeen = watchRequests(tab);
    await tab.goto('/');
    await tab.waitForLoadState('networkidle');
    expect(hintLoads(tabSeen)).toBe(0);
    await tab.locator('.landing-card-install button.landing-card-main').click();
    await expect.poll(() => hintLoads(tabSeen)).toBeGreaterThanOrEqual(2);
  });
});
