/* =========================================
   features/home/homeView.js
   Home view rendering functions.
   Renders the initial home UI and the
   audit results report view.
   ========================================= */

import { CONFIG } from '../../core/config.js';
import { escapeHtml } from '../../core/escape.js';

/* ─────────────────────────────────────────
   renderHome(app)
   Renders the initial home view into #app.
   Includes header, hero, and input card.
   ───────────────────────────────────────── */
export function renderHome(app) {
  app.innerHTML = `
    <!-- Header -->
    <section class="header">
      <div class="container">
        <div class="header__inner">
          <div class="logo">
            <svg class="logo__icon" viewBox="0 0 28 28" width="28" height="28">
              <rect width="28" height="28" rx="8" fill="#6366f1"/>
              <path d="M8 14c0-3.314 2.686-6 6-6s6 2.686 6 6" stroke="white" stroke-width="2" stroke-linecap="round"/>
              <circle cx="14" cy="18" r="2.5" fill="white"/>
            </svg>
            <span>${CONFIG.APP_NAME}</span>
          </div>
          <div class="badge badge--accent">v${CONFIG.APP_VERSION}</div>
        </div>
      </div>
    </section>

    <!-- Main page -->
    <section class="page">
      <section class="hero">
        <div class="container">
          <h1>Website Performance & UX Inspector</h1>
          <p>Inspect any website for performance, accessibility, and UX issues like Chrome DevTools.</p>
        </div>
      </section>

      <section class="input-region">
        <div class="container">
          <div class="input-card">
            <div class="input-card__inner">
              <div class="input-wrapper">
                <div class="input-icon">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
                  </svg>
                </div>
                <input class="url-input" id="url-input" type="url" placeholder="${CONFIG.COPY.PLACEHOLDER}" />
              </div>
              <button class="btn-primary" id="analyze-btn">
                <span class="btn__text">${CONFIG.COPY.BTN_IDLE}</span>
                <div class="btn__spinner" id="btn-spinner"></div>
              </button>
            </div>
            <p class="input-hint">${CONFIG.COPY.HINT}</p>
            <fieldset class="strategy-toggle">
              <legend class="strategy-toggle__legend">Device</legend>
              <label class="strategy-toggle__option">
                <input type="radio" name="strategy" value="mobile" checked />
                <span>Mobile</span>
              </label>
              <label class="strategy-toggle__option">
                <input type="radio" name="strategy" value="desktop" />
                <span>Desktop</span>
              </label>
            </fieldset>
          </div>
        </div>
      </section>
    </section>
  `;
}

/* ─────────────────────────────────────────
   renderReport(app, result)
   Renders the audit results report view.
   Replaces the home view with score ring,
   issues list, recommendations, and PDF
   download button.
   ───────────────────────────────────────── */
export function renderReport(app, result) {
  const { score, issues, recommendations, metrics } = result;
  const vitals = Array.isArray(result.vitals) ? result.vitals : [];
  const strategyLabel = result.strategy === 'desktop' ? 'Desktop' : 'Mobile';

  // Use metrics if available, otherwise calculate from score
  const perf = metrics?.performance || score;
  const access = metrics?.accessibility || score;
  const seo = metrics?.seo || score;
  const best = metrics?.bestPractices || score;

  // Determine grade and color based on overall score
  let grade, color;
  if (score >= 90) {
    grade = 'Excellent';
    color = '#22c55e';
  } else if (score >= 70) {
    grade = 'Good';
    color = '#f59e0b';
  } else {
    grade = 'Needs Work';
    color = '#ef4444';
  }

  app.innerHTML = `
    <!-- Header -->
    <section class="header">
      <div class="container">
        <div class="header__inner">
          <div class="logo">
            <svg class="logo__icon" viewBox="0 0 28 28" width="28" height="28">
              <rect width="28" height="28" rx="8" fill="#6366f1"/>
              <path d="M8 14c0-3.314 2.686-6 6-6s6 2.686 6 6" stroke="white" stroke-width="2" stroke-linecap="round"/>
              <circle cx="14" cy="18" r="2.5" fill="white"/>
            </svg>
            <span>AI UX Auditor</span>
          </div>
          <div class="badge badge--accent">Audit complete · ${strategyLabel}</div>
        </div>
      </div>
    </section>

    <!-- Results page -->
    <section class="page">
      <section class="results-region" data-url="${escapeHtml(result.url)}">
        <div class="container">
          ${renderSourceNotice(result)}
          <!-- Metrics Grid -->
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 16px; margin-bottom: 32px;">
            <details class="metric-card">
              <summary class="metric-summary">
                <div class="metric-header">
                  <div class="metric-label">Performance</div>
                  <div class="metric-score" style="color: ${perf >= 70 ? '#22c55e' : perf >= 50 ? '#f59e0b' : '#ef4444'};">${perf}</div>
                </div>
              </summary>
              <div class="metric-details">
                <p>Lighthouse performance score measures how well your site loads and renders.</p>
                <p><strong>Key metrics:</strong> LCP, TBT, CLS</p>
              </div>
            </details>
            <details class="metric-card">
              <summary class="metric-summary">
                <div class="metric-header">
                  <div class="metric-label">Accessibility</div>
                  <div class="metric-score" style="color: ${access >= 70 ? '#22c55e' : access >= 50 ? '#f59e0b' : '#ef4444'};">${access}</div>
                </div>
              </summary>
              <div class="metric-details">
                <p>Ensures your site is usable by people with disabilities.</p>
                <p><strong>Checks:</strong> Color contrast, alt text, keyboard navigation</p>
              </div>
            </details>
            <details class="metric-card">
              <summary class="metric-summary">
                <div class="metric-header">
                  <div class="metric-label">SEO</div>
                  <div class="metric-score" style="color: ${seo >= 70 ? '#22c55e' : seo >= 50 ? '#f59e0b' : '#ef4444'};">${seo}</div>
                </div>
              </summary>
              <div class="metric-details">
                <p>Optimizes your site for search engine visibility.</p>
                <p><strong>Factors:</strong> Meta tags, structured data, mobile-friendliness</p>
              </div>
            </details>
            <details class="metric-card">
              <summary class="metric-summary">
                <div class="metric-header">
                  <div class="metric-label">Best Practices</div>
                  <div class="metric-score" style="color: ${best >= 70 ? '#22c55e' : best >= 50 ? '#f59e0b' : '#ef4444'};">${best}</div>
                </div>
              </summary>
              <div class="metric-details">
                <p>Follows modern web development best practices.</p>
                <p><strong>Includes:</strong> HTTPS, viewport, security headers</p>
              </div>
            </details>
          </div>

          ${vitals.length ? renderVitals(vitals, strategyLabel) : ''}

          <!-- Overall Score -->
          <div style="text-align: center; margin-bottom: 32px;">
            <div style="display: inline-block; padding: 24px; text-align: center; border: 3px solid ${color}; border-radius: 12px;">
              <div class="score-ring__number" style="font-size: 48px; font-weight: bold; color: ${color};">${score}</div>
              <div class="score-ring__grade" style="font-size: 16px; color: var(--color-text-muted); margin-top: 4px;">${grade}</div>
            </div>
          </div>

          <!-- AI summary (filled in as the background job finishes) -->
          <div id="ai-summary" class="ai-summary" aria-live="polite">${aiSummaryInner(result.ai)}</div>

          <!-- Audit history (filled in after render) -->
          <div id="history-section" class="history" aria-live="polite"></div>

          <!-- Issues and recommendations -->
          <div class="results-grid">
            <div></div>
            <div class="results-content">
              <div class="issues-section">
                <div class="section-meta">
                  <h2>Audit Issues</h2>
                  <span class="badge badge--accent">${issues.length}</span>
                </div>
                <ul class="issues-list">
                  ${issues.map(issue => `<li class="issue-item"><span class="issue-icon">⚠️</span><span>${escapeHtml(issue)}</span></li>`).join('')}
                </ul>
              </div>

              <div class="recommendations-section">
                <div class="section-meta">
                  <h2>Actionable Fixes</h2>
                  <span class="badge badge--accent">${recommendations.length}</span>
                </div>

                <!-- Tabs: Issues / Patches -->
                <div class="tab-bar">
                  <button class="tab-btn tab-btn--active" data-tab="issues">Issues</button>
                  <button class="tab-btn" data-tab="fixes">Patches</button>
                </div>

                <div class="tab-content" id="tab-issues">
                  <ul class="recs-list">
                    ${recommendations.map((rec, index) => {
                      const priority = ['🔥 High Impact', '⚡ Medium', '💡 Low'][Math.min(index, 2)];
                      return `
                        <li class="rec-item rec-item--detailed">
                          <div class="rec-header">
                            <h4 class="rec-header__title">${escapeHtml(rec.title)}</h4>
                            <div class="rec-header__meta">
                              <span class="rec-header__impact">+${Number(rec.estimatedImpact) || 0} pts</span>
                              <span class="rec-header__category">${escapeHtml(rec.category)}</span>
                            </div>
                          </div>
                          <p class="rec-description">${escapeHtml(rec.description)}</p>
                          <div class="rec-actions">
                            <button class="btn-copy" data-code="${encodeURIComponent(rec.codeSnippet)}">Copy Code</button>
                            <button class="btn-apply" data-code="${encodeURIComponent(rec.codeSnippet)}" data-title="${escapeHtml(rec.title)}">Apply Fix</button>
                          </div>
                          <div class="rec-code">
                            <div class="rec-code__header">
                              <span>Code Snippet</span>
                              <span>${escapeHtml(rec.category)}</span>
                            </div>
                            <div class="rec-code__content">
                              <code>${escapeHtml(rec.codeSnippet)}</code>
                            </div>
                          </div>
                        </li>
                      `;
                    }).join('')}
                  </ul>
                </div>

                <div class="tab-content" id="tab-fixes" style="display: none;">
                  <div class="fixes-actions" style="display:flex; align-items:center; gap:10px; margin-bottom:16px;">
                    <button id="generate-fix-btn" class="btn-secondary">Generate Fixes</button>
                    <div class="btn__spinner" id="fix-spinner" style="opacity: 0;"></div>
                    <span id="fix-status" style="color: var(--color-text-muted); font-size: 12px;"></span>
                  </div>

                  <div id="diff-view" style="min-height: 360px;">
                    <div style="color: var(--color-text-muted);">Click "Generate Fixes" to see a GitHub-style diff of recommended code patches.</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Download button -->
          <div class="download-section">
            <button class="btn-primary" id="download-btn">
              <span class="btn__text">Download Report</span>
              <div class="btn__spinner" id="download-spinner"></div>
            </button>
          </div>
        </div>
      </section>

      <!-- Footer -->
      <footer class="footer">
        <div class="container">
          <p>Built with AI · Powered by your imagination</p>
        </div>
      </footer>
    </section>
  `;
}
/* ─────────────────────────────────────────
   renderSourceNotice(result)
   Explains where the numbers came from when
   it is not Google PageSpeed Insights.
   ───────────────────────────────────────── */
function renderSourceNotice(result) {
  if (result.source === 'static') {
    return `
      <div class="source-notice source-notice--warn" role="status">
        <strong>Quick scan.</strong> Lighthouse was not used for this audit, so these scores come from checks of the page's HTML.
        Accessibility, SEO and best-practice issues are real findings; the performance score is
        <em>estimated from page structure</em>, not measured. Results are not saved to history.
      </div>`;
  }
  if (result.source === 'lighthouse-local') {
    return `
      <div class="source-notice" role="status">
        Measured with Lighthouse running on this server. Performance scores depend on the machine's speed,
        so compare results from the same machine.
      </div>`;
  }
  return '';
}

/* ─────────────────────────────────────────
   renderVitals(vitals, strategyLabel)
   Lab metric tiles (LCP, FCP, TBT, CLS, SI)
   coloured by Lighthouse's own rating.
   ───────────────────────────────────────── */
function renderVitals(vitals, strategyLabel) {
  const rating = score =>
    score === null || score === undefined ? 'na' : score >= 0.9 ? 'good' : score >= 0.5 ? 'average' : 'poor';
  const ratingText = { good: 'Good', average: 'Needs improvement', poor: 'Poor', na: 'Not rated' };

  return `
    <div class="vitals">
      <h2 class="vitals__title">Lab metrics <span class="vitals__strategy">${escapeHtml(strategyLabel)}</span></h2>
      <div class="vitals__grid">
        ${vitals.map(v => {
          const r = rating(v.score);
          return `
            <div class="vital vital--${r}" title="${escapeHtml(v.label)}: ${ratingText[r]}">
              <div class="vital__id">${escapeHtml(v.id)}</div>
              <div class="vital__value">${escapeHtml(v.value)}</div>
              <div class="vital__label">${escapeHtml(v.label)}</div>
              <div class="vital__rating">${ratingText[r]}</div>
            </div>`;
        }).join('')}
      </div>
    </div>
  `;
}

/* ─────────────────────────────────────────
   renderHistory(container, entries)
   Shows how the overall score changed across
   past audits of the same URL + device.
   entries: [{ timestamp, score, metrics }], oldest first
   ───────────────────────────────────────── */
export function renderHistory(container, entries) {
  if (!container) return;
  if (!entries.length) {
    container.innerHTML = '';
    return;
  }

  const fmt = ts => new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  if (entries.length === 1) {
    container.innerHTML = `
      <h2 class="history__title">History</h2>
      <p class="history__empty">This is the first recorded audit of this URL. Run it again after making changes to track progress.</p>
    `;
    return;
  }

  const latest = entries[entries.length - 1];
  const previous = entries[entries.length - 2];
  const delta = latest.score - previous.score;
  const deltaClass = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const deltaText = delta > 0 ? `+${delta}` : String(delta);

  // Sparkline of overall scores on a fixed 0–100 scale
  const W = 600, H = 120, PAD = 12;
  const x = i => PAD + (i * (W - 2 * PAD)) / (entries.length - 1);
  const y = v => H - PAD - (Math.max(0, Math.min(100, v)) / 100) * (H - 2 * PAD);
  const points = entries.map((e, i) => `${x(i).toFixed(1)},${y(e.score).toFixed(1)}`).join(' ');

  const recent = entries.slice(-5).reverse();
  const cell = v => (Number.isFinite(v) ? v : '—');

  container.innerHTML = `
    <h2 class="history__title">History</h2>
    <p class="history__summary">
      <span class="history__delta history__delta--${deltaClass}">${deltaText}</span>
      since the previous audit on ${escapeHtml(fmt(previous.timestamp))} · ${entries.length} audits recorded
    </p>
    <svg class="history__chart" viewBox="0 0 ${W} ${H}" role="img"
         aria-label="Overall score over ${entries.length} audits, from ${entries[0].score} to ${latest.score}">
      <line x1="${PAD}" x2="${W - PAD}" y1="${y(90)}" y2="${y(90)}" class="history__guide" />
      <line x1="${PAD}" x2="${W - PAD}" y1="${y(70)}" y2="${y(70)}" class="history__guide" />
      <polyline points="${points}" class="history__line" />
      ${entries.map((e, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(e.score).toFixed(1)}" r="3.5" class="history__point"><title>${escapeHtml(fmt(e.timestamp))}: ${e.score}</title></circle>`).join('')}
    </svg>
    <table class="history__table">
      <thead>
        <tr><th scope="col">Date</th><th scope="col">Overall</th><th scope="col">Perf</th><th scope="col">A11y</th><th scope="col">SEO</th><th scope="col">Best Pr.</th></tr>
      </thead>
      <tbody>
        ${recent.map(e => `
          <tr>
            <td>${escapeHtml(fmt(e.timestamp))}</td>
            <td><strong>${cell(e.score)}</strong></td>
            <td>${cell(e.metrics?.performance)}</td>
            <td>${cell(e.metrics?.accessibility)}</td>
            <td>${cell(e.metrics?.seo)}</td>
            <td>${cell(e.metrics?.bestPractices)}</td>
          </tr>`).join('')}
      </tbody>
    </table>
  `;
}

/* ─────────────────────────────────────────
   AI summary card
   ───────────────────────────────────────── */
function aiSummaryInner(ai) {
  if (!ai) return '';
  const by = ai.provider === 'ollama'
    ? `Local model · ${escapeHtml(ai.model)}`
    : `${escapeHtml(ai.provider)} · ${escapeHtml(ai.model)}`;
  const header = `
    <div class="ai-summary__header">
      <h2 class="ai-summary__title">AI summary</h2>
      <span class="ai-summary__by">${by}</span>
    </div>`;

  if (ai.status === 'pending') {
    return `${header}
      <p class="ai-summary__pending"><span class="ai-summary__spinner" aria-hidden="true"></span>
        Writing a plain-language summary… local models can take up to a minute.</p>`;
  }
  if (ai.status === 'failed') {
    return `${header}
      <p class="ai-summary__failed">${escapeHtml(ai.error || 'AI summary could not be generated.')}
        The scores, issues and fixes above are unaffected.</p>`;
  }
  return `${header}
    <p class="ai-summary__text">${escapeHtml(ai.summary)}</p>
    ${ai.topPriority ? `<p class="ai-summary__priority"><strong>Top priority:</strong> ${escapeHtml(ai.topPriority)}</p>` : ''}
    <p class="ai-summary__note">Generated by AI from the audit results above. Check before acting on it.</p>`;
}

export function renderAiSummary(container, ai) {
  if (!container) return;
  container.innerHTML = aiSummaryInner(ai);
}
