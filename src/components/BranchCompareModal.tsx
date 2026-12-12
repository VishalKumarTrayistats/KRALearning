import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  GitBranch,
  GitCommit,
  GitCompare,
  Loader2,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  useApp,
  type GitHubBranchSummary,
  type GitHubCommitSummary,
} from '../context/AppContext';
import { formatRelativeTime } from '../utils/formatters';

interface BranchCompareModalProps {
  open: boolean;
  initialRepoFullName?: string;
  onClose: () => void;
}

export const BranchCompareModal: React.FC<BranchCompareModalProps> = ({
  open,
  initialRepoFullName,
  onClose,
}) => {
  const {
    repositories,
    fetchGitHubRepoRefs,
    analyzeGitHubCompare,
    navigate,
  } = useApp();

  const githubRepos = repositories.filter((r) => r.fullName.includes('/'));

  const [repoInput, setRepoInput] = useState(
    initialRepoFullName || githubRepos[0]?.fullName || '',
  );
  const [mode, setMode] = useState<'branches' | 'commit'>('branches');
  const [branches, setBranches] = useState<GitHubBranchSummary[]>([]);
  const [commits, setCommits] = useState<GitHubCommitSummary[]>([]);
  const [baseBranch, setBaseBranch] = useState('');
  const [headBranch, setHeadBranch] = useState('');
  const [selectedCommitSha, setSelectedCommitSha] = useState('');
  const [loadingRefs, setLoadingRefs] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');

  const loadRefs = useCallback(
    async (targetRepo: string) => {
      const cleaned = targetRepo.trim();
      if (!cleaned) return;
      setLoadingRefs(true);
      setError('');
      const res = await fetchGitHubRepoRefs(cleaned);
      setLoadingRefs(false);
      if (!res.ok) {
        setBranches([]);
        setCommits([]);
        setError(res.error || 'Could not load branches and commits for this repository.');
        return;
      }
      setBranches(res.branches);
      setCommits(res.commits);
      if (res.branches.length > 0) {
        const defaultBase =
          res.branches.find((b) => b.name === 'main' || b.name === 'master')?.name ||
          res.branches[0].name;
        setBaseBranch(defaultBase);
        const altHead = res.branches.find((b) => b.name !== defaultBase)?.name || defaultBase;
        setHeadBranch(altHead);
        if (res.branches.length === 1 && res.commits.length > 0) {
          setMode('commit');
        }
      }
      if (res.commits.length > 0) {
        setSelectedCommitSha(res.commits[0].sha);
      }
    },
    [fetchGitHubRepoRefs],
  );

  useEffect(() => {
    if (!open) return;
    const nextRepo = initialRepoFullName || githubRepos[0]?.fullName || repoInput;
    if (nextRepo) {
      setRepoInput(nextRepo);
      void loadRefs(nextRepo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialRepoFullName]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoInput.trim()) {
      setError('Enter a GitHub repository (owner/repo).');
      return;
    }
    if (mode === 'branches') {
      if (!baseBranch.trim() || !headBranch.trim()) {
        setError('Choose both a base branch and a head branch to compare.');
        return;
      }
      if (baseBranch.trim() === headBranch.trim()) {
        setError('Base and head branches are identical. Pick two different branches or switch to Single Commit mode.');
        return;
      }
    } else if (!selectedCommitSha.trim()) {
      setError('Select a commit or paste a commit SHA to analyze.');
      return;
    }

    setError('');
    setAnalyzing(true);
    const res = await analyzeGitHubCompare({
      repoInput: repoInput.trim(),
      base: mode === 'branches' ? baseBranch.trim() : undefined,
      head: mode === 'branches' ? headBranch.trim() : undefined,
      commitSha: mode === 'commit' ? selectedCommitSha.trim() : undefined,
    });
    setAnalyzing(false);

    if (res.ok && res.prId) {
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
      aria-labelledby="branch-compare-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <GitCompare className="w-4 h-4" />
            </div>
            <div>
              <h2 id="branch-compare-title" className="text-base font-bold text-slate-900">
                Compare Branches or Commit Diff
              </h2>
              <p className="text-xs text-slate-500">
                Analyze only the real changed diff between two branches or a single GitHub commit
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close diff comparison modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
          {/* Repo selector */}
          <div>
            <label htmlFor="cmp-repo-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
              GitHub Repository
            </label>
            <div className="flex items-center gap-2">
              <input
                id="cmp-repo-input"
                type="text"
                list="connected-gh-repos"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="owner/repository (e.g. expressjs/cors)"
                className="flex-1 px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              <datalist id="connected-gh-repos">
                {githubRepos.map((r) => (
                  <option key={r.id} value={r.fullName} />
                ))}
              </datalist>
              <button
                type="button"
                disabled={loadingRefs || !repoInput.trim()}
                onClick={() => void loadRefs(repoInput)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                {loadingRefs ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Load Refs
              </button>
            </div>
          </div>

          {/* Mode switch */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('branches');
                setError('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                mode === 'branches'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              Branch Comparison ({branches.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('commit');
                setError('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                mode === 'commit'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GitCommit className="w-3.5 h-3.5" />
              Single Commit ({commits.length})
            </button>
          </div>

          {mode === 'branches' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-end">
                <div className="sm:col-span-5">
                  <label htmlFor="cmp-base-branch" className="block text-xs font-semibold text-slate-700 mb-1">
                    Base Branch
                  </label>
                  {branches.length > 0 ? (
                    <select
                      id="cmp-base-branch"
                      value={baseBranch}
                      onChange={(e) => setBaseBranch(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    >
                      {branches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="cmp-base-branch"
                      type="text"
                      value={baseBranch}
                      onChange={(e) => setBaseBranch(e.target.value)}
                      placeholder="main"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  )}
                </div>

                <div className="hidden sm:flex sm:col-span-1 justify-center pb-2.5 text-slate-400">
                  <ArrowRight className="w-4 h-4" />
                </div>

                <div className="sm:col-span-5">
                  <label htmlFor="cmp-head-branch" className="block text-xs font-semibold text-slate-700 mb-1">
                    Compare / Head Branch
                  </label>
                  {branches.length > 0 ? (
                    <select
                      id="cmp-head-branch"
                      value={headBranch}
                      onChange={(e) => setHeadBranch(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    >
                      {branches.map((b) => (
                        <option key={b.name} value={b.name}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="cmp-head-branch"
                      type="text"
                      value={headBranch}
                      onChange={(e) => setHeadBranch(e.target.value)}
                      placeholder="feature/my-branch"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  )}
                </div>
              </div>
              {branches.length === 1 && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  This repository currently has only one branch (<span className="font-mono">{branches[0].name}</span>). Switch to <strong>Single Commit</strong> mode above to review any commit diff.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="cmp-commit-sha" className="block text-xs font-semibold text-slate-700 mb-1">
                  Commit SHA
                </label>
                <input
                  id="cmp-commit-sha"
                  type="text"
                  value={selectedCommitSha}
                  onChange={(e) => setSelectedCommitSha(e.target.value)}
                  placeholder="Paste commit SHA or select a recent commit below..."
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>

              {commits.length > 0 && (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-56 overflow-y-auto">
                  {commits.map((c) => {
                    const active = selectedCommitSha === c.sha;
                    return (
                      <button
                        key={c.sha}
                        type="button"
                        onClick={() => setSelectedCommitSha(c.sha)}
                        className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                          active ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">{c.message}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {c.author} · {formatRelativeTime(c.date)}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-[11px] px-2 py-0.5 rounded shrink-0 ${
                            active
                              ? 'bg-blue-600 text-white font-semibold'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {c.shortSha}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={analyzing || loadingRefs}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analyzing Diff...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  Analyze Diff
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
