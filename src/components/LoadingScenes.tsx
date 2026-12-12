import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Code2,
  Cpu,
  GitPullRequest,
  Loader2,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { ReviewFinding } from '../../shared/types';
import type { NavPage } from '../context/AppContext';
import { MOTION_EASE_OUT } from '../utils/motionHelpers';
import { CodeComparisonBlock } from './CodeComparisonBlock';
import { ArtSurface } from './VisualAssets';

export interface ActiveJobStageInfo {
  id: string;
  repository: string;
  prNumber: number;
  prTitle: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'superseded' | 'cancelled';
  stage:
    | 'queued'
    | 'fetching_github'
    | 'static_scan'
    | 'ai_review'
    | 'verifying'
    | 'completed'
    | 'failed'
    | 'superseded'
    | 'cancelled';
  stageMessage?: string;
  queuePosition?: number;
  estimatedWaitMs?: number;
  previewFindings?: ReviewFinding[];
}

const PIPELINE_STEPS: Array<{
  key: ActiveJobStageInfo['stage'];
  label: string;
  detail: string;
}> = [
  { key: 'queued', label: 'Queue Slot', detail: 'Max 2 concurrent PRs' },
  { key: 'fetching_github', label: 'Diff & Context', detail: 'Files & tree metadata' },
  { key: 'static_scan', label: 'Outage & AST Scan', detail: 'Timeouts, SQLi, cycles' },
  { key: 'ai_review', label: 'Gemini & Diffs', detail: 'Old vs. New code + trade-offs' },
  { key: 'verifying', label: 'Verify & Score', detail: 'Benefits, demerits & score' },
];

const STAGE_ORDER: Record<string, number> = {
  queued: 0,
  fetching_github: 1,
  static_scan: 2,
  ai_review: 3,
  verifying: 4,
  completed: 5,
  failed: 5,
  superseded: 5,
  cancelled: 5,
};

export const AppBootLoadingScene: React.FC<{
  authReady: boolean;
  githubReady: boolean;
}> = ({ authReady, githubReady }) => {
  const readyCount = Number(authReady) + Number(githubReady) + Number(authReady && githubReady);
  const progressPct = Math.max(24, Math.round((readyCount / 3) * 100));

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC] text-slate-900 px-6">
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: MOTION_EASE_OUT }}
        className="w-full max-w-sm bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-sm"
      >
        <div className="h-28 relative border-b border-slate-200/80">
          <ArtSurface
            visual="integrationsBridge"
            alt="Trayistats Read-Only Analysis Architecture"
            priority
            className="w-full h-full"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-slate-900/60 via-slate-900/15 to-transparent"
          />
          <div className="absolute bottom-3 left-4 right-4 flex items-center gap-2.5 text-white">
            <span className="w-8 h-8 rounded-lg bg-slate-900/90 border border-white/15 text-white flex items-center justify-center shrink-0">
              <Code2 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight leading-tight truncate">
                Trayistats Code Reviewer
              </p>
              <p className="text-[11px] text-slate-200 truncate">
                Preparing read-only analysis workspace
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
            <motion.div
              className="h-full rounded-full bg-slate-900"
              initial={{ width: '18%' }}
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.35, ease: MOTION_EASE_OUT }}
            />
          </div>

          <div className="space-y-2.5">
            {[
              { label: 'Workspace session & RBAC', done: authReady },
              { label: 'GitHub OAuth & live quota sync', done: githubReady },
              { label: 'Review queue workers (max 2 concurrent)', done: authReady && githubReady },
            ].map((step) => (
              <div key={step.label} className="flex items-center justify-between gap-3 text-xs">
                <span className={step.done ? 'text-slate-800 font-medium' : 'text-slate-500'}>
                  {step.label}
                </span>
                {step.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                )}
              </div>
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export const AnalysisStageScene: React.FC<{
  job: ActiveJobStageInfo;
  maxConcurrency?: number;
  activeWorkers?: number;
  onCancel?: (jobId: string) => void;
  compact?: boolean;
}> = ({ job, maxConcurrency = 2, activeWorkers = 0, onCancel, compact = false }) => {
  const [selectedPreviewIdx, setSelectedPreviewIdx] = useState(0);
  const currentIdx = STAGE_ORDER[job.stage] ?? 0;
  const isTerminalFailed = job.status === 'failed' || job.status === 'cancelled';
  const previewFindings = job.previewFindings || [];
  const activePreview =
    previewFindings[Math.min(selectedPreviewIdx, Math.max(0, previewFindings.length - 1))] ?? null;

  return (
    <div
      className={`bg-white border border-slate-200 rounded-xl ${
        compact ? 'p-4' : 'p-5'
      } space-y-3.5`}
      aria-live="polite"
      aria-label={`Analysis progress for ${job.prTitle}`}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
              job.status === 'completed'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : isTerminalFailed
                  ? 'bg-red-50 border-red-200 text-red-600'
                  : job.status === 'queued'
                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                    : 'bg-blue-50 border-blue-200 text-blue-600'
            }`}
          >
            {job.status === 'completed' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : isTerminalFailed ? (
              <XCircle className="w-4 h-4" />
            ) : job.status === 'queued' ? (
              <Clock className="w-4 h-4" />
            ) : (
              <Loader2 className="w-4 h-4 animate-spin" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono font-semibold text-slate-500 tabular-nums">
                {job.prNumber > 0 ? `#${job.prNumber}` : 'Branch'}
              </span>
              <span className="text-sm font-semibold text-slate-900 truncate">
                {job.prTitle}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {job.status === 'queued' && job.queuePosition
                ? `Queued at position #${job.queuePosition} (${activeWorkers}/${maxConcurrency} worker slots active${
                    job.estimatedWaitMs
                      ? ` · ~${Math.max(1, Math.round(job.estimatedWaitMs / 1000))}s est.`
                      : ''
                  })`
                : job.stageMessage || 'Running read-only review pipeline...'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
            {activeWorkers}/{maxConcurrency} slots
          </span>
          {job.status === 'queued' && onCancel && (
            <button
              type="button"
              onClick={() => onCancel(job.id)}
              className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* 5-Stage Pipeline Progress */}
      <div className="grid grid-cols-5 gap-1.5">
        {PIPELINE_STEPS.map((step, idx) => {
          const isDone = job.status === 'completed' || currentIdx > idx;
          const isCurrent =
            job.status !== 'completed' && !isTerminalFailed && currentIdx === idx;
          return (
            <div key={step.key} className="space-y-1.5">
              <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isTerminalFailed && idx === currentIdx
                      ? 'bg-red-500 w-full'
                      : isDone
                        ? 'bg-emerald-500 w-full'
                        : isCurrent
                          ? 'bg-blue-600 w-2/3 animate-pulse'
                          : 'w-0'
                  }`}
                />
              </div>
              {!compact && (
                <div className="min-w-0">
                  <p
                    className={`text-[11px] font-medium truncate ${
                      isDone
                        ? 'text-emerald-700'
                        : isCurrent
                          ? 'text-blue-700 font-semibold'
                          : 'text-slate-400'
                    }`}
                  >
                    {step.label}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Live Code Suggestions & Trade-Off Preview During Analysis */}
      {job.status !== 'completed' && !isTerminalFailed && activePreview && (
        <div className="pt-3 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Code2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <p className="text-xs font-bold text-slate-900">
                Live Code Suggestions ({previewFindings.length} detected so far)
              </p>
            </div>
            <span className="text-[11px] text-slate-500">
              Early static suggestions streaming while Gemini AI &amp; Pass-2 verify
            </span>
          </div>

          {previewFindings.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {previewFindings.map((pf, idx) => {
                const isSelected = idx === Math.min(selectedPreviewIdx, previewFindings.length - 1);
                return (
                  <button
                    key={pf.id}
                    type="button"
                    onClick={() => setSelectedPreviewIdx(idx)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-mono tabular-nums mr-1">{idx + 1}.</span>
                    {pf.title}
                  </button>
                );
              })}
            </div>
          )}

          <div className="text-xs text-slate-600 flex items-center justify-between gap-2 flex-wrap">
            <span className="font-semibold text-slate-800">{activePreview.title}</span>
            <span className="font-mono text-[11px] text-blue-700">
              {activePreview.filePath}:{activePreview.lineNumber}
            </span>
          </div>

          <CodeComparisonBlock finding={activePreview} compact={compact} />
        </div>
      )}
    </div>
  );
};

const Bone: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`shimmer-bone rounded ${className}`} />
);

export const DashboardLoadingScene: React.FC = () => (
  <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-2">
        <Bone className="h-7 w-40" />
        <Bone className="h-4 w-72" />
      </div>
      <div className="flex items-center gap-2">
        <Bone className="h-9 w-32 rounded-lg" />
        <Bone className="h-9 w-36 rounded-lg" />
      </div>
    </div>

    <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3">
      <Bone className="h-9 flex-1 rounded-lg" />
      <Bone className="h-9 w-28 rounded-lg" />
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <Bone className="h-3.5 w-28" />
          <Bone className="h-7 w-20" />
          <Bone className="h-3 w-36" />
        </div>
      ))}
    </div>

    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
        <Bone className="h-5 w-48" />
        <Bone className="h-8 w-56 rounded-lg" />
      </div>
      <div className="divide-y divide-slate-100">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1">
              <Bone className="h-4 w-12" />
              <Bone className="h-4 w-64" />
            </div>
            <div className="flex items-center gap-4">
              <Bone className="h-4 w-32" />
              <Bone className="h-6 w-10 rounded-md" />
              <Bone className="h-7 w-20 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <Bone className="h-5 w-40" />
        <Bone className="h-52 w-full rounded-lg" />
      </div>
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <Bone className="h-5 w-36" />
        <Bone className="h-36 w-36 rounded-full mx-auto" />
        <Bone className="h-4 w-full" />
        <Bone className="h-4 w-4/5" />
      </div>
    </div>
  </div>
);

export const PullRequestsLoadingScene: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading pull requests">
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-2">
        <Bone className="h-7 w-44" />
        <Bone className="h-4 w-80" />
      </div>
      <div className="flex items-center gap-2">
        <Bone className="h-9 w-32 rounded-lg" />
        <Bone className="h-9 w-32 rounded-lg" />
      </div>
    </div>
    <div className="flex gap-6 border-b border-slate-200 pb-3">
      {[0, 1, 2, 3, 4].map((i) => (
        <Bone key={i} className="h-4 w-20" />
      ))}
    </div>
    <div className="flex gap-3">
      <Bone className="h-9 flex-1 rounded-lg" />
      <Bone className="h-9 w-36 rounded-lg" />
      <Bone className="h-9 w-36 rounded-lg" />
    </div>
    <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="p-4 sm:px-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 flex-1">
            <Bone className="w-9 h-9 rounded-lg shrink-0" />
            <div className="space-y-2 flex-1">
              <Bone className="h-4 w-72" />
              <Bone className="h-3 w-48" />
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <Bone className="h-6 w-20 rounded-md" />
            <Bone className="h-6 w-10 rounded-md" />
            <Bone className="h-8 w-20 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const PrDetailLoadingScene: React.FC<{
  activeJob?: ActiveJobStageInfo | null;
  maxConcurrency?: number;
  activeWorkers?: number;
  onCancel?: (jobId: string) => void;
}> = ({ activeJob, maxConcurrency = 2, activeWorkers = 0, onCancel }) => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading pull request review">
    <div className="flex items-start justify-between gap-4">
      <div className="flex items-start gap-3.5">
        <Bone className="w-11 h-11 rounded-xl shrink-0" />
        <div className="space-y-2">
          <Bone className="h-7 w-96 max-w-full" />
          <Bone className="h-4 w-64" />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Bone className="h-9 w-28 rounded-lg" />
        <Bone className="h-9 w-28 rounded-lg" />
      </div>
    </div>

    {activeJob && (
      <AnalysisStageScene
        job={activeJob}
        maxConcurrency={maxConcurrency}
        activeWorkers={activeWorkers}
        onCancel={onCancel}
      />
    )}

    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-8 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2">
              <Bone className="h-3 w-20" />
              <Bone className="h-7 w-14" />
            </div>
          ))}
        </div>
        {[0, 1, 2].map((c) => (
          <div key={c} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Bone className="h-4 w-16" />
              <Bone className="h-4 w-56" />
            </div>
            <Bone className="h-3.5 w-full" />
            <Bone className="h-3.5 w-5/6" />
            <Bone className="h-24 w-full rounded-lg" />
          </div>
        ))}
      </div>
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <Bone className="h-5 w-36" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((b) => (
          <div key={b} className="space-y-1.5">
            <div className="flex justify-between">
              <Bone className="h-3 w-28" />
              <Bone className="h-3 w-10" />
            </div>
            <Bone className="h-1.5 w-full rounded-full" />
          </div>
        ))}
      </div>
    </div>
  </div>
);

export const IssuesLoadingScene: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading issues and findings">
    <div className="space-y-2">
      <Bone className="h-7 w-48" />
      <Bone className="h-4 w-96 max-w-full" />
    </div>
    <div className="flex flex-wrap gap-3">
      <Bone className="h-9 flex-1 min-w-[220px] rounded-lg" />
      <Bone className="h-9 w-36 rounded-lg" />
      <Bone className="h-9 w-32 rounded-lg" />
      <Bone className="h-9 w-32 rounded-lg" />
    </div>
    <div className="space-y-3">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 flex-1">
              <Bone className="h-5 w-16 rounded-md" />
              <Bone className="h-4 w-72" />
            </div>
            <Bone className="h-7 w-20 rounded-lg" />
          </div>
          <Bone className="h-3 w-64" />
          <Bone className="h-4 w-full" />
        </div>
      ))}
    </div>
  </div>
);

export const RepositoriesLoadingScene: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading repositories">
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-2">
        <Bone className="h-7 w-40" />
        <Bone className="h-4 w-80" />
      </div>
      <Bone className="h-9 w-36 rounded-lg" />
    </div>
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
      <Bone className="h-5 w-52" />
      <div className="flex gap-3">
        <Bone className="h-9 flex-1 rounded-lg" />
        <Bone className="h-9 w-36 rounded-lg" />
      </div>
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <Bone className="h-5 w-48" />
            <Bone className="h-6 w-12 rounded-md" />
          </div>
          <Bone className="h-3.5 w-60" />
          <div className="flex gap-2 pt-2">
            <Bone className="h-8 w-28 rounded-lg" />
            <Bone className="h-8 w-28 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const HistoryLoadingScene: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading review history">
    <div className="flex items-center justify-between">
      <div className="space-y-2">
        <Bone className="h-7 w-44" />
        <Bone className="h-4 w-64" />
      </div>
      <Bone className="h-9 w-32 rounded-lg" />
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <Bone className="h-3 w-24" />
          <Bone className="h-7 w-16" />
        </div>
      ))}
    </div>
    <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
      {[0, 1, 2, 3, 4, 5].map((r) => (
        <div key={r} className="px-4 py-3.5 flex items-center justify-between gap-4">
          <Bone className="h-4 w-12" />
          <Bone className="h-4 w-56 flex-1" />
          <Bone className="h-4 w-28" />
          <Bone className="h-6 w-12 rounded-md" />
          <Bone className="h-4 w-24" />
        </div>
      ))}
    </div>
  </div>
);

export const AnalyticsLoadingScene: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading analytics">
    <div className="flex items-center justify-between">
      <div className="space-y-2">
        <Bone className="h-7 w-48" />
        <Bone className="h-4 w-80" />
      </div>
      <Bone className="h-9 w-32 rounded-lg" />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
          <Bone className="h-3 w-24" />
          <Bone className="h-7 w-20" />
          <Bone className="h-3 w-36" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <Bone className="h-5 w-40" />
        <Bone className="h-56 w-full rounded-lg" />
      </div>
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <Bone className="h-5 w-40" />
        {[0, 1, 2, 3, 4].map((r) => (
          <Bone key={r} className="h-6 w-full" />
        ))}
      </div>
    </div>
  </div>
);

export const TeamLoadingScene: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading team members">
    <div className="flex items-center justify-between">
      <div className="space-y-2">
        <Bone className="h-7 w-48" />
        <Bone className="h-4 w-72" />
      </div>
      <Bone className="h-9 w-32 rounded-lg" />
    </div>
    <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
      {[0, 1, 2, 3].map((r) => (
        <div key={r} className="px-4 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Bone className="w-9 h-9 rounded-full shrink-0" />
            <div className="space-y-1.5">
              <Bone className="h-4 w-36" />
              <Bone className="h-3 w-48" />
            </div>
          </div>
          <div className="flex items-center gap-4">
            <Bone className="h-6 w-20 rounded-md" />
            <Bone className="h-6 w-12 rounded-md" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const IntegrationsLoadingScene: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading integrations">
    <div className="space-y-2">
      <Bone className="h-7 w-40" />
      <Bone className="h-4 w-72" />
    </div>
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
      <Bone className="h-5 w-52" />
      <Bone className="h-10 w-full rounded-lg" />
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <Bone className="w-8 h-8 rounded-lg" />
            <Bone className="h-6 w-20 rounded-md" />
          </div>
          <Bone className="h-4 w-32" />
          <Bone className="h-3.5 w-full" />
        </div>
      ))}
    </div>
  </div>
);

export const SettingsLoadingScene: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="Loading settings">
    <div className="space-y-2">
      <Bone className="h-7 w-36" />
      <Bone className="h-4 w-80" />
    </div>
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
      <Bone className="h-5 w-48" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-1.5">
            <Bone className="h-3.5 w-28" />
            <Bone className="h-9 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  </div>
);

export const PageLoadingScene: React.FC<{ page: NavPage }> = ({ page }) => {
  switch (page) {
    case 'dashboard':
      return <DashboardLoadingScene />;
    case 'pull-requests':
      return <PullRequestsLoadingScene />;
    case 'pr-detail':
      return <PrDetailLoadingScene />;
    case 'issues':
      return <IssuesLoadingScene />;
    case 'repositories':
      return <RepositoriesLoadingScene />;
    case 'review-history':
      return <HistoryLoadingScene />;
    case 'analytics':
      return <AnalyticsLoadingScene />;
    case 'developers':
      return <AnalyticsLoadingScene />;
    case 'team':
      return <TeamLoadingScene />;
    case 'integrations':
      return <IntegrationsLoadingScene />;
    case 'settings':
      return <SettingsLoadingScene />;
  }
};

export const InlineSyncNotice: React.FC<{
  label: string;
  icon?: 'pr' | 'ai' | 'shield' | 'cpu';
}> = ({ label, icon = 'cpu' }) => (
  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-600">
    {icon === 'pr' ? (
      <GitPullRequest className="w-3.5 h-3.5 text-blue-600 animate-pulse" />
    ) : icon === 'ai' ? (
      <Sparkles className="w-3.5 h-3.5 text-blue-600 animate-pulse" />
    ) : icon === 'shield' ? (
      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 animate-pulse" />
    ) : (
      <Cpu className="w-3.5 h-3.5 text-blue-600 animate-pulse" />
    )}
    <span>{label}</span>
  </div>
);
