import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  GitPullRequestDraft,
  Loader2,
  Save,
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
  SegmentedTabs,
  Textarea,
} from './ui/primitives';
import { apiRequest } from '../lib/api';
import type { WebsiteAuditReport, WorkflowConfig } from '../types/seo';
import { formatAuditAsMarkdown, isSafeHttpUrl } from '../utils/seoScoring';
import {
  generateCompanionCliScript,
  generateGitHubWorkflowYaml,
} from '../utils/workflowGenerator';

interface GitHubAutomationViewProps {
  workflows: WorkflowConfig[];
  latestAudit: WebsiteAuditReport | undefined;
  githubConfigured: boolean;
  githubRepository: string | null;
  onSaveWorkflow: (config: WorkflowConfig) => void;
  onDeleteWorkflow: (id: string) => void;
}

type CodeTab = 'yaml' | 'script';

export function GitHubAutomationView({
  workflows,
  latestAudit,
  githubConfigured,
  githubRepository,
  onSaveWorkflow,
  onDeleteWorkflow,
}: GitHubAutomationViewProps) {
  const [draft, setDraft] = useState<WorkflowConfig>(
    workflows[0] || {
      id: `wf-${Date.now()}`,
      name: 'Open SEO Intelligence — pe2p.com',
      targetUrl: 'https://pe2p.com/',
      sitemapUrl: 'https://pe2p.com/sitemap.xml',
      branch: 'main',
      runDaily: true,
      runWeekly: true,
      runOnPullRequest: true,
      minScoreThreshold: 80,
      includePageSpeed: true,
      includeSearchConsole: true,
      includeGeminiAnalysis: true,
      commitVersionedReports: true,
      createIssueOnError: true,
      issueLabels: 'seo,automated',
      updatedAt: new Date().toISOString(),
    }
  );

  const [codeTab, setCodeTab] = useState<CodeTab>('yaml');
  const [copied, setCopied] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  // Direct GitHub Issue composer
  const [issueTitle, setIssueTitle] = useState(
    latestAudit
      ? `[SEO Audit] ${latestAudit.url} — Score ${latestAudit.overallScore}/100`
      : '[SEO Audit] Automated SEO regression report — https://pe2p.com/'
  );
  const [issueBody, setIssueBody] = useState(
    latestAudit ? formatAuditAsMarkdown(latestAudit) : ''
  );
  const [issueLabels, setIssueLabels] = useState('seo,automated');
  const [issueSubmitting, setIssueSubmitting] = useState(false);
  const [issueResult, setIssueResult] = useState<{
    message: string;
    url?: string;
    isError?: boolean;
  } | null>(null);

  const yamlOutput = useMemo(() => generateGitHubWorkflowYaml(draft), [draft]);
  const cliScriptOutput = useMemo(() => generateCompanionCliScript(draft), [draft]);
  const activeCode = codeTab === 'yaml' ? yamlOutput : cliScriptOutput;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: WorkflowConfig = {
      ...draft,
      id: draft.id || `wf-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    onSaveWorkflow(updated);
    setDraft(updated);
    setSavedToast(`Saved workflow "${updated.name}" to workspace.`);
    setTimeout(() => setSavedToast(null), 2600);
  };

  const handleSaveAsNew = () => {
    const copy: WorkflowConfig = {
      ...draft,
      id: `wf-${Date.now()}`,
      name: `${draft.name} (Copy)`,
      updatedAt: new Date().toISOString(),
    };
    onSaveWorkflow(copy);
    setDraft(copy);
    setSavedToast(`Created new pipeline "${copy.name}".`);
    setTimeout(() => setSavedToast(null), 2600);
  };

  const handleSubmitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssueResult(null);
    if (!issueTitle.trim() || !issueBody.trim()) {
      setIssueResult({ message: 'Provide both an issue title and body.', isError: true });
      return;
    }

    setIssueSubmitting(true);
    try {
      const res = await apiRequest<{ issue: { number: number; htmlUrl: string } }>(
        '/api/github/issues',
        {
          method: 'POST',
          body: {
            title: issueTitle.trim(),
            body: issueBody.trim(),
            labels: issueLabels
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          },
        }
      );
      setIssueResult({
        message: `Opened GitHub Issue #${res.issue.number}.`,
        url: res.issue.htmlUrl,
        isError: false,
      });
    } catch (err) {
      setIssueResult({
        message: err instanceof Error ? err.message : 'Could not create GitHub issue.',
        isError: true,
      });
    } finally {
      setIssueSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Workflow Configurator */}
        <Card className="xl:col-span-5">
          <CardHeader>
            <CardTitle>GitHub Actions Workflow Builder</CardTitle>
            <CardDescription>
              Generate scheduled daily/weekly SEO crawls, PR score gates, version-controlled
              reports, and automatic GitHub Issue reporting.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label htmlFor="wf-name" className="mb-1 block text-xs font-medium text-slate-700">
                  Workflow Name
                </label>
                <Input
                  id="wf-name"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="wf-url" className="mb-1 block text-xs font-medium text-slate-700">
                    Target URL
                  </label>
                  <Input
                    id="wf-url"
                    value={draft.targetUrl}
                    onChange={(e) => setDraft({ ...draft, targetUrl: e.target.value })}
                    className="font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="wf-sitemap" className="mb-1 block text-xs font-medium text-slate-700">
                    Sitemap URL
                  </label>
                  <Input
                    id="wf-sitemap"
                    value={draft.sitemapUrl}
                    onChange={(e) => setDraft({ ...draft, sitemapUrl: e.target.value })}
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="wf-branch" className="mb-1 block text-xs font-medium text-slate-700">
                    Base Branch
                  </label>
                  <Input
                    id="wf-branch"
                    value={draft.branch}
                    onChange={(e) => setDraft({ ...draft, branch: e.target.value })}
                    className="font-mono text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="wf-threshold"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Min SEO Score Gate (0–100)
                  </label>
                  <Input
                    id="wf-threshold"
                    type="number"
                    min={0}
                    max={100}
                    value={draft.minScoreThreshold}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        minScoreThreshold: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      })
                    }
                    className="font-mono text-xs tabular-nums"
                  />
                </div>
              </div>

              <fieldset className="space-y-2 border-t border-slate-100 pt-3">
                <legend className="text-xs font-semibold text-slate-700">Triggers</legend>
                {[
                  { key: 'runDaily', label: 'Daily scheduled crawl (07:00 UTC)' },
                  { key: 'runWeekly', label: 'Weekly Monday digest (08:00 UTC)' },
                  { key: 'runOnPullRequest', label: 'Pull Request check & summary comment' },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(draft[item.key as keyof WorkflowConfig])}
                      onChange={(e) =>
                        setDraft({ ...draft, [item.key]: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    {item.label}
                  </label>
                ))}
              </fieldset>

              <fieldset className="space-y-2 border-t border-slate-100 pt-3">
                <legend className="text-xs font-semibold text-slate-700">
                  Automation Stages & Outputs
                </legend>
                {[
                  { key: 'includePageSpeed', label: 'Google PageSpeed Insights v5 check' },
                  { key: 'includeSearchConsole', label: 'Google Search Console weekly metrics' },
                  { key: 'includeGeminiAnalysis', label: 'Gemini AI SEO recommendations' },
                  {
                    key: 'commitVersionedReports',
                    label: 'Commit version-controlled reports to reports/seo/',
                  },
                  {
                    key: 'createIssueOnError',
                    label: 'Auto-open GitHub Issue on critical SEO errors',
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(draft[item.key as keyof WorkflowConfig])}
                      onChange={(e) =>
                        setDraft({ ...draft, [item.key]: e.target.checked })
                      }
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    {item.label}
                  </label>
                ))}
              </fieldset>

              <div>
                <label htmlFor="wf-labels" className="mb-1 block text-xs font-medium text-slate-700">
                  Auto-Issue Labels (comma-separated)
                </label>
                <Input
                  id="wf-labels"
                  value={draft.issueLabels}
                  onChange={(e) => setDraft({ ...draft, issueLabels: e.target.value })}
                  className="font-mono text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button type="submit">
                  <Save className="h-4 w-4" />
                  Save Pipeline
                </Button>
                <Button type="button" variant="outline" onClick={handleSaveAsNew}>
                  Save as Copy
                </Button>
              </div>
              {savedToast ? (
                <p role="status" className="text-xs font-medium text-emerald-700">
                  {savedToast}
                </p>
              ) : null}
            </form>

            {/* Saved Pipelines */}
            {workflows.length > 0 ? (
              <div className="mt-6 border-t border-slate-100 pt-4">
                <p className="mb-2 text-xs font-semibold text-slate-600">Saved Pipelines</p>
                <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                  {workflows.map((wf) => (
                    <div
                      key={wf.id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setDraft(wf)}
                        className={`min-w-0 flex-1 text-left cursor-pointer ${
                          wf.id === draft.id
                            ? 'font-semibold text-blue-700'
                            : 'text-slate-700 hover:text-slate-900'
                        }`}
                      >
                        <p className="truncate">{wf.name}</p>
                        <p className="truncate font-mono text-[11px] text-slate-500">
                          {wf.targetUrl} · Gate {wf.minScoreThreshold}/100
                        </p>
                      </button>
                      {workflows.length > 1 ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete pipeline ${wf.name}`}
                          onClick={() => onDeleteWorkflow(wf.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Right: Live YAML & Script Output */}
        <Card className="xl:col-span-7 flex flex-col">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Generated Repository Files</CardTitle>
              <CardDescription>
                Uses GitHub Secrets only — no credentials are ever hardcoded in YAML.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleCopy}>
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  handleDownload(
                    codeTab === 'yaml' ? 'seo-audit.yml' : 'seo-audit.mjs',
                    activeCode
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </Button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 space-y-4">
            <SegmentedTabs<CodeTab>
              ariaLabel="Generated GitHub Actions files"
              value={codeTab}
              onChange={setCodeTab}
              items={[
                { value: 'yaml', label: '.github/workflows/seo-audit.yml' },
                { value: 'script', label: 'scripts/seo-audit.mjs' },
              ]}
            />

            <pre className="max-h-[540px] overflow-auto rounded-md border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{activeCode}</code>
            </pre>

            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">Required GitHub Repository Secrets</p>
              <p className="mt-1">
                Configure under <strong>Settings → Secrets and variables → Actions</strong>:{' '}
                <code className="font-mono text-slate-900">GEMINI_API_KEY</code>
                {draft.includePageSpeed ? (
                  <>
                    , <code className="font-mono text-slate-900">PAGESPEED_API_KEY</code> (optional)
                  </>
                ) : null}
                {draft.includeSearchConsole ? (
                  <>
                    , <code className="font-mono text-slate-900">GSC_ACCESS_TOKEN</code>
                  </>
                ) : null}
                .
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Direct GitHub Issue Creation Panel */}
      <Card>
        <CardHeader>
          <CardTitle>Open SEO Error Issue in GitHub</CardTitle>
          <CardDescription>
            {githubConfigured && githubRepository
              ? `Connected to ${githubRepository} via server GITHUB_TOKEN.`
              : 'Configure GITHUB_TOKEN and GITHUB_REPOSITORY in server environment variables to open issues directly from this dashboard.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmitIssue} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="md:col-span-2">
                <label htmlFor="gh-issue-title" className="mb-1 block text-xs font-medium text-slate-700">
                  Issue Title
                </label>
                <Input
                  id="gh-issue-title"
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="gh-issue-labels" className="mb-1 block text-xs font-medium text-slate-700">
                  Labels
                </label>
                <Input
                  id="gh-issue-labels"
                  value={issueLabels}
                  onChange={(e) => setIssueLabels(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>
            <div>
              <label htmlFor="gh-issue-body" className="mb-1 block text-xs font-medium text-slate-700">
                Issue Markdown Body
              </label>
              <Textarea
                id="gh-issue-body"
                rows={5}
                value={issueBody}
                onChange={(e) => setIssueBody(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={issueSubmitting}>
                {issueSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <GitPullRequestDraft className="h-4 w-4" />
                )}
                Create GitHub Issue
              </Button>
              {issueResult ? (
                <p
                  role="status"
                  className={`text-xs font-medium ${
                    issueResult.isError ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {issueResult.message}{' '}
                  {issueResult.url && isSafeHttpUrl(issueResult.url) ? (
                    <a
                      href={issueResult.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-blue-700 underline"
                    >
                      Open in GitHub
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </p>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
