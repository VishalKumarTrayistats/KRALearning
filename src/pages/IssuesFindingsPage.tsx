import React, { useMemo, useState } from 'react';
import { CheckCircle2, Code2, ExternalLink, RotateCcw, X, XCircle } from 'lucide-react';
import type { FindingCategory, FindingStatus, Severity } from '../../shared/types';
import { IssuesLoadingScene } from '../components/LoadingScenes';
import { ReviewFindingCard } from '../components/ReviewFindingCard';
import { PageVisualBanner } from '../components/VisualAssets';
import {
  EmptyState,
  Pagination,
  SearchInput,
  SeverityBadge,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatRelativeTime } from '../utils/formatters';

const PAGE_SIZE = 6;

export const IssuesFindingsPage: React.FC = () => {
  const {
    findings,
    repositories,
    workspaceHydrating,
    navigate,
    setPrDetailTab,
    updateFindingStatus,
    bulkUpdateFindingStatus,
    addFindingNote,
    pushToast,
  } = useApp();
  const [repoFilter, setRepoFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | Severity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FindingCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FindingStatus>('open');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return findings.filter((f) => {
      if (repoFilter !== 'all' && f.repoId !== repoFilter) return false;
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (
        q &&
        !f.title.toLowerCase().includes(q) &&
        !f.description.toLowerCase().includes(q) &&
        !f.filePath.toLowerCase().includes(q) &&
        !f.repoName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [findings, repoFilter, severityFilter, categoryFilter, statusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const inspectedFinding = findings.find((f) => f.id === inspectedId) ?? null;

  const selectedVisibleIds = useMemo(
    () => filtered.filter((f) => selectedIds[f.id]).map((f) => f.id),
    [filtered, selectedIds],
  );
  const allOnPageSelected =
    paginated.length > 0 && paginated.every((f) => Boolean(selectedIds[f.id]));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleSelectPage = () => {
    if (allOnPageSelected) {
      setSelectedIds((prev) => {
        const next = { ...prev };
        for (const f of paginated) delete next[f.id];
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = { ...prev };
        for (const f of paginated) next[f.id] = true;
        return next;
      });
    }
  };

  const handleBulkStatus = async (status: FindingStatus) => {
    if (selectedVisibleIds.length === 0) return;
    await bulkUpdateFindingStatus(selectedVisibleIds, status);
    setSelectedIds({});
  };

  if (workspaceHydrating && findings.length === 0) {
    return <IssuesLoadingScene />;
  }

  return (
    <div>
      <PageVisualBanner
        visual="cleanShield"
        alt="Verified code security and reliability shield"
        eyebrow="Security & Reliability Triage"
        title="Issues & Findings"
        description="Inspect vulnerabilities, reliability bottlenecks, and architecture risks detected by deterministic AST checks and two-pass Gemini review."
        meta={
          <span className="tabular-nums font-medium">
            {filtered.length} matching · {findings.filter((f) => f.status === 'open').length} open total
          </span>
        }
      />

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row gap-3 mb-5">
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search findings by title, file path, or description..."
          ariaLabel="Search issues and findings"
          className="flex-1"
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter findings by repository"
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
            aria-label="Filter findings by severity"
            value={severityFilter}
            onChange={(e) => {
              setSeverityFilter(e.target.value as 'all' | Severity);
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">All Severity</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
            <option value="informational">Informational</option>
          </select>

          <select
            aria-label="Filter findings by category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as 'all' | FindingCategory);
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="all">All Categories</option>
            <option value="security">Security</option>
            <option value="reliability">Reliability</option>
            <option value="correctness">Correctness</option>
            <option value="scalability">Scalability</option>
            <option value="performance">Performance</option>
            <option value="architecture">Architecture</option>
            <option value="maintainability">Maintainability</option>
            <option value="testing">Testing</option>
            <option value="observability">Observability</option>
            <option value="code_style">Code Style</option>
          </select>

          <select
            aria-label="Filter findings by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | FindingStatus);
              setPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
          >
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
            <option value="false_positive">False Positive</option>
            <option value="all">All Statuses</option>
          </select>
        </div>
      </div>

      {/* Bulk Selection & Triage Bar */}
      {paginated.length > 0 && (
        <div className="mb-3 flex items-center justify-between gap-3 flex-wrap">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={allOnPageSelected}
              onChange={toggleSelectPage}
              aria-label="Select all findings on this page"
              className="w-4 h-4 rounded accent-blue-600 cursor-pointer"
            />
            <span>
              Select page ({paginated.length}) · <span className="tabular-nums">{filtered.length}</span> total matching
            </span>
          </label>

          {selectedVisibleIds.length > 0 && (
            <div
              data-testid="issues-bulk-triage-bar"
              className="flex items-center gap-2 flex-wrap bg-slate-900 text-white px-3.5 py-2 rounded-xl text-xs"
            >
              <span className="font-semibold tabular-nums">
                {selectedVisibleIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => void handleBulkStatus('resolved')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Mark Resolved
              </button>
              <button
                type="button"
                onClick={() => void handleBulkStatus('false_positive')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-100 bg-slate-700 hover:bg-slate-600 rounded-md whitespace-nowrap"
              >
                <XCircle className="w-3.5 h-3.5" />
                False Positive
              </button>
              <button
                type="button"
                onClick={() => void handleBulkStatus('open')}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reopen
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds({})}
                className="px-2 py-1 text-xs text-slate-300 hover:text-white"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {/* Findings List */}
      {paginated.length === 0 ? (
        <EmptyState
          title="No findings match these filters"
          description="Adjust severity, repository, or status filters to inspect resolved or archived findings."
          action={
            <button
              type="button"
              onClick={() => {
                setRepoFilter('all');
                setSeverityFilter('all');
                setCategoryFilter('all');
                setStatusFilter('all');
                setSearch('');
              }}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg"
            >
              Show All Findings
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {paginated.map((f) => (
            <div
              key={f.id}
              className={`bg-white border rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                selectedIds[f.id]
                  ? 'border-blue-300 bg-blue-50/20'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedIds[f.id])}
                    onChange={() => toggleSelectOne(f.id)}
                    aria-label={`Select finding ${f.title}`}
                    className="w-4 h-4 rounded accent-blue-600 cursor-pointer shrink-0"
                  />
                  <SeverityBadge severity={f.severity} />
                  <button
                    type="button"
                    onClick={() => setInspectedId(f.id)}
                    className="text-sm font-bold text-slate-900 hover:text-blue-700 text-left"
                  >
                    {f.title}
                  </button>
                  <span className="text-xs text-slate-400 font-mono">{f.id}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1.5">
                  <span className="font-mono text-slate-700">{f.repoName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{f.filePath}:{f.lineNumber}</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => navigate('pr-detail', f.prId)}
                    className="font-mono text-blue-600 hover:underline tabular-nums"
                  >
                    PR #{f.prNumber}
                  </button>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{f.category.replace('_', ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatRelativeTime(f.detectedAt)}</span>
                </div>
                <p className="text-sm text-slate-600 mt-2 line-clamp-2">{f.description}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setInspectedId(f.id)}
                  aria-label={`Inspect finding ${f.title}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  Inspect
                </button>
                {f.status === 'open' ? (
                  <button
                    type="button"
                    onClick={() => void updateFindingStatus(f.id, 'resolved')}
                    className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg whitespace-nowrap"
                  >
                    Resolve
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void updateFindingStatus(f.id, 'open')}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                  >
                    Reopen
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />

      {/* Finding Inspection Drawer */}
      {inspectedFinding && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finding-drawer-title"
        >
          <div className="bg-slate-50 w-full max-w-xl h-full shadow-2xl flex flex-col border-l border-slate-200">
            <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h2 id="finding-drawer-title" className="text-base font-bold text-slate-900 truncate">
                  Finding {inspectedFinding.id}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setInspectedId(null);
                    navigate('pr-detail', inspectedFinding.prId);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline mt-0.5"
                >
                  Open in PR #{inspectedFinding.prNumber}
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setInspectedId(null)}
                aria-label="Close finding drawer"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <ReviewFindingCard
                finding={inspectedFinding}
                defaultExpanded
                onJumpToDiff={(target) => {
                  setInspectedId(null);
                  setPrDetailTab('files');
                  navigate('pr-detail', target.prId);
                }}
                onCopyFeedback={(msg) =>
                  pushToast({ type: 'success', title: 'Copied', description: msg })
                }
                onStatusChange={(id, st) => void updateFindingStatus(id, st)}
                onAddNote={(id, note) => void addFindingNote(id, note)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
