import { GoogleGenAI, Type } from '@google/genai';
import type {
  AiAuditInsights,
  ArticleOutline,
  ContentGapItem,
  CrawlSignals,
  KeywordSuggestion,
  SearchIntent,
  SnippetOptimizationResult,
} from '../types/seo';

const DEFAULT_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your environment secrets.'
    );
  }
  return new GoogleGenAI({ apiKey });
}

function extractTextFromInteraction(interaction: {
  output_text?: string | null;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  if (interaction.steps && Array.isArray(interaction.steps)) {
    const pieces: string[] = [];
    for (const step of interaction.steps) {
      if (step.type === 'model_output' && Array.isArray(step.content)) {
        for (const part of step.content) {
          if (part.type === 'text' && typeof part.text === 'string') {
            pieces.push(part.text);
          }
        }
      }
    }
    if (pieces.length > 0) {
      return pieces.join('').trim();
    }
  }
  return (interaction.output_text || '').trim();
}

function safeParseJson<T>(rawText: string): T {
  const fenced = rawText.match(/```json\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1] : rawText;
  const objMatch = candidate.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  const jsonStr = objMatch ? objMatch[1] : candidate;
  return JSON.parse(jsonStr) as T;
}

function normalizeIntent(val: unknown): SearchIntent {
  const s = String(val || '').toLowerCase();
  if (s.includes('transact')) return 'Transactional';
  if (s.includes('commerc')) return 'Commercial';
  if (s.includes('navig')) return 'Navigational';
  return 'Informational';
}

function normalizePriority(val: unknown): 'High' | 'Medium' | 'Low' {
  const s = String(val || '').toLowerCase();
  if (s.includes('high')) return 'High';
  if (s.includes('low')) return 'Low';
  return 'Medium';
}

export async function generateAuditAiInsights(
  signals: CrawlSignals,
  targetKeyword?: string
): Promise<AiAuditInsights> {
  const ai = getGeminiClient();

  const prompt = [
    `Analyze the following verified live crawl signals for ${signals.finalUrl}.`,
    targetKeyword ? `Target focus topic: "${targetKeyword}".` : '',
    `RULES: Never invent traffic numbers, keyword search volumes, or ranking positions. Base all recommendations strictly on the observed HTML, robots.txt, sitemap, broken link, and JSON-LD telemetry below.`,
    '',
    `Observed telemetry:`,
    `- HTTP Status: ${signals.httpStatus} (${signals.responseTimeMs} ms)`,
    `- Title (${signals.title.length} chars): ${signals.title || '(missing)'}`,
    `- Meta Description (${signals.metaDescription.length} chars): ${signals.metaDescription || '(missing)'}`,
    `- Canonical: ${signals.canonicalUrl || '(missing)'}`,
    `- H1s (${signals.h1List.length}): ${signals.h1List.join(' | ') || '(none)'}`,
    `- Word count: ${signals.wordCount}, Images missing alt: ${signals.imagesMissingAlt}/${signals.totalImages}`,
    `- Robots.txt found: ${signals.robotsTxt.found}, allows target path: ${signals.robotsTxt.allowsTargetPath}`,
    `- Sitemap found: ${signals.sitemap.found}, URL count: ${signals.sitemap.urlCount}`,
    `- Broken links found: ${signals.brokenLinks.length}/${signals.brokenLinksChecked}`,
    `- JSON-LD blocks: ${signals.structuredData.length} (types: ${signals.structuredData.flatMap((b) => b.types).join(', ') || 'none'})`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: DEFAULT_MODEL,
    input: prompt,
    system_instruction:
      'You are a senior technical SEO engineer. Return concise, specific, immediately actionable engineering recommendations in valid JSON only.',
    response_format: {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        priorityActions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              priority: { type: Type.STRING },
              area: { type: Type.STRING },
              action: { type: Type.STRING },
              expectedImpact: { type: Type.STRING },
            },
            required: ['priority', 'area', 'action', 'expectedImpact'],
          },
        },
        suggestedTitle: { type: Type.STRING },
        suggestedMetaDescription: { type: Type.STRING },
        contentOptimizationTips: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        suggestedJsonLd: { type: Type.STRING },
      },
      required: [
        'summary',
        'priorityActions',
        'suggestedTitle',
        'suggestedMetaDescription',
        'contentOptimizationTips',
        'suggestedJsonLd',
      ],
    },
  });

  const rawText = extractTextFromInteraction(interaction as never);
  const parsed = safeParseJson<{
    summary: string;
    priorityActions: Array<{
      priority: string;
      area: string;
      action: string;
      expectedImpact: string;
    }>;
    suggestedTitle: string;
    suggestedMetaDescription: string;
    contentOptimizationTips: string[];
    suggestedJsonLd: string;
  }>(rawText);

  return {
    provenance: 'ai-estimate',
    summary: String(parsed.summary || '').slice(0, 600),
    priorityActions: Array.isArray(parsed.priorityActions)
      ? parsed.priorityActions.slice(0, 6).map((item) => ({
          priority: normalizePriority(item.priority),
          area: String(item.area || 'Technical'),
          action: String(item.action || ''),
          expectedImpact: String(item.expectedImpact || ''),
        }))
      : [],
    suggestedTitle: String(parsed.suggestedTitle || signals.title).slice(0, 80),
    suggestedMetaDescription: String(
      parsed.suggestedMetaDescription || signals.metaDescription
    ).slice(0, 180),
    contentOptimizationTips: Array.isArray(parsed.contentOptimizationTips)
      ? parsed.contentOptimizationTips.slice(0, 6).map(String)
      : [],
    suggestedJsonLd: String(parsed.suggestedJsonLd || ''),
  };
}

export async function generateKeywordIntelligence(params: {
  seedTopic: string;
  targetDomain: string;
  intentFilter?: string;
}): Promise<{
  keywords: KeywordSuggestion[];
  contentGaps: ContentGapItem[];
  citations: Array<{ title: string; uri: string }>;
}> {
  const ai = getGeminiClient();

  const prompt = [
    `Perform AI SEO keyword clustering, search intent classification, and content gap analysis for the seed topic "${params.seedTopic}" and target website "${params.targetDomain}".`,
    params.intentFilter && params.intentFilter !== 'All'
      ? `Focus primarily on ${params.intentFilter} search intent.`
      : '',
    `CRITICAL RULE: Do NOT invent monthly search volume numbers, CPC figures, or synthetic ranking positions. Only provide qualitative priorityTier (High, Medium, Low), cluster grouping, search intent, content format, SERP feature observations, and rationale.`,
    `Return ONLY valid JSON matching this structure:`,
    `{`,
    `  "keywords": [{ "keyword": string, "cluster": string, "intent": "Informational"|"Commercial"|"Transactional"|"Navigational", "priorityTier": "High"|"Medium"|"Low", "contentFormat": string, "rationale": string, "serpFeatures": string[] }],`,
    `  "contentGaps": [{ "topic": string, "missingAngle": string, "recommendedPageType": string, "targetIntent": "Informational"|"Commercial"|"Transactional"|"Navigational", "priority": "High"|"Medium"|"Low" }]`,
    `}`,
    `Generate 10–12 clustered keywords across 3–4 topic clusters and 4–5 concrete content gaps.`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: DEFAULT_MODEL,
    input: prompt,
    tools: [{ type: 'google_search' }],
  });

  const rawText = extractTextFromInteraction(interaction as never);
  const parsed = safeParseJson<{
    keywords?: Array<Record<string, unknown>>;
    contentGaps?: Array<Record<string, unknown>>;
  }>(rawText);

  const citations: Array<{ title: string; uri: string }> = [];
  const steps = (interaction as { steps?: Array<Record<string, unknown>> }).steps ?? [];
  for (const step of steps) {
    if (step.type === 'google_search_result' && Array.isArray(step.result)) {
      for (const entry of step.result as Array<Record<string, unknown>>) {
        const uri = typeof entry.url === 'string' ? entry.url : typeof entry.uri === 'string' ? entry.uri : '';
        const title = typeof entry.title === 'string' ? entry.title : uri;
        if (uri && (uri.startsWith('http://') || uri.startsWith('https://'))) {
          citations.push({ title, uri });
        }
      }
    }
  }

  const keywords: KeywordSuggestion[] = (parsed.keywords ?? []).slice(0, 15).map((k, idx) => ({
    id: `kw-${Date.now()}-${idx}`,
    keyword: String(k.keyword || '').trim(),
    cluster: String(k.cluster || 'Core Topics').trim(),
    intent: normalizeIntent(k.intent),
    priorityTier: normalizePriority(k.priorityTier),
    contentFormat: String(k.contentFormat || 'Guide').trim(),
    rationale: String(k.rationale || '').trim(),
    serpFeatures: Array.isArray(k.serpFeatures) ? k.serpFeatures.slice(0, 4).map(String) : [],
    queued: false,
    provenance: 'ai-estimate',
  }));

  const contentGaps: ContentGapItem[] = (parsed.contentGaps ?? []).slice(0, 6).map((g) => ({
    topic: String(g.topic || '').trim(),
    missingAngle: String(g.missingAngle || '').trim(),
    recommendedPageType: String(g.recommendedPageType || 'Landing Page').trim(),
    targetIntent: normalizeIntent(g.targetIntent),
    priority: normalizePriority(g.priority),
  }));

  const uniqueCitations = Array.from(new Map(citations.map((c) => [c.uri, c])).values()).slice(0, 8);

  return { keywords, contentGaps, citations: uniqueCitations };
}

export async function generateArticleOutline(params: {
  keyword: string;
  intent: SearchIntent;
  targetDomain: string;
}): Promise<ArticleOutline> {
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: DEFAULT_MODEL,
    input: `Create a practical SEO article outline and content optimization checklist for target keyword "${params.keyword}" (intent: ${params.intent}) for website ${params.targetDomain}. Do not invent search volume or traffic claims.`,
    response_format: {
      type: Type.OBJECT,
      properties: {
        suggestedTitle: { type: Type.STRING },
        metaDescription: { type: Type.STRING },
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['heading', 'keyPoints'],
          },
        },
        internalLinkIdeas: { type: Type.ARRAY, items: { type: Type.STRING } },
        optimizationChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        'suggestedTitle',
        'metaDescription',
        'sections',
        'internalLinkIdeas',
        'optimizationChecklist',
      ],
    },
  });

  const parsed = safeParseJson<Omit<ArticleOutline, 'keyword' | 'targetIntent' | 'provenance'>>(
    extractTextFromInteraction(interaction as never)
  );

  return {
    keyword: params.keyword,
    targetIntent: params.intent,
    suggestedTitle: String(parsed.suggestedTitle || params.keyword),
    metaDescription: String(parsed.metaDescription || ''),
    sections: Array.isArray(parsed.sections) ? parsed.sections.slice(0, 8) : [],
    internalLinkIdeas: Array.isArray(parsed.internalLinkIdeas)
      ? parsed.internalLinkIdeas.slice(0, 6).map(String)
      : [],
    optimizationChecklist: Array.isArray(parsed.optimizationChecklist)
      ? parsed.optimizationChecklist.slice(0, 8).map(String)
      : [],
    provenance: 'ai-estimate',
  };
}

export async function generateSnippetOptimization(params: {
  query: string;
  pageUrl: string;
  position: number;
  ctr: number;
  impressions: number;
}): Promise<SnippetOptimizationResult> {
  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: DEFAULT_MODEL,
    input: `A page (${params.pageUrl}) has verified Google Search Console metrics for query "${params.query}": Position ${params.position.toFixed(1)}, CTR ${(params.ctr * 100).toFixed(2)}%, Impressions ${params.impressions}. Suggest an improved <title> (50-60 chars), <meta name="description"> (125-155 chars), concise reasoning, and an on-page optimization checklist. Do not invent projected click percentages.`,
    response_format: {
      type: Type.OBJECT,
      properties: {
        suggestedTitle: { type: Type.STRING },
        suggestedMetaDescription: { type: Type.STRING },
        reasoning: { type: Type.STRING },
        onPageChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['suggestedTitle', 'suggestedMetaDescription', 'reasoning', 'onPageChecklist'],
    },
  });

  const parsed = safeParseJson<{
    suggestedTitle: string;
    suggestedMetaDescription: string;
    reasoning: string;
    onPageChecklist: string[];
  }>(extractTextFromInteraction(interaction as never));

  return {
    query: params.query,
    pageUrl: params.pageUrl,
    suggestedTitle: String(parsed.suggestedTitle || ''),
    suggestedMetaDescription: String(parsed.suggestedMetaDescription || ''),
    reasoning: String(parsed.reasoning || ''),
    onPageChecklist: Array.isArray(parsed.onPageChecklist)
      ? parsed.onPageChecklist.slice(0, 6).map(String)
      : [],
    provenance: 'ai-estimate',
  };
}
