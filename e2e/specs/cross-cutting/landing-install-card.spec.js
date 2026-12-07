/**
 * The large Install card opens Install, in a real browser (v2.4.0, owner QA 2026-12-07).
 *
 * Defect: the upper part of the Install card lifted on hover like the Upgrade and Mirroring cards, but clicking it did
 * nothing; only the footer actions navigated. Now it is one button ("Open Install") running the footer's primary
 * handler: Blueprint when nothing has started, otherwise exactly where "Continue install" resumes. Navigation only:
 * the Install draft, the Mirroring profiles and the Upgrade plans are unchanged and no reset is requested.
 *
 * Also checked: mouse and keyboard; the main area and the footer touch without overlapping (each point hits one
 * control); keyboard focus visibly outlines the card; light and dark; wide and phone widths.
 *
 * Requires an isolated environment (playwright.config.js). Synthetic data, removed afterwards.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, expect } from '@playwright/test';

const BACKEND = process.env.E2E_BACKEND_URL;
const HEADERS = { 'Content-Type': 'application/json', 'X-OAA-Request': '1', Origin: process.env.E2E_FRONTEND_URL };
const PROFILE = 'Landing card check profile';
const PLAN = 'Landing card check plan';

let profileId;
let planId;
test.beforeAll(async ({ request }) => {
  const p = await request.post(`${BACKEND}/api/mirroring/profiles`, { headers: HEADERS, data: { name: PROFILE, content: { platform: true, operators: false, additionalImages: false } } });
  expect(p.ok()).toBe(true);
  const pb = await p.json();
  profileId = (pb.profile || pb).id;
  const u = await request.post(`${BACKEND}/api/upgrade/plans`, { headers: HEADERS, data: { name: PLAN } });
  expect(u.ok()).toBe(true);
  const ub = await u.json();
  planId = (ub.plan || ub).id;
});
test.afterAll(async ({ request }) => {
  if (profileId) await request.delete(`${BACKEND}/api/mirroring/profiles/${profileId}`, { headers: HEADERS });
  if (planId) await request.delete(`${BACKEND}/api/upgrade/plans/${planId}`, { headers: HEADERS });
});

/** Install state written through the normal state API (a merge): a draft with or without visited/completed steps. */
async function setInstall(request, { progress }) {
  const ui = progress
    ? { activeStepId: 'methodology', visitedSteps: { blueprint: true, methodology: true }, completedSteps: { blueprint: true } }
    : { activeStepId: 'blueprint', visitedSteps: {}, completedSteps: {} };
  const body = progress
    ? {
      blueprint: { arch: 'x86_64', platform: 'Bare Metal', clusterName: 'landing-check', baseDomain: 'example.com', confirmed: true, confirmationTimestamp: Date.now() },
      release: { channel: '4.22', patchVersion: '4.22.20', confirmed: true },
      version: { _schemaVersion: 3, selectedMinor: '4.22', selectedPatch: '4.22.20', selectedChannel: 'stable-4.22', selectedVersion: '4.22.20', locked: true },
      ui,
    }
    : { blueprint: { clusterName: 'landing-draft', baseDomain: 'example.com', confirmed: false }, ui };
  const r = await request.post(`${BACKEND}/api/state`, { headers: HEADERS, data: body });
  expect(r.ok(), await r.text()).toBe(true);
}

async function otherWorkflows(request) {
  const m = await (await request.get(`${BACKEND}/api/mirroring`, { headers: HEADERS })).json();
  const u = await (await request.get(`${BACKEND}/api/upgrade`, { headers: HEADERS })).json();
  return { profile: (m.profiles || []).find((p) => p.id === profileId)?.name, plan: (u.plans || []).find((p) => p.id === planId)?.name };
}

async function openLanding(page, { width = 1440, height = 900, theme = 'dark' } = {}) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((t) => { try { localStorage.setItem('airgap-theme', t); } catch { /* storage unavailable */ } }, theme);
  const resets = [];
  page.on('request', (req) => { if (/\/api\/start-over(?!\/preview)/.test(req.url()) && req.method() !== 'GET') resets.push(req.url()); });
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to do?' })).toBeVisible();
  return resets;
}

const stepTitle = (page) => page.locator('main .step-header h2, main .step-header .step-title').first();

test.describe('Install card main area', () => {
  test('no progress: a click on the card body opens Blueprint and changes nothing else', async ({ page, request }) => {
    await setInstall(request, { progress: false });
    const resets = await openLanding(page);
    await expect(page.getByTestId('landing-install-status')).toHaveText('Not started');
    // Click the description text: the middle of the large card, not a footer action.
    await page.locator('.landing-card-install .landing-card-desc').click();
    await expect(page.getByRole('heading', { level: 1, name: 'What would you like to do?' })).toHaveCount(0);
    await expect(stepTitle(page)).toContainText(/Foundational selections|Blueprint/i); // the Blueprint step's heading
    await expect.poll(async () => (await (await request.get(`${BACKEND}/api/state`, { headers: HEADERS })).json()).ui?.activeStepId).toBe('blueprint');
    const s = await (await request.get(`${BACKEND}/api/state`, { headers: HEADERS })).json();
    expect(s.blueprint.clusterName).toBe('landing-draft');
    expect(await otherWorkflows(request)).toEqual({ profile: PROFILE, plan: PLAN });
    expect(resets).toEqual([]);
  });

  test('progress: the card body and "Continue install" open the same step; keyboard Enter too', async ({ page, request }) => {
    await setInstall(request, { progress: true });
    const resets = await openLanding(page);
    await expect(page.getByTestId('landing-install-status')).toContainText('In progress');
    await page.getByRole('button', { name: 'Continue install →' }).click();
    const viaFooter = (await stepTitle(page).textContent()).trim();
    expect(viaFooter).toMatch(/Methodology/i);

    await setInstall(request, { progress: true });
    await openLanding(page);
    await page.locator('.landing-card-install .landing-card-title').click();
    await expect(stepTitle(page)).toHaveText(viaFooter);

    await setInstall(request, { progress: true });
    await openLanding(page);
    await page.getByRole('button', { name: 'Open Install' }).focus();
    await page.keyboard.press('Enter');
    await expect(stepTitle(page)).toHaveText(viaFooter);

    const s = await (await request.get(`${BACKEND}/api/state`, { headers: HEADERS })).json();
    expect(s.blueprint.clusterName).toBe('landing-check');
    expect(s.ui.completedSteps).toMatchObject({ blueprint: true });
    expect(await otherWorkflows(request)).toEqual({ profile: PROFILE, plan: PLAN });
    expect(resets).toEqual([]);
  });

  test('New Install stays separate: it only opens its confirmation', async ({ page, request }) => {
    await setInstall(request, { progress: true });
    const resets = await openLanding(page);
    await page.getByRole('button', { name: 'New Install' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'What would you like to do?' })).toBeVisible();
    expect(resets).toEqual([]);
  });

  for (const c of [
    { label: 'wide, dark', width: 1440, height: 900, theme: 'dark' },
    { label: 'wide, light', width: 1440, height: 900, theme: 'light' },
    { label: 'phone, light', width: 390, height: 844, theme: 'light' },
    { label: 'phone, dark', width: 390, height: 844, theme: 'dark' },
  ]) {
    test(`${c.label}: one control per point, footer below the main area, visible keyboard focus on the card`, async ({ page, request }) => {
      await setInstall(request, { progress: true });
      await openLanding(page, c);
      await page.locator('.landing-card-install').scrollIntoViewIfNeeded();
      const g = await page.evaluate(() => {
        const card = document.querySelector('.landing-card-install');
        const main = card.querySelector('.landing-card-main');
        const rail = card.querySelector('.landing-card-footer-rail');
        const hit = (x, y) => { const e = document.elementFromPoint(x, y); return e?.closest('button')?.getAttribute('aria-label') || e?.closest('button')?.textContent.trim() || null; };
        const m = main.getBoundingClientRect(); const r = rail.getBoundingClientRect(); const k = card.getBoundingClientRect();
        return {
          mainBottom: m.bottom, railTop: r.top, railBottom: r.bottom, cardBottom: k.bottom, mainTop: m.top, cardTop: k.top,
          atMiddle: hit(m.left + m.width / 2, m.top + m.height / 2),
          justAboveRail: hit(m.left + 30, r.top - 2),
          inRail: hit(r.left + 30, r.top + r.height / 2),
        };
      });
      expect(Math.abs(g.mainBottom - g.railTop), 'main area ends where the footer starts').toBeLessThanOrEqual(1);
      expect(Math.abs(g.railBottom - g.cardBottom), 'footer at the card bottom').toBeLessThanOrEqual(1.5);
      expect(Math.abs(g.mainTop - g.cardTop)).toBeLessThanOrEqual(1.5);
      expect(g.atMiddle).toBe('Open Install');
      expect(g.justAboveRail).toBe('Open Install');
      expect(g.inRail).toBe('Continue install →');
      await page.getByRole('button', { name: 'Open Install' }).focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab'); // keyboard-originated focus, so :focus-visible applies
      const outline = await page.locator('.landing-card-install').evaluate((e) => { const s = getComputedStyle(e); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; });
      expect(outline.style).not.toBe('none');
      expect(outline.width).toBeGreaterThan(0);
      await page.screenshot({ path: test.info().outputPath(`install-card-${c.width}-${c.theme}.png`) });
    });
  }
});
