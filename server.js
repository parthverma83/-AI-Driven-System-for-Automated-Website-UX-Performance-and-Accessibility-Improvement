const path = require('node:path');
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { rateLimit } = require('express-rate-limit');
require('dotenv').config();

const { applyPatchImprovements } = require('./lib/htmlPatcher');
const { parsePublicHttpUrl, fetchPublicText, UserError } = require('./lib/urlSafety');
const { createHistoryStore } = require('./lib/historyStore');

// OpenAI API configuration
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';
const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';

const MAX_HTML_BYTES = 1024 * 1024; // 1MB
const PAGESPEED_TIMEOUT_MS = 60 * 1000;

const STRATEGIES = new Set(['mobile', 'desktop']);

const history = createHistoryStore(
  process.env.HISTORY_FILE || path.join(__dirname, 'data', 'history.json')
);

const app = express();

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

    let lighthouseData = null;
    let metrics;
    let issues;
    let vitals = [];
    let estimated = false;

    try {
      // Step 1: Get Lighthouse data from PageSpeed Insights
      lighthouseData = await getLighthouseData(url, strategy);

      // Step 2: Extract metrics and issues
      ({ metrics, issues, vitals } = extractMetrics(lighthouseData));
    } catch (error) {
      if (error.message !== 'RATE_LIMIT_EXCEEDED') throw error;

      // PageSpeed is rate limited: fall back to clearly-labelled estimates.
      // These are NOT measurements, so they are flagged and never cached.
      console.log('⚠️  PageSpeed API rate limited, using estimated data');
      estimated = true;
      metrics = {
        performance: Math.floor(Math.random() * 30) + 50,
        accessibility: Math.floor(Math.random() * 20) + 75,
        seo: Math.floor(Math.random() * 25) + 70,
        bestPractices: Math.floor(Math.random() * 20) + 75,
        overall: 0,
      };
      issues = [
        'Live analysis unavailable: PageSpeed Insights rate limit reached',
        'Scores shown are estimates, not measurements of this site',
      ];
    }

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
      auditedAt: new Date().toISOString(),
      score: metrics.overall,
      metrics,
      vitals,
      issues,
      recommendations,
      estimated,
    };

    // Estimates are not measurements: never cache them or add them to history.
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

// Smart recommendations based on metrics
function generateSmartRecommendations(issues, metrics) {
  const recommendations = [];

  // Performance recommendations (prioritized by impact)
  if (metrics.performance < 70) {
    if (issues.some(i => i.includes('LCP'))) {
      recommendations.push({
        title: 'Optimize hero images for faster LCP',
        description: 'Serve the hero image as WebP/AVIF and preload it. Do not lazy-load the LCP image itself.',
        codeSnippet: `<link rel="preload" as="image" href="hero.webp">\n<img src="hero.webp" fetchpriority="high" alt="Hero image">`,
        estimatedImpact: 15,
        category: 'performance',
      });
    }
    if (issues.some(i => i.includes('Layout Shift'))) {
      recommendations.push({
        title: 'Fix layout shifts with explicit dimensions',
        description: 'Add width and height attributes to prevent Cumulative Layout Shift',
        codeSnippet: `<img src="image.jpg" width="800" height="600" alt="Image">`,
        estimatedImpact: 10,
        category: 'performance',
      });
    }
    if (issues.some(i => i.includes('Blocking'))) {
      recommendations.push({
        title: 'Defer non-critical JavaScript',
        description: 'Long main-thread tasks delay interaction. Defer scripts that are not needed for first render.',
        codeSnippet: `<script src="app.js" defer></script>`,
        estimatedImpact: 12,
        category: 'performance',
      });
    }
    if (recommendations.length === 0) {
      recommendations.push({
        title: 'Enable compression and CDN',
        description: 'Use Brotli compression and serve assets from a CDN',
        codeSnippet: `<!-- Add to .htaccess -->\n<IfModule mod_deflate.c>\n  AddOutputFilterByType DEFLATE text/plain\n  AddOutputFilterByType DEFLATE text/html\n</IfModule>`,
        estimatedImpact: 8,
        category: 'performance',
      });
    }
  }

  // Accessibility recommendations
  if (metrics.accessibility < 80) {
    if (issues.some(i => i.includes('Contrast'))) {
      recommendations.push({
        title: 'Improve color contrast ratios',
        description: 'Ensure text meets WCAG AA standards (4.5:1 ratio)',
        codeSnippet: `<p style="color: #000000; background: #ffffff;">High contrast text</p>`,
        estimatedImpact: 20,
        category: 'accessibility',
      });
    }
    if (issues.some(i => i.includes('Alt Text'))) {
      recommendations.push({
        title: 'Add descriptive alt text to images',
        description: 'Provide meaningful alternatives for screen readers',
        codeSnippet: `<img src="photo.jpg" alt="A cat playing with a ball of yarn">`,
        estimatedImpact: 15,
        category: 'accessibility',
      });
    }
    if (issues.some(i => i.includes('ARIA'))) {
      recommendations.push({
        title: 'Add ARIA labels for better navigation',
        description: 'Give icon-only buttons, links and form fields an accessible name',
        codeSnippet: `<button aria-label="Close menu">×</button>`,
        estimatedImpact: 10,
        category: 'accessibility',
      });
    }
    if (recommendations.filter(r => r.category === 'accessibility').length === 0) {
      recommendations.push({
        title: 'Ensure keyboard accessibility',
        description: 'Make all interactive elements focusable and operable',
        codeSnippet: `<button type="button">Use real buttons for actions</button>`,
        estimatedImpact: 5,
        category: 'accessibility',
      });
    }
  }

  // SEO recommendations
  if (metrics.seo < 80) {
    recommendations.push({
      title: 'Add meta descriptions',
      description: 'Create unique, compelling descriptions for each page',
      codeSnippet: `<meta name="description" content="Brief page summary here">`,
      estimatedImpact: 10,
      category: 'seo',
    });
    recommendations.push({
      title: 'Implement structured data',
      description: 'Add Schema.org markup for better search visibility',
      codeSnippet: `<script type="application/ld+json">{"@context": "https://schema.org", "@type": "WebPage"}</script>`,
      estimatedImpact: 8,
      category: 'seo',
    });
  }

  // Best Practices
  if (metrics.bestPractices < 85) {
    if (issues.some(i => i.includes('HTTPS'))) {
      recommendations.push({
        title: 'Enforce HTTPS everywhere',
        description: 'Redirect all HTTP traffic to HTTPS',
        codeSnippet: `<!-- Add to .htaccess -->\nRewriteEngine On\nRewriteCond %{HTTPS} off\nRewriteRule ^(.*)$ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]`,
        estimatedImpact: 5,
        category: 'bestPractices',
      });
    } else {
      recommendations.push({
        title: 'Add responsive viewport meta tag',
        description: 'Ensure proper mobile rendering',
        codeSnippet: `<meta name="viewport" content="width=device-width, initial-scale=1.0">`,
        estimatedImpact: 3,
        category: 'bestPractices',
      });
    }
  }

  return recommendations.slice(0, 5);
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
    if (!OPENAI_API_KEY || !process.env.PAGESPEED_API_KEY) {
      console.log('🔧 Optional: Set OPENAI_API_KEY and PAGESPEED_API_KEY in .env for enhanced features');
    }
  });
}

module.exports = { app, extractMetrics, history };
