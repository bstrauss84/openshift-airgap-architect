/**
 * "View job in Operations" from the catalog status cards, in a real browser (v2.4.0 U5c-4; F-6, F-7).
 *
 * Install: a card opens Install Operations with that job selected, scrolled into view and focused, by mouse and by
 * keyboard, wide and phone, light and dark; a job the server no longer has reads "Job no longer available".
 * Mirroring: a card opens Mirroring Operations with that job selected and focused; an operation older than the newest
 * 200 is read on its own; a job that is gone reads "Job no longer available"; a job Mirroring Operations does not list
 * has no link. (Upgrade's links open the same Mirroring Operations view; their scoping is covered by unit tests.)
 *
 * Scan jobs are synthetic: only the job and operations API answers are intercepted in the browser (no registry scan,
 * no credentials); everything else is the real isolated backend. Requires an isolated environment
 * (playwright.config.js). Synthetic Install state and one synthetic profile, removed afterwards.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { test, expect } from '@playwright/test';

const BACKEND = process.env.E2E_BACKEND_URL;
const FRONTEND = process.env.E2E_FRONTEND_URL;
const HEADERS = { 'Content-Type': 'application/json', 'X-OAA-Request': '1', Origin: FRONTEND };
const PROFILE = 'Operations link check profile';
const op = (c, n) => ({ id: `${c}:op${n}`, name: `op${n}-${c}`, displayName: `Operator ${n}`, defaultChannel: 'stable', catalog: c });

let profileId;
test.beforeAll(async ({ request }) => {
  // Leftovers of an interrupted earlier run, by this spec's own name only.
  const existing = await (await request.get(`${BACKEND}/api/mirroring`, { headers: HEADERS })).json();
  for (const old of (existing.profiles || []).filter((x) => x.name === PROFILE)) await request.delete(`${BACKEND}/api/mirroring/profiles/${old.id}`, { headers: HEADERS });
  const p = await request.post(`${BACKEND}/api/mirroring/profiles`, { headers: HEADERS, data: { name: PROFILE, content: { platform: false, operators: true, additionalImages: false } } });
  expect(p.ok()).toBe(true);
  const body = await p.json();
  profileId = (body.profile || body).id;
  expect(profileId).toBeTruthy();
  const set = await request.post(`${BACKEND}/api/mirroring/profiles/${profileId}`, { headers: HEADERS, data: { operators: { catalogMinor: '4.22', catalogMinorSource: 'user' } } });
  expect(set.ok()).toBe(true);
});
test.afterAll(async ({ request }) => {
  if (profileId) await request.delete(`${BACKEND}/api/mirroring/profiles/${profileId}`, { headers: HEADERS });
});

/**
 * Intercept job and operations answers on the backend origin. `jobs` maps id -> job (or null: gone). Cross-origin
 * (UI and API on different ports), so preflights are answered with the headers the browser asks for.
 */
async function fakeJobs(page, { jobs, listed = () => Object.values(jobs).filter(Boolean), operations = null }) {
  const api = new URL(BACKEND).origin;
  await page.context().route((url) => url.origin === api && /^\/api\/(jobs|mirroring\/operations)(\/|$)/.test(url.pathname), async (route) => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': FRONTEND, 'access-control-allow-credentials': 'true', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-allow-headers': req.headers()['access-control-request-headers'] || 'content-type' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    const path = new URL(req.url()).pathname;
    if (path === '/api/jobs') return json({ jobs: listed() });
    let m = path.match(/^\/api\/jobs\/([^/]+)\/stream$/);
    if (m) {
      const j = jobs[m[1]];
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: `event: done\ndata: ${JSON.stringify(j || {})}\n\n` });
    }
    m = path.match(/^\/api\/jobs\/([^/]+)$/);
    if (m) return jobs[m[1]] ? json(jobs[m[1]]) : json({ error: 'Job not found.' }, 404);
    if (operations) {
      if (path === '/api/mirroring/operations') return json({ operations: operations.list() });
      m = path.match(/^\/api\/mirroring\/operations\/([^/]+)$/);
      if (m) { const o = operations.one(decodeURIComponent(m[1])); return o ? json({ operation: o }) : json({ error: 'No Mirroring operation with that id.', code: 'OPERATION_NOT_FOUND' }, 404); }
    }
    return route.continue();
  });
}

async function expectFocusedInView(page, locator) {
  await expect(locator).toBeFocused();
  await expect(locator).toBeInViewport();
}

const scanJob = (id, workflow, extra = {}) => ({ id, type: 'operator-scan', status: 'running', progress: 30, message: 'Fetching catalog image.', created_at: Date.now(), updated_at: Date.now(), output: '', metadata_json: JSON.stringify({ workflow, catalogMinor: '4.22', ...extra }) });

test.describe('Install: View job in Operations', () => {
  const IDS = { redhat: 'u5c4-install-redhat', certified: 'u5c4-install-certified', community: 'u5c4-install-community' };

  async function openInstallOperators(page, request, { width, height, theme }) {
    const r = await request.post(`${BACKEND}/api/state`, { headers: HEADERS, data: {
      version: { _schemaVersion: 3, selectedMinor: '4.22', selectedPatch: '4.22.20', selectedChannel: 'stable-4.22', selectedVersion: '4.22.20', locked: true, confirmedByUser: true },
      release: { channel: '4.22', patchVersion: '4.22.20', confirmed: true },
      blueprint: { arch: 'x86_64', platform: 'Bare Metal', clusterName: 'ops-link', baseDomain: 'example.com', confirmed: true, confirmationTimestamp: Date.now() },
      methodology: { method: 'Agent-Based Installer' },
      operators: { selected: [], fastMode: true, version: '4.22', catalogs: { redhat: [op('redhat', 1)], certified: [op('certified', 1)], community: [op('community', 1)] }, scanJobs: { ...IDS } },
      ui: { activeStepId: 'operators', visitedSteps: { blueprint: true, methodology: true, operators: true }, completedSteps: { blueprint: true } },
    } });
    expect(r.ok(), await r.text()).toBe(true);
    await page.setViewportSize({ width, height });
    await page.addInitScript((t) => { try { localStorage.setItem('airgap-theme', t); } catch { /* storage unavailable */ } }, theme);
    await page.goto('/');
    await page.getByRole('button', { name: /^Continue install/ }).click();
    await page.getByRole('button', { name: 'Operators', exact: true }).first().click();
    // Phone: the step list is a drawer; close it after choosing the step.
    const close = page.getByRole('button', { name: 'Close sidebar' });
    if (width < 700) { await close.click(); await expect(page.getByRole('button', { name: /^(Expand|Collapse) Scan Status$/ })).toBeInViewport(); }
    const toggle = page.getByRole('button', { name: /^(Expand|Collapse) Scan Status$/ });
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(page.locator('.catalog-status-card')).toHaveCount(3);
  }

  for (const c of [
    { label: 'wide, light, mouse', width: 1440, height: 900, theme: 'light', press: 'mouse' },
    { label: 'wide, dark, keyboard', width: 1440, height: 900, theme: 'dark', press: 'keyboard' },
    { label: 'phone, dark, mouse', width: 390, height: 844, theme: 'dark', press: 'mouse' },
  ]) {
    test(`${c.label}: the card opens Install Operations with its job selected, in view and focused`, async ({ page, request }) => {
      const jobs = { [IDS.redhat]: scanJob(IDS.redhat, 'install'), [IDS.certified]: scanJob(IDS.certified, 'install'), [IDS.community]: scanJob(IDS.community, 'install') };
      // A long Operations list, so "scrolled into view" is a real check.
      const filler = Array.from({ length: 25 }, (_, i) => ({ ...scanJob(`u5c4-old-${i}`, 'install'), type: 'operator-prefetch', status: 'completed', created_at: Date.now() - (i + 1) * 60000 }));
      await fakeJobs(page, { jobs, listed: () => [...filler.slice(0, 12), jobs[IDS.certified], ...filler.slice(12), jobs[IDS.redhat], jobs[IDS.community]] });
      await openInstallOperators(page, request, c);
      const link = page.getByRole('button', { name: 'View job in Operations (Certified)' });
      await expect(link).toHaveText('View job in Operations');
      if (c.press === 'keyboard') { await link.focus(); await page.keyboard.press('Enter'); } else { await link.click(); }
      const row = page.locator(`#operations-job-${IDS.certified}`);
      await expectFocusedInView(page, row);
      await expect(row).toHaveClass(/active/);
      await expect(row).toHaveAttribute('aria-label', /^Operator scan, running/);
      await expect(row.getByRole('button', { name: 'Hide logs' })).toBeVisible();
      // F-7: operator-prefetch is labelled.
      await expect(page.getByText('Operator prefetch').first()).toBeVisible();
      await expect(page.getByText('operator-prefetch', { exact: true })).toHaveCount(0);
      await expect(page.locator('.operations-job-unavailable')).toHaveCount(0);
    });
  }

  test('a job the server no longer has: "Job no longer available", focused, nothing selected', async ({ page, request }) => {
    const jobs = { [IDS.redhat]: scanJob(IDS.redhat, 'install'), [IDS.certified]: scanJob(IDS.certified, 'install'), [IDS.community]: scanJob(IDS.community, 'install') };
    let removed = false;
    // The job disappears from the server once the user has left for Operations (as if cleared meanwhile).
    await fakeJobs(page, { jobs, listed: () => { if (removed) jobs[IDS.certified] = null; return Object.values(jobs).filter(Boolean); } });
    await openInstallOperators(page, request, { width: 1440, height: 900, theme: 'light' });
    removed = true;
    await page.getByRole('button', { name: 'View job in Operations (Certified)' }).click();
    const note = page.locator('.operations-job-unavailable');
    await expectFocusedInView(page, note);
    await expect(note).toHaveText(/^Job no longer available\./);
    await expect(page.locator('.card.active')).toHaveCount(0);
  });
});

test.describe('Mirroring: View job in Operations', () => {
  const IDS = { redhat: 'u5c4-mirror-redhat', certified: 'u5c4-mirror-certified', community: 'u5c4-mirror-community' };
  const summary = (id, title) => ({ jobId: id, kind: 'catalog-scan', title, status: 'running', profileId, profileExists: true, profileName: PROFILE, createdAt: Date.now() });

  async function openProfileOperators(page, { jobs, theme = 'light', width = 1440, height = 900 }) {
    const ops = { [IDS.redhat]: summary(IDS.redhat, 'Catalog scan · Red Hat'), [IDS.certified]: summary(IDS.certified, 'Catalog scan · Certified (older)') };
    await fakeJobs(page, { jobs, operations: { list: () => [ops[IDS.redhat]], one: (id) => ops[id] || null } });
    await page.setViewportSize({ width, height });
    await page.addInitScript(([t, pid, ids]) => {
      try {
        localStorage.setItem('airgap-theme', t);
        // A scan this profile started before the page loaded (reattached on open); never a credential.
        if (!sessionStorage.getItem(`oaa.mirroring.scan.${pid}`)) sessionStorage.setItem(`oaa.mirroring.scan.${pid}`, JSON.stringify({ profileId: pid, minor: '4.22', jobs: ids, startedAt: Date.now() }));
      } catch { /* storage unavailable */ }
    }, [theme, profileId, IDS]);
    await page.goto('/');
    await page.getByRole('button', { name: 'Open Mirroring' }).click();
    await page.locator(`button[aria-describedby="mirroring-profile-meta-${profileId}"]`).click();
    await page.getByRole('tab', { name: /^(Operators|Content)/ }).first().click();
    const disc = page.getByRole('button', { name: 'Expand Catalog discovery' });
    if (await disc.count()) await disc.first().click();
    await expect(page.locator('.catalog-status-card')).toHaveCount(3);
  }

  test('each Mirroring-tagged job links to itself: listed, older than the newest 200, and gone', async ({ page }) => {
    const jobs = {
      [IDS.redhat]: scanJob(IDS.redhat, 'mirroring', { profileId: 'x' }),
      [IDS.certified]: scanJob(IDS.certified, 'mirroring', { profileId: 'x' }),
      [IDS.community]: scanJob(IDS.community, 'mirroring', { profileId: 'x' }),
    };
    jobs[IDS.redhat].metadata_json = JSON.stringify({ workflow: 'mirroring', profileId, catalogMinor: '4.22' });
    await openProfileOperators(page, { jobs });
    await expect(page.getByRole('button', { name: 'View in Operations', exact: true })).toHaveCount(0); // F-6: no link without a job
    await page.getByRole('button', { name: 'View job in Operations (Red Hat)' }).click();
    const item = page.locator(`#mirroring-op-${IDS.redhat}`);
    await expectFocusedInView(page, item);
    await expect(item).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Profiles', exact: true }).click();
    await page.locator(`button[aria-describedby="mirroring-profile-meta-${profileId}"]`).click();
    await page.getByRole('tab', { name: /^(Operators|Content)/ }).first().click();
    const disc = page.getByRole('button', { name: 'Expand Catalog discovery' });
    if (await disc.count()) await disc.first().click();
    await page.getByRole('button', { name: 'View job in Operations (Certified)' }).focus();
    await page.keyboard.press('Enter');
    const heading = page.getByRole('heading', { level: 3, name: 'Catalog scan · Certified (older)' });
    await expectFocusedInView(page, heading);
    await expect(page.getByText('Choose an operation')).toHaveCount(0);

    await page.getByRole('button', { name: 'Profiles', exact: true }).click();
    await page.locator(`button[aria-describedby="mirroring-profile-meta-${profileId}"]`).click();
    await page.getByRole('tab', { name: /^(Operators|Content)/ }).first().click();
    if (await disc.count()) await disc.first().click();
    await page.getByRole('button', { name: 'View job in Operations (Community)' }).click();
    const gone = page.getByRole('status', { name: 'Job no longer available' });
    await expectFocusedInView(page, gone);
  });

  test('a job Mirroring Operations does not list (Install-tagged or untagged) has no link', async ({ page }) => {
    const jobs = {
      [IDS.redhat]: scanJob(IDS.redhat, 'install'),
      [IDS.certified]: { ...scanJob(IDS.certified, 'install'), metadata_json: null },
      [IDS.community]: scanJob(IDS.community, 'install'),
    };
    await openProfileOperators(page, { jobs, theme: 'dark', width: 390, height: 844 });
    await expect(page.locator('.catalog-status-badge').first()).toHaveText(/Scanning/);
    await expect(page.getByRole('button', { name: /View job in Operations/ })).toHaveCount(0);
  });
});
