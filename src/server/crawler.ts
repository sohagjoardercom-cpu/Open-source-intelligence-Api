import * as cheerio from 'cheerio';
import type {
  CrawlSignals,
  LinkCheckResult,
  RobotsAnalysis,
  SitemapAnalysis,
} from '../types/seo';
import { isSafeHttpUrl, validateStructuredDataBlocks } from '../utils/seoScoring';
import { assertSafePublicUrl } from './urlSafety';

const USER_AGENT = 'OpenSEOIntelligenceBot/1.0 (+https://github.com/open-seo-intelligence)';
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 4;

async function readTextLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    return (await response.text()).slice(0, maxBytes);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        const remaining = maxBytes - (total - value.byteLength);
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
        }
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

export async function safeFetch(
  rawUrl: string,
  options: { method?: 'GET' | 'HEAD'; timeoutMs?: number } = {}
): Promise<{ response: Response; finalUrl: string; responseTimeMs: number }> {
  const method = options.method ?? 'GET';
  const timeoutMs = options.timeoutMs ?? 12_000;
  let currentUrl = rawUrl;
  const started = Date.now();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(safeUrl.toString(), {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept:
            method === 'HEAD'
              ? '*/*'
              : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            response,
            finalUrl: safeUrl.toString(),
            responseTimeMs: Date.now() - started,
          };
        }
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }

      return {
        response,
        finalUrl: safeUrl.toString(),
        responseTimeMs: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Too many redirects while fetching target URL.');
}

function parseRobotsTxt(robotsUrl: string, status: number, body: string, targetPath: string): RobotsAnalysis {
  const lines = body.split(/\r?\n/);
  const sitemaps: string[] = [];
  let inStarOrGooglebot = false;
  let disallowRules: string[] = [];
  let allowRules: string[] = [];
  let totalDisallow = 0;
  let totalAllow = 0;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const directive = line.slice(0, colonIdx).trim().toLowerCase();
    const value = line.slice(colonIdx + 1).trim();

    if (directive === 'user-agent') {
      const ua = value.toLowerCase();
      inStarOrGooglebot = ua === '*' || ua.includes('googlebot');
    } else if (directive === 'sitemap' && isSafeHttpUrl(value)) {
      sitemaps.push(value);
    } else if (directive === 'disallow') {
      totalDisallow += 1;
      if (inStarOrGooglebot && value.length > 0) {
        disallowRules.push(value);
      }
    } else if (directive === 'allow') {
      totalAllow += 1;
      if (inStarOrGooglebot && value.length > 0) {
        allowRules.push(value);
      }
    }
  }

  // Longest-match precedence between Allow and Disallow
  let bestDisallowLen = -1;
  for (const rule of disallowRules) {
    if (targetPath.startsWith(rule) && rule.length > bestDisallowLen) {
      bestDisallowLen = rule.length;
    }
  }
  let bestAllowLen = -1;
  for (const rule of allowRules) {
    if (targetPath.startsWith(rule) && rule.length > bestAllowLen) {
      bestAllowLen = rule.length;
    }
  }

  const allowsTargetPath = bestDisallowLen === -1 || bestAllowLen >= bestDisallowLen;

  return {
    url: robotsUrl,
    found: status >= 200 && status < 300,
    httpStatus: status,
    allowsTargetPath,
    sitemaps: Array.from(new Set(sitemaps)),
    disallowCount: totalDisallow,
    allowCount: totalAllow,
    rawPreview: body.slice(0, 600),
  };
}

async function analyzeRobotsTxt(origin: string, targetPath: string): Promise<RobotsAnalysis> {
  const robotsUrl = `${origin}/robots.txt`;
  try {
    const { response } = await safeFetch(robotsUrl, { timeoutMs: 7000 });
    const text = response.ok ? await readTextLimited(response, 100_000) : '';
    return parseRobotsTxt(robotsUrl, response.status, text, targetPath);
  } catch {
    return {
      url: robotsUrl,
      found: false,
      httpStatus: 0,
      allowsTargetPath: true,
      sitemaps: [],
      disallowCount: 0,
      allowCount: 0,
      rawPreview: '',
    };
  }
}

async function analyzeSitemap(origin: string, robotsSitemaps: string[]): Promise<SitemapAnalysis> {
  const candidateUrl = robotsSitemaps[0] || `${origin}/sitemap.xml`;
  try {
    const { response } = await safeFetch(candidateUrl, { timeoutMs: 8000 });
    if (!response.ok) {
      return {
        url: candidateUrl,
        found: false,
        httpStatus: response.status,
        type: 'unknown',
        urlCount: 0,
        validXml: false,
        sampleUrls: [],
      };
    }

    const xml = await readTextLimited(response, 500_000);
    const isSitemapIndex = /<sitemapindex[\s>]/i.test(xml);
    const isUrlSet = /<urlset[\s>]/i.test(xml);
    const locMatches = Array.from(xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)).map((m) =>
      m[1].trim()
    );

    return {
      url: candidateUrl,
      found: true,
      httpStatus: response.status,
      type: isSitemapIndex ? 'sitemapindex' : isUrlSet ? 'urlset' : 'unknown',
      urlCount: locMatches.length,
      validXml: (isSitemapIndex || isUrlSet) && locMatches.length > 0,
      sampleUrls: locMatches.slice(0, 8),
    };
  } catch {
    return {
      url: candidateUrl,
      found: false,
      httpStatus: 0,
      type: 'unknown',
      urlCount: 0,
      validXml: false,
      sampleUrls: [],
    };
  }
}

async function checkSampledLinks(
  links: Array<{ url: string; anchorText: string; internal: boolean }>
): Promise<LinkCheckResult[]> {
  const sampled = links.slice(0, 12);
  const results = await Promise.all(
    sampled.map(async (item): Promise<LinkCheckResult> => {
      try {
        let fetched = await safeFetch(item.url, { method: 'HEAD', timeoutMs: 5000 });
        if (fetched.response.status === 405 || fetched.response.status === 403) {
          fetched = await safeFetch(item.url, { method: 'GET', timeoutMs: 5000 });
        }
        const ok = fetched.response.status >= 200 && fetched.response.status < 400;
        return {
          ...item,
          status: fetched.response.status,
          ok,
        };
      } catch (err) {
        return {
          ...item,
          status: null,
          ok: false,
          error: err instanceof Error ? err.message : 'Request failed',
        };
      }
    })
  );
  return results;
}

export async function crawlWebsite(rawUrl: string): Promise<CrawlSignals> {
  const { response, finalUrl, responseTimeMs } = await safeFetch(rawUrl, {
    method: 'GET',
    timeoutMs: 14_000,
  });

  const html = await readTextLimited(response, MAX_HTML_BYTES);
  const parsedFinal = new URL(finalUrl);
  const $ = cheerio.load(html);

  const title = $('title').first().text().replace(/\s+/g, ' ').trim();
  const metaDescription =
    $('meta[name="description"]').attr('content')?.replace(/\s+/g, ' ').trim() || '';
  const canonicalUrl = $('link[rel="canonical"]').attr('href')?.trim() || '';
  const canonicalValid = canonicalUrl.length > 0 && isSafeHttpUrl(canonicalUrl);
  const robotsMeta = $('meta[name="robots"]').attr('content')?.trim() || '';
  const viewportMeta = $('meta[name="viewport"]').attr('content')?.trim() || '';
  const lang = $('html').attr('lang')?.trim() || '';
  const charset =
    $('meta[charset]').attr('charset')?.trim() ||
    $('meta[http-equiv="Content-Type"]').attr('content')?.trim() ||
    '';

  const h1List = $('h1')
    .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
    .get()
    .filter(Boolean);

  const headingCounts = {
    h1: $('h1').length,
    h2: $('h2').length,
    h3: $('h3').length,
    h4: $('h4').length,
    h5: $('h5').length,
    h6: $('h6').length,
  };

  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim() || '';
  const ogDescription = $('meta[property="og:description"]').attr('content')?.trim() || '';
  const ogImage = $('meta[property="og:image"]').attr('content')?.trim() || '';
  const twitterCard = $('meta[name="twitter:card"]').attr('content')?.trim() || '';

  const rawJsonLdBlocks = $('script[type="application/ld+json"]')
    .map((_, el) => $(el).contents().text())
    .get()
    .filter((block) => block.trim().length > 0);
  const structuredData = validateStructuredDataBlocks(rawJsonLdBlocks);

  const images = $('img');
  const totalImages = images.length;
  let imagesMissingAlt = 0;
  images.each((_, el) => {
    const alt = $(el).attr('alt');
    if (alt === undefined) {
      imagesMissingAlt += 1;
    }
  });

  const seenUrls = new Set<string>();
  const checkCandidates: Array<{ url: string; anchorText: string; internal: boolean }> = [];
  let internalLinksCount = 0;
  let externalLinksCount = 0;

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (
      !href ||
      href.startsWith('#') ||
      href.startsWith('mailto:') ||
      href.startsWith('tel:') ||
      href.startsWith('javascript:')
    ) {
      return;
    }
    try {
      const resolved = new URL(href, parsedFinal);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
      const internal = resolved.hostname === parsedFinal.hostname;
      if (internal) {
        internalLinksCount += 1;
      } else {
        externalLinksCount += 1;
      }
      const normalized = resolved.toString().split('#')[0];
      if (!seenUrls.has(normalized)) {
        seenUrls.add(normalized);
        checkCandidates.push({
          url: normalized,
          anchorText: $(el).text().replace(/\s+/g, ' ').trim().slice(0, 60) || '(no anchor text)',
          internal,
        });
      }
    } catch {
      // Ignore unparseable hrefs
    }
  });

  // Extract visible body word count without script/style noise
  const cloned = cheerio.load(html);
  cloned('script, style, noscript, svg').remove();
  const bodyText = cloned('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = bodyText ? bodyText.split(' ').length : 0;

  const [robotsTxt, linkChecks] = await Promise.all([
    analyzeRobotsTxt(parsedFinal.origin, parsedFinal.pathname),
    checkSampledLinks(checkCandidates),
  ]);
  const sitemap = await analyzeSitemap(parsedFinal.origin, robotsTxt.sitemaps);

  return {
    requestedUrl: rawUrl,
    finalUrl,
    httpStatus: response.status,
    responseTimeMs,
    https: parsedFinal.protocol === 'https:',
    title,
    metaDescription,
    canonicalUrl,
    canonicalValid,
    robotsMeta,
    viewportMeta,
    lang,
    charset,
    h1List,
    headingCounts,
    wordCount,
    totalImages,
    imagesMissingAlt,
    internalLinksCount,
    externalLinksCount,
    ogTitle,
    ogDescription,
    ogImage,
    twitterCard,
    robotsTxt,
    sitemap,
    brokenLinksChecked: linkChecks.length,
    brokenLinks: linkChecks.filter((l) => !l.ok),
    structuredData,
  };
}
