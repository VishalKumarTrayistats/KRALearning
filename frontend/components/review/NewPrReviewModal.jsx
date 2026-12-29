import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Code2,
  Cpu,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { AnalysisStageScene } from '../common/LoadingScenes.jsx';

function parseGitHubInput(raw) {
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

export const NewPrReviewModal = ({ open, onClose }) => {
  const {
    repositories,
    githubStatus,
    connectGitHubOAuth,
    fetchMyGitHubRepos,
    importManyGitHubRepos,
    fetchGitHubRepoInfo,
    fetchGitHubRepoRefs,
    analyzeGitHubTarget,
    runLivePrAnalysis,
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

  const [selectedRepoFullName, setSelectedRepoFullName] = useState(
    gitRepositories[0]?.fullName || '',
  );
  const [customRepoQuery, setCustomRepoQuery] = useState('');
  const [sourceType, setSourceType] = useState('github'); // 'github' | 'paste'
  const [targetMode, setTargetMode] = useState('live_pr');
  const [scanMode, setScanMode] = useState('smart_delta');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Quick Paste Code / Diff state (works without GitHub OAuth)
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteFilePath, setPasteFilePath] = useState('src/snippet.js');
  const [pasteCode, setPasteCode] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const loadDroppedOrPickedFile = async (file) => {
    if (!file) return;
    if (file.size > 512 * 1024) {
      setError('File is too large (max 512 KB for quick review).');
      return;
    }
    try {
      const text = await file.text();
      setPasteCode(text.slice(0, 60_000));
      setPasteFilePath(file.name);
      if (!pasteTitle.trim()) {
        setPasteTitle(`Review ${file.name}`);
      }
      setError('');
    } catch {
      setError('Could not read the selected file.');
    }
  };

  // Live Git state fetched automatically from GitHub API
  const [syncingAccountRepos, setSyncingAccountRepos] = useState(false);
  const [loadingLiveGitData, setLoadingLiveGitData] = useState(false);
  const [liveDefaultBranch, setLiveDefaultBranch] = useState('main');
  const [livePulls, setLivePulls] = useState([]);
  const [liveBranches, setLiveBranches] = useState([]);
  const [selectedPrNumber, setSelectedPrNumber] = useState(null);
  const [selectedSourceBranch, setSelectedSourceBranch] = useState('');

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
    async (repoFullName, preferredPrNumber, preferredBranch) => {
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
    if (!open || sourceType !== 'github' || !selectedRepoFullName) return;
    void loadLiveRepoGitMetadata(selectedRepoFullName);
  }, [open, sourceType, selectedRepoFullName, loadLiveRepoGitMetadata]);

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

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (sourceType === 'paste') {
      const code = pasteCode.trim();
      if (!code) {
        setError('Paste some code or a git diff to review.');
        return;
      }
      const filePath = pasteFilePath.trim() || 'src/snippet.js';
      const title = pasteTitle.trim() || `Quick review: ${filePath}`;

      setError('');
      setSubmitting(true);
      const res = await runLivePrAnalysis({
        title,
        filePath,
        codeOrDiff: code,
        sourceBranch: 'snippet',
        targetBranch: 'main',
        scanMode,
      });
      setSubmitting(false);

      if (res.ok && res.prId) {
        setPasteCode('');
        setPasteTitle('');
        onClose();
        navigate('pr-detail', res.prId);
      } else if (res.error) {
        setError(res.error);
      }
      return;
    }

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral/60 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-pr-modal-title"
    >
      <div className="bg-base-100 border border-base-300 rounded-xl max-w-2xl w-full max-h-[90vh] shadow-2xl overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-base-300 flex items-center justify-between shrink-0 gap-3">
          <div>
            <h2 id="new-pr-modal-title" className="text-base font-bold text-base-content">
              New Code Review
            </h2>
            <p className="text-xs text-base-content/60 mt-0.5">
              Review a GitHub PR/branch or paste code directly — no setup required for quick snippets.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="p-1.5 rounded-lg text-base-content/50 hover:text-base-content hover:bg-base-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {/* Source Type Switcher */}
          <div className="inline-flex rounded-lg bg-base-200 p-1 border border-base-300 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                setSourceType('github');
                setError('');
              }}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                sourceType === 'github'
                  ? 'bg-base-100 text-base-content shadow-xs'
                  : 'text-base-content/70 hover:text-base-content'
              }`}
            >
              <GitPullRequest className="w-3.5 h-3.5 text-primary" />
              GitHub PR / Branch
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceType('paste');
                setError('');
              }}
              data-testid="modal-source-paste-tab"
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                sourceType === 'paste'
                  ? 'bg-base-100 text-base-content shadow-xs'
                  : 'text-base-content/70 hover:text-base-content'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 text-success" />
              Paste Code / Diff
            </button>
          </div>

          {submitting && activeMatchingJob && (
            <AnalysisStageScene
              job={activeMatchingJob}
              maxConcurrency={queueMetrics.maxConcurrency}
              activeWorkers={queueMetrics.activeWorkers}
              onCancel={(id) => void cancelQueuedJob(id)}
            />
          )}

          {sourceType === 'paste' ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void loadDroppedOrPickedFile(file);
              }}
              className={`space-y-3 p-3.5 bg-base-200 border-2 rounded-xl transition-colors ${
                isDraggingFile
                  ? 'border-primary border-dashed bg-primary/5'
                  : 'border-base-300 border-solid'
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs text-base-content/70 inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-primary" />
                  {isDraggingFile
                    ? 'Drop your file here...'
                    : 'Paste code or drop a .js, .ts, .py, .sql, or .diff file'}
                </span>
                <label className="btn btn-xs btn-ghost border border-base-300 bg-base-100 cursor-pointer">
                  Choose File
                  <input
                    type="file"
                    accept=".js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.sql,.go,.java,.cs,.rb,.php,.json,.yml,.yaml,.diff,.patch,.txt"
                    className="hidden"
                    disabled={submitting}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void loadDroppedOrPickedFile(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="paste-review-title"
                    className="block text-xs font-semibold text-base-content/80 mb-1"
                  >
                    Review Title (optional)
                  </label>
                  <input
                    id="paste-review-title"
                    type="text"
                    value={pasteTitle}
                    onChange={(e) => setPasteTitle(e.target.value)}
                    disabled={submitting}
                    placeholder="e.g. Check auth middleware"
                    className="input input-bordered input-sm w-full text-xs bg-base-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="paste-file-path"
                    className="block text-xs font-semibold text-base-content/80 mb-1"
                  >
                    File Name
                  </label>
                  <input
                    id="paste-file-path"
                    type="text"
                    value={pasteFilePath}
                    onChange={(e) => setPasteFilePath(e.target.value)}
                    disabled={submitting}
                    placeholder="src/auth.js"
                    className="input input-bordered input-sm w-full text-xs font-mono bg-base-100"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="paste-code-textarea"
                  className="block text-xs font-semibold text-base-content/80 mb-1"
                >
                  Code or Git Diff
                </label>
                <textarea
                  id="paste-code-textarea"
                  value={pasteCode}
                  onChange={(e) => setPasteCode(e.target.value)}
                  disabled={submitting}
                  rows={10}
                  placeholder="Paste your code snippet or unified git diff here..."
                  className="textarea textarea-bordered w-full text-xs font-mono leading-relaxed bg-base-100"
                />
                <div className="flex items-center justify-between text-[11px] text-base-content/55 mt-1">
                  <span>Works immediately without connecting GitHub. Max 60,000 characters.</span>
                  <span className="font-mono tabular-nums">
                    {pasteCode.length.toLocaleString()} / 60,000
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <>
          {/* 1. Live GitHub Repository Selector + On-Demand Repo/URL Lookup */}
          <div className="space-y-3 p-3.5 bg-base-200 border border-base-300 rounded-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label
                htmlFor="pr-repo-select"
                className="text-xs font-bold text-base-content inline-flex items-center gap-1.5"
              >
                <FolderGit2 className="w-3.5 h-3.5 text-primary" />
                Live GitHub Repository
              </label>

              <div className="flex items-center gap-2">
                {githubStatus.connected ? (
                  <button
                    type="button"
                    onClick={() => void handleSyncAccountRepos()}
                    disabled={syncingAccountRepos || loadingLiveGitData || submitting}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-base-content/80 bg-base-100 border border-base-300 hover:bg-base-200 rounded-md disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${syncingAccountRepos || loadingLiveGitData ? 'animate-spin text-primary' : ''}`}
                    />
                    Sync GitHub Repos
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void connectGitHubOAuth()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-neutral-content bg-neutral hover:bg-neutral/90 rounded-md"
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
                className="select select-bordered w-full text-sm font-mono bg-base-100"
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
                <Search className="w-3.5 h-3.5 text-base-content/50 absolute left-3 top-1/2 -translate-y-1/2" />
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
                  className="input input-bordered input-sm w-full pl-8 text-xs font-mono bg-base-100"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleLookupCustomRepo()}
                disabled={submitting || loadingLiveGitData || !customRepoQuery.trim()}
                className="px-3 py-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/15 border border-primary/25 rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                {loadingLiveGitData ? 'Fetching...' : 'Fetch Live from Git'}
              </button>
            </div>
          </div>

          {/* 2. Live Git Target Mode & Auto-Fetched Source Branch / Open PR Selection */}
          <div className="space-y-3 p-3.5 bg-base-100 border border-base-300 rounded-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex rounded-lg bg-base-200 p-0.5 border border-base-300">
                <button
                  type="button"
                  onClick={() => setTargetMode('live_pr')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    targetMode === 'live_pr'
                      ? 'bg-base-100 text-base-content shadow-2xs'
                      : 'text-base-content/70 hover:text-base-content'
                  }`}
                >
                  <GitPullRequest className="w-3.5 h-3.5 text-primary" />
                  Live Open Pull Requests ({livePulls.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('live_branch')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    targetMode === 'live_branch'
                      ? 'bg-base-100 text-base-content shadow-2xs'
                      : 'text-base-content/70 hover:text-base-content'
                  }`}
                >
                  <GitBranch className="w-3.5 h-3.5 text-success" />
                  Live Git Branches ({liveBranches.length})
                </button>
              </div>

              {selectedRepoFullName && (
                <button
                  type="button"
                  onClick={() => void loadLiveRepoGitMetadata(selectedRepoFullName)}
                  disabled={loadingLiveGitData || submitting}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-base-content/70 hover:text-base-content"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingLiveGitData ? 'animate-spin text-primary' : ''}`} />
                  Refresh Branches &amp; PRs
                </button>
              )}
            </div>

            {loadingLiveGitData ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-base-content/70">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <span>
                  Fetching live open pull requests and branches from{' '}
                  <strong className="font-mono text-base-content">{selectedRepoFullName}</strong>...
                </span>
              </div>
            ) : targetMode === 'live_pr' ? (
              livePulls.length === 0 ? (
                <div className="p-3.5 rounded-lg bg-base-200 border border-base-300 text-xs text-base-content/70 flex items-center justify-between gap-3 flex-wrap">
                  <span>
                    No open pull requests found on{' '}
                    <strong className="font-mono text-base-content">
                      {selectedRepoFullName || 'selected repository'}
                    </strong>
                    . You can audit any live branch directly.
                  </span>
                  {liveBranches.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTargetMode('live_branch')}
                      className="px-2.5 py-1 text-xs font-semibold text-primary bg-primary/10 border border-primary/25 rounded-md hover:bg-primary/15"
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
                      className="block text-xs font-semibold text-base-content/80 mb-1"
                    >
                      Select Open Pull Request (Fetched Live from GitHub)
                    </label>
                    <select
                      id="live-github-pr-select"
                      value={selectedPull?.number ?? ''}
                      onChange={(e) => setSelectedPrNumber(Number(e.target.value))}
                      disabled={submitting}
                      className="select select-bordered w-full text-sm bg-base-100"
                    >
                      {livePulls.map((prItem) => (
                        <option key={prItem.number} value={prItem.number}>
                          #{prItem.number} · {prItem.title} ({prItem.sourceBranch} → {prItem.targetBranch})
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedPull && (
                    <div className="p-3 rounded-lg bg-base-200 border border-base-300 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-bold text-base-content">
                          #{selectedPull.number} {selectedPull.title}
                        </span>
                        <span className="text-[11px] text-base-content/60">
                          Author: <strong className="text-base-content/80">@{selectedPull.author}</strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/25 inline-flex items-center gap-1">
                          <GitBranch className="w-3 h-3" />
                          Source: {selectedPull.sourceBranch}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-base-content/50" />
                        <span className="px-2 py-0.5 rounded bg-base-100 text-base-content border border-base-300 inline-flex items-center gap-1">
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
                    className="block text-xs font-semibold text-base-content/80 mb-1"
                  >
                    Source Branch (Live from Git)
                  </label>
                  {liveBranches.length > 0 ? (
                    <select
                      id="live-source-branch-select"
                      value={selectedSourceBranch}
                      onChange={(e) => setSelectedSourceBranch(e.target.value)}
                      disabled={submitting}
                      className="select select-bordered w-full text-sm font-mono bg-base-100"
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
                      className="input input-bordered w-full text-sm font-mono bg-base-100"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-base-content/80 mb-1">
                    Repository Default / Base Branch
                  </label>
                  <div className="px-3 py-2 text-sm font-mono bg-base-200 border border-base-300 rounded-lg text-base-content/80 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <GitBranch className="w-3.5 h-3.5 text-base-content/60" />
                      {liveDefaultBranch}
                    </span>
                    <span className="text-[10px] font-sans font-semibold uppercase text-base-content/50">
                      Auto-Detected
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
            </>
          )}

          {/* 3. Collapsible Advanced Review Options */}
          <div className="border border-base-300 rounded-xl overflow-hidden bg-base-200/60">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-base-content/80 hover:bg-base-200 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-primary" />
                Advanced Options
                <span className="font-normal text-base-content/55">
                  ({scanMode === 'hard' ? 'Full Deep Review' : 'Fast Review · default'})
                </span>
              </span>
              {showAdvanced ? (
                <ChevronUp className="w-3.5 h-3.5 text-base-content/50" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-base-content/50" />
              )}
            </button>

            {showAdvanced && (
              <div className="p-3 pt-1 border-t border-base-300/70">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2">
                  <button
                    type="button"
                    onClick={() => setScanMode('smart_delta')}
                    disabled={submitting}
                    data-testid="modal-scanmode-smart-delta"
                    className={`text-left p-2.5 rounded-lg border transition-all ${
                      scanMode === 'smart_delta'
                        ? 'bg-base-100 border-primary ring-2 ring-primary/15 shadow-xs'
                        : 'bg-base-100/60 border-base-300 hover:bg-base-100'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-base-content inline-flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-primary" />
                        Fast Review
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/25">
                        Recommended
                      </span>
                    </div>
                    <p className="text-[11px] text-base-content/70 mt-1">
                      Only scans changed lines and skips unchanged files to save time and API quota.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setScanMode('hard')}
                    disabled={submitting}
                    data-testid="modal-scanmode-hard-analyze"
                    className={`text-left p-2.5 rounded-lg border transition-all ${
                      scanMode === 'hard'
                        ? 'bg-base-100 border-warning ring-2 ring-warning/20 shadow-xs'
                        : 'bg-base-100/60 border-base-300 hover:bg-base-100'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-base-content inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-warning" />
                        Full Deep Review
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-warning/10 text-warning border border-warning/30">
                        Thorough
                      </span>
                    </div>
                    <p className="text-[11px] text-base-content/70 mt-1">
                      Ignores cached results and re-analyzes all code from scratch across every rule.
                    </p>
                  </button>
                </div>
              </div>
            )}
          </div>

          {error && (
            <p className="text-xs font-medium text-error bg-error/10 border border-error/25 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 flex-wrap">
            <div className="text-xs text-base-content/60 tabular-nums">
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
                  className="btn btn-sm btn-outline"
                >
                  Run in Background
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="btn btn-sm btn-outline"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={submitting || (sourceType === 'github' && loadingLiveGitData)}
                data-testid="enqueue-review-submit-btn"
                className={`btn btn-sm font-semibold ${
                  scanMode === 'hard'
                    ? 'btn-warning'
                    : 'btn-primary'
                }`}
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    {scanMode === 'hard' ? 'Run Deep Review' : 'Run Review'}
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
