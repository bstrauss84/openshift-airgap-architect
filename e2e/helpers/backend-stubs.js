/**
 * Deterministic browser-side answers for backend endpoints whose real behaviour depends on the network or on large
 * downloads, so specs that are not about those endpoints do not depend on timing (backlog item 18, 2026-12-09).
 *
 *  - stubInstallerMetadata: /api/aws/regions, /api/aws/ami and /api/aws/warm-installer. The real calls download and
 *    verify the ~395 MB openshift-install for the selected patch (22.7 s measured on an empty data dir) while the AMI
 *    field is disabled.
 *  - stubCincinnati: /api/cincinnati/* channel and patch lists, so a spec selects an exact release offline.
 *
 * The UI and API run on different origins, so answers carry CORS headers and preflights are answered. Each stub
 * returns a call log, so a spec can assert that the stub (not the real endpoint) answered.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */

const FRONTEND = () => process.env.E2E_FRONTEND_URL;

async function routeJson(page, matches, answer) {
  const calls = [];
  await page.context().route((url) => matches(url.pathname), async (route) => {
    const req = route.request();
    const cors = {
      'access-control-allow-origin': FRONTEND(),
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': req.headers()['access-control-request-headers'] || 'content-type',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(req.url());
    calls.push(`${req.method()} ${url.pathname}${url.search}`);
    const { status = 200, body } = answer(url, req);
    return route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
  });
  return calls;
}

/**
 * Installer stream metadata: the region list and one AMI per region (the same shapes the backend returns), and the
 * background warm-up the app starts when an AWS blueprint is locked (answered 202, so nothing is downloaded).
 */
export function stubInstallerMetadata(page, { regions = ['us-gov-east-1', 'us-gov-west-1'], ami = 'ami-0fedcba9876543210' } = {}) {
  return routeJson(page, (p) => ['/api/aws/regions', '/api/aws/ami', '/api/aws/warm-installer'].includes(p), (url) => {
    const q = Object.fromEntries(url.searchParams);
    if (url.pathname === '/api/aws/warm-installer') return { status: 202, body: { status: 'started' } };
    if (url.pathname === '/api/aws/regions') return { body: { version: q.version, arch: q.arch, regions } };
    return { body: { version: q.version, arch: q.arch, region: q.region, ami } };
  });
}

/** Update Service lists: `channels` (minors) and `patches(minor)` newest first. */
export function stubCincinnati(page, { channels, patches }) {
  return routeJson(page, (p) => p.startsWith('/api/cincinnati/'), (url, req) => {
    if (url.pathname === '/api/cincinnati/channels' || url.pathname === '/api/cincinnati/update') return { body: { channels } };
    if (url.pathname === '/api/cincinnati/patches' || url.pathname === '/api/cincinnati/patches/update') {
      const channel = url.searchParams.get('channel') || JSON.parse(req.postData() || '{}').channel;
      return { body: { channel, versions: patches(channel) } };
    }
    return { status: 404, body: { error: 'not stubbed' } };
  });
}
