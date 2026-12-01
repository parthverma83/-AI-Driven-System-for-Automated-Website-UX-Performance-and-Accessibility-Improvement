// Stores past audit results per URL + strategy so improvement can be tracked
// over time. Data is kept in memory and persisted to a JSON file.
// Only real (non-estimated) audits are recorded.

const fs = require('node:fs');
const path = require('node:path');

const MAX_ENTRIES_PER_KEY = 50;
const MAX_KEYS = 1000;

function createHistoryStore(filePath) {
  /** @type {Map<string, Array<{timestamp:number, score:number, metrics:object}>>} */
  let entries = new Map();
  let writing = Promise.resolve();

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (raw && typeof raw === 'object') entries = new Map(Object.entries(raw));
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`⚠️  Could not read history file (${err.message}); starting empty`);
  }

  const keyFor = (url, strategy) => `${strategy}:${url}`;

  // Writes are serialized, and go to a temp file first so a crash mid-write
  // cannot leave a truncated history file behind.
  function persist() {
    const snapshot = JSON.stringify(Object.fromEntries(entries));
    writing = writing
      .then(async () => {
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        const tmp = `${filePath}.${process.pid}.tmp`;
        await fs.promises.writeFile(tmp, snapshot);
        await fs.promises.rename(tmp, filePath);
      })
      .catch(err => console.error('History write error:', err.message));
    return writing;
  }

  function record(url, strategy, { score, metrics, source }, timestamp = Date.now()) {
    const key = keyFor(url, strategy);
    const list = entries.get(key) || [];
    list.push(source ? { timestamp, score, metrics, source } : { timestamp, score, metrics });
    if (list.length > MAX_ENTRIES_PER_KEY) list.splice(0, list.length - MAX_ENTRIES_PER_KEY);

    // Most recently updated keys go last; evict the stalest ones.
    entries.delete(key);
    entries.set(key, list);
    while (entries.size > MAX_KEYS) entries.delete(entries.keys().next().value);

    return persist();
  }

  function get(url, strategy) {
    return [...(entries.get(keyFor(url, strategy)) || [])];
  }

  return { record, get, flush: () => writing };
}

module.exports = { createHistoryStore };
