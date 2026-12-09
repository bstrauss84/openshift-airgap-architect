/**
 * Backlog item 16 (v2.4.0): OpenShift release fields that disagree, in a real browser.
 *
 *  - Import (Tools → Import Run) of a v3 run whose version.selectedMinor is 4.22 but whose leftover
 *    version.selectedVersion is 4.20.46 is refused with an actionable message; the current run is unchanged and the
 *    app keeps working. (Before: accepted, then a permanent "Something went wrong" with only "Refresh page".)
 *  - Saved state that already disagrees (written before the import check existed) opens a recovery screen instead of
 *    crashing, survives reload unchanged, and choosing a release makes every field agree and opens the app again.
 *
 * Requires an isolated environment (playwright.config.js). Synthetic state only.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetState, importState, getState } from '../../helpers/api.js';
import { navigateToStep } from '../../helpers/navigation.js';
import { bareMetalAgent } from '../../fixtures/scenarios.js';

const BACKEND = process.env.E2E_BACKEND_URL;

function conflicted() {
  const st = bareMetalAgent();
  st.version = { ...st.version, _schemaVersion: 3, selectedMinor: '4.22', selectedPatch: '4.22.3', selectedChannel: 'stable-4.22', selectedVersion: '4.20.46', locked: false };
  st.release = { ...st.release, channel: '4.22', patchVersion: '4.22.3', confirmed: false };
  st.blueprint = { ...st.blueprint, clusterName: 'item16-import' };
  return st;
}

function watchCrashes(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /CatalogNotLoaded/.test(m.text())) errors.push(m.text()); });
  return errors;
}

test.describe('OpenShift release fields must agree (item 16)', () => {
  test.beforeEach(async ({ request }) => {
    await resetState(request);
  });

  test('Import Run refuses a run naming two releases; the current run is unchanged', async ({ page, request }) => {
    const crashes = watchCrashes(page);
    await importState(request, bareMetalAgent());
    const before = await getState(request);
    expect(before.version.selectedVersion).toBe('4.20.0');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oaa-e2e-item16-'));
    const file = path.join(dir, 'conflicted-run.json');
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: 2, state: conflicted() }));
    try {
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await navigateToStep(page, 'Blueprint');
      await page.getByRole('button', { name: 'Open Tools' }).click();
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Import Run' }).click();
      await (await chooser).setFiles(file);

      const banner = page.locator('.blocked-banner[role="alert"]');
      await expect(banner).toContainText('names more than one OpenShift release');
      await expect(banner).toContainText('version.selectedVersion "4.20.46"');
      await expect(banner).toContainText('Nothing was imported and your current run is unchanged');
      await expect(page.getByRole('button', { name: 'Import Run' })).toHaveCount(0); // Tools closed; message unobstructed
      expect(await getState(request)).toEqual(before);
      await expect(page.getByText('Something went wrong')).toHaveCount(0);
      await navigateToStep(page, 'Platform');
      await expect(page.getByText('Something went wrong')).toHaveCount(0);
      expect(crashes).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('saved state naming two releases opens a recovery screen; choosing one recovers', async ({ page, request }) => {
    const crashes = watchCrashes(page);
    // Saved state as an import made before the check would have left it (the import route now refuses it).
    await importState(request, bareMetalAgent());
    const seed = conflicted();
    const res = await request.post(`${BACKEND}/api/state`, { data: { version: seed.version, release: seed.release } });
    expect(res.ok()).toBe(true);
    const saved = await getState(request);
    expect(saved.version.selectedVersion).toBe('4.20.46');

    await page.goto('/');
    const recovery = page.getByRole('alert').filter({ hasText: 'names more than one OpenShift release' });
    await expect(recovery).toBeVisible();
    await expect(recovery.getByRole('list', { name: 'OpenShift release fields' })).toContainText('version.selectedVersion: 4.20.46');
    await expect(page.getByText('Something went wrong')).toHaveCount(0);

    // Nothing changes on its own, across a reload.
    await page.reload();
    await expect(recovery).toBeVisible();
    expect((await getState(request)).version).toEqual(saved.version);

    await recovery.getByRole('button', { name: 'Use OpenShift 4.22.3' }).click();
    await expect(recovery).toHaveCount(0);
    await expect.poll(async () => (await getState(request)).version.selectedVersion).toBe('4.22.3');
    const fixed = await getState(request);
    expect(fixed.version).toMatchObject({ selectedMinor: '4.22', selectedPatch: '4.22.3', selectedChannel: 'stable-4.22', locked: false });
    expect(fixed.release).toMatchObject({ channel: '4.22', patchVersion: '4.22.3' });
    expect(fixed.blueprint.clusterName).toBe(saved.blueprint.clusterName);

    // The Blueprint is unlocked for re-confirmation, so later steps wait for it; the wizard itself works.
    await navigateToStep(page, 'Blueprint');
    await expect(page.locator('.blueprint-release-panel, [data-testid="release-panel"], main')).toContainText('4.22');
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
    expect(crashes).toEqual([]);
  });
});
