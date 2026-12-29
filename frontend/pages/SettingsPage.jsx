import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  FolderGit2,
  Github,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  Send,
  Shield,
  Sliders,
  X,
} from 'lucide-react';
import { computeAiAccuracyMetrics } from '../shared/reviewAccuracy.js';
import {
  AnalysisStageScene,
  InlineSyncNotice,
  SettingsLoadingScene,
} from '../components/common/LoadingScenes.jsx';
import { PageVisualBanner } from '../components/common/VisualAssets.jsx';
import { DaisyThemeSwitcher } from '../components/common/DaisyThemeSwitcher.jsx';
import { ConfirmDialog, SeverityBadge } from '../components/common/ui.jsx';
import { ReviewQueuePanel } from '../components/review/ReviewQueueScene.jsx';
import { useApp } from '../context/AppContext.jsx';
import { formatRelativeTime } from '../utils/formatters.js';
import { apiFetch, safeReadJson } from '../services/http.js';

const ToggleRow = ({ label, description, checked, disabled, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-3.5 border-b border-base-200 last:border-b-0">
    <div>
      <p className="text-sm font-medium text-base-content">{label}</p>
      {description && <p className="text-xs text-base-content/60 mt-0.5">{description}</p>}
    </div>
    <input
      type="checkbox"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="toggle toggle-primary toggle-sm shrink-0"
    />
  </div>
);

export const SettingsPage = ({
  initialTab = 'general',
}) => {
  const {
    settings,
    currentRole,
    aiHealth,
    repositories,
    findings,
    integrations,
    updateIntegration,
    githubStatus,
    refreshGitHubStatus,
    connectGitHubOAuth,
    disconnectGitHubOAuth,
    fetchMyGitHubRepos,
    fetchGitHubRepoInfo,
    analyzeGitHubTarget,
    openRepoAudit,
    navigate,
    quotaStatus,
    refreshAiHealth,
    saveSettings,
    resetSettings,
    pushToast,
    workspaceHydrating,
    reviewJobs,
    queueMetrics,
    cancelQueuedJob,
  } = useApp();

  const accuracyMetrics = computeAiAccuracyMetrics(findings);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [draft, setDraft] = useState(settings);
  const [testingAi, setTestingAi] = useState(false);
  const [testingSlack, setTestingSlack] = useState(false);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueSnapshot, setQueueSnapshot] = useState(null);

  // GitHub & Webhooks tab state
  const [configItem, setConfigItem] = useState(null);
  const [disconnectTarget, setDisconnectTarget] = useState(null);
  const [deliveries, setDeliveries] = useState([]);
  const [loadingDeliveries, setLoadingDeliveries] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [lastDeliveryId, setLastDeliveryId] = useState('gh-deliv-1001');
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [myRepos, setMyRepos] = useState([]);
  const [loadingMyRepos, setLoadingMyRepos] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');
  const [repoInput, setRepoInput] = useState('');
  const [lookingUpRepo, setLookingUpRepo] = useState(false);
  const [inspectedRepo, setInspectedRepo] = useState(null);
  const [inspectedPulls, setInspectedPulls] = useState([]);
  const [selectedPrNumber, setSelectedPrNumber] = useState('');
  const [analyzingRepo, setAnalyzingRepo] = useState(false);
  const [lookupError, setLookupError] = useState('');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const fetchQueueSnapshot = useCallback(async (forceQuotaSync = false) => {
    setLoadingQueue(true);
    try {
      if (forceQuotaSync) {
        await refreshAiHealth(true);
      }
      const res = await apiFetch(`/api/v1/jobs?limit=10${forceQuotaSync ? '&sync=true' : ''}`, {
        credentials: 'include',
      });
      const json = await safeReadJson(res);
      if (res.ok && json.ok && json.data) {
        setQueueSnapshot(json.data);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingQueue(false);
    }
  }, [refreshAiHealth]);

  const loadDeliveries = useCallback(async () => {
    setLoadingDeliveries(true);
    try {
      const res = await apiFetch('/api/v1/integrations/github/deliveries');
      const json = await safeReadJson(res);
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
    if (activeTab === 'ai_model') {
      void fetchQueueSnapshot(true);
    } else if (activeTab === 'github') {
      void loadDeliveries();
      void refreshGitHubStatus();
    }
  }, [activeTab, fetchQueueSnapshot, loadDeliveries, refreshGitHubStatus]);

  useEffect(() => {
    if (activeTab === 'github' && githubStatus.connected) {
      void loadMyGitHubRepos();
    } else if (!githubStatus.connected) {
      setMyRepos([]);
    }
  }, [activeTab, githubStatus.connected, loadMyGitHubRepos]);

  const canEdit = currentRole === 'Admin' || currentRole === 'Tech Lead';
  const isAdmin = currentRole === 'Admin';

  const handleSave = async (e) => {
    e.preventDefault();
    if (!draft.organizationName.trim()) {
      pushToast({
        type: 'error',
        title: 'Validation error',
        description: 'Organization name cannot be empty.',
      });
      return;
    }
    await saveSettings(draft);
  };

  const handleTestAiProvider = async () => {
    setTestingAi(true);
    try {
      const res = await apiFetch('/api/v1/admin/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: draft.defaultModel }),
      });
      const json = await safeReadJson(res);
      await refreshAiHealth();
      pushToast({
        type: json.ok ? 'success' : 'error',
        title: json.ok ? 'Gemini Provider Verified' : 'Gemini Provider Check Failed',
        description: json.data?.message || json.error || 'Check server environment secret.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Provider check error',
        description: err instanceof Error ? err.message : 'Unable to reach API server.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleTestSlackAlert = async () => {
    const url = draft.slackWebhookUrl.trim();
    if (!url) {
      pushToast({
        type: 'warning',
        title: 'Webhook URL Required',
        description: 'Enter an HTTPS Slack or alert webhook URL first.',
      });
      return;
    }
    setTestingSlack(true);
    try {
      const res = await apiFetch('/api/v1/alerts/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: url,
          title: 'Test Alert Connection',
          repoName: draft.organizationName || 'Workspace',
          qualityScore: 94,
          criticalCount: 0,
          highCount: 0,
          summary: 'AI Code Reviewer alert webhook is connected and ready to report high/critical findings.',
        }),
      });
      const json = await safeReadJson(res);
      pushToast({
        type: json.ok ? 'success' : 'error',
        title: json.ok ? 'Test Alert Delivered' : 'Alert Delivery Failed',
        description: json.data?.message || json.error || 'Check your webhook URL and try again.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Alert Test Error',
        description: err instanceof Error ? err.message : 'Unable to reach server.',
      });
    } finally {
      setTestingSlack(false);
    }
  };

  const handleLookupRepo = async (targetInput) => {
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

  const runWebhookTest = async (opts) => {
    setTestingWebhook(true);
    const deliveryId = opts.replayDuplicate
      ? lastDeliveryId
      : `gh-deliv-${Date.now().toString().slice(-6)}`;
    if (!opts.replayDuplicate) {
      setLastDeliveryId(deliveryId);
    }

    try {
      const res = await apiFetch('/api/v1/integrations/github/webhook-test', {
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
      const json = await safeReadJson(res);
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

  const tabs = [
    { id: 'general', label: 'General' },
    { id: 'github', label: 'GitHub & Webhooks' },
    { id: 'rules', label: 'Review Rules' },
    { id: 'ai_model', label: 'AI Model & Quota' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'security', label: 'Security & RBAC' },
  ];

  if (workspaceHydrating && !settings.organizationName) {
    return <SettingsLoadingScene />;
  }

  return (
    <div className="space-y-6">
      <PageVisualBanner
        visual="integrationsBridge"
        alt="Workspace policy, GitHub OAuth, and AI review configuration"
        eyebrow="Workspace & Connections"
        title="Settings"
        description="Configure GitHub OAuth & webhooks, AI review rules, quality checks, model settings, and organization preferences."
      />

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="tabs tabs-border border-b border-base-300 overflow-x-auto flex-nowrap"
      >
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`tab font-semibold whitespace-nowrap shrink-0 ${
                active ? 'tab-active text-primary' : 'text-base-content/65 hover:text-base-content'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab: GitHub & Webhooks (Outside Settings form so Enter runs repo lookup) */}
      {activeTab === 'github' ? (
        <div className="space-y-6 max-w-5xl">
          {/* Real GitHub OAuth & Live Repository Analyzer Card */}
          <div className="bg-base-100 border border-base-300 rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-base-200">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-neutral text-neutral-content flex items-center justify-center shrink-0">
                  <Github className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-base font-bold text-base-content">
                      Connect Your GitHub Account &amp; Repositories
                    </h2>
                    {githubStatus.connected && githubStatus.user ? (
                      <span className="badge badge-soft badge-success badge-sm font-semibold gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Connected as @{githubStatus.user.login}
                      </span>
                    ) : githubStatus.oauthConfigured ? (
                      <span className="badge badge-soft badge-primary badge-sm font-semibold">
                        OAuth Ready
                      </span>
                    ) : (
                      <span className="badge badge-soft badge-warning badge-sm font-semibold">
                        Public Repos Ready · OAuth Secrets Needed for Private Repos
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-base-content/70 mt-1">
                    Authorize via GitHub OAuth to browse and analyze private &amp; organization repositories, or paste any public{' '}
                    <code className="font-mono bg-base-200 px-1 py-0.5 rounded">owner/repo</code> below to run an immediate live static + Gemini review.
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
                      className="btn btn-outline border-base-300 bg-base-100 btn-sm text-xs gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingMyRepos ? 'animate-spin' : ''}`} />
                      Refresh Repos
                    </button>
                    <button
                      type="button"
                      onClick={() => void disconnectGitHubOAuth()}
                      className="btn btn-outline btn-error btn-sm text-xs gap-1.5"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void connectGitHubOAuth()}
                    className="btn btn-neutral btn-sm text-xs gap-2"
                  >
                    <Github className="w-4 h-4" />
                    Connect with GitHub (OAuth)
                  </button>
                )}
              </div>
            </div>

            {!githubStatus.oauthConfigured && (
              <div className="bg-base-200/70 border border-base-300 rounded-lg p-4 space-y-2.5 text-xs text-base-content/80">
                <p className="font-semibold text-base-content">
                  How to grant access to your private GitHub repositories (3 steps):
                </p>
                <ol className="list-decimal list-inside space-y-1 text-base-content/70">
                  <li>
                    Open{' '}
                    <a
                      href="https://github.com/settings/developers"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary font-semibold hover:underline inline-flex items-center gap-0.5"
                    >
                      GitHub Developer Settings &rarr; OAuth Apps
                      <ExternalLink className="w-3 h-3" />
                    </a>{' '}
                    and create a new OAuth App.
                  </li>
                  <li>Set the Authorization Callback URL to the exact URL below:</li>
                  <li>
                    Add <code className="font-mono bg-base-100 border border-base-300 px-1.5 py-0.5 rounded">GITHUB_CLIENT_ID</code> and{' '}
                    <code className="font-mono bg-base-100 border border-base-300 px-1.5 py-0.5 rounded">GITHUB_CLIENT_SECRET</code> in server secrets, then click <strong>Connect with GitHub (OAuth)</strong>.
                  </li>
                </ol>
                <div className="flex items-center gap-2 pt-1">
                  <code className="flex-1 font-mono text-[11px] bg-base-100 border border-base-300 rounded-lg px-3 py-2 text-base-content truncate">
                    {githubStatus.callbackUrl}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyCallback}
                    className="btn btn-outline border-base-300 bg-base-100 btn-sm text-xs gap-1.5 shrink-0"
                  >
                    {copiedCallback ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCallback ? 'Copied' : 'Copy Callback URL'}
                  </button>
                </div>
              </div>
            )}

            {githubStatus.connected && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-base-content">
                    Your Authorized GitHub Repositories ({myRepos.length})
                  </h3>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-base-content/45 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={repoSearch}
                      onChange={(e) => setRepoSearch(e.target.value)}
                      placeholder="Filter your repos..."
                      aria-label="Filter your GitHub repositories"
                      className="input input-bordered input-sm w-full pl-8 text-xs bg-base-100"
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
                          className="p-3 rounded-lg border border-base-300 bg-base-100 space-y-2 animate-pulse"
                        >
                          <div className="h-3.5 w-36 bg-base-300 rounded" />
                          <div className="h-3 w-24 bg-base-200 rounded" />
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
                            ? 'border-primary bg-primary/10'
                            : 'border-base-300 hover:border-primary/40 bg-base-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-base-content truncate">
                            {r.fullName}
                          </span>
                          {r.private && <Lock className="w-3 h-3 text-base-content/45 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-base-content/60 mt-1">
                          {r.language} · <span className="font-mono">{r.defaultBranch}</span>
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Live GitHub Repo / PR Analyzer Form */}
            <div className="space-y-3 pt-1">
              <label htmlFor="github-repo-input" className="block text-xs font-bold text-base-content">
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
                  className="input input-bordered input-sm h-10 flex-1 font-mono bg-base-100 text-sm"
                />
                <button
                  type="button"
                  disabled={lookingUpRepo || analyzingRepo}
                  onClick={() => void handleLookupRepo()}
                  className="btn btn-outline border-base-300 bg-base-100 btn-sm h-10 text-xs gap-1.5 whitespace-nowrap"
                >
                  {lookingUpRepo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderGit2 className="w-3.5 h-3.5" />}
                  Load Repo &amp; PRs
                </button>
                <button
                  type="button"
                  disabled={analyzingRepo || !repoInput.trim()}
                  onClick={() => void handleAnalyzeGitHub()}
                  className="btn btn-primary btn-sm h-10 text-xs gap-1.5 whitespace-nowrap"
                >
                  {analyzingRepo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  {analyzingRepo ? 'Analyzing GitHub Code...' : 'Run Live AI Review'}
                </button>
              </div>

              {lookingUpRepo && (
                <InlineSyncNotice label="Loading repository metadata & open pull requests..." icon="pr" />
              )}

              {lookupError && (
                <div className="alert alert-error alert-soft text-xs py-2 px-3">
                  {lookupError}
                </div>
              )}

              {inspectedRepo && (
                <div className="bg-base-200/70 border border-base-300 rounded-lg p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm font-bold text-base-content">
                        {inspectedRepo.fullName}
                      </span>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-base-100 border border-base-300 text-base-content/75">
                        {inspectedRepo.language}
                      </span>
                      <span className="text-[11px] font-mono text-base-content/60">
                        branch: {inspectedRepo.defaultBranch}
                      </span>
                    </div>
                    <span className="text-xs text-base-content/60">
                      {inspectedPulls.length} open pull request(s) found
                    </span>
                  </div>

                  <div>
                    <label htmlFor="github-pr-select" className="block text-xs font-semibold text-base-content/80 mb-1">
                      Analysis Target
                    </label>
                    <select
                      id="github-pr-select"
                      value={selectedPrNumber}
                      onChange={(e) =>
                        setSelectedPrNumber(e.target.value === '' ? '' : Number(e.target.value))
                      }
                      className="select select-bordered select-sm w-full bg-base-100 text-xs"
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

          {/* Connected Provider Status Cards (GitHub & Slack) */}
          {integrations.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {integrations.map((item) => {
                const effectiveStatus =
                  item.provider === 'github' && githubStatus.connected ? 'connected' : item.status;
                return (
                  <div
                    key={item.id}
                    className="bg-base-100 border border-base-300 rounded-xl p-5 flex items-start justify-between gap-4"
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-base-200 border border-base-300 flex items-center justify-center shrink-0">
                        {item.provider === 'github' ? (
                          <Github className="w-6 h-6 text-base-content" />
                        ) : (
                          <MessageSquare className="w-6 h-6 text-accent" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <h3 className="text-base font-bold text-base-content">{item.displayName}</h3>
                          <span
                            className={`badge badge-sm font-semibold ${
                              effectiveStatus === 'connected'
                                ? 'badge-success badge-soft'
                                : effectiveStatus === 'available'
                                  ? 'badge-primary badge-soft'
                                  : 'badge-ghost'
                            }`}
                          >
                            {effectiveStatus === 'connected'
                              ? 'Connected'
                              : effectiveStatus === 'available'
                                ? 'Available'
                                : 'Not Configured'}
                          </span>
                        </div>
                        <p className="text-xs text-base-content/70 mt-1.5 leading-relaxed">
                          {item.description}
                        </p>
                        {item.provider === 'github' && (
                          <p className="text-[11px] font-mono text-base-content/55 mt-2">
                            {githubStatus.connected && githubStatus.user
                              ? `OAuth Account: @${githubStatus.user.login} · Live GitHub API active`
                              : `Installation: ${item.installationId} · ${item.connectedReposCount} workspace repos`}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfigItem(item)}
                      className="btn btn-outline border-base-300 bg-base-100 btn-xs h-8 shrink-0"
                    >
                      {effectiveStatus === 'connected' ? 'Configure' : 'Details'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* GitHub Webhook HMAC Verification & Delivery Log */}
          <div className="bg-base-100 border border-base-300 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-base-content">
                  GitHub Webhook Verification &amp; Delivery Log
                </h2>
                <p className="text-xs text-base-content/60 mt-0.5">
                  Endpoint <code className="font-mono bg-base-200 px-1.5 py-0.5 rounded">POST /api/v1/webhooks/github</code> verifies{' '}
                  <code className="font-mono">X-Hub-Signature-256</code> in constant time and deduplicates retries by{' '}
                  <code className="font-mono">X-GitHub-Delivery</code>.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={testingWebhook}
                  onClick={() => void runWebhookTest({})}
                  className="btn btn-primary btn-xs h-8 gap-1.5"
                >
                  {testingWebhook ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Test Signed Webhook
                </button>
                <button
                  type="button"
                  disabled={testingWebhook}
                  onClick={() => void runWebhookTest({ replayDuplicate: true })}
                  className="btn btn-outline border-base-300 bg-base-100 btn-xs h-8"
                >
                  Test Duplicate Replay
                </button>
                <button
                  type="button"
                  disabled={testingWebhook}
                  onClick={() => void runWebhookTest({ badSignature: true })}
                  className="btn btn-soft btn-error btn-xs h-8"
                >
                  Test Tampered Signature
                </button>
              </div>
            </div>

            {loadingDeliveries && deliveries.length === 0 ? (
              <div className="space-y-2.5 border-t border-base-200 pt-4">
                <InlineSyncNotice label="Loading recent webhook deliveries..." icon="shield" />
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-9 bg-base-200 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : deliveries.length === 0 ? (
              <p className="text-xs text-base-content/60 py-4 text-center border-t border-base-200">
                No webhook deliveries recorded in this server session yet. Click &ldquo;Test Signed Webhook&rdquo; to exercise the live HMAC verification and queue pipeline.
              </p>
            ) : (
              <div className="overflow-x-auto border-t border-base-200 pt-3">
                <table className="table table-xs w-full text-left text-xs">
                  <thead>
                    <tr className="text-base-content/60 border-b border-base-200">
                      <th className="py-2 pr-3 font-semibold">Delivery ID</th>
                      <th className="py-2 pr-3 font-semibold">Event</th>
                      <th className="py-2 pr-3 font-semibold">Repository</th>
                      <th className="py-2 pr-3 font-semibold">HMAC-SHA256</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 text-right font-semibold">Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-base-200">
                    {deliveries.slice(0, 8).map((d, idx) => (
                      <tr key={`${d.deliveryId}-${idx}`}>
                        <td className="py-2.5 pr-3 font-mono text-base-content">{d.deliveryId}</td>
                        <td className="py-2.5 pr-3 font-mono text-base-content/70">{d.event}</td>
                        <td className="py-2.5 pr-3 font-mono text-base-content/85">{d.repository}</td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`font-semibold ${
                              d.signatureVerified ? 'text-success' : 'text-error'
                            }`}
                          >
                            {d.signatureVerified ? 'Verified' : 'Rejected'}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 capitalize text-base-content/80">
                          {d.status.replace('_', ' ')}
                        </td>
                        <td className="py-2.5 text-right text-base-content/60 tabular-nums">
                          {formatRelativeTime(d.receivedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Form-backed Settings Tabs */
        <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
          {activeTab === 'general' && (
            <div className="space-y-5">
              <div className="card bg-base-100 border border-base-300">
                <div className="card-body p-6 space-y-5">
                  <h2 className="text-base font-bold text-base-content">Project Settings</h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="org-name-input" className="block text-xs font-semibold text-base-content/75 mb-1.5">
                        Organization Name
                      </label>
                      <input
                        id="org-name-input"
                        type="text"
                        disabled={!canEdit}
                        value={draft.organizationName}
                        onChange={(e) => setDraft({ ...draft, organizationName: e.target.value })}
                        className="input input-bordered input-sm h-10 w-full bg-base-100 text-base-content"
                      />
                    </div>

                    <div>
                      <label htmlFor="default-lang-select" className="block text-xs font-semibold text-base-content/75 mb-1.5">
                        Default Language
                      </label>
                      <select
                        id="default-lang-select"
                        disabled={!canEdit}
                        value={draft.defaultLanguage}
                        onChange={(e) => setDraft({ ...draft, defaultLanguage: e.target.value })}
                        className="select select-bordered select-sm h-10 w-full bg-base-100 text-base-content"
                      >
                        <option>JavaScript / TypeScript</option>
                        <option>Node.js / Express</option>
                        <option>Python</option>
                        <option>Go</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label htmlFor="threshold-slider" className="text-xs font-semibold text-base-content/75">
                        Quality Score Threshold
                      </label>
                      <span className="px-2.5 py-1 text-xs font-bold font-mono tabular-nums bg-base-200 border border-base-300 rounded-md text-base-content">
                        {draft.qualityScoreThreshold}
                      </span>
                    </div>
                    <input
                      id="threshold-slider"
                      type="range"
                      min={50}
                      max={98}
                      disabled={!canEdit}
                      value={draft.qualityScoreThreshold}
                      onChange={(e) =>
                        setDraft({ ...draft, qualityScoreThreshold: Number(e.target.value) })
                      }
                      className="range range-primary range-xs w-full"
                    />
                    <p className="text-xs text-base-content/60 mt-1">
                      Pull requests scoring below {draft.qualityScoreThreshold}/100 are highlighted for closer human inspection.
                    </p>
                  </div>
                </div>
              </div>

              <div className="card bg-base-100 border border-base-300">
                <div className="card-body p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-bold text-base-content">Appearance &amp; DaisyUI Theme</h2>
                    <p className="text-xs text-base-content/65 mt-0.5">
                      Switch between custom Trayistats themes and curated DaisyUI v5 themes. Your selection persists automatically.
                    </p>
                  </div>
                  <DaisyThemeSwitcher variant="cards" />
                </div>
              </div>

              <div className="card bg-base-100 border border-base-300">
                <div className="card-body p-6">
                  <h2 className="text-base font-bold text-base-content mb-2">Review Preferences</h2>
                  <ToggleRow
                    label="Auto review new pull requests"
                    description="Queue static analysis and Gemini audit automatically when GitHub webhooks arrive."
                    checked={draft.autoReview}
                    disabled={!canEdit}
                    onChange={(v) => setDraft({ ...draft, autoReview: v })}
                  />
                  <ToggleRow
                    label="Anchor suggestions to file & line"
                    description="Pin every finding and suggested code fix to its exact file path and line number in the review report."
                    checked={draft.inlineComments}
                    disabled={!canEdit}
                    onChange={(v) => setDraft({ ...draft, inlineComments: v })}
                  />
                  <ToggleRow
                    label="Include improvement suggestions"
                    description="Generate diff-formatted suggested code fixes alongside each finding."
                    checked={draft.includeSuggestions}
                    disabled={!canEdit}
                    onChange={(v) => setDraft({ ...draft, includeSuggestions: v })}
                  />
                  <ToggleRow
                    label="Flag high-severity issues in readiness assessment"
                    description="Mark the advisory readiness indicator as Suggestions Pending whenever unresolved Critical or High issues exist."
                    checked={draft.failOnHighSeverity}
                    disabled={!canEdit}
                    onChange={(v) => setDraft({ ...draft, failOnHighSeverity: v })}
                  />
                  <ToggleRow
                    label="Two-pass AI self-verification"
                    description="Run a second verification pass to double-check every AI finding against the diff and drop false positives."
                    checked={draft.enableTwoPassVerification !== false}
                    disabled={!canEdit}
                    onChange={(v) => setDraft({ ...draft, enableTwoPassVerification: v })}
                  />
                  <ToggleRow
                    label="Generate copy-ready patch suggestions"
                    description="Format suggested code fixes as copyable patch diffs for developers to review and apply in their own branch (read-only; never commits to GitHub)."
                    checked={draft.useGitHubCommitSuggestions !== false}
                    disabled={!canEdit}
                    onChange={(v) => setDraft({ ...draft, useGitHubCommitSuggestions: v })}
                  />
                  <div className="pt-4 mt-1 border-t border-base-200">
                    <div className="flex items-center justify-between mb-2">
                      <label htmlFor="confidence-slider" className="text-xs font-semibold text-base-content/75">
                        Minimum AI Confidence Threshold
                      </label>
                      <span className="px-2.5 py-1 text-xs font-bold font-mono tabular-nums bg-base-200 border border-base-300 rounded-md text-base-content">
                        {Math.round((draft.minConfidenceThreshold ?? 0.65) * 100)}%
                      </span>
                    </div>
                    <input
                      id="confidence-slider"
                      type="range"
                      min={40}
                      max={95}
                      step={5}
                      disabled={!canEdit}
                      value={Math.round((draft.minConfidenceThreshold ?? 0.65) * 100)}
                      onChange={(e) =>
                        setDraft({ ...draft, minConfidenceThreshold: Number(e.target.value) / 100 })
                      }
                      className="range range-primary range-xs w-full"
                    />
                    <p className="text-xs text-base-content/60 mt-1">
                      AI findings scoring below {Math.round((draft.minConfidenceThreshold ?? 0.65) * 100)}% confidence are automatically filtered to keep review noise low (critical static security rules always remain active).
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'rules' && (
            <div className="space-y-5">
              {/* AI Accuracy & Precision Telemetry */}
              <div className="bg-base-100 border border-base-300 rounded-xl p-5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm font-bold text-base-content">AI Review Precision &amp; Signal Quality</h2>
                  <span className="text-xs text-base-content/60 tabular-nums">
                    {accuracyMetrics.totalFindings} total findings tracked
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="bg-base-200/60 border border-base-300 rounded-lg p-3">
                    <span className="text-base-content/60 block">Signal Rate</span>
                    <span className="text-lg font-bold font-mono text-success tabular-nums mt-0.5 block">
                      {accuracyMetrics.totalFindings > 0 ? `${accuracyMetrics.signalRatePct}%` : '—'}
                    </span>
                  </div>
                  <div className="bg-base-200/60 border border-base-300 rounded-lg p-3">
                    <span className="text-base-content/60 block">False-Positive Rate</span>
                    <span className="text-lg font-bold font-mono text-base-content tabular-nums mt-0.5 block">
                      {accuracyMetrics.totalFindings > 0 ? `${accuracyMetrics.falsePositiveRatePct}%` : '—'}
                    </span>
                  </div>
                  <div className="bg-base-200/60 border border-base-300 rounded-lg p-3">
                    <span className="text-base-content/60 block">Pass-2 Verified</span>
                    <span className="text-lg font-bold font-mono text-primary tabular-nums mt-0.5 block">
                      {accuracyMetrics.verifiedSecondPassCount}
                    </span>
                  </div>
                  <div className="bg-base-200/60 border border-base-300 rounded-lg p-3">
                    <span className="text-base-content/60 block">Avg Confidence</span>
                    <span className="text-lg font-bold font-mono text-base-content tabular-nums mt-0.5 block">
                      {accuracyMetrics.totalFindings > 0 ? `${accuracyMetrics.avgConfidencePct}%` : '—'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-base-100 border border-base-300 rounded-xl p-6">
                <h2 className="text-base font-bold text-base-content mb-1 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-primary" />
                  Active Deterministic &amp; AI Rule Packs
                </h2>
                <p className="text-xs text-base-content/60 mb-4">
                  Toggle individual analyzers executed during every pull request review. Manage stack-specific rules and Learned Memory in{' '}
                  <button
                    type="button"
                    onClick={() => navigate('brain')}
                    className="text-primary font-semibold hover:underline"
                  >
                    Brain
                  </button>.
                </p>
                <div className="divide-y divide-base-200">
                  {draft.rules.map((rule) => (
                    <div key={rule.id} className="py-3.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-base-content">{rule.name}</span>
                          <SeverityBadge severity={rule.severity} />
                        </div>
                        <p className="text-xs text-base-content/60 mt-1">{rule.description}</p>
                      </div>
                      <input
                        type="checkbox"
                        aria-label={`Enable rule ${rule.name}`}
                        disabled={!canEdit}
                        checked={rule.enabled}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            rules: draft.rules.map((r) =>
                              r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                            ),
                          })
                        }
                        className="checkbox checkbox-primary checkbox-sm shrink-0"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-base-100 border border-base-300 rounded-xl p-6">
                <h2 className="text-base font-bold text-base-content mb-3">
                  Deterministic Score Deduction Weights
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {(['critical', 'high', 'medium', 'low', 'informational']).map((sev) => (
                    <div key={sev}>
                      <label
                        htmlFor={`weight-${sev}`}
                        className="block text-xs font-semibold text-base-content/80 capitalize mb-1"
                      >
                        {sev}
                      </label>
                      <input
                        id={`weight-${sev}`}
                        type="number"
                        min={0}
                        max={40}
                        disabled={!canEdit}
                        value={draft.scoringWeights[sev]}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            scoringWeights: {
                              ...draft.scoringWeights,
                              [sev]: Math.max(0, Number(e.target.value) || 0),
                            },
                          })
                        }
                        className="input input-bordered input-sm w-full font-mono tabular-nums bg-base-100"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Custom Organization REVIEW_RULES.md Guidelines */}
              <div className="bg-base-100 border border-base-300 rounded-xl p-6 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-base-content flex items-center gap-2">
                      <FileText className="w-4 h-4 text-primary" />
                      Custom Organization Review Guidelines (REVIEW_RULES.md)
                    </h2>
                    <p className="text-xs text-base-content/60 mt-0.5">
                      Enforced automatically on every Pull Request, Repository Audit, and Branch/Commit Diff review.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          customReviewGuidelines: `# REVIEW_RULES.md — Node.js / Express Architecture Rules
- Route handlers in routes/ must attach Joi/Zod validators before calling serviceController/.
- Controllers in serviceController/ must never import databaseDao/ directly; always go through services/.
- All MSSQL/MySQL queries in databaseDao/ must use parameterized inputs (never string interpolation).
- RabbitMQ consumers and vendor HTTP calls must implement timeouts, idempotency, and structured Winston logging.
- Avoid N+1 awaits inside for/forEach loops; batch database lookups with IN clauses or Promise.allSettled.`,
                        })
                      }
                      className="btn btn-soft btn-primary btn-xs"
                    >
                      Load Layered Node.js Preset
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setDraft({ ...draft, customReviewGuidelines: '' })}
                      className="btn btn-ghost btn-xs border border-base-300"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <textarea
                  aria-label="Custom organization review guidelines"
                  rows={7}
                  maxLength={4000}
                  disabled={!canEdit}
                  value={draft.customReviewGuidelines}
                  onChange={(e) => setDraft({ ...draft, customReviewGuidelines: e.target.value })}
                  placeholder="# REVIEW_RULES.md&#10;- Describe architecture, security, naming, and testing conventions for your repositories..."
                  className="textarea textarea-bordered w-full text-xs font-mono leading-relaxed bg-base-200/50 focus:bg-base-100"
                />
                <div className="flex items-center justify-between text-[11px] text-base-content/60">
                  <span>Applied alongside deterministic security checks (cannot weaken security guards).</span>
                  <span className="font-mono tabular-nums">{draft.customReviewGuidelines.length} / 4000 chars</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ai_model' && (
            <div className="space-y-5">
              {/* Server-side Provider Health & Telemetry */}
              <div className="bg-base-100 border border-base-300 rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-base-content flex items-center gap-2">
                      <Activity className="w-4 h-4 text-primary" />
                      Gemini AI Provider Health &amp; Failover Telemetry
                    </h2>
                    <p className="text-xs text-base-content/60 mt-0.5">
                      Server-managed credentials via <code className="font-mono">GEMINI_API_KEY</code> secret. Keys never leave the backend runtime.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void refreshAiHealth(true)}
                      aria-label="Refresh provider telemetry"
                      className="btn btn-outline border-base-300 bg-base-100 btn-sm btn-square"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={testingAi}
                      onClick={() => void handleTestAiProvider()}
                      className="btn btn-primary btn-sm text-xs gap-1.5"
                    >
                      {testingAi ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      Test Provider Connection
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="bg-base-200/70 border border-base-300 rounded-lg p-3">
                    <span className="text-base-content/60 block">Provider Status</span>
                    <span className="font-bold text-base-content capitalize mt-1 block">
                      {aiHealth?.status ?? 'Checking...'}
                    </span>
                  </div>
                  <div className="bg-base-200/70 border border-base-300 rounded-lg p-3">
                    <span className="text-base-content/60 block">Requests (OK / Err)</span>
                    <span className="font-bold font-mono text-base-content tabular-nums mt-1 block">
                      {aiHealth?.successfulRequests ?? 0} / {aiHealth?.failedRequests ?? 0}
                    </span>
                  </div>
                  <div className="bg-base-200/70 border border-base-300 rounded-lg p-3">
                    <span className="text-base-content/60 block">Tokens Used</span>
                    <span className="font-bold font-mono text-base-content tabular-nums mt-1 block">
                      {((aiHealth?.totalPromptTokens ?? 0) + (aiHealth?.totalOutputTokens ?? 0)).toLocaleString()}
                    </span>
                  </div>
                  <div className="bg-base-200/70 border border-base-300 rounded-lg p-3">
                    <span className="text-base-content/60 block">Avg Latency</span>
                    <span className="font-bold font-mono text-base-content tabular-nums mt-1 block">
                      {aiHealth?.avgLatencyMs ? `${aiHealth.avgLatencyMs}ms` : '—'}
                    </span>
                  </div>
                </div>

                {aiHealth?.lastSuccessAt && (
                  <p className="text-xs text-base-content/60">
                    Last successful provider response: {formatRelativeTime(aiHealth.lastSuccessAt)} · Rate-limit cooldown events: {aiHealth.rateLimitedCount}
                  </p>
                )}
                {aiHealth?.lastError && (
                  <div className="alert alert-error alert-soft text-xs py-2 px-3">
                    <span>
                      Last provider error:{' '}
                      {(() => {
                        const raw = aiHealth.lastError.trim();
                        if (raw.startsWith('{')) {
                          try {
                            const parsed = JSON.parse(raw);
                            if (parsed?.error?.message) {
                              const firstLine = parsed.error.message.split('\n')[0];
                              const prefix = parsed.error.code ? `HTTP ${parsed.error.code}: ` : '';
                              return `${prefix}${firstLine}`.slice(0, 220);
                            }
                          } catch {
                            // Fall through
                          }
                        }
                        return raw.slice(0, 220);
                      })()}
                    </span>
                  </div>
                )}
              </div>

              {/* Async Review Queue & Real-Time Telemetry */}
              {(() => {
                const gh = quotaStatus?.githubQuota ?? queueSnapshot?.githubQuota;
                const gem = quotaStatus?.geminiPacer ?? queueSnapshot?.geminiPacer;
                const ghSynced = Boolean(gh?.synced && gh.limit !== null && gh.remaining !== null);
                const ghLimit = gh?.limit ?? null;
                const ghRemaining = gh?.remaining ?? null;
                const ghPct =
                  ghSynced && ghLimit && ghLimit > 0 && ghRemaining !== null
                    ? Math.max(0, Math.min(100, Math.round((ghRemaining / ghLimit) * 100)))
                    : null;
                const ghResetAt = gh?.resetAt ?? null;
                const ghResetMins = ghResetAt
                  ? Math.max(0, Math.ceil((new Date(ghResetAt).getTime() - Date.now()) / 60_000))
                  : null;

                const apiReqLastMin = gem?.requestsLastMinute ?? 0;
                const apiTokensLastMin = gem?.actualTokensLastMinute ?? 0;
                const apiTotalReq = gem?.totalRequestsObserved ?? aiHealth?.totalRequests ?? 0;
                const apiTotalTok =
                  (gem?.totalPromptTokensObserved ?? aiHealth?.totalPromptTokens ?? 0) +
                  (gem?.totalOutputTokensObserved ?? aiHealth?.totalOutputTokens ?? 0);
                const apiRateLimited = Boolean(gem?.rateLimited || aiHealth?.status === 'cooldown');
                const fmtTokens = (n) =>
                  n >= 1_000_000
                    ? `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`
                    : n >= 1_000
                      ? `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`
                      : n.toLocaleString();

                return (
                  <div className="bg-base-100 border border-base-300 rounded-xl p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-bold text-base-content">
                          Async Review Queue &amp; Real-Time Quota Telemetry
                        </h2>
                        <p className="text-xs text-base-content/60 mt-0.5">
                          GitHub limits come live from <code className="font-mono">/rate_limit</code> (0 quota cost). Gemini usage reflects real <code className="font-mono">usageMetadata</code> tokens &amp; live 429 detection.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={loadingQueue}
                        onClick={() => void fetchQueueSnapshot(true)}
                        className="btn btn-outline border-base-300 bg-base-100 btn-xs h-8 gap-1.5 whitespace-nowrap"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
                        Sync Live Telemetry
                      </button>
                    </div>

                    {loadingQueue && (
                      <InlineSyncNotice label="Syncing live quota & max-2 queue workers..." icon="cpu" />
                    )}

                    {loadingQueue && !queueSnapshot ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {[0, 1, 2, 3].map((idx) => (
                          <div
                            key={idx}
                            className="bg-base-200 border border-base-300 rounded-lg p-3 space-y-2 animate-pulse"
                          >
                            <div className="h-3 w-24 bg-base-300 rounded" />
                            <div className="h-4 w-32 bg-base-300 rounded" />
                            <div className="h-2.5 w-28 bg-base-100 rounded" />
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div className="bg-base-200/70 border border-base-300 rounded-lg p-3">
                          <span className="text-base-content/60 block">Queue / Workers</span>
                          <span className="font-bold font-mono text-base-content tabular-nums mt-1 block">
                            {queueSnapshot?.metrics.queuedCount ?? quotaStatus?.queueMetrics.queuedCount ?? 0} queued ·{' '}
                            {queueSnapshot?.metrics.activeWorkers ?? quotaStatus?.queueMetrics.activeWorkers ?? 0}/
                            {queueSnapshot?.metrics.maxConcurrency ?? quotaStatus?.queueMetrics.maxConcurrency ?? 2} active
                          </span>
                          <span className="text-[11px] text-base-content/60 mt-1 block tabular-nums">
                            Max depth: {queueSnapshot?.metrics.maxQueueDepth ?? quotaStatus?.queueMetrics.maxQueueDepth ?? 500}
                          </span>
                        </div>
                        <div className="bg-base-200/70 border border-base-300 rounded-lg p-3">
                          <span className="text-base-content/60 block">GitHub Req Limit (Live)</span>
                          <span className="font-bold font-mono text-base-content tabular-nums mt-1 block">
                            {ghSynced && ghRemaining !== null && ghLimit !== null
                              ? `${ghRemaining.toLocaleString()} / ${ghLimit.toLocaleString()} req/hr`
                              : 'Syncing with GitHub…'}
                          </span>
                          <progress
                            className={`progress w-full h-1.5 mt-1.5 ${
                              ghPct === null
                                ? ''
                                : ghPct <= 10
                                  ? 'progress-error'
                                  : ghPct <= 25
                                    ? 'progress-warning'
                                    : 'progress-success'
                            }`}
                            value={ghPct ?? 0}
                            max={100}
                          />
                          <span className="text-[11px] text-success mt-1 block tabular-nums">
                            {(gh?.etagHits304 ?? 0) + (gh?.cacheHits ?? 0)} cached
                            {ghResetMins !== null ? ` · resets ${ghResetMins}m` : ''}
                          </span>
                        </div>
                        <div className="bg-base-200/70 border border-base-300 rounded-lg p-3">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-base-content/60">Gemini Live (60s)</span>
                            <a
                              href="https://ai.dev/usage?tab=rate-limit"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-medium text-primary hover:underline"
                            >
                              AI Studio ↗
                            </a>
                          </div>
                          <span
                            className={`font-bold font-mono tabular-nums mt-1 block ${
                              apiRateLimited ? 'text-error' : 'text-base-content'
                            }`}
                          >
                            {apiRateLimited
                              ? '429 Rate Limited'
                              : `${apiReqLastMin} req · ${fmtTokens(apiTokensLastMin)} tok`}
                          </span>
                          <span className="text-[11px] text-base-content/60 mt-1 block tabular-nums">
                            Session: {apiTotalReq} req · {fmtTokens(apiTotalTok)} tok · {gem?.reviewCacheHitRatePct ?? 0}% SHA cache
                          </span>
                        </div>
                        <div className="bg-base-200/70 border border-base-300 rounded-lg p-3">
                          <span className="text-base-content/60 block">Processed / Coalesced</span>
                          <span className="font-bold font-mono text-base-content tabular-nums mt-1 block">
                            {queueSnapshot?.metrics.processedCount ?? quotaStatus?.queueMetrics.processedCount ?? 0} done ·{' '}
                            {queueSnapshot?.metrics.supersededCount ?? quotaStatus?.queueMetrics.supersededCount ?? 0} coalesced
                          </span>
                          <span className="text-[11px] text-base-content/60 mt-1 block tabular-nums">
                            Avg {queueSnapshot?.metrics.avgProcessingMs ?? quotaStatus?.queueMetrics.avgProcessingMs ?? 0}ms / job
                          </span>
                        </div>
                      </div>
                    )}

                    {queueSnapshot && queueSnapshot.jobs.length > 0 && (
                      <div className="border border-base-300 rounded-lg overflow-hidden">
                        <div className="px-3.5 py-2 bg-base-200 border-b border-base-300 text-[11px] font-semibold text-base-content/70 uppercase tracking-wide">
                          Recent Queued &amp; Processed Jobs
                        </div>
                        <div className="divide-y divide-base-200 text-xs">
                          {queueSnapshot.jobs.slice(0, 6).map((job) => (
                            <div key={job.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <span className="font-mono text-base-content font-semibold">
                                  {job.repository}#{job.prNumber}
                                </span>{' '}
                                <span className="text-base-content/70 truncate">{job.prTitle}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
                                <span className="uppercase text-base-content/55">{job.priority}</span>
                                <span
                                  className={
                                    job.status === 'completed'
                                      ? 'text-success font-semibold'
                                      : job.status === 'failed' || job.status === 'cancelled'
                                        ? 'text-error font-semibold'
                                        : job.status === 'superseded'
                                          ? 'text-base-content/55'
                                          : 'text-primary font-semibold'
                                  }
                                >
                                  {job.status}
                                </span>
                                {job.cacheHit && <span className="text-success">cached</span>}
                                {job.durationMs !== undefined && (
                                  <span className="text-base-content/50">{job.durationMs}ms</span>
                                )}
                                {job.status === 'queued' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void cancelQueuedJob(job.id).then(() => fetchQueueSnapshot(false))
                                    }
                                    className="btn btn-ghost btn-xs border border-base-300"
                                  >
                                    Cancel
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Model Config */}
              <div className="bg-base-100 border border-base-300 rounded-xl p-6 space-y-4">
                <h2 className="text-base font-bold text-base-content">Model &amp; Pipeline Limits</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="ai-model-select" className="block text-xs font-semibold text-base-content/75 mb-1.5">
                      Default Gemini Model
                    </label>
                    <select
                      id="ai-model-select"
                      disabled={!canEdit}
                      value={draft.defaultModel}
                      onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })}
                      className="select select-bordered select-sm h-10 w-full font-mono bg-base-100"
                    >
                      <option value="gemini-4-hydrogen">gemini-4-hydrogen (Recommended)</option>
                      <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Fast)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="ai-thinking-select" className="block text-xs font-semibold text-base-content/75 mb-1.5">
                      Reasoning Depth (ThinkingLevel)
                    </label>
                    <select
                      id="ai-thinking-select"
                      disabled={!canEdit}
                      value={draft.thinkingLevel}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          thinkingLevel: e.target.value,
                        })
                      }
                      className="select select-bordered select-sm h-10 w-full bg-base-100"
                    >
                      <option value="LOW">LOW (Fastest PR turnaround)</option>
                      <option value="MEDIUM">MEDIUM (Balanced depth)</option>
                      <option value="HIGH">HIGH (Deep security &amp; architecture audit)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="ai-timeout-input" className="block text-xs font-semibold text-base-content/75 mb-1.5">
                      Request Timeout (ms)
                    </label>
                    <input
                      id="ai-timeout-input"
                      type="number"
                      min={5000}
                      max={180000}
                      step={5000}
                      disabled={!canEdit}
                      value={draft.timeoutMs}
                      onChange={(e) => setDraft({ ...draft, timeoutMs: Number(e.target.value) || 60000 })}
                      className="input input-bordered input-sm h-10 w-full font-mono bg-base-100"
                    />
                  </div>

                  <div>
                    <label htmlFor="ai-retries-input" className="block text-xs font-semibold text-base-content/75 mb-1.5">
                      Max Retries (Exponential Backoff)
                    </label>
                    <input
                      id="ai-retries-input"
                      type="number"
                      min={0}
                      max={5}
                      disabled={!canEdit}
                      value={draft.maxRetries}
                      onChange={(e) => setDraft({ ...draft, maxRetries: Number(e.target.value) || 0 })}
                      className="input input-bordered input-sm h-10 w-full font-mono bg-base-100"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="space-y-5">
              <div className="bg-base-100 border border-base-300 rounded-xl p-6">
                <h2 className="text-base font-bold text-base-content mb-2">Alert &amp; Digest Preferences</h2>
                <ToggleRow
                  label="Critical & High security finding alerts"
                  description="Automatically notify in-app and dispatch to your Slack/webhook URL when critical or high issues are found."
                  checked={draft.notifyOnCriticalFinding}
                  disabled={!canEdit}
                  onChange={(v) => setDraft({ ...draft, notifyOnCriticalFinding: v })}
                />
                <ToggleRow
                  label="Pull request review completion alerts"
                  description="Send in-app notification once deterministic checks and Gemini audit finish."
                  checked={draft.notifyOnPrReviewed}
                  disabled={!canEdit}
                  onChange={(v) => setDraft({ ...draft, notifyOnPrReviewed: v })}
                />
                <ToggleRow
                  label="Weekly quality executive digest"
                  description="Deliver a weekly summary of repository quality score trends and recurring findings."
                  checked={draft.weeklyDigestEmail}
                  disabled={!canEdit}
                  onChange={(v) => setDraft({ ...draft, weeklyDigestEmail: v })}
                />
              </div>

              <div className="bg-base-100 border border-base-300 rounded-xl p-6 space-y-3">
                <div>
                  <h2 className="text-base font-bold text-base-content flex items-center gap-2">
                    <Bell className="w-4 h-4 text-primary" />
                    Slack / Webhook Security Alerts
                  </h2>
                  <p className="text-xs text-base-content/60 mt-0.5">
                    Send real-time Slack or webhook notifications whenever a review detects critical or high-severity findings.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="url"
                    aria-label="Slack or alert webhook URL"
                    disabled={!canEdit}
                    value={draft.slackWebhookUrl}
                    onChange={(e) => setDraft({ ...draft, slackWebhookUrl: e.target.value })}
                    placeholder="https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXX"
                    className="input input-bordered input-sm h-10 flex-1 text-xs font-mono bg-base-100"
                  />
                  <button
                    type="button"
                    disabled={testingSlack || !draft.slackWebhookUrl.trim()}
                    onClick={() => void handleTestSlackAlert()}
                    className="btn btn-neutral btn-sm h-10 text-xs gap-1.5 whitespace-nowrap"
                  >
                    {testingSlack ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Send Test Alert
                  </button>
                </div>
                <p className="text-[11px] text-base-content/55">
                  Only public HTTPS webhook endpoints are permitted (private IPs and localhost are blocked server-side).
                </p>
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="space-y-5">
              <div className="bg-base-100 border border-base-300 rounded-xl p-6">
                <h2 className="text-base font-bold text-base-content mb-2 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary" />
                  Webhook &amp; Prompt-Injection Safeguards
                </h2>
                <ToggleRow
                  label="Enforce GitHub HMAC-SHA256 webhook verification"
                  description="Reject any webhook delivery lacking a valid constant-time X-Hub-Signature-256 header."
                  checked={draft.enforceWebhookHmac}
                  disabled={!canEdit}
                  onChange={(v) => setDraft({ ...draft, enforceWebhookHmac: v })}
                />
              </div>

              <div className="bg-base-100 border border-base-300 rounded-xl p-6">
                <h2 className="text-base font-bold text-base-content mb-3">
                  Role-Based Access Control (RBAC) Matrix
                </h2>
                <div className="overflow-x-auto">
                  <table className="table table-xs w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-base-300 text-base-content/65">
                        <th className="py-2 pr-4 font-semibold">Capability</th>
                        <th className="py-2 px-3 font-semibold text-center">Admin</th>
                        <th className="py-2 px-3 font-semibold text-center">Tech Lead</th>
                        <th className="py-2 px-3 font-semibold text-center">Reviewer</th>
                        <th className="py-2 px-3 font-semibold text-center">Developer</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-base-200 text-base-content/80">
                      {[
                        ['Manage team members & roles', true, false, false, false],
                        ['Connect / disconnect repositories & integrations', true, false, false, false],
                        ['Configure global AI model & review rules', true, true, false, false],
                        ['Mark advisory review status & export suggestions', true, true, true, false],
                        ['Trigger AI PR review & resolve findings', true, true, true, true],
                      ].map(([cap, a, tl, rev, dev]) => (
                        <tr key={String(cap)}>
                          <td className="py-2.5 pr-4 font-medium">{String(cap)}</td>
                          {[a, tl, rev, dev].map((allowed, i) => (
                            <td key={i} className="py-2.5 px-3 text-center font-mono">
                              {allowed ? (
                                <span className="text-success font-bold">Yes</span>
                              ) : (
                                <span className="text-base-content/40">—</span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Save / Reset Footer */}
          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={!canEdit}
              className="btn btn-primary btn-sm px-5 h-10 text-sm font-semibold"
            >
              Save Changes
            </button>
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => {
                resetSettings();
              }}
              className="btn btn-outline border-base-300 bg-base-100 btn-sm px-5 h-10 text-sm font-semibold"
            >
              Reset
            </button>
          </div>
        </form>
      )}

      {/* Configure Integration Dialog */}
      {configItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="integration-modal-title"
        >
          <div className="bg-base-100 text-base-content border border-base-300 rounded-box max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="integration-modal-title" className="text-base font-bold text-base-content">
                {configItem.displayName} Integration
              </h2>
              <button
                type="button"
                onClick={() => setConfigItem(null)}
                aria-label="Close integration dialog"
                className="btn btn-ghost btn-xs btn-square"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {configItem.provider === 'github' ? (
              <div className="space-y-3 text-xs text-base-content/75">
                <p>
                  GitHub OAuth &amp; App credentials remain strictly in server-side environment secrets (<code className="font-mono">GITHUB_CLIENT_ID</code>, <code className="font-mono">GITHUB_CLIENT_SECRET</code>, <code className="font-mono">GITHUB_WEBHOOK_SECRET</code>). Access tokens never leave the server.
                </p>
                <div className="bg-base-200 border border-base-300 rounded-lg p-3 space-y-1.5 font-mono text-[11px]">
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
                      className="btn btn-outline btn-error btn-xs h-8"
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
                      className="btn btn-neutral btn-xs h-8"
                    >
                      Connect with GitHub (OAuth)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfigItem(null)}
                    className="btn btn-ghost btn-xs h-8 border border-base-300"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-base-content/75">
                <p>
                  Configure Slack or custom HTTPS webhook alerts under{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setConfigItem(null);
                      setActiveTab('notifications');
                    }}
                    className="text-primary font-semibold hover:underline"
                  >
                    Settings &rarr; Notifications
                  </button>.
                </p>
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setConfigItem(null)}
                    className="btn btn-ghost btn-xs h-8 border border-base-300"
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
