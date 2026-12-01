const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePublicHttpUrl, isPrivateAddress, safeLookup, fetchPublicText } = require('../lib/urlSafety');

test('accepts public http(s) URLs', () => {
  assert.equal(parsePublicHttpUrl('https://example.com').href, 'https://example.com/');
  assert.equal(parsePublicHttpUrl('  http://example.com/a?b=1 ').href, 'http://example.com/a?b=1');
});

test('rejects non-URLs and other protocols', () => {
  for (const bad of ['not a url', '', 'file:///etc/passwd', 'ftp://example.com', 'javascript:alert(1)', 42, undefined]) {
    assert.throws(() => parsePublicHttpUrl(bad), { name: 'UserError' }, String(bad));
  }
});

test('rejects local and private hosts', () => {
  for (const bad of [
    'http://localhost:8000/server.js',
    'http://foo.localhost',
    'http://127.0.0.1',
    'http://10.1.2.3',
    'http://192.168.0.1',
    'http://172.20.0.1',
    'http://169.254.169.254/latest/meta-data',
    'http://0.0.0.0',
    'http://[::1]',
    'http://[::ffff:127.0.0.1]',
    'http://[fd00::1]',
    'http://2130706433', // 127.0.0.1 as a decimal integer
    'http://user:pass@example.com',
  ]) {
    assert.throws(() => parsePublicHttpUrl(bad), { name: 'UserError' }, bad);
  }
});

test('classifies addresses', () => {
  assert.equal(isPrivateAddress('8.8.8.8'), false);
  assert.equal(isPrivateAddress('2606:4700::1111'), false);
  assert.equal(isPrivateAddress('127.0.0.1'), true);
  assert.equal(isPrivateAddress('::ffff:7f00:1'), true);
  assert.equal(isPrivateAddress('fe80::1'), true);
});

test('fetchPublicText refuses private targets before connecting', async () => {
  await assert.rejects(fetchPublicText('http://127.0.0.1:1/'), { name: 'UserError' });
});

test('safeLookup refuses hostnames that resolve to private addresses (DNS rebinding)', async () => {
  // "localhost" resolves to a loopback address; this is the check made at connect time.
  for (const all of [false, true]) {
    const err = await new Promise(resolve => safeLookup('localhost', { all }, e => resolve(e)));
    assert.equal(err?.name, 'UserError');
  }
});
