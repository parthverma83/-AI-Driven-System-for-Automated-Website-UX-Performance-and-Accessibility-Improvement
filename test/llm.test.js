const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createLlmClient, buildPrompt, parseOutput } = require('../lib/llm');
const { createAiJobs } = require('../lib/aiJobs');

const AUDIT = {
  url: 'https://shop.example/products?id=1',
  strategy: 'mobile',
  source: 'lighthouse-local',
  metrics: { performance: 62, accessibility: 88, seo: 90, bestPractices: 100, overall: 76 },
  vitals: [{ id: 'LCP', label: 'Largest Contentful Paint', value: '4.2 s', score: 0.3 }],
  issues: ['Slow Largest Contentful Paint (LCP)'],
  recommendations: [{ title: 'Optimize hero images for faster LCP' }],
};

// A stand-in for Ollama's HTTP API.
function fakeOllama({ models = ['llama3.2:3b'], reply, delayMs = 0 } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => (body += d));
    req.on('end', () => {
      requests.push({ path: req.url, body: body ? JSON.parse(body) : null });
      if (req.url === '/api/tags') {
        res.end(JSON.stringify({ models: models.map(name => ({ name })) }));
      } else if (req.url === '/api/chat') {
        setTimeout(() => res.end(JSON.stringify({ message: { content: reply } })), delayMs);
      } else {
        res.writeHead(404).end();
      }
    });
  });
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }),
      })
    )
  );
}

test('prompt contains the audit facts but only the hostname of the URL', () => {
  const prompt = buildPrompt(AUDIT);
  assert.match(prompt, /shop\.example/);
  assert.doesNotMatch(prompt, /products\?id=1/);
  assert.match(prompt, /Largest Contentful Paint: 4\.2 s/);
  assert.match(prompt, /Optimize hero images/);
});

test('parseOutput validates and tidies model output', () => {
  assert.deepEqual(parseOutput('Sure! {"summary": "  Good   site. ", "topPriority": "Fix LCP."}'), {
    summary: 'Good site.',
    topPriority: 'Fix LCP.',
  });
  assert.equal(parseOutput(`{"summary": "${'x'.repeat(2000)}", "topPriority": ""}`).summary.length, 700);
  assert.throws(() => parseOutput('no json here'), /JSON/);
  assert.throws(() => parseOutput('{"summary": "", "topPriority": "x"}'), /empty/);
});

test('auto mode picks a running Ollama and a preferred installed model', async () => {
  const ollama = await fakeOllama({ models: ['dolphin-llama3:latest', 'llama3.2:3b'] });
  try {
    const llm = createLlmClient({ provider: 'auto', ollamaUrl: ollama.url, openaiKey: '' });
    assert.deepEqual(await llm.resolve(), { provider: 'ollama', model: 'llama3.2:3b' });
  } finally {
    await ollama.close();
  }
});

test('falls back to the first installed model, or a configured one', async () => {
  const ollama = await fakeOllama({ models: ['dolphin-llama3:latest'] });
  try {
    assert.deepEqual(
      await createLlmClient({ ollamaUrl: ollama.url, openaiKey: '' }).resolve(),
      { provider: 'ollama', model: 'dolphin-llama3:latest' }
    );
    assert.deepEqual(
      await createLlmClient({ ollamaUrl: ollama.url, ollamaModel: 'dolphin-llama3', openaiKey: '' }).resolve(),
      { provider: 'ollama', model: 'dolphin-llama3' }
    );
    // configured model not installed → no AI rather than a surprise model
    assert.equal(
      await createLlmClient({ provider: 'ollama', ollamaUrl: ollama.url, ollamaModel: 'mistral' }).resolve(),
      null
    );
  } finally {
    await ollama.close();
  }
});

test('no Ollama and no OpenAI key means no AI', async () => {
  const llm = createLlmClient({ provider: 'auto', ollamaUrl: 'http://127.0.0.1:9', openaiKey: '' });
  assert.equal(await llm.resolve(), null);
  assert.equal(await createLlmClient({ provider: 'none' }).resolve(), null);
  assert.throws(() => createLlmClient({ provider: 'gpt' }), /AI_PROVIDER/);
});

test('summarize sends a structured-output request to Ollama', async () => {
  const ollama = await fakeOllama({ reply: '{"summary":"Mostly fine, but slow to load on phones.","topPriority":"Compress the hero image."}' });
  try {
    const llm = createLlmClient({ ollamaUrl: ollama.url, openaiKey: '' });
    const result = await llm.summarize(AUDIT, await llm.resolve());
    assert.deepEqual(result, { summary: 'Mostly fine, but slow to load on phones.', topPriority: 'Compress the hero image.' });

    const chat = ollama.requests.find(r => r.path === '/api/chat').body;
    assert.equal(chat.model, 'llama3.2:3b');
    assert.equal(chat.stream, false);
    assert.equal(chat.format.type, 'object');
    assert.equal(chat.messages[0].role, 'system');
  } finally {
    await ollama.close();
  }
});

test('AI jobs run in the background and report done or failed', async () => {
  const ollama = await fakeOllama({ reply: '{"summary":"Looks good.","topPriority":"Nothing urgent."}', delayMs: 50 });
  try {
    const jobs = createAiJobs(createLlmClient({ ollamaUrl: ollama.url, openaiKey: '' }));
    let settled;
    const pending = await jobs.start(AUDIT, v => (settled = v));
    assert.equal(pending.status, 'pending');
    assert.equal(jobs.get(pending.jobId).status, 'pending');

    await jobs.idle();
    assert.deepEqual(jobs.get(pending.jobId), {
      status: 'done', jobId: pending.jobId, provider: 'ollama', model: 'llama3.2:3b',
      summary: 'Looks good.', topPriority: 'Nothing urgent.',
    });
    assert.equal(settled.status, 'done');
    assert.equal(jobs.get('no-such-job'), null);
  } finally {
    await ollama.close();
  }

  const broken = await fakeOllama({ reply: 'not json at all' });
  try {
    const jobs = createAiJobs(createLlmClient({ ollamaUrl: broken.url, openaiKey: '' }));
    const job = await jobs.start(AUDIT);
    await jobs.idle();
    assert.equal(jobs.get(job.jobId).status, 'failed');
  } finally {
    await broken.close();
  }

  const none = createAiJobs(createLlmClient({ provider: 'none' }));
  assert.equal(await none.start(AUDIT), null, 'no provider, no job');
});
