import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  GitCompare,
  GitPullRequest,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { motion } from 'motion/react';
import { BranchCompareModal } from '../components/BranchCompareModal';
import { InlineSyncNotice, PullRequestsLoadingScene } from '../components/LoadingScenes';
import { ReviewQueuePanel } from '../components/ReviewQueueScene';
import { PageVisualBanner } from '../components/VisualAssets';
import {
  EmptyState,
  Pagination,
  PrStatusLabel,
  SearchInput,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatRelativeTime, isSafeHttpUrl, scoreColorClasses } from '../utils/formatters';
import { MOTION_EASE_OUT } from '../utils/motionHelpers';

type PrTab = 'all' | 'open' | 'reviewed' | 'changes_requested' | 'approved' | 'closed';

const PAGE_SIZE = 6;

export const PullRequestsPage: React.FC<{ onOpenNewReview: () => void }> = ({
  onOpenNewReview,
}) => {
  const {
    pullRequests,
    repositories,
    reviewJobs,
    navigate,
    runLivePrAnalysis,
    analyzeGitHubTarget,
    enqueueBatchGitHubReviews,
    syncOpenGitHubPulls,
    syncingGitHubPulls,
    lastPrSyncAt,
  } = useApp();
  const [tab, setTab] = useState<PrTab>('all');
  const [search, setSearch] = useState('');
  const [repoFilter, setRepoFilter] = useState('all');
  const [authorFilter, setAuthorFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'score_asc' | 'score_desc'>('newest');
  const [page, setPage] = useState(1);
  const [rerunningIds, setRerunningIds] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [batchRunning, setBatchRunning] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  const authors = useMemo(
    () => Array.from(new Set(pullRequests.map((p) => p.authorName))).sort(),
    [pullRequests],
  );

  const counts = useMemo(
    () => ({
      all: pullRequests.length,
      open: pullRequests.filter((p) => p.outcome === 'open').length,
      reviewed: pullRequests.filter((p) => p.reviewStatus === 'ai_reviewed').length,
      changes_requested: pullRequests.filter((p) => p.outcome === 'changes_requested').length,
      approved: pullRequests.filter((p) => p.outcome === 'approved').length,
      closed: pullRequests.filter((p) => p.outcome === 'closed').length,
    }),
    [pullRequests],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = pullRequests.filter((pr) => {
      if (tab === 'open' && pr.outcome !== 'open') return false;
      if (tab === 'reviewed' && pr.reviewStatus !== 'ai_reviewed') return false;
      if (tab === 'changes_requested' && pr.outcome !== 'changes_requested') return false;
      if (tab === 'approved' && pr.outcome !== 'approved') return false;
      if (tab === 'closed' && pr.outcome !== 'closed') return false;
      if (repoFilter !== 'all' && pr.repoId !== repoFilter) return false;
      if (authorFilter !== 'all' && pr.authorName !== authorFilter) return false;
      if (
        q &&
        !pr.title.toLowerCase().includes(q) &&
        !pr.repoName.toLowerCase().includes(q) &&
        !String(pr.prNumber).includes(q) &&
        !pr.authorName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'score_asc') return a.qualityScore - b.qualityScore;
      if (sortBy === 'score_desc') return b.qualityScore - a.qualityScore;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [pullRequests, tab, repoFilter, authorFilter, search, sortBy]);

  const activeJobByPrKey = useMemo(() => {
    const map = new Map<string, (typeof reviewJobs)[number]>();
    for (const job of reviewJobs) {
      if (job.status === 'queued' || job.status === 'processing') {
        map.set(`${job.repository.toLowerCase()}#${job.prNumber}`, job);
      }
    }
    return map;
  }, [reviewJobs]);

  if (syncingGitHubPulls && pullRequests.length === 0) {
    return <PullRequestsLoadingScene />;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const selectedGitHubPrs = pullRequests.filter(
    (p) => selectedIds[p.id] && p.repoFullName.includes('/'),
  );
  const pendingGitHubPrs = pullRequests.filter(
    (p) => p.reviewStatus === 'needs_review' && p.qualityScore === 0 && p.repoFullName.includes('/'),
  );
  const hasActiveQueue = reviewJobs.some(
    (j) => j.status === 'processing' || j.status === 'queued',
  );

  const toggleSelected = (prId: string) => {
    setSelectedIds((prev) => ({ ...prev, [prId]: !prev[prId] }));
  };

  const handleBatchQueueSelected = async () => {
    const targets = selectedGitHubPrs.length > 0 ? selectedGitHubPrs : pendingGitHubPrs;
    if (targets.length === 0) return;
    setBatchRunning(true);
    await enqueueBatchGitHubReviews(
      targets.map((p) => ({
        repoInput: p.repoFullName,
        prNumber: p.prNumber,
      })),
    );
    setSelectedIds({});
    setBatchRunning(false);
  };

  const handleRereview = async (prId: string) => {
    const pr = pullRequests.find((p) => p.id === prId);
    if (!pr) return;
    setRerunningIds((prev) => ({ ...prev, [prId]: true }));
    try {
      if (pr.repoFullName.includes('/') && pr.githubUrl.includes('/pull/')) {
        const res = await analyzeGitHubTarget({
          repoInput: pr.repoFullName,
          prNumber: pr.prNumber,
        });
        if (res.ok && res.prId) {
          navigate('pr-detail', res.prId);
        }
        return;
      }
      const primaryFile = pr.files[0];
      await runLivePrAnalysis({
        prId: pr.id,
        prNumber: pr.prNumber,
        repoId: pr.repoId,
        title: pr.title,
        sourceBranch: pr.sourceBranch,
        targetBranch: pr.targetBranch,
        filePath: primaryFile?.path || 'src/index.js',
        codeOrDiff: primaryFile?.patch || `// Re-review requested for ${pr.title}`,
      });
    } finally {
      setRerunningIds((prev) => {
        const next = { ...prev };
        delete next[prId];
        return next;
      });
    }
  };

  const tabs: Array<{ id: PrTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'open', label: 'Open', count: counts.open },
    { id: 'reviewed', label: 'Reviewed', count: counts.reviewed },
    { id: 'changes_requested', label: 'Changes Requested', count: counts.changes_requested },
    { id: 'approved', label: 'Low Risk', count: counts.approved },
    { id: 'closed', label: 'Closed', count: counts.closed },
  ];

  const hasGitHubRepos = repositories.some((r) => r.fullName.includes('/'));

  return (
    <div className="space-y-5">
      <PageVisualBanner
        visual="heroArchitecture"
        alt="Pull request inspection layers"
        eyebrow="Pull Request Reviews"
        title="Pull Requests"
        description="Read-only AI code review, deterministic AST outage checks, and max-2 concurrent batch queue."
        actions={
          <>
            {syncingGitHubPulls && (
              <InlineSyncNotice label="Refreshing PRs..." icon="pr" />
            )}
            <button
              type="button"
              disabled={syncingGitHubPulls || !hasGitHubRepos}
              title={
                hasGitHubRepos
                  ? 'Fetch open pull requests from your connected GitHub repositories'
                  : 'Connect or import a GitHub repository first'
              }
              onClick={() => void syncOpenGitHubPulls()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              {syncingGitHubPulls ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Sync GitHub PRs
            </button>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <GitCompare className="w-3.5 h-3.5" />
              Compare Diff
            </button>
            <button
              type="button"
              onClick={onOpenNewReview}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New PR Review
            </button>
          </>
        }
        meta={
          lastPrSyncAt && !syncingGitHubPulls ? (
            <span>Auto-synced {formatRelativeTime(lastPrSyncAt)}</span>
          ) : undefined
        }
      />

      {hasActiveQueue && <ReviewQueuePanel compact />}

      {/* Filter Tabs with Framer Motion Sliding Underline */}
      <div
        role="tablist"
        aria-label="Pull request status filters"
        className="flex items-center gap-6 border-b border-slate-200 overflow-x-auto"
      >
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.id);
                setPage(1);
              }}
              className={`relative pb-3 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                active
                  ? 'text-blue-600'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label} ({t.count})
              {active && (
                <motion.span
                  layoutId="pr-list-active-tab"
                  transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 rounded-full"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Filter Bar + Multi-select Queue Controls */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search pull requests by title, #number, repo, or author..."
          ariaLabel="Search pull requests"
          className="flex-1"
        />
        <select
          aria-label="Filter by repository"
          value={repoFilter}
          onChange={(e) => {
            setRepoFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="all">All Repositories</option>
          {repositories.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by author"
          value={authorFilter}
          onChange={(e) => {
            setAuthorFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="all">All Authors</option>
          {authors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort pull requests"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="newest">Sort: Most Recent</option>
          <option value="score_asc">Sort: Lowest Score First</option>
          <option value="score_desc">Sort: Highest Score First</option>
        </select>
      </div>

      {(selectedGitHubPrs.length > 0 || pendingGitHubPrs.length > 0) && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs">
          <span className="text-slate-600">
            {selectedGitHubPrs.length > 0 ? (
              <>
                <strong className="text-slate-900">{selectedGitHubPrs.length}</strong> PR(s) selected · queue runs max 2 at a time
              </>
            ) : (
              <>
                <strong className="text-slate-900">{pendingGitHubPrs.length}</strong> pending GitHub PR(s) ready for queued review
              </>
            )}
          </span>
          <div className="flex items-center gap-2">
            {selectedGitHubPrs.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds({})}
                className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              disabled={batchRunning}
              onClick={() => void handleBatchQueueSelected()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              {batchRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Layers className="w-3.5 h-3.5" />
              )}
              {selectedGitHubPrs.length > 0
                ? `Queue Selected (${selectedGitHubPrs.length}) · Max 2`
                : `Queue All Pending (${pendingGitHubPrs.length})`}
            </button>
          </div>
        </div>
      )}

      {/* PR List */}
      {paginated.length === 0 ? (
        <EmptyState
          title="No matching pull requests"
          description="Try clearing your search or status filter, or submit a new pull request diff for immediate review."
          action={
            <button
              type="button"
              onClick={() => {
                setTab('all');
                setSearch('');
                setRepoFilter('all');
                setAuthorFilter('all');
              }}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
            >
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
          {paginated.map((pr) => {
            const activeJob = activeJobByPrKey.get(
              `${(pr.repoFullName || pr.repoName).toLowerCase()}#${pr.prNumber}`,
            );
            const isBusy = Boolean(rerunningIds[pr.id]) || Boolean(activeJob);
            const canSelect = pr.repoFullName.includes('/');
            const isChecked = Boolean(selectedIds[pr.id]);

            return (
              <div
                key={pr.id}
                className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  {canSelect && (
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelected(pr.id)}
                      aria-label={`Select PR #${pr.prNumber} for batch queue`}
                      className="mt-2.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                  )}
                  <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    <GitPullRequest className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => navigate('pr-detail', pr.id)}
                        className="text-left text-sm font-bold text-slate-900 hover:text-blue-700 transition-colors truncate"
                      >
                        <span className="font-mono text-slate-500 mr-1.5 tabular-nums">
                          #{pr.prNumber}
                        </span>
                        {pr.title}
                      </button>
                      {activeJob && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-700">
                          {activeJob.status === 'queued'
                            ? `Queued #${activeJob.queuePosition ?? ''}`
                            : activeJob.stage.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 mt-1">
                      <span className="font-mono text-slate-700 font-medium">{pr.repoName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{pr.authorName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatRelativeTime(pr.updatedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{pr.filesChanged} files</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        <span className="text-emerald-700 font-semibold">+{pr.additions}</span>{' '}
                        <span className="text-red-600 font-semibold">-{pr.deletions}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap justify-end shrink-0">
                  <PrStatusLabel status={pr.reviewStatus} outcome={pr.outcome} />
                  {pr.reviewStatus === 'needs_review' && pr.qualityScore === 0 ? (
                    <span className="px-2.5 py-1 rounded-md text-xs font-bold font-mono tabular-nums border border-slate-200 bg-slate-50 text-slate-500">
                      —
                    </span>
                  ) : (
                    <span
                      className={`px-2.5 py-1 rounded-md text-xs font-bold font-mono tabular-nums border ${scoreColorClasses(
                        pr.qualityScore,
                      )}`}
                    >
                      {pr.qualityScore}
                    </span>
                  )}
                  {pr.reviewStatus === 'needs_review' && pr.qualityScore === 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleRereview(pr.id)}
                      disabled={isBusy}
                      aria-label={`Analyze PR #${pr.prNumber}`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 whitespace-nowrap"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      {activeJob?.status === 'queued'
                        ? 'Queued...'
                        : isBusy
                          ? 'Analyzing...'
                          : 'Analyze PR'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRereview(pr.id)}
                        disabled={isBusy}
                        aria-label={`Re-run review for PR #${pr.prNumber}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        {activeJob?.status === 'queued' ? 'Queued...' : 'Re-review'}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('pr-detail', pr.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap"
                      >
                        View PR
                      </button>
                    </>
                  )}
                  {isSafeHttpUrl(pr.githubUrl) && (
                    <a
                      href={pr.githubUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      aria-label={`Open PR #${pr.prNumber} on GitHub`}
                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg border border-slate-200 bg-white"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
      <BranchCompareModal open={compareOpen} onClose={() => setCompareOpen(false)} />
    </div>
  );
};
