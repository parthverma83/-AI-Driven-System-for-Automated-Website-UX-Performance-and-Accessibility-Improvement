/* =========================================
   features/home/homeEvents.js
   Home view event handlers.
   Wires up analyze button clicks, enter key
   presses, and manages loading/error states.
   ========================================= */

import { analyzeUrl, fetchHistory, fetchAiSummary } from '../../services/api.js';
import { renderReport, renderHistory, renderAiSummary } from './homeView.js';
import { addNavigationButtons } from '../../core/navigation.js';
import { CONFIG } from '../../core/config.js';

/* ─────────────────────────────────────────
   initHomeEvents()
   Sets up event listeners for the home view.
   Called once after renderHome().
   ───────────────────────────────────────── */
export function initHomeEvents() {
  const analyzeBtn = document.getElementById('analyze-btn');
  const urlInput = document.getElementById('url-input');

  if (!analyzeBtn || !urlInput) {
    console.error('[homeEvents] Required elements not found');
    return;
  }

  // Analyze button click
  analyzeBtn.addEventListener('click', handleAnalyze);

  // Enter key in input field
  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      handleAnalyze();
    }
  });

  // Clear any existing error on input focus
  urlInput.addEventListener('focus', clearError);
}

/* ─────────────────────────────────────────
   handleAnalyze()
   Validates input, shows loading state,
   calls API, then renders results or error.
   ───────────────────────────────────────── */
async function handleAnalyze() {
  const urlInput = document.getElementById('url-input');
  const analyzeBtn = document.getElementById('analyze-btn');
  const btnText = analyzeBtn.querySelector('.btn__text');
  const btnSpinner = analyzeBtn.querySelector('.btn__spinner');

  if (!urlInput || !analyzeBtn || !btnText || !btnSpinner) return;

  const url = urlInput.value.trim();

  // Validation
  if (!url) {
    showError(CONFIG.COPY.ERROR_EMPTY);
    return;
  }

  if (!url.startsWith('https://')) {
    showError(CONFIG.COPY.ERROR_INVALID_URL);
    return;
  }

  // Clear previous error
  clearError();

  // Set loading state
  analyzeBtn.disabled = true;
  btnText.textContent = CONFIG.COPY.BTN_LOADING;
  btnSpinner.style.display = 'block';

  // A Lighthouse audit takes a while; show elapsed time so it doesn't look stuck.
  const hint = document.querySelector('.input-hint');
  const originalHint = hint?.textContent;
  const startedAt = Date.now();
  const updateProgress = () => {
    if (!hint) return;
    const secs = Math.round((Date.now() - startedAt) / 1000);
    hint.textContent = `Running Lighthouse audit… ${secs}s (usually 15–40 seconds)`;
  };
  updateProgress();
  const progressTimer = setInterval(updateProgress, 1000);

  try {
    // Call API
    const strategy = document.querySelector('input[name="strategy"]:checked')?.value === 'desktop'
      ? 'desktop'
      : 'mobile';
    const result = await analyzeUrl(url, strategy);

    // Validate API response before processing
    if (!result || typeof result !== 'object') {
      throw new Error('Invalid response from server');
    }

    if (!Array.isArray(result.issues) || !Array.isArray(result.recommendations)) {
      throw new Error('Server returned incomplete data');
    }

    // Ensure all recommendation objects have required fields
    result.recommendations = result.recommendations.map(rec => ({
      title: rec?.title || 'Unknown Issue',
      description: rec?.description || 'No description available',
      codeSnippet: rec?.codeSnippet || '',
      estimatedImpact: rec?.estimatedImpact || 5,
      category: rec?.category || 'general'
    }));

    // Render results
    const app = document.getElementById('app');
    if (app) {
      renderReport(app, result);
      addNavigationButtons();
      window.scrollTo(0, 0);

      // The AI summary is written in the background; poll until it's ready.
      if (result.ai?.status === 'pending' && result.ai.jobId) {
        pollAiSummary(result.ai);
      }

      // History is secondary: load it after the report is visible.
      if (!result.estimated) {
        fetchHistory(result.url, result.strategy)
          .then(entries => renderHistory(document.getElementById('history-section'), entries));
      }
    }

  } catch (error) {
    // Show error
    showError(error.message || CONFIG.COPY.ERROR_DEFAULT);
  } finally {
    // Reset loading state
    analyzeBtn.disabled = false;
    clearInterval(progressTimer);
    if (hint?.isConnected) hint.textContent = originalHint;
    btnText.textContent = CONFIG.COPY.BTN_IDLE;
    btnSpinner.style.display = 'none';
  }
}

/* ─────────────────────────────────────────
   showError(message)
   Displays an error banner above the input card.
   ───────────────────────────────────────── */
function showError(message) {
  clearError(); // Remove any existing

  const inputCard = document.querySelector('.input-card');
  if (!inputCard) return;

  const errorBanner = document.createElement('div');
  errorBanner.className = 'error-banner';
  errorBanner.innerHTML = `
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
      <circle cx="12" cy="12" r="10"/>
      <path d="m15 9-6 6"/>
      <path d="m9 9 6 6"/>
    </svg>
    <span>${message}</span>
  `;

  inputCard.parentNode.insertBefore(errorBanner, inputCard);
}

/* ─────────────────────────────────────────
   clearError()
   Removes any visible error banner.
   ───────────────────────────────────────── */
function clearError() {
  const errorBanner = document.querySelector('.error-banner');
  if (errorBanner) {
    errorBanner.remove();
  }
}

/* ─────────────────────────────────────────
   initReportEvents()
   Sets up event listeners for the report view.
   Called after renderReport().
   ───────────────────────────────────────── */
export function initReportEvents() {
  // Tab switching
  const tabBtns = document.querySelectorAll('.tab-btn');
  tabBtns.forEach(btn => {
    btn.addEventListener('click', handleTabSwitch);
  });

  // Copy code buttons
  const copyBtns = document.querySelectorAll('.btn-copy');
  copyBtns.forEach(btn => {
    btn.addEventListener('click', handleCopyCode);
  });

  // Apply fix buttons
  const applyBtns = document.querySelectorAll('.btn-apply');
  applyBtns.forEach(btn => {
    btn.addEventListener('click', handleApplyFix);
  });

  // Generate fixes button
  const generateBtn = document.getElementById('generate-fix-btn');
  if (generateBtn) {
    generateBtn.addEventListener('click', handleGenerateFixes);
  }

  // Download button
  const downloadBtn = document.getElementById('download-btn');
  if (downloadBtn) {
    downloadBtn.addEventListener('click', handleDownloadReport);
  }
}

/* ─────────────────────────────────────────
   handleTabSwitch(e)
   Switches between Issues and Patches tabs.
   ───────────────────────────────────────── */
function handleTabSwitch(e) {
  const tabName = e.target.dataset.tab;
  if (!tabName) return;

  // Update tab buttons
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('tab-btn--active');
  });
  e.target.classList.add('tab-btn--active');

  // Show/hide tab content
  document.querySelectorAll('.tab-content').forEach(content => {
    content.style.display = 'none';
  });
  document.getElementById(`tab-${tabName}`).style.display = 'block';
}

/* ─────────────────────────────────────────
   handleCopyCode(e)
   Copies the code snippet to clipboard.
   ───────────────────────────────────────── */
async function handleCopyCode(e) {
  const code = decodeURIComponent(e.target.dataset.code);
  try {
    await navigator.clipboard.writeText(code);
    // Visual feedback
    const originalText = e.target.textContent;
    e.target.textContent = 'Copied!';
    e.target.style.background = 'rgba(34, 197, 94, 0.2)';
    setTimeout(() => {
      e.target.textContent = originalText;
      e.target.style.background = '';
    }, 2000);
  } catch (err) {
    console.error('Failed to copy code:', err);
    // Fallback for older browsers
    const textArea = document.createElement('textarea');
    textArea.value = code;
    document.body.appendChild(textArea);
    textArea.select();
    document.execCommand('copy');
    document.body.removeChild(textArea);
  }
}

/* ─────────────────────────────────────────
   handleApplyFix(e)
   Applies the fix by injecting code into the page.
   For now, just shows a placeholder message.
   ───────────────────────────────────────── */
function handleApplyFix(e) {
  const code = decodeURIComponent(e.target.dataset.code);
  const title = e.target.dataset.title;

  // For now, just show an alert with the code
  // In a real implementation, this would inject the code into the audited page
  alert(`Applying fix: ${title}\n\nCode to apply:\n${code}\n\n(This is a placeholder. In a Chrome extension, this would inject the code into the target page.)`);

  // Visual feedback
  const originalText = e.target.textContent;
  e.target.textContent = 'Applied!';
  e.target.style.background = 'rgba(34, 197, 94, 0.2)';
  setTimeout(() => {
    e.target.textContent = originalText;
    e.target.style.background = '';
  }, 2000);
}

/* ─────────────────────────────────────────
   handleGenerateFixes()
   Generates GitHub-style diffs for all recommendations.
   ───────────────────────────────────────── */
async function handleGenerateFixes() {
  const generateBtn = document.getElementById('generate-fix-btn');
  const spinner = document.getElementById('fix-spinner');
  const status = document.getElementById('fix-status');
  const diffView = document.getElementById('diff-view');

  if (!generateBtn || !spinner || !status || !diffView) return;

  // Set loading state
  generateBtn.disabled = true;
  spinner.style.opacity = '1';
  status.textContent = 'Generating patches...';

  try {
    // Get the current URL from the results region
    const resultsRegion = document.querySelector('.results-region');
    const url = resultsRegion?.dataset.url;

    if (!url) {
      throw new Error('No URL found for generating fixes');
    }

    // Call API to generate fixes (this would need to be implemented in api.js)
    // For now, show a placeholder
    await new Promise(resolve => setTimeout(resolve, 2000)); // Simulate API call

    // Placeholder diff content
    diffView.innerHTML = `
      <div style="background: var(--color-code-bg); border: 1px solid var(--color-code-border); border-radius: var(--radius-sm); padding: var(--space-3); font-family: monospace; font-size: 12px; line-height: 1.4;">
        <div style="color: #22c55e; margin-bottom: 8px;">+ Added lazy loading to images</div>
        <div style="color: #ef4444; margin-bottom: 8px;">- Removed unused CSS</div>
        <div style="color: #f59e0b; margin-bottom: 8px;">! Improved accessibility attributes</div>
        <div style="color: var(--color-text-secondary); margin-top: 16px;">Full diff view would show GitHub-style patches here...</div>
      </div>
    `;

    status.textContent = 'Patches generated successfully';

  } catch (error) {
    status.textContent = 'Failed to generate patches';
    diffView.innerHTML = `<div style="color: #ef4444;">Error: ${error.message}</div>`;
  } finally {
    // Reset loading state
    generateBtn.disabled = false;
    spinner.style.opacity = '0';
  }
}

/* ─────────────────────────────────────────
   handleDownloadReport()
   Downloads the audit report as PDF.
   ───────────────────────────────────────── */
function handleDownloadReport() {
  const downloadBtn = document.getElementById('download-btn');
  const btnText = downloadBtn.querySelector('.btn__text');
  const spinner = downloadBtn.querySelector('.btn__spinner');

  if (!downloadBtn || !btnText || !spinner) return;

  // Set loading state
  downloadBtn.disabled = true;
  btnText.textContent = 'Generating PDF...';
  spinner.style.display = 'block';

  // Simulate PDF generation
  setTimeout(() => {
    // Reset loading state
    downloadBtn.disabled = false;
    btnText.textContent = 'Download Report';
    spinner.style.display = 'none';

    // Show placeholder message
    alert('PDF download feature would be implemented here. This would generate a comprehensive report with scores, issues, and recommendations.');
  }, 2000);
}

/* ─────────────────────────────────────────
   pollAiSummary(ai)
   Checks the background AI job every 2s and
   updates the card. Stops when the job ends,
   after 3 minutes, or when the report is gone.
   ───────────────────────────────────────── */
async function pollAiSummary(ai) {
  const container = document.getElementById('ai-summary');
  const deadline = Date.now() + 3 * 60 * 1000;
  while (container?.isConnected && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 2000));
    if (!container.isConnected) return;
    const latest = await fetchAiSummary(ai.jobId);
    if (latest && latest.status !== 'pending') {
      renderAiSummary(container, { ...ai, ...latest });
      return;
    }
  }
  if (container?.isConnected) {
    renderAiSummary(container, { ...ai, status: 'failed', error: 'The AI summary is taking too long.' });
  }
}
