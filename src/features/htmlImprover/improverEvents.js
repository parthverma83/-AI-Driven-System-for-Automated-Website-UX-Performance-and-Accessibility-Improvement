/* =========================================
   features/htmlImprover/improverEvents.js
   Event handlers for HTML improver feature.
   Manages form submission, API calls,
   view toggling, and file downloads.
   ========================================= */

import { renderImproverHome, renderImproverResults, renderDiff, downloadFile, escapeHtml } from './improverView.js';
import { CONFIG } from '../../core/config.js';
import { addNavigationButtons } from '../../core/navigation.js';

let currentImprovementData = null;

/* ─────────────────────────────────────────
   Wire up all event listeners
   ───────────────────────────────────────── */
export function initImproverEvents(app) {
  // Improve button
  const improveBtn = document.getElementById('improve-btn');
  if (improveBtn) {
    improveBtn.addEventListener('click', handleImprove);
    
    // Allow Enter in textarea to submit
    const htmlInput = document.getElementById('html-input');
    if (htmlInput) {
      htmlInput.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.key === 'Enter') {
          handleImprove();
        }
      });
    }
  }
}

/* ─────────────────────────────────────────
   Wire up results view events
   ───────────────────────────────────────── */
export function initResultsEvents(app) {
  // View toggle buttons
  const diffBtn = document.getElementById('view-diff-btn');
  const previewBtn = document.getElementById('view-preview-btn');
  const diffContainer = document.getElementById('diff-container');
  const previewContainer = document.getElementById('preview-container');

  if (diffBtn && previewBtn && diffContainer && previewContainer && currentImprovementData) {
    // Diff view toggle
    diffBtn.addEventListener('click', () => {
      diffBtn.style.background = 'var(--color-accent-dim)';
      diffBtn.style.color = 'var(--color-text-accent)';
      previewBtn.style.background = 'transparent';
      previewBtn.style.color = 'var(--color-text-muted)';
      diffContainer.style.display = 'block';
      previewContainer.style.display = 'none';
    });

    // Preview view toggle
    previewBtn.addEventListener('click', () => {
      previewBtn.style.background = 'var(--color-accent-dim)';
      previewBtn.style.color = 'var(--color-text-accent)';
      diffBtn.style.background = 'transparent';
      diffBtn.style.color = 'var(--color-text-muted)';
      diffContainer.style.display = 'none';
      previewContainer.style.display = 'block';

      // Load previews if not already loaded
      setTimeout(() => {
        renderPreviews(currentImprovementData);
      }, 100);
    });
  }

  // Download buttons
  const downloadOriginalBtn = document.getElementById('download-original-btn');
  const downloadImprovedBtn = document.getElementById('download-improved-btn');
  const backBtn = document.getElementById('back-btn');

  if (downloadOriginalBtn && currentImprovementData) {
    downloadOriginalBtn.addEventListener('click', () => {
      downloadFile(currentImprovementData.original, 'original.html', 'text/html');
    });
  }

  if (downloadImprovedBtn && currentImprovementData) {
    downloadImprovedBtn.addEventListener('click', () => {
      downloadFile(currentImprovementData.improved, 'improved.html', 'text/html');
    });
  }

  if (backBtn) {
    backBtn.addEventListener('click', () => {
      const app = document.getElementById('app');
      renderImproverHome(app);
      initImproverEvents(app);
      addNavigationButtons();
    });
  }
}

/* ─────────────────────────────────────────
   Handle improve button click
   ───────────────────────────────────────── */
async function handleImprove() {
  const htmlInput = document.getElementById('html-input');
  const improveBtn = document.getElementById('improve-btn');
  const spinner = document.getElementById('improve-spinner');

  if (!htmlInput.value.trim()) {
    alert('Please paste some HTML code first.');
    return;
  }

  // Show loading state
  improveBtn.disabled = true;
  spinner.style.opacity = '1';
  improveBtn.style.opacity = '0.6';

  try {
    // Call backend API
    const response = await fetch(`${CONFIG.API_BASE_URL}/improve-html`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ html: htmlInput.value })
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to improve HTML');
    }

    const data = await response.json();
    currentImprovementData = data;

    // Render results
    const app = document.getElementById('app');
    renderImproverResults(app, data);
    addNavigationButtons();

    // Render diff
    const diffView = document.getElementById('diff-view');
    renderDiff(diffView, data.original, data.improved);

    // Wire up results events
    initResultsEvents(app);

  } catch (error) {
    console.error('Error improving HTML:', error);
    alert(`Error: ${error.message}`);
  } finally {
    // Hide loading state
    improveBtn.disabled = false;
    spinner.style.opacity = '0';
    improveBtn.style.opacity = '1';
  }
}

/* ─────────────────────────────────────────
   Render preview iframes
   ───────────────────────────────────────── */
function renderPreviews(data) {
  const originalFrame = document.getElementById('original-frame');
  const improvedFrame = document.getElementById('improved-frame');

  if (originalFrame && !originalFrame.srcdoc) {
    originalFrame.srcdoc = data.original;
  }

  if (improvedFrame && !improvedFrame.srcdoc) {
    improvedFrame.srcdoc = data.improved;
  }
}
