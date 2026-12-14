export type DataProvenance =
  | 'live-crawl'
  | 'verified-gsc'
  | 'verified-pagespeed'
  | 'ai-estimate'
  | 'sample-demo';

export type IssueSeverity = 'critical' | 'warning' | 'pass';

export type AuditCategory =
  | 'Technical'
  | 'On-Page'
  | 'Indexability & Links'
  | 'Structured Data';

export interface AuditIssue {
  id: string;
  category: AuditCategory;
  severity: IssueSeverity;
  title: string;
  detail: string;
  recommendation: string;
  evidence?: string;
}

export interface RobotsAnalysis {
  url: string;
  found: boolean;
  httpStatus: number;
  allowsTargetPath: boolean;
  sitemaps: string[];
  disallowCount: number;
  allowCount: number;
  rawPreview: string;
}

export interface SitemapAnalysis {
  url: string;
  found: boolean;
  httpStatus: number;
  type: 'urlset' | 'sitemapindex' | 'unknown';
  urlCount: number;
  validXml: boolean;
  sampleUrls: string[];
}

export interface LinkCheckResult {
  url: string;
  anchorText: string;
  internal: boolean;
  status: number | null;
  ok: boolean;
  error?: string;
}

export interface StructuredDataBlock {
  index: number;
  validJson: boolean;
  context?: string;
  types: string[];
  missingRecommendedFields: string[];
  error?: string;
  rawSnippet: string;
}

export interface CrawlSignals {
  requestedUrl: string;
  finalUrl: string;
  httpStatus: number;
  responseTimeMs: number;
  https: boolean;
  title: string;
  metaDescription: string;
  canonicalUrl: string;
  canonicalValid: boolean;
  robotsMeta: string;
  viewportMeta: string;
  lang: string;
  charset: string;
  h1List: string[];
  headingCounts: Record<'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6', number>;
  wordCount: number;
  totalImages: number;
  imagesMissingAlt: number;
  internalLinksCount: number;
  externalLinksCount: number;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  twitterCard: string;
  robotsTxt: RobotsAnalysis;
  sitemap: SitemapAnalysis;
  brokenLinksChecked: number;
  brokenLinks: LinkCheckResult[];
  structuredData: StructuredDataBlock[];
}

export interface AiAuditInsights {
  provenance: 'ai-estimate';
  summary: string;
  priorityActions: Array<{
    priority: 'High' | 'Medium' | 'Low';
    area: string;
    action: string;
    expectedImpact: string;
  }>;
  suggestedTitle: string;
  suggestedMetaDescription: string;
  contentOptimizationTips: string[];
  suggestedJsonLd: string;
}

export interface WebsiteAuditReport {
  id: string;
  url: string;
  targetKeyword?: string;
  auditedAt: string;
  provenance: 'live-crawl' | 'sample-demo';
  overallScore: number;
  categoryScores: Record<AuditCategory, number>;
  signals: CrawlSignals;
  issues: AuditIssue[];
  aiInsights: AiAuditInsights | null;
}

export type SearchIntent =
  | 'Informational'
  | 'Commercial'
  | 'Transactional'
  | 'Navigational';

export interface KeywordSuggestion {
  id: string;
  keyword: string;
  cluster: string;
  intent: SearchIntent;
  priorityTier: 'High' | 'Medium' | 'Low';
  contentFormat: string;
  rationale: string;
  serpFeatures: string[];
  queued: boolean;
  provenance: 'ai-estimate';
}

export interface ContentGapItem {
  topic: string;
  missingAngle: string;
  recommendedPageType: string;
  targetIntent: SearchIntent;
  priority: 'High' | 'Medium' | 'Low';
}

export interface ArticleOutline {
  keyword: string;
  suggestedTitle: string;
  metaDescription: string;
  targetIntent: SearchIntent;
  sections: Array<{
    heading: string;
    keyPoints: string[];
  }>;
  internalLinkIdeas: string[];
  optimizationChecklist: string[];
  provenance: 'ai-estimate';
}

export interface KeywordResearchBundle {
  id: string;
  seedTopic: string;
  targetDomain: string;
  createdAt: string;
  provenance: 'ai-estimate';
  keywords: KeywordSuggestion[];
  contentGaps: ContentGapItem[];
  citations: Array<{ title: string; uri: string }>;
}

export interface GscQueryRow {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number; // 0..1 ratio
  position: number;
}

export interface GscPageRow {
  page: string;
  clicks: number;
  impressions: number;
  ctr: number; // 0..1 ratio
  position: number;
}

export interface GscDateRow {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscDataset {
  propertyUrl: string;
  provenance: 'verified-gsc' | 'sample-demo';
  dateRangeLabel: string;
  importedAt: string;
  queries: GscQueryRow[];
  pages: GscPageRow[];
  dates: GscDateRow[];
}

export interface CoreWebVitalMetric {
  id: 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB';
  label: string;
  displayValue: string;
  numericValue: number | null;
  rating: 'good' | 'needs-improvement' | 'poor' | 'unavailable';
}

export interface PageSpeedReport {
  id: string;
  url: string;
  strategy: 'mobile' | 'desktop';
  fetchedAt: string;
  provenance: 'verified-pagespeed' | 'sample-demo';
  scores: {
    performance: number;
    seo: number;
    accessibility: number;
    bestPractices: number;
  };
  coreWebVitals: CoreWebVitalMetric[];
  opportunities: Array<{
    id: string;
    title: string;
    displayValue: string;
    description: string;
  }>;
}

export interface SnippetOptimizationResult {
  query: string;
  pageUrl: string;
  suggestedTitle: string;
  suggestedMetaDescription: string;
  reasoning: string;
  onPageChecklist: string[];
  provenance: 'ai-estimate';
}

export interface WorkflowConfig {
  id: string;
  name: string;
  targetUrl: string;
  sitemapUrl: string;
  branch: string;
  runDaily: boolean;
  runWeekly: boolean;
  runOnPullRequest: boolean;
  minScoreThreshold: number;
  includePageSpeed: boolean;
  includeSearchConsole: boolean;
  includeGeminiAnalysis: boolean;
  commitVersionedReports: boolean;
  createIssueOnError: boolean;
  issueLabels: string;
  updatedAt: string;
}

export interface IntegrationStatus {
  geminiConfigured: boolean;
  pageSpeedKeyConfigured: boolean;
  gscConfigured: boolean;
  githubConfigured: boolean;
  githubRepository: string | null;
  authRequired: boolean;
  authMode: 'env-passcode' | 'claimed-passcode' | 'open-preview';
}
