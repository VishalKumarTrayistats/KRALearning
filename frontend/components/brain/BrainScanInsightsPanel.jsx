import React, { useState } from 'react';
import {
  ArrowRight,
  Brain,
  Check,
  Database,
  Lightbulb,
  Pencil,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { BrainRuleModal } from './BrainRuleModal.jsx';

export const BrainScanInsightsPanel = ({
  insights,
  compact = false,
}) => {
  const {
    brainTechnologies,
    brainTips,
    acceptBrainTip,
    dismissBrainTip,
    quickTeachBrainRule,
    addBrainRule,
    navigate,
  } = useApp();

  const [editingTip, setEditingTip] = useState(null);

  if (!insights) return null;

  const hasDetected = insights.detectedTechnologies.length > 0;
  const hasOptimizations = insights.technologyOptimizations.length > 0;

  // Match scan's suggested tips against live brainTips status so 1-click actions reflect immediately
  const liveTipMap = new Map(brainTips.map((t) => [t.id, t]));
  const scanTips = (insights.enhancementTips || [])
    .map((t) => liveTipMap.get(t.id) ?? t)
    .filter((t) => t.status !== 'dismissed');

  if (!hasDetected && !hasOptimizations && scanTips.length === 0) {
    return null;
  }

  return (
    <section
      data-testid="brain-scan-insights-panel"
      className="bg-base-100 border border-base-300 rounded-box p-4 sm:p-5 space-y-4"
    >
      {/* Header & Active Routed Brain Memories */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-primary shrink-0" />
            <h3 className="text-sm font-bold text-base-content">
              Technology Brain Routing &amp; Optimizations
            </h3>
          </div>
          <p className="text-xs text-base-content/65">
            {insights.detectedTechnologies.length > 0
              ? `Activated ${insights.detectedTechnologies.map((d) => `${d.name} Brain`).join(' · ')} (${insights.appliedRules.length} instruction${insights.appliedRules.length === 1 ? '' : 's'} enforced).`
              : 'Technology Brain evaluated scan findings for stack-specific optimizations.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('brain')}
          className="btn btn-ghost btn-xs text-primary gap-1 shrink-0"
        >
          Manage Brain
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Routed Technologies Metadata Row */}
      {hasDetected && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-base-content/70 pb-3 border-b border-base-300">
          {insights.detectedTechnologies.map((tech) => (
            <span key={tech.id} className="inline-flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-primary/80 shrink-0" />
              <strong className="font-semibold text-base-content">{tech.name}</strong>
              <span className="text-base-content/55 tabular-nums">
                {tech.matchedFiles.length} file{tech.matchedFiles.length === 1 ? '' : 's'}
                {tech.matchedSignals.length > 0 ? ` · ${tech.matchedSignals.slice(0, 2).join(', ')}` : ''}
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Technology-Specific Optimization Breakdown */}
      {hasOptimizations && (
        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-base-content/75">
            Optimization Needed by Technology
          </p>
          <div
            className={`grid grid-cols-1 ${
              compact
                ? 'md:grid-cols-2'
                : insights.technologyOptimizations.length >= 3
                  ? 'md:grid-cols-2 xl:grid-cols-3'
                  : 'md:grid-cols-2'
            } gap-3`}
          >
            {insights.technologyOptimizations.map((opt) => (
              <div
                key={opt.technologyId}
                className="rounded-xl border border-base-300 bg-base-200/50 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-base-content">
                    {opt.technologyName} · {opt.focusArea}
                  </span>
                  <span className="text-[11px] font-mono text-base-content/65 tabular-nums shrink-0">
                    {opt.openIssuesCount} issue{opt.openIssuesCount === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-xs text-base-content/75 leading-relaxed">{opt.summary}</p>
                {opt.matchedRuleTitles.length > 0 && (
                  <ul className="space-y-1 text-[11px] text-base-content/70 list-disc pl-4">
                    {opt.matchedRuleTitles.slice(0, 3).map((rec, idx) => (
                      <li key={`${opt.technologyId}-rec-${idx}`}>{rec}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Post-Scan Auto-Suggested Brain Enhancement Tips */}
      {scanTips.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-base-300">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Lightbulb className="w-4 h-4 text-warning shrink-0" />
              <p className="text-xs font-bold text-base-content">
                Brain Enhancement Tips from This Scan
              </p>
            </div>
            <span className="text-[11px] text-base-content/60">
              1-click teach to improve future reviews
            </span>
          </div>

          <div className="space-y-2">
            {scanTips.map((tip) => {
              const isAccepted = tip.status === 'accepted';
              return (
                <div
                  key={tip.id}
                  data-testid={`scan-brain-tip-${tip.id}`}
                  className="rounded-xl border border-base-300 bg-base-100 p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-primary">{tip.technologyName} Brain</span>
                      <span className="text-base-content/40">&middot;</span>
                      <span className="font-semibold text-base-content">{tip.title}</span>
                    </div>
                    <p className="text-xs text-base-content/70 leading-relaxed">{tip.rationale}</p>
                    <p className="text-[11px] text-base-content/60 line-clamp-2">
                      Instruction: {tip.suggestedInstruction}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isAccepted ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-success px-2 py-1">
                        <Check className="w-3.5 h-3.5" />
                        Added to Brain
                      </span>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => acceptBrainTip(tip.id)}
                          className="btn btn-primary btn-xs gap-1 whitespace-nowrap"
                        >
                          <Sparkles className="w-3 h-3" />
                          Add to Brain
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTip(tip)}
                          className="btn btn-ghost btn-xs border border-base-300 gap-1 whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => dismissBrainTip(tip.id)}
                          aria-label={`Dismiss tip ${tip.title}`}
                          className="btn btn-ghost btn-xs btn-square text-base-content/50"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <BrainRuleModal
        open={Boolean(editingTip)}
        technologies={brainTechnologies}
        defaultTechnologyId={editingTip?.technologyId || 'tech-sql'}
        prefillTip={editingTip}
        onClose={() => setEditingTip(null)}
        onQuickTeach={quickTeachBrainRule}
        onSave={(input) => {
          if (input.fromTipId) {
            acceptBrainTip(input.fromTipId, {
              title: input.title,
              instruction: input.instruction,
              priority: input.priority,
              targetLayers: input.targetLayers,
              filePattern: input.filePattern,
              badExample: input.badExample,
              goodExample: input.goodExample,
            });
          } else {
            addBrainRule(input);
          }
        }}
      />
    </section>
  );
};
