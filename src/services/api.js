/* =========================================
   services/api.js
   All backend communication lives here.
   Handles real fetch calls to /analyze,
   request timeouts, response validation,
   and falls back to mock when configured.
   ========================================= */

import { CONFIG }    from '../core/config.js';
import { fetchMock } from './mockData.js';

/* ─────────────────────────────────────────
   analyzeUrl(url)
   Main public function.
   Routes to mock or real fetch depending
   on CONFIG.API.USE_MOCK.

   Returns a validated audit result object:
   {
     score:           number,
     issues:          string[],
     recommendations: string[],
   }

   Throws a descriptive Error on failure.
   ───────────────────────────────────────── */
export async function analyzeUrl(url, strategy = 'mobile') {
  if (CONFIG.API.USE_MOCK) {
    return fetchMock(url);
  }
  return _fetchReal(url, strategy);
}

/* ─────────────────────────────────────────
   fetchHistory(url, strategy)
   Returns past audits for a URL, oldest first:
   [{ timestamp, score, metrics }]
   Resolves to [] if history is unavailable.
   ───────────────────────────────────────── */
export async function fetchHistory(url, strategy = 'mobile') {
  if (CONFIG.API.USE_MOCK) return [];
  try {
    const params = new URLSearchParams({ url, strategy });
    const response = await fetch(`${CONFIG.API_BASE_URL}/history?${params}`);
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data?.entries)
      ? data.entries.filter(e => Number.isFinite(e?.timestamp) && Number.isFinite(e?.score))
      : [];
  } catch {
    return [];
  }
}

/* ─────────────────────────────────────────
   _fetchReal(url)
   Sends a POST request to the backend.
   Applies a timeout, validates the response
   shape, and normalises the data.
   ───────────────────────────────────────── */
async function _fetchReal(url, strategy) {
  const controller = new AbortController();
  const timeoutId  = setTimeout(
    () => controller.abort(),
    CONFIG.API.TIMEOUT_MS
  );

  let response;

  try {
    response = await fetch(CONFIG.API.ENDPOINT, {
      method:  CONFIG.API.METHOD,
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ url, strategy }),
      signal:  controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Request timed out. Please try again.');
    }
    throw new Error('Network error. Please check your connection.');
  } finally {
    clearTimeout(timeoutId);
  }

  // HTTP-level error
  if (!response.ok) {
    let message = `Server error (${response.status}).`;
    let fallbackData = null;
    try {
      const body = await response.json();
      if (body?.error) message = body.error;
      // If server provides fallback data despite error, use it
      if (body?.data) fallbackData = body.data;
    } catch {
      // ignore JSON parse failure on error responses
    }
    
    // If we have fallback data from the server, validate and return it
    if (fallbackData) {
      try {
        return _validateResponse(fallbackData);
      } catch {
        // If fallback validation fails, throw original error
      }
    }
    
    throw new Error(message);
  }

  // Parse JSON
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('Invalid response from server. Please try again.');
  }

  // Validate and normalise shape
  return _validateResponse(data);
}

/* ─────────────────────────────────────────
   _validateResponse(data)
   Ensures the response has the expected
   shape and coerces types where safe.
   Handles both legacy string and new object
   recommendation formats.
   Throws if the response is unusable.
   ───────────────────────────────────────── */
function _validateResponse(data) {
  if (!data || typeof data !== 'object') {
    throw new Error('Unexpected response format from server.');
  }

  const score = Number(data.score);
  if (isNaN(score) || score < 0 || score > 100) {
    throw new Error('Invalid score received from server.');
  }

  const issues = Array.isArray(data.issues)
    ? data.issues.filter(i => typeof i === 'string')
    : [];

  // Handle both legacy string recommendations and new object recommendations
  let recommendations = [];
  if (Array.isArray(data.recommendations)) {
    recommendations = data.recommendations.map(r => {
      if (typeof r === 'string') {
        // Legacy format: convert string to object
        return {
          title: r,
          description: r,
          codeSnippet: '',
          estimatedImpact: 5,
          category: 'general'
        };
      } else if (r && typeof r === 'object') {
        // New format: ensure all required fields exist
        return {
          title: r.title || 'Unknown Issue',
          description: r.description || 'No description',
          codeSnippet: r.codeSnippet || '',
          estimatedImpact: Number(r.estimatedImpact) || 5,
          category: r.category || 'general'
        };
      }
      return null;
    }).filter(r => r !== null);
  }

  return {
    score:           Math.round(score),
    metrics:         data.metrics || {},
    issues,
    recommendations,
    url:             data.url || 'unknown',
    estimated:       data.estimated === true,
    source:          ['pagespeed', 'lighthouse-local', 'static'].includes(data.source) ? data.source : 'pagespeed',
    strategy:        data.strategy === 'desktop' ? 'desktop' : 'mobile',
    auditedAt:       typeof data.auditedAt === 'string' ? data.auditedAt : null,
    ai:              _validateAi(data.ai),
    vitals:          Array.isArray(data.vitals)
      ? data.vitals.filter(v => v && typeof v.id === 'string' && typeof v.value === 'string')
      : [],
  };
}

/* ─────────────────────────────────────────
   AI summary (generated in the background)
   ───────────────────────────────────────── */
function _validateAi(ai) {
  if (!ai || typeof ai !== 'object') return null;
  if (!['pending', 'done', 'failed'].includes(ai.status)) return null;
  const str = v => (typeof v === 'string' ? v : '');
  return {
    status:      ai.status,
    jobId:       str(ai.jobId),
    provider:    str(ai.provider),
    model:       str(ai.model),
    summary:     str(ai.summary),
    topPriority: str(ai.topPriority),
    error:       str(ai.error),
  };
}

/* ─────────────────────────────────────────
   fetchAiSummary(jobId)
   Current state of a background AI summary job.
   Resolves to a validated ai object, or a
   "failed" one if the job can't be read.
   ───────────────────────────────────────── */
export async function fetchAiSummary(jobId) {
  try {
    const response = await fetch(`${CONFIG.API_BASE_URL}/ai-summary/${encodeURIComponent(jobId)}`);
    if (response.status === 404) {
      return { status: 'failed', error: 'The AI summary expired. Run the audit again.' };
    }
    if (!response.ok) return null; // transient (e.g. rate limit): keep polling
    return _validateAi(await response.json());
  } catch {
    return null;
  }
}
