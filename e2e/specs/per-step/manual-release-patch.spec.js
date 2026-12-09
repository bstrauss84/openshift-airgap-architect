/**
 * Manual OpenShift release keeps its exact patch (v2.4.0), in a real browser.
 *
 * Before: Blueprint → Advanced → minor 4.20 / patch 4.20.0 → Apply saved 4.20.49 when patch lists were available
 * (connected) and cleared the patch when they were empty (disconnected). Changing the minor reloads that minor's
 * data, which remounted the step, and the mount's patch fetch replaced the choice.
 *
 * Now the exact 4.20.0 is kept across that remount, leaving and re-entering the wizard, a reload, export → import and
 * the Blueprint lock. Choosing a minor from the list still selects its newest patch.
 *
 * Cincinnati answered in the browser (stubCincinnati) so lists are deterministic and offline. Synthetic state;
 * requires an isolated environment (playwright.config.js).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, expect } from '@playwright/test';
import { resetState, getState } from '../../helpers/api.js';
import { startFromLanding, selectCard, lockBlueprint } from '../../helpers/navigation.js';
import { stubCincinnati } from '../../helpers/backend-stubs.js';

const BACKEND = process.env.E2E_BACKEND_URL;
const CONNECTED = {
  channels: ['4.22', '4.21', '4.20'],
  patches: (ch) => (ch === '4.20' ? ['4.20.49', '4.20.48', '4.20.1', '4.20.0'] : [`${ch}.25`, `${ch}.3`]),
};

async function applyManual(page, minor, patch) {
  await page.locator('details summary:has-text("Advanced")').click();
  await expect(page.getByTestId('blueprint-manual-minor')).toBeVisible();
  await page.waitForTimeout(400); // the panel seeds its inputs from the current release when it opens
  await page.getByTestId('blueprint-manual-minor').fill(minor);
  await page.getByTestId('blueprint-manual-patch').fill(patch);
  await page.getByTestId('blueprint-manual-apply').click();
}

async function expectSavedPatch(request, patch) {
  await expect.poll(async () => (await getState(request)).release?.patchVersion).toBe(patch);
  // ...and it stays: the remount that follows a minor change used to replace it a moment later.
  await new Promise((r) => setTimeout(r, 1500));
  const s = await getState(request);
  expect(s.release.patchVersion).toBe(patch);
  expect(s.version.selectedPatch).toBe(patch);
  // Legacy copy: absent when the server migrated a fresh v2-shaped state on this save; never another release.
  if (s.version.selectedVersion != null) expect(s.version.selectedVersion).toBe(patch);
  return s;
}

const patchSelect = (page) => page.getByLabel('Patch version', { exact: true });

test.describe('Manual OpenShift release keeps its exact patch', () => {
  test.beforeEach(async ({ request }) => {
    await resetState(request);
  });

  test('connected: 4.20.0 survives the remount, re-entry, reload, export → import and the lock', async ({ page, request }) => {
    const stub = await stubCincinnati(page, CONNECTED);
    await startFromLanding(page);
    await selectCard(page, 'Bare Metal');
    await expect.poll(async () => (await getState(request)).release?.patchVersion).toBe('4.22.25'); // default: newest

    await applyManual(page, '4.20', '4.20.0');
    await expectSavedPatch(request, '4.20.0');
    expect(stub.some((c) => c.includes('channel=4.20'))).toBe(true); // the remount's fetch ran and did not replace it
    await expect(patchSelect(page)).toHaveValue('4.20.0');

    // Leave the wizard and come back (Tools → Home, then Install).
    await page.getByRole('button', { name: 'Open Tools' }).click();
    await page.getByRole('button', { name: 'Home' }).click();
    await startFromLanding(page);
    await expect(patchSelect(page)).toHaveValue('4.20.0');
    await expectSavedPatch(request, '4.20.0');

    await page.reload();
    await startFromLanding(page);
    await expect(patchSelect(page)).toHaveValue('4.20.0');
    await expectSavedPatch(request, '4.20.0');

    // Export → reset → import.
    const exported = await (await request.get(`${BACKEND}/api/run/export`)).json();
    await resetState(request);
    const imported = await request.post(`${BACKEND}/api/run/import`, { data: { schemaVersion: exported.schemaVersion || 2, state: exported.state } });
    expect(imported.ok()).toBe(true);
    await page.reload();
    await startFromLanding(page);
    await expect(patchSelect(page)).toHaveValue('4.20.0');
    await expectSavedPatch(request, '4.20.0');

    await lockBlueprint(page);
    const locked = await getState(request);
    expect(locked.version.locked).toBe(true);
    expect(locked.version.selectedMinor).toBe('4.20');
    expect(locked.version.selectedPatch).toBe('4.20.0');
  });

  test('disconnected (empty lists): 4.20.0 is kept, not cleared, across a reload', async ({ page, request }) => {
    await stubCincinnati(page, { channels: [], patches: () => [] });
    await startFromLanding(page);
    await selectCard(page, 'Bare Metal');
    await applyManual(page, '4.20', '4.20.0');
    await expectSavedPatch(request, '4.20.0');
    await page.reload();
    await startFromLanding(page);
    await expectSavedPatch(request, '4.20.0');
  });

  test('choosing a minor from the list still selects its newest patch', async ({ page, request }) => {
    await stubCincinnati(page, CONNECTED);
    await startFromLanding(page);
    await selectCard(page, 'Bare Metal');
    await expect.poll(async () => (await getState(request)).release?.patchVersion).toBe('4.22.25');
    await page.getByLabel('Minor channel', { exact: true }).selectOption('4.21');
    await expectSavedPatch(request, '4.21.25');
  });
});
