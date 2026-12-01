const express = require('express');
const cors = require('cors');
const axios = require('axios');
require('dotenv').config();

// OpenAI API configuration
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';

const app = express();
app.use(cors());
app.use(express.json());

// Serve static files (HTML, CSS, JS)
app.use(express.static('.'));

// 🚀 CACHING TO PREVENT RATE LIMITS
const resultCache = new Map();
const CACHE_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours

app.post('/analyze', async (req, res) => {
  try {
    const { url } = req.body;

    if (!url) {
      return res.status(400).json({ error: 'URL is required' });
    }

    // 🚀 CHECK CACHE FIRST
    if (resultCache.has(url)) {
      const cached = resultCache.get(url);
      if (Date.now() - cached.timestamp < CACHE_DURATION_MS) {
        console.log('✅ Cache HIT for:', url);
        return res.json(cached.data);
      } else {
        resultCache.delete(url);
      }
    }

    console.log('🔄 Cache MISS for:', url);

    let lighthouseData, metrics, issues;

    try {
      // Step 1: Get Lighthouse data from PageSpeed Insights
      lighthouseData = await getLighthouseData(url);

      // Step 2: Extract metrics and issues
      const extracted = extractMetrics(lighthouseData);
      metrics = extracted.metrics;
      issues = extracted.issues;

    } catch (error) {
      if (error.message === 'RATE_LIMIT_EXCEEDED') {
        // Fallback to mock data when rate limited
        console.log('⚠️  PageSpeed API rate limited, using fallback data');
        metrics = {
          performance: Math.floor(Math.random() * 30) + 50,
          accessibility: Math.floor(Math.random() * 20) + 75,
          seo: Math.floor(Math.random() * 25) + 70,
          bestPractices: Math.floor(Math.random() * 20) + 75,
          overall: 0
        };
        issues = generateFallbackIssues(url);
        lighthouseData = null;
      } else {
        throw error;
      }
    }

    // Calculate overall score as weighted average
    metrics.overall = Math.round(
      metrics.performance * 0.4 +
      metrics.accessibility * 0.25 +
      metrics.seo * 0.2 +
      metrics.bestPractices * 0.15
    );

    // Step 3: Generate AI recommendations
    const recommendations = await generateAIRecommendations(url, issues, metrics, lighthouseData);

    // Step 4: Prepare result
    const result = {
      url,
      score: metrics.overall,
      metrics,
      issues,
      recommendations
    };

    // 🚀 STORE IN CACHE
    resultCache.set(url, {
      data: result,
      timestamp: Date.now()
    });

    // Step 5: Return results
    res.json(result);

  } catch (error) {
    console.error('Analysis error:', error);
    
    // Provide a fallback response even if analysis fails
    // This prevents crashes in the frontend
    const fallbackResult = {
      url: url || 'unknown',
      score: 50,
      metrics: {
        performance: 50,
        accessibility: 60,
        seo: 55,
        bestPractices: 60,
        overall: 55
      },
      issues: [
        'Unable to analyze this website. It may be blocked or unreachable.',
        'Try analyzing a public website instead.'
      ],
      recommendations: [
        {
          title: 'Check website accessibility',
          description: 'Ensure the website is publicly accessible and not behind authentication',
          codeSnippet: '// Check if the URL is publicly accessible',
          estimatedImpact: 0,
          category: 'general'
        }
      ]
    };

    res.status(500).json({
      error: error.message || 'Analysis failed',
      data: fallbackResult
    });
  }
});

// Get Lighthouse data from Google PageSpeed Insights API
async function getLighthouseData(url) {
  try {
    const apiKey = process.env.PAGESPEED_API_KEY || ''; // Optional: get a free key for higher limits
    const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=mobile&category=performance&category=accessibility&category=best-practices&category=seo${apiKey ? `&key=${apiKey}` : ''}`;

    const response = await fetch(apiUrl);

    if (!response.ok) {
      if (response.status === 429) {
        throw new Error('RATE_LIMIT_EXCEEDED');
      }
      throw new Error(`PageSpeed API error: ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    if (error.message === 'RATE_LIMIT_EXCEEDED') {
      throw new Error('RATE_LIMIT_EXCEEDED');
    }
    throw error;
  }
}

// Extract individual metrics and issues from Lighthouse data
function extractMetrics(data) {
  const lighthouseResult = data.lighthouseResult;

  if (!lighthouseResult) {
    throw new Error('Invalid Lighthouse response');
  }

  // Get all category scores (0-100)
  const metrics = {
    performance: Math.round(lighthouseResult.categories.performance.score * 100),
    accessibility: Math.round(lighthouseResult.categories.accessibility.score * 100),
    seo: Math.round(lighthouseResult.categories.seo.score * 100),
    bestPractices: Math.round(lighthouseResult.categories['best-practices'].score * 100),
    overall: 0
  };

  // Extract audit results
  const audits = lighthouseResult.audits;
  const issues = [];

  // Performance issues
  if (audits['largest-contentful-paint']?.score < 0.9) {
    issues.push('Slow Largest Contentful Paint (LCP)');
  }
  if (audits['first-input']?.score < 0.9) {
    issues.push('Slow First Input Delay');
  }
  if (audits['cumulative-layout-shift']?.score < 0.9) {
    issues.push('Layout Shift Issues');
  }
  if (audits['speed-index']?.score < 0.9) {
    issues.push('Slow Speed Index');
  }

  // Accessibility issues
  if (audits['color-contrast']?.score < 0.9) {
    issues.push('Poor Color Contrast');
  }
  if (audits['image-alt']?.score < 0.9) {
    issues.push('Missing Image Alt Text');
  }
  if (audits['aria-labels']?.score < 0.9) {
    issues.push('Missing ARIA Labels');
  }

  // Best practices
  if (audits['is-on-https']?.score < 1) {
    issues.push('Not Using HTTPS');
  }
  if (audits['viewport']?.score < 1) {
    issues.push('Missing Viewport Meta Tag');
  }

  // If no specific issues found, add metric-specific ones
  if (issues.length === 0) {
    if (metrics.performance < 70) issues.push('Performance Optimization Needed');
    if (metrics.accessibility < 70) issues.push('Accessibility Improvement Needed');
    if (metrics.seo < 70) issues.push('SEO Enhancement Required');
  }

  return { metrics, issues };
}

// Extract rich Lighthouse metrics for AI context
function extractLighthouseMetrics(data) {
  const lighthouseResult = data.lighthouseResult;
  const audits = lighthouseResult.audits;

  return {
    performance: Math.round(lighthouseResult.categories.performance.score * 100),
    accessibility: Math.round(lighthouseResult.categories.accessibility.score * 100),
    seo: Math.round(lighthouseResult.categories.seo.score * 100),
    bestPractices: Math.round(lighthouseResult.categories['best-practices'].score * 100),
    metrics: {
      LCP: audits['largest-contentful-paint']?.displayValue || 'N/A',
      CLS: audits['cumulative-layout-shift']?.displayValue || 'N/A',
      TBT: audits['total-blocking-time']?.displayValue || 'N/A',
      FID: audits['first-input']?.displayValue || 'N/A',
      FCP: audits['first-contentful-paint']?.displayValue || 'N/A'
    },
    issues: Object.values(audits)
      .filter(a => a.score !== undefined && a.score < 0.9)
      .slice(0, 8)
      .map(a => `${a.title} (${a.displayValue || 'needs attention'})`)
  };
}

// Generate fallback issues when API is rate limited
function generateFallbackIssues(url) {
  const issues = [
    'Performance metrics temporarily unavailable',
    'Real-time analysis rate limited',
    'Using estimated optimization opportunities'
  ];

  // Add some URL-specific issues for demo purposes
  if (url.includes('example.com')) {
    issues.push('Placeholder content detected');
  }

  return issues;
}

// Generate AI-powered recommendations using Ollama (offline LLM)
// Remove duplicate recommendations
function removeDuplicates(recommendations) {
  const seen = new Set();
  const deduplicated = [];
  
  for (const rec of recommendations) {
    // Create a key from first 50 chars (lowercase) to catch similar recs
    const key = rec.toLowerCase().slice(0, 50);
    
    if (!seen.has(key)) {
      seen.add(key);
      deduplicated.push(rec);
    }
  }
  
  return deduplicated;
}

// Humanize recommendations by removing AI jargon
function humanize(recommendations) {
  return recommendations.map(r => {
    const text = typeof r === 'string' ? r : (r?.title || '');
    return (text || '')
      .replace(/Users may experience/gi, '')
      .replace(/It is recommended to/gi, '')
      .replace(/Consider /gi, '')
      .replace(/Improve/gi, 'Fix')
      .replace(/to ensure/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }).filter(r => r && r.length > 5);
}

// Add priority tags to recommendations
function addPriority(recommendations) {
  const priorityMap = ['🔥 High Impact', '⚡ Medium', '💡 Low'];
  
  return recommendations.map((r, i) => {
    const priority = priorityMap[Math.min(i, priorityMap.length - 1)];
    return `${priority} — ${r}`;
  });
}

// Generate AI-powered recommendations using OpenAI GPT API
async function generateGPTRecommendations(url, issues, metrics, lighthouseData) {
  // Always try smart recommendations first (faster, works without API)
  const smartRecs = generateSmartRecommendations(issues, metrics);

  // If no OpenAI API key, return smart recommendations as-is
  if (!OPENAI_API_KEY) {
    console.log('⚠️  No OpenAI API key found, using smart recommendations only');
    return smartRecs;
  }

  // Refine each issue with GPT in parallel
  try {
    const refinedRecs = await Promise.all(
      smartRecs.map(issue => refineIssueWithGPT(issue))
    );
    return refinedRecs;
  } catch (error) {
    console.error('GPT refinement error:', error.message);
    return smartRecs; // Fallback to smart recommendations
  }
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
  "codeSnippet": "improved code if needed",
  "estimatedImpact": ${issue.estimatedImpact},
  "category": "${issue.category}"
}`;

  try {
    const response = await axios.post(
      OPENAI_API_URL,
      {
        model: 'gpt-3.5-turbo',
        messages: [
          {
            role: 'system',
            content: 'You are a helpful senior frontend developer. Always respond with valid JSON only.'
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.4,
        max_tokens: 300
      },
      {
        headers: {
          'Authorization': `Bearer ${OPENAI_API_KEY}`,
          'Content-Type': 'application/json'
        }
      }
    );

    const text = response.data.choices[0].message.content.trim();
    
    // Remove markdown code blocks if present
    const cleanedText = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    
    const jsonMatch = cleanedText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        ...issue,
        title: parsed.title || issue.title,
        description: parsed.description || issue.description,
        codeSnippet: parsed.codeSnippet || issue.codeSnippet,
        estimatedImpact: parsed.estimatedImpact || issue.estimatedImpact,
        category: parsed.category || issue.category
      };
    }
    return issue;
  } catch (error) {
    console.error('GPT refinement error:', error.message);
    // Fallback to original
    return issue;
  }
}

async function generateAIRecommendations(url, issues, metrics, lighthouseData) {
  return await generateGPTRecommendations(url, issues, metrics, lighthouseData);
}

// Helper to apply priority to smart recommendations
function defaultPrioritizedRecs(smartRecs) {
  // If already objects, return as is
  if (smartRecs.length > 0 && typeof smartRecs[0] === 'object') {
    return smartRecs;
  }
  // Legacy string handling
  let recs = removeDuplicates(smartRecs);
  recs = humanize(recs);
  recs = addPriority(recs);
  return recs;
}

// Smart recommendations based on metrics
function generateSmartRecommendations(issues, metrics) {
  const recommendations = [];

  // Performance recommendations (prioritized by impact)
  if (metrics.performance < 70) {
    if (issues.some(i => i.includes('LCP'))) {
      recommendations.push({
        title: 'Optimize hero images for faster LCP',
        description: 'Convert images to WebP and add lazy loading to reduce Largest Contentful Paint',
        codeSnippet: `<img src="hero.webp" loading="lazy" alt="Hero image">`,
        estimatedImpact: 15,
        category: 'performance'
      });
    }
    if (issues.some(i => i.includes('Layout Shift'))) {
      recommendations.push({
        title: 'Fix layout shifts with explicit dimensions',
        description: 'Add width and height attributes to prevent Cumulative Layout Shift',
        codeSnippet: `<img src="image.jpg" width="800" height="600" alt="Image">`,
        estimatedImpact: 10,
        category: 'performance'
      });
    }
    if (issues.some(i => i.includes('Input'))) {
      recommendations.push({
        title: 'Defer non-critical JavaScript',
        description: 'Move scripts to the end of body or add defer attribute',
        codeSnippet: `<script src="app.js" defer></script>`,
        estimatedImpact: 12,
        category: 'performance'
      });
    }
    if (recommendations.length === 0) {
      recommendations.push({
        title: 'Enable compression and CDN',
        description: 'Use Brotli compression and serve assets from a CDN',
        codeSnippet: `<!-- Add to .htaccess -->\n<IfModule mod_deflate.c>\n  AddOutputFilterByType DEFLATE text/plain\n  AddOutputFilterByType DEFLATE text/html\n</IfModule>`,
        estimatedImpact: 8,
        category: 'performance'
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
        category: 'accessibility'
      });
    }
    if (issues.some(i => i.includes('Alt Text'))) {
      recommendations.push({
        title: 'Add descriptive alt text to images',
        description: 'Provide meaningful alternatives for screen readers',
        codeSnippet: `<img src="photo.jpg" alt="A cat playing with a ball of yarn">`,
        estimatedImpact: 15,
        category: 'accessibility'
      });
    }
    if (issues.some(i => i.includes('ARIA'))) {
      recommendations.push({
        title: 'Add ARIA labels for better navigation',
        description: 'Enhance screen reader support with proper landmarks',
        codeSnippet: `<button aria-label="Close menu">×</button>`,
        estimatedImpact: 10,
        category: 'accessibility'
      });
    }
    if (recommendations.filter(r => r.category === 'accessibility').length === 0) {
      recommendations.push({
        title: 'Ensure keyboard accessibility',
        description: 'Make all interactive elements focusable and operable',
        codeSnippet: `<a href="#" tabindex="0">Focusable link</a>`,
        estimatedImpact: 5,
        category: 'accessibility'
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
      category: 'seo'
    });
    if (recommendations.filter(r => r.category === 'seo').length < 2) {
      recommendations.push({
        title: 'Implement structured data',
        description: 'Add Schema.org markup for better search visibility',
        codeSnippet: `<script type="application/ld+json">{"@context": "https://schema.org", "@type": "WebPage"}</script>`,
        estimatedImpact: 8,
        category: 'seo'
      });
    }
  }

  // Best Practices
  if (metrics.bestPractices < 85) {
    if (issues.some(i => i.includes('HTTPS'))) {
      recommendations.push({
        title: 'Enforce HTTPS everywhere',
        description: 'Redirect all HTTP traffic to HTTPS',
        codeSnippet: `<!-- Add to .htaccess -->\nRewriteEngine On\nRewriteCond %{HTTPS} off\nRewriteRule ^(.*)$ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]`,
        estimatedImpact: 5,
        category: 'bestPractices'
      });
    } else {
      recommendations.push({
        title: 'Add responsive viewport meta tag',
        description: 'Ensure proper mobile rendering',
        codeSnippet: `<meta name="viewport" content="width=device-width, initial-scale=1.0">`,
        estimatedImpact: 3,
        category: 'bestPractices'
      });
    }
  }

  return recommendations.slice(0, 5);
}

// Fallback recommendations when the LLM is not available
function generateBasicRecommendations(issues) {
  const recommendations = [];

  if (issues.some(issue => issue.toLowerCase().includes('image'))) {
    recommendations.push('Compress and optimize images using WebP format');
  }

  if (issues.some(issue => issue.toLowerCase().includes('contrast'))) {
    recommendations.push('Improve color contrast ratios to meet WCAG standards');
  }

  if (issues.some(issue => issue.toLowerCase().includes('load') || issue.toLowerCase().includes('performance'))) {
    recommendations.push('Enable gzip compression and use a CDN for faster loading');
  }

  if (issues.some(issue => issue.toLowerCase().includes('layout'))) {
    recommendations.push('Fix layout shifts by specifying image dimensions');
  }

  if (issues.some(issue => issue.toLowerCase().includes('https'))) {
    recommendations.push('Implement HTTPS for security and SEO benefits');
  }

  // Default recommendations
  if (recommendations.length === 0) {
    recommendations.push('Optimize images and enable browser caching');
    recommendations.push('Minify CSS and JavaScript files');
    recommendations.push('Use responsive design for mobile devices');
  }

  return recommendations.slice(0, 5);
}

// Fetch HTML of a live URL (used for patch suggestions)
async function fetchHtmlFromUrl(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'AI-UX-Auditor/1.0 (https://github.com)'
    }
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch HTML (${response.status})`);
  }

  return await response.text();
}

// Generate a lightweight set of improvements (patch-style) for an HTML document
function applyPatchImprovements(html) {
  // Guard against undefined or non-string HTML
  if (!html || typeof html !== 'string') {
    return { original: '', improved: '', improvements: [], count: 0 };
  }

  let improved = html;
  const improvements = [];

  // 1) Add lang attribute to <html>
  if (!improved.match(/<html[^>]*\slang=/i)) {
    improved = improved.replace(/<html([^>]*)>/i, (match, attrs) => {
      improvements.push('Add language attribute to <html> for accessibility');
      return `<html${attrs} lang="en">`;
    });
  }

  // 2) Add charset + viewport meta tags inside <head>
  const headOpen = improved.match(/<head[^>]*>/i);
  if (headOpen) {
    const headTag = headOpen[0];
    if (!improved.includes('charset="UTF-8"')) {
      improvements.push('Add <meta charset="UTF-8"> for consistent encoding');
      improved = improved.replace(headTag, `${headTag}\n  <meta charset="UTF-8" />`);
    }
    if (!improved.includes('name="viewport"')) {
      improvements.push('Add responsive viewport meta tag for mobile');
      improved = improved.replace(headTag, `${headTag}\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />`);
    }
  }

  // 3) Ensure <title> exists
  if (!improved.match(/<title>.*<\/title>/i)) {
    const headTag = improved.match(/<head[^>]*>/i);
    if (headTag) {
      improvements.push('Add <title> for SEO and accessibility');
      improved = improved.replace(headTag[0], `${headTag[0]}\n  <title>Document</title>`);
    }
  }

  // 4) Add default alt text to images missing it
  improved = improved.replace(/<img([^>]*?)(?<!alt=["'][^"']*["'])([^>]*)>/gi, (match, before, after) => {
    improvements.push('Add alt text to images for accessibility');
    return `<img${before}${after} alt="Description" />`;
  });

  // 5) Add loading="lazy" to images
  improved = improved.replace(/<img([^>]*?)>/gi, (match) => {
    if (!match.includes('loading=')) {
      improvements.push('Add loading="lazy" to image tags for performance');
      return match.replace(/<img/, '<img loading="lazy"');
    }
    return match;
  });

  // 6) Add defer to scripts (if not already present)
  improved = improved.replace(/<script([^>]*)>([\s\S]*?)<\/script>/gi, (match, attrs, content) => {
    if (!attrs.includes('defer') && !attrs.includes('async') && !attrs.includes('src=""')) {
      improvements.push('Add defer to <script> tags for better load performance');
      return `<script${attrs} defer>${content}</script>`;
    }
    return match;
  });

  const uniqueImprovements = [...new Set(improvements)];

  return {
    original: html,
    improved,
    improvements: uniqueImprovements,
    count: uniqueImprovements.length
  };
}

// Patch suggestion endpoint (URL-based) — returns original + improved HTML
app.post('/improve-html', async (req, res) => {
  try {
    const { html, url } = req.body;

    let originalHtml;

    if (html && typeof html === 'string') {
      // Direct HTML input (primary use case)
      originalHtml = html;
    } else if (url && typeof url === 'string' && url.startsWith('http')) {
      // Fallback to URL fetch
      originalHtml = await fetchHtmlFromUrl(url);
    } else {
      return res.status(400).json({ error: 'Either "html" (string) or "url" (valid http URL) is required' });
    }

    if (originalHtml.length > 1024 * 1024) { // 1MB limit
      return res.status(400).json({ error: 'HTML too large (max 1MB)' });
    }

    const result = applyPatchImprovements(originalHtml);

    res.json(result);
  } catch (error) {
    console.error('HTML patch error:', error);
    res.status(500).json({ error: 'Failed to generate patch: ' + error.message });
  }
});

const PORT = process.env.PORT || 8000;

app.listen(PORT, () => {
  console.log(`🚀 AI UX Auditor Backend running on http://localhost:${PORT}`);
  console.log(`💡 AI Mode: ${OPENAI_API_KEY ? 'OpenAI GPT-3.5' : 'Smart Recommendations (no API key)'}`);
  console.log('🔧 Optional: Set OPENAI_API_KEY and PAGESPEED_API_KEY in .env for enhanced features');
});
