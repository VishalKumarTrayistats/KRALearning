import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { ReviewScanMode } from '../../shared/types';
import { type GitHubBranchSummary, useApp } from '../context/AppContext';
import { AnalysisStageScene } from './LoadingScenes';

interface LiveGitHubPullSummary {
  number: number;
  title: string;
  state: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  htmlUrl: string;
  updatedAt: string;
}

type ReviewTargetMode = 'live_pr' | 'live_branch';

function parseGitHubInput(raw: string): { repoFullName: string; prNumber?: number; branch?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { repoFullName: '' };

  // Match full GitHub PR URL: https://github.com/owner/repo/pull/123
  const prMatch = trimmed.match(/github\.com\/([^/\s]+\/[^/\s#?]+)\/pull\/(\d+)/i);
  if (prMatch) {
    return {
      repoFullName: prMatch[1].replace(/\.git$/i, ''),
      prNumber: Number(prMatch[2]),
    };
  }

  // Match full GitHub tree/branch URL: https://github.com/owner/repo/tree/branch-name
  const treeMatch = trimmed.match(/github\.com\/([^/\s]+\/[^/\s#?]+)\/tree\/([^\s#?]+)/i);
  if (treeMatch) {
    return {
      repoFullName: treeMatch[1].replace(/\.git$/i, ''),
      branch: decodeURIComponent(treeMatch[2]),
    };
  }

  // Match generic GitHub repo URL: https://github.com/owner/repo
  const repoUrlMatch = trimmed.match(/github\.com\/([^/\s]+\/[^/\s#?]+)/i);
  if (repoUrlMatch) {
    return {
      repoFullName: repoUrlMatch[1].replace(/\.git$/i, ''),
    };
  }

  // Match owner/repo#123
  const hashPrMatch = trimmed.match(/^([^/\s]+\/[^/\s#]+)#(\d+)$/);
  if (hashPrMatch) {
    return {
      repoFullName: hashPrMatch[1],
      prNumber: Number(hashPrMatch[2]),
    };
  }

  return { repoFullName: trimmed.replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '') };
}

export const NewPrReviewModal: React.FC<{
  open: boolean;
  onClose: () => void;
}> = ({ open, onClose }) => {
  const {
    repositories,
    githubStatus,
    connectGitHubOAuth,
    fetchMyGitHubRepos,
    importManyGitHubRepos,
    fetchGitHubRepoInfo,
    fetchGitHubRepoRefs,
    analyzeGitHubTarget,
    reviewJobs,
    queueMetrics,
    cancelQueuedJob,
    setQueueDrawerOpen,
    navigate,
    openRepoAudit,
  } = useApp();

  const gitRepositories = useMemo(
    () => repositories.filter((r) => r.fullName.includes('/')),
    [repositories],
  );

  const [selectedRepoFullName, setSelectedRepoFullName] = useState<string>(
    gitRepositories[0]?.fullName || '',
  );
  const [customRepoQuery, setCustomRepoQuery] = useState<string>('');
  const [targetMode, setTargetMode] = useState<ReviewTargetMode>('live_pr');
  const [scanMode, setScanMode] = useState<ReviewScanMode>('smart_delta');

  // Live Git state fetched automatically from GitHub API
  const [syncingAccountRepos, setSyncingAccountRepos] = useState(false);
  const [loadingLiveGitData, setLoadingLiveGitData] = useState(false);
  const [liveDefaultBranch, setLiveDefaultBranch] = useState<string>('main');
  const [livePulls, setLivePulls] = useState<LiveGitHubPullSummary[]>([]);
  const [liveBranches, setLiveBranches] = useState<GitHubBranchSummary[]>([]);
  const [selectedPrNumber, setSelectedPrNumber] = useState<number | null>(null);
  const [selectedSourceBranch, setSelectedSourceBranch] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Keep selectedRepoFullName aligned when repositories sync in
  useEffect(() => {
    if (!selectedRepoFullName && gitRepositories.length > 0) {
      setSelectedRepoFullName(gitRepositories[0].fullName);
    }
  }, [gitRepositories, selectedRepoFullName]);

  const handleSyncAccountRepos = useCallback(async () => {
    setSyncingAccountRepos(true);
    setError('');
    try {
      const res = await fetchMyGitHubRepos();
      if (res.ok && res.repos.length > 0) {
        importManyGitHubRepos(res.repos, { silent: true });
        if (!selectedRepoFullName) {
          setSelectedRepoFullName(res.repos[0].fullName);
        }
      } else if (res.error) {
        setError(res.error);
      }
    } finally {
      setSyncingAccountRepos(false);
    }
  }, [fetchMyGitHubRepos, importManyGitHubRepos, selectedRepoFullName]);

  // Auto-sync user's GitHub repositories when the modal opens if connected and list is empty
  useEffect(() => {
    if (!open) return;
    if (githubStatus.connected && gitRepositories.length === 0 && !syncingAccountRepos) {
      void handleSyncAccountRepos();
    }
  }, [open, githubStatus.connected, gitRepositories.length, syncingAccountRepos, handleSyncAccountRepos]);

  // Automatically fetch live open PRs and live branches from GitHub whenever selectedRepoFullName changes
  const loadLiveRepoGitMetadata = useCallback(
    async (repoFullName: string, preferredPrNumber?: number, preferredBranch?: string) => {
      const cleanRepo = repoFullName.trim();
      if (!cleanRepo || !cleanRepo.includes('/')) return;

      setLoadingLiveGitData(true);
      setError('');
      try {
        const [infoRes, refsRes] = await Promise.all([
          fetchGitHubRepoInfo(cleanRepo),
          fetchGitHubRepoRefs(cleanRepo),
        ]);

        if (!infoRes.ok) {
          setError(infoRes.error || `Could not fetch live Git metadata for ${cleanRepo}.`);
          setLivePulls([]);
          setLiveBranches([]);
          return;
        }

        const repoMeta = infoRes.repo;
        const defaultBranch = repoMeta?.defaultBranch || 'main';
        setLiveDefaultBranch(defaultBranch);

        if (repoMeta) {
          importManyGitHubRepos(
            [
              {
                name: repoMeta.name,
                fullName: repoMeta.fullName,
                owner: repoMeta.owner,
                language: repoMeta.language,
                defaultBranch: repoMeta.defaultBranch,
                updatedAt: repoMeta.updatedAt,
              },
            ],
            { silent: true },
          );
        }

        const pulls = infoRes.pulls || [];
        const branches = refsRes.ok ? refsRes.branches : [];
        setLivePulls(pulls);
        setLiveBranches(branches);

        if (preferredPrNumber && pulls.some((p) => p.number === preferredPrNumber)) {
          setSelectedPrNumber(preferredPrNumber);
          setTargetMode('live_pr');
        } else if (preferredBranch) {
          setSelectedSourceBranch(preferredBranch);
          setTargetMode('live_branch');
        } else if (pulls.length > 0) {
          setSelectedPrNumber(pulls[0].number);
          setTargetMode('live_pr');
        } else {
          setSelectedPrNumber(null);
          setTargetMode('live_branch');
        }

        if (branches.length > 0) {
          const nonDefault = branches.find((b) => b.name !== defaultBranch);
          setSelectedSourceBranch(
            preferredBranch || nonDefault?.name || branches[0].name || defaultBranch,
          );
        } else {
          setSelectedSourceBranch(preferredBranch || defaultBranch);
        }
      } finally {
        setLoadingLiveGitData(false);
      }
    },
    [fetchGitHubRepoInfo, fetchGitHubRepoRefs, importManyGitHubRepos],
  );

  useEffect(() => {
    if (!open || !selectedRepoFullName) return;
    void loadLiveRepoGitMetadata(selectedRepoFullName);
  }, [open, selectedRepoFullName, loadLiveRepoGitMetadata]);

  if (!open) return null;

  const selectedPull =
    livePulls.find((p) => p.number === selectedPrNumber) || livePulls[0] || null;

  const activeMatchingJob =
    reviewJobs.find(
      (j) =>
        (j.status === 'queued' || j.status === 'processing') &&
        j.repository.toLowerCase() === selectedRepoFullName.toLowerCase(),
    ) ?? null;

  const handleLookupCustomRepo = async () => {
    const parsed = parseGitHubInput(customRepoQuery);
    if (!parsed.repoFullName || !parsed.repoFullName.includes('/')) {
      setError('Enter a valid GitHub repository (owner/repo) or GitHub PR/branch URL.');
      return;
    }
    setSelectedRepoFullName(parsed.repoFullName);
    await loadLiveRepoGitMetadata(parsed.repoFullName, parsed.prNumber, parsed.branch);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetRepo = selectedRepoFullName.trim();
    if (!targetRepo || !targetRepo.includes('/')) {
      setError('Select a connected GitHub repository or enter an owner/repo above.');
      return;
    }

    if (targetMode === 'live_pr' && !selectedPull) {
      setError('No open pull request selected. Switch to Live Branch Audit or select an open PR.');
      return;
    }

    if (targetMode === 'live_branch' && !selectedSourceBranch.trim()) {
      setError('Select a live source branch fetched from GitHub.');
      return;
    }

    setError('');
    setSubmitting(true);
    const res = await analyzeGitHubTarget({
      repoInput: targetRepo,
      prNumber: targetMode === 'live_pr' && selectedPull ? selectedPull.number : undefined,
      branch: targetMode === 'live_branch' ? selectedSourceBranch.trim() : undefined,
      priority: 'high',
      scanMode,
    });
    setSubmitting(false);

    if (res.ok && res.auditKey) {
      onClose();
      openRepoAudit(res.auditKey);
    } else if (res.ok && res.prId) {
      onClose();
      navigate('pr-detail', res.prId);
    } else if (res.error) {
      setError(res.error);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-pr-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] shadow-2xl overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0 gap-3">
          <div>
            <h2 id="new-pr-modal-title" className="text-base font-bold text-slate-900">
              New Live GitHub PR &amp; Branch Review
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatically fetches live repositories, source branches, and open pull requests directly from GitHub.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {submitting && activeMatchingJob && (
            <AnalysisStageScene
              job={activeMatchingJob}
              maxConcurrency={queueMetrics.maxConcurrency}
              activeWorkers={queueMetrics.activeWorkers}
              onCancel={(id) => void cancelQueuedJob(id)}
            />
          )}

          {/* 1. Live GitHub Repository Selector + On-Demand Repo/URL Lookup */}
          <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label
                htmlFor="pr-repo-select"
                className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
              >
                <FolderGit2 className="w-3.5 h-3.5 text-blue-600" />
                Live GitHub Repository
              </label>

              <div className="flex items-center gap-2">
                {githubStatus.connected ? (
                  <button
                    type="button"
                    onClick={() => void handleSyncAccountRepos()}
                    disabled={syncingAccountRepos || loadingLiveGitData || submitting}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${syncingAccountRepos || loadingLiveGitData ? 'animate-spin text-blue-600' : ''}`}
                    />
                    Sync GitHub Repos
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void connectGitHubOAuth()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md"
                  >
                    Connect GitHub Account
                  </button>
                )}
              </div>
            </div>

            {gitRepositories.length > 0 && (
              <select
                id="pr-repo-select"
                value={selectedRepoFullName}
                onChange={(e) => setSelectedRepoFullName(e.target.value)}
                disabled={submitting || loadingLiveGitData}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              >
                {gitRepositories.map((r) => (
                  <option key={r.id} value={r.fullName}>
                    {r.fullName} ({r.language} · default: {r.defaultBranch})
                  </option>
                ))}
              </select>
            )}

            {/* Quick Live GitHub URL or owner/repo Fetch */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={customRepoQuery}
                  onChange={(e) => setCustomRepoQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleLookupCustomRepo();
                    }
                  }}
                  disabled={submitting || loadingLiveGitData}
                  placeholder="Or paste GitHub repo (owner/repo) or PR URL to fetch live branches & PRs..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleLookupCustomRepo()}
                disabled={submitting || loadingLiveGitData || !customRepoQuery.trim()}
                className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                {loadingLiveGitData ? 'Fetching...' : 'Fetch Live from Git'}
              </button>
            </div>
          </div>

          {/* 2. Live Git Target Mode & Auto-Fetched Source Branch / Open PR Selection */}
          <div className="space-y-3 p-3.5 bg-white border border-slate-200 rounded-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setTargetMode('live_pr')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    targetMode === 'live_pr'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <GitPullRequest className="w-3.5 h-3.5 text-blue-600" />
                  Live Open Pull Requests ({livePulls.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('live_branch')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    targetMode === 'live_branch'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <GitBranch className="w-3.5 h-3.5 text-emerald-600" />
                  Live Git Branches ({liveBranches.length})
                </button>
              </div>

              {selectedRepoFullName && (
                <button
                  type="button"
                  onClick={() => void loadLiveRepoGitMetadata(selectedRepoFullName)}
                  disabled={loadingLiveGitData || submitting}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingLiveGitData ? 'animate-spin text-blue-600' : ''}`} />
                  Refresh Branches &amp; PRs
                </button>
              )}
            </div>

            {loadingLiveGitData ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>
                  Fetching live open pull requests and branches from{' '}
                  <strong className="font-mono">{selectedRepoFullName}</strong>...
                </span>
              </div>
            ) : targetMode === 'live_pr' ? (
              livePulls.length === 0 ? (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-3 flex-wrap">
                  <span>
                    No open pull requests found on{' '}
                    <strong className="font-mono text-slate-800">
                      {selectedRepoFullName || 'selected repository'}
                    </strong>
                    . You can audit any live branch directly.
                  </span>
                  {liveBranches.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTargetMode('live_branch')}
                      className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100"
                    >
                      Switch to Live Branches ({liveBranches.length})
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="live-github-pr-select"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Select Open Pull Request (Fetched Live from GitHub)
                    </label>
                    <select
                      id="live-github-pr-select"
                      value={selectedPull?.number ?? ''}
                      onChange={(e) => setSelectedPrNumber(Number(e.target.value))}
                      disabled={submitting}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      {livePulls.map((prItem) => (
                        <option key={prItem.number} value={prItem.number}>
                          #{prItem.number} · {prItem.title} ({prItem.sourceBranch} → {prItem.targetBranch})
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedPull && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-bold text-slate-900">
                          #{selectedPull.number} {selectedPull.title}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          Author: <strong className="text-slate-700">@{selectedPull.author}</strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 inline-flex items-center gap-1">
                          <GitBranch className="w-3 h-3" />
                          Source: {selectedPull.sourceBranch}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200 inline-flex items-center gap-1">
                          <GitBranch className="w-3 h-3" />
                          Target: {selectedPull.targetBranch}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="live-source-branch-select"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Source Branch (Live from Git)
                  </label>
                  {liveBranches.length > 0 ? (
                    <select
                      id="live-source-branch-select"
                      value={selectedSourceBranch}
                      onChange={(e) => setSelectedSourceBranch(e.target.value)}
                      disabled={submitting}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      {liveBranches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name} {b.sha ? `(${b.sha.slice(0, 7)})` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="live-source-branch-select"
                      type="text"
                      value={selectedSourceBranch}
                      onChange={(e) => setSelectedSourceBranch(e.target.value)}
                      disabled={submitting}
                      placeholder="main"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Repository Default / Base Branch
                  </label>
                  <div className="px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <GitBranch className="w-3.5 h-3.5 text-slate-500" />
                      {liveDefaultBranch}
                    </span>
                    <span className="text-[10px] font-sans font-semibold uppercase text-slate-400">
                      Auto-Detected
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Scan Mode Selector: Smart Delta vs Hard Analyze */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-blue-600" />
                Review Memory &amp; Token Mode
              </span>
              <span className="text-[11px] font-medium text-slate-500">
                {scanMode === 'smart_delta'
                  ? 'Skips unchanged files · Scans changed hunks + Memory Capsule'
                  : 'Bypasses SHA cache · Deep full-code audit & rebuilds Memory Capsule'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setScanMode('smart_delta')}
                disabled={submitting}
                data-testid="modal-scanmode-smart-delta"
                className={`text-left p-2.5 rounded-lg border transition-all ${
                  scanMode === 'smart_delta'
                    ? 'bg-white border-blue-600 ring-2 ring-blue-500/15 shadow-xs'
                    : 'bg-white/60 border-slate-200 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-blue-600" />
                    Smart Delta (Memory + Changes)
                  </span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                    Token Saver
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-1">
                  Uses Cross-Model Memory Capsule &amp; file fingerprints so unchanged code spends 0 AI tokens.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setScanMode('hard')}
                disabled={submitting}
                data-testid="modal-scanmode-hard-analyze"
                className={`text-left p-2.5 rounded-lg border transition-all ${
                  scanMode === 'hard'
                    ? 'bg-white border-amber-600 ring-2 ring-amber-500/15 shadow-xs'
                    : 'bg-white/60 border-slate-200 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    Hard Analyze (Deep Full Re-Scan)
                  </span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                    Deep Audit
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 mt-1">
                  Bypasses cache, deeply re-analyzes 100% of code across all learned rules, and resets memory baseline.
                </p>
              </button>
            </div>
          </div>

          {error && (
            <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 flex-wrap">
            <div className="text-xs text-slate-500 tabular-nums">
              Worker pool: {queueMetrics.activeWorkers}/{Math.min(2, queueMetrics.maxConcurrency || 2)} active ·{' '}
              {queueMetrics.queuedCount} waiting
            </div>
            <div className="flex items-center gap-2.5">
              {submitting ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setQueueDrawerOpen(true);
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Run in Background
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={submitting || loadingLiveGitData}
                data-testid="enqueue-review-submit-btn"
                className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white rounded-lg disabled:opacity-60 ${
                  scanMode === 'hard'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Analyzing Live Git...
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    {scanMode === 'hard' ? 'Run Hard Analyze' : 'Run Smart Delta Review'}
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
