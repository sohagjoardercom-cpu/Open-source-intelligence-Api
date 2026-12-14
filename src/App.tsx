import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  FileSearch,
  GitBranch,
  LayoutDashboard,
  Lock,
  Menu,
  Sparkles,
  X,
} from 'lucide-react';
import { AiIntelligenceView } from './components/AiIntelligenceView';
import { GitHubAutomationView } from './components/GitHubAutomationView';
import { GoogleIntegrationsView } from './components/GoogleIntegrationsView';
import { OverviewView, type NavSection } from './components/OverviewView';
import { SecurityAccessModal } from './components/SecurityAccessModal';
import { Button } from './components/ui/primitives';
import { WebsiteAuditView } from './components/WebsiteAuditView';
import {
  INITIAL_AUDIT_REPORTS,
  INITIAL_KEYWORD_BUNDLES,
  INITIAL_PAGESPEED_REPORT,
  INITIAL_WORKFLOWS,
  SAMPLE_GSC_DATASET,
} from './data/seedData';
import { apiRequest } from './lib/api';
import type {
  GscDataset,
  IntegrationStatus,
  KeywordResearchBundle,
  PageSpeedReport,
  WebsiteAuditReport,
  WorkflowConfig,
} from './types/seo';

const STORAGE_KEYS = {
  audits: 'osi_audits_v1',
  keywords: 'osi_keywords_v1',
  gsc: 'osi_gsc_v1',
  pagespeed: 'osi_pagespeed_v1',
  workflows: 'osi_workflows_v1',
};

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  breadcrumb: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', breadcrumb: 'Overview', icon: LayoutDashboard },
  { id: 'audit', label: 'Website Audit', breadcrumb: 'Website SEO Audit', icon: FileSearch },
  { id: 'intelligence', label: 'AI Intelligence', breadcrumb: 'AI SEO Intelligence', icon: Sparkles },
  {
    id: 'google',
    label: 'Google Integrations',
    breadcrumb: 'Search Console & PageSpeed',
    icon: Activity,
  },
  { id: 'github', label: 'GitHub Automation', breadcrumb: 'GitHub Actions', icon: GitBranch },
];

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);

  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [audits, setAudits] = useState<WebsiteAuditReport[]>(() =>
    loadStored(STORAGE_KEYS.audits, INITIAL_AUDIT_REPORTS)
  );
  const [selectedAuditId, setSelectedAuditId] = useState<string>(
    () => loadStored(STORAGE_KEYS.audits, INITIAL_AUDIT_REPORTS)[0]?.id || ''
  );
  const [keywordBundles, setKeywordBundles] = useState<KeywordResearchBundle[]>(() =>
    loadStored(STORAGE_KEYS.keywords, INITIAL_KEYWORD_BUNDLES)
  );
  const [gscDataset, setGscDataset] = useState<GscDataset>(() =>
    loadStored(STORAGE_KEYS.gsc, SAMPLE_GSC_DATASET)
  );
  const [pageSpeedReport, setPageSpeedReport] = useState<PageSpeedReport>(() =>
    loadStored(STORAGE_KEYS.pagespeed, INITIAL_PAGESPEED_REPORT)
  );
  const [workflows, setWorkflows] = useState<WorkflowConfig[]>(() =>
    loadStored(STORAGE_KEYS.workflows, INITIAL_WORKFLOWS)
  );

  const [isAuditing, setIsAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const data = await apiRequest<IntegrationStatus>('/api/status');
      setStatus(data);
    } catch {
      // Keep UI functional even if status check fails transiently
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeNav]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.audits, JSON.stringify(audits.slice(0, 15)));
    } catch {
      // Ignore storage quota errors
    }
  }, [audits]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.keywords,
        JSON.stringify(keywordBundles.slice(0, 10))
      );
    } catch {
      // Ignore
    }
  }, [keywordBundles]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.gsc, JSON.stringify(gscDataset));
    } catch {
      // Ignore
    }
  }, [gscDataset]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.pagespeed, JSON.stringify(pageSpeedReport));
    } catch {
      // Ignore
    }
  }, [pageSpeedReport]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.workflows, JSON.stringify(workflows));
    } catch {
      // Ignore
    }
  }, [workflows]);

  const handleRunAudit = async (url: string, targetKeyword?: string, includeAi = true) => {
    setAuditError(null);
    setIsAuditing(true);
    try {
      const res = await apiRequest<{ report: WebsiteAuditReport; aiError: string | null }>(
        '/api/audit',
        {
          method: 'POST',
          body: { url, targetKeyword, includeAi },
        }
      );
      setAudits((prev) => [res.report, ...prev]);
      setSelectedAuditId(res.report.id);
      setActiveNav('audit');
      if (res.aiError) {
        setAuditError(`Crawl completed, but Gemini AI insights reported: ${res.aiError}`);
      }
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e.code === 'AUTH_REQUIRED') {
        setSecurityModalOpen(true);
      }
      setAuditError(e.message || 'Live website audit failed.');
    } finally {
      setIsAuditing(false);
    }
  };

  const handleDeleteAudit = (id: string) => {
    setAudits((prev) => {
      const remaining = prev.filter((a) => a.id !== id);
      const next = remaining.length > 0 ? remaining : INITIAL_AUDIT_REPORTS;
      if (selectedAuditId === id) {
        setSelectedAuditId(next[0].id);
      }
      return next;
    });
  };

  const handleAddBundle = (bundle: KeywordResearchBundle) => {
    setKeywordBundles((prev) => [bundle, ...prev]);
  };

  const handleToggleKeywordQueue = (bundleId: string, keywordId: string) => {
    setKeywordBundles((prev) =>
      prev.map((bundle) =>
        bundle.id !== bundleId
          ? bundle
          : {
              ...bundle,
              keywords: bundle.keywords.map((kw) =>
                kw.id === keywordId ? { ...kw, queued: !kw.queued } : kw
              ),
            }
      )
    );
  };

  const handleSaveWorkflow = (config: WorkflowConfig) => {
    setWorkflows((prev) => {
      const exists = prev.some((w) => w.id === config.id);
      if (exists) {
        return prev.map((w) => (w.id === config.id ? config : w));
      }
      return [config, ...prev];
    });
  };

  const handleDeleteWorkflow = (id: string) => {
    setWorkflows((prev) => {
      const next = prev.filter((w) => w.id !== id);
      return next.length > 0 ? next : INITIAL_WORKFLOWS;
    });
  };

  const currentNavMeta = NAV_ITEMS.find((n) => n.id === activeNav) || NAV_ITEMS[0];

  const renderNavLinks = (onAfterSelect?: () => void) => (
    <nav aria-label="Primary workspace navigation" className="flex-1 space-y-1 px-3 py-4">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeNav === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveNav(item.id);
              onAfterSelect?.();
            }}
            aria-current={active ? 'page' : undefined}
            className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap ${
              active
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar (248px) */}
      <aside className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen border-r border-slate-200 bg-white">
        <div className="flex h-14 items-center border-b border-slate-200 px-5">
          <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Open SEO Intelligence
          </span>
        </div>

        {renderNavLinks()}

        <div className="border-t border-slate-200 p-4 space-y-2">
          <p className="text-xs text-slate-500">Target Property</p>
          <p className="font-mono text-xs font-medium text-slate-900 truncate">
            https://pe2p.com/
          </p>
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => setSecurityModalOpen(true)}
          >
            <Lock className="h-3.5 w-3.5" />
            Access & Security
          </Button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative flex w-64 max-w-[80vw] flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
                Open SEO Intelligence
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            {renderNavLinks(() => setMobileMenuOpen(false))}
            <div className="border-t border-slate-200 p-4">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setSecurityModalOpen(true);
                }}
              >
                <Lock className="h-3.5 w-3.5" />
                Access & Security
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract (Breadcrumbs left, 1 primary action right) */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-500 sm:inline whitespace-nowrap">
                Open SEO Intelligence
              </span>
              <span aria-hidden="true" className="hidden text-slate-300 sm:inline">
                /
              </span>
              <span className="truncate font-semibold text-slate-900">
                {currentNavMeta.breadcrumb}
              </span>
            </div>
          </div>

          <Button
            size="sm"
            onClick={() => {
              if (activeNav === 'audit') {
                void handleRunAudit(audits[0]?.url || 'https://pe2p.com/');
              } else {
                setActiveNav('audit');
              }
            }}
            disabled={isAuditing}
          >
            {activeNav === 'audit' ? (isAuditing ? 'Auditing...' : 'Re-Run Audit') : 'New Audit'}
          </Button>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-4 sm:p-6">
          {activeNav === 'overview' ? (
            <OverviewView
              audits={audits}
              keywordBundles={keywordBundles}
              gscDataset={gscDataset}
              pageSpeedReport={pageSpeedReport}
              status={status}
              isAuditing={isAuditing}
              auditError={auditError}
              onRunAudit={handleRunAudit}
              onSelectAudit={setSelectedAuditId}
              onNavigate={setActiveNav}
            />
          ) : null}

          {activeNav === 'audit' ? (
            <WebsiteAuditView
              audits={audits}
              selectedAuditId={selectedAuditId}
              isAuditing={isAuditing}
              auditError={auditError}
              githubConfigured={status?.githubConfigured ?? false}
              onSelectAudit={setSelectedAuditId}
              onRunAudit={handleRunAudit}
              onDeleteAudit={handleDeleteAudit}
            />
          ) : null}

          {activeNav === 'intelligence' ? (
            <AiIntelligenceView
              bundles={keywordBundles}
              onAddBundle={handleAddBundle}
              onToggleKeywordQueue={handleToggleKeywordQueue}
            />
          ) : null}

          {activeNav === 'google' ? (
            <GoogleIntegrationsView
              gscDataset={gscDataset}
              gscConfigured={status?.gscConfigured ?? false}
              pageSpeedReport={pageSpeedReport}
              onUpdateGscDataset={setGscDataset}
              onUpdatePageSpeed={setPageSpeedReport}
            />
          ) : null}

          {activeNav === 'github' ? (
            <GitHubAutomationView
              workflows={workflows}
              latestAudit={audits[0]}
              githubConfigured={status?.githubConfigured ?? false}
              githubRepository={status?.githubRepository ?? null}
              onSaveWorkflow={handleSaveWorkflow}
              onDeleteWorkflow={handleDeleteWorkflow}
            />
          ) : null}
        </main>
      </div>

      <SecurityAccessModal
        open={securityModalOpen}
        status={status}
        onClose={() => setSecurityModalOpen(false)}
        onAuthUpdated={fetchStatus}
      />
    </div>
  );
}
