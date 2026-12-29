import React, { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCompare,
  GitPullRequest,
  History,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { motion } from 'motion/react';
import { BranchCompareModal } from '../components/review/BranchCompareModal.jsx';
import {
  HistoryLoadingScene,
  InlineSyncNotice,
  PullRequestsLoadingScene,
} from '../components/common/LoadingScenes.jsx';
import { AnimatedMetricValue, MotionCard } from '../components/common/MotionPrimitives.jsx';
import { ReviewQueuePanel } from '../components/review/ReviewQueueScene.jsx';
import { PageVisualBanner } from '../components/common/VisualAssets.jsx';
import {
  EmptyState,
  Pagination,
  PrStatusLabel,
  SearchInput,
} from '../components/common/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import {
  formatDuration,
  formatRelativeTime,
  isSafeHttpUrl,
  scoreColorClasses,
} from '../utils/formatters.js';
import { MOTION_EASE_OUT } from '../utils/motionHelpers.js';

const PAGE_SIZE = 9;
const HISTORY_PAGE_SIZE = 7;

export const PullRequestsPage = ({ onOpenNewReview, initialView = 'active' }) => {
  const {
    pullRequests,
    reviewHistory,
    repositories,
    reviewJobs,
    workspaceHydrating,
    navigate,
    runLivePrAnalysis,
    analyzeGitHubTarget,
    enqueueBatchGitHubReviews,
    syncOpenGitHubPulls,
    syncingGitHubPulls,
    lastPrSyncAt,
  } = useApp();

  const [view, setView] = useState(initialView);

  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  // Active PRs state
  const [tab, setTab] = useState('all');
  const [search, setSearch] = useState('');
  const [repoFilter, setRepoFilter] = useState('all');
  const [authorFilter, setAuthorFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [page, setPage] = useState(1);
  const [rerunningIds, setRerunningIds] = useState({});
  const [selectedIds, setSelectedIds] = useState({});
  const [batchRunning, setBatchRunning] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  // Review History state
  const [historyDateWindow, setHistoryDateWindow] = useState('30d');
  const [historyRepoFilter, setHistoryRepoFilter] = useState('all');
  const [historyOutcomeFilter, setHistoryOutcomeFilter] = useState('all');
  const [historyMinScore, setHistoryMinScore] = useState(0);
  const [historyPage, setHistoryPage] = useState(1);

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

  const filteredHistory = useMemo(() => {
    const cutoffDays = historyDateWindow === '7d' ? 7 : historyDateWindow === '30d' ? 30 : 90;
    const cutoffMs = Date.now() - cutoffDays * 24 * 3600 * 1000;
    return reviewHistory.filter((item) => {
      if (new Date(item.reviewedAt).getTime() < cutoffMs) return false;
      if (historyRepoFilter !== 'all' && item.repoId !== historyRepoFilter) return false;
      if (historyOutcomeFilter !== 'all' && item.outcome !== historyOutcomeFilter) return false;
      if (item.qualityScore < historyMinScore) return false;
      return true;
    });
  }, [reviewHistory, historyDateWindow, historyRepoFilter, historyOutcomeFilter, historyMinScore]);

  const historyStats = useMemo(() => {
    const count = filteredHistory.length;
    const avgScore =
      count > 0
        ? Math.round(filteredHistory.reduce((acc, r) => acc + r.qualityScore, 0) / count)
        : 0;
    const totalIssues = filteredHistory.reduce((acc, r) => acc + r.issuesFound, 0);
    const improvedCount = filteredHistory.filter((r) => r.improved).length;
    return { count, avgScore, totalIssues, improvedCount };
  }, [filteredHistory]);

  const activeJobByPrKey = useMemo(() => {
    const map = new Map();
    for (const job of reviewJobs) {
      if (job.status === 'queued' || job.status === 'processing') {
        map.set(`${job.repository.toLowerCase()}#${job.prNumber}`, job);
      }
    }
    return map;
  }, [reviewJobs]);

  if (view === 'active' && syncingGitHubPulls && pullRequests.length === 0) {
    return <PullRequestsLoadingScene />;
  }

  if (view === 'history' && workspaceHydrating && reviewHistory.length === 0) {
    return <HistoryLoadingScene />;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const groupedByRepo = useMemo(() => {
    const groups = new Map();
    for (const pr of paginated) {
      const key = pr.repoFullName || pr.repoName || 'Other';
      if (!groups.has(key)) {
        groups.set(key, { repoKey: key, repoLabel: pr.repoFullName || pr.repoName, items: [] });
      }
      groups.get(key).items.push(pr);
    }
    return Array.from(groups.values());
  }, [paginated]);
  const totalHistoryPages = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PAGE_SIZE));
  const paginatedHistory = filteredHistory.slice(
    (historyPage - 1) * HISTORY_PAGE_SIZE,
    historyPage * HISTORY_PAGE_SIZE,
  );

  const selectedGitHubPrs = pullRequests.filter(
    (p) => selectedIds[p.id] && p.repoFullName.includes('/'),
  );
  const pendingGitHubPrs = pullRequests.filter(
    (p) => p.reviewStatus === 'needs_review' && p.qualityScore === 0 && p.repoFullName.includes('/'),
  );
  const hasActiveQueue = reviewJobs.some(
    (j) => j.status === 'processing' || j.status === 'queued',
  );

  const toggleSelected = (prId) => {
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

  const handleRereview = async (prId) => {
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

  const tabs = [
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
        visual={view === 'history' ? 'cleanShield' : 'heroArchitecture'}
        alt={
          view === 'history'
            ? 'Historical pull request audit trail'
            : 'Pull request inspection layers'
        }
        eyebrow={view === 'history' ? 'Audit Ledger' : 'Pull Request Reviews'}
        title={view === 'history' ? 'Review History' : 'Pull Requests'}
        description={
          view === 'history'
            ? 'Complete timeline of past AI and human pull request inspections with quality score progression.'
            : 'Read-only AI code review, deterministic AST outage checks, and max-2 concurrent batch queue.'
        }
        actions={
          view === 'active' ? (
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
                className="btn btn-outline border-base-300 bg-base-100 btn-sm text-xs font-semibold gap-1.5 whitespace-nowrap"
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
                className="btn btn-outline border-base-300 bg-base-100 btn-sm text-xs font-semibold gap-1.5 whitespace-nowrap"
              >
                <GitCompare className="w-3.5 h-3.5" />
                Compare Diff
              </button>
              <button
                type="button"
                onClick={onOpenNewReview}
                className="btn btn-primary btn-sm text-xs font-semibold gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New PR Review
              </button>
            </>
          ) : (
            <select
              aria-label="Review history date range"
              value={historyDateWindow}
              onChange={(e) => {
                setHistoryDateWindow(e.target.value);
                setHistoryPage(1);
              }}
              className="select select-bordered select-sm bg-base-100 text-xs font-semibold"
            >
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
            </select>
          )
        }
        meta={
          view === 'active' && lastPrSyncAt && !syncingGitHubPulls ? (
            <span>Auto-synced {formatRelativeTime(lastPrSyncAt)}</span>
          ) : undefined
        }
      />

      {/* Top View Switcher: Active Pull Requests vs Review History */}
      <div
        role="tablist"
        aria-label="Pull request workspace views"
        className="tabs tabs-border border-b border-base-300 overflow-x-auto flex-nowrap"
      >
        <button
          type="button"
          role="tab"
          aria-selected={view === 'active'}
          onClick={() => setView('active')}
          className={`tab font-semibold gap-2 whitespace-nowrap shrink-0 ${
            view === 'active' ? 'tab-active text-primary' : 'text-base-content/65 hover:text-base-content'
          }`}
        >
          <GitPullRequest className="w-4 h-4" />
          Active Pull Requests ({pullRequests.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'history'}
          onClick={() => setView('history')}
          className={`tab font-semibold gap-2 whitespace-nowrap shrink-0 ${
            view === 'history' ? 'tab-active text-primary' : 'text-base-content/65 hover:text-base-content'
          }`}
        >
          <History className="w-4 h-4" />
          Review History ({reviewHistory.length})
        </button>
      </div>

      {view === 'active' ? (
        <>
          {hasActiveQueue && <ReviewQueuePanel compact />}

          {/* Filter Tabs with Framer Motion Sliding Underline */}
          <div
            role="tablist"
            aria-label="Pull request status filters"
            className="flex items-center gap-6 border-b border-base-300 overflow-x-auto"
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
                      ? 'text-primary'
                      : 'text-base-content/65 hover:text-base-content'
                  }`}
                >
                  {t.label} ({t.count})
                  {active && (
                    <motion.span
                      layoutId="pr-list-active-tab"
                      transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-primary rounded-full"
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
              className="select select-bordered select-sm h-10 bg-base-100 text-sm"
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
              className="select select-bordered select-sm h-10 bg-base-100 text-sm"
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
              onChange={(e) => setSortBy(e.target.value)}
              className="select select-bordered select-sm h-10 bg-base-100 text-sm"
            >
              <option value="newest">Sort: Most Recent</option>
              <option value="score_asc">Sort: Lowest Score First</option>
              <option value="score_desc">Sort: Highest Score First</option>
            </select>
          </div>

          {(selectedGitHubPrs.length > 0 || pendingGitHubPrs.length > 0) && (
            <div className="bg-base-100 border border-base-300 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs">
              <span className="text-base-content/75">
                {selectedGitHubPrs.length > 0 ? (
                  <>
                    <strong className="text-base-content">{selectedGitHubPrs.length}</strong> PR(s) selected · queue runs max 2 at a time
                  </>
                ) : (
                  <>
                    <strong className="text-base-content">{pendingGitHubPrs.length}</strong> pending GitHub PR(s) ready for queued review
                  </>
                )}
              </span>
              <div className="flex items-center gap-2">
                {selectedGitHubPrs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds({})}
                    className="btn btn-ghost btn-xs"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  disabled={batchRunning}
                  onClick={() => void handleBatchQueueSelected()}
                  className="btn btn-primary btn-xs gap-1.5"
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
                  className="btn btn-primary btn-sm"
                >
                  Reset Filters
                </button>
              }
            />
          ) : (
            <div className="space-y-6">
              {groupedByRepo.map((group) => (
                <section key={group.repoKey} className="space-y-3">
                  {/* Repository Section Header */}
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-base-300">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <FolderGit2 className="w-4 h-4" />
                      </span>
                      <h2 className="font-mono text-sm font-bold text-base-content truncate">
                        {group.repoLabel}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-base-200 border border-base-300 text-base-content/70 tabular-nums shrink-0">
                        {group.items.length} PR{group.items.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>

                  {/* 3-Column Card Grid for this Repository */}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {group.items.map((pr) => {
                const activeJob = activeJobByPrKey.get(
                  `${(pr.repoFullName || pr.repoName).toLowerCase()}#${pr.prNumber}`,
                );
                const isBusy = Boolean(rerunningIds[pr.id]) || Boolean(activeJob);
                const canSelect = pr.repoFullName.includes('/');
                const isChecked = Boolean(selectedIds[pr.id]);
                const isPending = pr.reviewStatus === 'needs_review' && pr.qualityScore === 0;

                return (
                  <article
                    key={pr.id}
                    className={`group bg-base-100 border rounded-2xl p-4 flex flex-col justify-between gap-4 transition-all duration-200 hover:shadow-md hover:border-primary/40 ${
                      isChecked ? 'border-primary ring-2 ring-primary/15' : 'border-base-300'
                    }`}
                  >
                    {/* Card Top: Repo Name + Score */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {canSelect && (
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelected(pr.id)}
                              aria-label={`Select PR #${pr.prNumber} for batch queue`}
                              className="checkbox checkbox-primary checkbox-xs shrink-0"
                            />
                          )}
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-base-200 border border-base-300/80 text-[11px] font-mono font-semibold text-base-content/80 truncate">
                            <FolderGit2 className="w-3 h-3 text-primary shrink-0" />
                            <span className="truncate">{pr.repoName}</span>
                          </span>
                        </div>

                        {isPending ? (
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-bold font-mono tabular-nums border border-base-300 bg-base-200 text-base-content/45 shrink-0">
                            —
                          </span>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold font-mono tabular-nums border shrink-0 ${scoreColorClasses(
                              pr.qualityScore,
                            )}`}
                          >
                            {pr.qualityScore}/100
                          </span>
                        )}
                      </div>

                      {/* PR Title & Number */}
                      <button
                        type="button"
                        onClick={() => navigate('pr-detail', pr.id)}
                        className="text-left block w-full space-y-1 focus:outline-none"
                      >
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-primary">
                            <GitPullRequest className="w-3.5 h-3.5 shrink-0" />
                            #{pr.prNumber}
                          </span>
                          {activeJob && (
                            <span className="badge badge-soft badge-primary badge-xs font-medium">
                              {activeJob.status === 'queued'
                                ? `Queued #${activeJob.queuePosition ?? ''}`
                                : activeJob.stage.replace('_', ' ')}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-base-content group-hover:text-primary transition-colors line-clamp-2 leading-snug">
                          {pr.title}
                        </h3>
                      </button>

                      {/* PR By (Author) & Branch Info */}
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <span className="w-5 h-5 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center shrink-0">
                              {pr.authorInitials}
                            </span>
                            <span className="text-base-content/55 shrink-0">PR by</span>
                            <span className="font-semibold text-base-content truncate">
                              {pr.authorName}
                            </span>
                          </span>
                          <span className="text-[11px] text-base-content/50 tabular-nums shrink-0">
                            {formatRelativeTime(pr.updatedAt)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-base-content/60">
                          <span className="inline-flex items-center gap-1 font-mono truncate min-w-0">
                            <GitBranch className="w-3 h-3 text-base-content/40 shrink-0" />
                            <span className="truncate">
                              {pr.sourceBranch} → {pr.targetBranch}
                            </span>
                          </span>
                          {(pr.additions > 0 || pr.deletions > 0) && (
                            <span className="font-mono tabular-nums shrink-0">
                              <span className="text-success font-semibold">+{pr.additions}</span>{' '}
                              <span className="text-error font-semibold">-{pr.deletions}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Card Footer: Status + Actions */}
                    <div className="pt-3 border-t border-base-200 flex items-center justify-between gap-2">
                      <PrStatusLabel status={pr.reviewStatus} outcome={pr.outcome} />

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isPending && (
                          <button
                            type="button"
                            onClick={() => void handleRereview(pr.id)}
                            disabled={isBusy}
                            title="Re-run review"
                            aria-label={`Re-run review for PR #${pr.prNumber}`}
                            className="btn btn-ghost btn-xs btn-square border border-base-300 bg-base-100 text-base-content/65 hover:text-base-content"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        {isSafeHttpUrl(pr.githubUrl) && (
                          <a
                            href={pr.githubUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            title="Open on GitHub"
                            aria-label={`Open PR #${pr.prNumber} on GitHub`}
                            className="btn btn-ghost btn-xs btn-square border border-base-300 bg-base-100 text-base-content/60 hover:text-base-content"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {isPending ? (
                          <button
                            type="button"
                            onClick={() => void handleRereview(pr.id)}
                            disabled={isBusy}
                            aria-label={`Analyze PR #${pr.prNumber}`}
                            className="btn btn-primary btn-xs h-7 px-2.5 gap-1 whitespace-nowrap rounded-lg"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Play className="w-3 h-3" />
                            )}
                            {activeJob?.status === 'queued'
                              ? 'Queued'
                              : isBusy
                                ? 'Analyzing'
                                : 'Analyze'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => navigate('pr-detail', pr.id)}
                            className="btn btn-primary btn-xs h-7 px-2.5 whitespace-nowrap rounded-lg"
                          >
                            View PR
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
                  </div>
                </section>
              ))}
            </div>
          )}

          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      ) : (
        /* Review History View */
        <div className="space-y-5">
          {/* 4 Summary Tiles with GSAP Count-Up */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MotionCard index={0} className="bg-base-100 border border-base-300 hover:border-primary/40 transition-colors rounded-2xl p-4">
              <p className="text-xs font-medium text-base-content/60">Total Reviews</p>
              <p className="text-2xl font-bold text-base-content mt-1">
                <AnimatedMetricValue value={historyStats.count} />
              </p>
            </MotionCard>
            <MotionCard index={1} className="bg-base-100 border border-base-300 hover:border-primary/40 transition-colors rounded-2xl p-4">
              <p className="text-xs font-medium text-base-content/60">Avg. Score</p>
              <p className="text-2xl font-bold text-primary mt-1 tabular-nums">
                <AnimatedMetricValue value={historyStats.avgScore} />
                <span className="text-sm font-medium text-base-content/45"> / 100</span>
              </p>
            </MotionCard>
            <MotionCard index={2} className="bg-base-100 border border-base-300 hover:border-primary/40 transition-colors rounded-2xl p-4">
              <p className="text-xs font-medium text-base-content/60">Issues Found</p>
              <p className="text-2xl font-bold text-error mt-1">
                <AnimatedMetricValue value={historyStats.totalIssues} />
              </p>
            </MotionCard>
            <MotionCard index={3} className="bg-base-100 border border-base-300 hover:border-primary/40 transition-colors rounded-2xl p-4">
              <p className="text-xs font-medium text-base-content/60">Improved PRs</p>
              <p className="text-2xl font-bold text-base-content mt-1">
                <AnimatedMetricValue value={historyStats.improvedCount} />
              </p>
            </MotionCard>
          </div>

          {/* History Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter history by repository"
              value={historyRepoFilter}
              onChange={(e) => {
                setHistoryRepoFilter(e.target.value);
                setHistoryPage(1);
              }}
              className="select select-bordered select-sm h-10 bg-base-100 text-sm"
            >
              <option value="all">All Repositories</option>
              {repositories.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter history by outcome"
              value={historyOutcomeFilter}
              onChange={(e) => {
                setHistoryOutcomeFilter(e.target.value);
                setHistoryPage(1);
              }}
              className="select select-bordered select-sm h-10 bg-base-100 text-sm"
            >
              <option value="all">All Outcomes</option>
              <option value="approved">Approved</option>
              <option value="changes_requested">Changes Requested</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </select>

            <select
              aria-label="Filter history by minimum quality score"
              value={historyMinScore}
              onChange={(e) => {
                setHistoryMinScore(Number(e.target.value));
                setHistoryPage(1);
              }}
              className="select select-bordered select-sm h-10 bg-base-100 text-sm"
            >
              <option value={0}>Any Quality Score</option>
              <option value={80}>Score 80+</option>
              <option value={90}>Score 90+</option>
            </select>
          </div>

          {/* History Table */}
          {paginatedHistory.length === 0 ? (
            <EmptyState
              title="No historical reviews match"
              description="Try expanding the date range or lowering the minimum quality score filter."
            />
          ) : (
            <div className="bg-base-100 border border-base-300 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="table table-sm w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-base-300 bg-base-200/70 text-xs font-semibold text-base-content/70">
                      <th className="py-3 px-4">PR</th>
                      <th className="py-3 px-4">Title</th>
                      <th className="py-3 px-4">Repository</th>
                      <th className="py-3 px-4 text-center">Score</th>
                      <th className="py-3 px-4">Outcome</th>
                      <th className="py-3 px-4">Reviewer</th>
                      <th className="py-3 px-4 text-right">Duration</th>
                      <th className="py-3 px-4 text-right">Reviewed At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-base-200 text-sm">
                    {paginatedHistory.map((row) => (
                      <tr
                        key={row.id}
                        className="hover:bg-base-200/50 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono font-semibold text-base-content tabular-nums whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => navigate('pr-detail', row.prId)}
                            className="inline-flex items-center gap-1 hover:text-primary"
                          >
                            #{row.prNumber}
                            <ExternalLink className="w-3 h-3 text-base-content/45" />
                          </button>
                        </td>
                        <td className="py-3 px-4 font-medium text-base-content max-w-xs truncate">
                          {row.prTitle}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-base-content/70 whitespace-nowrap">
                          {row.repoName}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums border ${scoreColorClasses(
                              row.qualityScore,
                            )}`}
                          >
                            {row.qualityScore}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <PrStatusLabel status="ai_reviewed" outcome={row.outcome} />
                        </td>
                        <td className="py-3 px-4 text-xs text-base-content/75 whitespace-nowrap">
                          {row.reviewerName}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-base-content/70 tabular-nums whitespace-nowrap">
                          {formatDuration(row.reviewDurationSec)}
                        </td>
                        <td className="py-3 px-4 text-right text-xs text-base-content/55 tabular-nums whitespace-nowrap">
                          {formatRelativeTime(row.reviewedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <Pagination
            page={historyPage}
            totalPages={totalHistoryPages}
            onPageChange={setHistoryPage}
          />
        </div>
      )}

      <BranchCompareModal open={compareOpen} onClose={() => setCompareOpen(false)} />
    </div>
  );
};
