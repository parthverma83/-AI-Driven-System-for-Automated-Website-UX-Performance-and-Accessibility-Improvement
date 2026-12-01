# AI UX Auditor

An AI-powered website UX, performance, and accessibility analysis tool.

## 🚀 Features

- **Real Lighthouse Analysis** - Uses Google PageSpeed Insights API
- **AI-Powered Recommendations** - OpenAI GPT generates smart suggestions
- **Modern UI** - Clean, responsive interface
- **PDF Export** - Download detailed reports
- **Rate Limit Handling** - Graceful fallback when APIs are limited

## 🛠️ Setup

### Prerequisites
- Node.js 16+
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

3. **Start Backend**
   ```bash
   npm start
   # or
   node server.js
   ```

4. **Start Frontend** (in another terminal)
   ```bash
   cd path/to/frontend
   python -m http.server 8000
   ```

5. **Open Browser**
   - Frontend: http://localhost:8000
   - Backend: http://localhost:5000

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
   http://localhost:8000    http://localhost:5000
                              ↓
                        Google PageSpeed API
                              ↓
                           OpenAI API
```

## 🎯 API Endpoints

### POST /analyze
```json
{
  "url": "https://example.com"
}
```

**Response:**
```json
{
  "score": 85,
  "issues": ["Slow LCP", "Poor contrast"],
  "recommendations": ["Optimize images", "Fix colors"]
}
```

## 🚨 Rate Limits

- **PageSpeed API**: 25,000 requests/day free
- **OpenAI**: Pay per token used

When rate limited, the system uses intelligent fallbacks.

## 🐛 Troubleshooting

**"Missing credentials" error:**
- Set `OPENAI_API_KEY` in `.env` or environment

**429 Rate Limited:**
- System automatically uses fallback data
- Get a PageSpeed API key for higher limits

**CORS errors:**
- Backend includes CORS headers for frontend communication

## 📈 Future Enhancements

- [ ] Multiple analysis strategies (desktop/mobile)
- [ ] Historical tracking
- [ ] Batch analysis
- [ ] Custom scoring algorithms
- [ ] Integration with other audit tools

## 📄 License

MIT
