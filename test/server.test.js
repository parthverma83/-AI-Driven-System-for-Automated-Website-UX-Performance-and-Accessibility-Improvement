const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Keep test audits out of the real data/history.json
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ux-auditor-test-'));
process.env.HISTORY_FILE = path.join(tmpDir, 'history.json');
// Keep tests independent of a local Ollama/OpenAI setup
process.env.AI_PROVIDER = 'none';

const { app, extractMetrics, history } = require('../server');

let server;
let base;

test.before(async () => {
  await new Promise(resolve => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
  await history.flush();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

const post = (path, body) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('serves the frontend', async () => {
  for (const path of ['/', '/main.js', '/src/core/config.js']) {
    assert.equal((await fetch(base + path)).status, 200, path);
  }
});

test('does not expose server source or project files', async () => {
  for (const path of ['/server.js', '/package.json', '/.env', '/lib/urlSafety.js', '/TODO.md']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});

test('/analyze rejects invalid and private URLs with 400', async () => {
  for (const url of [undefined, 'not a url', 'http://localhost:8000', 'http://169.254.169.254']) {
    const res = await post('/analyze', { url });
    assert.equal(res.status, 400, String(url));
    const body = await res.json();
    assert.ok(body.error);
    assert.equal(body.data, undefined, 'no fabricated fallback data');
  }
});

test('/improve-html refuses to fetch internal URLs', async () => {
  const res = await post('/improve-html', { url: 'http://127.0.0.1:8000/server.js' });
  assert.equal(res.status, 400);
});

test('/improve-html accepts pasted HTML', async () => {
  const res = await post('/improve-html', { html: '<img src="a.png" alt="Logo">' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal((body.improved.match(/alt=/g) || []).length, 1);
});

test('malformed JSON returns a JSON 400, not a stack trace', async () => {
  const res = await post('/analyze', '{bad');
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'Invalid JSON body' });
});

test('no CORS headers for arbitrary origins by default', async () => {
  const res = await fetch(base + '/', { headers: { Origin: 'https://evil.example' } });
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('extractMetrics ignores not-applicable audits (score: null)', () => {
  const data = {
    lighthouseResult: {
      categories: {
        performance: { score: 0.95 },
        accessibility: { score: 1 },
        seo: { score: 1 },
        'best-practices': { score: 1 },
      },
      audits: {
        'largest-contentful-paint': { score: 0.5 },
        'color-contrast': { score: null },
        'image-alt': { score: null },
        'total-blocking-time': { score: 0.3 },
      },
    },
  };
  const { metrics, issues } = extractMetrics(data);
  assert.equal(metrics.performance, 95);
  assert.ok(issues.includes('Slow Largest Contentful Paint (LCP)'));
  assert.ok(issues.some(i => i.includes('Blocking')));
  assert.ok(!issues.includes('Poor Color Contrast'));
  assert.ok(!issues.includes('Missing Image Alt Text'));
});

test('/analyze rejects an unknown strategy', async () => {
  const res = await post('/analyze', { url: 'https://example.com', strategy: 'tablet' });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /strategy/);
});

test('extractMetrics returns lab metric values', () => {
  const { vitals } = extractMetrics({
    lighthouseResult: {
      categories: {},
      audits: {
        'largest-contentful-paint': { score: 0.42, displayValue: '4.1 s' },
        'cumulative-layout-shift': { score: null },
      },
    },
  });
  assert.deepEqual(vitals, [
    { id: 'LCP', label: 'Largest Contentful Paint', value: '4.1 s', score: 0.42 },
    { id: 'CLS', label: 'Cumulative Layout Shift', value: '—', score: null },
  ]);
});

test('/history returns recorded audits per URL and device', async () => {
  history.record('https://history.example/', 'desktop', { score: 70, metrics: { performance: 60 } }, 1000);
  history.record('https://history.example/', 'desktop', { score: 80, metrics: { performance: 75 } }, 2000);

  const res = await fetch(base + '/history?url=' + encodeURIComponent('https://history.example') + '&strategy=desktop');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.url, 'https://history.example/');
  assert.deepEqual(body.entries.map(e => e.score), [70, 80]);

  const mobile = await (await fetch(base + '/history?url=https://history.example/')).json();
  assert.deepEqual(mobile.entries, [], 'mobile and desktop histories are separate');

  assert.equal((await fetch(base + '/history?url=not-a-url')).status, 400);
});

test('every reported issue gets a recommendation, even when scores are high', () => {
  const { generateSmartRecommendations } = require('../server');
  const high = { performance: 95, accessibility: 95, seo: 95, bestPractices: 95 };
  const titles = generateSmartRecommendations(
    ['Missing meta description', 'Missing Image Alt Text (2 images)'],
    high
  ).map(r => r.title);
  assert.ok(titles.includes('Add a meta description'));
  assert.ok(titles.includes('Add descriptive alt text to images'));

  assert.deepEqual(generateSmartRecommendations([], high), [], 'nothing to fix, nothing recommended');

  const generic = generateSmartRecommendations([], { performance: 40, accessibility: 95, seo: 95, bestPractices: 95 });
  assert.deepEqual(generic.map(r => r.category), ['performance'], 'low score with no specific issue gets generic advice');
});

test('AUDIT_ENGINE accepts auto, a single engine, or an ordered list', () => {
  const { parseEngines } = require('../server');
  assert.equal(parseEngines(undefined), null);
  assert.equal(parseEngines('auto'), null);
  assert.deepEqual(parseEngines('static'), ['static']);
  assert.deepEqual(parseEngines(' PageSpeed , static '), ['pagespeed', 'static']);
  assert.equal(parseEngines(''), null, 'empty setting means auto');
  assert.deepEqual(parseEngines('static,'), ['static'], 'trailing comma is harmless');
  for (const bad of ['lighthouse', 'pagespeed,pagespeed', 'pagespeed,lighthouse']) {
    assert.throws(() => parseEngines(bad), /AUDIT_ENGINE/, bad);
  }
});

test('/ai-summary returns 404 for unknown jobs', async () => {
  const res = await fetch(base + '/ai-summary/does-not-exist');
  assert.equal(res.status, 404);
  assert.ok((await res.json()).error);
});
