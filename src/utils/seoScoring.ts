import type {
  AuditCategory,
  AuditIssue,
  CrawlSignals,
  StructuredDataBlock,
  WebsiteAuditReport,
} from '../types/seo';

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeTargetUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateStructuredDataBlocks(rawBlocks: string[]): StructuredDataBlock[] {
  return rawBlocks.map((raw, index) => {
    const trimmed = raw.trim();
    const rawSnippet = trimmed.slice(0, 220);
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown> | Array<Record<string, unknown>>;
      const nodes: Array<Record<string, unknown>> = [];

      const collect = (item: unknown) => {
        if (!item || typeof item !== 'object') return;
        if (Array.isArray(item)) {
          item.forEach(collect);
          return;
        }
        const record = item as Record<string, unknown>;
        if (Array.isArray(record['@graph'])) {
          record['@graph'].forEach(collect);
        }
        if (record['@type']) {
          nodes.push(record);
        }
      };

      collect(parsed);
      const topObj = Array.isArray(parsed) ? parsed[0] : parsed;
      const context =
        topObj && typeof topObj === 'object' && typeof topObj['@context'] === 'string'
          ? topObj['@context']
          : undefined;

      const types = Array.from(
        new Set(
          nodes.flatMap((node) => {
            const t = node['@type'];
            if (typeof t === 'string') return [t];
            if (Array.isArray(t)) return t.filter((v): v is string => typeof v === 'string');
            return [];
          })
        )
      );

      const missingRecommendedFields: string[] = [];
      if (!context) {
        missingRecommendedFields.push('@context');
      }
      if (types.length === 0) {
        missingRecommendedFields.push('@type');
      }

      for (const node of nodes) {
        const typeList = Array.isArray(node['@type'])
          ? node['@type']
          : typeof node['@type'] === 'string'
            ? [node['@type']]
            : [];

        if (typeList.includes('Organization') && !node.name) {
          missingRecommendedFields.push('Organization.name');
        }
        if (typeList.includes('WebSite') && !node.url) {
          missingRecommendedFields.push('WebSite.url');
        }
        if (
          (typeList.includes('Article') || typeList.includes('BlogPosting')) &&
          (!node.headline || !node.author)
        ) {
          if (!node.headline) missingRecommendedFields.push('Article.headline');
          if (!node.author) missingRecommendedFields.push('Article.author');
        }
        if (typeList.includes('BreadcrumbList') && !node.itemListElement) {
          missingRecommendedFields.push('BreadcrumbList.itemListElement');
        }
      }

      return {
        index,
        validJson: true,
        context,
        types,
        missingRecommendedFields: Array.from(new Set(missingRecommendedFields)),
        rawSnippet,
      };
    } catch (err) {
      return {
        index,
        validJson: false,
        types: [],
        missingRecommendedFields: [],
        error: err instanceof Error ? err.message : 'Invalid JSON-LD syntax',
        rawSnippet,
      };
    }
  });
}

export function evaluateAuditSignals(signals: CrawlSignals): {
  overallScore: number;
  categoryScores: Record<AuditCategory, number>;
  issues: AuditIssue[];
} {
  const issues: AuditIssue[] = [];
  const deductions: Record<AuditCategory, number> = {
    Technical: 0,
    'On-Page': 0,
    'Indexability & Links': 0,
    'Structured Data': 0,
  };

  const addIssue = (issue: AuditIssue, penalty: number) => {
    issues.push(issue);
    deductions[issue.category] = Math.min(100, deductions[issue.category] + penalty);
  };

  // --- TECHNICAL SEO ---
  if (signals.httpStatus >= 200 && signals.httpStatus < 300) {
    addIssue(
      {
        id: 'tech-http-status',
        category: 'Technical',
        severity: 'pass',
        title: `HTTP ${signals.httpStatus} OK response`,
        detail: `Target responded with status ${signals.httpStatus} in ${signals.responseTimeMs} ms.`,
        recommendation: 'Keep origin response status healthy and monitor uptime via scheduled checks.',
      },
      0
    );
  } else {
    addIssue(
      {
        id: 'tech-http-status',
        category: 'Technical',
        severity: 'critical',
        title: `Non-200 HTTP status (${signals.httpStatus})`,
        detail: `The audited page returned HTTP ${signals.httpStatus}, which may block search engine indexing.`,
        recommendation: 'Ensure canonical landing pages return HTTP 200 without redirect loops or server errors.',
      },
      40
    );
  }

  if (!signals.https) {
    addIssue(
      {
        id: 'tech-https',
        category: 'Technical',
        severity: 'critical',
        title: 'Site is not served over HTTPS',
        detail: `Final URL ${signals.finalUrl} does not enforce HTTPS encryption.`,
        recommendation: 'Enable TLS/HTTPS and configure a 301 redirect from HTTP to HTTPS.',
      },
      25
    );
  } else {
    addIssue(
      {
        id: 'tech-https',
        category: 'Technical',
        severity: 'pass',
        title: 'HTTPS enabled',
        detail: 'Page is served securely over HTTPS.',
        recommendation: 'Maintain valid TLS certificates and HSTS headers.',
      },
      0
    );
  }

  if (signals.responseTimeMs > 1800) {
    addIssue(
      {
        id: 'tech-ttfb',
        category: 'Technical',
        severity: 'warning',
        title: `Slow initial HTML response (${signals.responseTimeMs} ms)`,
        detail: 'Server response exceeded 1.8 seconds, which can degrade Core Web Vitals (TTFB/LCP).',
        recommendation: 'Enable CDN edge caching, compression (Brotli/Gzip), and optimize backend queries.',
      },
      15
    );
  } else {
    addIssue(
      {
        id: 'tech-ttfb',
        category: 'Technical',
        severity: 'pass',
        title: `Fast HTML response (${signals.responseTimeMs} ms)`,
        detail: 'Initial server response time is within healthy crawl latency bounds.',
        recommendation: 'Continue monitoring TTFB in PageSpeed Insights and CI runs.',
      },
      0
    );
  }

  if (!signals.viewportMeta) {
    addIssue(
      {
        id: 'tech-viewport',
        category: 'Technical',
        severity: 'critical',
        title: 'Missing mobile viewport meta tag',
        detail: 'No <meta name="viewport"> tag was detected for mobile-first indexing.',
        recommendation: 'Add <meta name="viewport" content="width=device-width, initial-scale=1.0"> in <head>.',
      },
      20
    );
  } else {
    addIssue(
      {
        id: 'tech-viewport',
        category: 'Technical',
        severity: 'pass',
        title: 'Mobile viewport configured',
        detail: `Viewport directive: ${signals.viewportMeta}`,
        recommendation: 'Verify responsive layout using Mobile PageSpeed Insights.',
      },
      0
    );
  }

  if (!signals.lang) {
    addIssue(
      {
        id: 'tech-lang',
        category: 'Technical',
        severity: 'warning',
        title: 'Missing HTML lang attribute',
        detail: 'The root <html> element does not declare a primary language.',
        recommendation: 'Set <html lang="en"> (or the matching BCP 47 locale code).',
      },
      10
    );
  }

  // --- ON-PAGE SEO ---
  const titleLen = signals.title.trim().length;
  if (titleLen === 0) {
    addIssue(
      {
        id: 'onpage-title',
        category: 'On-Page',
        severity: 'critical',
        title: 'Missing <title> tag',
        detail: 'No document title was found. Titles are a primary relevance and CTR signal.',
        recommendation: 'Write a unique, descriptive 50–60 character title targeting primary user intent.',
      },
      30
    );
  } else if (titleLen < 25 || titleLen > 65) {
    addIssue(
      {
        id: 'onpage-title',
        category: 'On-Page',
        severity: 'warning',
        title: `Title length outside optimal window (${titleLen} chars)`,
        detail: `Current title: "${signals.title}"`,
        recommendation: 'Aim for 30–60 characters so Google displays the full title cleanly in search snippets.',
        evidence: signals.title,
      },
      12
    );
  } else {
    addIssue(
      {
        id: 'onpage-title',
        category: 'On-Page',
        severity: 'pass',
        title: `Well-sized title tag (${titleLen} chars)`,
        detail: `"${signals.title}"`,
        recommendation: 'Test title variants against Search Console CTR data to maximize clicks.',
      },
      0
    );
  }

  const descLen = signals.metaDescription.trim().length;
  if (descLen === 0) {
    addIssue(
      {
        id: 'onpage-meta-desc',
        category: 'On-Page',
        severity: 'critical',
        title: 'Missing meta description',
        detail: 'No <meta name="description"> tag was found in the document head.',
        recommendation: 'Add a compelling 120–155 character meta description summarizing the page value proposition.',
      },
      22
    );
  } else if (descLen < 70 || descLen > 165) {
    addIssue(
      {
        id: 'onpage-meta-desc',
        category: 'On-Page',
        severity: 'warning',
        title: `Meta description length suboptimal (${descLen} chars)`,
        detail: `Current meta description: "${signals.metaDescription}"`,
        recommendation: 'Refine meta description to 120–155 characters to prevent SERP truncation.',
        evidence: signals.metaDescription,
      },
      10
    );
  } else {
    addIssue(
      {
        id: 'onpage-meta-desc',
        category: 'On-Page',
        severity: 'pass',
        title: `Meta description within range (${descLen} chars)`,
        detail: `"${signals.metaDescription}"`,
        recommendation: 'Keep descriptions unique across every indexable route.',
      },
      0
    );
  }

  if (signals.h1List.length === 0) {
    addIssue(
      {
        id: 'onpage-h1',
        category: 'On-Page',
        severity: 'critical',
        title: 'Missing H1 heading',
        detail: 'No <h1> element was detected on the page.',
        recommendation: 'Add one clear H1 heading summarizing the core page topic.',
      },
      20
    );
  } else if (signals.h1List.length > 1) {
    addIssue(
      {
        id: 'onpage-h1',
        category: 'On-Page',
        severity: 'warning',
        title: `Multiple H1 headings detected (${signals.h1List.length})`,
        detail: `Detected H1s: ${signals.h1List.slice(0, 3).join(' | ')}`,
        recommendation: 'Consolidate to a single primary H1 and demote secondary section headers to H2/H3.',
      },
      8
    );
  } else {
    addIssue(
      {
        id: 'onpage-h1',
        category: 'On-Page',
        severity: 'pass',
        title: 'Single H1 heading present',
        detail: `H1: "${signals.h1List[0]}"`,
        recommendation: 'Ensure H2/H3 subheadings follow a logical outline beneath the H1.',
      },
      0
    );
  }

  if (signals.imagesMissingAlt > 0) {
    const severity = signals.imagesMissingAlt >= 5 ? 'warning' : 'warning';
    addIssue(
      {
        id: 'onpage-img-alt',
        category: 'On-Page',
        severity,
        title: `${signals.imagesMissingAlt} of ${signals.totalImages} images missing alt text`,
        detail: 'Missing alt attributes reduce image search visibility and screen-reader accessibility.',
        recommendation: 'Add concise, descriptive alt attributes to meaningful images (use alt="" for decorative icons).',
      },
      Math.min(15, signals.imagesMissingAlt * 3)
    );
  } else if (signals.totalImages > 0) {
    addIssue(
      {
        id: 'onpage-img-alt',
        category: 'On-Page',
        severity: 'pass',
        title: `All ${signals.totalImages} images include alt text`,
        detail: 'Every detected <img> element includes an alt attribute.',
        recommendation: 'Keep alt descriptions concise and aligned with surrounding copy.',
      },
      0
    );
  }

  if (!signals.ogTitle || !signals.ogDescription || !signals.ogImage) {
    addIssue(
      {
        id: 'onpage-og',
        category: 'On-Page',
        severity: 'warning',
        title: 'Incomplete OpenGraph social tags',
        detail: `Missing: ${[
          !signals.ogTitle ? 'og:title' : '',
          !signals.ogDescription ? 'og:description' : '',
          !signals.ogImage ? 'og:image' : '',
        ]
          .filter(Boolean)
          .join(', ')}`,
        recommendation: 'Include og:title, og:description, og:image, and twitter:card for clean link previews.',
      },
      8
    );
  }

  if (signals.wordCount < 250) {
    addIssue(
      {
        id: 'onpage-word-count',
        category: 'On-Page',
        severity: 'warning',
        title: `Thin visible text (${signals.wordCount} words)`,
        detail: 'Pages with minimal crawlable text may struggle to rank for competitive informational queries.',
        recommendation: 'Expand substantive copy or confirm critical content is server-rendered rather than client-only.',
      },
      10
    );
  }

  // --- INDEXABILITY, CANONICAL, ROBOTS, SITEMAP & BROKEN LINKS ---
  if (!signals.canonicalUrl) {
    addIssue(
      {
        id: 'idx-canonical',
        category: 'Indexability & Links',
        severity: 'warning',
        title: 'Missing canonical link tag',
        detail: 'No <link rel="canonical"> tag was found, increasing duplicate-URL risk across query params.',
        recommendation: `Add <link rel="canonical" href="${signals.finalUrl}"> inside <head>.`,
      },
      18
    );
  } else if (!signals.canonicalValid) {
    addIssue(
      {
        id: 'idx-canonical',
        category: 'Indexability & Links',
        severity: 'critical',
        title: 'Invalid canonical URL format',
        detail: `Detected canonical value "${signals.canonicalUrl}" is not a valid absolute HTTP(S) URL.`,
        recommendation: 'Use a fully qualified absolute HTTPS URL in rel="canonical".',
      },
      25
    );
  } else {
    addIssue(
      {
        id: 'idx-canonical',
        category: 'Indexability & Links',
        severity: 'pass',
        title: 'Valid canonical URL declared',
        detail: `Canonical: ${signals.canonicalUrl}`,
        recommendation: 'Verify canonical target matches preferred domain protocol and trailing-slash convention.',
      },
      0
    );
  }

  if (/noindex/i.test(signals.robotsMeta)) {
    addIssue(
      {
        id: 'idx-robots-meta',
        category: 'Indexability & Links',
        severity: 'critical',
        title: 'Page blocked by meta robots noindex',
        detail: `Meta robots directive "${signals.robotsMeta}" instructs search engines not to index this URL.`,
        recommendation: 'Remove noindex if this page should appear in Google Search.',
      },
      35
    );
  }

  if (!signals.robotsTxt.found) {
    addIssue(
      {
        id: 'idx-robots-txt',
        category: 'Indexability & Links',
        severity: 'warning',
        title: 'robots.txt not found',
        detail: `Fetching ${signals.robotsTxt.url} returned HTTP ${signals.robotsTxt.httpStatus}.`,
        recommendation: 'Publish a robots.txt file at the root domain declaring crawl rules and Sitemap location.',
      },
      12
    );
  } else if (!signals.robotsTxt.allowsTargetPath) {
    addIssue(
      {
        id: 'idx-robots-txt',
        category: 'Indexability & Links',
        severity: 'critical',
        title: 'Target URL path disallowed in robots.txt',
        detail: `A Disallow rule in ${signals.robotsTxt.url} blocks crawlers from accessing this path.`,
        recommendation: 'Update robots.txt rules to allow Googlebot access to public indexable pages.',
      },
      35
    );
  } else {
    addIssue(
      {
        id: 'idx-robots-txt',
        category: 'Indexability & Links',
        severity: 'pass',
        title: 'robots.txt accessible and allows target path',
        detail: `Parsed ${signals.robotsTxt.disallowCount} Disallow and ${signals.robotsTxt.allowCount} Allow rules; ${signals.robotsTxt.sitemaps.length} sitemap reference(s).`,
        recommendation: 'Keep Sitemap directives synced with your latest XML sitemap.',
      },
      0
    );
  }

  if (!signals.sitemap.found || !signals.sitemap.validXml) {
    addIssue(
      {
        id: 'idx-sitemap',
        category: 'Indexability & Links',
        severity: 'warning',
        title: 'XML sitemap missing or invalid',
        detail: `Checked ${signals.sitemap.url} (HTTP ${signals.sitemap.httpStatus}).`,
        recommendation: 'Generate a valid XML sitemap at /sitemap.xml and submit it in Google Search Console.',
      },
      15
    );
  } else {
    addIssue(
      {
        id: 'idx-sitemap',
        category: 'Indexability & Links',
        severity: 'pass',
        title: `Valid XML sitemap (${signals.sitemap.urlCount} entries)`,
        detail: `Detected ${signals.sitemap.type} at ${signals.sitemap.url}.`,
        recommendation: 'Automate sitemap updates on deployment so new pages are discovered quickly.',
      },
      0
    );
  }

  const brokenList = signals.brokenLinks.filter((l) => !l.ok);
  if (brokenList.length > 0) {
    addIssue(
      {
        id: 'idx-broken-links',
        category: 'Indexability & Links',
        severity: brokenList.length >= 3 ? 'critical' : 'warning',
        title: `${brokenList.length} broken link(s) detected out of ${signals.brokenLinksChecked} sampled`,
        detail: brokenList
          .slice(0, 3)
          .map((l) => `${l.url} (${l.status ?? l.error ?? 'unreachable'})`)
          .join('; '),
        recommendation: 'Fix or remove broken 4xx/5xx links to preserve crawl budget and user experience.',
      },
      Math.min(30, brokenList.length * 10)
    );
  } else if (signals.brokenLinksChecked > 0) {
    addIssue(
      {
        id: 'idx-broken-links',
        category: 'Indexability & Links',
        severity: 'pass',
        title: `No broken links across ${signals.brokenLinksChecked} sampled links`,
        detail: 'All checked outbound and internal links returned valid responses.',
        recommendation: 'Schedule weekly GitHub Actions crawls to catch regressions automatically.',
      },
      0
    );
  }

  // --- STRUCTURED DATA ---
  if (signals.structuredData.length === 0) {
    addIssue(
      {
        id: 'schema-presence',
        category: 'Structured Data',
        severity: 'warning',
        title: 'No JSON-LD structured data detected',
        detail: 'No <script type="application/ld+json"> schema blocks were found.',
        recommendation: 'Add Organization, WebSite, and page-specific Schema.org JSON-LD markup.',
      },
      35
    );
  } else {
    const invalidBlocks = signals.structuredData.filter((b) => !b.validJson);
    const incompleteBlocks = signals.structuredData.filter(
      (b) => b.validJson && b.missingRecommendedFields.length > 0
    );
    if (invalidBlocks.length > 0) {
      addIssue(
        {
          id: 'schema-invalid',
          category: 'Structured Data',
          severity: 'critical',
          title: `${invalidBlocks.length} invalid JSON-LD block(s) with syntax errors`,
          detail: invalidBlocks[0].error || 'JSON parsing failed.',
          recommendation: 'Fix JSON syntax errors so Google Rich Results parser can read structured data.',
        },
        45
      );
    } else if (incompleteBlocks.length > 0) {
      addIssue(
        {
          id: 'schema-incomplete',
          category: 'Structured Data',
          severity: 'warning',
          title: 'Structured data missing recommended fields',
          detail: `Missing fields: ${incompleteBlocks.flatMap((b) => b.missingRecommendedFields).join(', ')}`,
          recommendation: 'Populate all recommended Schema.org properties for rich result eligibility.',
        },
        15
      );
    } else {
      const allTypes = Array.from(new Set(signals.structuredData.flatMap((b) => b.types)));
      addIssue(
        {
          id: 'schema-valid',
          category: 'Structured Data',
          severity: 'pass',
          title: `Valid JSON-LD structured data (${allTypes.join(', ') || 'Schema.org'})`,
          detail: `Validated ${signals.structuredData.length} JSON-LD block(s) with zero syntax errors.`,
          recommendation: 'Re-validate structured data after template changes.',
        },
        0
      );
    }
  }

  const categoryScores: Record<AuditCategory, number> = {
    Technical: Math.max(0, 100 - deductions.Technical),
    'On-Page': Math.max(0, 100 - deductions['On-Page']),
    'Indexability & Links': Math.max(0, 100 - deductions['Indexability & Links']),
    'Structured Data': Math.max(0, 100 - deductions['Structured Data']),
  };

  const overallScore = Math.round(
    categoryScores.Technical * 0.3 +
      categoryScores['On-Page'] * 0.3 +
      categoryScores['Indexability & Links'] * 0.25 +
      categoryScores['Structured Data'] * 0.15
  );

  return { overallScore, categoryScores, issues };
}

export function formatAuditAsMarkdown(report: WebsiteAuditReport): string {
  const critical = report.issues.filter((i) => i.severity === 'critical');
  const warnings = report.issues.filter((i) => i.severity === 'warning');
  const passed = report.issues.filter((i) => i.severity === 'pass');

  const lines: string[] = [
    `# SEO Audit Report — ${report.url}`,
    '',
    `- **Audited At:** ${report.auditedAt}`,
    `- **Data Source:** ${report.provenance === 'live-crawl' ? 'Live HTML Crawl' : 'Sample Audit Snapshot'}`,
    `- **Overall SEO Health Score:** ${report.overallScore}/100`,
    `- **Technical:** ${report.categoryScores.Technical}/100 | **On-Page:** ${report.categoryScores['On-Page']}/100 | **Indexability & Links:** ${report.categoryScores['Indexability & Links']}/100 | **Structured Data:** ${report.categoryScores['Structured Data']}/100`,
    '',
    '## Critical Issues',
    ...(critical.length === 0
      ? ['- None detected.']
      : critical.map((i) => `- **[${i.category}] ${i.title}**: ${i.detail} _Action: ${i.recommendation}_`)),
    '',
    '## Warnings',
    ...(warnings.length === 0
      ? ['- None detected.']
      : warnings.map((i) => `- **[${i.category}] ${i.title}**: ${i.detail} _Action: ${i.recommendation}_`)),
    '',
    `## Passed Checks (${passed.length})`,
    ...passed.map((i) => `- [${i.category}] ${i.title}`),
  ];

  if (report.aiInsights) {
    lines.push(
      '',
      '## Gemini AI Recommendations (AI Estimate)',
      report.aiInsights.summary,
      '',
      `- **Suggested Title:** ${report.aiInsights.suggestedTitle}`,
      `- **Suggested Meta Description:** ${report.aiInsights.suggestedMetaDescription}`
    );
  }

  return lines.join('\n');
}
