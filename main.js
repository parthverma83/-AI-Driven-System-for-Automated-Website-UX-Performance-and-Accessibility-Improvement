/* =========================================
   main.js
   Application entry point.
   Bootstraps the home view and wires events.
   ========================================= */

import { renderHome }       from './src/features/home/homeView.js';
import { initHomeEvents }   from './src/features/home/homeEvents.js';
import { initReportEvents } from './src/features/report/reportEvents.js';
import { escapeHtml }       from './src/core/escape.js';

/* ─────────────────────────────────────────
   boot()
   Single initialization function.
   Called once the DOM is ready.
   ───────────────────────────────────────── */
function showGlobalError(message, stack) {
  const existing = document.getElementById('global-error');
  if (existing) return;

  const banner = document.createElement('div');
  banner.id = 'global-error';
  banner.style.position = 'fixed';
  banner.style.top = '0';
  banner.style.left = '0';
  banner.style.right = '0';
  banner.style.padding = '12px 16px';
  banner.style.background = 'rgba(220, 38, 38, 0.95)';
  banner.style.color = 'white';
  banner.style.fontFamily = 'system-ui, sans-serif';
  banner.style.fontSize = '14px';
  banner.style.zIndex = '9999';
  banner.style.boxShadow = '0 3px 12px rgba(0,0,0,0.25)';
  banner.style.lineHeight = '1.4';

  banner.innerHTML = `
    <strong>App error:</strong> ${escapeHtml(message)}
    <div style="margin-top: 6px; font-size: 12px; opacity: 0.9;">${escapeHtml(stack)}</div>
    <button id="global-error-close" style="margin-top:8px;padding:4px 8px;border:none;border-radius:4px;cursor:pointer;background:rgba(255,255,255,0.15);color:white;">Dismiss</button>
  `;

  document.body.appendChild(banner);
  document.getElementById('global-error-close')?.addEventListener('click', () => banner.remove());
}

window.addEventListener('error', (event) => {
  const msg = event?.message || 'Unknown error';
  const stack = event?.error?.stack || '';
  showGlobalError(msg, stack);
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event?.reason?.message || String(event?.reason || 'Unknown rejection');
  const stack = event?.reason?.stack || '';
  showGlobalError(`Unhandled promise rejection: ${reason}`, stack);
});

function boot() {
  const app = document.getElementById('app');

  if (!app) {
    console.error('[main] #app element not found. Cannot boot.');
    return;
  }

  // Step 1 — Render the home view (header + hero + input card) into #app
  renderHome(app);

  // Step 2 — Wire home events (Analyze button click, Enter key, URL input)
  initHomeEvents();

  // Step 3 — Wire report events via delegation (Download + diff)
  initReportEvents();

  console.info('[AI UX Auditor] ✓ App booted successfully.');
}

/* ─────────────────────────────────────────
   Wait for DOM before booting.
   Handles both deferred and inline script
   execution contexts safely.
   ───────────────────────────────────────── */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}