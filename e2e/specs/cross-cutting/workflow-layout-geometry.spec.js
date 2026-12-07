/**
 * Workflow layout geometry: the page itself never scrolls (v2.4.0, owner QA 2026-12-07).
 *
 * Defect: in Upgrade → Choose content (YAML preview open) the workflow heading slid up under the branding header and a
 * large empty band appeared below the Back / Next footer, until the next step change. Root cause (measured): absolutely
 * positioned descendants of a workflow's scrolling <main> (screen-reader-only text, an input overlay) took their
 * containing block from .app-shell, because <main> was not positioned. They escaped <main>'s clipping and made the
 * document taller than the window (2418px for a 900px window). <body> has overflow: hidden, which stops the user but
 * not script: the scrollIntoView() behind "Catalog data and pull secret" (and any other) scrolled the whole page by
 * the branding header's height. Mirroring had the same latent overflow (Operators tab: 1535px).
 *
 * Install, found while checking it: in a short window (720px) its step list was taller than the sidebar and the
 * sidebar did not scroll, so it overflowed the clipped .app row. The last step was out of reach, and Tab onto it
 * scrolled .app by 37px — the same displaced heading and band below the footer.
 *
 * Invariants checked on real pages, in a real browser, after a programmatic scrollIntoView inside <main>:
 *  - the document is exactly the window's height and is not scrolled;
 *  - no clipped (overflow: hidden) container around the workspace has been scrolled;
 *  - the branding header sits at the top, the workflow heading directly below it, the footer at the window's bottom.
 *
 * Requires an isolated environment (playwright.config.js). The Upgrade case needs Red Hat's update graph and is
 * skipped, with a reason, when the backend cannot fetch it.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, expect } from '@playwright/test';

const BACKEND = process.env.E2E_BACKEND_URL;
const HEADERS = { 'Content-Type': 'application/json', 'X-OAA-Request': '1', Origin: process.env.E2E_FRONTEND_URL };

/** The shortest common laptop window: where Install's step list stopped fitting. */
const VIEWPORT = { width: 1280, height: 720 };

async function geometry(page, headingSelector = 'main .step-header') {
  return page.evaluate((headingSel) => {
    const rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const q = e.getBoundingClientRect(); return { top: Math.round(q.top), bottom: Math.round(q.bottom) }; };
    const main = document.querySelector('main');
    const clippedScrolled = [];
    for (let e = main.parentElement; e && e !== document.documentElement; e = e.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollTop > 0) clippedScrolled.push(`${e.tagName.toLowerCase()}.${e.className} scrollTop=${e.scrollTop}`);
    }
    return {
      docHeight: document.documentElement.scrollHeight,
      viewHeight: window.innerHeight,
      scrollY: Math.round(window.scrollY),
      docScroll: Math.round(document.scrollingElement.scrollTop),
      clippedScrolled,
      header: rect('.app-header'),
      heading: rect(headingSel),
      footer: rect('footer.footer'),
    };
  }, headingSelector);
}

/** What any "Go to …" or panel-opening control does: bring the deepest content of <main> into view. */
async function scrollDeepContentIntoView(page) {
  await page.evaluate(() => {
    const main = document.querySelector('main');
    const all = [...main.querySelectorAll('*')].filter((e) => e.getClientRects().length);
    all[all.length - 1]?.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(300);
}

/** Soft assertions: on a defective build every displaced edge is reported, not just the first. */
function expectPageNotDisplaced(g, when) {
  expect.soft(g.docHeight, `${when}: the document must not be taller than the window`).toBeLessThanOrEqual(g.viewHeight);
  expect.soft(g.scrollY, `${when}: the page itself must not scroll`).toBe(0);
  expect.soft(g.docScroll, `${when}: the document scroller must stay at 0`).toBe(0);
  expect.soft(g.clippedScrolled, `${when}: no clipped container around the workspace may be scrolled`).toEqual([]);
  expect.soft(g.header.top, `${when}: branding header at the top`).toBe(0);
  expect.soft(g.heading.top, `${when}: workflow heading directly below the branding header`).toBe(g.header.bottom);
  expect.soft(g.footer.bottom, `${when}: footer at the bottom of the window, no empty band below it`).toBe(g.viewHeight);
}

async function openFromLanding(page, name) {
  await page.setViewportSize(VIEWPORT);
  await page.goto('/');
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/');
  await page.getByRole('button', { name }).click();
}

test.describe('the page never scrolls; workflow headers and footers stay in place', () => {
  test('Mirroring (Operators tab, where the document used to overflow)', async ({ page, request }) => {
    const created = await request.post(`${BACKEND}/api/mirroring/profiles`, { headers: HEADERS, data: { name: 'Layout geometry', content: { platform: true, operators: true, additionalImages: true } } });
    expect(created.ok()).toBe(true);
    const { id } = await created.json();
    try {
      await openFromLanding(page, 'Open Mirroring');
      await page.getByRole('button', { name: /Layout geometry/ }).first().click();
      await page.getByRole('tab', { name: /^Operators/ }).click();
      await page.waitForTimeout(800);
      expectPageNotDisplaced(await geometry(page), 'Operators tab');
      await scrollDeepContentIntoView(page);
      expectPageNotDisplaced(await geometry(page), 'after scrollIntoView deep in the tab');
    } finally {
      await request.delete(`${BACKEND}/api/mirroring/profiles/${id}`, { headers: HEADERS });
    }
  });

  test('Upgrade → Choose content with the YAML preview open, after "Catalog data and pull secret"', async ({ page, request }) => {
    const planRes = await request.post(`${BACKEND}/api/upgrade/plans`, { headers: HEADERS, data: { name: 'Layout geometry plan' } });
    expect(planRes.ok()).toBe(true);
    const body = await planRes.json();
    const planId = (body.plan || body).id;
    try {
      await request.post(`${BACKEND}/api/upgrade/plans/${planId}`, { headers: HEADERS, data: { currentChannel: 'stable-4.20', current: '4.20.46', planningChannel: 'stable-4.22', target: '4.22.22', arch: 'amd64', contentScope: 'operators' } });
      let graphs = true;
      for (const channel of ['stable-4.22', 'stable-4.21', 'stable-4.20']) {
        const r = await request.post(`${BACKEND}/api/upgrade/graph/refresh`, { headers: HEADERS, data: { channel, arch: 'amd64' } });
        if (!r.ok()) graphs = false;
      }
      test.skip(!graphs, 'the isolated backend cannot fetch Red Hat\'s update graph (offline); the Mirroring case still covers the invariant');
      const solved = await request.post(`${BACKEND}/api/upgrade/plans/${planId}/solve`, { headers: HEADERS, data: {} });
      test.skip(!solved.ok(), 'no recommended route in the current update graph for the synthetic plan');
      expect((await request.post(`${BACKEND}/api/upgrade/plans/${planId}/stages`, { headers: HEADERS, data: {} })).ok()).toBe(true);

      await openFromLanding(page, /Plan an upgrade|Open Upgrade/);
      await page.getByText('Layout geometry plan').first().click();
      await page.getByRole('tab', { name: /Choose content/ }).click();
      await page.getByRole('button', { name: 'Show YAML' }).click();
      await page.waitForTimeout(1000);
      expectPageNotDisplaced(await geometry(page), 'YAML preview open');
      // The control that displaced the page in owner QA (its scrollIntoView).
      await page.getByRole('button', { name: 'Catalog data and pull secret' }).first().click();
      await page.waitForTimeout(800);
      expectPageNotDisplaced(await geometry(page), 'after "Catalog data and pull secret"');
      await scrollDeepContentIntoView(page);
      expectPageNotDisplaced(await geometry(page), 'after scrollIntoView deep in the step');
    } finally {
      await request.delete(`${BACKEND}/api/upgrade/plans/${planId}?removeStageProfiles=true`, { headers: HEADERS });
    }
  });

  test('Install (Operators step, and Tab onto the last sidebar step)', async ({ page, request }) => {
    const res = await request.post(`${BACKEND}/api/state`, { headers: HEADERS, data: {
      _schemaVersion: 3,
      version: { _schemaVersion: 3, selectedMinor: '4.22', selectedPatch: '4.22.16', selectedChannel: 'stable-4.22', locked: true, confirmedByUser: true },
      release: { channel: '4.22', patchVersion: '4.22.16', confirmed: true },
      blueprint: { platform: 'Bare Metal', arch: 'x86_64', clusterName: 'edge', baseDomain: 'example.com', confirmed: true },
      methodology: { method: 'Agent-Based Installer' },
      operators: { selected: [] },
      ui: { activeStepId: 'operators', visitedSteps: { blueprint: true, methodology: true, operators: true }, completedSteps: { blueprint: true } },
    } });
    expect(res.ok()).toBe(true);
    await page.setViewportSize(VIEWPORT);
    await page.goto('/');
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/');
    await page.locator('.landing-card-action').first().click();
    await page.locator('nav').getByRole('button', { name: /^Operators/ }).first().click();
    await page.waitForTimeout(800);
    // Install's heading band sits above <main>, at the top of the .content column.
    expectPageNotDisplaced(await geometry(page, '.content'), 'Operators step');
    await scrollDeepContentIntoView(page);
    expectPageNotDisplaced(await geometry(page, '.content'), 'after scrollIntoView deep in the step');
    // Keyboard: Tab through the step list onto the last step.
    const steps = page.locator('.sidebar .step-item');
    await steps.first().focus();
    const count = await steps.count();
    for (let i = 1; i < count; i++) await page.keyboard.press('Tab');
    await expect(steps.nth(count - 1)).toBeFocused();
    await page.waitForTimeout(300);
    expectPageNotDisplaced(await geometry(page, '.content'), 'after Tab onto the last sidebar step');
    const last = await steps.nth(count - 1).boundingBox();
    expect.soft(last.y + last.height, 'the focused last step is visible').toBeLessThanOrEqual(VIEWPORT.height);
  });
});
