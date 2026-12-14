import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  claimPreviewPasscode,
  getAuthMode,
  isAuthEnforced,
  issueSessionToken,
  requireAuthIfEnabled,
  verifyPasscode,
} from './src/server/auth';
import { crawlWebsite } from './src/server/crawler';
import {
  generateArticleOutline,
  generateAuditAiInsights,
  generateKeywordIntelligence,
  generateSnippetOptimization,
} from './src/server/geminiService';
import {
  createGitHubSeoIssue,
  fetchPageSpeedInsights,
  queryGoogleSearchConsole,
} from './src/server/googleIntegrations';
import { logEvent } from './src/server/logger';
import { SlidingWindowRateLimiter } from './src/server/rateLimiter';
import { evaluateAuditSignals, normalizeTargetUrl } from './src/utils/seoScoring';
import type { IntegrationStatus, SearchIntent, WebsiteAuditReport } from './src/types/seo';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const generalLimiter = new SlidingWindowRateLimiter(60, 60_000);
const heavyLimiter = new SlidingWindowRateLimiter(12, 60_000);

function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function rateLimitMiddleware(limiter: SlidingWindowRateLimiter) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = `${getClientIp(req)}:${req.path}`;
    const result = limiter.check(key);
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      logEvent('warn', 'rate_limit_exceeded', { path: req.path, retryAfterSec: result.retryAfterSec });
      res.status(429).json({
        error: `Rate limit exceeded. Please wait ${result.retryAfterSec}s before retrying.`,
      });
      return;
    }
    next();
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers compatible with AI Studio iframe preview
  app.use((_, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/status', rateLimitMiddleware(generalLimiter), (_req, res) => {
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    const status: IntegrationStatus = {
      geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
      pageSpeedKeyConfigured: Boolean(process.env.PAGESPEED_API_KEY?.trim()),
      gscConfigured: Boolean(process.env.GSC_ACCESS_TOKEN?.trim()),
      githubConfigured: Boolean(
        process.env.GITHUB_TOKEN?.trim() && process.env.GITHUB_REPOSITORY?.trim()
      ),
      githubRepository: process.env.GITHUB_REPOSITORY?.trim() || null,
      authRequired: isAuthEnforced(),
      authMode: getAuthMode(),
    };
    res.json(status);
  });

  app.post('/api/auth/claim', rateLimitMiddleware(heavyLimiter), (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const result = claimPreviewPasscode(passcode);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const session = issueSessionToken();
    logEvent('info', 'workspace_passcode_claimed');
    res.json({ token: session.token, expiresAt: session.expiresAt, authMode: getAuthMode() });
  });

  app.post('/api/auth/login', rateLimitMiddleware(heavyLimiter), (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!verifyPasscode(passcode)) {
      logEvent('warn', 'auth_login_failed');
      res.status(401).json({ error: 'Invalid workspace passcode.' });
      return;
    }
    const session = issueSessionToken();
    logEvent('info', 'auth_login_success');
    res.json({ token: session.token, expiresAt: session.expiresAt });
  });

  // Live Website SEO Audit (HTML + Canonical + Robots.txt + Sitemap + Broken Links + JSON-LD + Gemini AI)
  app.post(
    '/api/audit',
    rateLimitMiddleware(heavyLimiter),
    requireAuthIfEnabled,
    async (req, res) => {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
      const targetKeyword =
        typeof req.body?.targetKeyword === 'string'
          ? req.body.targetKeyword.trim().slice(0, 120)
          : undefined;
      const includeAi = req.body?.includeAi !== false;

      const normalized = normalizeTargetUrl(rawUrl);
      if (!normalized) {
        res.status(400).json({ error: 'Please provide a valid public https:// website URL.' });
        return;
      }

      try {
        logEvent('info', 'audit_started', { url: normalized, includeAi });
        const signals = await crawlWebsite(normalized);
        const evaluation = evaluateAuditSignals(signals);

        let aiInsights = null;
        let aiError: string | null = null;
        if (includeAi) {
          try {
            aiInsights = await generateAuditAiInsights(signals, targetKeyword);
          } catch (err) {
            aiError = err instanceof Error ? err.message : 'Gemini AI insights failed.';
            logEvent('warn', 'audit_ai_failed', { url: normalized, error: aiError });
          }
        }

        const report: WebsiteAuditReport = {
          id: `audit-${Date.now()}`,
          url: signals.finalUrl,
          targetKeyword,
          auditedAt: new Date().toISOString(),
          provenance: 'live-crawl',
          overallScore: evaluation.overallScore,
          categoryScores: evaluation.categoryScores,
          signals,
          issues: evaluation.issues,
          aiInsights,
        };

        logEvent('info', 'audit_completed', {
          url: report.url,
          score: report.overallScore,
          issues: report.issues.length,
        });
        res.json({ report, aiError });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Website audit failed.';
        logEvent('error', 'audit_failed', { url: normalized, error: message });
        res.status(502).json({ error: message });
      }
    }
  );

  // Official Google PageSpeed Insights v5 API
  app.post(
    '/api/pagespeed',
    rateLimitMiddleware(heavyLimiter),
    requireAuthIfEnabled,
    async (req, res) => {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
      const strategy = req.body?.strategy === 'desktop' ? 'desktop' : 'mobile';
      const normalized = normalizeTargetUrl(rawUrl);

      if (!normalized) {
        res.status(400).json({ error: 'Please provide a valid public https:// URL.' });
        return;
      }

      try {
        logEvent('info', 'pagespeed_started', { url: normalized, strategy });
        const report = await fetchPageSpeedInsights(normalized, strategy);
        res.json({ report });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'PageSpeed Insights request failed.';
        logEvent('error', 'pagespeed_failed', { url: normalized, error: message });
        res.status(502).json({ error: message });
      }
    }
  );

  // Gemini AI SEO Intelligence: Keyword Clustering, Intent Classification & Content Gaps
  app.post(
    '/api/keywords',
    rateLimitMiddleware(heavyLimiter),
    requireAuthIfEnabled,
    async (req, res) => {
      const seedTopic =
        typeof req.body?.seedTopic === 'string' ? req.body.seedTopic.trim().slice(0, 140) : '';
      const targetDomain =
        typeof req.body?.targetDomain === 'string'
          ? req.body.targetDomain.trim().slice(0, 200)
          : 'https://pe2p.com/';
      const intentFilter =
        typeof req.body?.intentFilter === 'string' ? req.body.intentFilter.trim() : 'All';

      if (seedTopic.length < 2) {
        res.status(400).json({ error: 'Enter a seed topic or keyword (at least 2 characters).' });
        return;
      }

      try {
        logEvent('info', 'keywords_started', { seedTopic, targetDomain });
        const result = await generateKeywordIntelligence({
          seedTopic,
          targetDomain,
          intentFilter,
        });
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Keyword research failed.';
        logEvent('error', 'keywords_failed', { error: message });
        res.status(502).json({ error: message });
      }
    }
  );

  // Gemini AI Article Outline & Content Optimization Checklist
  app.post(
    '/api/outline',
    rateLimitMiddleware(heavyLimiter),
    requireAuthIfEnabled,
    async (req, res) => {
      const keyword =
        typeof req.body?.keyword === 'string' ? req.body.keyword.trim().slice(0, 140) : '';
      const targetDomain =
        typeof req.body?.targetDomain === 'string'
          ? req.body.targetDomain.trim().slice(0, 200)
          : 'https://pe2p.com/';
      const validIntents: SearchIntent[] = [
        'Informational',
        'Commercial',
        'Transactional',
        'Navigational',
      ];
      const intent: SearchIntent = validIntents.includes(req.body?.intent)
        ? req.body.intent
        : 'Informational';

      if (!keyword) {
        res.status(400).json({ error: 'Target keyword is required.' });
        return;
      }

      try {
        const outline = await generateArticleOutline({ keyword, intent, targetDomain });
        res.json({ outline });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Article outline generation failed.';
        logEvent('error', 'outline_failed', { error: message });
        res.status(502).json({ error: message });
      }
    }
  );

  // Gemini AI Snippet Optimization for Search Console Opportunities
  app.post(
    '/api/optimize-snippet',
    rateLimitMiddleware(heavyLimiter),
    requireAuthIfEnabled,
    async (req, res) => {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 160) : '';
      const pageUrl =
        typeof req.body?.pageUrl === 'string' ? req.body.pageUrl.trim().slice(0, 300) : 'https://pe2p.com/';
      const position = Number(req.body?.position) || 8;
      const ctr = Number(req.body?.ctr) || 0.02;
      const impressions = Number(req.body?.impressions) || 100;

      if (!query) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }

      try {
        const optimization = await generateSnippetOptimization({
          query,
          pageUrl,
          position,
          ctr,
          impressions,
        });
        res.json({ optimization });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Snippet optimization failed.';
        logEvent('error', 'snippet_opt_failed', { error: message });
        res.status(502).json({ error: message });
      }
    }
  );

  // Official Google Search Console Search Analytics API Proxy
  app.post(
    '/api/gsc/query',
    rateLimitMiddleware(heavyLimiter),
    requireAuthIfEnabled,
    async (req, res) => {
      const siteUrl =
        typeof req.body?.siteUrl === 'string' ? req.body.siteUrl.trim().slice(0, 200) : '';
      const startDate = typeof req.body?.startDate === 'string' ? req.body.startDate.trim() : '';
      const endDate = typeof req.body?.endDate === 'string' ? req.body.endDate.trim() : '';

      if (!siteUrl) {
        res.status(400).json({ error: 'Search Console property URL is required.' });
        return;
      }

      try {
        const dataset = await queryGoogleSearchConsole({ siteUrl, startDate, endDate });
        res.json({ dataset });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Search Console query failed.';
        logEvent('warn', 'gsc_query_failed', { siteUrl, error: message });
        res.status(502).json({ error: message });
      }
    }
  );

  // Official GitHub REST API — Open SEO Error Issue
  app.post(
    '/api/github/issues',
    rateLimitMiddleware(heavyLimiter),
    requireAuthIfEnabled,
    async (req, res) => {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const labels = Array.isArray(req.body?.labels)
        ? req.body.labels.filter((l: unknown): l is string => typeof l === 'string')
        : ['seo', 'automated'];

      if (!title || !body) {
        res.status(400).json({ error: 'Issue title and body are required.' });
        return;
      }

      try {
        const issue = await createGitHubSeoIssue({ title, body, labels });
        logEvent('info', 'github_issue_created', { issueNumber: issue.number });
        res.json({ issue });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'GitHub issue creation failed.';
        logEvent('warn', 'github_issue_failed', { error: message });
        res.status(502).json({ error: message });
      }
    }
  );

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    logEvent('info', 'server_started', { port: PORT, mode: IS_PROD ? 'production' : 'development' });
  });
}

startServer().catch((err) => {
  logEvent('error', 'server_boot_failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
