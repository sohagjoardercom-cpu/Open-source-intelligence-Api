import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  GitPullRequestDraft,
  Loader2,
  Play,
  Trash2,
} from 'lucide-react';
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
  Select,
} from './ui/primitives';
import { apiRequest } from '../lib/api';
import type { IssueSeverity, WebsiteAuditReport } from '../types/seo';
import { formatAuditAsMarkdown, isSafeHttpUrl } from '../utils/seoScoring';

interface WebsiteAuditViewProps {
  audits: WebsiteAuditReport[];
  selectedAuditId: string;
  isAuditing: boolean;
  auditError: string | null;
  githubConfigured: boolean;
  onSelectAudit: (id: string) => void;
  onRunAudit: (url: string, targetKeyword?: string, includeAi?: boolean) => Promise<void>;
  onDeleteAudit: (id: string) => void;
}

type AuditDetailTab = 'issues' | 'crawl' | 'links' | 'schema' | 'ai';

export function WebsiteAuditView({
  audits,
  selectedAuditId,
  isAuditing,
  auditError,
  githubConfigured,
  onSelectAudit,
  onRunAudit,
  onDeleteAudit,
}: WebsiteAuditViewProps) {
  const activeReport = audits.find((a) => a.id === selectedAuditId) || audits[0];

  const [urlInput, setUrlInput] = useState(activeReport?.url || 'https://pe2p.com/');
  const [keywordInput, setKeywordInput] = useState(activeReport?.targetKeyword || '');
  const [includeAi, setIncludeAi] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const [detailTab, setDetailTab] = useState<AuditDetailTab>('issues');
  const [severityFilter, setSeverityFilter] = useState<'all' | IssueSeverity>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [issueStatus, setIssueStatus] = useState<{
    loading: boolean;
    message: string | null;
    url?: string;
    isError?: boolean;
  }>({ loading: false, message: null });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setFormError('Please enter a public website URL (e.g. https://pe2p.com/).');
      return;
    }
    await onRunAudit(trimmed, keywordInput.trim() || undefined, includeAi);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCreateGitHubIssue = async () => {
    if (!activeReport) return;
    const criticals = activeReport.issues.filter((i) => i.severity === 'critical');
    const title = `[SEO Audit] ${activeReport.url} — Score ${activeReport.overallScore}/100 (${criticals.length} critical)`;
    const body = formatAuditAsMarkdown(activeReport);

    if (!githubConfigured) {
      await handleCopy('gh-issue-fallback', `# ${title}\n\n${body}`);
      setIssueStatus({
        loading: false,
        message:
          'GITHUB_TOKEN is not configured on the server; formatted GitHub Issue Markdown copied to your clipboard.',
        isError: false,
      });
      return;
    }

    setIssueStatus({ loading: true, message: null });
    try {
      const res = await apiRequest<{ issue: { number: number; htmlUrl: string } }>(
        '/api/github/issues',
        {
          method: 'POST',
          body: { title, body, labels: ['seo', 'automated'] },
        }
      );
      setIssueStatus({
        loading: false,
        message: `Created GitHub Issue #${res.issue.number}.`,
        url: res.issue.htmlUrl,
        isError: false,
      });
    } catch (err) {
      setIssueStatus({
        loading: false,
        message: err instanceof Error ? err.message : 'Failed to create GitHub issue.',
        isError: true,
      });
    }
  };

  const filteredIssues = (activeReport?.issues || []).filter((i) =>
    severityFilter === 'all' ? true : i.severity === severityFilter
  );

  const criticalCount = (activeReport?.issues || []).filter((i) => i.severity === 'critical').length;
  const warningCount = (activeReport?.issues || []).filter((i) => i.severity === 'warning').length;
  const passCount = (activeReport?.issues || []).filter((i) => i.severity === 'pass').length;

  return (
    <div className="space-y-6">
      {/* Audit Launcher */}
      <Card>
        <CardHeader>
          <CardTitle>Live Technical & On-Page SEO Audit</CardTitle>
          <CardDescription>
            Crawls live HTML, canonical tags, robots.txt, XML sitemap, sampled links, and JSON-LD
            structured data with optional Gemini AI recommendations.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="md:col-span-6">
                <label htmlFor="audit-url-input" className="mb-1.5 block text-xs font-medium text-slate-700">
                  Target Website URL
                </label>
                <Input
                  id="audit-url-input"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://pe2p.com/"
                  className="font-mono text-sm"
                />
              </div>
              <div className="md:col-span-4">
                <label htmlFor="audit-kw-input" className="mb-1.5 block text-xs font-medium text-slate-700">
                  Focus Topic / Keyword (Optional)
                </label>
                <Input
                  id="audit-kw-input"
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  placeholder="e.g. peer to peer platform"
                />
              </div>
              <div className="flex items-end md:col-span-2">
                <Button type="submit" disabled={isAuditing} className="w-full">
                  {isAuditing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Auditing
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      Run Audit
                    </>
                  )}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-3">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeAi}
                  onChange={(e) => setIncludeAi(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Include Gemini AI recommendations & JSON-LD suggestions
              </label>

              {audits.length > 1 ? (
                <div className="flex items-center gap-2">
                  <label htmlFor="audit-history-select" className="text-xs font-medium text-slate-500">
                    Audit History:
                  </label>
                  <Select
                    id="audit-history-select"
                    value={activeReport?.id || ''}
                    onChange={(e) => onSelectAudit(e.target.value)}
                    className="h-9 text-xs font-mono"
                  >
                    {audits.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.url} ({a.overallScore}/100 · {new Date(a.auditedAt).toLocaleDateString()})
                      </option>
                    ))}
                  </Select>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Delete audit for ${activeReport?.url}`}
                    onClick={() => activeReport && onDeleteAudit(activeReport.id)}
                  >
                    <Trash2 className="h-4 w-4 text-slate-500" />
                  </Button>
                </div>
              ) : null}
            </div>

            {formError || auditError ? (
              <p role="alert" className="text-sm font-medium text-red-700">
                {formError || auditError}
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {activeReport ? (
        <>
          {/* Report Header & Category Scores */}
          <Card>
            <CardContent className="p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="font-mono text-base font-semibold text-slate-900">
                      {activeReport.url}
                    </h2>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      HTTP {activeReport.signals.httpStatus} · {activeReport.signals.responseTimeMs} ms
                    </span>
                  </div>
                  <ProvenanceText
                    provenance={activeReport.provenance}
                    extra={`Audited ${new Date(activeReport.auditedAt).toLocaleString()}`}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadFile(
                        `seo-audit-${new Date(activeReport.auditedAt).toISOString().slice(0, 10)}.md`,
                        formatAuditAsMarkdown(activeReport),
                        'text/markdown;charset=utf-8'
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Markdown
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadFile(
                        `seo-audit-${new Date(activeReport.auditedAt).toISOString().slice(0, 10)}.json`,
                        JSON.stringify(activeReport, null, 2),
                        'application/json;charset=utf-8'
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export JSON
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={issueStatus.loading}
                    onClick={handleCreateGitHubIssue}
                  >
                    {issueStatus.loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <GitPullRequestDraft className="h-3.5 w-3.5" />
                    )}
                    Open GitHub Issue
                  </Button>
                </div>
              </div>

              {issueStatus.message ? (
                <div
                  role="status"
                  className={`mt-3 rounded-md border px-3 py-2 text-xs ${
                    issueStatus.isError
                      ? 'border-red-200 bg-red-50 text-red-800'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {issueStatus.message}{' '}
                  {issueStatus.url && isSafeHttpUrl(issueStatus.url) ? (
                    <a
                      href={issueStatus.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-blue-700 underline"
                    >
                      View Issue
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              ) : null}

              {/* Score Grid */}
              <div className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-5">
                <div>
                  <p className="text-xs text-slate-500">Overall Health</p>
                  <div className="mt-1 flex items-baseline gap-1">
                    <ScoreText score={activeReport.overallScore} size="lg" />
                    <span className="font-mono text-xs text-slate-400">/100</span>
                  </div>
                </div>
                {(['Technical', 'On-Page', 'Indexability & Links', 'Structured Data'] as const).map(
                  (category) => (
                    <div key={category}>
                      <p className="text-xs text-slate-500">{category}</p>
                      <div className="mt-1 flex items-baseline gap-1">
                        <ScoreText score={activeReport.categoryScores[category]} size="md" />
                        <span className="font-mono text-xs text-slate-400">/100</span>
                      </div>
                    </div>
                  )
                )}
              </div>
            </CardContent>
          </Card>

          {/* Sub-navigation tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedTabs<AuditDetailTab>
              ariaLabel="Audit detail sections"
              value={detailTab}
              onChange={setDetailTab}
              items={[
                { value: 'issues', label: 'Checklist & Issues', count: activeReport.issues.length },
                { value: 'crawl', label: 'Robots.txt & Sitemap' },
                {
                  value: 'links',
                  label: 'Broken Links',
                  count: activeReport.signals.brokenLinks.length,
                },
                {
                  value: 'schema',
                  label: 'Structured Data',
                  count: activeReport.signals.structuredData.length,
                },
                { value: 'ai', label: 'Gemini AI Insights' },
              ]}
            />

            {detailTab === 'issues' ? (
              <SegmentedTabs<'all' | IssueSeverity>
                ariaLabel="Filter issues by severity"
                value={severityFilter}
                onChange={setSeverityFilter}
                items={[
                  { value: 'all', label: 'All', count: activeReport.issues.length },
                  { value: 'critical', label: 'Critical', count: criticalCount },
                  { value: 'warning', label: 'Warnings', count: warningCount },
                  { value: 'pass', label: 'Passed', count: passCount },
                ]}
              />
            ) : null}
          </div>

          {/* Tab 1: Checklist & Issues */}
          {detailTab === 'issues' ? (
            <Card>
              <CardContent className="p-0">
                <div className="divide-y divide-slate-100">
                  {filteredIssues.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      No findings match the selected severity filter.
                    </div>
                  ) : (
                    filteredIssues.map((issue) => (
                      <div key={issue.id} className="flex items-start gap-3.5 px-5 py-4">
                        <div className="mt-0.5 shrink-0">
                          {issue.severity === 'critical' ? (
                            <AlertCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
                          ) : issue.severity === 'warning' ? (
                            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={`font-semibold uppercase tracking-wide ${
                                issue.severity === 'critical'
                                  ? 'text-red-700'
                                  : issue.severity === 'warning'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {issue.severity}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-500">{issue.category}</span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900">{issue.title}</p>
                          <p className="text-sm text-slate-600">{issue.detail}</p>
                          <p className="text-xs text-slate-500">
                            <span className="font-medium text-slate-700">Recommendation: </span>
                            {issue.recommendation}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* Tab 2: Robots.txt, Sitemap, Canonical & On-Page Metadata */}
          {detailTab === 'crawl' ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>On-Page & Canonical Metadata</CardTitle>
                  <CardDescription>Extracted directly from document head and body</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <dl className="divide-y divide-slate-100">
                    {[
                      {
                        label: `Title (${activeReport.signals.title.length} chars)`,
                        value: activeReport.signals.title || '(missing)',
                      },
                      {
                        label: `Meta Description (${activeReport.signals.metaDescription.length} chars)`,
                        value: activeReport.signals.metaDescription || '(missing)',
                      },
                      {
                        label: 'Canonical URL',
                        value: activeReport.signals.canonicalUrl || '(missing)',
                        mono: true,
                      },
                      {
                        label: 'Meta Robots',
                        value: activeReport.signals.robotsMeta || 'default (index, follow)',
                        mono: true,
                      },
                      {
                        label: 'Headings Distribution',
                        value: `H1: ${activeReport.signals.headingCounts.h1} · H2: ${activeReport.signals.headingCounts.h2} · H3: ${activeReport.signals.headingCounts.h3}`,
                        mono: true,
                      },
                      {
                        label: 'Word Count & Media',
                        value: `${activeReport.signals.wordCount} words · ${activeReport.signals.totalImages} images (${activeReport.signals.imagesMissingAlt} missing alt)`,
                        mono: true,
                      },
                    ].map((row) => (
                      <div key={row.label} className="py-2.5">
                        <dt className="text-xs font-medium text-slate-500">{row.label}</dt>
                        <dd
                          className={`mt-1 break-all text-slate-900 ${
                            row.mono ? 'font-mono text-xs' : 'text-sm'
                          }`}
                        >
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </CardContent>
              </Card>

              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>robots.txt Analysis</CardTitle>
                    <CardDescription className="font-mono text-xs">
                      {activeReport.signals.robotsTxt.url} · HTTP{' '}
                      {activeReport.signals.robotsTxt.httpStatus}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                      <span>
                        Target path allowed:{' '}
                        <strong
                          className={
                            activeReport.signals.robotsTxt.allowsTargetPath
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }
                        >
                          {activeReport.signals.robotsTxt.allowsTargetPath ? 'Yes' : 'Blocked'}
                        </strong>
                      </span>
                      <span className="font-mono tabular-nums">
                        Disallow: {activeReport.signals.robotsTxt.disallowCount}
                      </span>
                      <span className="font-mono tabular-nums">
                        Allow: {activeReport.signals.robotsTxt.allowCount}
                      </span>
                    </div>
                    <pre className="max-h-40 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                      {activeReport.signals.robotsTxt.rawPreview || '(robots.txt not available)'}
                    </pre>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>XML Sitemap Analysis</CardTitle>
                    <CardDescription className="font-mono text-xs">
                      {activeReport.signals.sitemap.url} · HTTP{' '}
                      {activeReport.signals.sitemap.httpStatus}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                      <span>
                        Valid XML:{' '}
                        <strong
                          className={
                            activeReport.signals.sitemap.validXml
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }
                        >
                          {activeReport.signals.sitemap.validXml ? 'Yes' : 'No'}
                        </strong>
                      </span>
                      <span className="font-mono">Type: {activeReport.signals.sitemap.type}</span>
                      <span className="font-mono tabular-nums">
                        Entries: {activeReport.signals.sitemap.urlCount}
                      </span>
                    </div>
                    {activeReport.signals.sitemap.sampleUrls.length > 0 ? (
                      <ul className="space-y-1 border-t border-slate-100 pt-2 font-mono text-xs text-slate-600">
                        {activeReport.signals.sitemap.sampleUrls.map((u) => (
                          <li key={u} className="truncate">
                            {u}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-slate-500">No sitemap entries parsed.</p>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          ) : null}

          {/* Tab 3: Broken Links */}
          {detailTab === 'links' ? (
            <Card>
              <CardHeader>
                <CardTitle>Broken Link Detection</CardTitle>
                <CardDescription>
                  Checked {activeReport.signals.brokenLinksChecked} unique sampled links ·{' '}
                  {activeReport.signals.internalLinksCount} internal /{' '}
                  {activeReport.signals.externalLinksCount} external links found on page.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {activeReport.signals.brokenLinks.length === 0 ? (
                  <div className="flex items-center gap-2.5 border-t border-slate-100 px-5 py-6 text-sm text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    No broken links detected across the {activeReport.signals.brokenLinksChecked}{' '}
                    sampled URLs.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-y border-slate-200 bg-slate-50 text-xs text-slate-500">
                        <tr>
                          <th className="px-5 py-2.5">Destination URL</th>
                          <th className="px-3 py-2.5">Anchor</th>
                          <th className="px-3 py-2.5">Scope</th>
                          <th className="px-5 py-2.5 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeReport.signals.brokenLinks.map((link) => (
                          <tr key={link.url}>
                            <td className="px-5 py-3 font-mono text-xs text-slate-900 break-all">
                              {link.url}
                            </td>
                            <td className="px-3 py-3 text-xs text-slate-600">{link.anchorText}</td>
                            <td className="px-3 py-3 text-xs text-slate-600">
                              {link.internal ? 'Internal' : 'External'}
                            </td>
                            <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-red-700">
                              {link.status ?? link.error ?? 'Error'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* Tab 4: Structured Data */}
          {detailTab === 'schema' ? (
            <Card>
              <CardHeader>
                <CardTitle>Structured Data (JSON-LD) Validation</CardTitle>
                <CardDescription>
                  Parses &lt;script type=&quot;application/ld+json&quot;&gt; blocks for syntax and
                  recommended Schema.org properties.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {activeReport.signals.structuredData.length === 0 ? (
                  <p className="text-sm text-slate-600">
                    No JSON-LD structured data blocks were detected on this URL. Review the Gemini
                    AI Insights tab for a ready-to-paste Schema.org template.
                  </p>
                ) : (
                  activeReport.signals.structuredData.map((block) => (
                    <div
                      key={block.index}
                      className="rounded-md border border-slate-200 p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900">
                          Block #{block.index + 1} · Types:{' '}
                          <span className="font-mono">{block.types.join(', ') || 'None'}</span>
                        </span>
                        <span
                          className={`font-semibold ${
                            block.validJson && block.missingRecommendedFields.length === 0
                              ? 'text-emerald-700'
                              : block.validJson
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {!block.validJson
                            ? 'Invalid JSON'
                            : block.missingRecommendedFields.length > 0
                              ? `Missing: ${block.missingRecommendedFields.join(', ')}`
                              : 'Valid Schema.org'}
                        </span>
                      </div>
                      {block.error ? (
                        <p className="text-xs text-red-700">{block.error}</p>
                      ) : null}
                      <pre className="overflow-x-auto rounded bg-slate-50 p-3 font-mono text-xs text-slate-700">
                        {block.rawSnippet}
                      </pre>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* Tab 5: Gemini AI Insights */}
          {detailTab === 'ai' ? (
            <Card>
              <CardHeader>
                <CardTitle>Gemini AI SEO Recommendations</CardTitle>
                <ProvenanceText
                  provenance="ai-estimate"
                  extra="Generated from observed crawl telemetry · No fabricated traffic claims"
                />
              </CardHeader>
              <CardContent className="space-y-6">
                {!activeReport.aiInsights ? (
                  <p className="text-sm text-slate-600">
                    AI insights were skipped or unavailable for this audit. Re-run with Gemini AI
                    enabled to generate prioritized engineering actions and JSON-LD markup.
                  </p>
                ) : (
                  <>
                    <p className="text-sm leading-relaxed text-slate-700">
                      {activeReport.aiInsights.summary}
                    </p>

                    {/* SERP Preview */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-500">
                          Suggested Google SERP Snippet (AI Estimate)
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            handleCopy(
                              'meta-tags',
                              `<title>${activeReport.aiInsights?.suggestedTitle}</title>\n<meta name="description" content="${activeReport.aiInsights?.suggestedMetaDescription}" />`
                            )
                          }
                        >
                          {copiedId === 'meta-tags' ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copy Meta Tags
                            </>
                          )}
                        </Button>
                      </div>
                      <p className="font-mono text-xs text-slate-500">{activeReport.url}</p>
                      <p className="text-base font-medium text-blue-800">
                        {activeReport.aiInsights.suggestedTitle}
                      </p>
                      <p className="text-sm text-slate-700">
                        {activeReport.aiInsights.suggestedMetaDescription}
                      </p>
                    </div>

                    {/* Priority Actions */}
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-slate-900">Prioritized Actions</h3>
                      <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                        {activeReport.aiInsights.priorityActions.map((act, idx) => (
                          <div key={idx} className="p-3.5 space-y-1">
                            <div className="flex items-center gap-2 text-xs">
                              <span
                                className={`font-semibold ${
                                  act.priority === 'High'
                                    ? 'text-red-700'
                                    : act.priority === 'Medium'
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                {act.priority} Priority
                              </span>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className="text-slate-500">{act.area}</span>
                            </div>
                            <p className="text-sm font-medium text-slate-900">{act.action}</p>
                            <p className="text-xs text-slate-600">{act.expectedImpact}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Content Tips + Suggested JSON-LD */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                      <div className="space-y-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Content Optimization Suggestions
                        </h3>
                        <ul className="space-y-2 text-sm text-slate-700 list-disc pl-5">
                          {activeReport.aiInsights.contentOptimizationTips.map((tip, idx) => (
                            <li key={idx}>{tip}</li>
                          ))}
                        </ul>
                      </div>
                      {activeReport.aiInsights.suggestedJsonLd ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-slate-900">
                              Suggested JSON-LD Schema
                            </h3>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                handleCopy(
                                  'json-ld',
                                  activeReport.aiInsights?.suggestedJsonLd || ''
                                )
                              }
                            >
                              {copiedId === 'json-ld' ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  Copy JSON-LD
                                </>
                              )}
                            </Button>
                          </div>
                          <pre className="max-h-56 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                            {activeReport.aiInsights.suggestedJsonLd}
                          </pre>
                        </div>
                      ) : null}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
