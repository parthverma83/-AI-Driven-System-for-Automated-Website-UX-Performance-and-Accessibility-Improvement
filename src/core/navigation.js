/* =========================================
   core/navigation.js
   Feature navigation and routing.
   ========================================= */

import { renderHome }           from '../features/home/homeView.js';
import { initHomeEvents }       from '../features/home/homeEvents.js';
import { initReportEvents }     from '../features/report/reportEvents.js';
import { renderImproverHome }   from '../features/htmlImprover/improverView.js';
import { initImproverEvents }   from '../features/htmlImprover/improverEvents.js';

export const MODES = {
  NAVIGATOR: 'navigator',
  URL_AUDIT: 'url-audit',
  HTML_IMPROVER: 'html-improver'
};

let currentMode = MODES.NAVIGATOR;

/* ─────────────────────────────────────────
   Render the feature navigator home page
   ───────────────────────────────────────── */
export function renderNavigator(app) {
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
          <div class="badge badge--accent">Pro</div>
        </div>
      </div>
    </section>

    <!-- Main page -->
    <section class="page">
      <section class="hero">
        <div class="container">
          <h1>Welcome to AI UX Auditor Pro</h1>
          <p>Two powerful tools to improve your web experiences.</p>
        </div>
      </section>

      <section class="input-region">
        <div class="container">
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 24px;">
            
            <!-- URL Audit Card -->
            <div class="input-card" style="cursor: pointer; transition: all 0.3s;" id="url-audit-card" role="button" tabindex="0" aria-label="Audit by URL">
              <div class="input-card__inner">
                <div style="font-size: 48px; margin-bottom: 16px;">🔍</div>
                <h2 style="margin: 0 0 12px 0; font-size: 22px; font-weight: 600;">Audit by URL</h2>
                <p style="margin: 0 0 20px 0; color: var(--color-text-muted); font-size: 14px; line-height: 1.5;">
                  Analyze any live website and get instant UX recommendations powered by Google Lighthouse and AI.
                </p>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <span class="badge badge--accent">Performance</span>
                  <span class="badge badge--accent">Accessibility</span>
                  <span class="badge badge--accent">SEO</span>
                </div>
              </div>
            </div>

            <!-- HTML Improver Card -->
            <div class="input-card" style="cursor: pointer; transition: all 0.3s;" id="html-improver-card" role="button" tabindex="0" aria-label="Improve HTML">
              <div class="input-card__inner">
                <div style="font-size: 48px; margin-bottom: 16px;">✨</div>
                <h2 style="margin: 0 0 12px 0; font-size: 22px; font-weight: 600;">Improve HTML</h2>
                <p style="margin: 0 0 20px 0; color: var(--color-text-muted); font-size: 14px; line-height: 1.5;">
                  Paste your HTML code and get AI-powered suggestions with a visual diff viewer to see exactly what changes.
                </p>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <span class="badge badge--accent">Accessibility</span>
                  <span class="badge badge--accent">Best Practices</span>
                  <span class="badge badge--accent">Diff Viewer</span>
                </div>
              </div>
            </div>

          </div>
        </div>
      </section>
    </section>

    <!-- Footer -->
    <footer class="footer">
      <div class="container">
        <p>Built with AI · Powered by your imagination</p>
      </div>
    </footer>
  `;

  // Wire up card clicks (and Enter/Space, since the cards act as buttons)
  const wireCard = (id, mode) => {
    const card = document.getElementById(id);
    if (!card) return;
    card.addEventListener('click', () => navigateTo(mode));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigateTo(mode);
      }
    });
  };
  wireCard('url-audit-card', MODES.URL_AUDIT);
  wireCard('html-improver-card', MODES.HTML_IMPROVER);

  currentMode = MODES.NAVIGATOR;
}

/* ─────────────────────────────────────────
   Navigate between features
   ───────────────────────────────────────── */
export function navigateTo(mode) {
  const app = document.getElementById('app');

  if (!app) return;

  switch (mode) {
    case MODES.URL_AUDIT:
      renderHome(app);
      initHomeEvents();
      initReportEvents();
      addNavigationButtons();
      currentMode = MODES.URL_AUDIT;
      break;

    case MODES.HTML_IMPROVER:
      renderImproverHome(app);
      initImproverEvents(app);
      addNavigationButtons();
      currentMode = MODES.HTML_IMPROVER;
      break;

    case MODES.NAVIGATOR:
    default:
      renderNavigator(app);
      currentMode = MODES.NAVIGATOR;
      break;
  }
  window.scrollTo(0, 0);
}

/* ─────────────────────────────────────────
   Get current mode
   ───────────────────────────────────────── */
export function getCurrentMode() {
  return currentMode;
}

/* ─────────────────────────────────────────
   Add navigation header to any view
   ───────────────────────────────────────── */
export function addNavigationButtons() {
  const header = document.querySelector('.header__inner');
  if (!header) return;

  const existingNav = header.querySelector('.header-nav');
  if (existingNav) return; // Already added

  const nav = document.createElement('div');
  nav.className = 'header-nav';
  nav.style.cssText = `
    display: flex;
    gap: 8px;
  `;

  nav.innerHTML = `
    <button class="header-nav-btn" style="
      padding: 6px 12px;
      border: 1px solid var(--color-card-border);
      background: transparent;
      color: var(--color-text);
      border-radius: 4px;
      cursor: pointer;
      font-size: 13px;
      transition: all 0.2s;
    ">
      🏠 Home
    </button>
  `;

  nav.querySelector('.header-nav-btn').addEventListener('click', () => {
    navigateTo(MODES.NAVIGATOR);
  });

  // Insert after logo
  const logo = header.querySelector('.logo');
  if (logo && logo.nextSibling) {
    header.insertBefore(nav, logo.nextSibling);
  } else {
    header.appendChild(nav);
  }
}
