import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Circle, X } from 'lucide-react';

const DISMISS_KEY = 'ai_reviewer_setup_checklist_dismissed_v1';

export const SetupChecklist = ({
  aiConfigured,
  githubConnected,
  hasReviews,
  onOpenSettings,
  onConnectGitHub,
  onOpenNewReview,
}) => {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const steps = [
    {
      id: 'ai',
      label: 'Configure AI API key',
      detail: aiConfigured ? 'Ready' : 'Add GEMINI_API_KEY in backend/.env',
      done: Boolean(aiConfigured),
      actionLabel: 'Settings',
      onAction: onOpenSettings,
    },
    {
      id: 'source',
      label: 'Connect GitHub (optional)',
      detail: githubConnected ? 'Connected' : 'Or skip and paste code directly',
      done: Boolean(githubConnected),
      actionLabel: 'Connect',
      onAction: onConnectGitHub,
    },
    {
      id: 'review',
      label: 'Run your first review',
      detail: hasReviews ? 'Completed' : 'Paste a snippet or pick a PR',
      done: Boolean(hasReviews),
      actionLabel: 'New Review',
      onAction: onOpenNewReview,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  if (dismissed || completedCount === steps.length) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, 'true');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <section
      aria-label="Quick setup checklist"
      className="bg-base-100 border border-base-300 rounded-2xl p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="text-sm font-bold text-base-content">Quick Setup</h2>
          <span className="text-[11px] font-mono text-base-content/60 bg-base-200 px-2 py-0.5 rounded-full">
            {completedCount}/{steps.length} done
          </span>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss setup checklist"
          className="btn btn-ghost btn-xs btn-square text-base-content/50"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {steps.map((step) => (
          <div
            key={step.id}
            className={`rounded-xl border p-3 flex items-start justify-between gap-2 ${
              step.done
                ? 'bg-success/5 border-success/25'
                : 'bg-base-200/50 border-base-300'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {step.done ? (
                <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
              ) : (
                <Circle className="w-4 h-4 text-base-content/35 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p
                  className={`text-xs font-semibold truncate ${
                    step.done ? 'text-base-content/75 line-through' : 'text-base-content'
                  }`}
                >
                  {step.label}
                </p>
                <p className="text-[11px] text-base-content/60 mt-0.5 truncate">
                  {step.detail}
                </p>
              </div>
            </div>
            {!step.done && step.onAction && (
              <button
                type="button"
                onClick={step.onAction}
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-primary hover:underline shrink-0 whitespace-nowrap mt-0.5"
              >
                {step.actionLabel}
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
};
