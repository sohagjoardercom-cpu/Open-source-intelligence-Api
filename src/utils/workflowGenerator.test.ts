import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCompanionCliScript, generateGitHubWorkflowYaml } from './workflowGenerator';
import type { WorkflowConfig } from '../types/seo';

const baseConfig: WorkflowConfig = {
  id: 'wf-1',
  name: 'PE2P Automated SEO Pipeline',
  targetUrl: 'https://pe2p.com/',
  sitemapUrl: 'https://pe2p.com/sitemap.xml',
  branch: 'main',
  runDaily: true,
  runWeekly: true,
  runOnPullRequest: true,
  minScoreThreshold: 82,
  includePageSpeed: true,
  includeSearchConsole: true,
  includeGeminiAnalysis: true,
  commitVersionedReports: true,
  createIssueOnError: true,
  issueLabels: 'seo,automated',
  updatedAt: '2026-12-13T00:00:00Z',
};

test('generateGitHubWorkflowYaml renders triggers, secrets, issue creation, and report commit', () => {
  const yaml = generateGitHubWorkflowYaml(baseConfig);
  assert.ok(yaml.includes('name: "PE2P Automated SEO Pipeline"'));
  assert.ok(yaml.includes('TARGET_URL: "https://pe2p.com/"'));
  assert.ok(yaml.includes('cron: "0 7 * * *"'));
  assert.ok(yaml.includes('cron: "0 8 * * 1"'));
  assert.ok(yaml.includes('GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}'));
  assert.ok(yaml.includes('PAGESPEED_API_KEY: ${{ secrets.PAGESPEED_API_KEY }}'));
  assert.ok(yaml.includes('GSC_ACCESS_TOKEN: ${{ secrets.GSC_ACCESS_TOKEN }}'));
  assert.ok(yaml.includes('issues: write'));
  assert.ok(yaml.includes('github.rest.issues.create'));
  assert.ok(yaml.includes('git add reports/seo/'));
});

test('generateCompanionCliScript uses official Gemini SDK and PageSpeed v5 endpoint', () => {
  const script = generateCompanionCliScript(baseConfig);
  assert.ok(script.includes("from '@google/genai'"));
  assert.ok(script.includes('pagespeedonline/v5/runPagespeed'));
  assert.ok(script.includes('https://pe2p.com/'));
});
