import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAuditSignals,
  formatAuditAsMarkdown,
  normalizeTargetUrl,
  validateStructuredDataBlocks,
} from './seoScoring';
import type { CrawlSignals } from '../types/seo';

function makeHealthySignals(): CrawlSignals {
  return {
    requestedUrl: 'https://pe2p.com/',
    finalUrl: 'https://pe2p.com/',
    httpStatus: 200,
    responseTimeMs: 320,
    https: true,
    title: 'PE2P — Peer-to-Peer Platform & Digital Services',
    metaDescription:
      'Explore PE2P services, technical documentation, and modern peer-to-peer workflows designed for fast and reliable digital collaboration.',
    canonicalUrl: 'https://pe2p.com/',
    canonicalValid: true,
    robotsMeta: 'index, follow',
    viewportMeta: 'width=device-width, initial-scale=1.0',
    lang: 'en',
    charset: 'utf-8',
    h1List: ['Modern Peer-to-Peer Digital Platform'],
    headingCounts: { h1: 1, h2: 4, h3: 6, h4: 0, h5: 0, h6: 0 },
    wordCount: 680,
    totalImages: 6,
    imagesMissingAlt: 0,
    internalLinksCount: 18,
    externalLinksCount: 4,
    ogTitle: 'PE2P',
    ogDescription: 'Modern peer-to-peer platform.',
    ogImage: 'https://pe2p.com/og.png',
    twitterCard: 'summary_large_image',
    robotsTxt: {
      url: 'https://pe2p.com/robots.txt',
      found: true,
      httpStatus: 200,
      allowsTargetPath: true,
      sitemaps: ['https://pe2p.com/sitemap.xml'],
      disallowCount: 1,
      allowCount: 1,
      rawPreview: 'User-agent: *\nAllow: /\nSitemap: https://pe2p.com/sitemap.xml',
    },
    sitemap: {
      url: 'https://pe2p.com/sitemap.xml',
      found: true,
      httpStatus: 200,
      type: 'urlset',
      urlCount: 24,
      validXml: true,
      sampleUrls: ['https://pe2p.com/'],
    },
    brokenLinksChecked: 10,
    brokenLinks: [],
    structuredData: [
      {
        index: 0,
        validJson: true,
        context: 'https://schema.org',
        types: ['Organization', 'WebSite'],
        missingRecommendedFields: [],
        rawSnippet: '{"@context":"https://schema.org","@type":"Organization","name":"PE2P"}',
      },
    ],
  };
}

test('normalizeTargetUrl adds https and rejects malformed inputs', () => {
  assert.equal(normalizeTargetUrl('pe2p.com'), 'https://pe2p.com/');
  assert.equal(normalizeTargetUrl('https://pe2p.com/docs'), 'https://pe2p.com/docs');
  assert.equal(normalizeTargetUrl('javascript:alert(1)'), null);
  assert.equal(normalizeTargetUrl('not-a-domain'), null);
  assert.equal(normalizeTargetUrl('   '), null);
});

test('validateStructuredDataBlocks detects valid JSON-LD, missing fields, and syntax errors', () => {
  const results = validateStructuredDataBlocks([
    JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: 'PE2P' }),
    JSON.stringify({ '@context': 'https://schema.org', '@type': 'Article' }),
    '{ invalid json',
  ]);
  assert.equal(results[0].validJson, true);
  assert.deepEqual(results[0].types, ['Organization']);
  assert.equal(results[0].missingRecommendedFields.length, 0);

  assert.equal(results[1].validJson, true);
  assert.ok(results[1].missingRecommendedFields.includes('Article.headline'));
  assert.ok(results[1].missingRecommendedFields.includes('Article.author'));

  assert.equal(results[2].validJson, false);
  assert.ok(results[2].error);
});

test('evaluateAuditSignals scores healthy site at 100 and penalizes critical issues', () => {
  const healthy = evaluateAuditSignals(makeHealthySignals());
  assert.equal(healthy.overallScore, 100);
  assert.equal(
    healthy.issues.filter((i) => i.severity === 'critical').length,
    0
  );

  const brokenSignals = makeHealthySignals();
  brokenSignals.title = '';
  brokenSignals.metaDescription = '';
  brokenSignals.robotsMeta = 'noindex, nofollow';
  brokenSignals.brokenLinks = [
    {
      url: 'https://pe2p.com/dead',
      anchorText: 'Dead link',
      internal: true,
      status: 404,
      ok: false,
    },
  ];
  const poor = evaluateAuditSignals(brokenSignals);
  assert.ok(poor.overallScore < 75);
  assert.ok(poor.issues.some((i) => i.id === 'onpage-title' && i.severity === 'critical'));
  assert.ok(poor.issues.some((i) => i.id === 'idx-robots-meta' && i.severity === 'critical'));
});

test('formatAuditAsMarkdown includes URL, score, and provenance', () => {
  const signals = makeHealthySignals();
  const evalResult = evaluateAuditSignals(signals);
  const md = formatAuditAsMarkdown({
    id: 'audit-1',
    url: 'https://pe2p.com/',
    auditedAt: '2026-12-13T12:00:00Z',
    provenance: 'live-crawl',
    ...evalResult,
    signals,
    aiInsights: null,
  });
  assert.ok(md.includes('https://pe2p.com/'));
  assert.ok(md.includes('100/100'));
  assert.ok(md.includes('Live HTML Crawl'));
});
