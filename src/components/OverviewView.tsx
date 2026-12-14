import React, { useState } from 'react';
import { ArrowRight, ExternalLink, Loader2, Play, ShieldCheck } from 'lucide-react';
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
} from './ui/primitives';
import type {
  GscDataset,
  IntegrationStatus,
  KeywordResearchBundle,
  PageSpeedReport,
  WebsiteAuditReport,
} from '../types/seo';
import { findStrikingDistanceQueries, summarizeGscDataset } from '../utils/gscParser';
import { isSafeHttpUrl } from '../utils/seoScoring';

export type NavSection = 'overview' | 'audit' | 'intelligence' | 'google' | 'github';

interface OverviewViewProps {
  audits: WebsiteAuditReport[];
  keywordBundles: KeywordResearchBundle[];
  gscDataset: GscDataset;
  pageSpeedReport: PageSpeedReport;
  status: IntegrationStatus | null;
  isAuditing: boolean;
  auditError: string | null;
  onRunAudit: (url: string, targetKeyword?: string) => Promise<void>;
  onSelectAudit: (auditId: string) => void;
  onNavigate: (section: NavSection) => void;
}

export function OverviewView({
  audits,
  keywordBundles,
  gscDataset,
  pageSpeedReport,
  status,
  isAuditing,
  auditError,
  onRunAudit,
  onSelectAudit,
  onNavigate,
}: OverviewViewProps) {
  const [quickUrl, setQuickUrl] = useState(audits[0]?.url || 'https://pe2p.com/');
  const [formError, setFormError] = useState<string | null>(null);

  const latestAudit = audits[0];
  const criticalCount = latestAudit
    ? latestAudit.issues.filter((i) => i.severity === 'critical').length
    : 0;
  const warningCount = latestAudit
    ? latestAudit.issues.filter((i) => i.severity === 'warning').length
    : 0;

  const totalKeywords = keywordBundles.reduce((sum, b) => sum + b.keywords.length, 0);
  const queuedKeywords = keywordBundles.reduce(
    (sum, b) => sum + b.keywords.filter((k) => k.queued).length,
    0
  );

  const gscSummary = summarizeGscDataset(gscDataset);
  const strikingOpportunities = findStrikingDistanceQueries(gscDataset.queries, 100).slice(0, 4);

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = quickUrl.trim();
    if (!trimmed) {
      setFormError('Enter a website URL to audit.');
      return;
    }
    await onRunAudit(trimmed);
  };

  return (
    <div className="space-y-6">
      {/* Quick Audit Action Bar */}
      <Card>
        <CardContent className="p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                SEO Automation Workspace
              </h1>
              <p className="text-sm text-slate-600">
                Run live technical audits, inspect official Google PageSpeed & Search Console data,
                and automate GitHub checks for{' '}
                <span className="font-mono text-slate-900">https://pe2p.com/</span>.
              </p>
            </div>

            <form
              onSubmit={handleQuickSubmit}
              className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto lg:min-w-[460px]"
            >
              <label htmlFor="quick-audit-url" className="sr-only">
                Target website URL
              </label>
              <Input
                id="quick-audit-url"
                value={quickUrl}
                onChange={(e) => setQuickUrl(e.target.value)}
                placeholder="https://pe2p.com/"
                className="font-mono text-sm"
              />
              <Button type="submit" disabled={isAuditing}>
                {isAuditing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Auditing...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Run Live Audit
                  </>
                )}
              </Button>
            </form>
          </div>
          {formError || auditError ? (
            <p role="alert" className="mt-3 text-sm font-medium text-red-700">
              {formError || auditError}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* Top 4 KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Latest SEO Health Score</p>
            <div className="mt-2 flex items-baseline gap-2">
              <ScoreText score={latestAudit?.overallScore ?? 0} size="lg" />
              <span className="font-mono text-xs text-slate-500">/ 100</span>
            </div>
            <p className="mt-2 text-xs text-slate-600 tabular-nums">
              {criticalCount} critical · {warningCount} warnings
            </p>
            <ProvenanceText
              provenance={latestAudit?.provenance ?? 'sample-demo'}
              className="mt-2"
            />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">PageSpeed Mobile Performance</p>
            <div className="mt-2 flex items-baseline gap-2">
              <ScoreText score={pageSpeedReport.scores.performance} size="lg" />
              <span className="font-mono text-xs text-slate-500">/ 100</span>
            </div>
            <p className="mt-2 text-xs text-slate-600 tabular-nums">
              SEO {pageSpeedReport.scores.seo} · LCP{' '}
              {pageSpeedReport.coreWebVitals.find((m) => m.id === 'LCP')?.displayValue ?? 'N/A'}
            </p>
            <ProvenanceText provenance={pageSpeedReport.provenance} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">Search Console Clicks</p>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-bold tabular-nums text-slate-900">
                {gscSummary.totalClicks.toLocaleString()}
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                Avg Pos {gscSummary.avgPosition}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-600 tabular-nums">
              {gscSummary.totalImpressions.toLocaleString()} impressions ·{' '}
              {(gscSummary.avgCtr * 100).toFixed(2)}% CTR
            </p>
            <ProvenanceText provenance={gscDataset.provenance} className="mt-2" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500">AI Keyword Clusters</p>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-bold tabular-nums text-slate-900">
                {totalKeywords}
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {queuedKeywords} queued
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              Intent classified · Zero fabricated volumes
            </p>
            <ProvenanceText provenance="ai-estimate" className="mt-2" />
          </CardContent>
        </Card>
      </div>

      {/* Main Split: Search Trend Chart + API Integration Readiness */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Search Clicks & Impressions Trend</CardTitle>
              <CardDescription className="mt-1">
                {gscDataset.propertyUrl} · {gscDataset.dateRangeLabel}
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate('google')}>
              Open Search Console
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={gscDataset.dates}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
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
                    contentStyle={{
                      borderRadius: 8,
                      border: '1px solid #e2e8f0',
                      fontSize: 12,
                    }}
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
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Official API & CI Status</CardTitle>
            <CardDescription>Server-side environment bindings (never exposed to browser)</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {[
                {
                  name: 'Gemini Interactions API',
                  ready: status?.geminiConfigured ?? false,
                  detail: status?.geminiConfigured
                    ? 'Connected via server env'
                    : 'Set GEMINI_API_KEY secret',
                },
                {
                  name: 'PageSpeed Insights v5',
                  ready: true,
                  detail: status?.pageSpeedKeyConfigured
                    ? 'Official API key active'
                    : 'Official free quota active',
                },
                {
                  name: 'Google Search Console',
                  ready: status?.gscConfigured ?? false,
                  detail: status?.gscConfigured
                    ? 'OAuth token configured'
                    : 'CSV import ready · API optional',
                },
                {
                  name: 'GitHub REST & Actions',
                  ready: status?.githubConfigured ?? false,
                  detail: status?.githubRepository
                    ? status.githubRepository
                    : 'YAML generator ready · Token optional',
                },
              ].map((item) => (
                <div key={item.name} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">{item.name}</p>
                    <p className="truncate text-xs text-slate-500">{item.detail}</p>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-semibold ${
                      item.ready ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {item.ready ? 'Ready' : 'Optional'}
                  </span>
                </div>
              ))}
            </div>
            <div className="pt-2">
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => onNavigate('github')}
              >
                <ShieldCheck className="h-4 w-4" />
                Configure GitHub Actions Pipeline
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Split: Audit History + Striking Distance Opportunities */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Audit History</CardTitle>
              <CardDescription>Click any audit run to inspect technical & AI findings</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('audit')}>
              View All
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">URL</th>
                    <th className="px-3 py-2.5 text-right">Score</th>
                    <th className="px-3 py-2.5 text-right">Issues</th>
                    <th className="px-5 py-2.5 text-right">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {audits.slice(0, 6).map((audit) => {
                    const crit = audit.issues.filter((i) => i.severity === 'critical').length;
                    const warn = audit.issues.filter((i) => i.severity === 'warning').length;
                    return (
                      <tr key={audit.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectAudit(audit.id);
                              onNavigate('audit');
                            }}
                            className="font-mono text-xs font-medium text-blue-700 hover:underline text-left cursor-pointer"
                          >
                            {audit.url}
                          </button>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {new Date(audit.auditedAt).toLocaleString()}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <ScoreText score={audit.overallScore} size="sm" />
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-600">
                          {crit}C / {warn}W
                        </td>
                        <td className="px-5 py-3 text-right text-xs text-slate-600">
                          {audit.provenance === 'live-crawl' ? 'Live Crawl' : 'Sample'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Striking Distance Queries (Pos 4–15)</CardTitle>
              <CardDescription>
                Queries closest to top-3 visibility ·{' '}
                {gscDataset.provenance === 'verified-gsc' ? 'Verified GSC' : 'Sample Demo Format'}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('google')}>
              Optimize
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Query</th>
                    <th className="px-3 py-2.5 text-right">Impr.</th>
                    <th className="px-3 py-2.5 text-right">CTR</th>
                    <th className="px-5 py-2.5 text-right">Pos.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {strikingOpportunities.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-5 py-6 text-center text-sm text-slate-500">
                        No striking-distance queries in current dataset.
                      </td>
                    </tr>
                  ) : (
                    strikingOpportunities.map((row) => (
                      <tr key={row.query} className="hover:bg-slate-50">
                        <td className="px-5 py-3 font-medium text-slate-900">{row.query}</td>
                        <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {row.impressions.toLocaleString()}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {(row.ctr * 100).toFixed(2)}%
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs font-semibold tabular-nums text-blue-700">
                          {row.position.toFixed(1)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {isSafeHttpUrl(latestAudit?.url || '') ? (
              <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
                <span>Primary monitored property</span>
                <a
                  href={latestAudit.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-blue-700 hover:underline"
                >
                  {latestAudit.url}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
