import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Github,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  getBranchHealthKey,
  getHealthGrade,
  groupPullRequestsByRepo,
  healthGradeMeta,
} from '../shared/reviewMemory.js';
import { DashboardLoadingScene, InlineSyncNotice } from '../components/common/LoadingScenes.jsx';
import { SetupChecklist } from '../components/common/SetupChecklist.jsx';
import {
  AnimatedMetricValue,
  GsapParallaxLayer,
  MotionCard,
} from '../components/common/MotionPrimitives.jsx';
import { ReviewQueuePanel } from '../components/review/ReviewQueueScene.jsx';
import { ArtSurface } from '../components/common/VisualAssets.jsx';
import { PrStatusLabel, SearchInput, SeverityBadge } from '../components/common/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { formatDuration, formatRelativeTime, scoreColorClasses } from '../utils/formatters.js';

function parseQuickAnalyzeTarget(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const prUrlMatch = trimmed.match(/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)/i);
  if (prUrlMatch) {
    return { repoInput: prUrlMatch[1], prNumber: Number(prUrlMatch[2]) };
  }
  const repoUrlMatch = trimmed.match(/github\.com\/([^/\s]+\/[^/\s]+)/i);
  if (repoUrlMatch) {
    return { repoInput: repoUrlMatch[1].replace(/\.git$/, '') };
  }
  const hashMatch = trimmed.match(/^([^/\s]+\/[^/\s#]+)#(\d+)$/);
  if (hashMatch) {
    return { repoInput: hashMatch[1], prNumber: Number(hashMatch[2]) };
  }
  if (/^[^/\s]+\/[^/\s]+$/.test(trimmed)) {
    return { repoInput: trimmed.replace(/\.git$/, '') };
  }
  return null;
}

export const DashboardPage = ({ onOpenNewReview }) => {
  const {
    pullRequests,
    findings,
    repositories,
    reviewHistory,
    branchHealthMap,
    getRepoAudit,
    openRepoAudit,
    learnedRules,
    currentUserName,
    aiHealth,
    githubStatus,
    syncingGitHubPulls,
    lastPrSyncAt,
    reviewJobs,
    queueMetrics,
    setQueueDrawerOpen,
    connectGitHubOAuth,
    syncOpenGitHubPulls,
    analyzeGitHubTarget,
    enqueueBatchGitHubReviews,
    navigate,
  } = useApp();

  const [range, setRange] = useState('30d');
  const [prSearch, setPrSearch] = useState('');
  const [repoFilter, setRepoFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [collapsedRepos, setCollapsedRepos] = useState({});
  const [analyzingPrIds, setAnalyzingPrIds] = useState({});
  const [quickInput, setQuickInput] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [quickError, setQuickError] = useState(null);
  const [batchQueuing, setBatchQueuing] = useState(false);

  const firstName = useMemo(() => {
    const raw = (currentUserName || 'Engineer').trim();
    return raw.split(/\s+/)[0] || 'Engineer';
  }, [currentUserName]);

  const filteredHistory = useMemo(() => {
    const cutoffDays = range === '7d' ? 7 : range === '90d' ? 90 : 30;
    const cutoffMs = Date.now() - cutoffDays * 24 * 3600 * 1000;
    return reviewHistory.filter((item) => new Date(item.reviewedAt).getTime() >= cutoffMs);
  }, [reviewHistory, range]);

  const stats = useMemo(() => {
    const totalReviews = filteredHistory.length;
    const openFindings = findings.filter((f) => f.status === 'open');
    const reviewedPrs = pullRequests.filter(
      (pr) => !(pr.reviewStatus === 'needs_review' && pr.qualityScore === 0),
    );
    const avgScore =
      reviewedPrs.length > 0
        ? Math.round(reviewedPrs.reduce((acc, pr) => acc + pr.qualityScore, 0) / reviewedPrs.length)
        : 0;
    const avgDuration =
      reviewedPrs.length > 0
        ? Math.round(
            reviewedPrs.reduce((acc, pr) => acc + pr.reviewDurationSec, 0) / reviewedPrs.length,
          )
        : 0;

    const criticalCount = openFindings.filter((f) => f.severity === 'critical').length;
    const highCount = openFindings.filter((f) => f.severity === 'high').length;
    const medCount = openFindings.filter((f) => f.severity === 'medium').length;
    const lowCount = openFindings.filter((f) => f.severity === 'low').length;
    const infoCount = openFindings.filter((f) => f.severity === 'informational').length;
    const activeLearnedCount = learnedRules.filter((r) => r.enabled).length;

    return {
      totalReviews,
      reviewedPrCount: reviewedPrs.length,
      totalOpenFindings: openFindings.length,
      avgScore,
      avgDuration,
      criticalCount,
      highCount,
      highCritCount: criticalCount + highCount,
      medCount,
      lowCount,
      infoCount,
      activeLearnedCount,
    };
  }, [filteredHistory.length, findings, pullRequests, learnedRules]);

  const trendData = useMemo(() => {
    return [...filteredHistory]
      .reverse()
      .map((item) => ({
        date: new Date(item.reviewedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        label: `${item.repoName} #${item.prNumber}`,
        score: item.qualityScore,
      }));
  }, [filteredHistory]);

  const severityChartData = useMemo(
    () => [
      { name: 'Critical', value: stats.criticalCount, color: '#EF4444' },
      { name: 'High', value: stats.highCount, color: '#F97316' },
      { name: 'Medium', value: stats.medCount, color: '#FACC15' },
      { name: 'Low', value: stats.lowCount, color: '#3B82F6' },
      { name: 'Info', value: stats.infoCount, color: '#CBD5E1' },
    ],
    [stats.criticalCount, stats.highCount, stats.medCount, stats.lowCount, stats.infoCount],
  );

  const heroDiffSpecimen = useMemo(() => {
    const withDiff = findings.find((f) => f.suggestedFixBefore && f.suggestedFixAfter);
    if (withDiff) {
      return {
        filePath: `${withDiff.filePath}:${withDiff.lineNumber}`,
        before: withDiff.suggestedFixBefore.split('\n')[0],
        after: withDiff.suggestedFixAfter.split('\n')[0],
        badge: withDiff.title,
      };
    }
    return {
      filePath: 'src/api/client.ts:43',
      before: 'const res = await fetch(url);',
      after: 'const res = await fetch(url, { signal: AbortSignal.timeout(5000) });',
      badge: 'AI Review · Fault Tolerance',
    };
  }, [findings]);

  const criticalAndHighFindings = useMemo(
    () =>
      findings
        .filter((f) => f.status === 'open' && (f.severity === 'critical' || f.severity === 'high'))
        .slice(0, 4),
    [findings],
  );

  const filteredPullRequests = useMemo(() => {
    const q = prSearch.trim().toLowerCase();
    return pullRequests.filter((pr) => {
      const repoLabel = (pr.repoFullName || pr.repoName).toLowerCase();
      const matchesRepo = repoFilter === 'all' || repoLabel === repoFilter;
      const isPending = pr.reviewStatus === 'needs_review' && pr.qualityScore === 0;
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'pending' && isPending) ||
        (statusFilter === 'reviewed' && !isPending && pr.outcome === 'open') ||
        (statusFilter === 'approved' && pr.outcome === 'approved') ||
        (statusFilter === 'changes_requested' && pr.outcome === 'changes_requested');
      const matchesSearch =
        !q ||
        pr.title.toLowerCase().includes(q) ||
        pr.authorName.toLowerCase().includes(q) ||
        repoLabel.includes(q) ||
        pr.sourceBranch.toLowerCase().includes(q) ||
        pr.targetBranch.toLowerCase().includes(q) ||
        `#${pr.prNumber}`.includes(q);
      return matchesRepo && matchesStatus && matchesSearch;
    });
  }, [pullRequests, prSearch, repoFilter, statusFilter]);

  const repoGroups = useMemo(
    () => groupPullRequestsByRepo(filteredPullRequests, repositories, branchHealthMap),
    [filteredPullRequests, repositories, branchHealthMap],
  );

  const pendingGitHubPrs = useMemo(
    () =>
      pullRequests.filter(
        (pr) =>
          pr.reviewStatus === 'needs_review' &&
          pr.qualityScore === 0 &&
          pr.repoFullName.includes('/'),
      ),
    [pullRequests],
  );

  const repoFilterOptions = useMemo(() => {
    const names = new Set();
    for (const pr of pullRequests) {
      names.add(pr.repoFullName || pr.repoName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [pullRequests]);

  const activeJobByPrKey = useMemo(() => {
    const map = new Map();
    for (const job of reviewJobs) {
      if (job.status === 'queued' || job.status === 'processing') {
        map.set(`${job.repository.toLowerCase()}#${job.prNumber}`, job);
      }
    }
    return map;
  }, [reviewJobs]);

  if (syncingGitHubPulls && pullRequests.length === 0) {
    return <DashboardLoadingScene />;
  }

  const hasChartPieData = stats.totalOpenFindings > 0;
  const hasRealGitHubRepos = repositories.some((r) => r.fullName.includes('/'));
  const showQueuePanel =
    reviewJobs.length > 0 ||
    queueMetrics.activeWorkers > 0 ||
    queueMetrics.queuedCount > 0;

  const toggleGroup = (repoKey) => {
    setCollapsedRepos((prev) => ({ ...prev, [repoKey]: !prev[repoKey] }));
  };

  const handleQuickAnalyze = async (e) => {
    e.preventDefault();
    const parsed = parseQuickAnalyzeTarget(quickInput);
    if (!parsed) {
      setQuickError('Enter a GitHub PR URL (https://github.com/owner/repo/pull/42) or owner/repo.');
      return;
    }
    setQuickError(null);
    setQuickSubmitting(true);
    const res = await analyzeGitHubTarget({
      repoInput: parsed.repoInput,
      prNumber: parsed.prNumber,
      priority: 'high',
    });
    setQuickSubmitting(false);
    if (res.ok && res.auditKey) {
      setQuickInput('');
      openRepoAudit(res.auditKey);
    } else if (res.ok && res.prId) {
      setQuickInput('');
      navigate('pr-detail', res.prId);
    } else if (!res.ok) {
      setQuickError(res.error || 'Unable to analyze that GitHub target.');
    }
  };

  const handleAnalyzePendingPr = async (prId, repoFullName, prNumber) => {
    setAnalyzingPrIds((prev) => ({ ...prev, [prId]: true }));
    const res = await analyzeGitHubTarget({ repoInput: repoFullName, prNumber });
    setAnalyzingPrIds((prev) => {
      const next = { ...prev };
      delete next[prId];
      return next;
    });
    if (res.ok && res.prId) {
      navigate('pr-detail', res.prId);
    }
  };

  const handleQueueAllPending = async () => {
    if (pendingGitHubPrs.length === 0) return;
    setBatchQueuing(true);
    await enqueueBatchGitHubReviews(
      pendingGitHubPrs.map((pr) => ({
        repoInput: pr.repoFullName,
        prNumber: pr.prNumber,
      })),
    );
    setBatchQueuing(false);
  };

  return (
    <div className="space-y-6">
      {/* Welcome Hero Section with subtle studio architectural depth */}
      <section className="relative rounded-2xl bg-base-100 border border-base-300 p-6 lg:p-7 overflow-hidden shadow-xs">
        <div
          aria-hidden="true"
          className="pointer-events-none hidden lg:block absolute inset-y-0 right-0 w-[44%] opacity-25"
        >
          <ArtSurface
            visual="heroArchitecture"
            alt=""
            parallax={8}
            className="w-full h-full"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-base-100 via-base-100/75 to-transparent" />
        </div>
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div>
              <p className="text-sm font-medium text-base-content/65">
                Welcome back, {firstName}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-base-content mt-1 leading-tight">
                Review, analyze, and improve your code with AI.
              </h1>
              <p className="text-sm text-base-content/65 mt-2 max-w-xl leading-relaxed">
                Get instant, read-only suggestions on reliability, security, scalability, and modularity across your repositories — never auto-merging or modifying branches.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenNewReview}
                className="btn btn-primary btn-sm h-10 px-4 gap-2 rounded-xl whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Review Pull Request
              </button>
              {!githubStatus.connected ? (
                <button
                  type="button"
                  onClick={() => void connectGitHubOAuth()}
                  className="btn btn-outline btn-sm h-10 px-4 gap-2 border-base-300 rounded-xl whitespace-nowrap"
                >
                  <Github className="w-4 h-4" />
                  Connect GitHub
                </button>
              ) : (
                hasRealGitHubRepos && (
                  <>
                    <button
                      type="button"
                      disabled={syncingGitHubPulls}
                      onClick={() => void syncOpenGitHubPulls()}
                      className="btn btn-outline btn-sm h-10 px-4 gap-2 border-base-300 rounded-xl whitespace-nowrap"
                    >
                      {syncingGitHubPulls ? (
                        <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      ) : (
                        <RefreshCw className="w-4 h-4 text-base-content/70" />
                      )}
                      {syncingGitHubPulls ? 'Syncing PRs...' : 'Sync GitHub PRs'}
                    </button>
                    {lastPrSyncAt && (
                      <span className="text-xs text-base-content/60 whitespace-nowrap">
                        Auto-synced {formatRelativeTime(lastPrSyncAt)}
                      </span>
                    )}
                  </>
                )
              )}
            </div>

            {/* Inline Quick Analyze PR URL Bar */}
            <form onSubmit={handleQuickAnalyze} className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-xl">
              <label className="input input-bordered input-sm h-9 bg-base-200/70 border-base-300 flex items-center gap-2 flex-1">
                <GitPullRequest className="w-3.5 h-3.5 text-base-content/45 shrink-0 pointer-events-none" />
                <input
                  type="text"
                  value={quickInput}
                  onChange={(e) => {
                    setQuickInput(e.target.value);
                    if (quickError) setQuickError(null);
                  }}
                  placeholder="Paste GitHub PR URL or owner/repo to queue review..."
                  aria-label="Quick analyze GitHub PR URL or repository"
                  className="grow text-xs text-base-content placeholder:text-base-content/45"
                />
              </label>
              <button
                type="submit"
                disabled={quickSubmitting}
                className="btn btn-sm h-9 px-3.5 bg-base-200 hover:bg-base-300 border-base-300 text-base-content whitespace-nowrap"
              >
                {quickSubmitting ? 'Queuing...' : 'Quick Analyze'}
              </button>
            </form>
            {quickError && (
              <p className="text-xs text-error font-medium">{quickError}</p>
            )}
          </div>

          {/* Right: Clean Floating Code Diff Specimen Card with subtle GSAP parallax */}
          <GsapParallaxLayer speed={6} className="lg:col-span-5">
            <div className="relative bg-base-100/95 backdrop-blur-xs border border-base-300 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-base-300 flex items-center justify-between gap-2 bg-base-200/70">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-error/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-warning/80" />
                  <span className="w-2.5 h-2.5 rounded-full bg-success/80" />
                </div>
                <span className="font-mono text-[11px] text-base-content/60 truncate">
                  {heroDiffSpecimen.filePath}
                </span>
              </div>

              <div className="p-3.5 font-mono text-[11.5px] leading-6 space-y-1 bg-base-100">
                <div className="text-base-content/45 flex gap-3 px-2">
                  <span className="select-none w-4 text-right tabular-nums">41</span>
                  <span className="truncate">export async function fetchData(url: string) {'{'}</span>
                </div>
                <div className="bg-error/10 text-error rounded px-2 py-0.5 flex gap-3">
                  <span className="select-none w-4 text-right font-bold">-</span>
                  <span className="truncate">{heroDiffSpecimen.before}</span>
                </div>
                <div className="bg-success/10 text-success rounded px-2 py-0.5 flex gap-3">
                  <span className="select-none w-4 text-right font-bold">+</span>
                  <span className="truncate">{heroDiffSpecimen.after}</span>
                </div>
                <div className="text-base-content/45 flex gap-3 px-2">
                  <span className="select-none w-4 text-right tabular-nums">44</span>
                  <span>{'}'}</span>
                </div>
              </div>

              <div className="px-4 py-2.5 border-t border-base-300 bg-base-200/60 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-base-content truncate">
                  <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
                  AI Review
                </span>
                <span className="text-[11px] text-base-content/60 truncate">
                  {heroDiffSpecimen.badge}
                </span>
              </div>
            </div>
          </GsapParallaxLayer>
        </div>
      </section>

      {/* First-Run Setup Checklist (auto-hides once complete or dismissed) */}
      <SetupChecklist
        aiConfigured={Boolean(aiHealth?.configured)}
        githubConnected={Boolean(githubStatus?.connected)}
        hasReviews={reviewHistory.length > 0}
        onOpenSettings={() => navigate('settings')}
        onConnectGitHub={() => void connectGitHubOAuth()}
        onOpenNewReview={onOpenNewReview}
      />

      {/* 4 KPI Cards Row (GSAP Count-Up + Framer Motion Stagger) */}
      <section aria-label="Key quality metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MotionCard index={0} className="bg-base-100 border border-base-300 hover:border-base-content/25 transition-colors rounded-2xl p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-base-200 text-base-content/80 flex items-center justify-center shrink-0">
            <Code2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-base-content/60">Reviewed PRs</p>
            <div className="flex items-baseline gap-2 mt-1">
              <AnimatedMetricValue
                value={stats.totalReviews}
                className="text-2xl font-bold text-base-content"
              />
              <span className="text-xs text-base-content/60 tabular-nums">
                · {repositories.length} repos
              </span>
            </div>
          </div>
        </MotionCard>

        <MotionCard index={1} className="bg-base-100 border border-base-300 hover:border-base-content/25 transition-colors rounded-2xl p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-error/10 text-error flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-base-content/60">Open Issues</p>
            <div className="flex items-baseline gap-2 mt-1">
              <AnimatedMetricValue
                value={stats.totalOpenFindings}
                className="text-2xl font-bold text-base-content"
              />
              <span
                className={`text-xs font-semibold tabular-nums ${
                  stats.highCritCount > 0 ? 'text-error' : 'text-success'
                }`}
              >
                · {stats.highCritCount > 0 ? `${stats.highCritCount} high/crit` : '0 critical'}
              </span>
            </div>
          </div>
        </MotionCard>

        <MotionCard index={2} className="bg-base-100 border border-base-300 hover:border-base-content/25 transition-colors rounded-2xl p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-success/10 text-success flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-base-content/60">Avg. Quality Score</p>
            <div className="flex items-baseline gap-1.5 mt-1">
              {stats.reviewedPrCount > 0 ? (
                <AnimatedMetricValue
                  value={stats.avgScore}
                  className="text-2xl font-bold text-base-content"
                />
              ) : (
                <span className="text-2xl font-bold text-base-content tabular-nums">—</span>
              )}
              {stats.reviewedPrCount > 0 && (
                <span className="text-xs font-medium text-base-content/45">/100</span>
              )}
              {stats.activeLearnedCount > 0 && (
                <span className="text-xs font-medium text-success tabular-nums ml-1">
                  · +{stats.activeLearnedCount} rules
                </span>
              )}
            </div>
          </div>
        </MotionCard>

        <MotionCard index={3} className="bg-base-100 border border-base-300 hover:border-base-content/25 transition-colors rounded-2xl p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-base-200 text-base-content/80 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-base-content/60">Avg. Review Time</p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-bold text-base-content tabular-nums">
                {stats.reviewedPrCount > 0 ? formatDuration(stats.avgDuration) : '—'}
              </span>
              <button
                type="button"
                onClick={() => setQueueDrawerOpen(true)}
                className="text-xs font-semibold text-primary hover:underline tabular-nums"
              >
                {queueMetrics.activeWorkers}/{queueMetrics.maxConcurrency} active
              </button>
            </div>
          </div>
        </MotionCard>
      </section>

      {/* Live 2-Slot Review Queue Scene when active or recent jobs exist */}
      {showQueuePanel && <ReviewQueuePanel compact />}

      {/* Main Split Grid: Pull Requests by Repository (Left 7 cols) + Trend & Severity (Right 5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Pull Requests by Repository (7 cols) */}
        <div
          aria-label="Pull request reviews grouped by repository"
          className="lg:col-span-7 bg-base-100 border border-base-300 rounded-2xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-base-300 space-y-3">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-base font-bold text-base-content">
                  Pull Requests by Repository
                </h2>
                <p className="text-xs text-base-content/60 mt-0.5">
                  Track every developer&apos;s pull request with branch targets and AI review status
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                {syncingGitHubPulls && (
                  <InlineSyncNotice label="Syncing PRs..." icon="pr" />
                )}
                {pendingGitHubPrs.length > 0 && (
                  <button
                    type="button"
                    disabled={batchQueuing}
                    onClick={() => void handleQueueAllPending()}
                    className="btn btn-primary btn-xs h-8 px-3 gap-1.5 whitespace-nowrap"
                  >
                    {batchQueuing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Layers className="w-3.5 h-3.5" />
                    )}
                    Queue Pending ({pendingGitHubPrs.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate('pull-requests')}
                  className="btn btn-ghost btn-xs h-8 px-2.5 gap-1 whitespace-nowrap"
                >
                  All PRs
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[180px]">
                <SearchInput
                  value={prSearch}
                  onChange={setPrSearch}
                  placeholder="Filter PR, developer, branch..."
                  ariaLabel="Filter pull requests by title, developer, or branch"
                />
              </div>
              <select
                aria-label="Filter by repository"
                value={repoFilter}
                onChange={(e) => setRepoFilter(e.target.value)}
                className="select select-bordered select-sm bg-base-100 border-base-300 text-xs font-medium text-base-content"
              >
                <option value="all">All Repositories</option>
                {repoFilterOptions.map((name) => (
                  <option key={name} value={name.toLowerCase()}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by PR review status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="select select-bordered select-sm bg-base-100 border-base-300 text-xs font-medium text-base-content"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending Review</option>
                <option value="reviewed">AI Reviewed</option>
                <option value="approved">Approved</option>
                <option value="changes_requested">Changes Requested</option>
              </select>
            </div>
          </div>

          {repoGroups.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-base-content">
                {pullRequests.length === 0
                  ? 'No pull requests loaded yet'
                  : 'No pull requests match your current filter'}
              </p>
              <p className="text-xs text-base-content/60 mt-1 max-w-md mx-auto">
                {pullRequests.length === 0
                  ? 'Connect GitHub or paste a GitHub PR URL in the hero above to start an AI code review.'
                  : 'Clear the search or repository filter to see all grouped pull requests.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-base-200">
              {repoGroups.map((group) => {
                const isCollapsed = Boolean(collapsedRepos[group.repoKey]);
                const repoGradeInfo = healthGradeMeta(group.repoHealthGrade);
                const prGradeInfo = healthGradeMeta(group.prHealthGrade);
                const repoAudit = getRepoAudit(group.repoFullName, group.defaultBranch);
                return (
                  <div key={group.repoKey}>
                    {/* Repository Group Header */}
                    <div className="px-4 sm:px-5 py-2.5 bg-base-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleGroup(group.repoKey)}
                        aria-expanded={!isCollapsed}
                        className="flex items-center gap-2 text-left min-w-0 group"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-base-content/45 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-base-content/60 shrink-0" />
                        )}
                        <FolderGit2 className="w-4 h-4 text-primary/75 shrink-0" />
                        <span className="font-mono text-xs font-bold text-base-content truncate group-hover:text-primary">
                          {group.repoFullName}
                        </span>
                        <span className="text-[11px] font-medium text-base-content/55 tabular-nums shrink-0 px-1.5 py-0.5 rounded-full bg-base-100 border border-base-300/70">
                          {group.pullRequests.length} PR{group.pullRequests.length === 1 ? '' : 's'}
                        </span>
                      </button>

                      <div className="flex items-center gap-2 flex-wrap pl-6 sm:pl-0">
                        {group.repoHealthScore !== null ? (
                          repoAudit ? (
                            <button
                              type="button"
                              onClick={() => openRepoAudit(repoAudit.auditKey)}
                              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full border hover:opacity-90 ${repoGradeInfo.badgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${repoGradeInfo.dotClass}`} />
                              Repo {group.repoHealthScore}/100
                            </button>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${repoGradeInfo.badgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${repoGradeInfo.dotClass}`} />
                              Repo {group.repoHealthScore}/100
                            </span>
                          )
                        ) : (
                          <span className="text-[11px] text-base-content/50 font-medium">
                            Repo unscanned
                          </span>
                        )}
                        {group.prAvgScore !== null && (
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${prGradeInfo.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${prGradeInfo.dotClass}`} />
                            PR Avg {group.prAvgScore}/100
                          </span>
                        )}
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="divide-y divide-base-200">
                        {group.pullRequests.map((pr) => {
                          const isPending = pr.reviewStatus === 'needs_review' && pr.qualityScore === 0;
                          const activeJob = activeJobByPrKey.get(
                            `${(pr.repoFullName || pr.repoName).toLowerCase()}#${pr.prNumber}`,
                          );
                          const isAnalyzing = Boolean(analyzingPrIds[pr.id]) || Boolean(activeJob);

                          return (
                            <div
                              key={pr.id}
                              className="px-4 sm:px-5 py-3.5 hover:bg-base-200/45 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => navigate('pr-detail', pr.id)}
                                    className="text-left inline-flex items-center gap-2 min-w-0 max-w-full group"
                                  >
                                    <span className="text-xs font-mono font-medium text-base-content/50 tabular-nums shrink-0">
                                      #{pr.prNumber}
                                    </span>
                                    <span className="text-sm font-semibold text-base-content group-hover:text-primary truncate">
                                      {pr.title}
                                    </span>
                                  </button>
                                  {activeJob && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-info/10 text-info shrink-0 whitespace-nowrap">
                                      {activeJob.status === 'queued'
                                        ? `Queued #${activeJob.queuePosition ?? ''}`
                                        : activeJob.stage.replace('_', ' ')}
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-base-content/60">
                                  <span className="inline-flex items-center gap-1.5 font-medium text-base-content/75">
                                    <span className="w-4 h-4 rounded-full bg-base-200 text-base-content/80 text-[9px] font-bold inline-flex items-center justify-center shrink-0">
                                      {pr.authorInitials}
                                    </span>
                                    <span className="truncate max-w-[140px]">{pr.authorName}</span>
                                  </span>
                                  <span aria-hidden="true" className="text-base-content/30">·</span>
                                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-base-content/65 max-w-[220px] truncate">
                                    <GitBranch className="w-3 h-3 text-base-content/40 shrink-0" />
                                    <span className="truncate">
                                      {pr.sourceBranch} → {pr.targetBranch}
                                    </span>
                                  </span>
                                  {(pr.additions > 0 || pr.deletions > 0) && (
                                    <>
                                      <span aria-hidden="true" className="text-base-content/30">·</span>
                                      <span className="font-mono text-[11px] tabular-nums shrink-0">
                                        <span className="text-success font-semibold">+{pr.additions}</span>{' '}
                                        <span className="text-error font-semibold">-{pr.deletions}</span>
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                                <PrStatusLabel status={pr.reviewStatus} outcome={pr.outcome} />
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`w-10 text-center py-0.5 rounded-md text-xs font-bold font-mono tabular-nums border ${
                                      isPending
                                        ? 'bg-base-200/80 text-base-content/45 border-base-300'
                                        : scoreColorClasses(pr.qualityScore)
                                    }`}
                                  >
                                    {isPending ? '—' : pr.qualityScore}
                                  </span>
                                  {isPending && pr.repoFullName.includes('/') ? (
                                    <button
                                      type="button"
                                      disabled={isAnalyzing}
                                      onClick={() =>
                                        void handleAnalyzePendingPr(pr.id, pr.repoFullName, pr.prNumber)
                                      }
                                      className="btn btn-primary btn-xs h-7 px-2.5 gap-1 whitespace-nowrap rounded-lg"
                                    >
                                      {isAnalyzing ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Play className="w-3 h-3" />
                                      )}
                                      {activeJob?.status === 'queued'
                                        ? 'Queued'
                                        : isAnalyzing
                                          ? 'Running'
                                          : 'Analyze'}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => navigate('pr-detail', pr.id)}
                                      className="btn btn-ghost btn-xs h-7 px-2.5 border border-base-300 bg-base-100 gap-1 whitespace-nowrap rounded-lg"
                                    >
                                      View
                                      <ArrowRight className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column (5 cols): Stacked Code Quality Trend + Issues by Severity */}
        <div className="lg:col-span-5 space-y-5">
          {/* Code Quality Trend */}
          <div className="bg-base-100 border border-base-300 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-base font-bold text-base-content">Code Quality Trend</h2>
                <p className="text-xs text-base-content/60 mt-0.5">
                  Deterministic 0–100 progression
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter dashboard date range"
                  value={range}
                  onChange={(e) => setRange(e.target.value)}
                  className="select select-bordered select-xs h-8 bg-base-100 border-base-300 text-xs font-medium text-base-content"
                >
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="90d">Last 90 Days</option>
                </select>
                {stats.reviewedPrCount > 0 && (
                  <span className="px-2.5 py-1 rounded-md bg-primary text-primary-content text-xs font-bold tabular-nums">
                    {stats.avgScore}
                  </span>
                )}
              </div>
            </div>

            {trendData.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center text-center px-4 border border-dashed border-base-300 rounded-xl bg-base-200/50">
                <p className="text-xs font-semibold text-base-content/80">No review history yet</p>
                <p className="text-[11px] text-base-content/55 mt-1">
                  Analyze a PR or branch to plot score history.
                </p>
              </div>
            ) : (
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData} margin={{ top: 8, right: 10, left: -22, bottom: 0 }}>
                    <defs>
                      <linearGradient id="qualityAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="color-mix(in oklab, var(--color-base-content) 14%, transparent)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: '#94A3B8' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#94A3B8' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--color-base-100)',
                        borderRadius: '8px',
                        border: '1px solid var(--color-base-300)',
                        color: 'var(--color-base-content)',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      name="Quality Score"
                      stroke="var(--color-primary)"
                      strokeWidth={2}
                      fill="url(#qualityAreaGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Issues by Severity */}
          <div className="bg-base-100 border border-base-300 rounded-2xl p-5">
            <h2 className="text-base font-bold text-base-content">Issues by Severity</h2>
            <p className="text-xs text-base-content/60 mt-0.5">Active open findings across all PRs</p>

            <div className="flex flex-col sm:flex-row items-center gap-5 mt-4">
              <div className="w-36 h-36 relative shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={
                        hasChartPieData
                          ? severityChartData.filter((d) => d.value > 0)
                          : [{ name: 'No open findings', value: 1, color: '#64748B' }]
                      }
                      dataKey="value"
                      nameKey="name"
                      innerRadius={44}
                      outerRadius={64}
                      paddingAngle={hasChartPieData ? 2 : 0}
                      strokeWidth={0}
                    >
                      {(hasChartPieData
                        ? severityChartData.filter((d) => d.value > 0)
                        : [{ name: 'No open findings', value: 1, color: '#64748B' }]
                      ).map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    {hasChartPieData && (
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--color-base-100)',
                          borderRadius: '8px',
                          border: '1px solid var(--color-base-300)',
                          color: 'var(--color-base-content)',
                          fontSize: '12px',
                        }}
                      />
                    )}
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-2xl font-bold text-base-content tabular-nums">
                    {stats.totalOpenFindings}
                  </span>
                  <span className="text-[11px] text-base-content/60">Issues</span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2">
                {severityChartData.map((row) => {
                  const pct =
                    stats.totalOpenFindings > 0
                      ? Math.round((row.value / stats.totalOpenFindings) * 100)
                      : 0;
                  return (
                    <div key={row.name} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-base-content/80 font-medium">{row.name}</span>
                      </div>
                      <span className="font-mono font-semibold text-base-content tabular-nums">
                        {row.value} <span className="text-base-content/45 font-normal">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Row: Priority Findings & Repository Health Overview */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 bg-base-100 border border-base-300 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-base-200 flex items-center justify-between">
            <h2 className="text-base font-bold text-base-content">Priority Findings</h2>
            <button
              type="button"
              onClick={() => navigate('pull-requests')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              View Pull Requests
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-base-200">
            {criticalAndHighFindings.length === 0 ? (
              <div className="p-6 text-center text-xs text-base-content/60">
                No open critical or high severity findings.
              </div>
            ) : (
              criticalAndHighFindings.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => navigate('pr-detail', f.prId)}
                  className="w-full text-left px-5 py-3 hover:bg-base-200/60 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-base-content truncate">
                      {f.title}
                    </span>
                    <SeverityBadge severity={f.severity} />
                  </div>
                  <p className="text-xs font-mono text-base-content/60 mt-1 truncate">
                    {f.repoName} · {f.filePath}:{f.lineNumber}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="xl:col-span-5 bg-base-100 border border-base-300 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-base-200 flex items-center justify-between">
            <h2 className="text-base font-bold text-base-content">Repository Health</h2>
            <button
              type="button"
              onClick={() => navigate('repositories')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
            >
              Switch Branches
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-base-200">
            {repositories.length === 0 ? (
              <div className="p-6 text-center text-xs text-base-content/60">
                No repositories connected yet. Click Switch Branches to connect GitHub.
              </div>
            ) : (
              repositories.slice(0, 5).map((repo) => {
                const defaultSnap =
                  branchHealthMap[getBranchHealthKey(repo.fullName, repo.defaultBranch)];
                const defaultAudit = getRepoAudit(repo.fullName, repo.defaultBranch);
                const hasScan = Boolean(defaultSnap || defaultAudit);
                const displayScore = defaultSnap
                  ? defaultSnap.qualityScore
                  : defaultAudit
                    ? defaultAudit.qualityScore
                    : 0;
                const grade = healthGradeMeta(getHealthGrade(displayScore, hasScan));
                return (
                  <div
                    key={repo.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      {defaultAudit ? (
                        <button
                          type="button"
                          onClick={() => openRepoAudit(defaultAudit.auditKey)}
                          className="font-mono text-xs font-semibold text-base-content hover:text-primary truncate block text-left"
                        >
                          {repo.fullName}
                        </button>
                      ) : (
                        <p className="font-mono text-xs font-semibold text-base-content truncate">
                          {repo.fullName}
                        </p>
                      )}
                      <p className="text-[11px] text-base-content/60 tabular-nums mt-0.5">
                        <span className="font-mono">{repo.defaultBranch}</span> ·{' '}
                        <span className={`font-semibold ${grade.textClass}`}>{grade.label}</span> ·{' '}
                        {repo.prCount} open PR{repo.prCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Sparkles className="w-3.5 h-3.5 text-base-content/45" />
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-bold font-mono tabular-nums border ${
                          hasScan
                            ? scoreColorClasses(displayScore)
                            : 'bg-base-200 text-base-content/45 border-base-300'
                        }`}
                      >
                        {hasScan ? displayScore : '—'}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
