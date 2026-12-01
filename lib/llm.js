// AI summary of an audit, written by a language model.
//
// Providers (AI_PROVIDER):
//   auto (default)  local Ollama if it is running, otherwise OpenAI if
//                   OPENAI_API_KEY is set, otherwise no AI summary
//   ollama | openai | none
//
// Only our own audit results (scores, metric values, issue titles) are sent
// to the model, never the audited page's content, so a page cannot inject
// instructions into the prompt.

const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
// Used in this order when OLLAMA_MODEL is not set; otherwise the first
// installed model is used.
const PREFERRED_OLLAMA_MODELS = ['llama3.2:3b', 'llama3.2', 'llama3.2:1b', 'llama3.1:8b', 'llama3:8b', 'llama3', 'mistral', 'phi3'];
const MAX_TEXT = 700;

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    topPriority: { type: 'string' },
  },
  required: ['summary', 'topPriority'],
};

const SYSTEM_PROMPT =
  'You are a senior web UX, performance and accessibility consultant. ' +
  'Explain audit results to a non-technical website owner in plain, specific language. ' +
  'Only use the facts given; do not invent problems. Respond with JSON only.';

function buildPrompt(audit) {
  const facts = {
    site: hostOf(audit.url),
    device: audit.strategy,
    measuredBy: audit.source,
    scores: audit.metrics,
    labMetrics: (audit.vitals || []).map(v => `${v.label}: ${v.value}`),
    issues: audit.issues,
    suggestedFixes: (audit.recommendations || []).map(r => r.title),
  };
  return (
    `Website audit results:\n${JSON.stringify(facts, null, 2)}\n\n` +
    'Return JSON with:\n' +
    '- "summary": at most 3 short sentences on what these results mean for the site\'s visitors ' +
    '(who is affected and how). Do not repeat score numbers or list metric names; the reader already sees them\n' +
    '- "topPriority": one sentence naming the single most important fix and why it matters\n' +
    'If there are no issues, say the site is in good shape.'
  );
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return String(url);
  }
}

// Validate and tidy the model's output; throws if unusable.
function parseOutput(text) {
  const match = String(text || '').match(/\{[\s\S]*\}/);
  if (!match) throw new Error('model did not return JSON');
  const data = JSON.parse(match[0]);
  const clean = value =>
    typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '';
  const summary = clean(data.summary);
  if (!summary) throw new Error('model returned an empty summary');
  return { summary, topPriority: clean(data.topPriority) };
}

async function fetchJson(fetchImpl, url, options, timeoutMs) {
  const res = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function createLlmClient({
  provider = process.env.AI_PROVIDER || 'auto',
  ollamaUrl = process.env.OLLAMA_URL || DEFAULT_OLLAMA_URL,
  ollamaModel = process.env.OLLAMA_MODEL || '',
  openaiKey = process.env.OPENAI_API_KEY || '',
  openaiModel = process.env.OPENAI_MODEL || 'gpt-4o-mini',
  timeoutMs = Number(process.env.AI_TIMEOUT_MS) || 120000,
  fetchImpl = fetch,
} = {}) {
  provider = String(provider).toLowerCase();
  if (!['auto', 'ollama', 'openai', 'none'].includes(provider)) {
    throw new Error('AI_PROVIDER must be one of: auto, ollama, openai, none');
  }
  const base = ollamaUrl.replace(/\/+$/, '');

  // Which Ollama model to use, or null if Ollama is not reachable.
  // Re-checked at most once a minute so starting Ollama later is picked up.
  let ollamaCheck = { at: 0, model: null };
  async function detectOllamaModel() {
    if (Date.now() - ollamaCheck.at < 60000) return ollamaCheck.model;
    let model = null;
    try {
      const tags = await fetchJson(fetchImpl, `${base}/api/tags`, {}, 2000);
      const installed = (tags.models || []).map(m => m.name);
      if (ollamaModel) {
        model = installed.some(n => n === ollamaModel || n === `${ollamaModel}:latest`) ? ollamaModel : null;
        if (!model) console.warn(`⚠️  OLLAMA_MODEL "${ollamaModel}" is not installed (run: ollama pull ${ollamaModel})`);
      } else {
        model = PREFERRED_OLLAMA_MODELS.find(p => installed.includes(p) || installed.includes(`${p}:latest`))
          || installed[0] || null;
      }
    } catch {
      model = null; // Ollama not running
    }
    ollamaCheck = { at: Date.now(), model };
    return model;
  }

  // Resolves to { provider, model } or null when no AI is available.
  async function resolve() {
    if (provider === 'none') return null;
    if (provider === 'ollama' || provider === 'auto') {
      const model = await detectOllamaModel();
      if (model) return { provider: 'ollama', model };
      if (provider === 'ollama') return null;
    }
    if ((provider === 'openai' || provider === 'auto') && openaiKey) {
      return { provider: 'openai', model: openaiModel };
    }
    return null;
  }

  async function summarize(audit, target) {
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildPrompt(audit) },
    ];

    if (target.provider === 'ollama') {
      const data = await fetchJson(fetchImpl, `${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: target.model,
          messages,
          stream: false,
          format: OUTPUT_SCHEMA,
          keep_alive: '15m',
          options: { temperature: 0.3, num_predict: 300 },
        }),
      }, timeoutMs);
      return parseOutput(data.message?.content);
    }

    const data = await fetchJson(fetchImpl, 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({
        model: target.model,
        messages,
        temperature: 0.3,
        max_tokens: 300,
        response_format: { type: 'json_object' },
      }),
    }, timeoutMs);
    return parseOutput(data.choices?.[0]?.message?.content);
  }

  return { resolve, summarize, describe: () => provider };
}

module.exports = { createLlmClient, buildPrompt, parseOutput };
