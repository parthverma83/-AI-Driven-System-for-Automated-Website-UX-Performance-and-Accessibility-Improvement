# AI UX Auditor

An AI-powered website UX, performance, and accessibility analysis tool.

## 🚀 Features

- **Real Lighthouse Analysis** - Uses Google PageSpeed Insights API
- **AI-Powered Recommendations** - OpenAI GPT generates smart suggestions
- **Modern UI** - Clean, responsive interface
- **PDF Export** - Download detailed reports
- **Mobile & Desktop audits** - Choose the device Lighthouse emulates
- **Lab metrics** - LCP, FCP, TBT, CLS and Speed Index values, rated by Lighthouse
- **Audit history** - Track a URL's score over time (stored in `data/history.json`)
- **HTML Improver** - Paste HTML, get patch-style fixes with a diff and sandboxed preview
- **Rate Limit Handling** - Graceful fallback when APIs are limited

## 🛠️ Setup

### Prerequisites
- Node.js 20+
- npm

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

### PageSpeed Insights (optional, for higher limits)
1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Enable PageSpeed Insights API
3. Create API key
4. Add to `.env`: `PAGESPEED_API_KEY=...`

## 📊 How It Works

1. **User enters URL** → Frontend sends to backend
2. **Lighthouse Analysis** → Google PSI API analyzes the site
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
                        Google PageSpeed API
                              ↓
                           OpenAI API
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
  "estimated": false
}
```
`strategy` is optional: `"mobile"` (default) or `"desktop"`.

### GET /history?url=…&strategy=mobile
Returns `{ url, strategy, entries: [{ timestamp, score, metrics }] }`, oldest first. Only real (non-estimated) audits are recorded, up to 50 per URL and device.

### POST /improve-html
Send `{ "html": "<html>..." }` (max 1MB) or `{ "url": "https://example.com" }`. Returns `original`, `improved`, `improvements` and `count`. Only public http(s) URLs are fetched; local and private-network addresses are refused.

## 🚨 Rate Limits

- **PageSpeed API**: 25,000 requests/day free
- **OpenAI**: Pay per token used

When PageSpeed is rate limited, the app shows clearly labelled *estimated* scores (`"estimated": true` in the API response). These are not measurements and are never cached.

## 🐛 Troubleshooting

**"Missing credentials" error:**
- Set `OPENAI_API_KEY` in `.env` or environment

**429 Rate Limited:**
- The report shows estimated scores with a warning banner
- Get a PageSpeed API key for higher limits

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
