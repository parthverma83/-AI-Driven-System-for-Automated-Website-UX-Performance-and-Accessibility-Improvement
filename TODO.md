# AI UX Auditor - Task Completion Plan

Current Working Directory: c:/Users/Parth/OneDrive/Desktop/-AI-Driven-System-for-Automated-Website-UX-Performance-and-Accessibility-Improvement-frontend-structure

## Plan Summary
Fix API mismatch in HTML improver + add selective improvements as top priorities to complete 'solve this'.

## Step-by-Step Tasks

### 1. ✅ [DONE] Understand project via searches + file reads
- Searched TODO/fix/improve patterns in MD/JS files
- Read PRODUCTION_UPGRADE.md, HTML_IMPROVER.md, FEATURE_SUMMARY.md, server.js, improverView.js

### 2. ✅ [DONE] Create this TODO.md for tracking

### 3. ✅ Fix /improve-html API to accept direct HTML POST (per MD docs)
- Update server.js POST /improve-html: if {html} provided → direct applyPatchImprovements; else fetch URL
- Test: POST {html: '<html>...'} → expect improved

### 4. 🔄 Add Selective Improvements UI/Logic (config port fixed)
- improverView.js: Add checkboxes per improvement in results
- improverEvents.js: handleApplySelected() → POST /apply-selected {selected: [indices]}
- server.js: New /apply-selected endpoint → apply only selected patches

### 5. 🔄 Enhance with AI Tooltips (if OPENAI_API_KEY set)
- improverView.js: Add tooltip button per improvement
- New /explain-improvement endpoint using GPT

### 6. 🔄 Testing & Demo
- node server.js
- Test full flow: home → HTML Improver → paste → selective → download
- attempt_completion with demo command

### 7. 🔄 Optional Polish (Enhance Diff, Batch)
- Line numbers in diff
- Accept/reject preview updates

## Progress
- Step 1-3: Complete
- Next: Step 4 (Selective Improvements)

**Status:** Ready for implementation. User approved plan to proceed.

