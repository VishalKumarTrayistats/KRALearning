import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion } from 'motion/react';
import { computeAiAccuracyMetrics } from '../shared/reviewAccuracy.js';
import { getBranchHealthKey, healthGradeMeta } from '../shared/reviewMemory.js';
import { AnalyticsLoadingScene } from '../components/common/LoadingScenes.jsx';
import { AnimatedMetricValue, MotionCard } from '../components/common/MotionPrimitives.jsx';
import { PageVisualBanner } from '../components/common/VisualAssets.jsx';
import { useApp } from '../context/AppContext.jsx';
import { formatRelativeTime, scoreColorClasses } from '../utils/formatters.js';
import { MOTION_EASE_OUT } from '../utils/motionHelpers.js';

// Strictly NO purple in any chart palette
const CATEGORY_COLORS = {
  security: '#DC2626',
  reliability: '#B91C1C',
  scalability: '#1D4ED8',
  performance: '#2563EB',
  maintainability: '#F59E0B',
  correctness: '#EA580C',
  testing: '#0D9488',
  architecture: '#0284C7',
  observability: '#0369A1',
  code_style: '#475569',
};

export const AnalyticsPage = () => {
  const {
    pullRequests,
    findings,
    repositories,
    reviewHistory,
    teamMembers,
    settings,
    branchHealthMap,
    repoAudits,
    openRepoAudit,
    scheduledScans,
    workspaceHydrating,
  } = useApp();
  const [dateWindow, setDateWindow] = useState('30d');
  const [activeTab, setActiveTab] = useState('overview');

  const accuracy = useMemo(() => computeAiAccuracyMetrics(findings), [findings]);

  const repoHotspots = useMemo(() => {
    const map = new Map();
    for (const f of findings) {
      const key = f.repoName || f.repoId;
      const cur = map.get(key) ?? { repoName: key, open: 0, highCrit: 0, total: 0 };
      cur.total += 1;
      if (f.status === 'open') {
        cur.open += 1;
        if (f.severity === 'critical' || f.severity === 'high') cur.highCrit += 1;
      }
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.highCrit - a.highCrit || b.open - a.open);
  }, [findings]);

  const branchSnapshots = useMemo(
    () =>
      Object.values(branchHealthMap).sort(
        (a, b) => new Date(b.lastScannedAt).getTime() - new Date(a.lastScannedAt).getTime(),
      ),
    [branchHealthMap],
  );

  const filteredHistory = useMemo(() => {
    const cutoffDays = dateWindow === '7d' ? 7 : dateWindow === '90d' ? 90 : 30;
    const cutoffMs = Date.now() - cutoffDays * 24 * 3600 * 1000;
    return reviewHistory.filter((item) => new Date(item.reviewedAt).getTime() >= cutoffMs);
  }, [reviewHistory, dateWindow]);

  const avgQuality = useMemo(() => {
    if (pullRequests.length === 0) return 0;
    return Math.round(
      pullRequests.reduce((acc, p) => acc + p.qualityScore, 0) / pullRequests.length,
    );
  }, [pullRequests]);

  const categoryData = useMemo(() => {
    const map = new Map();
    for (const f of findings) {
      map.set(f.category, (map.get(f.category) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([key, value]) => ({
      key,
      name: key
        .replace('_', ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      value,
      color: CATEGORY_COLORS[key] || '#2563EB',
    }));
  }, [findings]);

  const topRepos = useMemo(
    () =>
      [...repositories]
        .map((repo) => {
          const key = getBranchHealthKey(repo.fullName, repo.defaultBranch);
          const snap = branchHealthMap[key];
          const audit = repoAudits[key];
          const branchScore = snap
            ? snap.qualityScore
            : audit
              ? audit.qualityScore
              : null;
          return { repo, branchScore, auditKey: audit?.auditKey };
        })
        .sort((a, b) => (b.branchScore ?? -1) - (a.branchScore ?? -1)),
    [repositories, branchHealthMap, repoAudits],
  );

  const repeatedFindings = useMemo(() => {
    const counts = new Map();
    for (const f of findings) {
      const k = f.title.toLowerCase();
      const existing = counts.get(k);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(k, { title: f.title, category: f.category, count: 1 });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [findings]);

  const trendSeries = useMemo(() => {
    return [...filteredHistory].reverse().map((item) => {
      const secCount = findings.filter(
        (f) => f.prId === item.prId && f.category === 'security',
      ).length;
      return {
        date: new Date(item.reviewedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        score: item.qualityScore,
        securityFindings: secCount,
        reviews: 1,
      };
    });
  }, [filteredHistory, findings]);

  const totalReviewedPrs = filteredHistory.length;
  const resolvedCount = findings.filter((f) => f.status === 'resolved').length;
  const resolutionRate =
    findings.length > 0 ? Math.round((resolvedCount / findings.length) * 100) : 0;

  if (workspaceHydrating && pullRequests.length === 0) {
    return <AnalyticsLoadingScene />;
  }

  return (
    <div className="space-y-6">
      <PageVisualBanner
        visual="analyticsPrism"
        alt="Code quality analytics prism and telemetry trends visualization"
        eyebrow="Telemetry & Trends"
        title="Analytics & Reports"
        description="Real-time code quality trends, repository scores, and security metrics from your analyzed repositories"
        actions={
          <select
            aria-label="Analytics date range"
            value={dateWindow}
            onChange={(e) => setDateWindow(e.target.value)}
            className="select select-bordered select-sm h-10 bg-base-100 border-base-300 text-sm font-medium text-base-content"
          >
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
          </select>
        }
      />

      {/* Sub-tabs */}
      <div
        role="tablist"
        aria-label="Analytics sections"
        className="flex items-center gap-6 border-b border-base-300 overflow-x-auto"
      >
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'quality', label: 'Quality & Scoring' },
            { id: 'issues', label: 'Issues & Security' },
            { id: 'trends', label: 'Team & Trends' },
          ]
        ).map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`relative pb-3 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'text-primary'
                  : 'text-base-content/60 hover:text-base-content'
              }`}
            >
              {t.label}
              {active && (
                <motion.span
                  layoutId="analytics-active-tab"
                  transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-primary rounded-full"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MotionCard index={0} className="bg-base-100 border border-base-300 rounded-xl p-5">
          <p className="text-xs font-medium text-base-content/60">Code Quality</p>
          <p className="text-2xl font-bold text-base-content mt-1 tabular-nums">
            {pullRequests.length > 0 ? (
              <>
                <AnimatedMetricValue value={avgQuality} />
                <span className="text-sm font-medium text-base-content/45"> / 100</span>
              </>
            ) : (
              <span className="text-base-content/45">—</span>
            )}
          </p>
          <p className="text-xs text-base-content/60 mt-1">
            {pullRequests.length > 0 ? 'Deterministic average across reviewed PRs' : 'No reviews recorded yet'}
          </p>
        </MotionCard>
        <MotionCard index={1} className="bg-base-100 border border-base-300 rounded-xl p-5">
          <p className="text-xs font-medium text-base-content/60">PRs Reviewed</p>
          <p className="text-2xl font-bold text-base-content mt-1 tabular-nums">
            <AnimatedMetricValue value={totalReviewedPrs} />
          </p>
          <p className="text-xs text-base-content/60 mt-1">
            Across {repositories.length} connected repo{repositories.length === 1 ? '' : 's'}
          </p>
        </MotionCard>
        <MotionCard index={2} className="bg-base-100 border border-base-300 rounded-xl p-5">
          <p className="text-xs font-medium text-base-content/60">AI Signal Rate</p>
          <p className="text-2xl font-bold text-success mt-1 tabular-nums">
            {accuracy.totalFindings > 0 ? (
              <AnimatedMetricValue value={accuracy.signalRatePct} suffix="%" />
            ) : (
              '—'
            )}
          </p>
          <p className="text-xs text-base-content/60 mt-1 tabular-nums">
            {accuracy.totalFindings > 0
              ? `${accuracy.falsePositiveRatePct}% false positives · ${accuracy.verifiedSecondPassCount} Pass-2 verified`
              : 'No findings evaluated yet'}
          </p>
        </MotionCard>
        <MotionCard index={3} className="bg-base-100 border border-base-300 rounded-xl p-5">
          <p className="text-xs font-medium text-base-content/60">Mean Time to Resolve</p>
          <p className="text-2xl font-bold text-base-content mt-1 tabular-nums">
            {accuracy.meanTimeToResolveHours !== null ? (
              <AnimatedMetricValue value={accuracy.meanTimeToResolveHours} suffix="h" />
            ) : findings.length > 0 ? (
              <AnimatedMetricValue value={resolutionRate} suffix="%" />
            ) : (
              '—'
            )}
          </p>
          <p className="text-xs text-base-content/60 mt-1 tabular-nums">
            {resolvedCount} of {findings.length} finding{findings.length === 1 ? '' : 's'} resolved ({resolutionRate}%)
          </p>
        </MotionCard>
      </div>

      {(activeTab === 'overview' || activeTab === 'quality') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 bg-base-100 border border-base-300 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-base-content">Quality Score Trend</h2>
              {pullRequests.length > 0 && (
                <span className="px-2.5 py-1 rounded bg-primary text-primary-content text-xs font-bold tabular-nums">
                  {avgQuality}
                </span>
              )}
            </div>
            {trendSeries.length === 0 ? (
              <div className="h-64 flex items-center justify-center text-xs text-base-content/60 border border-dashed border-base-300 rounded-lg bg-base-200/50">
                Run an AI review on one of your repositories to see quality score trends.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendSeries} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="analyticsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="color-mix(in oklab, var(--color-base-content) 14%, transparent)"
                      vertical={false}
                    />
                    <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--color-base-100)',
                        borderRadius: '8px',
                        border: '1px solid var(--color-base-300)',
                        color: 'var(--color-base-content)',
                        fontSize: '12px',
                      }}
                    />
                    <Area type="monotone" dataKey="score" name="Quality Score" stroke="var(--color-primary)" strokeWidth={2.5} fill="url(#analyticsAreaGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 bg-base-100 border border-base-300 rounded-xl p-5">
            <h2 className="text-base font-bold text-base-content mb-3">Repository Branch Health</h2>
            {topRepos.length === 0 ? (
              <p className="text-xs text-base-content/60 py-6 text-center">
                No repositories connected yet.
              </p>
            ) : (
              <div className="divide-y divide-base-200">
                {topRepos.slice(0, 8).map(({ repo, branchScore, auditKey }) => (
                  <div key={repo.id} className="py-2.5 flex items-center justify-between text-sm gap-2">
                    {auditKey ? (
                      <button
                        type="button"
                        onClick={() => openRepoAudit(auditKey)}
                        className="font-mono text-xs font-semibold text-base-content/80 hover:text-primary truncate text-left"
                      >
                        {repo.fullName}
                      </button>
                    ) : (
                      <span className="font-mono text-xs font-semibold text-base-content/80 truncate">
                        {repo.fullName}
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-xs font-bold tabular-nums border shrink-0 ${
                        branchScore !== null
                          ? scoreColorClasses(branchScore)
                          : 'bg-base-200 text-base-content/45 border-base-300'
                      }`}
                    >
                      {branchScore !== null ? branchScore : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {(activeTab === 'overview' || activeTab === 'issues') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Issues by Category */}
          <div className="lg:col-span-6 bg-base-100 border border-base-300 rounded-xl p-5">
            <h2 className="text-base font-bold text-base-content mb-4">Issues by Category</h2>
            {categoryData.length === 0 ? (
              <div className="h-44 flex items-center justify-center text-xs text-base-content/60 border border-dashed border-base-300 rounded-lg bg-base-200/50">
                No findings detected yet.
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row items-center gap-6">
                <div className="w-44 h-44 relative shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={50}
                        outerRadius={74}
                        paddingAngle={2}
                        strokeWidth={0}
                      >
                        {categoryData.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--color-base-100)',
                          borderRadius: '8px',
                          border: '1px solid var(--color-base-300)',
                          color: 'var(--color-base-content)',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-xl font-bold text-base-content tabular-nums">
                      {findings.length}
                    </span>
                    <span className="text-xs text-base-content/60">Issues</span>
                  </div>
                </div>
                <div className="flex-1 w-full space-y-2">
                  {categoryData.map((c) => (
                    <div key={c.key} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-base-content/80 font-medium">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: c.color }}
                        />
                        {c.name}
                      </span>
                      <span className="font-mono font-semibold text-base-content tabular-nums">
                        {c.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Security Findings Trend */}
          <div className="lg:col-span-6 bg-base-100 border border-base-300 rounded-xl p-5">
            <h2 className="text-base font-bold text-base-content mb-4">Security Findings Trend</h2>
            {trendSeries.length === 0 ? (
              <div className="h-48 flex items-center justify-center text-xs text-base-content/60 border border-dashed border-base-300 rounded-lg bg-base-200/50">
                No security review history yet.
              </div>
            ) : (
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendSeries} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="color-mix(in oklab, var(--color-base-content) 14%, transparent)"
                      vertical={false}
                    />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--color-base-100)',
                        borderRadius: '8px',
                        border: '1px solid var(--color-base-300)',
                        color: 'var(--color-base-content)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="securityFindings" name="Security Issues" fill="#DC2626" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}

      {(activeTab === 'quality' || activeTab === 'issues') && (
        <div className="bg-base-100 border border-base-300 rounded-xl p-5">
          <h2 className="text-base font-bold text-base-content">Transparent Quality Score Formula (v1.2.0)</h2>
          <p className="text-xs text-base-content/70 mt-1">
            Quality scores are calculated deterministically from active open findings using your organization&apos;s configured weights. Scores are advisory only and never automatically approve a pull request.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-4 text-xs">
            {(
              [
                ['Critical', settings.scoringWeights.critical, 'text-error bg-error/10 border border-error/25'],
                ['High', settings.scoringWeights.high, 'text-error bg-error/10 border border-error/20'],
                ['Medium', settings.scoringWeights.medium, 'text-warning bg-warning/10 border border-warning/25'],
                ['Low', settings.scoringWeights.low, 'text-info bg-info/10 border border-info/25'],
                ['Informational', settings.scoringWeights.informational, 'text-base-content/75 bg-base-200 border border-base-300'],
              ]
            ).map(([label, pts, cls]) => (
              <div key={label} className={`rounded-lg p-3 ${cls}`}>
                <span className="block font-medium">{label}</span>
                <span className="font-mono font-bold text-base tabular-nums mt-0.5 block">
                  -{pts} pts
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'issues' && (
        <div className="bg-base-100 border border-base-300 rounded-xl p-5">
          <h2 className="text-base font-bold text-base-content mb-3">Repository Risk Hotspots</h2>
          {repoHotspots.length === 0 ? (
            <p className="text-xs text-base-content/60 py-5 text-center">
              No repository hotspots detected yet. Run an AI audit to surface recurring risk areas.
            </p>
          ) : (
            <div className="divide-y divide-base-200 text-sm">
              {repoHotspots.slice(0, 8).map((spot) => (
                <div key={spot.repoName} className="py-2.5 flex items-center justify-between gap-3">
                  <span className="font-mono text-xs font-semibold text-base-content truncate">
                    {spot.repoName}
                  </span>
                  <div className="flex items-center gap-3 text-xs tabular-nums shrink-0">
                    <span className="text-base-content/70">{spot.open} open</span>
                    {spot.highCrit > 0 && (
                      <span className="font-semibold text-error">{spot.highCrit} high/crit</span>
                    )}
                    <span className="text-base-content/45 font-mono">{spot.total} total</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'trends' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-base-100 border border-base-300 rounded-xl p-5">
              <h2 className="text-base font-bold text-base-content mb-3">Team Review Performance</h2>
              <div className="divide-y divide-base-200 text-sm">
                {teamMembers.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-base-content">{m.name}</p>
                      <p className="text-xs text-base-content/60">{m.role} · {m.prsReviewed} PRs reviewed</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded font-mono text-xs font-bold tabular-nums border ${m.avgScore > 0 ? scoreColorClasses(m.avgScore) : 'bg-base-200 text-base-content/55 border-base-300'}`}>
                      {m.avgScore > 0 ? m.avgScore : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-base-100 border border-base-300 rounded-xl p-5">
              <h2 className="text-base font-bold text-base-content mb-3">Repeated Finding Patterns</h2>
              {repeatedFindings.length === 0 ? (
                <p className="text-xs text-base-content/60 py-6 text-center">
                  No repeated finding patterns detected yet.
                </p>
              ) : (
                <div className="divide-y divide-base-200 text-sm">
                  {repeatedFindings.slice(0, 6).map((rf) => (
                    <div key={rf.title} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-base-content truncate">{rf.title}</p>
                        <p className="text-xs text-base-content/60 capitalize">{rf.category.replace('_', ' ')}</p>
                      </div>
                      <span className="font-mono text-xs font-semibold text-base-content/80 bg-base-200 px-2 py-0.5 rounded tabular-nums shrink-0">
                        {rf.count}x
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-base-100 border border-base-300 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-base font-bold text-base-content">Branch Health Monitor &amp; Scheduled Scans</h2>
                <p className="text-xs text-base-content/60 mt-0.5">
                  Tracked branch snapshots and recurring health cadences configured on your repositories
                </p>
              </div>
              <span className="text-xs font-mono text-base-content/65 tabular-nums">
                {scheduledScans.filter((s) => s.enabled && s.cadence !== 'off').length} active schedule(s)
              </span>
            </div>
            {branchSnapshots.length === 0 && scheduledScans.length === 0 ? (
              <p className="text-xs text-base-content/60 py-5 text-center border border-dashed border-base-300 rounded-lg">
                Configure a daily or weekly branch schedule in Repositories to monitor branch health over time.
              </p>
            ) : (
              <div className="divide-y divide-base-200 text-xs">
                {branchSnapshots.slice(0, 8).map((snap) => {
                  const meta = healthGradeMeta(snap.healthGrade);
                  const sched = scheduledScans.find(
                    (s) =>
                      s.repoFullName.toLowerCase() === snap.repoFullName.toLowerCase() &&
                      s.branch.toLowerCase() === snap.branchName.toLowerCase() &&
                      s.enabled,
                  );
                  const key = getBranchHealthKey(snap.repoFullName, snap.branchName);
                  const linkedAudit = repoAudits[key];
                  return (
                    <div key={key} className="py-2.5 flex items-center justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        {linkedAudit ? (
                          <button
                            type="button"
                            onClick={() => openRepoAudit(linkedAudit.auditKey)}
                            className="font-mono font-semibold text-base-content hover:text-primary text-left"
                          >
                            {snap.repoFullName}
                          </button>
                        ) : (
                          <span className="font-mono font-semibold text-base-content">{snap.repoFullName}</span>
                        )}
                        <span className="text-base-content/40 mx-1.5">·</span>
                        <span className="font-mono text-primary">{snap.branchName}</span>
                        {sched && (
                          <span className="text-base-content/60 ml-2 capitalize">({sched.cadence} schedule)</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 tabular-nums shrink-0">
                        <span className={`font-semibold ${meta.textClass}`}>
                          {meta.label}
                        </span>
                        <span className={`px-2 py-0.5 rounded font-mono font-bold border ${scoreColorClasses(snap.qualityScore)}`}>
                          {snap.qualityScore}
                        </span>
                        <span className="text-base-content/50">{formatRelativeTime(snap.lastScannedAt)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
