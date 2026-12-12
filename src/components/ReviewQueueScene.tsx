import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Cpu,
  Layers,
  Loader2,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import { useApp, type ReviewQueueJobItem } from '../context/AppContext';
import { formatDuration, formatRelativeTime } from '../utils/formatters';
import { CodeComparisonBlock } from './CodeComparisonBlock';

function formatStageLabel(stage: ReviewQueueJobItem['stage']): string {
  switch (stage) {
    case 'queued':
      return 'Queued';
    case 'fetching_github':
      return 'Fetching Diff';
    case 'static_scan':
      return 'Outage & AST Scan';
    case 'ai_review':
      return 'Gemini Review';
    case 'verifying':
      return 'Pass-2 Verify';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'superseded':
      return 'Coalesced';
    case 'cancelled':
      return 'Cancelled';
  }
}

function stageProgressPct(stage: ReviewQueueJobItem['stage']): number {
  switch (stage) {
    case 'queued':
      return 8;
    case 'fetching_github':
      return 28;
    case 'static_scan':
      return 50;
    case 'ai_review':
      return 74;
    case 'verifying':
      return 92;
    case 'completed':
      return 100;
    default:
      return 100;
  }
}

export const ReviewQueuePanel: React.FC<{
  compact?: boolean;
  onOpenPr?: (prId: string) => void;
}> = ({ compact = false, onOpenPr }) => {
  const {
    reviewJobs,
    queueMetrics,
    refreshQueueSnapshot,
    cancelQueuedJob,
    navigate,
  } = useApp();

  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  const [selectedFindingIdx, setSelectedFindingIdx] = useState(0);

  const maxSlots = Math.min(2, Math.max(1, queueMetrics?.maxConcurrency ?? 2));
  const activeJobs = reviewJobs.filter((j) => j.status === 'processing').slice(0, maxSlots);
  const queuedJobs = reviewJobs.filter((j) => j.status === 'queued');
  const recentJobs = reviewJobs
    .filter((j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled')
    .slice(0, compact ? 3 : 6);

  const slots = Array.from({ length: maxSlots }, (_, idx) => activeJobs[idx] ?? null);
  const jobsWithLivePreview = activeJobs.filter((j) => j.previewFindings && j.previewFindings.length > 0);
  const expandedPreviewJob =
    expandedJobId === '__collapsed__'
      ? null
      : (jobsWithLivePreview.find((j) => j.id === expandedJobId) ?? jobsWithLivePreview[0] ?? null);

  const handleOpenPr = (job: ReviewQueueJobItem) => {
    if (!job.resultPrId) return;
    if (onOpenPr) {
      onOpenPr(job.resultPrId);
    } else {
      navigate('pr-detail', job.resultPrId);
    }
  };

  return (
    <section
      aria-label="Live PR review queue"
      className="bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              activeJobs.length > 0 ? 'bg-blue-600 animate-pulse' : 'bg-emerald-500'
            }`}
          />
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Review Queue Scene
              <span className="ml-2 text-xs font-mono font-medium text-slate-500 tabular-nums">
                {activeJobs.length}/{maxSlots} active · {queuedJobs.length} waiting
              </span>
            </h2>
            <p className="text-xs text-slate-500">
              Fair-share bounded concurrency runs at most {maxSlots} PR reviews at once (1 per repo when others wait)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
          <span className="hidden sm:inline font-mono">
            {queueMetrics?.processedCount ?? 0} processed
            {queueMetrics?.avgProcessingMs ? ` · avg ${formatDuration(Math.round(queueMetrics.avgProcessingMs / 1000))}` : ''}
          </span>
          <button
            type="button"
            onClick={() => void refreshQueueSnapshot()}
            aria-label="Refresh review queue"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* 2 Concurrent Worker Slots */}
      <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5 bg-slate-50/50 border-b border-slate-200">
        {slots.map((job, idx) => (
          <div
            key={`slot-${idx}`}
            className={`rounded-lg border p-3.5 bg-white transition-colors ${
              job ? 'border-blue-200' : 'border-slate-200 border-dashed'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs mb-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <Cpu className={`w-3.5 h-3.5 ${job ? 'text-blue-600' : 'text-slate-400'}`} />
                Worker Slot {idx + 1}
              </span>
              {job ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-blue-700">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {formatStageLabel(job.stage)}
                </span>
              ) : (
                <span className="text-[11px] text-slate-400 font-medium">Idle · Ready</span>
              )}
            </div>

            {job ? (
              <div className="space-y-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-mono text-xs font-semibold text-slate-500 shrink-0 tabular-nums">
                    {job.prNumber > 0 ? `#${job.prNumber}` : 'Branch'}
                  </span>
                  <p className="text-xs font-semibold text-slate-900 truncate">{job.prTitle}</p>
                </div>
                <p className="text-[11px] text-slate-500 truncate font-mono">{job.repository}</p>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 rounded-full transition-all duration-300"
                    style={{ width: `${stageProgressPct(job.stage)}%` }}
                  />
                </div>
                {job.stageMessage && (
                  <p className="text-[11px] text-slate-500 truncate">{job.stageMessage}</p>
                )}
                {job.previewFindings && job.previewFindings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const isCurrentlyOpen = expandedPreviewJob?.id === job.id;
                      setExpandedJobId(isCurrentlyOpen ? '__collapsed__' : job.id);
                      setSelectedFindingIdx(0);
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 hover:text-blue-800 pt-0.5"
                  >
                    {expandedPreviewJob?.id === job.id ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <Code2 className="w-3.5 h-3.5" />
                    {job.previewFindings.length} live Static &amp; AST finding(s) streamed
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-2">
                Waiting for next queued PR or branch analysis task.
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Live Streaming Code Suggestions During Active Queue Execution */}
      {expandedPreviewJob && expandedPreviewJob.previewFindings && expandedPreviewJob.previewFindings.length > 0 && (
        <div
          data-testid="sse-live-preview-panel"
          className="p-4 sm:px-5 bg-white border-b border-slate-200 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <Code2 className="w-4 h-4 text-blue-600 shrink-0" />
              <p className="text-xs font-bold text-slate-900 truncate">
                Live SSE Preview (0-Token Static &amp; AST) · {expandedPreviewJob.prTitle}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {expandedPreviewJob.previewFindings.length} finding(s) streamed while Gemini finishes
            </span>
          </div>

          {expandedPreviewJob.previewFindings.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {expandedPreviewJob.previewFindings.map((pf, idx) => {
                const isSelected =
                  idx === Math.min(selectedFindingIdx, expandedPreviewJob.previewFindings!.length - 1);
                const sevDot =
                  pf.severity === 'critical'
                    ? 'bg-red-500'
                    : pf.severity === 'high'
                      ? 'bg-orange-500'
                      : 'bg-amber-400';
                return (
                  <button
                    key={pf.id}
                    type="button"
                    onClick={() => setSelectedFindingIdx(idx)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${sevDot}`} />
                    <span className="font-mono tabular-nums">{idx + 1}.</span>
                    <span>{pf.title}</span>
                    <span className={`font-mono text-[10px] ${isSelected ? 'text-slate-300' : 'text-slate-400'}`}>
                      :{pf.lineNumber}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <CodeComparisonBlock
            finding={
              expandedPreviewJob.previewFindings[
                Math.min(selectedFindingIdx, expandedPreviewJob.previewFindings.length - 1)
              ]
            }
            compact
          />
        </div>
      )}

      {/* Waiting Queue */}
      {queuedJobs.length > 0 && (
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <div className="px-5 py-2 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500 flex items-center justify-between">
            <span>Waiting in Queue ({queuedJobs.length})</span>
            <span>Starts automatically when Worker 1 or 2 finishes</span>
          </div>
          {queuedJobs.map((job, idx) => (
            <div
              key={job.id}
              className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-6 h-6 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-mono text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                  {job.queuePosition ?? idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    <span className="font-mono text-slate-500 mr-1.5">
                      {job.prNumber > 0 ? `#${job.prNumber}` : 'Branch'}
                    </span>
                    {job.prTitle}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate font-mono">
                    {job.repository} · priority {job.priority}
                    {job.estimatedWaitMs
                      ? ` · ~${Math.max(1, Math.round(job.estimatedWaitMs / 1000))}s wait`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                  <Clock className="w-3 h-3" />
                  Queued
                </span>
                <button
                  type="button"
                  onClick={() => void cancelQueuedJob(job.id)}
                  className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
                >
                  Cancel
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Recent Completed / Failed Runs */}
      {recentJobs.length > 0 ? (
        <div className="divide-y divide-slate-100">
          <div className="px-5 py-2 bg-white text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Recent Queue Activity
          </div>
          {recentJobs.map((job) => (
            <div
              key={job.id}
              className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {job.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                )}
                <span className="font-mono text-slate-500 shrink-0 tabular-nums">
                  {job.prNumber > 0 ? `#${job.prNumber}` : 'Branch'}
                </span>
                <span className="font-medium text-slate-800 truncate">{job.prTitle}</span>
                <span className="hidden sm:inline font-mono text-[11px] text-slate-400 truncate">
                  {job.repository}
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0 tabular-nums">
                {job.cacheHit && (
                  <span className="text-[11px] font-medium text-blue-700">SHA cache</span>
                )}
                {job.durationMs && (
                  <span className="font-mono text-[11px] text-slate-500">
                    {formatDuration(Math.max(1, Math.round(job.durationMs / 1000)))}
                  </span>
                )}
                <span className="text-[11px] text-slate-400">
                  {formatRelativeTime(job.completedAt || job.createdAt)}
                </span>
                {job.resultPrId && (
                  <button
                    type="button"
                    onClick={() => handleOpenPr(job)}
                    className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700"
                  >
                    Inspect
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        activeJobs.length === 0 &&
        queuedJobs.length === 0 && (
          <div className="px-5 py-5 text-center text-xs text-slate-500">
            Queue is idle. Submit or batch-queue pull requests and up to {maxSlots} will analyze in parallel while others wait cleanly in line.
          </div>
        )
      )}
    </section>
  );
};

export const ReviewQueueDrawer: React.FC = () => {
  const { queueDrawerOpen, setQueueDrawerOpen, navigate } = useApp();

  if (!queueDrawerOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="queue-drawer-title"
    >
      <div className="bg-slate-50 w-full max-w-2xl h-full shadow-2xl flex flex-col border-l border-slate-200">
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-blue-600" />
            <div>
              <h2 id="queue-drawer-title" className="text-base font-bold text-slate-900">
                PR Review Queue &amp; Workers
              </h2>
              <p className="text-xs text-slate-500">
                Real-time job execution capped at 2 concurrent PR reviews
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setQueueDrawerOpen(false)}
            aria-label="Close queue drawer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <ReviewQueuePanel
            onOpenPr={(prId) => {
              setQueueDrawerOpen(false);
              navigate('pr-detail', prId);
            }}
          />
        </div>
      </div>
    </div>
  );
};
