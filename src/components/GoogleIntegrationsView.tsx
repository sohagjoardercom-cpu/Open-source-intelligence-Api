import React, { useMemo, useRef, useState } from 'react';
import {
  Gauge,
  Loader2,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  ProvenanceText,
  ScoreText,
  SegmentedTabs,
} from './ui/primitives';
import { apiRequest } from '../lib/api';
import type {
  GscDataset,
  PageSpeedReport,
  SnippetOptimizationResult,
} from '../types/seo';
import {
  findCtrAnomalies,
  findStrikingDistanceQueries,
  parseGscCsv,
  summarizeGscDataset,
} from '../utils/gscParser';

interface GoogleIntegrationsViewProps {
  gscDataset: GscDataset;
  gscConfigured: boolean;
  pageSpeedReport: PageSpeedReport;
  onUpdateGscDataset: (dataset: GscDataset) => void;
  onUpdatePageSpeed: (report: PageSpeedReport) => void;
}

type GscTableTab = 'queries' | 'pages' | 'striking' | 'ctr';

export function GoogleIntegrationsView({
  gscDataset,
  gscConfigured,
  pageSpeedReport,
  onUpdateGscDataset,
  onUpdatePageSpeed,
}: GoogleIntegrationsViewProps) {
  // PageSpeed Insights state
  const [psiUrl, setPsiUrl] = useState(pageSpeedReport.url || 'https://pe2p.com/');
  const [psiStrategy, setPsiStrategy] = useState<'mobile' | 'desktop'>(pageSpeedReport.strategy);
  const [psiLoading, setPsiLoading] = useState(false);
  const [psiError, setPsiError] = useState<string | null>(null);

  // Search Console state
  const [propertyUrl, setPropertyUrl] = useState(gscDataset.propertyUrl || 'https://pe2p.com/');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date(Date.now() - 28 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [gscLoading, setGscLoading] = useState(false);
  const [gscError, setGscError] = useState<string | null>(null);
  const [gscTab, setGscTab] = useState<GscTableTab>('queries');
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Gemini Snippet Optimization for GSC opportunities
  const [snippetOpt, setSnippetOpt] = useState<SnippetOptimizationResult | null>(null);
  const [snippetLoadingQuery, setSnippetLoadingQuery] = useState<string | null>(null);
  const [snippetError, setSnippetError] = useState<string | null>(null);

  const summary = useMemo(() => summarizeGscDataset(gscDataset), [gscDataset]);
  const strikingQueries = useMemo(
    () => findStrikingDistanceQueries(gscDataset.queries, 100),
    [gscDataset.queries]
  );
  const ctrAnomalies = useMemo(
    () => findCtrAnomalies(gscDataset.queries, 150),
    [gscDataset.queries]
  );

  const handleRunPageSpeed = async (e: React.FormEvent) => {
    e.preventDefault();
    setPsiError(null);
    setPsiLoading(true);
    try {
      const res = await apiRequest<{ report: PageSpeedReport }>('/api/pagespeed', {
        method: 'POST',
        body: { url: psiUrl.trim(), strategy: psiStrategy },
      });
      onUpdatePageSpeed(res.report);
    } catch (err) {
      setPsiError(err instanceof Error ? err.message : 'PageSpeed Insights check failed.');
    } finally {
      setPsiLoading(false);
    }
  };

  const handleSyncGscApi = async (e: React.FormEvent) => {
    e.preventDefault();
    setGscError(null);
    setImportNotice(null);
    setGscLoading(true);
    try {
      const res = await apiRequest<{ dataset: GscDataset }>('/api/gsc/query', {
        method: 'POST',
        body: { siteUrl: propertyUrl.trim(), startDate, endDate },
      });
      onUpdateGscDataset(res.dataset);
      setImportNotice('Synced verified metrics from Google Search Console API.');
    } catch (err) {
      setGscError(err instanceof Error ? err.message : 'Google Search Console sync failed.');
    } finally {
      setGscLoading(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setGscError(null);
    setImportNotice(null);
    try {
      const text = await file.text();
      const parsed = parseGscCsv(text);
      const next: GscDataset = {
        ...gscDataset,
        propertyUrl: propertyUrl.trim() || gscDataset.propertyUrl,
        provenance: 'verified-gsc',
        dateRangeLabel: `Imported from ${file.name}`,
        importedAt: new Date().toISOString(),
        queries: parsed.kind === 'queries' ? parsed.queries : gscDataset.queries,
        pages: parsed.kind === 'pages' ? parsed.pages : gscDataset.pages,
        dates: parsed.kind === 'dates' ? parsed.dates : gscDataset.dates,
      };
      onUpdateGscDataset(next);
      setImportNotice(
        `Imported ${
          parsed.kind === 'queries'
            ? `${parsed.queries.length} queries`
            : parsed.kind === 'pages'
              ? `${parsed.pages.length} pages`
              : `${parsed.dates.length} daily records`
        } from ${file.name}.`
      );
    } catch (err) {
      setGscError(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleOptimizeSnippet = async (row: {
    query: string;
    position: number;
    ctr: number;
    impressions: number;
  }) => {
    setSnippetLoadingQuery(row.query);
    setSnippetError(null);
    try {
      const res = await apiRequest<{ optimization: SnippetOptimizationResult }>(
        '/api/optimize-snippet',
        {
          method: 'POST',
          body: {
            query: row.query,
            pageUrl: propertyUrl.trim() || 'https://pe2p.com/',
            position: row.position,
            ctr: row.ctr,
            impressions: row.impressions,
          },
        }
      );
      setSnippetOpt(res.optimization);
    } catch (err) {
      setSnippetError(err instanceof Error ? err.message : 'Snippet optimization failed.');
    } finally {
      setSnippetLoadingQuery(null);
    }
  };

  const ratingStyle = (rating: string) => {
    if (rating === 'good') return 'text-emerald-700';
    if (rating === 'needs-improvement') return 'text-amber-700';
    if (rating === 'poor') return 'text-red-700';
    return 'text-slate-500';
  };

  const ratingLabel = (rating: string) => {
    if (rating === 'good') return 'Good';
    if (rating === 'needs-improvement') return 'Needs Improvement';
    if (rating === 'poor') return 'Poor';
    return 'Unavailable';
  };

  return (
    <div className="space-y-6">
      {/* SECTION 1: Google PageSpeed Insights & Core Web Vitals */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <CardTitle>Google PageSpeed Insights & Core Web Vitals</CardTitle>
              <ProvenanceText
                provenance={pageSpeedReport.provenance}
                extra={`${pageSpeedReport.url} · ${pageSpeedReport.strategy} · ${new Date(
                  pageSpeedReport.fetchedAt
                ).toLocaleString()}`}
                className="mt-1"
              />
            </div>

            <form
              onSubmit={handleRunPageSpeed}
              className="flex flex-wrap items-center gap-2"
            >
              <label htmlFor="psi-url-input" className="sr-only">
                PageSpeed target URL
              </label>
              <Input
                id="psi-url-input"
                value={psiUrl}
                onChange={(e) => setPsiUrl(e.target.value)}
                placeholder="https://pe2p.com/"
                className="w-56 font-mono text-xs"
              />
              <SegmentedTabs<'mobile' | 'desktop'>
                ariaLabel="PageSpeed device strategy"
                value={psiStrategy}
                onChange={setPsiStrategy}
                items={[
                  { value: 'mobile', label: 'Mobile' },
                  { value: 'desktop', label: 'Desktop' },
                ]}
              />
              <Button type="submit" size="sm" disabled={psiLoading}>
                {psiLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Testing...
                  </>
                ) : (
                  <>
                    <Gauge className="h-3.5 w-3.5" />
                    Run PageSpeed
                  </>
                )}
              </Button>
            </form>
          </div>
          {psiError ? (
            <p role="alert" className="mt-2 text-sm font-medium text-red-700">
              {psiError}
            </p>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-6">
          {/* 4 Lighthouse Category Scores */}
          <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
            {[
              { label: 'Performance', value: pageSpeedReport.scores.performance },
              { label: 'SEO', value: pageSpeedReport.scores.seo },
              { label: 'Accessibility', value: pageSpeedReport.scores.accessibility },
              { label: 'Best Practices', value: pageSpeedReport.scores.bestPractices },
            ].map((cat) => (
              <div key={cat.label}>
                <p className="text-xs text-slate-500">{cat.label}</p>
                <div className="mt-1 flex items-baseline gap-1">
                  <ScoreText score={cat.value} size="lg" />
                  <span className="font-mono text-xs text-slate-400">/100</span>
                </div>
              </div>
            ))}
          </div>

          {/* 5 Core Web Vitals */}
          <div className="border-t border-slate-100 pt-4">
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Core Web Vitals
            </h4>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              {pageSpeedReport.coreWebVitals.map((vital) => (
                <div key={vital.id} className="rounded-md border border-slate-200 p-3">
                  <p className="font-mono text-xs font-semibold text-slate-500">{vital.id}</p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {vital.displayValue}
                  </p>
                  <p className={`mt-1 text-xs font-medium ${ratingStyle(vital.rating)}`}>
                    {ratingLabel(vital.rating)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {pageSpeedReport.opportunities.length > 0 ? (
            <div className="border-t border-slate-100 pt-4">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Top Speed Opportunities
              </h4>
              <div className="divide-y divide-slate-100">
                {pageSpeedReport.opportunities.map((opp) => (
                  <div key={opp.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{opp.title}</p>
                      <p className="text-xs text-slate-500">{opp.description}</p>
                    </div>
                    {opp.displayValue ? (
                      <span className="shrink-0 font-mono text-xs font-medium text-amber-700">
                        {opp.displayValue}
                      </span>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* SECTION 2: Google Search Console Performance */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-1">
              <CardTitle>Google Search Console Performance</CardTitle>
              <ProvenanceText
                provenance={gscDataset.provenance}
                extra={gscDataset.dateRangeLabel}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvUpload}
                className="hidden"
                aria-label="Import Google Search Console CSV export"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Import GSC CSV
              </Button>
            </div>
          </div>

          {/* Live GSC API sync form */}
          <form
            onSubmit={handleSyncGscApi}
            className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-12"
          >
            <div className="sm:col-span-5">
              <label htmlFor="gsc-property-url" className="sr-only">
                Search Console Property URL
              </label>
              <Input
                id="gsc-property-url"
                value={propertyUrl}
                onChange={(e) => setPropertyUrl(e.target.value)}
                placeholder="https://pe2p.com/"
                className="h-9 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="gsc-start-date" className="sr-only">
                Start date
              </label>
              <Input
                id="gsc-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="gsc-end-date" className="sr-only">
                End date
              </label>
              <Input
                id="gsc-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <Button
                type="submit"
                size="sm"
                variant={gscConfigured ? 'default' : 'secondary'}
                disabled={gscLoading}
                className="h-9 w-full"
              >
                {gscLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sync Live GSC API
              </Button>
            </div>
          </form>

          {importNotice ? (
            <p role="status" className="mt-2 text-xs font-medium text-emerald-700">
              {importNotice}
            </p>
          ) : null}
          {gscError ? (
            <p role="alert" className="mt-2 text-xs font-medium text-red-700">
              {gscError}
            </p>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-6">
          {/* 4 GSC Summary KPIs */}
          <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">Total Clicks</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {summary.totalClicks.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Total Impressions</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {summary.totalImpressions.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Average CTR</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {(summary.avgCtr * 100).toFixed(2)}%
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Average Position</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-700">
                {summary.avgPosition}
              </p>
            </div>
          </div>

          {/* Trend Chart */}
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={gscDataset.dates} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickFormatter={(v: string) => v.slice(5)}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  width={42}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }}
                />
                <Area
                  yAxisId="right"
                  type="monotone"
                  dataKey="impressions"
                  name="Impressions"
                  stroke="#94a3b8"
                  fill="#f1f5f9"
                  strokeWidth={1.5}
                />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="clicks"
                  name="Clicks"
                  stroke="#2563eb"
                  fill="#dbeafe"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {/* Dimension Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <SegmentedTabs<GscTableTab>
              ariaLabel="Search Console report dimensions"
              value={gscTab}
              onChange={setGscTab}
              items={[
                { value: 'queries', label: 'Top Queries', count: gscDataset.queries.length },
                { value: 'pages', label: 'Top Pages', count: gscDataset.pages.length },
                { value: 'striking', label: 'Striking Distance', count: strikingQueries.length },
                { value: 'ctr', label: 'CTR Opportunities', count: ctrAnomalies.length },
              ]}
            />
          </div>

          {snippetError ? (
            <p role="alert" className="text-xs font-medium text-red-700">
              {snippetError}
            </p>
          ) : null}

          {snippetOpt ? (
            <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <ProvenanceText
                  provenance="ai-estimate"
                  extra={`Snippet optimization for "${snippetOpt.query}"`}
                />
                <Button variant="ghost" size="sm" onClick={() => setSnippetOpt(null)}>
                  Dismiss
                </Button>
              </div>
              <p className="text-sm font-semibold text-blue-800">{snippetOpt.suggestedTitle}</p>
              <p className="text-sm text-slate-700">{snippetOpt.suggestedMetaDescription}</p>
              <p className="text-xs text-slate-600">{snippetOpt.reasoning}</p>
              {snippetOpt.onPageChecklist.length > 0 ? (
                <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1 pt-1">
                  {snippetOpt.onPageChecklist.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {/* Tables */}
          <div className="overflow-x-auto rounded-md border border-slate-200">
            {gscTab === 'pages' ? (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Page URL</th>
                    <th className="px-3 py-2.5 text-right">Clicks</th>
                    <th className="px-3 py-2.5 text-right">Impressions</th>
                    <th className="px-3 py-2.5 text-right">CTR</th>
                    <th className="px-4 py-2.5 text-right">Position</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gscDataset.pages.map((row) => (
                    <tr key={row.page} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs text-slate-900">{row.page}</td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                        {row.clicks.toLocaleString()}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                        {row.impressions.toLocaleString()}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                        {(row.ctr * 100).toFixed(2)}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                        {row.position.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Query</th>
                    <th className="px-3 py-2.5 text-right">Clicks</th>
                    <th className="px-3 py-2.5 text-right">Impressions</th>
                    <th className="px-3 py-2.5 text-right">CTR</th>
                    <th className="px-3 py-2.5 text-right">Position</th>
                    <th className="px-4 py-2.5 text-right">AI Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(gscTab === 'queries'
                    ? gscDataset.queries
                    : gscTab === 'striking'
                      ? strikingQueries
                      : ctrAnomalies
                  ).map((row) => (
                    <tr key={row.query} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">{row.query}</td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                        {row.clicks.toLocaleString()}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                        {row.impressions.toLocaleString()}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                        {(row.ctr * 100).toFixed(2)}%
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                        {row.position.toFixed(1)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={snippetLoadingQuery === row.query}
                          onClick={() => handleOptimizeSnippet(row)}
                        >
                          {snippetLoadingQuery === row.query ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          Optimize Snippet
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
