const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHistoryStore } = require('../lib/historyStore');

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ux-history-')), 'nested', 'history.json');

test('persists to disk and reloads', async () => {
  const file = tmpFile();
  const store = createHistoryStore(file);
  await store.record('https://a.example/', 'mobile', { score: 50, metrics: {} }, 1);
  await store.record('https://a.example/', 'mobile', { score: 60, metrics: {} }, 2);

  const reloaded = createHistoryStore(file);
  assert.deepEqual(reloaded.get('https://a.example/', 'mobile').map(e => e.score), [50, 60]);
  assert.deepEqual(reloaded.get('https://a.example/', 'desktop'), []);
});

test('keeps only the most recent 50 audits per URL', async () => {
  const store = createHistoryStore(tmpFile());
  for (let i = 0; i < 55; i++) store.record('https://b.example/', 'mobile', { score: i, metrics: {} }, i);
  await store.flush();
  const entries = store.get('https://b.example/', 'mobile');
  assert.equal(entries.length, 50);
  assert.equal(entries[0].score, 5);
  assert.equal(entries[49].score, 54);
});

test('starts empty when the file is corrupt', () => {
  const file = tmpFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{not json');
  const store = createHistoryStore(file);
  assert.deepEqual(store.get('https://c.example/', 'mobile'), []);
});
