/* =========================================
   features/htmlImprover/improverView.js
   HTML Improver view rendering functions.
   Shows input area, diff viewer, and
   preview side-by-side comparison.
   ========================================= */

import { CONFIG } from '../../core/config.js';
import { escapeHtml as escapeText } from '../../core/escape.js';

/* ─────────────────────────────────────────
   renderImproverHome(app)
   Renders the HTML improver home view
   with input section and feature intro.
   ───────────────────────────────────────── */
export function renderImproverHome(app) {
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
          <div class="badge badge--accent">HTML Improver</div>
        </div>
      </div>
    </section>

    <!-- Main page -->
    <section class="page">
      <section class="hero">
        <div class="container">
          <h1>HTML Improvement Engine</h1>
          <p>Paste your HTML code and get AI-powered suggestions with visual diff comparison.</p>
        </div>
      </section>

      <section class="input-region">
        <div class="container">
          <div class="input-card">
            <div class="input-card__inner">
              <div style="margin-bottom: 16px;">
                <label style="display: block; font-size: 14px; color: var(--color-text-muted); margin-bottom: 8px; font-weight: 600;">HTML Code</label>
                <textarea 
                  id="html-input" 
                  placeholder="Paste your HTML code here..."
                  style="
                    width: 100%;
                    height: 200px;
                    padding: 12px;
                    border: 1px solid var(--color-card-border);
                    border-radius: 6px;
                    font-family: 'Courier New', monospace;
                    font-size: 13px;
                    background: var(--color-card);
                    color: var(--color-text);
                    resize: vertical;
                  "
                ></textarea>
              </div>
              <button class="btn-primary" id="improve-btn">
                <span class="btn__text">Analyze & Improve</span>
                <div class="btn__spinner" id="improve-spinner"></div>
              </button>
            </div>
            <p class="input-hint">Max 1MB of HTML code. We'll suggest improvements for accessibility, performance, and SEO.</p>
          </div>
        </div>
      </section>
    </section>
  `;
}

/* ─────────────────────────────────────────
   renderImproverResults(app, data)
   Renders the improvement results with
   diff viewer and preview toggles.
   ───────────────────────────────────────── */
export function renderImproverResults(app, data) {
  const { original, improved, improvements, count } = data;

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
          <div class="badge badge--accent">${count} improvements</div>
        </div>
      </div>
    </section>

    <!-- Results page -->
    <section class="page">
      <section class="results-region">
        <div class="container">
          <!-- Summary -->
          <div style="background: var(--color-card); border: 1px solid var(--color-card-border); border-radius: 8px; padding: 20px; margin-bottom: 24px;">
            <h2 style="margin: 0 0 12px 0; font-size: 18px;">Improvements Found</h2>
            <ul style="margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 8px;">
              ${improvements.map(imp => `
                <li style="background: var(--color-accent-dim); color: var(--color-text-accent); padding: 6px 12px; border-radius: 4px; font-size: 13px;">
                  ✓ ${escapeText(imp)}
                </li>
              `).join('')}
            </ul>
          </div>

          <!-- View Toggle -->
          <div style="display: flex; gap: 12px; margin-bottom: 20px; border-bottom: 1px solid var(--color-card-border); padding-bottom: 16px;">
            <button id="view-diff-btn" class="view-toggle active" style="
              padding: 8px 16px;
              border: 1px solid var(--color-card-border);
              background: var(--color-accent-dim);
              color: var(--color-text-accent);
              border-radius: 4px;
              cursor: pointer;
              font-weight: 600;
              transition: all 0.2s;
            ">
              📊 Diff View
            </button>
            <button id="view-preview-btn" class="view-toggle" style="
              padding: 8px 16px;
              border: 1px solid var(--color-card-border);
              background: transparent;
              color: var(--color-text-muted);
              border-radius: 4px;
              cursor: pointer;
              font-weight: 600;
              transition: all 0.2s;
            ">
              👁️ Preview
            </button>
          </div>

          <!-- Diff View -->
          <div id="diff-container" style="display: block;">
            <div style="
              background: var(--color-card);
              border: 1px solid var(--color-card-border);
              border-radius: 8px;
              overflow: hidden;
              max-height: 600px;
              overflow-y: auto;
            ">
              <div id="diff-view" style="font-family: 'Courier New', monospace; font-size: 12px; line-height: 1.5;"></div>
            </div>
          </div>

          <!-- Preview View -->
          <div id="preview-container" style="display: none;">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
              <div>
                <h3 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600;">Original</h3>
                <iframe 
                  id="original-frame"
                  sandbox=""
                  title="Original HTML preview"
                  style="
                    width: 100%;
                    height: 500px;
                    border: 1px solid var(--color-card-border);
                    border-radius: 8px;
                    background: white;
                  "
                ></iframe>
              </div>
              <div>
                <h3 style="margin: 0 0 12px 0; font-size: 14px; font-weight: 600;">Improved</h3>
                <iframe 
                  id="improved-frame"
                  sandbox=""
                  title="Improved HTML preview"
                  style="
                    width: 100%;
                    height: 500px;
                    border: 1px solid var(--color-card-border);
                    border-radius: 8px;
                    background: white;
                  "
                ></iframe>
              </div>
            </div>
          </div>

          <!-- Action Buttons -->
          <div style="display: flex; gap: 12px; margin-top: 24px;">
            <button id="download-original-btn" class="btn-secondary" style="
              padding: 10px 20px;
              border: 1px solid var(--color-card-border);
              background: transparent;
              color: var(--color-text);
              border-radius: 6px;
              cursor: pointer;
              font-weight: 600;
              transition: all 0.2s;
            ">
              📥 Download Original
            </button>
            <button id="download-improved-btn" class="btn-primary" style="
              padding: 10px 20px;
              background: var(--color-accent);
              color: white;
              border: none;
              border-radius: 6px;
              cursor: pointer;
              font-weight: 600;
              transition: all 0.2s;
            ">
              📥 Download Improved HTML
            </button>
            <button id="back-btn" class="btn-secondary" style="
              padding: 10px 20px;
              border: 1px solid var(--color-card-border);
              background: transparent;
              color: var(--color-text);
              border-radius: 6px;
              cursor: pointer;
              font-weight: 600;
              margin-left: auto;
              transition: all 0.2s;
            ">
              ← Analyze Another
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
   Helper: Render diff with color coding
   ───────────────────────────────────────── */
export function renderDiff(container, original, improved) {
  if (!window.Diff) {
    container.innerHTML = '<div style="padding: 20px; color: var(--color-text-muted);">Diff library not loaded. Please refresh the page.</div>';
    return;
  }

  const diffLines = window.Diff.diffLines(original, improved);
  
  container.innerHTML = diffLines.map(part => {
    let bgColor = 'transparent';
    let borderLeft = '3px solid transparent';
    
    if (part.added) {
      bgColor = 'rgba(34, 197, 94, 0.15)';
      borderLeft = '3px solid #22c55e';
    } else if (part.removed) {
      bgColor = 'rgba(239, 68, 68, 0.15)';
      borderLeft = '3px solid #ef4444';
    }
    
    return `
      <pre style="
        background: ${bgColor};
        border-left: ${borderLeft};
        padding: 8px 12px;
        margin: 0;
        white-space: pre-wrap;
        word-wrap: break-word;
        color: var(--color-text);
      ">${escapeHtml(part.value)}</pre>
    `;
  }).join('');
}

/* ─────────────────────────────────────────
   Helper: Escape HTML to prevent XSS
   ───────────────────────────────────────── */
export function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/* ─────────────────────────────────────────
   Helper: Download file
   ───────────────────────────────────────── */
export function downloadFile(content, filename, mimeType = 'text/html') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
