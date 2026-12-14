import type { WorkflowConfig } from '../types/seo';

function sanitizeYamlScalar(input: string): string {
  return input.replace(/[\r\n]/g, ' ').replace(/"/g, '\\"').trim();
}

export function generateGitHubWorkflowYaml(config: WorkflowConfig): string {
  const name = sanitizeYamlScalar(config.name || 'Open SEO Intelligence Audit');
  const targetUrl = sanitizeYamlScalar(config.targetUrl || 'https://pe2p.com/');
  const sitemapUrl = sanitizeYamlScalar(config.sitemapUrl || 'https://pe2p.com/sitemap.xml');
  const branch = sanitizeYamlScalar(config.branch || 'main');
  const labels = sanitizeYamlScalar(config.issueLabels || 'seo,automated');
  const minScore = Math.max(0, Math.min(100, Math.round(config.minScoreThreshold)));

  const triggers: string[] = [];
  if (config.runOnPullRequest) {
    triggers.push(`  pull_request:\n    branches: ["${branch}"]`);
  }
  if (config.runDaily || config.runWeekly) {
    const crons: string[] = [];
    if (config.runDaily) {
      crons.push(`    - cron: "0 7 * * *" # Daily 07:00 UTC technical & CWV audit`);
    }
    if (config.runWeekly) {
      crons.push(`    - cron: "0 8 * * 1" # Weekly Monday 08:00 UTC full SEO digest`);
    }
    triggers.push(`  schedule:\n${crons.join('\n')}`);
  }
  triggers.push('  workflow_dispatch:');

  const permissions = [
    '  contents: write',
    ...(config.createIssueOnError ? ['  issues: write'] : []),
    ...(config.runOnPullRequest ? ['  pull-requests: write'] : []),
  ];

  const envLines = [
    `  TARGET_URL: "${targetUrl}"`,
    `  SITEMAP_URL: "${sitemapUrl}"`,
    `  MIN_SEO_SCORE: "${minScore}"`,
    `  ENABLE_PAGESPEED: "${config.includePageSpeed ? 'true' : 'false'}"`,
    `  ENABLE_GSC: "${config.includeSearchConsole ? 'true' : 'false'}"`,
    `  ENABLE_GEMINI: "${config.includeGeminiAnalysis ? 'true' : 'false'}"`,
  ];

  const auditSecretsEnv = [
    ...(config.includeGeminiAnalysis
      ? ['          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}']
      : []),
    ...(config.includePageSpeed
      ? ['          PAGESPEED_API_KEY: ${{ secrets.PAGESPEED_API_KEY }}']
      : []),
    ...(config.includeSearchConsole
      ? ['          GSC_ACCESS_TOKEN: ${{ secrets.GSC_ACCESS_TOKEN }}']
      : []),
  ];

  const steps: string[] = [
    `      - name: Checkout repository`,
    `        uses: actions/checkout@v4`,
    ``,
    `      - name: Setup Node.js`,
    `        uses: actions/setup-node@v4`,
    `        with:`,
    `          node-version: "22"`,
    `          cache: "npm"`,
    ``,
    `      - name: Install dependencies`,
    `        run: npm ci`,
    ``,
    `      - name: Run Open SEO Intelligence audit`,
    `        id: seo_audit`,
    ...(auditSecretsEnv.length > 0 ? ['        env:', ...auditSecretsEnv] : []),
    `        run: node scripts/seo-audit.mjs`,
  ];

  if (config.commitVersionedReports) {
    steps.push(
      ``,
      `      - name: Commit version-controlled SEO report`,
      `        if: github.event_name != 'pull_request'`,
      `        run: |`,
      `          git config user.name "open-seo-intelligence[bot]"`,
      `          git config user.email "actions@users.noreply.github.com"`,
      `          git add reports/seo/`,
      `          git diff --staged --quiet || git commit -m "chore(seo): automated SEO report $(date -u +%Y-%m-%d)"`,
      `          git push`
    );
  }

  if (config.runOnPullRequest) {
    steps.push(
      ``,
      `      - name: Comment SEO audit summary on Pull Request`,
      `        if: github.event_name == 'pull_request'`,
      `        uses: actions/github-script@v7`,
      `        with:`,
      `          script: |`,
      `            const fs = require('node:fs');`,
      `            const body = fs.readFileSync('reports/seo/latest.md', 'utf8');`,
      `            await github.rest.issues.createComment({`,
      `              owner: context.repo.owner,`,
      `              repo: context.repo.repo,`,
      `              issue_number: context.issue.number,`,
      `              body,`,
      `            });`
    );
  }

  if (config.createIssueOnError) {
    steps.push(
      ``,
      `      - name: Open GitHub Issue on SEO regressions`,
      `        if: always() && (steps.seo_audit.outputs.critical_count != '0' || steps.seo_audit.outputs.below_threshold == 'true')`,
      `        uses: actions/github-script@v7`,
      `        with:`,
      `          script: |`,
      `            const fs = require('node:fs');`,
      `            const reportMd = fs.readFileSync('reports/seo/latest.md', 'utf8');`,
      `            const score = '${'${{ steps.seo_audit.outputs.score }}'}';`,
      `            const critical = '${'${{ steps.seo_audit.outputs.critical_count }}'}';`,
      `            await github.rest.issues.create({`,
      `              owner: context.repo.owner,`,
      `              repo: context.repo.repo,`,
      `              title: \`[SEO Alert] Score \${score}/100 (\${critical} critical) — ${targetUrl}\`,`,
      `              body: reportMd,`,
      `              labels: "${labels}".split(',').map((s) => s.trim()).filter(Boolean),`,
      `            });`
    );
  }

  steps.push(
    ``,
    `      - name: Upload SEO report artifacts`,
    `        if: always()`,
    `        uses: actions/upload-artifact@v4`,
    `        with:`,
    `          name: open-seo-intelligence-report`,
    `          path: reports/seo/`,
    `          retention-days: 30`
  );

  return [
    `name: "${name}"`,
    ``,
    `on:`,
    ...triggers,
    ``,
    `permissions:`,
    ...permissions,
    ``,
    `env:`,
    ...envLines,
    ``,
    `jobs:`,
    `  seo-intelligence:`,
    `    runs-on: ubuntu-latest`,
    `    steps:`,
    ...steps,
    ``,
  ].join('\n');
}

export function generateCompanionCliScript(config: WorkflowConfig): string {
  const targetUrl = sanitizeYamlScalar(config.targetUrl || 'https://pe2p.com/');
  return `#!/usr/bin/env node
/**
 * Open SEO Intelligence — Automated CI Audit Runner
 * Uses official APIs only: live HTML crawl, Google PageSpeed Insights v5, and Gemini Interactions API.
 * All secrets are read from GitHub Actions environment variables.
 */
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

const TARGET_URL = process.env.TARGET_URL || '${targetUrl}';
const MIN_SCORE = Number(process.env.MIN_SEO_SCORE || ${config.minScoreThreshold});
const OUTPUT_DIR = path.resolve(process.cwd(), 'reports', 'seo');

async function run() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const started = Date.now();
  const res = await fetch(TARGET_URL, { redirect: 'follow' });
  const html = await res.text();
  const elapsedMs = Date.now() - started;

  const titleMatch = html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i);
  const descMatch = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i);
  const canonicalMatch = html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/i);

  const title = titleMatch ? titleMatch[1].trim() : '';
  const description = descMatch ? descMatch[1].trim() : '';
  const canonical = canonicalMatch ? canonicalMatch[1].trim() : '';

  const criticalIssues = [];
  if (!res.ok) criticalIssues.push(\`HTTP status \${res.status}\`);
  if (!title) criticalIssues.push('Missing <title> tag');
  if (!description) criticalIssues.push('Missing <meta name="description">');

  let pageSpeedPerf = null;
  if (process.env.ENABLE_PAGESPEED === 'true') {
    const psiUrl = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    psiUrl.searchParams.set('url', TARGET_URL);
    psiUrl.searchParams.set('strategy', 'mobile');
    psiUrl.searchParams.append('category', 'performance');
    psiUrl.searchParams.append('category', 'seo');
    if (process.env.PAGESPEED_API_KEY) {
      psiUrl.searchParams.set('key', process.env.PAGESPEED_API_KEY);
    }
    const psiRes = await fetch(psiUrl);
    if (psiRes.ok) {
      const psiData = await psiRes.json();
      pageSpeedPerf = Math.round((psiData?.lighthouseResult?.categories?.performance?.score ?? 0) * 100);
    }
  }

  let aiSummary = 'Gemini analysis skipped (set GEMINI_API_KEY secret to enable).';
  if (process.env.ENABLE_GEMINI === 'true' && process.env.GEMINI_API_KEY) {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: \`Review these live crawl signals for \${TARGET_URL} and give 3 concise SEO actions (no invented traffic numbers): HTTP \${res.status}, Title="\${title}", Description="\${description}", Canonical="\${canonical}".\`,
    });
    aiSummary = interaction.output_text || aiSummary;
  }

  const score = Math.max(0, 100 - criticalIssues.length * 25 - (canonical ? 0 : 10));
  const dateStamp = new Date().toISOString().slice(0, 10);
  const reportJson = {
    url: TARGET_URL,
    auditedAt: new Date().toISOString(),
    httpStatus: res.status,
    responseTimeMs: elapsedMs,
    score,
    criticalIssues,
    pageSpeedPerformance: pageSpeedPerf,
    title,
    description,
    canonical,
    aiSummary,
  };

  const reportMd = [
    \`# Open SEO Intelligence Report (\${dateStamp})\`,
    \`- **URL:** \${TARGET_URL}\`,
    \`- **Score:** \${score}/100 (Threshold: \${MIN_SCORE})\`,
    \`- **HTTP Status:** \${res.status} (\${elapsedMs} ms)\`,
    ...(pageSpeedPerf !== null ? [\`- **PageSpeed Mobile Performance (Verified Google PSI):** \${pageSpeedPerf}/100\`] : []),
    '',
    '## Critical Issues',
    ...(criticalIssues.length ? criticalIssues.map((i) => \`- \${i}\`) : ['- None']),
    '',
    '## Gemini AI Recommendations (AI Estimate)',
    aiSummary,
  ].join('\\n');

  fs.writeFileSync(path.join(OUTPUT_DIR, \`\${dateStamp}.json\`), JSON.stringify(reportJson, null, 2));
  fs.writeFileSync(path.join(OUTPUT_DIR, \`\${dateStamp}.md\`), reportMd);
  fs.writeFileSync(path.join(OUTPUT_DIR, 'latest.md'), reportMd);

  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, \`score=\${score}\\n\`);
    fs.appendFileSync(process.env.GITHUB_OUTPUT, \`critical_count=\${criticalIssues.length}\\n\`);
    fs.appendFileSync(process.env.GITHUB_OUTPUT, \`below_threshold=\${score < MIN_SCORE}\\n\`);
  }

  if (score < MIN_SCORE || criticalIssues.length > 0) {
    console.error(\`SEO quality gate failed: score=\${score}, critical=\${criticalIssues.length}\`);
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
`;
}
