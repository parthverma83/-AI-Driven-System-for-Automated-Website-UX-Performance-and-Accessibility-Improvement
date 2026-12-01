# AI UX Auditor

An AI-powered website UX, performance, and accessibility analysis tool.

## 🚀 Features

- **Real Lighthouse Analysis, no key required** - Uses PageSpeed Insights when a key is set, otherwise runs Lighthouse in your local Chrome/Edge
- **HTML quick scan fallback** - Real accessibility/SEO/best-practice checks of the page markup when Lighthouse cannot run
- **AI-Powered Recommendations** - OpenAI GPT generates smart suggestions
- **Modern UI** - Clean, responsive interface
- **PDF Export** - Download detailed reports
- **Mobile & Desktop audits** - Choose the device Lighthouse emulates
- **Lab metrics** - LCP, FCP, TBT, CLS and Speed Index values, rated by Lighthouse
- **Audit history** - Track a URL's score over time (stored in `data/history.json`)
- **HTML Improver** - Paste HTML, get patch-style fixes with a diff and sandboxed preview

## 🛠️ Setup

### Prerequisites
- Node.js 22.19+ (required by Lighthouse)
- npm
- Google Chrome or Microsoft Edge (for audits without a PageSpeed key)

### Installation

1. **Clone & Install**
   ```bash
   npm install
   ```

2. **Environment Variables** (Optional but recommended)
   ```bash
   cp .env.example .env
   ```

   Edit `.env`:
   ```env
   OPENAI_API_KEY=your_openai_api_key_here
   PAGESPEED_API_KEY=your_pagespeed_api_key_here
   ```

3. **Start the app**
   ```bash
   npm start
   ```
   The Express server serves both the frontend and the API.

4. **Open Browser**: http://localhost:8000

5. **Run tests**
   ```bash
   npm test
   ```

### Docker
```bash
docker build -t ai-ux-auditor .
docker run -p 8000:8000 --env-file .env ai-ux-auditor
```

### Optional settings (`.env`)
| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8000` | Port the server listens on |
| `AUDIT_ENGINE` | `auto` | `auto`, `pagespeed`, `local` or `static` (see [Audit engines](#-audit-engines)) |
| `CHROME_PATH` | *(auto-detected)* | Browser used for local Lighthouse |
| `OPENAI_MODEL` | `gpt-4o-mini` | Model used to rewrite recommendations |
| `ALLOWED_ORIGINS` | *(none)* | Comma-separated origins allowed to call the API cross-origin. Not needed when using the bundled frontend |
| `ANALYZE_RATE_LIMIT` | `10` | `/analyze` requests per minute per IP |
| `IMPROVE_RATE_LIMIT` | `30` | `/improve-html` requests per minute per IP |
| `HISTORY_FILE` | `data/history.json` | Where audit history is stored |

## 🔧 API Keys

### OpenAI (for AI recommendations)
1. Go to [OpenAI API Keys](https://platform.openai.com/api-keys)
2. Create a new key
3. Add to `.env`: `OPENAI_API_KEY=sk-...`

### PageSpeed Insights (optional; the app works without it)
The key is free. With it, audits run on Google's servers, which is faster and gives more consistent scores than your own machine.

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Enable PageSpeed Insights API
3. Create API key
4. Add to `.env`: `PAGESPEED_API_KEY=...`

## 🔍 Audit engines

With the default `AUDIT_ENGINE=auto`, each audit uses the first engine that works:

| Order | Engine | When it is used | Result |
|---|---|---|---|
| 1 | **PageSpeed Insights** | `PAGESPEED_API_KEY` is set | Lighthouse on Google's servers |
| 2 | **Local Lighthouse** | Chrome or Edge is installed | Same Lighthouse audit, run in a headless browser on this machine (about 10–30 s). Performance depends on the machine's speed |
| 3 | **HTML quick scan** | Neither of the above worked | Real checks of the page's HTML (alt text, labels, headings, title, meta tags, HTTPS, doctype, mixed content…). Performance is *estimated* from page structure, so the report labels it and the result is not saved to history |

The API response says which engine ran in `source` (`pagespeed`, `lighthouse-local` or `static`). Set `AUDIT_ENGINE` to force one engine with no fallback.

> **Note on local Lighthouse:** the browser loads the audited page and everything it links to. The server checks that the URL's host is public before starting, but redirects or resources inside the page are loaded by the browser directly. That is fine on your own machine; on a shared server, prefer `PAGESPEED_API_KEY` or `AUDIT_ENGINE=static`.

## 📊 How It Works

1. **User enters URL** → Frontend sends to backend
2. **Lighthouse Analysis** → PageSpeed Insights, local Lighthouse, or the HTML quick scan
3. **Issue Extraction** → Parses performance, accessibility, SEO data
4. **AI Recommendations** → OpenAI generates actionable suggestions
5. **Results Display** → Frontend shows score, issues, recommendations
6. **PDF Export** → Optional downloadable report

## 🏗️ Architecture

```
Frontend (Vanilla JS) ←→ Backend (Node.js/Express)
       ↓                        ↓
        (same server: http://localhost:8000)
                              ↓
        PageSpeed API → local Lighthouse → HTML quick scan
                              ↓
                     OpenAI API (optional)
```

## 🎯 API Endpoints

### POST /analyze
```json
{
  "url": "https://example.com",
  "strategy": "mobile"
}
```

**Response:**
```json
{
  "url": "https://example.com/",
  "score": 85,
  "metrics": { "performance": 80, "accessibility": 90, "seo": 88, "bestPractices": 85, "overall": 85 },
  "issues": ["Slow LCP", "Poor contrast"],
  "recommendations": [{ "title": "...", "description": "...", "codeSnippet": "...", "estimatedImpact": 10, "category": "performance" }],
  "vitals": [{ "id": "LCP", "label": "Largest Contentful Paint", "value": "2.1 s", "score": 0.92 }],
  "strategy": "mobile",
  "source": "lighthouse-local",
  "estimated": false
}
```
`strategy` is optional: `"mobile"` (default) or `"desktop"`.

### GET /history?url=…&strategy=mobile
Returns `{ url, strategy, entries: [{ timestamp, score, metrics }] }`, oldest first. Only Lighthouse audits (not quick scans) are recorded, up to 50 per URL and device.

### POST /improve-html
Send `{ "html": "<html>..." }` (max 1MB) or `{ "url": "https://example.com" }`. Returns `original`, `improved`, `improvements` and `count`. Only public http(s) URLs are fetched; local and private-network addresses are refused.

## 🚨 Rate Limits

- **PageSpeed API**: 25,000 requests/day free
- **OpenAI**: Pay per token used

Without a key, PageSpeed Insights rejects most requests, so the app skips it and runs Lighthouse locally. Local audits run one at a time; up to 3 more can wait in line before new requests get a "try again" error.

## 🐛 Troubleshooting

**"Missing credentials" error:**
- Set `OPENAI_API_KEY` in `.env` or environment

**Report says "Quick scan" instead of showing Lighthouse results:**
- Local Lighthouse could not start. Check the server log for the reason
- Install Chrome or Edge, or point `CHROME_PATH` at a Chromium-based browser
- Or add a free `PAGESPEED_API_KEY`

**CORS errors:**
- Open the app from the same server (http://localhost:8000). To call the API from another origin, list it in `ALLOWED_ORIGINS`

## 📈 Future Enhancements

- [x] Multiple analysis strategies (desktop/mobile)
- [x] Historical tracking
- [ ] Batch analysis
- [ ] Custom scoring algorithms
- [ ] Integration with other audit tools

## 📄 License

MIT
