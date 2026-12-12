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
} from '../../shared/reviewMemory';
import type { DateRangePreset } from '../../shared/types';
import { DashboardLoadingScene, InlineSyncNotice } from '../components/LoadingScenes';
import {
  AnimatedMetricValue,
  GsapParallaxLayer,
  MotionCard,
} from '../components/MotionPrimitives';
import { ReviewQueuePanel } from '../components/ReviewQueueScene';
import { ArtSurface } from '../components/VisualAssets';
import { PrStatusLabel, SearchInput, SeverityBadge } from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatDuration, formatRelativeTime, scoreColorClasses } from '../utils/formatters';

function parseQuickAnalyzeTarget(raw: string): { repoInput: string; prNumber?: number } | null {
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

export const DashboardPage: React.FC<{ onOpenNewReview: () => void }> = ({ onOpenNewReview }) => {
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

  const [range, setRange] = useState<DateRangePreset>('30d');
  const [prSearch, setPrSearch] = useState('');
  const [repoFilter, setRepoFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [collapsedRepos, setCollapsedRepos] = useState<Record<string, boolean>>({});
  const [analyzingPrIds, setAnalyzingPrIds] = useState<Record<string, boolean>>({});
  const [quickInput, setQuickInput] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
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
        before: withDiff.suggestedFixBefore!.split('\n')[0],
        after: withDiff.suggestedFixAfter!.split('\n')[0],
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
    const names = new Set<string>();
    for (const pr of pullRequests) {
      names.add(pr.repoFullName || pr.repoName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [pullRequests]);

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
    return <DashboardLoadingScene />;
  }

  const hasChartPieData = stats.totalOpenFindings > 0;
  const hasRealGitHubRepos = repositories.some((r) => r.fullName.includes('/'));
  const showQueuePanel =
    reviewJobs.length > 0 ||
    queueMetrics.activeWorkers > 0 ||
    queueMetrics.queuedCount > 0;

  const toggleGroup = (repoKey: string) => {
    setCollapsedRepos((prev) => ({ ...prev, [repoKey]: !prev[repoKey] }));
  };

  const handleQuickAnalyze = async (e: React.FormEvent) => {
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

  const handleAnalyzePendingPr = async (prId: string, repoFullName: string, prNumber: number) => {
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
      <section className="relative rounded-2xl bg-white border border-slate-200/90 p-6 lg:p-7 overflow-hidden">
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
          <div className="absolute inset-0 bg-gradient-to-r from-white via-white/75 to-transparent" />
        </div>
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div>
              <p className="text-sm font-medium text-slate-600">
                Welcome back, {firstName}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1 leading-tight">
                Review, analyze, and improve your code with AI.
              </h1>
              <p className="text-sm text-slate-500 mt-2 max-w-xl leading-relaxed">
                Get instant, read-only suggestions on reliability, security, scalability, and modularity across your repositories — never auto-merging or modifying branches.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenNewReview}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Review Pull Request
              </button>
              {!githubStatus.connected ? (
                <button
                  type="button"
                  onClick={() => void connectGitHubOAuth()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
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
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      {syncingGitHubPulls ? (
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      ) : (
                        <RefreshCw className="w-4 h-4 text-slate-600" />
                      )}
                      {syncingGitHubPulls ? 'Syncing PRs...' : 'Sync GitHub PRs'}
                    </button>
                    {lastPrSyncAt && (
                      <span className="text-xs text-slate-500 whitespace-nowrap">
                        Auto-synced {formatRelativeTime(lastPrSyncAt)}
                      </span>
                    )}
                  </>
                )
              )}
            </div>

            {/* Inline Quick Analyze PR URL Bar */}
            <form onSubmit={handleQuickAnalyze} className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-xl">
              <div className="relative flex-1">
                <GitPullRequest className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={quickInput}
                  onChange={(e) => {
                    setQuickInput(e.target.value);
                    if (quickError) setQuickError(null);
                  }}
                  placeholder="Paste GitHub PR URL or owner/repo to queue review..."
                  aria-label="Quick analyze GitHub PR URL or repository"
                  className="w-full h-9 pl-8 pr-3 text-xs bg-slate-50/80 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-slate-900/10 focus:border-slate-300"
                />
              </div>
              <button
                type="submit"
                disabled={quickSubmitting}
                className="h-9 px-3.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                {quickSubmitting ? 'Queuing...' : 'Quick Analyze'}
              </button>
            </form>
            {quickError && (
              <p className="text-xs text-red-600 font-medium">{quickError}</p>
            )}
          </div>

          {/* Right: Clean Floating Code Diff Specimen Card with subtle GSAP parallax */}
          <GsapParallaxLayer speed={6} className="lg:col-span-5">
            <div className="relative bg-white/95 backdrop-blur-xs border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                </div>
                <span className="font-mono text-[11px] text-slate-500 truncate">
                  {heroDiffSpecimen.filePath}
                </span>
              </div>

              <div className="p-3.5 font-mono text-[11.5px] leading-6 space-y-1 bg-white">
                <div className="text-slate-400 flex gap-3 px-2">
                  <span className="select-none w-4 text-right tabular-nums">41</span>
                  <span className="truncate">export async function fetchData(url: string) {'{'}</span>
                </div>
                <div className="bg-red-50 text-red-900 rounded px-2 py-0.5 flex gap-3">
                  <span className="select-none w-4 text-right text-red-500 font-bold">-</span>
                  <span className="truncate">{heroDiffSpecimen.before}</span>
                </div>
                <div className="bg-emerald-50 text-emerald-950 rounded px-2 py-0.5 flex gap-3">
                  <span className="select-none w-4 text-right text-emerald-600 font-bold">+</span>
                  <span className="truncate">{heroDiffSpecimen.after}</span>
                </div>
                <div className="text-slate-400 flex gap-3 px-2">
                  <span className="select-none w-4 text-right tabular-nums">44</span>
                  <span>{'}'}</span>
                </div>
              </div>

              <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 truncate">
                  <Sparkles className="w-3.5 h-3.5 text-slate-900 shrink-0" />
                  AI Review
                </span>
                <span className="text-[11px] text-slate-500 truncate">
                  {heroDiffSpecimen.badge}
                </span>
              </div>
            </div>
          </GsapParallaxLayer>
        </div>
      </section>

      {/* 4 KPI Cards Row (GSAP Count-Up + Framer Motion Stagger) */}
      <section aria-label="Key quality metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MotionCard index={0} className="bg-white border border-slate-200/90 hover:border-slate-300 transition-colors rounded-2xl p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Code2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Reviewed PRs</p>
            <div className="flex items-baseline gap-2 mt-1">
              <AnimatedMetricValue
                value={stats.totalReviews}
                className="text-2xl font-bold text-slate-900"
              />
              <span className="text-xs text-slate-500 tabular-nums">
                · {repositories.length} repos
              </span>
            </div>
          </div>
        </MotionCard>

        <MotionCard index={1} className="bg-white border border-slate-200/90 hover:border-slate-300 transition-colors rounded-2xl p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Open Issues</p>
            <div className="flex items-baseline gap-2 mt-1">
              <AnimatedMetricValue
                value={stats.totalOpenFindings}
                className="text-2xl font-bold text-slate-900"
              />
              <span
                className={`text-xs font-semibold tabular-nums ${
                  stats.highCritCount > 0 ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                · {stats.highCritCount > 0 ? `${stats.highCritCount} high/crit` : '0 critical'}
              </span>
            </div>
          </div>
        </MotionCard>

        <MotionCard index={2} className="bg-white border border-slate-200/90 hover:border-slate-300 transition-colors rounded-2xl p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Avg. Quality Score</p>
            <div className="flex items-baseline gap-1.5 mt-1">
              {stats.reviewedPrCount > 0 ? (
                <AnimatedMetricValue
                  value={stats.avgScore}
                  className="text-2xl font-bold text-slate-900"
                />
              ) : (
                <span className="text-2xl font-bold text-slate-900 tabular-nums">—</span>
              )}
              {stats.reviewedPrCount > 0 && (
                <span className="text-xs font-medium text-slate-400">/100</span>
              )}
              {stats.activeLearnedCount > 0 && (
                <span className="text-xs font-medium text-emerald-700 tabular-nums ml-1">
                  · +{stats.activeLearnedCount} rules
                </span>
              )}
            </div>
          </div>
        </MotionCard>

        <MotionCard index={3} className="bg-white border border-slate-200/90 hover:border-slate-300 transition-colors rounded-2xl p-5 flex items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Avg. Review Time</p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {stats.reviewedPrCount > 0 ? formatDuration(stats.avgDuration) : '—'}
              </span>
              <button
                type="button"
                onClick={() => setQueueDrawerOpen(true)}
                className="text-xs font-semibold text-blue-700 hover:text-blue-800 tabular-nums"
              >
                {queueMetrics.activeWorkers}/{queueMetrics.maxConcurrency} active
              </button>
            </div>
          </div>
        </MotionCard>
      </section>

      {/* Live 2-Slot Review Queue Scene when active or recent jobs exist */}
      {showQueuePanel && <ReviewQueuePanel compact />}

      {/* Main Split Grid matching Reference: Pull Requests by Repository (Left 7 cols) + Trend & Severity (Right 5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Pull Requests by Repository (7 cols) */}
        <div
          aria-label="Pull request reviews grouped by repository"
          className="lg:col-span-7 bg-white border border-slate-200/80 rounded-2xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 space-y-3">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Pull Requests by Repository
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 whitespace-nowrap"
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap"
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
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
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
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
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
              <p className="text-sm font-semibold text-slate-800">
                {pullRequests.length === 0
                  ? 'No pull requests loaded yet'
                  : 'No pull requests match your current filter'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {pullRequests.length === 0
                  ? 'Connect GitHub or paste a GitHub PR URL in the hero above to start an AI code review.'
                  : 'Clear the search or repository filter to see all grouped pull requests.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {repoGroups.map((group) => {
                const isCollapsed = Boolean(collapsedRepos[group.repoKey]);
                const repoGradeInfo = healthGradeMeta(group.repoHealthGrade);
                const prGradeInfo = healthGradeMeta(group.prHealthGrade);
                const repoAudit = getRepoAudit(group.repoFullName, group.defaultBranch);
                return (
                  <div key={group.repoKey}>
                    {/* Repository Group Header */}
                    <div className="px-5 py-2.5 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleGroup(group.repoKey)}
                        aria-expanded={!isCollapsed}
                        className="flex items-center gap-2 text-left min-w-0 group"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                        )}
                        <FolderGit2 className="w-4 h-4 text-slate-700 shrink-0" />
                        <span className="font-mono text-xs font-bold text-slate-900 truncate group-hover:text-blue-700">
                          {group.repoFullName}
                        </span>
                        <span className="text-xs text-slate-500 tabular-nums shrink-0">
                          {group.pullRequests.length} PR{group.pullRequests.length === 1 ? '' : 's'}
                        </span>
                      </button>

                      <div className="flex items-center gap-2 flex-wrap">
                        {repoAudit ? (
                          <button
                            type="button"
                            onClick={() => openRepoAudit(repoAudit.auditKey)}
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded border hover:opacity-90 ${repoGradeInfo.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${repoGradeInfo.dotClass}`} />
                            Repo: {group.repoHealthScore !== null ? `${group.repoHealthScore}/100` : repoGradeInfo.label}
                          </button>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded border ${repoGradeInfo.badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${repoGradeInfo.dotClass}`} />
                            Repo: {group.repoHealthScore !== null ? `${group.repoHealthScore}/100` : 'Unscanned'}
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded border ${prGradeInfo.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${prGradeInfo.dotClass}`} />
                          PR Avg: {group.prAvgScore !== null ? `${group.prAvgScore}/100` : 'Pending'}
                        </span>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="divide-y divide-slate-100">
                        {group.pullRequests.map((pr) => {
                          const isPending = pr.reviewStatus === 'needs_review' && pr.qualityScore === 0;
                          const activeJob = activeJobByPrKey.get(
                            `${(pr.repoFullName || pr.repoName).toLowerCase()}#${pr.prNumber}`,
                          );
                          const isAnalyzing = Boolean(analyzingPrIds[pr.id]) || Boolean(activeJob);

                          return (
                            <div
                              key={pr.id}
                              className="px-5 py-3 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => navigate('pr-detail', pr.id)}
                                    className="text-left inline-flex items-center gap-2 min-w-0 group"
                                  >
                                    <span className="text-xs font-mono font-semibold text-slate-500 tabular-nums shrink-0">
                                      #{pr.prNumber}
                                    </span>
                                    <span className="text-sm font-semibold text-slate-900 group-hover:text-blue-700 truncate">
                                      {pr.title}
                                    </span>
                                  </button>
                                  {activeJob && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-700">
                                      {activeJob.status === 'queued'
                                        ? `Queued #${activeJob.queuePosition ?? ''}`
                                        : activeJob.stage.replace('_', ' ')}
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                                    <span className="w-4 h-4 rounded-full bg-slate-200 text-slate-700 text-[9px] font-bold inline-flex items-center justify-center shrink-0">
                                      {pr.authorInitials}
                                    </span>
                                    {pr.authorName}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600">
                                    <GitBranch className="w-3 h-3 text-slate-400 shrink-0" />
                                    {pr.sourceBranch} → {pr.targetBranch}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-[11px] tabular-nums">
                                    <span className="text-emerald-700 font-semibold">+{pr.additions}</span>{' '}
                                    <span className="text-red-600 font-semibold">-{pr.deletions}</span>
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                <PrStatusLabel status={pr.reviewStatus} outcome={pr.outcome} />
                                <span
                                  className={`w-10 text-center py-0.5 rounded-md text-xs font-bold font-mono tabular-nums border ${
                                    isPending
                                      ? 'bg-slate-50 text-slate-400 border-slate-200'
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
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 whitespace-nowrap"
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
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                                  >
                                    View
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                )}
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
          <div className="bg-white border border-slate-200/80 rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Code Quality Trend</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Deterministic 0–100 progression
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter dashboard date range"
                  value={range}
                  onChange={(e) => setRange(e.target.value as DateRangePreset)}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="90d">Last 90 Days</option>
                </select>
                {stats.reviewedPrCount > 0 && (
                  <span className="px-2.5 py-1 rounded-md bg-slate-900 text-white text-xs font-bold tabular-nums">
                    {stats.avgScore}
                  </span>
                )}
              </div>
            </div>

            {trendData.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center text-center px-4 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                <p className="text-xs font-semibold text-slate-700">No review history yet</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Analyze a PR or branch to plot score history.
                </p>
              </div>
            ) : (
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendData} margin={{ top: 8, right: 10, left: -22, bottom: 0 }}>
                    <defs>
                      <linearGradient id="qualityAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0F172A" stopOpacity={0.14} />
                        <stop offset="95%" stopColor="#0F172A" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #E2E8F0',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      name="Quality Score"
                      stroke="#0F172A"
                      strokeWidth={2}
                      fill="url(#qualityAreaGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Issues by Severity (5-Category Donut matching Reference) */}
          <div className="bg-white border border-slate-200/80 rounded-2xl p-5">
            <h2 className="text-base font-bold text-slate-900">Issues by Severity</h2>
            <p className="text-xs text-slate-500 mt-0.5">Active open findings across all PRs</p>

            <div className="flex flex-col sm:flex-row items-center gap-5 mt-4">
              <div className="w-36 h-36 relative shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={
                        hasChartPieData
                          ? severityChartData.filter((d) => d.value > 0)
                          : [{ name: 'No open findings', value: 1, color: '#E2E8F0' }]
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
                        : [{ name: 'No open findings', value: 1, color: '#E2E8F0' }]
                      ).map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    {hasChartPieData && <Tooltip />}
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.totalOpenFindings}
                  </span>
                  <span className="text-[11px] text-slate-500">Issues</span>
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
                        <span className="text-slate-700 font-medium">{row.name}</span>
                      </div>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {row.value} <span className="text-slate-400 font-normal">({pct}%)</span>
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
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Priority Findings</h2>
            <button
              type="button"
              onClick={() => navigate('issues')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
            >
              All Findings
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {criticalAndHighFindings.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No open critical or high severity findings.
              </div>
            ) : (
              criticalAndHighFindings.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => navigate('pr-detail', f.prId)}
                  className="w-full text-left px-5 py-3 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {f.title}
                    </span>
                    <SeverityBadge severity={f.severity} />
                  </div>
                  <p className="text-xs font-mono text-slate-500 mt-1 truncate">
                    {f.repoName} · {f.filePath}:{f.lineNumber}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Repository Health</h2>
            <button
              type="button"
              onClick={() => navigate('repositories')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
            >
              Switch Branches
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {repositories.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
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
                          className="font-mono text-xs font-semibold text-slate-900 hover:text-blue-700 truncate block text-left"
                        >
                          {repo.fullName}
                        </button>
                      ) : (
                        <p className="font-mono text-xs font-semibold text-slate-900 truncate">
                          {repo.fullName}
                        </p>
                      )}
                      <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                        <span className="font-mono">{repo.defaultBranch}</span> ·{' '}
                        <span className={`font-semibold ${grade.textClass}`}>{grade.label}</span> ·{' '}
                        {repo.prCount} open PR{repo.prCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Sparkles className="w-3.5 h-3.5 text-slate-400" />
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-bold font-mono tabular-nums border ${
                          hasScan
                            ? scoreColorClasses(displayScore)
                            : 'bg-slate-50 text-slate-400 border-slate-200'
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
