import React, { useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { ReviewOutcome } from '../../shared/types';
import { HistoryLoadingScene } from '../components/LoadingScenes';
import { AnimatedMetricValue, MotionCard } from '../components/MotionPrimitives';
import { PageVisualBanner } from '../components/VisualAssets';
import { EmptyState, Pagination, PrStatusLabel } from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatDuration, formatRelativeTime, scoreColorClasses } from '../utils/formatters';

const PAGE_SIZE = 7;

export const ReviewHistoryPage: React.FC = () => {
  const { reviewHistory, repositories, workspaceHydrating, navigate } = useApp();
  const [dateWindow, setDateWindow] = useState<'7d' | '30d' | '90d'>('30d');
  const [repoFilter, setRepoFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | ReviewOutcome>('all');
  const [minScore, setMinScore] = useState<number>(0);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const cutoffDays = dateWindow === '7d' ? 7 : dateWindow === '30d' ? 30 : 90;
    const cutoffMs = Date.now() - cutoffDays * 24 * 3600 * 1000;
    return reviewHistory.filter((item) => {
      if (new Date(item.reviewedAt).getTime() < cutoffMs) return false;
      if (repoFilter !== 'all' && item.repoId !== repoFilter) return false;
      if (outcomeFilter !== 'all' && item.outcome !== outcomeFilter) return false;
      if (item.qualityScore < minScore) return false;
      return true;
    });
  }, [reviewHistory, dateWindow, repoFilter, outcomeFilter, minScore]);

  const stats = useMemo(() => {
    const count = filtered.length;
    const avgScore =
      count > 0
        ? Math.round(filtered.reduce((acc, r) => acc + r.qualityScore, 0) / count)
        : 0;
    const totalIssues = filtered.reduce((acc, r) => acc + r.issuesFound, 0);
    const improvedCount = filtered.filter((r) => r.improved).length;
    return { count, avgScore, totalIssues, improvedCount };
  }, [filtered]);

  if (workspaceHydrating && reviewHistory.length === 0) {
    return <HistoryLoadingScene />;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <PageVisualBanner
        visual="cleanShield"
        alt="Historical pull request audit trail"
        eyebrow="Audit Ledger"
        title="Review History"
        description="Complete timeline of past AI and human pull request inspections with quality score progression."
        actions={
          <select
            aria-label="Review history date range"
            value={dateWindow}
            onChange={(e) => {
              setDateWindow(e.target.value as '7d' | '30d' | '90d');
              setPage(1);
            }}
            className="px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
          </select>
        }
      />

      {/* 4 Summary Tiles with GSAP Count-Up */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MotionCard index={0} className="bg-white border border-slate-200/90 hover:border-slate-300 transition-colors rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total Reviews</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            <AnimatedMetricValue value={stats.count} />
          </p>
        </MotionCard>
        <MotionCard index={1} className="bg-white border border-slate-200/90 hover:border-slate-300 transition-colors rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Avg. Score</p>
          <p className="text-2xl font-bold text-blue-700 mt-1 tabular-nums">
            <AnimatedMetricValue value={stats.avgScore} />
            <span className="text-sm font-medium text-slate-400"> / 100</span>
          </p>
        </MotionCard>
        <MotionCard index={2} className="bg-white border border-slate-200/90 hover:border-slate-300 transition-colors rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Issues Found</p>
          <p className="text-2xl font-bold text-red-600 mt-1">
            <AnimatedMetricValue value={stats.totalIssues} />
          </p>
        </MotionCard>
        <MotionCard index={3} className="bg-white border border-slate-200/90 hover:border-slate-300 transition-colors rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Improved PRs</p>
          <p className="text-2xl font-bold text-slate-900 mt-1">
            <AnimatedMetricValue value={stats.improvedCount} />
          </p>
        </MotionCard>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter history by repository"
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
          aria-label="Filter history by outcome"
          value={outcomeFilter}
          onChange={(e) => {
            setOutcomeFilter(e.target.value as 'all' | ReviewOutcome);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="all">All Outcomes</option>
          <option value="approved">Approved</option>
          <option value="changes_requested">Changes Requested</option>
          <option value="open">Open</option>
          <option value="closed">Closed</option>
        </select>

        <select
          aria-label="Filter history by minimum quality score"
          value={minScore}
          onChange={(e) => {
            setMinScore(Number(e.target.value));
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value={0}>Any Quality Score</option>
          <option value={80}>Score 80+</option>
          <option value={90}>Score 90+</option>
        </select>
      </div>

      {/* Table */}
      {paginated.length === 0 ? (
        <EmptyState
          title="No historical reviews match"
          description="Try expanding the date range or lowering the minimum quality score filter."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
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
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginated.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-slate-50/70 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => navigate('pr-detail', row.prId)}
                        className="inline-flex items-center gap-1 hover:text-blue-700"
                      >
                        #{row.prNumber}
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                      </button>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 max-w-xs truncate">
                      {row.prTitle}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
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
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {row.reviewerName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDuration(row.reviewDurationSec)}
                    </td>
                    <td className="py-3 px-4 text-right text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatRelativeTime(row.reviewedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
    </div>
  );
};
