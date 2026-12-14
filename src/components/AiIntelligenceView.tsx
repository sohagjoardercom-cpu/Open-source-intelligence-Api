import React, { useMemo, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Search,
  Sparkles,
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
  SegmentedTabs,
  Select,
} from './ui/primitives';
import { apiRequest } from '../lib/api';
import type {
  ArticleOutline,
  KeywordResearchBundle,
  KeywordSuggestion,
  SearchIntent,
} from '../types/seo';
import { escapeCsvCell } from '../utils/gscParser';
import { isSafeHttpUrl } from '../utils/seoScoring';

interface AiIntelligenceViewProps {
  bundles: KeywordResearchBundle[];
  onAddBundle: (bundle: KeywordResearchBundle) => void;
  onToggleKeywordQueue: (bundleId: string, keywordId: string) => void;
}

type IntelTab = 'clusters' | 'gaps' | 'outline';

export function AiIntelligenceView({
  bundles,
  onAddBundle,
  onToggleKeywordQueue,
}: AiIntelligenceViewProps) {
  const [selectedBundleId, setSelectedBundleId] = useState(bundles[0]?.id || '');
  const activeBundle = bundles.find((b) => b.id === selectedBundleId) || bundles[0];

  const [seedTopic, setSeedTopic] = useState('');
  const [targetDomain, setTargetDomain] = useState('https://pe2p.com/');
  const [intentRequest, setIntentRequest] = useState<string>('All');
  const [isResearching, setIsResearching] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<IntelTab>('clusters');
  const [intentFilter, setIntentFilter] = useState<'All' | SearchIntent>('All');
  const [searchTerm, setSearchTerm] = useState('');

  const [outline, setOutline] = useState<ArticleOutline | null>(null);
  const [outlineLoadingFor, setOutlineLoadingFor] = useState<string | null>(null);
  const [outlineError, setOutlineError] = useState<string | null>(null);

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setResearchError(null);
    const trimmed = seedTopic.trim();
    if (trimmed.length < 2) {
      setResearchError('Enter a seed topic or keyword (at least 2 characters).');
      return;
    }

    setIsResearching(true);
    try {
      const result = await apiRequest<{
        keywords: KeywordSuggestion[];
        contentGaps: KeywordResearchBundle['contentGaps'];
        citations: KeywordResearchBundle['citations'];
      }>('/api/keywords', {
        method: 'POST',
        body: {
          seedTopic: trimmed,
          targetDomain: targetDomain.trim() || 'https://pe2p.com/',
          intentFilter: intentRequest,
        },
      });

      const nextBundle: KeywordResearchBundle = {
        id: `bundle-${Date.now()}`,
        seedTopic: trimmed,
        targetDomain: targetDomain.trim() || 'https://pe2p.com/',
        createdAt: new Date().toISOString(),
        provenance: 'ai-estimate',
        keywords: result.keywords,
        contentGaps: result.contentGaps,
        citations: result.citations,
      };
      onAddBundle(nextBundle);
      setSelectedBundleId(nextBundle.id);
      setSeedTopic('');
      setActiveTab('clusters');
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Keyword research failed.');
    } finally {
      setIsResearching(false);
    }
  };

  const handleGenerateOutline = async (kw: KeywordSuggestion) => {
    setOutlineLoadingFor(kw.id);
    setOutlineError(null);
    try {
      const res = await apiRequest<{ outline: ArticleOutline }>('/api/outline', {
        method: 'POST',
        body: {
          keyword: kw.keyword,
          intent: kw.intent,
          targetDomain: activeBundle?.targetDomain || 'https://pe2p.com/',
        },
      });
      setOutline(res.outline);
      setActiveTab('outline');
    } catch (err) {
      setOutlineError(err instanceof Error ? err.message : 'Failed to generate outline.');
    } finally {
      setOutlineLoadingFor(null);
    }
  };

  const filteredKeywords = useMemo(() => {
    const list = activeBundle?.keywords || [];
    return list.filter((kw) => {
      if (intentFilter !== 'All' && kw.intent !== intentFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          kw.keyword.toLowerCase().includes(q) ||
          kw.cluster.toLowerCase().includes(q) ||
          kw.contentFormat.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeBundle, intentFilter, searchTerm]);

  const queuedCount = (activeBundle?.keywords || []).filter((k) => k.queued).length;

  const handleExportCsv = () => {
    if (!activeBundle) return;
    const headers = [
      'Keyword',
      'Cluster',
      'Search Intent',
      'AI Priority Tier',
      'Content Format',
      'SERP Features',
      'Queued',
      'Data Source',
    ];
    const rows = activeBundle.keywords.map((k) =>
      [
        k.keyword,
        k.cluster,
        k.intent,
        k.priorityTier,
        k.contentFormat,
        k.serpFeatures.join(' | '),
        k.queued ? 'Yes' : 'No',
        'Gemini AI Estimate (No Fabricated Volume)',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `seo-keywords-${activeBundle.seedTopic.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Keyword Research Form */}
      <Card>
        <CardHeader>
          <CardTitle>AI SEO Intelligence & Keyword Clustering</CardTitle>
          <CardDescription>
            Uses Gemini with Google Search grounding to cluster keywords, classify search intent,
            spot content gaps, and draft article outlines. Qualitative AI estimates only — never
            invents fake search volume or ranking figures.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleResearch} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="md:col-span-5">
                <label htmlFor="seed-topic-input" className="mb-1.5 block text-xs font-medium text-slate-700">
                  Seed Topic or Keyword
                </label>
                <Input
                  id="seed-topic-input"
                  value={seedTopic}
                  onChange={(e) => setSeedTopic(e.target.value)}
                  placeholder="e.g. peer to peer digital collaboration"
                />
              </div>
              <div className="md:col-span-3">
                <label htmlFor="kw-domain-input" className="mb-1.5 block text-xs font-medium text-slate-700">
                  Target Website
                </label>
                <Input
                  id="kw-domain-input"
                  value={targetDomain}
                  onChange={(e) => setTargetDomain(e.target.value)}
                  className="font-mono text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="kw-intent-select" className="mb-1.5 block text-xs font-medium text-slate-700">
                  Intent Focus
                </label>
                <Select
                  id="kw-intent-select"
                  value={intentRequest}
                  onChange={(e) => setIntentRequest(e.target.value)}
                  className="w-full"
                >
                  <option value="All">All Intents</option>
                  <option value="Informational">Informational</option>
                  <option value="Commercial">Commercial</option>
                  <option value="Transactional">Transactional</option>
                  <option value="Navigational">Navigational</option>
                </Select>
              </div>
              <div className="flex items-end md:col-span-2">
                <Button type="submit" disabled={isResearching} className="w-full">
                  {isResearching ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Analyzing
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Research
                    </>
                  )}
                </Button>
              </div>
            </div>
            {researchError ? (
              <p role="alert" className="text-sm font-medium text-red-700">
                {researchError}
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>

      {activeBundle ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Topic: {activeBundle.seedTopic}
                </h2>
                {bundles.length > 1 ? (
                  <Select
                    aria-label="Select keyword research project"
                    value={activeBundle.id}
                    onChange={(e) => setSelectedBundleId(e.target.value)}
                    className="h-8 text-xs"
                  >
                    {bundles.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.seedTopic} ({b.keywords.length})
                      </option>
                    ))}
                  </Select>
                ) : null}
              </div>
              <ProvenanceText
                provenance="ai-estimate"
                extra={`${activeBundle.keywords.length} clustered keywords · ${queuedCount} in Content Queue · For verified traffic use Search Console`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SegmentedTabs<IntelTab>
                ariaLabel="AI SEO Intelligence sections"
                value={activeTab}
                onChange={setActiveTab}
                items={[
                  { value: 'clusters', label: 'Keyword Clusters', count: activeBundle.keywords.length },
                  { value: 'gaps', label: 'Content Gaps', count: activeBundle.contentGaps.length },
                  { value: 'outline', label: 'Article Outline' },
                ]}
              />
              <Button variant="outline" size="sm" onClick={handleExportCsv}>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
            </div>
          </div>

          {outlineError ? (
            <p role="alert" className="text-sm font-medium text-red-700">
              {outlineError}
            </p>
          ) : null}

          {/* Tab 1: Keyword Clusters */}
          {activeTab === 'clusters' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative w-full sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label="Filter keywords or clusters"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filter keywords or clusters..."
                    className="h-9 pl-9 text-sm"
                  />
                </div>
                <SegmentedTabs<'All' | SearchIntent>
                  ariaLabel="Filter by search intent"
                  value={intentFilter}
                  onChange={setIntentFilter}
                  items={[
                    { value: 'All', label: 'All' },
                    { value: 'Informational', label: 'Informational' },
                    { value: 'Commercial', label: 'Commercial' },
                    { value: 'Transactional', label: 'Transactional' },
                    { value: 'Navigational', label: 'Navigational' },
                  ]}
                />
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-y border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5">Keyword & Rationale</th>
                        <th className="px-3 py-2.5">Cluster</th>
                        <th className="px-3 py-2.5">Intent</th>
                        <th className="px-3 py-2.5">AI Priority</th>
                        <th className="px-3 py-2.5">Format</th>
                        <th className="px-5 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredKeywords.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-500">
                            No keywords match your current filter.
                          </td>
                        </tr>
                      ) : (
                        filteredKeywords.map((kw) => (
                          <tr key={kw.id} className="hover:bg-slate-50">
                            <td className="px-5 py-3.5 max-w-md">
                              <p className="font-medium text-slate-900">{kw.keyword}</p>
                              <p className="mt-0.5 text-xs text-slate-500">{kw.rationale}</p>
                              {kw.serpFeatures.length > 0 ? (
                                <p className="mt-1 text-xs text-slate-400">
                                  SERP: {kw.serpFeatures.join(' · ')}
                                </p>
                              ) : null}
                            </td>
                            <td className="px-3 py-3.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                              {kw.cluster}
                            </td>
                            <td className="px-3 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                              {kw.intent}
                            </td>
                            <td className="px-3 py-3.5 text-xs font-semibold whitespace-nowrap">
                              <span
                                className={
                                  kw.priorityTier === 'High'
                                    ? 'text-blue-700'
                                    : kw.priorityTier === 'Medium'
                                      ? 'text-slate-700'
                                      : 'text-slate-500'
                                }
                              >
                                {kw.priorityTier}
                              </span>
                            </td>
                            <td className="px-3 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                              {kw.contentFormat}
                            </td>
                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  variant={kw.queued ? 'secondary' : 'outline'}
                                  size="sm"
                                  aria-label={`${kw.queued ? 'Remove from' : 'Add to'} content queue: ${kw.keyword}`}
                                  onClick={() => onToggleKeywordQueue(activeBundle.id, kw.id)}
                                >
                                  {kw.queued ? (
                                    <>
                                      <BookmarkCheck className="h-3.5 w-3.5 text-blue-700" />
                                      Queued
                                    </>
                                  ) : (
                                    <>
                                      <BookmarkPlus className="h-3.5 w-3.5" />
                                      Queue
                                    </>
                                  )}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  disabled={outlineLoadingFor === kw.id}
                                  onClick={() => handleGenerateOutline(kw)}
                                >
                                  {outlineLoadingFor === kw.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <FileText className="h-3.5 w-3.5" />
                                  )}
                                  Outline
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {activeBundle.citations.length > 0 ? (
                  <div className="border-t border-slate-100 px-5 py-3">
                    <p className="text-xs font-medium text-slate-500 mb-1.5">
                      Google Search Grounding Sources
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      {activeBundle.citations
                        .filter((c) => isSafeHttpUrl(c.uri))
                        .map((c) => (
                          <a
                            key={c.uri}
                            href={c.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                          >
                            {c.title}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* Tab 2: Content Gaps */}
          {activeTab === 'gaps' ? (
            <Card>
              <CardHeader>
                <CardTitle>Content Gap Analysis</CardTitle>
                <CardDescription>
                  High-leverage topics and angles missing relative to search intent around{' '}
                  {activeBundle.targetDomain}.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-slate-100">
                  {activeBundle.contentGaps.map((gap, idx) => (
                    <div key={idx} className="p-5 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            gap.priority === 'High'
                              ? 'text-blue-700'
                              : gap.priority === 'Medium'
                                ? 'text-slate-700'
                                : 'text-slate-500'
                          }`}
                        >
                          {gap.priority} Priority
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-600">{gap.targetIntent}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-600">{gap.recommendedPageType}</span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900">{gap.topic}</p>
                      <p className="text-sm text-slate-600">{gap.missingAngle}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* Tab 3: Article Outline */}
          {activeTab === 'outline' ? (
            <Card>
              <CardHeader>
                <CardTitle>Article Outline & Content Optimization</CardTitle>
                <ProvenanceText provenance="ai-estimate" />
              </CardHeader>
              <CardContent>
                {!outline ? (
                  <div className="py-6 text-sm text-slate-600">
                    Select any keyword in the <strong>Keyword Clusters</strong> tab and click{' '}
                    <strong>Outline</strong> to generate a structured H2/H3 article outline,
                    internal linking plan, and on-page checklist with Gemini.
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-1.5">
                      <p className="text-xs text-slate-500">
                        Target Keyword: <strong className="text-slate-800">{outline.keyword}</strong>{' '}
                        · Intent: {outline.targetIntent}
                      </p>
                      <h3 className="text-base font-semibold text-slate-900">
                        {outline.suggestedTitle}
                      </h3>
                      <p className="text-sm text-slate-600">{outline.metaDescription}</p>
                    </div>

                    <div className="space-y-3">
                      <h4 className="text-sm font-semibold text-slate-900">Section Outline</h4>
                      <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                        {outline.sections.map((sec, idx) => (
                          <div key={idx} className="p-4">
                            <p className="text-sm font-semibold text-slate-900">
                              {idx + 1}. {sec.heading}
                            </p>
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
                              {sec.keyPoints.map((pt, pIdx) => (
                                <li key={pIdx}>{pt}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900 mb-2">
                          Internal Linking Ideas
                        </h4>
                        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-600">
                          {outline.internalLinkIdeas.map((idea, idx) => (
                            <li key={idx}>{idea}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900 mb-2">
                          On-Page Optimization Checklist
                        </h4>
                        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-600">
                          {outline.optimizationChecklist.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
