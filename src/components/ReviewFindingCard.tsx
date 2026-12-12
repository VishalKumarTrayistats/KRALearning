import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileDiff,
  MessageSquarePlus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { classifyCodeDoctorIssueNature } from '../../shared/reviewMemory';
import type { FindingStatus, ReviewFinding } from '../../shared/types';
import {
  formatGitHubFindingComment,
  formatUnifiedPatchForFinding,
} from '../utils/uxHelpers';
import { CodeComparisonBlock } from './CodeComparisonBlock';
import {
  ArchitecturePipelineBreadcrumb,
  detectFindingTechStacks,
  getSemanticSeverityEmoji,
  TechStackBadge,
} from './TechBrandVisuals';
import { SeverityBadge } from './ui';

interface ReviewFindingCardProps {
  finding: ReviewFinding;
  defaultExpanded?: boolean;
  selectable?: boolean;
  selected?: boolean;
  isKeyboardFocused?: boolean;
  toggleExpandNonce?: number;
  onToggleSelect?: (id: string) => void;
  onJumpToDiff?: (finding: ReviewFinding) => void;
  onCopyFeedback?: (message: string) => void;
  onStatusChange: (id: string, status: FindingStatus) => void;
  onAddNote: (id: string, note: string) => void;
  onChallengeAi?: (finding: ReviewFinding) => void;
}

export const ReviewFindingCard: React.FC<ReviewFindingCardProps> = ({
  finding,
  defaultExpanded = false,
  selectable = false,
  selected = false,
  isKeyboardFocused = false,
  toggleExpandNonce = 0,
  onToggleSelect,
  onJumpToDiff,
  onCopyFeedback,
  onStatusChange,
  onAddNote,
  onChallengeAi,
}) => {
  const [fixOpen, setFixOpen] = useState(defaultExpanded);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [copiedMode, setCopiedMode] = useState<'comment' | 'patch' | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const prevExpandNonceRef = useRef(toggleExpandNonce);
  const issueNature = classifyCodeDoctorIssueNature(finding);
  const detectedStacks = detectFindingTechStacks(finding);
  const severityEmoji = getSemanticSeverityEmoji(finding.severity);

  useEffect(() => {
    if (isKeyboardFocused && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isKeyboardFocused]);

  useEffect(() => {
    if (toggleExpandNonce !== prevExpandNonceRef.current) {
      prevExpandNonceRef.current = toggleExpandNonce;
      setFixOpen((v) => !v);
    }
  }, [toggleExpandNonce]);

  const handleCopy = async (mode: 'comment' | 'patch') => {
    const payload =
      mode === 'comment'
        ? formatGitHubFindingComment(finding)
        : formatUnifiedPatchForFinding(finding);
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      // Clipboard may be restricted in headless contexts; still provide UI confirmation
    }
    setCopiedMode(mode);
    setTimeout(() => setCopiedMode((cur) => (cur === mode ? null : cur)), 1800);
    onCopyFeedback?.(
      mode === 'comment'
        ? `Copied GitHub suggestion comment for ${finding.filePath}:${finding.lineNumber}`
        : `Copied unified git patch for ${finding.filePath}:${finding.lineNumber}`,
    );
  };

  const submitNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteDraft.trim()) return;
    onAddNote(finding.id, noteDraft);
    setNoteDraft('');
    setNoteOpen(false);
  };

  return (
    <article
      ref={cardRef}
      data-testid={`finding-card-${finding.id}`}
      data-keyboard-focused={isKeyboardFocused ? 'true' : undefined}
      className={`bg-white border rounded-xl p-5 transition-colors ${
        isKeyboardFocused
          ? 'border-blue-500 ring-2 ring-blue-500/20'
          : selected
            ? 'border-blue-300 bg-blue-50/20'
            : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          {selectable && onToggleSelect && (
            <input
              type="checkbox"
              data-testid="finding-select-checkbox"
              checked={selected}
              onChange={() => onToggleSelect(finding.id)}
              aria-label={`Select finding ${finding.title}`}
              className="w-4 h-4 rounded border-slate-300 accent-blue-600 cursor-pointer shrink-0"
            />
          )}
          <span aria-hidden="true" className="text-sm leading-none">
            {severityEmoji.emoji}
          </span>
          <SeverityBadge severity={finding.severity} />
          <span
            data-testid="finding-issue-nature-badge"
            className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${issueNature.badgeClass}`}
          >
            {issueNature.label}
          </span>
          {detectedStacks.map((st) => (
            <TechStackBadge key={st} stack={st} />
          ))}
          <h3 className="text-sm font-bold text-slate-900">{finding.title}</h3>
          {finding.status !== 'open' && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md capitalize">
              <CheckCircle2 className="w-3 h-3" />
              {finding.status.replace('_', ' ')}
            </span>
          )}
        </div>
        {onJumpToDiff ? (
          <button
            type="button"
            data-testid="finding-jump-to-diff-btn"
            onClick={() => onJumpToDiff(finding)}
            aria-label={`Jump to ${finding.filePath} line ${finding.lineNumber} in diff`}
            title={`Jump to ${finding.filePath}:${finding.lineNumber} in diff`}
            className="inline-flex items-center gap-1 text-xs font-mono text-blue-700 hover:text-blue-900 hover:bg-blue-50 px-2 py-1 -mr-1 rounded-md transition-colors shrink-0 whitespace-nowrap"
          >
            {finding.filePath}:{finding.lineNumber}
            <ExternalLink className="w-3 h-3 text-blue-500" />
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-mono text-blue-700 shrink-0">
            {finding.filePath}:{finding.lineNumber}
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </span>
        )}
      </div>

      {/* Metadata & Visual Architecture Pipeline Row */}
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mt-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="capitalize">{finding.category.replace('_', ' ')}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1 font-medium text-slate-700">
            {finding.source === 'gemini' ? (
              <>
                <Sparkles className="w-3 h-3 text-blue-600" />
                Gemini AI
              </>
            ) : finding.source === 'repo_architecture' ? (
              'Repo Architecture'
            ) : (
              '0-Token Static Engine'
            )}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{Math.round(finding.confidence * 100)}% confidence</span>
          {finding.remediationEffort && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-600">
                {finding.remediationEffort === 'quick_win'
                  ? 'Quick win'
                  : finding.remediationEffort === 'moderate'
                    ? 'Moderate fix'
                    : 'Refactor'}
              </span>
            </>
          )}
          {finding.priorityOrder !== undefined && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                Priority P{finding.priorityOrder}
              </span>
            </>
          )}
          {finding.verifiedBySecondPass && (
            <>
              <span aria-hidden="true">·</span>
              <span
                className="inline-flex items-center gap-1 text-emerald-700 font-medium"
                title={finding.verificationNote || 'Confirmed by two-pass AI self-verification'}
              >
                <CheckCircle2 className="w-3 h-3" />
                Verified Pass 2
              </span>
            </>
          )}
        </div>

        <ArchitecturePipelineBreadcrumb finding={finding} />
      </div>
      {finding.verificationNote && (
        <p className="text-[11px] text-slate-500 mt-1 italic">
          Verification: {finding.verificationNote}
        </p>
      )}

      {/* Description */}
      <p className="text-sm text-slate-700 mt-3 leading-relaxed">{finding.description}</p>

      {finding.evidence && (
        <p className="mt-2 text-xs text-slate-600 font-mono truncate" title={finding.evidence}>
          <span className="font-sans font-semibold text-slate-700">Evidence:</span> {finding.evidence}
        </p>
      )}

      {/* Old Code vs Suggested New Code & Benefits/Demerits Trade-Offs */}
      <div className="mt-3.5">
        <button
          type="button"
          onClick={() => setFixOpen((v) => !v)}
          aria-expanded={fixOpen}
          className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 hover:bg-slate-100/80 rounded-lg transition-colors"
        >
          <span className="flex items-center gap-1.5">
            {fixOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            Code Implementation Suggestion (Old vs. New Code &amp; Trade-Offs)
          </span>
          <span className="text-[11px] font-medium text-slate-500">
            {fixOpen ? 'Hide' : 'Show Benefits & Demerits'}
          </span>
        </button>

        {fixOpen && (
          <div className="mt-2">
            <CodeComparisonBlock finding={finding} />
          </div>
        )}
      </div>

      {/* Why it matters, Impact & Verification */}
      {(finding.whyItMatters || finding.impact || finding.verificationStep) && (
        <div className="mt-3 space-y-1.5 text-xs text-slate-600">
          {finding.whyItMatters && (
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <p>
                <span className="font-semibold text-slate-900">Why it matters:</span>{' '}
                {finding.whyItMatters}
              </p>
            </div>
          )}
          {finding.impact && (
            <p className="pl-6">
              <span className="font-semibold text-slate-800">Impact:</span> {finding.impact}
            </p>
          )}
          {finding.verificationStep && (
            <p className="pl-6">
              <span className="font-semibold text-slate-800">Verification:</span>{' '}
              {finding.verificationStep}
            </p>
          )}
        </div>
      )}

      {/* Existing Internal Notes */}
      {finding.notes && finding.notes.length > 0 && (
        <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
          {finding.notes.map((n) => (
            <div key={n.id} className="text-xs bg-slate-50 rounded-lg px-3 py-2 text-slate-700">
              <span className="font-semibold text-slate-900">{n.authorName}:</span> {n.content}
            </div>
          ))}
        </div>
      )}

      {/* Action Footer */}
      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {finding.status === 'open' ? (
            <>
              <button
                type="button"
                onClick={() => onStatusChange(finding.id, 'resolved')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Mark Resolved
              </button>
              <button
                type="button"
                onClick={() => onStatusChange(finding.id, 'false_positive')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
              >
                <XCircle className="w-3.5 h-3.5" />
                False Positive
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onStatusChange(finding.id, 'open')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reopen
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            data-testid="copy-github-comment-btn"
            onClick={() => void handleCopy('comment')}
            aria-label={`Copy GitHub review comment for ${finding.title}`}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
          >
            {copiedMode === 'comment' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedMode === 'comment' ? 'Copied Comment' : 'Copy GitHub Comment'}
          </button>
          {(finding.suggestedFixBefore || finding.suggestedFixAfter) && (
            <button
              type="button"
              data-testid="copy-patch-btn"
              onClick={() => void handleCopy('patch')}
              aria-label={`Copy git patch for ${finding.title}`}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              {copiedMode === 'patch' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <FileDiff className="w-3.5 h-3.5" />
              )}
              {copiedMode === 'patch' ? 'Copied Patch' : 'Copy Patch'}
            </button>
          )}
          {onChallengeAi && (
            <button
              type="button"
              onClick={() => onChallengeAi(finding)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Challenge / Teach AI
            </button>
          )}
          <button
            type="button"
            onClick={() => setNoteOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-blue-700 whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            Add Note
          </button>
        </div>
      </div>

      {noteOpen && (
        <form onSubmit={submitNote} className="mt-3 flex gap-2">
          <input
            type="text"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="Write an internal reviewer note..."
            aria-label="Internal reviewer note"
            className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
          <button
            type="submit"
            className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
          >
            Post
          </button>
        </form>
      )}
    </article>
  );
};
