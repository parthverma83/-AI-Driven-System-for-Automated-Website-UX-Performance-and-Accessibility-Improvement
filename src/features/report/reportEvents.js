/* =========================================
   features/report/reportEvents.js
   Report view event handlers.
   Wires up PDF download button clicks and
   manages download states.
   ========================================= */

import { CONFIG } from '../../core/config.js';

/* ─────────────────────────────────────────
   initReportEvents()
   Sets up event listeners for the report view.
   Uses event delegation since report is rendered
   dynamically after analysis.
   ───────────────────────────────────────── */
let reportEventsWired = false;

export function initReportEvents() {
  // The listener is delegated on document, so it must only be added once;
  // otherwise every click would run its handler several times.
  if (reportEventsWired) return;
  reportEventsWired = true;

  // Use event delegation on document for download button & tabs
  document.addEventListener('click', async (e) => {
    const target = e.target;

    // Download report PDF
    if (target.id === 'download-btn' || target.closest('#download-btn')) {
      handleDownload();
      return;
    }

    // Tab switch
    if (target.classList.contains('tab-btn')) {
      const tab = target.dataset.tab;
      if (tab) {
        switchReportTab(tab);
      }
      return;
    }

    // Generate fixes (patches)
    if (target.id === 'generate-fix-btn') {
      await handleGenerateFixes();
      return;
    }

    // Copy code button
    if (target.classList.contains('btn-copy')) {
      handleCopyCode(target);
      return;
    }

    // Apply fix button
    if (target.classList.contains('btn-apply')) {
      handleApplyFix(target);
      return;
    }
  });
}

function switchReportTab(tabName) {
  const tabs = document.querySelectorAll('.tab-btn');
  tabs.forEach(btn => {
    btn.classList.toggle('tab-btn--active', btn.dataset.tab === tabName);
  });

  const issuesTab = document.getElementById('tab-issues');
  const fixTab = document.getElementById('tab-fixes');

  if (issuesTab && fixTab) {
    issuesTab.style.display = tabName === 'issues' ? 'block' : 'none';
    fixTab.style.display = tabName === 'fixes' ? 'block' : 'none';
  }
}

async function handleGenerateFixes() {
  const fixBtn = document.getElementById('generate-fix-btn');
  const fixSpinner = document.getElementById('fix-spinner');
  const fixStatus = document.getElementById('fix-status');
  const results = document.querySelector('.results-region');
  const diffView = document.getElementById('diff-view');

  if (!fixBtn || !fixSpinner || !results || !diffView) return;

  const url = results.dataset.url;
  if (!url) {
    fixStatus.textContent = 'No URL found to generate fixes.';
    return;
  }

  try {
    fixBtn.disabled = true;
    fixSpinner.style.opacity = '1';
    fixStatus.textContent = 'Generating patch suggestions...';

    const response = await fetch(`${CONFIG.API_BASE_URL}/improve-html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || 'Failed to fetch patch');
    }

    const data = await response.json();

    const original = data.original || '';
    const improved = data.improved || '';

    renderGitHubDiff(original, improved);

    fixStatus.textContent = `Patch generated (${data.count || 0} changes).`;
  } catch (error) {
    console.error('Fix generation error:', error);
    fixStatus.textContent = `Error: ${error.message}`;
  } finally {
    fixBtn.disabled = false;
    fixSpinner.style.opacity = '0';
  }
}

function renderGitHubDiff(original, improved) {
  const diffView = document.getElementById('diff-view');
  if (!diffView || !window.Diff2Html || !window.Diff) {
    if (diffView) {
      diffView.innerHTML = '<p style="color: var(--color-text-muted);">Diff viewer is not available.</p>';
    }
    return;
  }

  const diffString = window.Diff.createTwoFilesPatch(
    'Original',
    'Improved',
    original,
    improved,
    '',
    '',
    { context: 3 }
  );

  const diffHtml = window.Diff2Html.html(diffString, {
    drawFileList: false,
    matching: 'lines',
    outputFormat: 'side-by-side',
    renderNothingWhenEmpty: false
  });

  diffView.innerHTML = diffHtml;
}


/* ─────────────────────────────────────────
   handleDownload()
   Generates and downloads a PDF report
   containing the audit results.
   ───────────────────────────────────────── */
function handleDownload() {
  const downloadBtn = document.getElementById('download-btn');
  const btnText = downloadBtn?.querySelector('.btn__text');
  const btnSpinner = downloadBtn?.querySelector('.btn__spinner');

  if (!downloadBtn || !btnText || !btnSpinner) return;

  // Set loading state
  downloadBtn.disabled = true;
  btnText.textContent = CONFIG.COPY.BTN_DOWNLOAD_BUSY;
  btnSpinner.style.display = 'block';

  try {
    // Generate PDF
    const pdf = generatePDF();

    // Get filename with safe domain extraction
    const url = new URL(window.location.href);
    const domain = (url.hostname || 'report').replace('www.', '');
    const filename = `${CONFIG.PDF.FILENAME_PREFIX}-${domain}.pdf`;

    // Download
    pdf.save(filename);

  } catch (error) {
    console.error('[reportEvents] PDF generation failed:', error);
    // Could show error, but for now just log
  } finally {
    // Reset loading state
    downloadBtn.disabled = false;
    btnText.textContent = CONFIG.COPY.BTN_DOWNLOAD_IDLE;
    btnSpinner.style.display = 'none';
  }
}

/* ─────────────────────────────────────────
   generatePDF()
   Creates a jsPDF document with the audit report.
   Returns the PDF instance.
   ───────────────────────────────────────── */
function generatePDF() {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF(CONFIG.PDF.PAGE_ORIENTATION, 'mm', CONFIG.PDF.PAGE_FORMAT);

  const margin = CONFIG.PDF.MARGIN;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const contentWidth = pageWidth - 2 * margin;
  let y = margin;

  // Colors
  const brandColor = CONFIG.PDF.BRAND_COLOR;
  const greenColor = CONFIG.PDF.GREEN_COLOR;
  const redColor = CONFIG.PDF.RED_COLOR;
  const darkBg = CONFIG.PDF.DARK_BG;
  const textPrimary = CONFIG.PDF.TEXT_PRIMARY;
  const textMuted = CONFIG.PDF.TEXT_MUTED;

  // Get data from DOM
  const score = document.querySelector('.score-ring__number')?.textContent || '0';
  const grade = document.querySelector('.score-ring__grade')?.textContent || '';
  // The PDF's built-in fonts only cover Latin-1; emoji or other characters
  // would garble the whole line, so use plain equivalents and drop the rest.
  const pdfSafe = text => text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\xFF•]/g, '');
  const clean = el => pdfSafe((el?.textContent || '').replace(/\s+/g, ' ').trim()).trim();
  // Issue text only, without the warning icon
  const issues = Array.from(document.querySelectorAll('.issue-item'))
    .map(li => clean(li.querySelector('span:last-child') || li));
  const recommendations = Array.from(document.querySelectorAll('.rec-item')).map(li => {
    const title = clean(li.querySelector('.rec-header__title'));
    const description = clean(li.querySelector('.rec-description'));
    return description ? `${title}: ${description}` : title;
  });
  const aiSummary = clean(document.querySelector('.ai-summary__text'));
  const aiPriority = clean(document.querySelector('.ai-summary__priority'));
  const aiBy = clean(document.querySelector('.ai-summary__by'));

  // Write text wrapped to the page width, adding pages as needed.
  const maxWidth = pageWidth - margin * 2 - 5;
  const writeWrapped = (text, x, lineHeight = 6) => {
    for (const line of pdf.splitTextToSize(text, maxWidth - (x - margin))) {
      if (y > pageHeight - 20) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, x, y);
      y += lineHeight;
    }
  };

  // Header
  pdf.setFillColor(...darkBg);
  pdf.rect(0, 0, pageWidth, pageHeight, 'F');

  pdf.setTextColor(...textPrimary);
  pdf.setFont(CONFIG.PDF.FONT_FAMILY, 'bold');
  pdf.setFontSize(24);
  pdf.text(CONFIG.APP_NAME, margin, y);
  y += 10;

  pdf.setFontSize(16);
  pdf.setTextColor(...textMuted);
  pdf.text('UX Audit Report', margin, y);
  y += 20;

  // Score section
  pdf.setFillColor(...brandColor);
  pdf.rect(margin, y, 60, 30, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(20);
  pdf.setFont(CONFIG.PDF.FONT_FAMILY, 'bold');
  pdf.text(score, margin + 30, y + 20, { align: 'center' });
  y += 40;

  pdf.setTextColor(...textPrimary);
  pdf.setFontSize(14);
  pdf.text(`Grade: ${grade}`, margin, y);
  y += 20;

  // AI summary (only if it finished before the download)
  if (aiSummary) {
    pdf.setFont(CONFIG.PDF.FONT_FAMILY, 'bold');
    pdf.setFontSize(16);
    pdf.text('AI Summary', margin, y);
    y += 8;
    pdf.setFont(CONFIG.PDF.FONT_FAMILY, 'normal');
    pdf.setFontSize(12);
    writeWrapped(aiSummary, margin);
    if (aiPriority) writeWrapped(aiPriority, margin);
    if (aiBy) {
      pdf.setTextColor(...textMuted);
      pdf.setFontSize(10);
      writeWrapped(`Generated by ${aiBy}`, margin);
      pdf.setTextColor(...textPrimary);
    }
    y += 10;
  }

  // Issues
  if (issues.length > 0) {
    pdf.setTextColor(...redColor);
    pdf.setFont(CONFIG.PDF.FONT_FAMILY, 'bold');
    pdf.setFontSize(16);
    pdf.text('Issues Found', margin, y);
    y += 10;

    pdf.setTextColor(...textPrimary);
    pdf.setFont(CONFIG.PDF.FONT_FAMILY, 'normal');
    pdf.setFontSize(12);

    issues.forEach(issue => {
      writeWrapped(`• ${issue}`, margin + 5);
      y += 2;
    });

    y += 10;
  }

  // Recommendations
  if (recommendations.length > 0) {
    pdf.setTextColor(...greenColor);
    pdf.setFont(CONFIG.PDF.FONT_FAMILY, 'bold');
    pdf.setFontSize(16);
    pdf.text('Recommendations', margin, y);
    y += 10;

    pdf.setTextColor(...textPrimary);
    pdf.setFont(CONFIG.PDF.FONT_FAMILY, 'normal');
    pdf.setFontSize(12);

    recommendations.forEach(rec => {
      writeWrapped(`• ${rec}`, margin + 5);
      y += 2;
    });
  }

  return pdf;
}