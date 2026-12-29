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
import { useApp } from '../../context/AppContext.jsx';
import { formatDuration, formatRelativeTime } from '../../utils/formatters.js';
import { CodeComparisonBlock } from './CodeComparisonBlock.jsx';

function formatStageLabel(stage) {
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

function stageProgressPct(stage) {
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

export const ReviewQueuePanel = ({ compact = false, onOpenPr }) => {
  const {
    reviewJobs,
    queueMetrics,
    refreshQueueSnapshot,
    cancelQueuedJob,
    navigate,
  } = useApp();

  const [expandedJobId, setExpandedJobId] = useState(null);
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

  const handleOpenPr = (job) => {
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
      className="bg-base-100 border border-base-300 rounded-xl overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-base-300 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              activeJobs.length > 0 ? 'bg-primary animate-pulse' : 'bg-success'
            }`}
          />
          <div>
            <h2 className="text-sm font-bold text-base-content">
              Review Queue Scene
              <span className="ml-2 text-xs font-mono font-medium text-base-content/60 tabular-nums">
                {activeJobs.length}/{maxSlots} active · {queuedJobs.length} waiting
              </span>
            </h2>
            <p className="text-xs text-base-content/60">
              Fair-share bounded concurrency runs at most {maxSlots} PR reviews at once (1 per repo when others wait)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-base-content/60 tabular-nums">
          <span className="hidden sm:inline font-mono">
            {queueMetrics?.processedCount ?? 0} processed
            {queueMetrics?.avgProcessingMs ? ` · avg ${formatDuration(Math.round(queueMetrics.avgProcessingMs / 1000))}` : ''}
          </span>
          <button
            type="button"
            onClick={() => void refreshQueueSnapshot()}
            aria-label="Refresh review queue"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-base-content/80 bg-base-100 border border-base-300 hover:bg-base-200 rounded-lg"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* 2 Concurrent Worker Slots */}
      <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-3.5 bg-base-200/50 border-b border-base-300">
        {slots.map((job, idx) => (
          <div
            key={`slot-${idx}`}
            className={`rounded-lg border p-3.5 bg-base-100 transition-colors ${
              job ? 'border-primary/40' : 'border-base-300 border-dashed'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs mb-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-base-content/80">
                <Cpu className={`w-3.5 h-3.5 ${job ? 'text-primary' : 'text-base-content/40'}`} />
                Worker Slot {idx + 1}
              </span>
              {job ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-primary">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {formatStageLabel(job.stage)}
                </span>
              ) : (
                <span className="text-[11px] text-base-content/50 font-medium">Idle · Ready</span>
              )}
            </div>

            {job ? (
              <div className="space-y-2">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-mono text-xs font-semibold text-base-content/60 shrink-0 tabular-nums">
                    {job.prNumber > 0 ? `#${job.prNumber}` : 'Branch'}
                  </span>
                  <p className="text-xs font-semibold text-base-content truncate">{job.prTitle}</p>
                </div>
                <p className="text-[11px] text-base-content/60 truncate font-mono">{job.repository}</p>
                <div className="h-1.5 w-full bg-base-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-300"
                    style={{ width: `${stageProgressPct(job.stage)}%` }}
                  />
                </div>
                {job.stageMessage && (
                  <p className="text-[11px] text-base-content/60 truncate">{job.stageMessage}</p>
                )}
                {job.previewFindings && job.previewFindings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const isCurrentlyOpen = expandedPreviewJob?.id === job.id;
                      setExpandedJobId(isCurrentlyOpen ? '__collapsed__' : job.id);
                      setSelectedFindingIdx(0);
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary hover:underline pt-0.5"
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
              <p className="text-xs text-base-content/50 py-2">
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
          className="p-4 sm:px-5 bg-base-100 border-b border-base-300 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-success animate-pulse shrink-0" />
              <Code2 className="w-4 h-4 text-primary shrink-0" />
              <p className="text-xs font-bold text-base-content truncate">
                Live SSE Preview (0-Token Static &amp; AST) · {expandedPreviewJob.prTitle}
              </p>
            </div>
            <span className="text-[11px] font-mono text-base-content/60">
              {expandedPreviewJob.previewFindings.length} finding(s) streamed while Gemini finishes
            </span>
          </div>

          {expandedPreviewJob.previewFindings.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {expandedPreviewJob.previewFindings.map((pf, idx) => {
                const isSelected =
                  idx === Math.min(selectedFindingIdx, expandedPreviewJob.previewFindings.length - 1);
                const sevDot =
                  pf.severity === 'critical'
                    ? 'bg-error'
                    : pf.severity === 'high'
                      ? 'bg-warning'
                      : 'bg-warning/70';
                return (
                  <button
                    key={pf.id}
                    type="button"
                    onClick={() => setSelectedFindingIdx(idx)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-neutral text-neutral-content border-neutral'
                        : 'bg-base-200 text-base-content/80 border-base-300 hover:bg-base-300/60'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${sevDot}`} />
                    <span className="font-mono tabular-nums">{idx + 1}.</span>
                    <span>{pf.title}</span>
                    <span className={`font-mono text-[10px] ${isSelected ? 'text-neutral-content/70' : 'text-base-content/50'}`}>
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
        <div className="divide-y divide-base-200 border-b border-base-300">
          <div className="px-5 py-2 bg-base-200 text-[11px] font-semibold uppercase tracking-wide text-base-content/60 flex items-center justify-between">
            <span>Waiting in Queue ({queuedJobs.length})</span>
            <span>Starts automatically when Worker 1 or 2 finishes</span>
          </div>
          {queuedJobs.map((job, idx) => (
            <div
              key={job.id}
              className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-base-200/60"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-6 h-6 rounded-md bg-warning/10 border border-warning/30 text-warning font-mono text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                  {job.queuePosition ?? idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-base-content truncate">
                    <span className="font-mono text-base-content/60 mr-1.5">
                      {job.prNumber > 0 ? `#${job.prNumber}` : 'Branch'}
                    </span>
                    {job.prTitle}
                  </p>
                  <p className="text-[11px] text-base-content/60 truncate font-mono">
                    {job.repository} · priority {job.priority}
                    {job.estimatedWaitMs
                      ? ` · ~${Math.max(1, Math.round(job.estimatedWaitMs / 1000))}s wait`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-warning">
                  <Clock className="w-3 h-3" />
                  Queued
                </span>
                <button
                  type="button"
                  onClick={() => void cancelQueuedJob(job.id)}
                  className="px-2 py-1 text-[11px] font-medium text-base-content/80 bg-base-100 border border-base-300 hover:bg-base-200 rounded-md"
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
        <div className="divide-y divide-base-200">
          <div className="px-5 py-2 bg-base-100 text-[11px] font-semibold uppercase tracking-wide text-base-content/50">
            Recent Queue Activity
          </div>
          {recentJobs.map((job) => (
            <div
              key={job.id}
              className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-base-200/60"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {job.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-error shrink-0" />
                )}
                <span className="font-mono text-base-content/60 shrink-0 tabular-nums">
                  {job.prNumber > 0 ? `#${job.prNumber}` : 'Branch'}
                </span>
                <span className="font-medium text-base-content/90 truncate">{job.prTitle}</span>
                <span className="hidden sm:inline font-mono text-[11px] text-base-content/50 truncate">
                  {job.repository}
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0 tabular-nums">
                {job.cacheHit && (
                  <span className="text-[11px] font-medium text-primary">SHA cache</span>
                )}
                {job.durationMs && (
                  <span className="font-mono text-[11px] text-base-content/60">
                    {formatDuration(Math.max(1, Math.round(job.durationMs / 1000)))}
                  </span>
                )}
                <span className="text-[11px] text-base-content/50">
                  {formatRelativeTime(job.completedAt || job.createdAt)}
                </span>
                {job.resultPrId && (
                  <button
                    type="button"
                    onClick={() => handleOpenPr(job)}
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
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
          <div className="px-5 py-5 text-center text-xs text-base-content/60">
            Queue is idle. Submit or batch-queue pull requests and up to {maxSlots} will analyze in parallel while others wait cleanly in line.
          </div>
        )
      )}
    </section>
  );
};

export const ReviewQueueDrawer = () => {
  const { queueDrawerOpen, setQueueDrawerOpen, navigate } = useApp();

  if (!queueDrawerOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-neutral/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="queue-drawer-title"
    >
      <div className="bg-base-200 w-full max-w-2xl h-full shadow-2xl flex flex-col border-l border-base-300">
        <div className="px-6 py-4 bg-base-100 border-b border-base-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-primary" />
            <div>
              <h2 id="queue-drawer-title" className="text-base font-bold text-base-content">
                PR Review Queue &amp; Workers
              </h2>
              <p className="text-xs text-base-content/60">
                Real-time job execution capped at 2 concurrent PR reviews
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setQueueDrawerOpen(false)}
            aria-label="Close queue drawer"
            className="p-1.5 rounded-lg text-base-content/50 hover:text-base-content hover:bg-base-200"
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
