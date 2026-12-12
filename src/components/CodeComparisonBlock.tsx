import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Columns2,
  Copy,
  Flame,
  Rows2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { resolveCodeComparison } from '../../shared/reviewAccuracy';
import type { ReviewFinding } from '../../shared/types';
import { VisualLoadComparisonMeter } from './TechBrandVisuals';

interface CodeComparisonBlockProps {
  finding: ReviewFinding;
  compact?: boolean;
  defaultViewMode?: 'side_by_side' | 'unified';
}

export const CodeComparisonBlock: React.FC<CodeComparisonBlockProps> = ({
  finding,
  compact = false,
  defaultViewMode = 'side_by_side',
}) => {
  const [viewMode, setViewMode] = useState<'side_by_side' | 'unified'>(defaultViewMode);
  const [copiedNewCode, setCopiedNewCode] = useState(false);

  const oldCode = finding.suggestedFixBefore?.trim() || '';
  const newCode = finding.suggestedFixAfter?.trim() || '';
  const comparison = resolveCodeComparison(finding);
  const hasCodeSnippets = Boolean(oldCode || newCode);

  const handleCopyNewCode = async () => {
    if (!newCode) return;
    try {
      await navigator.clipboard.writeText(newCode);
      setCopiedNewCode(true);
      setTimeout(() => setCopiedNewCode(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
      {/* Toolbar Header */}
      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
            🔍 Old Code vs. Suggested New Code
          </span>
          <span className="text-[11px] text-slate-400">·</span>
          <span className="text-[11px] text-slate-500">Read-only implementation guide</span>
        </div>

        <div className="flex items-center gap-2">
          {hasCodeSnippets && (
            <div
              role="group"
              aria-label="Code comparison view mode"
              className="inline-flex rounded-md border border-slate-200 bg-white p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('side_by_side')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded ${
                  viewMode === 'side_by_side'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Columns2 className="w-3 h-3" />
                Side-by-Side
              </button>
              <button
                type="button"
                onClick={() => setViewMode('unified')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded ${
                  viewMode === 'unified'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Rows2 className="w-3 h-3" />
                Unified Diff
              </button>
            </div>
          )}

          {newCode && (
            <button
              type="button"
              onClick={() => void handleCopyNewCode()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md"
            >
              {copiedNewCode ? (
                <>
                  <Check className="w-3 h-3 text-emerald-600" />
                  Copied New Code
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-slate-500" />
                  Copy New Code
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Code Comparison Panes */}
      {hasCodeSnippets && viewMode === 'side_by_side' && (
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {/* Old Code Pane */}
          <div className="min-w-0 flex flex-col">
            <div className="px-3.5 py-1.5 bg-red-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-red-900 whitespace-nowrap">
                Old Code · Current
              </span>
              <span className="text-[10px] font-mono text-red-700 truncate">
                {finding.filePath}:{finding.lineNumber}
              </span>
            </div>
            <div
              className={`font-mono text-xs leading-5 overflow-x-auto bg-red-50/35 flex-1 ${
                compact ? 'max-h-40 overflow-y-auto' : ''
              }`}
            >
              {(oldCode || '// Current implementation flagged at this location').split('\n').map((line, idx) => (
                <div key={`old-${idx}`} className="px-3 py-0.5 text-red-950 flex gap-2">
                  <span className="select-none text-red-500 shrink-0">-</span>
                  <pre className="whitespace-pre-wrap break-words">{line || ' '}</pre>
                </div>
              ))}
            </div>
          </div>

          {/* New Code Pane */}
          <div className="min-w-0 flex flex-col">
            <div className="px-3.5 py-1.5 bg-emerald-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-emerald-950 whitespace-nowrap">
                New Code · How to Implement
              </span>
              <span className="text-[10px] font-medium text-emerald-800 whitespace-nowrap">Recommended</span>
            </div>
            <div
              className={`font-mono text-xs leading-5 overflow-x-auto bg-emerald-50/35 flex-1 ${
                compact ? 'max-h-40 overflow-y-auto' : ''
              }`}
            >
              {(newCode || '// Apply modular, bounded pattern shown in trade-off notes below')
                .split('\n')
                .map((line, idx) => (
                  <div key={`new-${idx}`} className="px-3 py-0.5 text-emerald-950 flex gap-2">
                    <span className="select-none text-emerald-600 shrink-0">+</span>
                    <pre className="whitespace-pre-wrap break-words">{line || ' '}</pre>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {hasCodeSnippets && viewMode === 'unified' && (
        <div
          className={`font-mono text-xs leading-5 overflow-x-auto ${
            compact ? 'max-h-48 overflow-y-auto' : ''
          }`}
        >
          {oldCode &&
            oldCode.split('\n').map((line, idx) => (
              <div key={`ub-${idx}`} className="px-3.5 py-1 bg-red-50/85 text-red-950 flex gap-2">
                <span className="select-none text-red-500 shrink-0">-</span>
                <pre className="whitespace-pre-wrap break-words">{line || ' '}</pre>
              </div>
            ))}
          {newCode &&
            newCode.split('\n').map((line, idx) => (
              <div key={`ua-${idx}`} className="px-3.5 py-1 bg-emerald-50/85 text-emerald-950 flex gap-2">
                <span className="select-none text-emerald-600 shrink-0">+</span>
                <pre className="whitespace-pre-wrap break-words">{line || ' '}</pre>
              </div>
            ))}
        </div>
      )}

      {/* Real-Life Production Scenario Comparison (Old Code Problem vs. New Code Solution) */}
      <div
        className={`${
          hasCodeSnippets ? 'border-t border-slate-200' : ''
        } grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 bg-slate-50/50`}
      >
        {/* Old Code Real-Life Problem Scenario */}
        <div className={`${compact ? 'p-3' : 'p-3.5'} space-y-1.5 bg-red-50/20`}>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-red-800">
            <Flame className="w-3.5 h-3.5 text-red-600 shrink-0" />
            Real-Life Problem Scenario (Old Code)
          </p>
          <p className="text-xs text-slate-700 leading-relaxed">
            {comparison.oldCodeScenario}
          </p>
        </div>

        {/* New Code Real-World Resolution Scenario */}
        <div className={`${compact ? 'p-3' : 'p-3.5'} space-y-1.5 bg-emerald-50/20`}>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-900">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            How Suggested New Code Solves It
          </p>
          <p className="text-xs text-slate-700 leading-relaxed">
            {comparison.newCodeScenario}
          </p>
        </div>
      </div>

      {/* Benefits & Demerits Comparison Matrix */}
      <div className="border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 bg-white">
        {/* Old Code Benefits & Demerits */}
        <div className={`${compact ? 'p-3' : 'p-3.5'} space-y-2.5`}>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
            ⚖️ Old Code Merits &amp; Demerits
          </p>

          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Merits (Benefits)
            </p>
            <ul className="space-y-1 pl-5 list-disc text-xs text-slate-600 leading-relaxed">
              {comparison.oldCodeBenefits.map((item, idx) => (
                <li key={`ob-${idx}`}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-red-700">
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              Demerits (Drawbacks)
            </p>
            <ul className="space-y-1 pl-5 list-disc text-xs text-slate-700 leading-relaxed">
              {comparison.oldCodeDemerits.map((item, idx) => (
                <li key={`od-${idx}`}>{item}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Suggested New Code Benefits & Demerits */}
        <div className={`${compact ? 'p-3' : 'p-3.5'} space-y-2.5 bg-slate-50/40`}>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
            ⚖️ New Code Merits &amp; Demerits
          </p>

          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              Merits (Benefits)
            </p>
            <ul className="space-y-1 pl-5 list-disc text-xs text-slate-700 leading-relaxed">
              {comparison.newCodeBenefits.map((item, idx) => (
                <li key={`nb-${idx}`}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Demerits (Trade-Offs)
            </p>
            <ul className="space-y-1 pl-5 list-disc text-xs text-slate-600 leading-relaxed">
              {comparison.newCodeDemerits.map((item, idx) => (
                <li key={`nd-${idx}`}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Comparative Verdict (Which Is Best & Why) + Engineering Concept to Learn */}
      <div className="border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
        {/* Which Approach Is Best */}
        <div className={`${compact ? 'p-3' : 'p-3.5'} space-y-1.5 bg-emerald-50/35`} data-testid="comparison-best-verdict">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-950">
              <Award className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              🏆 Which Is Best &amp; Why
            </p>
            <span className="text-[10px] font-mono font-semibold bg-emerald-100 text-emerald-900 border border-emerald-200 px-2 py-0.5 rounded">
              {comparison.bestApproachVerdict.metricDelta}
            </span>
          </div>
          <p className="text-xs font-bold text-slate-900">
            {comparison.bestApproachVerdict.headline}
          </p>
          <p className="text-xs text-slate-700 leading-relaxed">
            {comparison.bestApproachVerdict.rationale}
          </p>
          <VisualLoadComparisonMeter
            severity={finding.severity}
            metricDelta={comparison.bestApproachVerdict.metricDelta}
          />
        </div>

        {/* Concept to Learn */}
        <div className={`${compact ? 'p-3' : 'p-3.5'} space-y-1.5 bg-blue-50/30`} data-testid="comparison-concept-to-learn">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-950">
              <BookOpen className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              🎓 Concept to Learn
            </p>
            <span className="text-[10px] font-medium bg-blue-100/80 text-blue-800 border border-blue-200 px-2 py-0.5 rounded">
              {comparison.conceptToLearn.domain}
            </span>
          </div>
          <p className="text-xs font-bold text-slate-900">
            {comparison.conceptToLearn.topic}
          </p>
          <p className="text-xs text-slate-700 leading-relaxed">
            {comparison.conceptToLearn.principle}
          </p>
          <ul className="space-y-0.5 pl-4 list-disc text-[11px] text-slate-600 pt-0.5">
            {comparison.conceptToLearn.keyTakeaways.map((takeaway, idx) => (
              <li key={`ct-${idx}`}>{takeaway}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};

