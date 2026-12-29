import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RotateCcw, Search, ShieldCheck, Trash2, X, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { formatRelativeTime } from '../../utils/formatters.js';

const STATUS_META = {
  applied_by_dev: {
    label: 'Adopted by Dev',
    badgeClass: 'bg-success/10 text-success border-success/30',
  },
  recommended: {
    label: 'Recommended',
    badgeClass: 'bg-primary/10 text-primary border-primary/30',
  },
  rejected_false_positive: {
    label: 'False Positive',
    badgeClass: 'bg-base-200 text-base-content/75 border-base-300',
  },
};

export const DecisionMemoryDrawer = ({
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
  const [statusFilter, setStatusFilter] = useState('all');
  const [scopeOnlyCurrentRepo, setScopeOnlyCurrentRepo] = useState(Boolean(repoFullName));

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e) => {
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

    return recommendationDecisions.filter((d) => {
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
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="decision-memory-drawer-title"
      data-testid="decision-memory-drawer"
    >
      <div className="bg-base-100 text-base-content w-full max-w-2xl h-full shadow-2xl flex flex-col border-l border-base-300">
        {/* Header */}
        <div className="px-6 py-4 border-b border-base-300 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="decision-memory-drawer-title"
              className="text-base font-bold text-base-content flex items-center gap-2"
            >
              <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
              AI Decision Memory &amp; Anti-Flip-Flop Ledger
            </h2>
            <p className="text-xs text-base-content/60 mt-1">
              Inspect, filter, or reset remembered decisions so the AI never contradicts changes your team already adopted.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Decision Memory drawer"
            className="btn btn-ghost btn-xs btn-square text-base-content/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Blocked Contradictions Callout (when applicable on this PR) */}
        {blockedTitles.length > 0 && (
          <div className="mx-6 mt-4 p-3 rounded-lg bg-warning/10 border border-warning/30 text-xs text-base-content space-y-1">
            <p className="font-semibold text-warning">
              Protected this PR from {blockedTitles.length} flip-flop contradiction(s):
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-base-content/85">
              {blockedTitles.map((title, idx) => (
                <li key={idx}>{title}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Controls: Search + Scope + Segmented Status Filter */}
        <div className="px-6 py-4 border-b border-base-200 space-y-3 bg-base-200/50">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-base-content/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search decisions by title, file, or rule..."
                aria-label="Search AI decision memory"
                className="input input-bordered input-sm w-full pl-9 text-xs bg-base-100"
              />
            </div>
            {repoFullName && (
              <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-base-content/80 bg-base-100 border border-base-300 rounded-lg cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={scopeOnlyCurrentRepo}
                  onChange={(e) => setScopeOnlyCurrentRepo(e.target.checked)}
                  className="checkbox checkbox-primary checkbox-xs"
                />
                <span>This repo only</span>
              </label>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Filter decisions by status"
            className="flex items-center gap-1 p-1 bg-base-200 border border-base-300 rounded-lg overflow-x-auto"
          >
            {(
              [
                { id: 'all', label: `All (${counts.all})` },
                { id: 'applied_by_dev', label: `Adopted (${counts.applied_by_dev})` },
                { id: 'recommended', label: `Recommended (${counts.recommended})` },
                { id: 'rejected_false_positive', label: `False Positives (${counts.rejected_false_positive})` },
              ]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  statusFilter === tab.id
                    ? 'bg-base-100 text-base-content shadow-2xs font-semibold'
                    : 'text-base-content/65 hover:text-base-content'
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
            <div className="border border-dashed border-base-300 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-base-content">No stored decisions match</p>
              <p className="text-xs text-base-content/60 max-w-sm mx-auto">
                As the AI reviews PRs and your team adopts fixes or dismisses false positives, remembered patterns appear here to prevent future flip-flops.
              </p>
            </div>
          ) : (
            filteredDecisions.map((decision) => {
              const meta = STATUS_META[decision.status] ?? STATUS_META.recommended;
              return (
                <article
                  key={decision.id}
                  className="border border-base-300 rounded-xl p-4 space-y-2.5 bg-base-100"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-base-content">{decision.title}</h3>
                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-base-content/60 mt-1">
                        <span className="font-mono text-base-content/80">{decision.repoFullName}</span>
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

                  <p className="text-xs text-base-content/75 leading-relaxed">
                    {decision.decisionSummary}
                  </p>

                  {decision.recommendedSnippet && (
                    <pre className="text-[11px] font-mono bg-base-200 border border-base-300 rounded-lg p-2.5 text-base-content overflow-x-auto max-h-28">
                      {decision.recommendedSnippet}
                    </pre>
                  )}

                  <div className="pt-2 border-t border-base-200 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      {decision.status !== 'applied_by_dev' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateRecommendationDecisionStatus(decision.id, 'applied_by_dev')
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-success bg-success/10 hover:bg-success/20 rounded-md whitespace-nowrap"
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-base-content/80 bg-base-200 hover:bg-base-300 rounded-md whitespace-nowrap"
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-primary bg-primary/10 hover:bg-primary/20 rounded-md whitespace-nowrap"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-error hover:bg-error/10 rounded-md whitespace-nowrap"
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
