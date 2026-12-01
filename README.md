# AI UX Auditor

An AI-powered website UX, performance, and accessibility analysis tool.

## 🚀 Features

- **Real Lighthouse Analysis, no key required** - Uses PageSpeed Insights when a key is set, otherwise runs Lighthouse in your local Chrome/Edge
- **HTML quick scan fallback** - Real accessibility/SEO/best-practice checks of the page markup when Lighthouse cannot run
- **AI summary** - A local LLM via Ollama (e.g. Llama 3) explains the results in plain language and names the top priority; OpenAI is an optional alternative
- **Rule-based fixes** - Every detected issue gets a matching fix with a code snippet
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

   Everything works without keys. Optionally uncomment and fill in:
   ```env
   PAGESPEED_API_KEY=...   # faster, steadier Lighthouse results
   OPENAI_API_KEY=sk-...   # only if you want OpenAI instead of a local Ollama model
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
| `AUDIT_ENGINE` | `auto` | `auto`, one engine, or an ordered list such as `pagespeed,static` (see [Audit engines](#-audit-engines)) |
| `TRUST_PROXY` | *(off)* | Set to `1` behind a hosting load balancer so rate limits apply per visitor |
| `CHROME_PATH` | *(auto-detected)* | Browser used for local Lighthouse |
| `AI_PROVIDER` | `auto` | `auto` (Ollama if running, else OpenAI if keyed, else off), `ollama`, `openai` or `none` |
| `OLLAMA_URL` | `http://localhost:11434` | Ollama server address |
| `OLLAMA_MODEL` | *(auto)* | Model to use; by default a preferred installed one (`llama3.2:3b`, `llama3.2`, …) or the first installed |
| `OPENAI_MODEL` | `gpt-4o-mini` | Model used when the provider is OpenAI |
| `AI_TIMEOUT_MS` | `120000` | Give up on an AI summary after this long |
| `ALLOWED_ORIGINS` | *(none)* | Comma-separated origins allowed to call the API cross-origin. Not needed when using the bundled frontend |
| `ANALYZE_RATE_LIMIT` | `10` | `/analyze` requests per minute per IP |
| `IMPROVE_RATE_LIMIT` | `30` | `/improve-html` requests per minute per IP |
| `HISTORY_FILE` | `data/history.json` | Where audit history is stored |

## 🔧 API Keys

### AI summaries with Ollama (free, runs locally)
1. Install [Ollama](https://ollama.com/) and pull a model, e.g. `ollama pull llama3.2:3b` (about 2 GB; smaller models answer faster on a CPU)
2. Keep Ollama running and start the app; the log shows `🤖 AI summaries: ollama (model)`

The report appears as soon as the audit finishes; the AI summary is written in the background and fills in when ready (on a CPU-only PC, 20–40 s with an 8B model). Only the audit results are sent to the model, never the audited page's content.

### OpenAI (alternative to Ollama)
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

The API response says which engine ran in `source` (`pagespeed`, `lighthouse-local` or `static`).

`AUDIT_ENGINE` can also be an ordered list: each engine falls back to the next if it fails, e.g. `pagespeed,static` for small cloud servers where a local browser is too slow. A single engine (e.g. `static`) means no fallback.

> **Local Lighthouse and internal addresses:** all of the browser's traffic (the page, redirects and every resource it loads) goes through a built-in filtering proxy that refuses localhost, private networks and cloud metadata addresses, so a page cannot use the server's browser to reach internal services.

## ☁️ Deploy (free)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/parthverma83/-AI-Driven-System-for-Automated-Website-UX-Performance-and-Accessibility-Improvement)

1. Click the button and sign in to Render with GitHub.
2. Confirm the service from `render.yaml` and click **Apply**. The first build takes about 5–10 minutes.
3. Open the `https://….onrender.com` URL Render shows.
4. *(Recommended)* In the service's **Environment** tab, add `PAGESPEED_API_KEY` for full Lighthouse results. Optionally add `OPENAI_API_KEY` to turn on AI summaries.

About the free plan:
- Audits use PageSpeed Insights, falling back to the HTML quick scan (`AUDIT_ENGINE=pagespeed,static`). Its CPU is too slow to run a browser: a local Lighthouse audit there takes over 90 seconds. A paid plan can use `AUDIT_ENGINE=auto`.
- The service sleeps after 15 minutes without visits; the next visit takes about a minute to wake it.
- The disk is temporary, so audit history resets on every redeploy or restart.
- Ollama cannot run there (`AI_PROVIDER=openai`), so the AI summary appears only when `OPENAI_API_KEY` is set. Without it, everything else works and the AI card is hidden.

GitHub Pages (if enabled for this repo) can only show the static frontend; audits need this server.

## 📊 How It Works

1. **User enters URL** → Frontend sends to backend
2. **Lighthouse Analysis** → PageSpeed Insights, local Lighthouse, or the HTML quick scan
3. **Issue Extraction** → Parses performance, accessibility, SEO data
4. **Fixes** → every issue is matched to a rule-based fix with a code snippet
5. **AI summary** → a background job asks the LLM (Ollama, or OpenAI) for a plain-language summary; the page polls `/ai-summary/:jobId` until it is ready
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
              Ollama (local LLM) or OpenAI: background AI summary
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

### GET /ai-summary/:jobId
`/analyze` responses include `ai`: `null` when no AI provider is available, otherwise `{ status: "pending", jobId, provider, model }`. Poll this endpoint until `status` is `done` (with `summary` and `topPriority`) or `failed`.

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
