import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Github,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { IntegrationItem, WebhookDelivery } from '../../shared/types';
import {
  AnalysisStageScene,
  InlineSyncNotice,
  IntegrationsLoadingScene,
} from '../components/LoadingScenes';
import { ReviewQueuePanel } from '../components/ReviewQueueScene';
import { PageVisualBanner } from '../components/VisualAssets';
import { ConfirmDialog } from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatRelativeTime } from '../utils/formatters';
import { safeReadJson } from '../utils/http';

interface LoadedGitHubRepo {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  language: string;
  htmlUrl: string;
  updatedAt: string;
  openIssuesCount: number;
}

interface LoadedGitHubPr {
  number: number;
  title: string;
  state: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  htmlUrl: string;
  updatedAt: string;
}

export const IntegrationsPage: React.FC = () => {
  const {
    integrations,
    repositories,
    currentRole,
    updateIntegration,
    pushToast,
    navigate,
    githubStatus,
    refreshGitHubStatus,
    connectGitHubOAuth,
    disconnectGitHubOAuth,
    fetchMyGitHubRepos,
    fetchGitHubRepoInfo,
    analyzeGitHubTarget,
    workspaceHydrating,
    reviewJobs,
    queueMetrics,
    cancelQueuedJob,
    aiHealth,
    refreshAiHealth,
    openRepoAudit,
  } = useApp();

  const [configItem, setConfigItem] = useState<IntegrationItem | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<IntegrationItem | null>(null);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [loadingDeliveries, setLoadingDeliveries] = useState(true);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [testingPool, setTestingPool] = useState(false);
  const [lastDeliveryId, setLastDeliveryId] = useState('gh-deliv-1001');

  // Real GitHub OAuth & Live Repo Analyzer state
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [myRepos, setMyRepos] = useState<LoadedGitHubRepo[]>([]);
  const [loadingMyRepos, setLoadingMyRepos] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');

  const [repoInput, setRepoInput] = useState('');
  const [lookingUpRepo, setLookingUpRepo] = useState(false);
  const [inspectedRepo, setInspectedRepo] = useState<LoadedGitHubRepo | null>(null);
  const [inspectedPulls, setInspectedPulls] = useState<LoadedGitHubPr[]>([]);
  const [selectedPrNumber, setSelectedPrNumber] = useState<number | ''>('');
  const [analyzingRepo, setAnalyzingRepo] = useState(false);
  const [lookupError, setLookupError] = useState('');

  const isAdmin = currentRole === 'Admin';

  const loadDeliveries = useCallback(async () => {
    setLoadingDeliveries(true);
    try {
      const res = await fetch('/api/v1/integrations/github/deliveries');
      const json = await safeReadJson<any>(res);
      if (json?.ok && Array.isArray(json.data?.deliveries)) {
        setDeliveries(json.data.deliveries);
      }
    } catch {
      // Offline
    } finally {
      setLoadingDeliveries(false);
    }
  }, []);

  const loadMyGitHubRepos = useCallback(async () => {
    setLoadingMyRepos(true);
    const res = await fetchMyGitHubRepos();
    setLoadingMyRepos(false);
    if (res.ok) {
      setMyRepos(res.repos);
    }
  }, [fetchMyGitHubRepos]);

  useEffect(() => {
    void loadDeliveries();
    void refreshGitHubStatus();
  }, [loadDeliveries, refreshGitHubStatus]);

  useEffect(() => {
    if (githubStatus.connected) {
      void loadMyGitHubRepos();
    } else {
      setMyRepos([]);
    }
  }, [githubStatus.connected, loadMyGitHubRepos]);

  const handleLookupRepo = async (targetInput?: string) => {
    const queryValue = (targetInput ?? repoInput).trim();
    if (!queryValue) {
      setLookupError('Enter a GitHub repository like owner/repo or paste a GitHub repository URL.');
      return;
    }
    setLookupError('');
    setLookingUpRepo(true);
    setSelectedPrNumber('');
    const res = await fetchGitHubRepoInfo(queryValue);
    setLookingUpRepo(false);
    if (res.ok && res.repo) {
      setRepoInput(res.repo.fullName);
      setInspectedRepo(res.repo);
      setInspectedPulls(res.pulls || []);
      if (res.pulls && res.pulls.length > 0) {
        setSelectedPrNumber(res.pulls[0].number);
      }
    } else {
      setInspectedRepo(null);
      setInspectedPulls([]);
      setLookupError(res.error || 'Repository not found or requires GitHub OAuth sign-in.');
    }
  };

  const handleAnalyzeGitHub = async () => {
    const target = (inspectedRepo?.fullName || repoInput).trim();
    if (!target) {
      setLookupError('Enter a GitHub repository first.');
      return;
    }
    setLookupError('');
    setAnalyzingRepo(true);
    const res = await analyzeGitHubTarget({
      repoInput: target,
      prNumber: selectedPrNumber === '' ? undefined : Number(selectedPrNumber),
      branch: inspectedRepo?.defaultBranch,
    });
    setAnalyzingRepo(false);
    if (res.ok && res.auditKey) {
      openRepoAudit(res.auditKey);
    } else if (res.ok && res.prId) {
      navigate('pr-detail', res.prId);
    } else if (res.error) {
      setLookupError(res.error);
    }
  };

  const handleCopyCallback = () => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(githubStatus.callbackUrl);
      setCopiedCallback(true);
      setTimeout(() => setCopiedCallback(false), 1800);
    }
  };

  const runWebhookTest = async (opts: { replayDuplicate?: boolean; badSignature?: boolean }) => {
    setTestingWebhook(true);
    const deliveryId = opts.replayDuplicate
      ? lastDeliveryId
      : `gh-deliv-${Date.now().toString().slice(-6)}`;
    if (!opts.replayDuplicate) {
      setLastDeliveryId(deliveryId);
    }

    try {
      const res = await fetch('/api/v1/integrations/github/webhook-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deliveryId,
          repository: repositories[0]?.fullName || 'github-repository',
          prNumber: 1,
          prTitle: 'Signed webhook verification test',
          simulateBadSignature: Boolean(opts.badSignature),
        }),
      });
      const json = await safeReadJson<any>(res);
      if (!res.ok && json.error && !json.message) {
        pushToast({
          type: 'error',
          title: 'Webhook test failed',
          description: json.error,
        });
      } else {
        pushToast({
          type: json.verified ? (json.duplicate ? 'info' : 'success') : 'warning',
          title: json.verified
            ? json.duplicate
              ? 'Duplicate Webhook Ignored (Idempotent)'
              : 'HMAC-SHA256 Signature Verified'
            : 'Invalid Signature Blocked',
          description: String(json.message || json.error || ''),
        });
      }
      await loadDeliveries();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Webhook test failed',
        description: err instanceof Error ? err.message : 'Unable to reach server.',
      });
    } finally {
      setTestingWebhook(false);
    }
  };

  const renderProviderIcon = (provider: IntegrationItem['provider']) => {
    switch (provider) {
      case 'github':
        return <Github className="w-6 h-6 text-slate-900" />;
      case 'gitlab':
        return <GitBranch className="w-6 h-6 text-orange-600" />;
      case 'bitbucket':
        return <GitBranch className="w-6 h-6 text-blue-600" />;
      case 'jenkins':
        return <Wrench className="w-6 h-6 text-red-600" />;
      case 'jira':
        return <ShieldCheck className="w-6 h-6 text-blue-700" />;
      case 'slack':
        return <MessageSquare className="w-6 h-6 text-teal-600" />;
    }
  };

  const statusBadge = (status: IntegrationItem['status']) => {
    if (status === 'connected') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Connected
        </span>
      );
    }
    if (status === 'available') {
      return (
        <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-md">
          Available
        </span>
      );
    }
    if (status === 'not_configured') {
      return (
        <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-md">
          Not Configured
        </span>
      );
    }
    return (
      <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md">
        Planned Adapter
      </span>
    );
  };

  const filteredMyRepos = myRepos.filter((r) => {
    const q = repoSearch.trim().toLowerCase();
    return !q || r.fullName.toLowerCase().includes(q) || r.language.toLowerCase().includes(q);
  });

  const targetFullName = (inspectedRepo?.fullName || repoInput).trim().toLowerCase();
  const activeTargetJob =
    reviewJobs.find(
      (j) =>
        (j.status === 'processing' || j.status === 'queued') &&
        (!targetFullName || j.repository.toLowerCase() === targetFullName),
    ) ?? null;
  const hasActiveQueue = reviewJobs.some(
    (j) => j.status === 'processing' || j.status === 'queued',
  );

  if ((workspaceHydrating || loadingDeliveries) && integrations.length === 0) {
    return <IntegrationsLoadingScene />;
  }

  return (
    <div className="space-y-6">
      <PageVisualBanner
        visual="integrationsBridge"
        alt="GitHub OAuth and live repository review pipeline bridge illustration"
        eyebrow="Connected Pipelines"
        title="Integrations"
        description="Connect your GitHub account, authorize repositories, and run live AI code reviews"
      />

      {/* Real GitHub OAuth & Live Repository Analyzer Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Github className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-base font-bold text-slate-900">
                  Connect Your GitHub Account &amp; Repositories
                </h2>
                {githubStatus.connected && githubStatus.user ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Connected as @{githubStatus.user.login}
                  </span>
                ) : githubStatus.oauthConfigured ? (
                  <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-md">
                    OAuth Ready
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-md">
                    Public Repos Ready · OAuth Secrets Needed for Private Repos
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Authorize via GitHub OAuth to browse and analyze your private &amp; organization repositories, or paste any public <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">owner/repo</code> below to run an immediate live static + Gemini review.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {githubStatus.connected ? (
              <>
                <button
                  type="button"
                  onClick={() => void loadMyGitHubRepos()}
                  disabled={loadingMyRepos}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingMyRepos ? 'animate-spin' : ''}`} />
                  Refresh Repos
                </button>
                <button
                  type="button"
                  onClick={() => void disconnectGitHubOAuth()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-600 bg-white border border-red-200 hover:bg-red-50 rounded-lg"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void connectGitHubOAuth()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                <Github className="w-4 h-4" />
                Connect with GitHub (OAuth)
              </button>
            )}
          </div>
        </div>

        {/* OAuth Setup Helper (shown when GITHUB_CLIENT_ID / SECRET are not set yet) */}
        {!githubStatus.oauthConfigured && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5 text-xs text-slate-700">
            <p className="font-semibold text-slate-900">
              How to grant access to your private GitHub repositories (3 steps):
            </p>
            <ol className="list-decimal list-inside space-y-1 text-slate-600">
              <li>
                Open{' '}
                <a
                  href="https://github.com/settings/developers"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 font-semibold hover:underline inline-flex items-center gap-0.5"
                >
                  GitHub Developer Settings &rarr; OAuth Apps
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                and create a new OAuth App.
              </li>
              <li>Set the Authorization Callback URL to the exact URL below:</li>
              <li>
                Add <code className="font-mono bg-white border border-slate-200 px-1.5 py-0.5 rounded">GITHUB_CLIENT_ID</code> and{' '}
                <code className="font-mono bg-white border border-slate-200 px-1.5 py-0.5 rounded">GITHUB_CLIENT_SECRET</code> in AI Studio Secrets, then click <strong>Connect with GitHub (OAuth)</strong>.
              </li>
            </ol>
            <div className="flex items-center gap-2 pt-1">
              <code className="flex-1 font-mono text-[11px] bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-800 truncate">
                {githubStatus.callbackUrl}
              </code>
              <button
                type="button"
                onClick={handleCopyCallback}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg shrink-0"
              >
                {copiedCallback ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCallback ? 'Copied' : 'Copy Callback URL'}
              </button>
            </div>
          </div>
        )}

        {/* Connected User Repository Picker */}
        {githubStatus.connected && (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Your Authorized GitHub Repositories ({myRepos.length})
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={repoSearch}
                  onChange={(e) => setRepoSearch(e.target.value)}
                  placeholder="Filter your repos..."
                  aria-label="Filter your GitHub repositories"
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
            </div>

            {loadingMyRepos ? (
              <div className="space-y-3">
                <InlineSyncNotice label="Syncing authorized GitHub repositories..." icon="pr" />
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {[0, 1, 2, 3, 4, 5].map((idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-lg border border-slate-200 bg-white space-y-2 animate-pulse"
                    >
                      <div className="h-3.5 w-36 bg-slate-200 rounded" />
                      <div className="h-3 w-24 bg-slate-100 rounded" />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
                {filteredMyRepos.slice(0, 18).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => void handleLookupRepo(r.fullName)}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      inspectedRepo?.fullName === r.fullName
                        ? 'border-blue-500 bg-blue-50/40'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 truncate">
                        {r.fullName}
                      </span>
                      {r.private && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {r.language} · <span className="font-mono">{r.defaultBranch}</span>
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Live GitHub Repo / PR Analyzer Form (works for any public repo immediately, or private repos when connected) */}
        <div className="space-y-3 pt-1">
          <label htmlFor="github-repo-input" className="block text-xs font-bold text-slate-900">
            Analyze a Real GitHub Repository or Pull Request
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="github-repo-input"
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleLookupRepo();
                }
              }}
              placeholder="owner/repo or https://github.com/owner/repo"
              className="flex-1 px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
            <button
              type="button"
              disabled={lookingUpRepo || analyzingRepo}
              onClick={() => void handleLookupRepo()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {lookingUpRepo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderGit2 className="w-3.5 h-3.5" />}
              Load Repo &amp; PRs
            </button>
            <button
              type="button"
              disabled={analyzingRepo || !repoInput.trim()}
              onClick={() => void handleAnalyzeGitHub()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {analyzingRepo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              {analyzingRepo ? 'Analyzing GitHub Code...' : 'Run Live AI Review'}
            </button>
          </div>

          {lookingUpRepo && (
            <InlineSyncNotice label="Loading repository metadata & open pull requests..." icon="pr" />
          )}

          {lookupError && (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {lookupError}
            </p>
          )}

          {inspectedRepo && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-sm font-bold text-slate-900">
                    {inspectedRepo.fullName}
                  </span>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                    {inspectedRepo.language}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    branch: {inspectedRepo.defaultBranch}
                  </span>
                </div>
                <span className="text-xs text-slate-500">
                  {inspectedPulls.length} open pull request(s) found
                </span>
              </div>

              <div>
                <label htmlFor="github-pr-select" className="block text-xs font-semibold text-slate-700 mb-1">
                  Analysis Target
                </label>
                <select
                  id="github-pr-select"
                  value={selectedPrNumber}
                  onChange={(e) =>
                    setSelectedPrNumber(e.target.value === '' ? '' : Number(e.target.value))
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                >
                  <option value="">
                    Audit default branch ({inspectedRepo.defaultBranch}) source files
                  </option>
                  {inspectedPulls.map((pr) => (
                    <option key={pr.number} value={pr.number}>
                      PR #{pr.number}: {pr.title} ({pr.sourceBranch} &rarr; {pr.targetBranch})
                    </option>
                  ))}
                </select>
              </div>
              {analyzingRepo && (
                <AnalysisStageScene
                  job={
                    activeTargetJob ?? {
                      id: 'pending-gh-review',
                      repository: inspectedRepo.fullName,
                      prNumber: selectedPrNumber === '' ? 0 : Number(selectedPrNumber),
                      prTitle:
                        selectedPrNumber === ''
                          ? `Branch audit (${inspectedRepo.defaultBranch})`
                          : `Pull Request #${selectedPrNumber}`,
                      status: 'processing',
                      stage: 'fetching_github',
                      stageMessage: 'Fetching diff, running static outage scan & Gemini review...',
                    }
                  }
                  maxConcurrency={queueMetrics?.maxConcurrency ?? 2}
                  activeWorkers={queueMetrics?.activeWorkers ?? 1}
                  onCancel={(id) => void cancelQueuedJob(id)}
                  compact
                />
              )}
            </div>
          )}

          {!inspectedRepo && analyzingRepo && (
            <AnalysisStageScene
              job={
                activeTargetJob ?? {
                  id: 'pending-gh-review',
                  repository: repoInput.trim() || 'github/repository',
                  prNumber: 0,
                  prTitle: repoInput.trim() || 'GitHub Code Review',
                  status: 'processing',
                  stage: 'fetching_github',
                  stageMessage: 'Fetching repository files & queuing review (max 2 concurrent)...',
                }
              }
              maxConcurrency={queueMetrics?.maxConcurrency ?? 2}
              activeWorkers={queueMetrics?.activeWorkers ?? 1}
              onCancel={(id) => void cancelQueuedJob(id)}
              compact
            />
          )}
        </div>
      </div>

      {hasActiveQueue && <ReviewQueuePanel compact />}

      {/* Multi-Key & Multi-Model Automatic Failover Pool (10 Gemini + 10 OpenAI Slots) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-base font-bold text-slate-900">
                  Multi-Key &amp; Multi-Model Automatic Failover Pool (10 Gemini + 10 OpenAI)
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-md border ${
                    (aiHealth?.keyPool?.totalHealthy ?? 0) > 0
                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                      : aiHealth?.status === 'cooldown'
                        ? 'text-red-700 bg-red-50 border-red-200'
                        : 'text-amber-800 bg-amber-50 border-amber-200'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {aiHealth?.keyPool
                    ? `${aiHealth.keyPool.totalHealthy}/${aiHealth.keyPool.totalConfigured} Keys Healthy`
                    : aiHealth?.configured
                      ? '1/1 Key Healthy'
                      : 'No Keys Configured'}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                When any model or API key hits a <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">429</code> token/rate limit or <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">503</code> timeout, the server router automatically marks that slot in a 60s cooldown and switches to the next healthy Gemini key, fallback Gemini model (<code className="font-mono">gemini-3.5-flash-lite</code>), or OpenAI model (<code className="font-mono">gpt-4o-mini</code> &rarr; <code className="font-mono">gpt-4o</code>) within the same request.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              disabled={testingPool}
              onClick={async () => {
                setTestingPool(true);
                try {
                  const res = await fetch('/api/v1/ai/test', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({}),
                  });
                  const json = await safeReadJson<any>(res);
                  if (json?.ok && json.data?.ok) {
                    pushToast({
                      type: 'success',
                      title: 'Failover Pool Verified',
                      description: json.data.message || `Connected to ${json.data.model}`,
                    });
                  } else {
                    pushToast({
                      type: 'warning',
                      title: 'Failover Pool Probe Notice',
                      description: json?.data?.message || json?.error || 'All keys in cooldown or unconfigured.',
                    });
                  }
                  await refreshAiHealth(true);
                } catch (err) {
                  pushToast({
                    type: 'error',
                    title: 'Failover Pool Probe Error',
                    description: err instanceof Error ? err.message : 'Unable to reach AI health endpoint.',
                  });
                } finally {
                  setTestingPool(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              {testingPool ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Test Failover Pool
            </button>
            <button
              type="button"
              onClick={() => void refreshAiHealth(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Pool
            </button>
          </div>
        </div>

        {/* Pool Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
              Gemini Key Pool (Max 10)
            </span>
            <p className="text-lg font-bold font-mono text-slate-900 mt-1 tabular-nums">
              {aiHealth?.keyPool?.geminiHealthy ?? (aiHealth?.configured ? 1 : 0)} /{' '}
              {aiHealth?.keyPool?.geminiConfigured ?? (aiHealth?.configured ? 1 : 0)} Healthy
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
              GEMINI_API_KEY_1..10
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
              OpenAI Key Pool (Max 10)
            </span>
            <p className="text-lg font-bold font-mono text-slate-900 mt-1 tabular-nums">
              {aiHealth?.keyPool?.openaiHealthy ?? 0} / {aiHealth?.keyPool?.openaiConfigured ?? 0} Healthy
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
              OPENAI_API_KEY_1..10
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
              Active Route &amp; Key Slot
            </span>
            <p className="text-sm font-bold font-mono text-slate-900 mt-1 truncate">
              {aiHealth?.activeKeySlot || 'Gemini Key #1'}
            </p>
            <p className="text-[11px] text-blue-700 font-mono font-semibold mt-0.5 truncate">
              Model: {aiHealth?.activeModel || 'gemini-4-hydrogen'}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 block">
              Auto-Failover Switches
            </span>
            <p className="text-lg font-bold font-mono text-blue-700 mt-1 tabular-nums">
              {aiHealth?.failoverSwitchCount ?? 0} Switch(es)
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {aiHealth?.keyPool?.rateLimitedSlots ?? 0} slot(s) in cooldown
            </p>
          </div>
        </div>

        {/* 4-Stage Failover Escalation Ladder */}
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              4-Stage Automatic Failover Routing Order
            </h3>
            <span className="text-[11px] text-slate-500">
              Configure up to 10 Gemini keys &amp; 10 OpenAI keys in AI Studio Server Secrets
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
            {(
              aiHealth?.keyPool?.failoverChain ?? [
                'Gemini Primary (gemini-4-hydrogen) across up to 10 Gemini keys',
                'Gemini Fallback (gemini-3.5-flash-lite) across up to 10 Gemini keys',
                'OpenAI Primary (gpt-4o-mini) across up to 10 OpenAI keys',
                'OpenAI Fallback (gpt-4o) across up to 10 OpenAI keys',
              ]
            ).map((stageText, idx) => (
              <div
                key={idx}
                className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-start gap-2"
              >
                <span className="w-5 h-5 rounded-full bg-slate-900 text-white font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <span className="text-slate-700 font-medium leading-snug">{stageText}</span>
              </div>
            ))}
          </div>
          {aiHealth?.lastFailoverEvent && (
            <div className="text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 font-mono">
              Last Automatic Failover: {aiHealth.lastFailoverEvent}
            </div>
          )}
        </div>

        {/* Active Server Key Slots Table (Read-Only Masked Fingerprints) */}
        {aiHealth?.keyPool?.slots && aiHealth.keyPool.slots.length > 0 && (
          <div className="overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-100">
                  <th className="py-2 pr-3 font-semibold">Slot</th>
                  <th className="py-2 pr-3 font-semibold">Provider</th>
                  <th className="py-2 pr-3 font-semibold">Masked Key</th>
                  <th className="py-2 pr-3 font-semibold">Health Status</th>
                  <th className="py-2 pr-3 font-semibold">Last Model</th>
                  <th className="py-2 pr-3 font-semibold text-right">Requests</th>
                  <th className="py-2 font-semibold text-right">Failovers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {aiHealth.keyPool.slots.map((slot) => (
                  <tr key={slot.id}>
                    <td className="py-2.5 pr-3 font-semibold text-slate-900">{slot.name}</td>
                    <td className="py-2.5 pr-3 uppercase font-mono text-[11px] text-slate-600">
                      {slot.provider}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-600">{slot.maskedKey}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                          slot.healthStatus === 'healthy'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : slot.healthStatus === 'rate_limited'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {slot.healthStatus === 'healthy'
                          ? 'Healthy'
                          : slot.healthStatus === 'rate_limited'
                            ? '429 Cooldown'
                            : 'Invalid'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-600">
                      {slot.lastModelUsed || 'Standby'}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-800">
                      {slot.usageCount}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">
                      {slot.failoverCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Integration Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {integrations.map((item) => (
          <div
            key={item.id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-4"
          >
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                {renderProviderIcon(item.provider)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-base font-bold text-slate-900">{item.displayName}</h2>
                  {statusBadge(
                    item.provider === 'github' && githubStatus.connected ? 'connected' : item.status,
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{item.description}</p>
                {item.provider === 'github' && (
                  <p className="text-[11px] font-mono text-slate-500 mt-2">
                    {githubStatus.connected && githubStatus.user
                      ? `OAuth Account: @${githubStatus.user.login} · Live GitHub API active`
                      : `Installation: ${item.installationId} · ${item.connectedReposCount} workspace repos`}
                  </p>
                )}
              </div>
            </div>

            <div className="shrink-0">
              {item.provider === 'github' ? (
                <button
                  type="button"
                  onClick={() => setConfigItem(item)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                >
                  {item.status === 'connected' ? 'Configure' : 'Connect'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfigItem(item)}
                  className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg whitespace-nowrap"
                >
                  Details
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Live GitHub Webhook HMAC Verification & Idempotency Console */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              GitHub Webhook Verification &amp; Delivery Log
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Endpoint <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">POST /api/v1/webhooks/github</code> verifies{' '}
              <code className="font-mono">X-Hub-Signature-256</code> in constant time and deduplicates retries by{' '}
              <code className="font-mono">X-GitHub-Delivery</code>.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={testingWebhook}
              onClick={() => void runWebhookTest({})}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              {testingWebhook ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Test Signed Webhook
            </button>
            <button
              type="button"
              disabled={testingWebhook}
              onClick={() => void runWebhookTest({ replayDuplicate: true })}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              Test Duplicate Replay
            </button>
            <button
              type="button"
              disabled={testingWebhook}
              onClick={() => void runWebhookTest({ badSignature: true })}
              className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg"
            >
              Test Tampered Signature
            </button>
          </div>
        </div>

        {loadingDeliveries && deliveries.length === 0 ? (
          <div className="space-y-2.5 border-t border-slate-100 pt-4">
            <InlineSyncNotice label="Loading recent webhook deliveries..." icon="shield" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-9 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : deliveries.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center border-t border-slate-100">
            No webhook deliveries recorded in this server session yet. Click &ldquo;Test Signed Webhook&rdquo; to exercise the live HMAC verification and queue pipeline.
          </p>
        ) : (
          <div className="overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-slate-500 border-b border-slate-100">
                  <th className="py-2 pr-3 font-semibold">Delivery ID</th>
                  <th className="py-2 pr-3 font-semibold">Event</th>
                  <th className="py-2 pr-3 font-semibold">Repository</th>
                  <th className="py-2 pr-3 font-semibold">HMAC-SHA256</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 text-right font-semibold">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deliveries.slice(0, 8).map((d, idx) => (
                  <tr key={`${d.deliveryId}-${idx}`}>
                    <td className="py-2.5 pr-3 font-mono text-slate-800">{d.deliveryId}</td>
                    <td className="py-2.5 pr-3 font-mono text-slate-600">{d.event}</td>
                    <td className="py-2.5 pr-3 font-mono text-slate-700">{d.repository}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`font-semibold ${
                          d.signatureVerified ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {d.signatureVerified ? 'Verified' : 'Rejected'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 capitalize text-slate-700">
                      {d.status.replace('_', ' ')}
                    </td>
                    <td className="py-2.5 text-right text-slate-500 tabular-nums">
                      {formatRelativeTime(d.receivedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Configure Integration Modal */}
      {configItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="integration-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="integration-modal-title" className="text-base font-bold text-slate-900">
                {configItem.displayName} Integration
              </h2>
              <button
                type="button"
                onClick={() => setConfigItem(null)}
                aria-label="Close integration dialog"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {configItem.provider === 'github' ? (
              <div className="space-y-3 text-xs text-slate-600">
                <p>
                  GitHub OAuth &amp; App credentials remain strictly in server-side environment secrets (<code className="font-mono">GITHUB_CLIENT_ID</code>, <code className="font-mono">GITHUB_CLIENT_SECRET</code>, <code className="font-mono">GITHUB_WEBHOOK_SECRET</code>). Access tokens never leave the server.
                </p>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 font-mono text-[11px]">
                  <div>OAuth Configured: {githubStatus.oauthConfigured ? 'Yes' : 'No (set secrets)'}</div>
                  <div>Callback URL: {githubStatus.callbackUrl}</div>
                  <div>Webhook Endpoint: POST /api/v1/webhooks/github</div>
                </div>
                <div className="flex items-center justify-between pt-2">
                  {configItem.status === 'connected' ? (
                    <button
                      type="button"
                      disabled={!isAdmin}
                      onClick={() => {
                        setDisconnectTarget(configItem);
                        setConfigItem(null);
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-red-600 border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-40"
                    >
                      Disconnect GitHub App
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!isAdmin}
                      onClick={() => {
                        setConfigItem(null);
                        void connectGitHubOAuth();
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40"
                    >
                      Connect with GitHub (OAuth)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfigItem(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-slate-600">
                <p>
                  The <strong>{configItem.displayName}</strong> provider adapter is architected under the integration interface and is currently marked as <strong className="uppercase">{configItem.status.replace('_', ' ')}</strong>. It will not report a connected state until real organization OAuth/webhook credentials are provisioned and verified server-side.
                </p>
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setConfigItem(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={disconnectTarget !== null}
        title="Disconnect GitHub App?"
        description="Pull request webhook ingestion and automated GitHub review publishing will pause until reconnected."
        confirmLabel="Disconnect"
        confirmTone="red"
        onCancel={() => setDisconnectTarget(null)}
        onConfirm={() => {
          if (disconnectTarget) {
            void updateIntegration(disconnectTarget.id, {
              status: 'not_configured',
              webhookConfigured: false,
            });
          }
          setDisconnectTarget(null);
        }}
      />
    </div>
  );
};
