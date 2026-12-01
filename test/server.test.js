const test = require('node:test');
const assert = require('node:assert/strict');
const { app, extractMetrics } = require('../server');

let server;
let base;

test.before(async () => {
  await new Promise(resolve => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => new Promise(resolve => server.close(resolve)));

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
