import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCompare,
  Github,
  Loader2,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { getBranchHealthKey, getHealthGrade, healthGradeMeta } from '../../shared/reviewMemory';
import type { Repository, ScanCadence } from '../../shared/types';
import { BranchCompareModal } from '../components/BranchCompareModal';
import { InlineSyncNotice, RepositoriesLoadingScene } from '../components/LoadingScenes';
import { RepoCodeExplorerDrawer } from '../components/RepoCodeExplorerDrawer';
import { ReviewQueuePanel } from '../components/ReviewQueueScene';
import { PageVisualBanner } from '../components/VisualAssets';
import { ConfirmDialog, EmptyState, SearchInput } from '../components/ui';
import { useApp, type GitHubBranchSummary } from '../context/AppContext';
import { formatRelativeTime, scoreColorClasses } from '../utils/formatters';

interface DiscoveredGitHubRepo {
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

export const RepositoriesPage: React.FC = () => {
  const {
    repositories,
    currentRole,
    addRepository,
    updateRepository,
    disconnectRepository,
    navigate,
    githubStatus,
    connectGitHubOAuth,
    disconnectGitHubOAuth,
    fetchMyGitHubRepos,
    fetchGitHubReposByUsername,
    importGitHubRepo,
    importManyGitHubRepos,
    syncingGitHubRepos,
    analyzeGitHubTarget,
    fetchGitHubRepoRefs,
    getBranchHealth,
    getRepoAudit,
    openRepoAudit,
    branchHealthMap,
    scheduledScans,
    updateRepoScanSchedule,
    runDueScheduledScans,
    workspaceHydrating,
    reviewJobs,
  } = useApp();

  const [search, setSearch] = useState('');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [configRepo, setConfigRepo] = useState<Repository | null>(null);
  const [configCadence, setConfigCadence] = useState<ScanCadence>('off');
  const [configScheduleBranch, setConfigScheduleBranch] = useState('main');
  const [runningSchedules, setRunningSchedules] = useState(false);
  const [disconnectId, setDisconnectId] = useState<string | null>(null);
  const [compareRepoFullName, setCompareRepoFullName] = useState<string | null>(null);
  const [explorerTarget, setExplorerTarget] = useState<{
    repoFullName: string;
    branch?: string;
  } | null>(null);

  const activeScheduledCount = useMemo(
    () => scheduledScans.filter((s) => s.enabled && s.cadence !== 'off').length,
    [scheduledScans],
  );

  // Per-repository inline branch switcher state
  const [selectedBranchByRepo, setSelectedBranchByRepo] = useState<Record<string, string>>({});
  const [branchesByRepo, setBranchesByRepo] = useState<Record<string, GitHubBranchSummary[]>>({});
  const [loadingBranchesRepo, setLoadingBranchesRepo] = useState<Record<string, boolean>>({});
  const [branchErrorByRepo, setBranchErrorByRepo] = useState<Record<string, string>>({});

  // GitHub Repo Discovery Panel state
  const [ghUsername, setGhUsername] = useState('');
  const [discoveredRepos, setDiscoveredRepos] = useState<DiscoveredGitHubRepo[]>([]);
  const [loadingGitHubRepos, setLoadingGitHubRepos] = useState(false);
  const [ghError, setGhError] = useState('');
  const [analyzingTargets, setAnalyzingTargets] = useState<Record<string, boolean>>({});
  const [showOAuthGuide, setShowOAuthGuide] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);

  // Add Repo Manual Form State
  const [repoName, setRepoName] = useState('');
  const [defaultBranch, setDefaultBranch] = useState('main');
  const [language, setLanguage] = useState('Node.js / TypeScript');
  const [autoReview, setAutoReview] = useState(true);
  const [rulesProfile, setRulesProfile] = useState<Repository['rulesProfile']>('strict');
  const [formError, setFormError] = useState('');

  const loadRepoBranches = useCallback(
    async (repo: Repository, force = false) => {
      if (!repo.fullName.includes('/')) return;
      if (!force && branchesByRepo[repo.id] && branchesByRepo[repo.id].length > 0) return;
      setLoadingBranchesRepo((prev) => ({ ...prev, [repo.id]: true }));
      setBranchErrorByRepo((prev) => ({ ...prev, [repo.id]: '' }));
      const res = await fetchGitHubRepoRefs(repo.fullName);
      setLoadingBranchesRepo((prev) => ({ ...prev, [repo.id]: false }));
      if (res.ok) {
        setBranchesByRepo((prev) => ({ ...prev, [repo.id]: res.branches }));
      } else {
        setBranchErrorByRepo((prev) => ({
          ...prev,
          [repo.id]: res.error || 'Could not load branches from GitHub.',
        }));
      }
    },
    [branchesByRepo, fetchGitHubRepoRefs],
  );

  const loadAuthenticatedRepos = useCallback(async () => {
    setLoadingGitHubRepos(true);
    setGhError('');
    const res = await fetchMyGitHubRepos();
    setLoadingGitHubRepos(false);
    if (res.ok) {
      importManyGitHubRepos(res.repos);
      setDiscoveredRepos([]);
    } else if (res.error) {
      setGhError(res.error);
    }
  }, [fetchMyGitHubRepos, importManyGitHubRepos]);

  useEffect(() => {
    if (githubStatus.connected) {
      setDiscoveredRepos([]);
    }
  }, [githubStatus.connected]);

  const handleConnectGitHubClick = async () => {
    if (!githubStatus.oauthConfigured) {
      setShowOAuthGuide(true);
    }
    await connectGitHubOAuth();
  };

  const handleFetchByUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ghUsername.trim()) {
      setGhError('Enter your GitHub username (e.g. octocat) or organization name.');
      return;
    }
    setGhError('');
    setLoadingGitHubRepos(true);
    const res = await fetchGitHubReposByUsername(ghUsername);
    setLoadingGitHubRepos(false);
    if (res.ok) {
      setDiscoveredRepos(res.repos);
      if (res.repos.length === 0) {
        setGhError(`No public repositories found for "${ghUsername.trim()}". Connect with GitHub OAuth to access private repositories.`);
      }
    } else {
      setDiscoveredRepos([]);
      setGhError(res.error || 'Unable to load repositories from GitHub.');
    }
  };

  const handleAnalyzeRepo = async (fullName: string, branch?: string) => {
    const key = branch ? `${fullName}::${branch}` : fullName;
    setAnalyzingTargets((prev) => ({ ...prev, [key]: true }));
    try {
      const res = await analyzeGitHubTarget({ repoInput: fullName, branch });
      if (res.ok && res.auditKey) {
        openRepoAudit(res.auditKey);
      } else if (res.ok && res.prId) {
        navigate('pr-detail', res.prId);
      }
    } finally {
      setAnalyzingTargets((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleCopyCallback = () => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(githubStatus.callbackUrl);
      setCopiedCallback(true);
      setTimeout(() => setCopiedCallback(false), 1800);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return repositories.filter(
      (r) =>
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        r.language.toLowerCase().includes(q) ||
        r.defaultBranch.toLowerCase().includes(q),
    );
  }, [repositories, search]);

  const handleAddRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoName.trim() || !/^[a-zA-Z0-9._-]+$/.test(repoName.trim())) {
      setFormError('Enter a valid repository slug (letters, numbers, hyphens, underscores).');
      return;
    }
    setFormError('');
    await addRepository({
      name: repoName.trim(),
      defaultBranch: defaultBranch.trim() || 'main',
      language,
      autoReview,
      rulesProfile,
    });
    setRepoName('');
    setAddModalOpen(false);
  };

  const hasActiveQueue = reviewJobs.some(
    (j) => j.status === 'processing' || j.status === 'queued',
  );

  if ((workspaceHydrating || syncingGitHubRepos) && repositories.length === 0) {
    return <RepositoriesLoadingScene />;
  }

  return (
    <div className="space-y-6">
      <PageVisualBanner
        visual="analyticsPrism"
        alt="Repository code health and branch architecture"
        eyebrow="Connected Codebases"
        title="Repositories"
        description="Connect GitHub repositories, browse source code in VS Code Dark+ colors across any branch, and run read-only branch audits."
        actions={
          <>
            {githubStatus.connected && githubStatus.user ? (
              <button
                type="button"
                onClick={() => void disconnectGitHubOAuth()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                @{githubStatus.user.login}
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnectGitHubClick()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
              >
                <Github className="w-4 h-4" />
                Connect with GitHub
              </button>
            )}
            {activeScheduledCount > 0 && (
              <button
                type="button"
                disabled={runningSchedules}
                onClick={async () => {
                  setRunningSchedules(true);
                  await runDueScheduledScans(true);
                  setRunningSchedules(false);
                }}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                {runningSchedules ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                ) : (
                  <CalendarClock className="w-3.5 h-3.5 text-blue-600" />
                )}
                {runningSchedules
                  ? 'Running Scans...'
                  : `Run Scheduled (${activeScheduledCount})`}
              </button>
            )}
            <button
              type="button"
              disabled={currentRole !== 'Admin'}
              title={
                currentRole === 'Admin'
                  ? 'Manually register a workspace repository'
                  : 'Admin role required to register repositories'
              }
              onClick={() => setAddModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Repository
            </button>
          </>
        }
      />

      {/* Live GitHub Repository Connector & Browser */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Github className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Get Your Repositories from GitHub
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {githubStatus.connected && githubStatus.user
                  ? `Connected to GitHub as @${githubStatus.user.login}. Import or analyze any private or public repository below.`
                  : 'Enter your GitHub username to fetch your public repos instantly, or click Connect with GitHub (OAuth) for private repos.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleFetchByUsername} className="flex items-center gap-2 w-full lg:w-auto">
            <input
              type="text"
              value={ghUsername}
              onChange={(e) => setGhUsername(e.target.value)}
              placeholder="GitHub username or org..."
              aria-label="GitHub username or organization"
              className="flex-1 lg:w-60 px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={loadingGitHubRepos}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {loadingGitHubRepos ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              Get GitHub Repos
            </button>
            {githubStatus.connected && (
              <button
                type="button"
                onClick={() => void loadAuthenticatedRepos()}
                aria-label="Refresh authorized GitHub repositories"
                className="p-2 text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingGitHubRepos ? 'animate-spin' : ''}`} />
              </button>
            )}
          </form>
        </div>

        {/* Inline OAuth Setup Instructions if clicked before secrets are added */}
        {showOAuthGuide && !githubStatus.oauthConfigured && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs text-slate-700">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-slate-900">
                To unlock private GitHub repositories via OAuth:
              </p>
              <button
                type="button"
                onClick={() => setShowOAuthGuide(false)}
                aria-label="Dismiss OAuth setup guide"
                className="p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-slate-600">
              In{' '}
              <a
                href="https://github.com/settings/developers"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 font-semibold hover:underline inline-flex items-center gap-0.5"
              >
                GitHub OAuth Apps
                <ExternalLink className="w-3 h-3" />
              </a>
              , set the Callback URL below, then add <code className="font-mono bg-white border border-slate-200 px-1 rounded">GITHUB_CLIENT_ID</code> and{' '}
              <code className="font-mono bg-white border border-slate-200 px-1 rounded">GITHUB_CLIENT_SECRET</code> in AI Studio Secrets.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 font-mono text-[11px] bg-white border border-slate-200 rounded px-2.5 py-1.5 text-slate-800 truncate">
                {githubStatus.callbackUrl}
              </code>
              <button
                type="button"
                onClick={handleCopyCallback}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded shrink-0"
              >
                {copiedCallback ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCallback ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}

        {loadingGitHubRepos && (
          <InlineSyncNotice label="Fetching repositories from GitHub..." icon="pr" />
        )}

        {ghError && (
          <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {ghError}
          </p>
        )}

        {discoveredRepos.length > 0 && (
          <div className="border-t border-slate-100 pt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs font-semibold text-slate-700">
                Found {discoveredRepos.length} GitHub repository(ies) — import or analyze now
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    importManyGitHubRepos(discoveredRepos);
                    setDiscoveredRepos([]);
                  }}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700"
                >
                  Import All ({discoveredRepos.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDiscoveredRepos([])}
                  className="text-xs text-slate-500 hover:text-slate-700"
                >
                  Clear list
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pr-1">
              {discoveredRepos.map((repo) => {
                const alreadyAdded = repositories.some(
                  (r) => r.fullName.toLowerCase() === repo.fullName.toLowerCase(),
                );
                const targetKey = `${repo.fullName}::${repo.defaultBranch}`;
                const isAnalyzing = Boolean(
                  analyzingTargets[targetKey] || analyzingTargets[repo.fullName],
                );
                return (
                  <div
                    key={repo.id}
                    className="border border-slate-200 rounded-lg p-3 flex flex-col justify-between gap-2.5 bg-slate-50/40"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 truncate">
                          {repo.fullName}
                        </span>
                        {repo.private && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {repo.language} · <span className="font-mono">{repo.defaultBranch}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => importGitHubRepo(repo)}
                        className="flex-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md disabled:opacity-50"
                      >
                        {alreadyAdded ? 'Imported' : 'Import'}
                      </button>
                      <button
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() => void handleAnalyzeRepo(repo.fullName, repo.defaultBranch)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md disabled:opacity-50"
                      >
                        {isAnalyzing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                        {isAnalyzing ? 'Queued / Running' : 'Analyze'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {hasActiveQueue && <ReviewQueuePanel compact />}

      {/* Workspace Repositories Filter & Grid */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="max-w-md flex-1">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search workspace repositories..."
            ariaLabel="Search repositories"
          />
        </div>
        {syncingGitHubRepos && (
          <InlineSyncNotice label="Syncing GitHub repository list..." icon="pr" />
        )}
      </div>

      {syncingGitHubRepos && filtered.length === 0 ? (
        <RepositoriesLoadingScene />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No connected repositories yet"
          description="Click Connect with GitHub to load your private and public repositories automatically, or enter your GitHub username above."
          action={
            !githubStatus.connected ? (
              <button
                type="button"
                onClick={() => void handleConnectGitHubClick()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
              >
                <Github className="w-4 h-4" />
                Connect with GitHub
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((repo) => {
            const isRealGitHubRepo = repo.id.startsWith('gh-') || repo.fullName.includes('/');
            const activeBranch = selectedBranchByRepo[repo.id] || repo.defaultBranch || 'main';
            const targetKey = `${repo.fullName}::${activeBranch}`;
            const repoJob = reviewJobs.find(
              (j) =>
                j.repository.toLowerCase() === repo.fullName.toLowerCase() &&
                (j.status === 'processing' || j.status === 'queued'),
            );
            const isAnalyzing = Boolean(analyzingTargets[targetKey] || repoJob);
            const cachedBranches = branchesByRepo[repo.id] || [];
            const isLoadingBranches = Boolean(loadingBranchesRepo[repo.id]);
            const branchLoadErr = branchErrorByRepo[repo.id];

            // Build branch list combining default branch, cached GitHub branches, and any locally scanned branches
            const scannedBranchNames = Object.values(branchHealthMap)
              .filter((snap) => snap.repoFullName.toLowerCase() === repo.fullName.toLowerCase())
              .map((snap) => snap.branchName);
            const branchNames = Array.from(
              new Set([
                repo.defaultBranch || 'main',
                ...cachedBranches.map((b) => b.name),
                ...scannedBranchNames,
              ]),
            );

            const branchSnap = getBranchHealth(repo.fullName, activeBranch);
            const branchAudit = getRepoAudit(repo.fullName, activeBranch);
            const hasSavedBranchHealth = Boolean(branchSnap || branchAudit);
            const effectiveScore = branchSnap
              ? branchSnap.qualityScore
              : branchAudit
                ? branchAudit.qualityScore
                : null;
            const healthGrade = getHealthGrade(effectiveScore, hasSavedBranchHealth);
            const healthMeta = healthGradeMeta(healthGrade);

            return (
              <div
                key={repo.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
              >
                {/* Header: Repo Name + Health Indicator */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                      <FolderGit2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      {isRealGitHubRepo ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExplorerTarget({ repoFullName: repo.fullName, branch: activeBranch })
                          }
                          className="text-left text-base font-bold text-slate-900 hover:text-blue-600 font-mono truncate block max-w-full transition-colors"
                          title={`Browse code in ${repo.fullName} (${activeBranch})`}
                        >
                          {repo.fullName}
                        </button>
                      ) : (
                        <h2 className="text-base font-bold text-slate-900 font-mono truncate">
                          {repo.name}
                        </h2>
                      )}
                      <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5 flex-wrap">
                        <span>{repo.language}</span>
                        <span aria-hidden="true">·</span>
                        <span>{repo.status === 'connected' ? 'Connected' : 'Paused'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{repo.prCount} PR{repo.prCount === 1 ? '' : 's'}</span>
                      </div>
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md border shrink-0 ${healthMeta.badgeClass}`}
                  >
                    <span className={`w-2 h-2 rounded-full ${healthMeta.dotClass}`} />
                    {healthMeta.label}
                  </span>
                </div>

                {/* Inline Branch Switcher & Saved Branch Health Strip */}
                <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label
                      htmlFor={`branch-select-${repo.id}`}
                      className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                    >
                      <GitBranch className="w-3.5 h-3.5 text-blue-600" />
                      Branch Health
                    </label>
                    <div className="flex items-center gap-1.5 flex-1 justify-end min-w-[180px]">
                      <select
                        id={`branch-select-${repo.id}`}
                        aria-label={`Select branch for ${repo.fullName}`}
                        value={activeBranch}
                        onFocus={() => void loadRepoBranches(repo)}
                        onClick={() => void loadRepoBranches(repo)}
                        onChange={(e) =>
                          setSelectedBranchByRepo((prev) => ({
                            ...prev,
                            [repo.id]: e.target.value,
                          }))
                        }
                        className="max-w-[200px] flex-1 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      >
                        {branchNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                            {name === repo.defaultBranch ? ' (default)' : ''}
                          </option>
                        ))}
                      </select>
                      {isRealGitHubRepo && (
                        <button
                          type="button"
                          onClick={() => void loadRepoBranches(repo, true)}
                          disabled={isLoadingBranches}
                          aria-label={`Load GitHub branches for ${repo.fullName}`}
                          title="Fetch live branches from GitHub"
                          className="p-1.5 text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-md disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingBranches ? 'animate-spin' : ''}`} />
                        </button>
                      )}
                    </div>
                  </div>

                  {isLoadingBranches && (
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
                      <Loader2 className="w-3 h-3 animate-spin text-blue-600" />
                      <span>Fetching live branches from GitHub...</span>
                    </div>
                  )}

                  {branchLoadErr && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                      {branchLoadErr}
                    </p>
                  )}

                  {branchSnap || branchAudit ? (
                    <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-slate-200/70">
                      <div className="flex items-center gap-3 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded font-mono font-bold tabular-nums border ${scoreColorClasses(
                            effectiveScore ?? 0,
                          )}`}
                        >
                          {effectiveScore ?? 0} / 100
                        </span>
                        <span className="text-slate-700 font-medium tabular-nums">
                          {branchSnap
                            ? `${branchSnap.openFindingsCount} open issue${branchSnap.openFindingsCount === 1 ? '' : 's'}`
                            : `${branchAudit?.findings.filter((f) => f.status === 'open').length ?? 0} open issue${(branchAudit?.findings.filter((f) => f.status === 'open').length ?? 0) === 1 ? '' : 's'}`}
                          {branchSnap && branchSnap.criticalCount + branchSnap.highCount > 0 && (
                            <span className="text-red-600 font-semibold">
                              {' '}
                              ({branchSnap.criticalCount + branchSnap.highCount} high/crit)
                            </span>
                          )}
                          {(branchSnap?.dependencyIssuesCount ?? branchAudit?.dependencyIssues?.length ?? 0) > 0 && (
                            <span className="text-amber-700 font-semibold">
                              {' '}
                              · {branchSnap?.dependencyIssuesCount ?? branchAudit?.dependencyIssues?.length ?? 0} dep/secret
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                        <span>
                          Scanned {formatRelativeTime(branchSnap?.lastScannedAt || branchAudit?.analyzedAt || repo.lastReviewAt)}
                        </span>
                        {branchAudit && (
                          <button
                            type="button"
                            onClick={() =>
                              openRepoAudit(
                                branchAudit.auditKey || getBranchHealthKey(repo.fullName, activeBranch),
                              )
                            }
                            className="inline-flex items-center gap-0.5 font-semibold text-blue-600 hover:text-blue-700"
                          >
                            Health Report
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 text-xs text-slate-500">
                      <span>
                        Branch <code className="font-mono text-slate-700">{activeBranch}</code> has not been scanned yet.
                      </span>
                      <span className="text-[11px] text-slate-400">Click Scan Branch</span>
                    </div>
                  )}
                </div>

                {/* Action Bar */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums flex-wrap">
                    <span>PR sync: Auto · Review: Manual</span>
                    {(() => {
                      const repoSched = scheduledScans.find(
                        (s) =>
                          s.repoFullName.toLowerCase() === repo.fullName.toLowerCase() &&
                          s.enabled &&
                          s.cadence !== 'off',
                      );
                      const cadence = repoSched?.cadence || repo.scanCadence;
                      const schedBranch = repoSched?.branch || repo.scheduledBranch || repo.defaultBranch;
                      if (!cadence || cadence === 'off') return null;
                      return (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-blue-700 font-medium capitalize">
                            <CalendarClock className="w-3 h-3" />
                            {cadence} ({schedBranch})
                          </span>
                        </>
                      );
                    })()}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {isRealGitHubRepo && (
                      <>
                        <button
                          type="button"
                          disabled={isAnalyzing}
                          onClick={() => void handleAnalyzeRepo(repo.fullName, activeBranch)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 whitespace-nowrap"
                        >
                          {isAnalyzing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5" />
                          )}
                          {repoJob?.status === 'queued'
                            ? `Queued #${repoJob.queuePosition ?? 1}`
                            : isAnalyzing
                              ? 'Scanning...'
                              : 'Scan Branch'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExplorerTarget({
                              repoFullName: repo.fullName,
                              branch: activeBranch,
                            })
                          }
                          data-testid={`browse-code-btn-${repo.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                        >
                          <Code2 className="w-3.5 h-3.5 text-blue-600" />
                          Browse Code
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompareRepoFullName(repo.fullName)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                        >
                          <GitCompare className="w-3.5 h-3.5" />
                          Compare Diff
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('pull-requests')}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap"
                    >
                      View PRs
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const existingSched = scheduledScans.find(
                          (s) => s.repoFullName.toLowerCase() === repo.fullName.toLowerCase(),
                        );
                        setConfigCadence(existingSched?.cadence || repo.scanCadence || 'off');
                        setConfigScheduleBranch(
                          existingSched?.branch || repo.scheduledBranch || activeBranch || repo.defaultBranch || 'main',
                        );
                        setConfigRepo(repo);
                      }}
                      aria-label={`Configure rules and schedule for ${repo.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      Rules
                    </button>
                    <button
                      type="button"
                      disabled={currentRole !== 'Admin'}
                      onClick={() => setDisconnectId(repo.id)}
                      aria-label={`Disconnect ${repo.name}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-30"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Repository Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-repo-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 id="add-repo-title" className="text-base font-bold text-slate-900">
                Connect Authorized Repository
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Close modal"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddRepo} className="space-y-4">
              <div>
                <label htmlFor="new-repo-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Repository Name
                </label>
                <input
                  id="new-repo-name"
                  type="text"
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  placeholder="e.g. my-service"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="new-repo-branch" className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Branch
                  </label>
                  <input
                    id="new-repo-branch"
                    type="text"
                    value={defaultBranch}
                    onChange={(e) => setDefaultBranch(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="new-repo-profile" className="block text-xs font-semibold text-slate-700 mb-1">
                    Rules Profile
                  </label>
                  <select
                    id="new-repo-profile"
                    value={rulesProfile}
                    onChange={(e) => setRulesProfile(e.target.value as Repository['rulesProfile'])}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="strict">Strict (Security + Perf)</option>
                    <option value="balanced">Balanced</option>
                    <option value="advisory">Advisory Only</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="new-repo-lang" className="block text-xs font-semibold text-slate-700 mb-1">
                  Primary Stack
                </label>
                <select
                  id="new-repo-lang"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  <option>Node.js / TypeScript</option>
                  <option>Node.js / JavaScript</option>
                  <option>React / Next.js</option>
                  <option>Python / FastAPI</option>
                </select>
              </div>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoReview}
                  onChange={(e) => setAutoReview(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Automatically review opened and synchronized pull requests
              </label>

              {formError && <p className="text-xs text-red-600">{formError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  Connect Repository
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Repository Rules Drawer */}
      {configRepo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="repo-rules-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="repo-rules-title" className="text-base font-bold text-slate-900 font-mono">
                {configRepo.fullName}
              </h2>
              <button
                type="button"
                onClick={() => setConfigRepo(null)}
                aria-label="Close rules dialog"
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <label className="flex items-center justify-between py-2 border-b border-slate-100">
                <span className="font-medium text-slate-700">Automatic PR Reviews</span>
                <input
                  type="checkbox"
                  checked={configRepo.autoReview}
                  onChange={(e) => setConfigRepo({ ...configRepo, autoReview: e.target.checked })}
                  className="w-4 h-4 accent-blue-600"
                />
              </label>
              <div>
                <label htmlFor="cfg-profile" className="block text-xs font-semibold text-slate-700 mb-1">
                  Review Rules Profile
                </label>
                <select
                  id="cfg-profile"
                  value={configRepo.rulesProfile}
                  onChange={(e) =>
                    setConfigRepo({
                      ...configRepo,
                      rulesProfile: e.target.value as Repository['rulesProfile'],
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  <option value="strict">Strict (Security + Performance + Style)</option>
                  <option value="balanced">Balanced (Security + Performance)</option>
                  <option value="advisory">Advisory Only</option>
                </select>
              </div>
              <div>
                <label htmlFor="cfg-status" className="block text-xs font-semibold text-slate-700 mb-1">
                  Webhook Monitoring State
                </label>
                <select
                  id="cfg-status"
                  value={configRepo.status}
                  onChange={(e) =>
                    setConfigRepo({
                      ...configRepo,
                      status: e.target.value as Repository['status'],
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  <option value="connected">Connected (Active)</option>
                  <option value="paused">Paused</option>
                </select>
              </div>
              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-blue-600" />
                  Scheduled Branch Health Monitoring
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="cfg-cadence" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Scan Cadence
                    </label>
                    <select
                      id="cfg-cadence"
                      value={configCadence}
                      onChange={(e) => setConfigCadence(e.target.value as ScanCadence)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="off">Off (Manual)</option>
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cfg-sched-branch" className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Monitored Branch
                    </label>
                    <input
                      id="cfg-sched-branch"
                      type="text"
                      value={configScheduleBranch}
                      onChange={(e) => setConfigScheduleBranch(e.target.value)}
                      placeholder={configRepo.defaultBranch || 'main'}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfigRepo(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await updateRepository(configRepo.id, {
                    autoReview: configRepo.autoReview,
                    rulesProfile: configRepo.rulesProfile,
                    status: configRepo.status,
                  });
                  await updateRepoScanSchedule(
                    configRepo.id,
                    configRepo.fullName,
                    configScheduleBranch || configRepo.defaultBranch || 'main',
                    configCadence,
                  );
                  setConfigRepo(null);
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                Save Rules &amp; Schedule
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={disconnectId !== null}
        title="Disconnect Repository?"
        description="Webhook delivery processing and automated AI code reviews will stop for this repository."
        confirmLabel="Disconnect"
        confirmTone="red"
        onCancel={() => setDisconnectId(null)}
        onConfirm={() => {
          if (disconnectId) void disconnectRepository(disconnectId);
          setDisconnectId(null);
        }}
      />
      <BranchCompareModal
        open={compareRepoFullName !== null}
        initialRepoFullName={compareRepoFullName ?? undefined}
        onClose={() => setCompareRepoFullName(null)}
      />
      <RepoCodeExplorerDrawer
        open={explorerTarget !== null}
        repoFullName={explorerTarget?.repoFullName || ''}
        initialBranch={explorerTarget?.branch}
        onClose={() => setExplorerTarget(null)}
      />
    </div>
  );
};
