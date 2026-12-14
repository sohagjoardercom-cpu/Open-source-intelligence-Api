# Open SEO Intelligence

Open-source AI-powered SEO automation platform built with TypeScript, Tailwind CSS, shadcn/ui primitives, Node.js/Express, the official Gemini API (`@google/genai`), Google PageSpeed Insights v5 API, Google Search Console API, and GitHub Actions.

Default target property: **`https://pe2p.com/`**

## Architecture & Core Capabilities

1. **Website SEO Audit (`/api/audit`)**
   - Live SSRF-protected HTML crawl with HTTP status, response latency, HTTPS, viewport, charset, and language checks.
   - Meta title and description length diagnostics, heading hierarchy (H1–H6), image `alt` coverage, and OpenGraph/Twitter tags.
   - Canonical URL validation, `/robots.txt` directive parsing, XML sitemap discovery (`urlset` & `sitemapindex`), bounded broken-link detection, and JSON-LD structured data validation.
   - Gemini AI recommendations, optimized `<title>` / `<meta>` rewrites, content optimization tips, and ready-to-paste JSON-LD (clearly labeled as `AI Estimate`).

2. **AI SEO Intelligence (`/api/keywords`, `/api/outline`)**
   - Keyword clustering, search intent classification (`Informational`, `Commercial`, `Transactional`, `Navigational`), and content gap analysis grounded via Google Search.
   - Article outline and on-page checklist generator.
   - **Data Integrity Policy**: Never invents monthly search volume or synthetic ranking numbers. All AI outputs are strictly tagged as `AI Estimate` and separated from verified Google API metrics.

3. **Google Integrations (`/api/pagespeed`, `/api/gsc/query`)**
   - **Google PageSpeed Insights v5**: Mobile and desktop Performance, SEO, Accessibility, and Best Practices scores plus Core Web Vitals (`LCP`, `INP`, `CLS`, `FCP`, `TTFB`) and prioritized optimization opportunities.
   - **Google Search Console**: Direct Search Analytics API queries (clicks, impressions, CTR, average position) plus official Search Console CSV export import (`Queries.csv`, `Pages.csv`, `Dates.csv`), striking-distance opportunity detection (positions 4–15), CTR anomaly detection, and Gemini snippet rewrites.

4. **GitHub Automation (`/api/github/issues` & Workflow Generator)**
   - Generates production `.github/workflows/seo-audit.yml` workflows and companion `scripts/seo-audit.mjs` runners supporting daily/weekly cron schedules, PR checks, version-controlled reports in `reports/seo/`, and automatic GitHub Issue creation on critical SEO errors or score regressions.
   - Optional direct GitHub Issue creation from any audit report via the official GitHub REST API.

## Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and populate only the server-side credentials you need (never commit `.env`):

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Required for AI features | Server-side Gemini Interactions API (`gemini-4-hydrogen`) |
| `PAGESPEED_API_KEY` | Optional | Higher quota for official Google PageSpeed Insights v5 API |
| `GSC_ACCESS_TOKEN` | Optional | OAuth2 Bearer token (`webmasters.readonly`) for live Search Console queries |
| `GITHUB_TOKEN` | Optional | GitHub PAT (`issues:write`) for creating issues directly from the UI |
| `GITHUB_REPOSITORY` | Optional | Target repository in `owner/repo` format |
| `ADMIN_PASSCODE` | Optional (recommended in prod) | Enables Bearer token session auth across protected `/api/*` endpoints |

### 3. Run Locally & Test

```bash
# Run unit tests (SEO scoring, GSC CSV parser, workflow generator, SSRF & rate-limit guards)
npm test

# Type-check
npm run lint

# Start development server on http://localhost:3000
npm run dev

# Build and start production server
npm run build
npm start
```

## GitHub Actions Setup

1. Open the **GitHub Automation** tab in the dashboard, configure your schedule (daily/weekly/PR) and minimum SEO score threshold for `https://pe2p.com/`, and download both `.github/workflows/seo-audit.yml` and `scripts/seo-audit.mjs`.
2. Add your secrets under **GitHub Repository -> Settings -> Secrets and variables -> Actions**:
   - `GEMINI_API_KEY`
   - `PAGESPEED_API_KEY` (optional)
   - `GSC_ACCESS_TOKEN` (optional)
3. Commit both files to your repository. Daily/weekly runs commit timestamped Markdown and JSON reports under `reports/seo/` and automatically open labeled GitHub Issues if critical SEO errors are found.

## Security Controls

- All API keys remain strictly on the Node.js server (`process.env`) and are never exposed in client bundles.
- Outbound crawler requests enforce strict URL scheme, private/loopback/metadata IP, DNS resolution, redirect hop, timeout, and payload size protections.
- Per-IP sliding-window rate limiting protects all `/api/*` routes and respects upstream API quotas.
- Optional `scrypt` + HMAC-SHA256 Bearer token session authentication guards protected routes in production deployments.
