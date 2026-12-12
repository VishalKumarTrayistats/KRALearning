import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RotateCcw, Search, ShieldCheck, Trash2, X, XCircle } from 'lucide-react';
import type { RecommendationDecision, RecommendationDecisionStatus } from '../../shared/types';
import { useApp } from '../context/AppContext';
import { formatRelativeTime } from '../utils/formatters';

interface DecisionMemoryDrawerProps {
  open: boolean;
  repoFullName?: string;
  blockedTitles?: string[];
  onClose: () => void;
}

const STATUS_META: Record<
  RecommendationDecisionStatus,
  { label: string; badgeClass: string }
> = {
  applied_by_dev: {
    label: 'Adopted by Dev',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  recommended: {
    label: 'Recommended',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  rejected_false_positive: {
    label: 'False Positive',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export const DecisionMemoryDrawer: React.FC<DecisionMemoryDrawerProps> = ({
  open,
  repoFullName,
  blockedTitles = [],
  onClose,
}) => {
  const {
    recommendationDecisions,
    updateRecommendationDecisionStatus,
    deleteRecommendationDecision,
    pushToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | RecommendationDecisionStatus>('all');
  const [scopeOnlyCurrentRepo, setScopeOnlyCurrentRepo] = useState(Boolean(repoFullName));

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const filteredDecisions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const normRepo = (repoFullName || '').trim().toLowerCase();

    return recommendationDecisions.filter((d: RecommendationDecision) => {
      const dRepo = (d.repoFullName || '').trim().toLowerCase();
      if (scopeOnlyCurrentRepo && normRepo && dRepo !== normRepo) {
        return false;
      }
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (
        q &&
        !(d.title || '').toLowerCase().includes(q) &&
        !(d.filePath || '').toLowerCase().includes(q) &&
        !(d.decisionSummary || '').toLowerCase().includes(q) &&
        !dRepo.includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [recommendationDecisions, search, statusFilter, scopeOnlyCurrentRepo, repoFullName]);

  const counts = useMemo(() => {
    const normRepo = (repoFullName || '').trim().toLowerCase();
    const base =
      scopeOnlyCurrentRepo && normRepo
        ? recommendationDecisions.filter((d) => d.repoFullName.trim().toLowerCase() === normRepo)
        : recommendationDecisions;
    return {
      all: base.length,
      applied_by_dev: base.filter((d) => d.status === 'applied_by_dev').length,
      recommended: base.filter((d) => d.status === 'recommended').length,
      rejected_false_positive: base.filter((d) => d.status === 'rejected_false_positive').length,
    };
  }, [recommendationDecisions, scopeOnlyCurrentRepo, repoFullName]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="decision-memory-drawer-title"
      data-testid="decision-memory-drawer"
    >
      <div className="bg-white w-full max-w-2xl h-full shadow-2xl flex flex-col border-l border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="decision-memory-drawer-title"
              className="text-base font-bold text-slate-900 flex items-center gap-2"
            >
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              AI Decision Memory &amp; Anti-Flip-Flop Ledger
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Inspect, filter, or reset remembered decisions so the AI never contradicts changes your team already adopted.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Decision Memory drawer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Blocked Contradictions Callout (when applicable on this PR) */}
        {blockedTitles.length > 0 && (
          <div className="mx-6 mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
            <p className="font-semibold">
              Protected this PR from {blockedTitles.length} flip-flop contradiction(s):
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
              {blockedTitles.map((title, idx) => (
                <li key={idx}>{title}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Controls: Search + Scope + Segmented Status Filter */}
        <div className="px-6 py-4 border-b border-slate-100 space-y-3 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search decisions by title, file, or rule..."
                aria-label="Search AI decision memory"
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>
            {repoFullName && (
              <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={scopeOnlyCurrentRepo}
                  onChange={(e) => setScopeOnlyCurrentRepo(e.target.checked)}
                  className="accent-blue-600"
                />
                <span>This repo only</span>
              </label>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Filter decisions by status"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto"
          >
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'applied_by_dev', label: `Adopted (${counts.applied_by_dev})` },
                { id: 'recommended', label: `Recommended (${counts.recommended})` },
                { id: 'rejected_false_positive', label: `False Positives (${counts.rejected_false_positive})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Decision List */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {filteredDecisions.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">No stored decisions match</p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                As the AI reviews PRs and your team adopts fixes or dismisses false positives, remembered patterns appear here to prevent future flip-flops.
              </p>
            </div>
          ) : (
            filteredDecisions.map((decision) => {
              const meta = STATUS_META[decision.status] ?? STATUS_META.recommended;
              return (
                <article
                  key={decision.id}
                  className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-white"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900">{decision.title}</h3>
                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500 mt-1">
                        <span className="font-mono text-slate-700">{decision.repoFullName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{decision.filePath}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{decision.category.replace('_', ' ')}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatRelativeTime(decision.updatedAt)}</span>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {decision.decisionSummary}
                  </p>

                  {decision.recommendedSnippet && (
                    <pre className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-slate-800 overflow-x-auto max-h-28">
                      {decision.recommendedSnippet}
                    </pre>
                  )}

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      {decision.status !== 'applied_by_dev' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateRecommendationDecisionStatus(decision.id, 'applied_by_dev')
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Mark Adopted
                        </button>
                      )}
                      {decision.status !== 'rejected_false_positive' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateRecommendationDecisionStatus(
                              decision.id,
                              'rejected_false_positive',
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          False Positive
                        </button>
                      )}
                      {decision.status !== 'recommended' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateRecommendationDecisionStatus(decision.id, 'recommended')
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reset to Recommended
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        deleteRecommendationDecision(decision.id);
                        pushToast({
                          type: 'info',
                          title: 'Decision Removed',
                          description: `AI can now revisit "${decision.title}" on future scans.`,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Allow AI to Revisit
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
