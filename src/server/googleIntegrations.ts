import type {
  CoreWebVitalMetric,
  GscDataset,
  GscDateRow,
  GscPageRow,
  GscQueryRow,
  PageSpeedReport,
} from '../types/seo';
import { validatePublicUrlSyntax } from './urlSafety';

function rateVital(
  id: CoreWebVitalMetric['id'],
  numericValue: number | null
): CoreWebVitalMetric['rating'] {
  if (numericValue === null || !Number.isFinite(numericValue)) return 'unavailable';
  switch (id) {
    case 'LCP':
      return numericValue <= 2500 ? 'good' : numericValue <= 4000 ? 'needs-improvement' : 'poor';
    case 'INP':
      return numericValue <= 200 ? 'good' : numericValue <= 500 ? 'needs-improvement' : 'poor';
    case 'CLS':
      return numericValue <= 0.1 ? 'good' : numericValue <= 0.25 ? 'needs-improvement' : 'poor';
    case 'FCP':
      return numericValue <= 1800 ? 'good' : numericValue <= 3000 ? 'needs-improvement' : 'poor';
    case 'TTFB':
      return numericValue <= 800 ? 'good' : numericValue <= 1800 ? 'needs-improvement' : 'poor';
  }
}

export async function fetchPageSpeedInsights(
  rawUrl: string,
  strategy: 'mobile' | 'desktop'
): Promise<PageSpeedReport> {
  const parsedUrl = validatePublicUrlSyntax(rawUrl);

  const endpoint = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  endpoint.searchParams.set('url', parsedUrl.toString());
  endpoint.searchParams.set('strategy', strategy);
  endpoint.searchParams.append('category', 'performance');
  endpoint.searchParams.append('category', 'seo');
  endpoint.searchParams.append('category', 'accessibility');
  endpoint.searchParams.append('category', 'best-practices');

  const apiKey = process.env.PAGESPEED_API_KEY?.trim();
  if (apiKey) {
    endpoint.searchParams.set('key', apiKey);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35_000);
  try {
    const res = await fetch(endpoint.toString(), { signal: controller.signal });
    const data = (await res.json()) as Record<string, unknown>;

    if (!res.ok) {
      const apiErr = (data.error as { message?: string } | undefined)?.message;
      throw new Error(
        apiErr || `Google PageSpeed Insights API returned HTTP ${res.status}.`
      );
    }

    const lhr = data.lighthouseResult as Record<string, unknown> | undefined;
    if (!lhr || typeof lhr !== 'object') {
      throw new Error('Unexpected response format from Google PageSpeed Insights API.');
    }

    const categories = (lhr.categories as Record<string, { score?: number }>) ?? {};
    const audits = (lhr.audits as Record<string, Record<string, unknown>>) ?? {};
    const loadingExp = (data.loadingExperience as Record<string, unknown> | undefined) ?? {};
    const cruxMetrics =
      (loadingExp.metrics as Record<string, { percentile?: number }> | undefined) ?? {};

    const toPct = (score: unknown) =>
      typeof score === 'number' && Number.isFinite(score) ? Math.round(score * 100) : 0;

    const extractAudit = (auditKey: string) => {
      const a = audits[auditKey];
      const numericValue =
        a && typeof a.numericValue === 'number' && Number.isFinite(a.numericValue)
          ? a.numericValue
          : null;
      const displayValue = a && typeof a.displayValue === 'string' ? a.displayValue : 'N/A';
      return { numericValue, displayValue };
    };

    const lcp = extractAudit('largest-contentful-paint');
    const cls = extractAudit('cumulative-layout-shift');
    const fcp = extractAudit('first-contentful-paint');
    const ttfb = extractAudit('server-response-time');

    const cruxInp = cruxMetrics.INTERACTION_TO_NEXT_PAINT?.percentile ?? null;
    const tbt = extractAudit('total-blocking-time');
    const inpNumeric = typeof cruxInp === 'number' ? cruxInp : tbt.numericValue;
    const inpDisplay =
      typeof cruxInp === 'number'
        ? `${cruxInp} ms (CrUX)`
        : tbt.displayValue !== 'N/A'
          ? `${tbt.displayValue} (TBT Lab)`
          : 'N/A';

    const coreWebVitals: CoreWebVitalMetric[] = [
      {
        id: 'LCP',
        label: 'Largest Contentful Paint',
        displayValue: lcp.displayValue,
        numericValue: lcp.numericValue,
        rating: rateVital('LCP', lcp.numericValue),
      },
      {
        id: 'INP',
        label: 'Interaction to Next Paint',
        displayValue: inpDisplay,
        numericValue: inpNumeric,
        rating: rateVital('INP', inpNumeric),
      },
      {
        id: 'CLS',
        label: 'Cumulative Layout Shift',
        displayValue: cls.displayValue,
        numericValue: cls.numericValue,
        rating: rateVital('CLS', cls.numericValue),
      },
      {
        id: 'FCP',
        label: 'First Contentful Paint',
        displayValue: fcp.displayValue,
        numericValue: fcp.numericValue,
        rating: rateVital('FCP', fcp.numericValue),
      },
      {
        id: 'TTFB',
        label: 'Time to First Byte',
        displayValue: ttfb.displayValue,
        numericValue: ttfb.numericValue,
        rating: rateVital('TTFB', ttfb.numericValue),
      },
    ];

    const opportunities = Object.entries(audits)
      .filter(([, a]) => {
        const details = a.details as { type?: string } | undefined;
        return (
          details?.type === 'opportunity' &&
          typeof a.score === 'number' &&
          a.score < 0.9
        );
      })
      .slice(0, 6)
      .map(([id, a]) => ({
        id,
        title: String(a.title || id),
        displayValue: String(a.displayValue || ''),
        description: String(a.description || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'),
      }));

    return {
      id: `psi-${Date.now()}`,
      url: parsedUrl.toString(),
      strategy,
      fetchedAt: new Date().toISOString(),
      provenance: 'verified-pagespeed',
      scores: {
        performance: toPct(categories.performance?.score),
        seo: toPct(categories.seo?.score),
        accessibility: toPct(categories.accessibility?.score),
        bestPractices: toPct(categories['best-practices']?.score),
      },
      coreWebVitals,
      opportunities,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function runGscAnalyticsQuery(
  token: string,
  siteUrl: string,
  startDate: string,
  endDate: string,
  dimension: 'query' | 'page' | 'date',
  rowLimit: number
): Promise<Array<{ keys: string[]; clicks: number; impressions: number; ctr: number; position: number }>> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(
    siteUrl
  )}/searchAnalytics/query`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      startDate,
      endDate,
      dimensions: [dimension],
      rowLimit,
    }),
  });

  const data = (await res.json()) as {
    rows?: Array<Record<string, unknown>>;
    error?: { message?: string };
  };

  if (!res.ok) {
    throw new Error(
      data.error?.message || `Google Search Console API returned HTTP ${res.status}.`
    );
  }

  return (data.rows ?? [])
    .filter((row) => Array.isArray(row.keys) && typeof row.keys[0] === 'string')
    .map((row) => ({
      keys: row.keys as string[],
      clicks: Number(row.clicks) || 0,
      impressions: Number(row.impressions) || 0,
      ctr: Number(row.ctr) || 0,
      position: Number(Number(row.position || 0).toFixed(1)),
    }));
}

export async function queryGoogleSearchConsole(params: {
  siteUrl: string;
  startDate: string;
  endDate: string;
}): Promise<GscDataset> {
  const token = process.env.GSC_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new Error(
      'GSC_ACCESS_TOKEN is not configured on the server. Add an OAuth2 access token with webmasters.readonly scope to your environment variables, or import an official Search Console CSV export.'
    );
  }

  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(params.startDate) || !datePattern.test(params.endDate)) {
    throw new Error('Dates must use YYYY-MM-DD format.');
  }

  const [queryRows, pageRows, dateRows] = await Promise.all([
    runGscAnalyticsQuery(token, params.siteUrl, params.startDate, params.endDate, 'query', 50),
    runGscAnalyticsQuery(token, params.siteUrl, params.startDate, params.endDate, 'page', 50),
    runGscAnalyticsQuery(token, params.siteUrl, params.startDate, params.endDate, 'date', 90),
  ]);

  const queries: GscQueryRow[] = queryRows.map((r) => ({
    query: r.keys[0],
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr,
    position: r.position,
  }));

  const pages: GscPageRow[] = pageRows.map((r) => ({
    page: r.keys[0],
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr,
    position: r.position,
  }));

  const dates: GscDateRow[] = dateRows
    .map((r) => ({
      date: r.keys[0],
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.ctr,
      position: r.position,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    propertyUrl: params.siteUrl,
    provenance: 'verified-gsc',
    dateRangeLabel: `${params.startDate} to ${params.endDate}`,
    importedAt: new Date().toISOString(),
    queries,
    pages,
    dates,
  };
}

export async function createGitHubSeoIssue(params: {
  title: string;
  body: string;
  labels: string[];
}): Promise<{ number: number; htmlUrl: string; title: string }> {
  const token = process.env.GITHUB_TOKEN?.trim();
  const repo = process.env.GITHUB_REPOSITORY?.trim();

  if (!token || !repo) {
    throw new Error(
      'GITHUB_TOKEN and GITHUB_REPOSITORY (owner/repo) must be configured in server environment variables to open GitHub issues directly.'
    );
  }

  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('GITHUB_REPOSITORY must match "owner/repo" format.');
  }

  const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'OpenSEOIntelligence/1.0',
    },
    body: JSON.stringify({
      title: params.title.slice(0, 200),
      body: params.body.slice(0, 30_000),
      labels: params.labels.slice(0, 5),
    }),
  });

  const data = (await res.json()) as {
    number?: number;
    html_url?: string;
    title?: string;
    message?: string;
  };

  if (!res.ok || !data.html_url || typeof data.number !== 'number') {
    throw new Error(data.message || `GitHub API returned HTTP ${res.status}.`);
  }

  return {
    number: data.number,
    htmlUrl: data.html_url,
    title: data.title || params.title,
  };
}
