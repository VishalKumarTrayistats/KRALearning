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
import { useApp } from '../../context/AppContext.jsx';
import { formatRelativeTime } from '../../utils/formatters.js';

export const BranchCompareModal = ({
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
  const [mode, setMode] = useState('branches');
  const [branches, setBranches] = useState([]);
  const [commits, setCommits] = useState([]);
  const [baseBranch, setBaseBranch] = useState('');
  const [headBranch, setHeadBranch] = useState('');
  const [selectedCommitSha, setSelectedCommitSha] = useState('');
  const [loadingRefs, setLoadingRefs] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');

  const loadRefs = useCallback(
    async (targetRepo) => {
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
  }, [open, initialRepoFullName]);

  if (!open) return null;

  const handleSubmit = async (e) => {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="branch-compare-title"
    >
      <div className="bg-base-100 text-base-content border border-base-300 rounded-xl max-w-2xl w-full shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-base-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/25 text-primary flex items-center justify-center shrink-0">
              <GitCompare className="w-4 h-4" />
            </div>
            <div>
              <h2 id="branch-compare-title" className="text-base font-bold text-base-content">
                Compare Branches or Commit Diff
              </h2>
              <p className="text-xs text-base-content/60">
                Analyze only the real changed diff between two branches or a single GitHub commit
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close diff comparison modal"
            className="btn btn-ghost btn-xs btn-square text-base-content/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
          {/* Repo selector */}
          <div>
            <label htmlFor="cmp-repo-input" className="block text-xs font-semibold text-base-content/80 mb-1.5">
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
                className="input input-bordered input-sm flex-1 font-mono text-sm bg-base-100"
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
                className="btn btn-outline btn-sm border-base-300 text-xs font-semibold whitespace-nowrap"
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
          <div className="grid grid-cols-2 gap-2 p-1 bg-base-200 rounded-lg border border-base-300">
            <button
              type="button"
              onClick={() => {
                setMode('branches');
                setError('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors ${
                mode === 'branches'
                  ? 'bg-base-100 text-base-content shadow-xs'
                  : 'text-base-content/65 hover:text-base-content'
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
                  ? 'bg-base-100 text-base-content shadow-xs'
                  : 'text-base-content/65 hover:text-base-content'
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
                  <label htmlFor="cmp-base-branch" className="block text-xs font-semibold text-base-content/80 mb-1">
                    Base Branch
                  </label>
                  {branches.length > 0 ? (
                    <select
                      id="cmp-base-branch"
                      value={baseBranch}
                      onChange={(e) => setBaseBranch(e.target.value)}
                      className="select select-bordered select-sm w-full font-mono text-sm bg-base-100"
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
                      className="input input-bordered input-sm w-full font-mono text-sm bg-base-100"
                    />
                  )}
                </div>

                <div className="hidden sm:flex sm:col-span-1 justify-center pb-2 text-base-content/45">
                  <ArrowRight className="w-4 h-4" />
                </div>

                <div className="sm:col-span-5">
                  <label htmlFor="cmp-head-branch" className="block text-xs font-semibold text-base-content/80 mb-1">
                    Compare / Head Branch
                  </label>
                  {branches.length > 0 ? (
                    <select
                      id="cmp-head-branch"
                      value={headBranch}
                      onChange={(e) => setHeadBranch(e.target.value)}
                      className="select select-bordered select-sm w-full font-mono text-sm bg-base-100"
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
                      className="input input-bordered input-sm w-full font-mono text-sm bg-base-100"
                    />
                  )}
                </div>
              </div>
              {branches.length === 1 && (
                <p className="text-xs text-warning bg-warning/10 border border-warning/30 rounded-lg px-3 py-2">
                  This repository currently has only one branch (<span className="font-mono">{branches[0].name}</span>). Switch to <strong>Single Commit</strong> mode above to review any commit diff.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="cmp-commit-sha" className="block text-xs font-semibold text-base-content/80 mb-1">
                  Commit SHA
                </label>
                <input
                  id="cmp-commit-sha"
                  type="text"
                  value={selectedCommitSha}
                  onChange={(e) => setSelectedCommitSha(e.target.value)}
                  placeholder="Paste commit SHA or select a recent commit below..."
                  className="input input-bordered input-sm w-full font-mono text-sm bg-base-100"
                />
              </div>

              {commits.length > 0 && (
                <div className="border border-base-300 rounded-lg divide-y divide-base-200 max-h-56 overflow-y-auto">
                  {commits.map((c) => {
                    const active = selectedCommitSha === c.sha;
                    return (
                      <button
                        key={c.sha}
                        type="button"
                        onClick={() => setSelectedCommitSha(c.sha)}
                        className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                          active ? 'bg-primary/10' : 'hover:bg-base-200/70'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-base-content truncate">{c.message}</p>
                          <p className="text-[11px] text-base-content/60 mt-0.5">
                            {c.author} · {formatRelativeTime(c.date)}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-[11px] px-2 py-0.5 rounded shrink-0 ${
                            active
                              ? 'bg-primary text-primary-content font-semibold'
                              : 'bg-base-200 text-base-content/75'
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
            <p className="text-xs font-medium text-error bg-error/10 border border-error/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-base-200">
            <button
              type="button"
              onClick={onClose}
              className="btn btn-ghost btn-sm border border-base-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={analyzing || loadingRefs}
              className="btn btn-primary btn-sm"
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
