const path = require('node:path');
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { rateLimit } = require('express-rate-limit');
require('dotenv').config();

const { applyPatchImprovements } = require('./lib/htmlPatcher');
const {
  parsePublicHttpUrl,
  assertPublicHostname,
  fetchPublicPage,
  fetchPublicText,
  UserError,
} = require('./lib/urlSafety');
const { runLocalLighthouse } = require('./lib/localLighthouse');
const { staticAudit } = require('./lib/staticAudit');
const { createHistoryStore } = require('./lib/historyStore');

// OpenAI API configuration
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';

const MAX_HTML_BYTES = 1024 * 1024; // 1MB
const PAGESPEED_TIMEOUT_MS = 60 * 1000;

const STRATEGIES = new Set(['mobile', 'desktop']);

// Which audit engine(s) to use, in order. Each engine falls back to the next
// one if it fails; the last one's error is returned to the user.
//   auto (default)   pagespeed,local,static  if PAGESPEED_API_KEY is set,
//                    otherwise local,static
//   a list           e.g. "pagespeed,static" (good for small cloud servers
//                    where a local browser is too slow)
//   a single engine  e.g. "static": that engine only, no fallback
const ENGINE_LABELS = {
  pagespeed: 'PageSpeed Insights',
  local: 'local Lighthouse',
  static: 'HTML quick scan',
};

function parseEngines(value) {
  const v = String(value || 'auto').toLowerCase().trim();
  if (v === 'auto') return null; // resolved per request: depends on the API key
  const list = v.split(',').map(s => s.trim()).filter(Boolean);
  const valid = list.length > 0 && list.every(e => e in ENGINE_LABELS) && new Set(list).size === list.length;
  if (!valid) {
    throw new Error(`AUDIT_ENGINE must be "auto" or a comma-separated list of: ${Object.keys(ENGINE_LABELS).join(', ')}`);
  }
  return list;
}

const CONFIGURED_ENGINES = parseEngines(process.env.AUDIT_ENGINE);

function engineOrder() {
  if (CONFIGURED_ENGINES) return CONFIGURED_ENGINES;
  return process.env.PAGESPEED_API_KEY ? ['pagespeed', 'local', 'static'] : ['local', 'static'];
}

const history = createHistoryStore(
  process.env.HISTORY_FILE || path.join(__dirname, 'data', 'history.json')
);

const app = express();

// Behind a hosting load balancer (Render, Railway, …) every request arrives
// from the balancer's address. TRUST_PROXY (number of proxy hops, usually 1)
// makes Express use the visitor's real IP, so rate limits are per visitor.
if (process.env.TRUST_PROXY) {
  const hops = process.env.TRUST_PROXY;
  app.set('trust proxy', /^\d+$/.test(hops) ? Number(hops) : hops);
}

// CORS: the frontend is served by this same server, so cross-origin access is
// off unless explicitly allowed (comma-separated list in ALLOWED_ORIGINS).
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : false }));

// Allow pasted HTML up to the 1MB limit (plus JSON overhead).
app.use(express.json({ limit: '1.5mb' }));

// Serve only the frontend files, not the whole project directory.
const ROOT = __dirname;
app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(ROOT, 'index.html')));
app.get('/main.js', (req, res) => res.sendFile(path.join(ROOT, 'main.js')));
app.use('/src', express.static(path.join(ROOT, 'src')));

// Rate limits protect the PageSpeed / OpenAI quotas from being drained.
const analyzeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.ANALYZE_RATE_LIMIT) || 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many analysis requests. Please wait a minute and try again.' },
});
const improveLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.IMPROVE_RATE_LIMIT) || 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute and try again.' },
});

const historyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute and try again.' },
});

// 🚀 Bounded cache (oldest entries evicted first) to avoid repeat PageSpeed calls
const CACHE_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const CACHE_MAX_ENTRIES = 200;
const resultCache = new Map();

function cacheGet(key) {
  const entry = resultCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp >= CACHE_DURATION_MS) {
    resultCache.delete(key);
    return null;
  }
  // Re-insert to mark as most recently used
  resultCache.delete(key);
  resultCache.set(key, entry);
  return entry.data;
}

function cacheSet(key, data) {
  resultCache.set(key, { data, timestamp: Date.now() });
  while (resultCache.size > CACHE_MAX_ENTRIES) {
    resultCache.delete(resultCache.keys().next().value);
  }
}

function parseStrategy(value) {
  if (value === undefined || value === null || value === '') return 'mobile';
  if (!STRATEGIES.has(value)) throw new UserError('strategy must be "mobile" or "desktop"');
  return value;
}

app.post('/analyze', analyzeLimiter, async (req, res) => {
  let url;
  let strategy;
  try {
    url = parsePublicHttpUrl(req.body?.url).href;
    strategy = parseStrategy(req.body?.strategy);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  const cacheKey = `${strategy}:${url}`;

  try {
    const cached = cacheGet(cacheKey);
    if (cached) {
      console.log('✅ Cache HIT for:', url);
      return res.json(cached);
    }
    console.log('🔄 Cache MISS for:', url);

    // Step 1–2: Run the audit and extract metrics + issues
    const { source, metrics, issues, vitals } = await runAudit(url, strategy);
    // The quick scan's performance score is inferred from markup, not measured.
    const estimated = source === 'static';

    // Calculate overall score as weighted average
    metrics.overall = Math.round(
      metrics.performance * 0.4 +
      metrics.accessibility * 0.25 +
      metrics.seo * 0.2 +
      metrics.bestPractices * 0.15
    );

    // Step 3: Generate recommendations
    const recommendations = await generateRecommendations(issues, metrics);

    const result = {
      url,
      strategy,
      source,
      auditedAt: new Date().toISOString(),
      score: metrics.overall,
      metrics,
      vitals,
      issues,
      recommendations,
      estimated,
    };

    // Only Lighthouse measurements are cached and tracked over time, so the
    // history never mixes them with quick-scan estimates.
    if (!estimated) {
      cacheSet(cacheKey, result);
      history.record(url, strategy, result);
    }

    res.json(result);
  } catch (error) {
    console.error('Analysis error:', error.message);
    if (error instanceof UserError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error.name === 'TimeoutError') {
      return res.status(504).json({ error: 'The analysis took too long. Please try again.' });
    }
    if (error.name === 'BusyError') {
      return res.status(503).json({ error: error.message });
    }
    res.status(502).json({
      error: 'Could not analyze this website. Make sure it is public and reachable, then try again.',
    });
  }
});

// Get Lighthouse data from Google PageSpeed Insights API
async function getLighthouseData(url, strategy = 'mobile') {
  const params = new URLSearchParams({ url, strategy });
  for (const category of ['performance', 'accessibility', 'best-practices', 'seo']) {
    params.append('category', category);
  }
  if (process.env.PAGESPEED_API_KEY) params.set('key', process.env.PAGESPEED_API_KEY);

  const response = await fetch(
    `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params}`,
    { signal: AbortSignal.timeout(PAGESPEED_TIMEOUT_MS) }
  );

  if (response.status === 429) throw new Error('RATE_LIMIT_EXCEEDED');
  if (!response.ok) throw new Error(`PageSpeed API error: ${response.status}`);

  return await response.json();
}

// Run the configured audit engine(s). Returns
// { source: 'pagespeed' | 'lighthouse-local' | 'static', metrics, issues, vitals }
async function runAudit(url, strategy) {
  const order = engineOrder();
  for (let i = 0; i < order.length; i++) {
    try {
      return await ENGINE_RUNNERS[order[i]](url, strategy);
    } catch (error) {
      // Problems with the URL itself (bad host, HTTP error page) won't be
      // fixed by another engine, so report them straight away.
      if (error instanceof UserError || i === order.length - 1) throw error;
      console.warn(`⚠️  ${ENGINE_LABELS[order[i]]} failed (${error.message}); trying ${ENGINE_LABELS[order[i + 1]]}`);
    }
  }
  throw new Error('No audit engine configured');
}

const ENGINE_RUNNERS = {
  async pagespeed(url, strategy) {
    return { source: 'pagespeed', ...extractMetrics(await getLighthouseData(url, strategy)) };
  },

  async local(url, strategy) {
    // The browser does its own DNS lookups, so check the host up front
    // (its traffic also goes through the egress proxy).
    await assertPublicHostname(new URL(url).hostname);
    const lhr = await runLocalLighthouse(url, strategy);
    return { source: 'lighthouse-local', ...extractMetrics({ lighthouseResult: lhr }) };
  },

  static: staticEngine,
};

async function staticEngine(url) {
  const page = await fetchPublicPage(url, {
    maxBytes: 5 * MAX_HTML_BYTES,
    timeoutMs: 15000,
    headers: { 'User-Agent': 'AI-UX-Auditor/1.0', Accept: 'text/html,application/xhtml+xml' },
  });
  if (page.contentType && !/html|xml/i.test(page.contentType)) {
    throw new UserError(`That URL is not an HTML page (${page.contentType.split(';')[0]})`);
  }
  const { metrics, issues } = staticAudit(page);
  return { source: 'static', metrics, issues, vitals: [] };
}

// Lab metrics shown in the report, in display order.
const VITALS = [
  { audit: 'largest-contentful-paint', id: 'LCP', label: 'Largest Contentful Paint' },
  { audit: 'first-contentful-paint', id: 'FCP', label: 'First Contentful Paint' },
  { audit: 'total-blocking-time', id: 'TBT', label: 'Total Blocking Time' },
  { audit: 'cumulative-layout-shift', id: 'CLS', label: 'Cumulative Layout Shift' },
  { audit: 'speed-index', id: 'SI', label: 'Speed Index' },
];

// Extract category scores, lab metrics and notable issues from Lighthouse data
function extractMetrics(data) {
  const lighthouseResult = data?.lighthouseResult;
  if (!lighthouseResult) {
    throw new Error('Invalid Lighthouse response');
  }

  const categories = lighthouseResult.categories || {};
  const pct = category => (typeof category?.score === 'number' ? Math.round(category.score * 100) : 0);

  const metrics = {
    performance: pct(categories.performance),
    accessibility: pct(categories.accessibility),
    seo: pct(categories.seo),
    bestPractices: pct(categories['best-practices']),
    overall: 0,
  };

  // Lighthouse gives score: null for audits that are not applicable or manual,
  // so only numeric scores count as failures.
  const audits = lighthouseResult.audits || {};
  const failing = (id, threshold = 0.9) =>
    typeof audits[id]?.score === 'number' && audits[id].score < threshold;

  const issues = [];

  // Performance
  if (failing('largest-contentful-paint')) issues.push('Slow Largest Contentful Paint (LCP)');
  if (failing('total-blocking-time')) issues.push('High Total Blocking Time (slow to respond to input)');
  if (failing('cumulative-layout-shift')) issues.push('Layout Shift Issues (CLS)');
  if (failing('speed-index')) issues.push('Slow Speed Index');

  // Accessibility
  if (failing('color-contrast')) issues.push('Poor Color Contrast');
  if (failing('image-alt')) issues.push('Missing Image Alt Text');
  if (['button-name', 'link-name', 'label'].some(id => failing(id))) {
    issues.push('Missing accessible names on buttons, links or form fields (ARIA labels)');
  }

  // SEO
  if (failing('meta-description')) issues.push('Missing meta description');

  // Best practices
  if (failing('is-on-https', 1)) issues.push('Not Using HTTPS');
  if (failing('viewport', 1)) issues.push('Missing Viewport Meta Tag');

  // If no specific issues found, add metric-specific ones
  if (issues.length === 0) {
    if (metrics.performance < 70) issues.push('Performance Optimization Needed');
    if (metrics.accessibility < 70) issues.push('Accessibility Improvement Needed');
    if (metrics.seo < 70) issues.push('SEO Enhancement Required');
  }

  const vitals = VITALS
    .filter(v => audits[v.audit])
    .map(v => ({
      id: v.id,
      label: v.label,
      value: audits[v.audit].displayValue || '—',
      score: typeof audits[v.audit].score === 'number' ? audits[v.audit].score : null,
    }));

  return { metrics, issues, vitals };
}

// Rule-based recommendations, optionally rewritten by OpenAI when a key is set
async function generateRecommendations(issues, metrics) {
  const smartRecs = generateSmartRecommendations(issues, metrics);

  if (!OPENAI_API_KEY) {
    return smartRecs;
  }

  // refineIssueWithGPT never rejects; it falls back to the original issue.
  return Promise.all(smartRecs.map(issue => refineIssueWithGPT(issue)));
}

async function refineIssueWithGPT(issue) {
  const prompt = `You are a senior frontend developer reviewing a website.

Rewrite this issue so it sounds like a real engineer wrote it.

Make it:
- direct
- specific
- human
- not robotic

Do NOT:
- use phrases like "consider", "it is recommended"
- repeat information
- sound like AI

INPUT:
Title: ${issue.title}
Description: ${issue.description}
Code: ${issue.codeSnippet}

OUTPUT FORMAT:
Return ONLY a JSON object (no markdown, no explanation):
{
  "title": "rewritten title",
  "description": "rewritten description",
  "codeSnippet": "improved code if needed"
}`;

  try {
    const response = await axios.post(
      OPENAI_API_URL,
      {
        model: OPENAI_MODEL,
        messages: [
          {
            role: 'system',
            content: 'You are a helpful senior frontend developer. Always respond with valid JSON only.',
          },
          { role: 'user', content: prompt },
        ],
        temperature: 0.4,
        max_tokens: 300,
      },
      {
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );

    const text = response.data.choices[0].message.content.trim();
    const cleanedText = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    const jsonMatch = cleanedText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return issue;

    const parsed = JSON.parse(jsonMatch[0]);
    const str = (value, fallback) => (typeof value === 'string' && value.trim() ? value : fallback);
    return {
      ...issue,
      title: str(parsed.title, issue.title),
      description: str(parsed.description, issue.description),
      codeSnippet: str(parsed.codeSnippet, issue.codeSnippet),
    };
  } catch (error) {
    console.error('GPT refinement error:', error.message);
    return issue;
  }
}

// Recommendation rules. Each rule fires when any issue text matches it, so
// every reported problem gets a fix, whatever the category scores are.
const RECOMMENDATION_RULES = [
  {
    match: /LCP/,
    title: 'Optimize hero images for faster LCP',
    description: 'Serve the hero image as WebP/AVIF and preload it. Do not lazy-load the LCP image itself.',
    codeSnippet: `<link rel="preload" as="image" href="hero.webp">\n<img src="hero.webp" fetchpriority="high" alt="Hero image">`,
    estimatedImpact: 15,
    category: 'performance',
  },
  {
    match: /Blocking/,
    title: 'Defer non-critical JavaScript',
    description: 'Scripts without defer/async block rendering and delay interaction. Defer anything not needed for first paint.',
    codeSnippet: `<script src="app.js" defer></script>`,
    estimatedImpact: 12,
    category: 'performance',
  },
  {
    match: /Layout Shift/,
    title: 'Fix layout shifts with explicit dimensions',
    description: 'Add width and height attributes so the browser reserves space before images load',
    codeSnippet: `<img src="image.jpg" width="800" height="600" alt="Image">`,
    estimatedImpact: 10,
    category: 'performance',
  },
  {
    match: /lazy-loaded/,
    title: 'Lazy-load offscreen images',
    description: 'Images below the fold should not compete with critical content',
    codeSnippet: `<img src="gallery-4.jpg" loading="lazy" width="400" height="300" alt="…">`,
    estimatedImpact: 6,
    category: 'performance',
  },
  {
    match: /Large HTML document|Many (stylesheets|external scripts)/,
    title: 'Reduce page weight and request count',
    description: 'Bundle and minify CSS/JS, remove unused code, and enable Brotli/gzip compression',
    codeSnippet: `<!-- Add to .htaccess -->\n<IfModule mod_deflate.c>\n  AddOutputFilterByType DEFLATE text/html text/css application/javascript\n</IfModule>`,
    estimatedImpact: 8,
    category: 'performance',
  },
  {
    match: /Contrast/,
    title: 'Improve color contrast ratios',
    description: 'Ensure text meets WCAG AA standards (4.5:1 ratio)',
    codeSnippet: `<p style="color: #1a1a1a; background: #ffffff;">High contrast text</p>`,
    estimatedImpact: 20,
    category: 'accessibility',
  },
  {
    match: /Alt Text/,
    title: 'Add descriptive alt text to images',
    description: 'Describe what each image shows; use alt="" for purely decorative images',
    codeSnippet: `<img src="photo.jpg" alt="A cat playing with a ball of yarn">`,
    estimatedImpact: 15,
    category: 'accessibility',
  },
  {
    match: /ARIA|accessible (names|text)/,
    title: 'Give buttons, links and form fields accessible names',
    description: 'Icon-only controls and unlabelled inputs are announced as just "button" or "edit text" by screen readers',
    codeSnippet: `<button aria-label="Close menu">×</button>\n<label for="email">Email</label>\n<input id="email" type="email">`,
    estimatedImpact: 10,
    category: 'accessibility',
  },
  {
    match: /language attribute/,
    title: 'Declare the page language',
    description: 'Screen readers use it to pick the right pronunciation',
    codeSnippet: `<html lang="en">`,
    estimatedImpact: 5,
    category: 'accessibility',
  },
  {
    match: /Heading levels skip/,
    title: 'Use headings in order',
    description: 'Screen reader users navigate by headings; skipped levels make the outline confusing',
    codeSnippet: `<h1>Page title</h1>\n<h2>Section</h2>\n<h3>Subsection</h3>`,
    estimatedImpact: 4,
    category: 'accessibility',
  },
  {
    match: /disables zooming/,
    title: 'Allow users to zoom',
    description: 'Remove user-scalable=no and low maximum-scale values from the viewport tag',
    codeSnippet: `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    estimatedImpact: 8,
    category: 'accessibility',
  },
  {
    match: /meta description/,
    title: 'Add a meta description',
    description: 'Write a unique, compelling summary for each page; search engines often show it as the snippet',
    codeSnippet: `<meta name="description" content="Brief page summary here">`,
    estimatedImpact: 10,
    category: 'seo',
  },
  {
    match: /Missing <title>/,
    title: 'Add a descriptive page title',
    description: 'The title is the headline in search results and browser tabs',
    codeSnippet: `<title>Product name – what it does | Brand</title>`,
    estimatedImpact: 12,
    category: 'seo',
  },
  {
    match: /noindex/,
    title: 'Allow search engines to index the page',
    description: 'Remove noindex unless this page should stay out of search results',
    codeSnippet: `<meta name="robots" content="index, follow">`,
    estimatedImpact: 20,
    category: 'seo',
  },
  {
    match: /non-descriptive/,
    title: 'Use descriptive link text',
    description: 'Link text should say where it goes; "click here" means nothing out of context',
    codeSnippet: `<a href="/pricing">See pricing plans</a>`,
    estimatedImpact: 4,
    category: 'seo',
  },
  {
    match: /Viewport Meta Tag/,
    title: 'Add responsive viewport meta tag',
    description: 'Without it, mobile browsers render the page at desktop width',
    codeSnippet: `<meta name="viewport" content="width=device-width, initial-scale=1.0">`,
    estimatedImpact: 10,
    category: 'seo',
  },
  {
    match: /HTTPS/,
    title: 'Enforce HTTPS everywhere',
    description: 'Redirect all HTTP traffic to HTTPS',
    codeSnippet: `<!-- Add to .htaccess -->\nRewriteEngine On\nRewriteCond %{HTTPS} off\nRewriteRule ^(.*)$ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]`,
    estimatedImpact: 10,
    category: 'bestPractices',
  },
  {
    match: /Mixed content/,
    title: 'Load every resource over HTTPS',
    description: 'Browsers block or warn about http:// resources on https:// pages',
    codeSnippet: `<img src="https://cdn.example.com/photo.jpg" alt="…">`,
    estimatedImpact: 8,
    category: 'bestPractices',
  },
  {
    match: /DOCTYPE/,
    title: 'Add a doctype',
    description: 'Without it the page renders in quirks mode, with inconsistent layout across browsers',
    codeSnippet: `<!DOCTYPE html>`,
    estimatedImpact: 5,
    category: 'bestPractices',
  },
  {
    match: /charset/,
    title: 'Declare the character encoding',
    description: 'Put it first in <head> so text never renders garbled',
    codeSnippet: `<meta charset="UTF-8">`,
    estimatedImpact: 4,
    category: 'bestPractices',
  },
  {
    match: /Deprecated HTML/,
    title: 'Replace deprecated HTML elements',
    description: 'Use CSS for presentation instead of <font>, <center> and similar tags',
    codeSnippet: `<p style="text-align: center;">Centered text</p>`,
    estimatedImpact: 3,
    category: 'bestPractices',
  },
];

// Generic advice for low scores that no specific issue explains.
const GENERIC_RECOMMENDATIONS = {
  performance: {
    title: 'Enable compression and a CDN',
    description: 'Use Brotli compression and serve static assets from a CDN',
    codeSnippet: `<!-- Add to .htaccess -->\n<IfModule mod_deflate.c>\n  AddOutputFilterByType DEFLATE text/plain text/html\n</IfModule>`,
    estimatedImpact: 8,
  },
  accessibility: {
    title: 'Ensure keyboard accessibility',
    description: 'Make all interactive elements focusable and operable with a keyboard',
    codeSnippet: `<button type="button">Use real buttons for actions</button>`,
    estimatedImpact: 5,
  },
  seo: {
    title: 'Implement structured data',
    description: 'Add Schema.org markup for better search visibility',
    codeSnippet: `<script type="application/ld+json">{"@context": "https://schema.org", "@type": "WebPage"}</script>`,
    estimatedImpact: 6,
  },
  bestPractices: {
    title: 'Check the browser console for errors',
    description: 'Console errors and deprecated APIs lower the Best Practices score',
    codeSnippet: `// Open DevTools → Console and fix reported errors`,
    estimatedImpact: 4,
  },
};
const GENERIC_THRESHOLDS = { performance: 70, accessibility: 80, seo: 80, bestPractices: 85 };

function generateSmartRecommendations(issues, metrics) {
  const recommendations = [];
  for (const { match, ...rec } of RECOMMENDATION_RULES) {
    if (issues.some(issue => match.test(issue))) recommendations.push(rec);
  }
  for (const [category, threshold] of Object.entries(GENERIC_THRESHOLDS)) {
    const covered = recommendations.some(r => r.category === category);
    if (!covered && metrics[category] < threshold) {
      recommendations.push({ ...GENERIC_RECOMMENDATIONS[category], category });
    }
  }
  return recommendations.sort((a, b) => b.estimatedImpact - a.estimatedImpact).slice(0, 6);
}

// Past audits for a URL, oldest first
app.get('/history', historyLimiter, (req, res) => {
  try {
    const url = parsePublicHttpUrl(req.query.url).href;
    const strategy = parseStrategy(req.query.strategy);
    res.json({ url, strategy, entries: history.get(url, strategy) });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

// Patch suggestion endpoint — accepts pasted HTML or a public URL to fetch
app.post('/improve-html', improveLimiter, async (req, res) => {
  try {
    const { html, url } = req.body || {};

    let originalHtml;
    if (typeof html === 'string' && html) {
      originalHtml = html;
    } else if (typeof url === 'string' && url) {
      originalHtml = await fetchPublicText(url, {
        maxBytes: MAX_HTML_BYTES,
        headers: { 'User-Agent': 'AI-UX-Auditor/1.0' },
      });
    } else {
      return res.status(400).json({ error: 'Either "html" (string) or "url" (valid http URL) is required' });
    }

    if (Buffer.byteLength(originalHtml) > MAX_HTML_BYTES) {
      return res.status(400).json({ error: 'HTML too large (max 1MB)' });
    }

    res.json(applyPatchImprovements(originalHtml));
  } catch (error) {
    console.error('HTML patch error:', error.message);
    if (error instanceof UserError) {
      return res.status(error.status).json({ error: error.message });
    }
    if (error.name === 'TimeoutError') {
      return res.status(504).json({ error: 'Timed out fetching the page' });
    }
    res.status(502).json({ error: 'Failed to fetch or process the page' });
  }
});

// Unknown API routes and errors return JSON, never stack traces.
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request too large (max 1MB of HTML)' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

if (require.main === module) {
  const PORT = process.env.PORT || 8000;
  app.listen(PORT, () => {
    console.log(`🚀 AI UX Auditor running on http://localhost:${PORT}`);
    console.log(`💡 AI Mode: ${OPENAI_API_KEY ? `OpenAI (${OPENAI_MODEL})` : 'Smart Recommendations (no API key)'}`);
    const order = engineOrder();
    console.log(`🔍 Audit engine: ${order.map(e => ENGINE_LABELS[e]).join(' → ')}`);
    if (order.includes('pagespeed') && !process.env.PAGESPEED_API_KEY) {
      console.log('   (no PAGESPEED_API_KEY: Google rejects most keyless requests, so expect fallbacks)');
    }
    if (!OPENAI_API_KEY || !process.env.PAGESPEED_API_KEY) {
      console.log('🔧 Optional: Set OPENAI_API_KEY and PAGESPEED_API_KEY in .env for enhanced features');
    }
  });
}

module.exports = { app, extractMetrics, generateSmartRecommendations, parseEngines, history };
