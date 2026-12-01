const test = require('node:test');
const assert = require('node:assert/strict');
const { staticAudit } = require('../lib/staticAudit');

const GOOD_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Acme Widgets – Home</title>
  <meta name="description" content="Hand-made widgets, shipped worldwide.">
  <script src="/app.js" defer></script>
</head>
<body>
  <h1>Widgets</h1>
  <h2>Popular</h2>
  <img src="a.png" alt="Blue widget" width="200" height="100">
  <a href="/shop">Browse the shop</a>
  <label for="email">Email</label><input id="email" type="email">
  <label>Name <input type="text"></label>
  <button aria-label="Close"><svg></svg></button>
  <button>Subscribe</button>
</body>
</html>`;

const audit = (html, finalUrl = 'https://acme.example/') => staticAudit({ html, finalUrl });

test('a well-formed page passes every check', () => {
  const { metrics, issues } = audit(GOOD_PAGE);
  assert.deepEqual(issues, []);
  assert.deepEqual(metrics, { performance: 100, accessibility: 100, seo: 100, bestPractices: 100, overall: 0 });
});

test('finds accessibility problems', () => {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Accessibility test page</title>
    <meta name="viewport" content="width=device-width, user-scalable=no"></head><body>
    <h1>Title</h1><h3>Skipped a level</h3>
    <img src="a.png" width="1" height="1"><img src="b.png" width="1" height="1">
    <input type="text" id="unlabelled"><input type="hidden" name="csrf">
    <button><i class="icon"></i></button>
    <a href="/x"></a><a href="/y"><img src="logo.png" alt="Home" width="1" height="1"></a>
  </body></html>`;
  const { issues, metrics } = audit(html);
  const has = text => assert.ok(issues.some(i => i.includes(text)), `expected issue containing "${text}"\n${issues.join('\n')}`);
  has('Missing language attribute');
  has('Missing Image Alt Text (2 images)');
  has('Form fields without labels (1 field');
  has('Buttons without accessible names (1 button');
  has('Links without accessible text (1 link');
  has('Heading levels skip');
  has('Viewport disables zooming');
  // 100 - (lang 10 + alt 10 + label 5 + button 5 + link 3 + headings 5 + zoom 10)
  assert.equal(metrics.accessibility, 52);
});

test('finds SEO problems', () => {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
    <meta name="robots" content="noindex, nofollow"></head>
    <body><a href="/more">Click here</a></body></html>`;
  const { issues, metrics } = audit(html);
  for (const text of ['Missing <title>', 'Missing meta description', 'Missing Viewport Meta Tag', 'noindex', 'non-descriptive']) {
    assert.ok(issues.some(i => i.includes(text)), text);
  }
  // 100 - (title 20 + description 15 + viewport 15 + noindex 30 + vague links 5)
  assert.equal(metrics.seo, 15);
});

test('finds best-practice problems', () => {
  const html = `<html lang="en"><head><title>Old school page here</title></head>
    <body><center><font>hi</font></center><img src="http://cdn.example/a.png" alt="" width="1" height="1"></body></html>`;
  const { issues } = audit(html);
  for (const text of ['Missing <!DOCTYPE html>', 'Missing charset', 'Mixed content: 1 resource', 'Deprecated HTML elements: <font>, <center>']) {
    assert.ok(issues.some(i => i.includes(text)), text);
  }
  assert.ok(audit(GOOD_PAGE, 'http://acme.example/').issues.includes('Not Using HTTPS'));
});

test('estimates performance from page structure', () => {
  const imgs = Array.from({ length: 8 }, (_, i) => `<img src="${i}.png" alt="">`).join('');
  const html = GOOD_PAGE
    .replace('<script src="/app.js" defer></script>', '<script src="/a.js"></script><script src="/b.js"></script><script type="module" src="/m.js"></script>')
    .replace('</body>', `${imgs}</body>`);
  const { issues, metrics } = audit(html);
  assert.ok(issues.some(i => i.includes('Blocking scripts in <head> delay rendering (2 scripts')));
  assert.ok(issues.some(i => i.includes('Layout Shift risk: 8 images')));
  assert.ok(issues.some(i => i.includes('Offscreen images not lazy-loaded')));
  assert.ok(metrics.performance < 100);

  const big = staticAudit({ html: GOOD_PAGE, finalUrl: 'https://acme.example/', bytes: 600 * 1024 });
  assert.ok(big.issues.some(i => i.startsWith('Large HTML document (600 KB)')));
});

test('ignores markup-like text inside scripts and comments', () => {
  const html = GOOD_PAGE.replace('</body>', `<!-- <img src="x.png"> --><script>const s = '<img src="y.png"><a href="#"></a>';</script></body>`);
  assert.deepEqual(audit(html).issues, []);
});

test('issue text matches the recommendation engine keywords', () => {
  // generateSmartRecommendations looks for these substrings
  const { issues } = audit('<html><body><img src="a.png"><input type="text"></body></html>', 'http://x.example/');
  assert.ok(issues.some(i => i.includes('Alt Text')));
  assert.ok(issues.some(i => i.includes('ARIA')));
  assert.ok(issues.some(i => i.includes('HTTPS')));
  assert.ok(issues.some(i => i.includes('Layout Shift')));
});

test('a charset in the Content-Type header counts', () => {
  const html = GOOD_PAGE.replace('<meta charset="utf-8">', '');
  assert.ok(audit(html).issues.includes('Missing charset declaration'));
  const viaHeader = staticAudit({ html, finalUrl: 'https://acme.example/', contentType: 'text/html; charset=utf-8' });
  assert.ok(!viaHeader.issues.includes('Missing charset declaration'));
});

test('short but present titles are not flagged', () => {
  const html = GOOD_PAGE.replace('Acme Widgets – Home', 'Wikipedia');
  assert.deepEqual(audit(html).issues, []);
});
