import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Code2,
  GitPullRequest,
  Github,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardLoadingScene, InlineSyncNotice } from '../components/common/LoadingScenes.jsx';
import { SetupChecklist } from '../components/common/SetupChecklist.jsx';
import { AnimatedMetricValue, MotionCard } from '../components/common/MotionPrimitives.jsx';
import { ReviewQueuePanel } from '../components/review/ReviewQueueScene.jsx';
import { PrStatusLabel } from '../components/common/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { formatDuration, formatRelativeTime, scoreColorClasses } from '../utils/formatters.js';

function parseQuickAnalyzeTarget(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const prUrlMatch = trimmed.match(/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)/i);
  if (prUrlMatch) return { repoInput: prUrlMatch[1], prNumber: Number(prUrlMatch[2]) };
  const repoUrlMatch = trimmed.match(/github\.com\/([^/\s]+\/[^/\s]+)/i);
  if (repoUrlMatch) return { repoInput: repoUrlMatch[1].replace(/\.git$/, '') };
  const hashMatch = trimmed.match(/^([^/\s]+\/[^/\s#]+)#(\d+)$/);
  if (hashMatch) return { repoInput: hashMatch[1], prNumber: Number(hashMatch[2]) };
  if (/^[^/\s]+\/[^/\s]+$/.test(trimmed)) return { repoInput: trimmed.replace(/\.git$/, '') };
  return null;
}

export const DashboardPage = ({ onOpenNewReview }) => {
  const {
    pullRequests,
    findings,
    repositories,
    reviewHistory,
    openRepoAudit,
    currentUserName,
    aiHealth,
    githubStatus,
    syncingGitHubPulls,
    lastPrSyncAt,
    reviewJobs,
    queueMetrics,
    setQueueDrawerOpen,
    connectGitHubOAuth,
    removeGitHubIntegration,
    syncOpenGitHubPulls,
    analyzeGitHubTarget,
    navigate,
  } = useApp();

  const [range, setRange] = useState('30d');
  const [quickInput, setQuickInput] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [quickError, setQuickError] = useState(null);
  const [analyzingPrIds, setAnalyzingPrIds] = useState({});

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
        ? Math.round(reviewedPrs.reduce((acc, pr) => acc + pr.reviewDurationSec, 0) / reviewedPrs.length)
        : 0;

    return {
      totalReviews: filteredHistory.length,
      reviewedPrCount: reviewedPrs.length,
      totalOpenFindings: openFindings.length,
      avgScore,
      avgDuration,
      criticalCount: openFindings.filter((f) => f.severity === 'critical').length,
      highCount: openFindings.filter((f) => f.severity === 'high').length,
      medCount: openFindings.filter((f) => f.severity === 'medium').length,
      lowCount: openFindings.filter((f) => f.severity === 'low').length,
    };
  }, [filteredHistory.length, findings, pullRequests]);

  const trendData = useMemo(
    () =>
      [...filteredHistory].reverse().map((item) => ({
        date: new Date(item.reviewedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        score: item.qualityScore,
      })),
    [filteredHistory],
  );

  const recentPullRequests = useMemo(() => pullRequests.slice(0, 5), [pullRequests]);

  if (syncingGitHubPulls && pullRequests.length === 0) {
    return <DashboardLoadingScene />;
  }

  const hasRealGitHubRepos = repositories.some((r) => r.fullName.includes('/'));
  const showQueuePanel =
    reviewJobs.length > 0 || queueMetrics.activeWorkers > 0 || queueMetrics.queuedCount > 0;

  const handleQuickAnalyze = async (e) => {
    e.preventDefault();
    const parsed = parseQuickAnalyzeTarget(quickInput);
    if (!parsed) {
      setQuickError('Enter a GitHub PR URL or owner/repo.');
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

  return (
    <div className="space-y-5">
      {/* Compact Header & Quick Actions */}
      <section className="rounded-2xl bg-base-100 border border-base-300 p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-base-content">
            Welcome back, {firstName}
          </h1>
          <p className="text-xs text-base-content/60 mt-1">
            Read-only AI code quality overview across {repositories.length} connected repositories.
          </p>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <button
              type="button"
              onClick={onOpenNewReview}
              className="btn btn-primary btn-sm h-9 px-3.5 gap-1.5 rounded-xl"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Review PR
            </button>
            {!githubStatus.connected ? (
              <button
                type="button"
                onClick={() => void connectGitHubOAuth()}
                className="btn btn-outline btn-sm h-9 px-3.5 gap-1.5 border-base-300 rounded-xl"
              >
                <Github className="w-4 h-4" />
                Connect GitHub
              </button>
            ) : (
              hasRealGitHubRepos && (
                <button
                  type="button"
                  disabled={syncingGitHubPulls}
                  onClick={() => void syncOpenGitHubPulls()}
                  className="btn btn-outline btn-sm h-9 px-3.5 gap-1.5 border-base-300 rounded-xl"
                >
                  {syncingGitHubPulls ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  {syncingGitHubPulls ? 'Syncing...' : 'Sync PRs'}
                </button>
              )
            )}
            {lastPrSyncAt && (
              <span className="text-[11px] text-base-content/55">
                Synced {formatRelativeTime(lastPrSyncAt)}
              </span>
            )}
            {(githubStatus.connected || repositories.length > 0 || pullRequests.length > 0) && (
              <button
                type="button"
                onClick={() => void removeGitHubIntegration()}
                className="btn btn-outline btn-error btn-sm h-9 px-3 gap-1.5 rounded-xl"
                title="Disconnect GitHub and clear cached repos & PRs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove GitHub
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleQuickAnalyze} className="w-full lg:w-[400px] space-y-1">
          <div className="flex items-center gap-2">
            <label className="input input-bordered input-sm h-9 bg-base-200/70 border-base-300 flex items-center gap-2 flex-1">
              <GitPullRequest className="w-3.5 h-3.5 text-base-content/45 shrink-0" />
              <input
                type="text"
                value={quickInput}
                onChange={(e) => {
                  setQuickInput(e.target.value);
                  if (quickError) setQuickError(null);
                }}
                placeholder="Paste PR URL or owner/repo..."
                aria-label="Quick analyze GitHub PR URL or repository"
                className="grow text-xs text-base-content placeholder:text-base-content/45"
              />
            </label>
            <button
              type="submit"
              disabled={quickSubmitting}
              className="btn btn-sm h-9 px-3 bg-base-200 hover:bg-base-300 border-base-300 text-base-content whitespace-nowrap"
            >
              {quickSubmitting ? 'Queuing...' : 'Analyze'}
            </button>
          </div>
          {quickError && <p className="text-[11px] text-error">{quickError}</p>}
        </form>
      </section>

      <SetupChecklist
        aiConfigured={Boolean(aiHealth?.configured)}
        githubConnected={Boolean(githubStatus?.connected)}
        hasReviews={reviewHistory.length > 0}
        onOpenSettings={() => navigate('settings')}
        onConnectGitHub={() => void connectGitHubOAuth()}
        onOpenNewReview={onOpenNewReview}
      />

      {/* 4 Essential KPI Cards */}
      <section aria-label="Key quality metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <MotionCard index={0} className="bg-base-100 border border-base-300 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-full bg-base-200 flex items-center justify-center shrink-0">
            <Code2 className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs text-base-content/60">Reviewed PRs</p>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <AnimatedMetricValue value={stats.totalReviews} className="text-xl font-bold" />
              <span className="text-[11px] text-base-content/55">· {repositories.length} repos</span>
            </div>
          </div>
        </MotionCard>

        <MotionCard index={1} className="bg-base-100 border border-base-300 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-full bg-error/10 text-error flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs text-base-content/60">Open Issues</p>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <AnimatedMetricValue value={stats.totalOpenFindings} className="text-xl font-bold" />
              <span className={`text-[11px] font-semibold ${stats.criticalCount + stats.highCount > 0 ? 'text-error' : 'text-success'}`}>
                · {stats.criticalCount + stats.highCount} high/crit
              </span>
            </div>
          </div>
        </MotionCard>

        <MotionCard index={2} className="bg-base-100 border border-base-300 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-full bg-success/10 text-success flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs text-base-content/60">Avg. Quality</p>
            <div className="flex items-baseline gap-1 mt-0.5">
              {stats.reviewedPrCount > 0 ? (
                <>
                  <AnimatedMetricValue value={stats.avgScore} className="text-xl font-bold" />
                  <span className="text-xs text-base-content/45">/100</span>
                </>
              ) : (
                <span className="text-xl font-bold">—</span>
              )}
            </div>
          </div>
        </MotionCard>

        <MotionCard index={3} className="bg-base-100 border border-base-300 rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-full bg-base-200 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs text-base-content/60">Avg. Review Time</p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-xl font-bold tabular-nums">
                {stats.reviewedPrCount > 0 ? formatDuration(stats.avgDuration) : '—'}
              </span>
              <button
                type="button"
                onClick={() => setQueueDrawerOpen(true)}
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                {queueMetrics.activeWorkers}/{queueMetrics.maxConcurrency} active
              </button>
            </div>
          </div>
        </MotionCard>
      </section>

      {showQueuePanel && <ReviewQueuePanel compact />}

      {/* Focused 2-Column Overview: Recent PRs (7 cols) + Quality Trend & Severity (5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Recent Pull Requests */}
        <div className="lg:col-span-7 bg-base-100 border border-base-300 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-base-300 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-base-content">Recent Pull Requests</h2>
              {syncingGitHubPulls && <InlineSyncNotice label="Syncing..." icon="pr" />}
            </div>
            <button
              type="button"
              onClick={() => navigate('pull-requests')}
              className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentPullRequests.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-semibold text-base-content/80">No pull requests yet</p>
              <p className="text-xs text-base-content/55 mt-1">
                Connect GitHub or click Review PR to run your first analysis.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-base-300">
              {recentPullRequests.map((pr) => {
                const isPending = pr.reviewStatus === 'needs_review' && pr.qualityScore === 0;
                const isAnalyzing = Boolean(analyzingPrIds[pr.id]);
                return (
                  <li
                    key={pr.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-base-200/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => navigate('pr-detail', pr.id)}
                        className="text-sm font-semibold text-base-content hover:text-primary truncate block text-left"
                      >
                        #{pr.prNumber} {pr.title}
                      </button>
                      <p className="text-[11px] text-base-content/55 truncate mt-0.5">
                        {pr.repoFullName || pr.repoName} · {pr.sourceBranch} → {pr.targetBranch}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!isPending && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs font-bold tabular-nums ${scoreColorClasses(
                            pr.qualityScore,
                          )}`}
                        >
                          {pr.qualityScore}
                        </span>
                      )}
                      <PrStatusLabel status={pr.reviewStatus} outcome={pr.outcome} />
                      {isPending && pr.repoFullName?.includes('/') && (
                        <button
                          type="button"
                          disabled={isAnalyzing}
                          onClick={() => void handleAnalyzePendingPr(pr.id, pr.repoFullName, pr.prNumber)}
                          className="btn btn-primary btn-xs h-7 px-2.5"
                        >
                          {isAnalyzing ? '...' : 'Analyze'}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Code Quality Trend + Issue Severity Summary */}
        <div className="lg:col-span-5 bg-base-100 border border-base-300 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-base-content">Quality Trend</h2>
              <p className="text-[11px] text-base-content/55">0–100 score progression</p>
            </div>
            <select
              aria-label="Filter dashboard date range"
              value={range}
              onChange={(e) => setRange(e.target.value)}
              className="select select-bordered select-xs h-7 bg-base-100 border-base-300 text-xs"
            >
              <option value="7d">7d</option>
              <option value="30d">30d</option>
              <option value="90d">90d</option>
            </select>
          </div>

          {trendData.length === 0 ? (
            <div className="h-36 flex items-center justify-center text-center border border-dashed border-base-300 rounded-xl bg-base-200/40">
              <p className="text-xs text-base-content/60">Analyze a PR to plot score trend.</p>
            </div>
          ) : (
            <div className="h-36 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 6, right: 8, left: -24, bottom: 0 }}>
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
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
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

          {/* Compact Issue Severity Breakdown */}
          <div className="pt-3 border-t border-base-300 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs">
              <span className="badge badge-sm badge-error badge-soft font-semibold">
                {stats.criticalCount} Crit
              </span>
              <span className="badge badge-sm badge-warning badge-soft font-semibold">
                {stats.highCount} High
              </span>
              <span className="badge badge-sm badge-info badge-soft font-semibold">
                {stats.medCount} Med
              </span>
              <span className="badge badge-sm badge-ghost font-semibold">
                {stats.lowCount} Low
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('issues')}
              className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
            >
              Issues <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
