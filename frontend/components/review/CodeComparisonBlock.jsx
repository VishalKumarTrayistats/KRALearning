import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Rows2,
  XCircle,
} from 'lucide-react';
import { resolveCodeComparison } from '../../shared/reviewAccuracy.js';

function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function dedupeItems(items, seenSet) {
  const out = [];
  for (const raw of items || []) {
    const text = String(raw || '').trim();
    if (!text) continue;
    const key = normalizeText(text);
    if (seenSet.has(key)) continue;
    seenSet.add(key);
    out.push(text);
  }
  return out;
}

export const CodeComparisonBlock = ({
  finding,
  compact = false,
  defaultViewMode = 'side_by_side',
}) => {
  const [viewMode, setViewMode] = useState(defaultViewMode);
  const [copiedNewCode, setCopiedNewCode] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  const oldCode = finding.suggestedFixBefore?.trim() || '';
  const newCode = finding.suggestedFixAfter?.trim() || '';
  const hasCodeSnippets = Boolean(oldCode || newCode);

  const comparison = useMemo(() => resolveCodeComparison(finding), [finding]);

  // Deduplicate repeated sentences so the same line is never shown 3-6 times
  const cleanDetails = useMemo(() => {
    const seen = new Set();
    if (finding.whyItMatters) seen.add(normalizeText(finding.whyItMatters));
    if (finding.description) seen.add(normalizeText(finding.description));

    const verdictHeadline = comparison?.bestApproachVerdict?.headline?.trim() || '';
    const verdictRationale = comparison?.bestApproachVerdict?.rationale?.trim() || '';
    const summaryText =
      verdictRationale && !seen.has(normalizeText(verdictRationale))
        ? verdictRationale
        : '';
    if (summaryText) seen.add(normalizeText(summaryText));

    const oldIssues = dedupeItems(comparison?.oldCodeDemerits, seen).slice(0, 2);
    const newBenefits = dedupeItems(comparison?.newCodeBenefits, seen).slice(0, 2);
    const tradeOffs = dedupeItems(comparison?.newCodeDemerits, seen).slice(0, 1);

    const oldScenario = comparison?.oldCodeScenario?.trim() || '';
    const showScenario = oldScenario && !seen.has(normalizeText(oldScenario));
    if (showScenario) seen.add(normalizeText(oldScenario));

    const topic = comparison?.conceptToLearn?.topic?.trim() || '';
    const domain = comparison?.conceptToLearn?.domain?.trim() || '';
    const takeaways = dedupeItems(comparison?.conceptToLearn?.keyTakeaways, seen).slice(0, 2);

    const hasAnyDetail =
      Boolean(summaryText) ||
      showScenario ||
      oldIssues.length > 0 ||
      newBenefits.length > 0 ||
      tradeOffs.length > 0 ||
      (Boolean(topic) && takeaways.length > 0);

    return {
      verdictHeadline,
      summaryText,
      oldScenario: showScenario ? oldScenario : '',
      oldIssues,
      newBenefits,
      tradeOffs,
      topic,
      domain,
      takeaways,
      hasAnyDetail,
    };
  }, [comparison, finding.description, finding.whyItMatters]);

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
    <div className="border border-base-300 rounded-lg overflow-hidden bg-base-100">
      {/* Compact Toolbar */}
      <div className="px-3.5 py-2 bg-base-200/70 border-b border-base-300 flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-base-content/75">
          Suggested Fix
        </span>

        <div className="flex items-center gap-2">
          {hasCodeSnippets && (
            <div
              role="group"
              aria-label="Code comparison view mode"
              className="inline-flex rounded-md border border-base-300 bg-base-100 p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('side_by_side')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded ${
                  viewMode === 'side_by_side'
                    ? 'bg-neutral text-neutral-content'
                    : 'text-base-content/70 hover:text-base-content'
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
                    ? 'bg-neutral text-neutral-content'
                    : 'text-base-content/70 hover:text-base-content'
                }`}
              >
                <Rows2 className="w-3 h-3" />
                Unified
              </button>
            </div>
          )}

          {newCode && (
            <button
              type="button"
              onClick={() => void handleCopyNewCode()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-base-content/80 bg-base-100 border border-base-300 hover:bg-base-200 rounded-md"
            >
              {copiedNewCode ? (
                <>
                  <Check className="w-3 h-3 text-success" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-base-content/60" />
                  Copy Fix
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Primary Content: Clean Old vs New Code Diff */}
      {hasCodeSnippets && viewMode === 'side_by_side' && (
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-base-300">
          <div className="min-w-0 flex flex-col">
            <div className="px-3.5 py-1 bg-error/10 border-b border-base-300 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-error">Before</span>
              <span className="text-[10px] font-mono text-error/80 truncate">
                {finding.filePath}:{finding.lineNumber}
              </span>
            </div>
            <div
              className={`font-mono text-xs leading-5 overflow-x-auto bg-error/5 flex-1 ${
                compact ? 'max-h-40 overflow-y-auto' : ''
              }`}
            >
              {(oldCode || '// Current code at this line').split('\n').map((line, idx) => (
                <div key={`old-${idx}`} className="px-3 py-0.5 text-base-content flex gap-2">
                  <span className="select-none text-error shrink-0">-</span>
                  <pre className="whitespace-pre-wrap break-words">{line || ' '}</pre>
                </div>
              ))}
            </div>
          </div>

          <div className="min-w-0 flex flex-col">
            <div className="px-3.5 py-1 bg-success/10 border-b border-base-300 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-success">After</span>
              <span className="text-[10px] font-medium text-success">Recommended</span>
            </div>
            <div
              className={`font-mono text-xs leading-5 overflow-x-auto bg-success/5 flex-1 ${
                compact ? 'max-h-40 overflow-y-auto' : ''
              }`}
            >
              {(newCode || '// See details below').split('\n').map((line, idx) => (
                <div key={`new-${idx}`} className="px-3 py-0.5 text-base-content flex gap-2">
                  <span className="select-none text-success shrink-0">+</span>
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
              <div key={`ub-${idx}`} className="px-3.5 py-1 bg-error/10 text-base-content flex gap-2">
                <span className="select-none text-error shrink-0">-</span>
                <pre className="whitespace-pre-wrap break-words">{line || ' '}</pre>
              </div>
            ))}
          {newCode &&
            newCode.split('\n').map((line, idx) => (
              <div key={`ua-${idx}`} className="px-3.5 py-1 bg-success/10 text-base-content flex gap-2">
                <span className="select-none text-success shrink-0">+</span>
                <pre className="whitespace-pre-wrap break-words">{line || ' '}</pre>
              </div>
            ))}
        </div>
      )}

      {/* Optional Expandable Details (collapsed by default to reduce clutter) */}
      {cleanDetails.hasAnyDetail && (
        <div className={hasCodeSnippets ? 'border-t border-base-300' : ''}>
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left bg-base-200/35 hover:bg-base-200/70 transition-colors"
          >
            <span className="text-[11px] font-medium text-base-content/75 truncate">
              {showDetails
                ? 'Hide trade-offs & learning notes'
                : cleanDetails.topic
                  ? `Trade-offs & Concept: ${cleanDetails.topic}`
                  : 'Show trade-offs & why this fix is better'}
            </span>
            {showDetails ? (
              <ChevronUp className="w-3.5 h-3.5 text-base-content/50 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-base-content/50 shrink-0" />
            )}
          </button>

          {showDetails && (
            <div className="p-3.5 space-y-3 border-t border-base-200 bg-base-100 text-xs">
              {(cleanDetails.summaryText || cleanDetails.oldScenario) && (
                <p className="text-base-content/80 leading-relaxed">
                  {cleanDetails.summaryText || cleanDetails.oldScenario}
                </p>
              )}

              {(cleanDetails.oldIssues.length > 0 ||
                cleanDetails.newBenefits.length > 0 ||
                cleanDetails.tradeOffs.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cleanDetails.oldIssues.length > 0 && (
                    <div className="space-y-1">
                      <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-error">
                        <XCircle className="w-3.5 h-3.5 shrink-0" />
                        Problem in old code
                      </p>
                      <ul className="space-y-1 pl-4 list-disc text-base-content/75 leading-relaxed">
                        {cleanDetails.oldIssues.map((item, idx) => (
                          <li key={`oi-${idx}`}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(cleanDetails.newBenefits.length > 0 || cleanDetails.tradeOffs.length > 0) && (
                    <div className="space-y-1">
                      {cleanDetails.newBenefits.length > 0 && (
                        <>
                          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-success">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            Improvement
                          </p>
                          <ul className="space-y-1 pl-4 list-disc text-base-content/75 leading-relaxed">
                            {cleanDetails.newBenefits.map((item, idx) => (
                              <li key={`nb-${idx}`}>{item}</li>
                            ))}
                          </ul>
                        </>
                      )}
                      {cleanDetails.tradeOffs.length > 0 && (
                        <p className="inline-flex items-start gap-1.5 text-[11px] text-warning pt-0.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{cleanDetails.tradeOffs[0]}</span>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {cleanDetails.topic && cleanDetails.takeaways.length > 0 && (
                <div className="pt-2.5 border-t border-base-200 flex items-start gap-2">
                  <BookOpen className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-semibold text-base-content">
                      {cleanDetails.topic}
                      {cleanDetails.domain && (
                        <span className="ml-2 text-[10px] font-normal text-base-content/55">
                          {cleanDetails.domain}
                        </span>
                      )}
                    </p>
                    <p className="text-base-content/70 leading-relaxed">
                      {cleanDetails.takeaways[0]}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
