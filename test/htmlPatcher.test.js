const test = require('node:test');
const assert = require('node:assert/strict');
const { applyPatchImprovements } = require('../lib/htmlPatcher');

const improve = html => applyPatchImprovements(html).improved;

test('does not duplicate an existing alt attribute', () => {
  const out = improve('<img src="a.png" alt="Logo">');
  assert.equal((out.match(/alt=/g) || []).length, 1);
  assert.match(out, /alt="Logo"/);
});

test('adds alt and loading=lazy to images that lack them', () => {
  const out = improve('<img src="a.png">');
  assert.match(out, /alt="Description"/);
  assert.match(out, /loading="lazy"/);
});

test('keeps self-closing image tags well-formed', () => {
  assert.equal(improve('<img src="a.png" />'), '<img loading="lazy" src="a.png" alt="Description" />');
});

test('treats empty alt (decorative image) as present', () => {
  assert.equal((improve('<img src="a.png" alt="">').match(/alt=/g) || []).length, 1);
});

test('adds defer only to external classic scripts', () => {
  assert.match(improve('<script src="app.js"></script>'), /<script src="app.js" defer>/);
  assert.equal(improve('<script>console.log(1)</script>'), '<script>console.log(1)</script>');
  assert.equal(
    improve('<script type="application/ld+json">{}</script>'),
    '<script type="application/ld+json">{}</script>'
  );
  assert.equal(improve('<script type="module" src="m.js"></script>'), '<script type="module" src="m.js"></script>');
  assert.equal(improve('<script async src="a.js"></script>'), '<script async src="a.js"></script>');
});

test('recognises existing charset, viewport and multi-line title', () => {
  const html = '<html lang="en"><head><meta charset="utf-8"><meta name=viewport content="width=device-width"><title>\n  Hi\n</title></head></html>';
  const result = applyPatchImprovements(html);
  assert.equal(result.improved, html);
  assert.equal(result.count, 0);
});

test('adds missing head tags with charset first', () => {
  const out = improve('<html><head></head><body></body></html>');
  assert.match(out, /<html lang="en">/);
  const charset = out.indexOf('charset');
  assert.ok(charset > -1 && charset < out.indexOf('viewport') && charset < out.indexOf('<title>'));
});

test('handles non-string input', () => {
  assert.deepEqual(applyPatchImprovements(undefined), { original: '', improved: '', improvements: [], count: 0 });
});
