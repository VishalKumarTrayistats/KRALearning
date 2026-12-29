import React, { useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  Check,
  CheckCircle2,
  Globe,
  FolderGit2,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';

const SuggestedRuleCard = ({ prId, repoFullName, message, onManageMemory }) => {
  const { addLearnedRule } = useApp();
  const suggested = message.suggestedRule;
  const [title, setTitle] = useState(suggested?.title || '');
  const [instruction, setInstruction] = useState(suggested?.instruction || '');
  const [scope, setScope] = useState(suggested?.scopeSuggestion || 'repo');

  if (!suggested) return null;

  if (suggested.savedRuleId) {
    return (
      <div className="mt-2.5 bg-success/10 border border-success/30 rounded-lg p-3 text-xs space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-success inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Saved to AI Memory ({suggested.scopeSuggestion === 'global' ? 'All repos' : repoFullName})
          </span>
          <button
            type="button"
            onClick={onManageMemory}
            className="text-success hover:underline font-semibold underline"
          >
            Manage
          </button>
        </div>
        <p className="font-semibold text-base-content">{suggested.title}</p>
        <p className="text-base-content/75 leading-relaxed">{suggested.instruction}</p>
      </div>
    );
  }

  return (
    <div className="mt-2.5 bg-primary/10 border border-primary/25 rounded-lg p-3 text-xs space-y-2.5">
      <div className="flex items-center gap-1.5 font-semibold text-primary">
        <BookMarked className="w-3.5 h-3.5 shrink-0" />
        Train AI to Remember Your Approach
      </div>

      <div className="space-y-1.5">
        <label className="block text-[11px] font-semibold text-base-content/80">
          Rule Title
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="input input-bordered input-xs mt-1 w-full bg-base-100 text-base-content"
          />
        </label>
        <label className="block text-[11px] font-semibold text-base-content/80">
          Instruction for Future Reviews
          <textarea
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            className="textarea textarea-bordered textarea-xs mt-1 w-full bg-base-100 text-base-content"
          />
        </label>
      </div>

      <div>
        <span className="block text-[11px] font-semibold text-base-content/80 mb-1">Apply Rule To</span>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setScope('repo')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-semibold transition-colors ${
              scope === 'repo'
                ? 'bg-primary text-primary-content border-primary'
                : 'bg-base-100 text-base-content/80 border-base-300 hover:bg-base-200'
            }`}
          >
            <FolderGit2 className="w-3 h-3 shrink-0" />
            <span className="truncate">This Repo Only</span>
          </button>
          <button
            type="button"
            onClick={() => setScope('global')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-semibold transition-colors ${
              scope === 'global'
                ? 'bg-primary text-primary-content border-primary'
                : 'bg-base-100 text-base-content/80 border-base-300 hover:bg-base-200'
            }`}
          >
            <Globe className="w-3 h-3 shrink-0" />
            <span>All Repositories</span>
          </button>
        </div>
      </div>

      <button
        type="button"
        disabled={!title.trim() || !instruction.trim()}
        onClick={() =>
          addLearnedRule(
            {
              title,
              instruction,
              scope,
              repoFullName: scope === 'repo' ? repoFullName : undefined,
              category: suggested.category,
              sourceFindingTitle: message.dismissedFindingTitle || message.targetFindingTitle,
            },
            { prId, messageId: message.id },
          )
        }
        className="btn btn-primary btn-xs w-full gap-1.5"
      >
        <Check className="w-3.5 h-3.5" />
        Save Rule to AI Memory
      </button>
    </div>
  );
};

export const ReviewCoachChat = ({
  open,
  pr,
  prFindings,
  focusedFindingId,
  onSelectFocusFinding,
  onClose,
}) => {
  const {
    prChats,
    learnedRules,
    sendReviewCoachMessage,
    clearPrChat,
    updateFindingStatus,
    navigate,
  } = useApp();

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const scrollEndRef = useRef(null);

  const messages = prChats[pr.id] || [];
  const focusedFinding = focusedFindingId
    ? prFindings.find((f) => f.id === focusedFindingId) ?? null
    : null;

  const activeRuleCount = learnedRules.filter(
    (r) =>
      r.enabled &&
      (r.scope === 'global' ||
        (r.repoFullName || '').toLowerCase() === (pr.repoFullName || pr.repoName).toLowerCase()),
  ).length;

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages.length, sending]);

  if (!open) return null;

  const submitMessage = async (text) => {
    const clean = text.trim();
    if (!clean || sending) return;
    setDraft('');
    setSending(true);
    await sendReviewCoachMessage({
      prId: pr.id,
      userMessage: clean,
      targetFindingId: focusedFinding?.id,
    });
    setSending(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    void submitMessage(draft);
  };

  const quickPrompts = focusedFinding
    ? [
        'According to my approach this is right and intentional — please dismiss it and remember this pattern.',
        'Show me a cleaner refactored version of this code.',
        'Why does this issue matter in production?',
      ]
    : [
        'Which code improvement should I fix first on this PR?',
        'Summarize the highest-risk issue and show exact fix steps.',
      ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="AI Review Coach Chat"
    >
      <div className="w-full max-w-md bg-base-100 text-base-content h-full border-l border-base-300 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-base-300 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-base-content flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary shrink-0" />
              AI Review Coach
            </h2>
            <p className="text-xs text-base-content/60 mt-0.5 truncate">
              <span className="font-mono">{pr.repoFullName || pr.repoName}</span> · #{pr.prNumber} ·{' '}
              <span className="tabular-nums">{activeRuleCount} active learned rule{activeRuleCount === 1 ? '' : 's'}</span>
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => clearPrChat(pr.id)}
                aria-label="Clear chat history"
                title="Clear chat history"
                className="btn btn-ghost btn-xs btn-square text-base-content/60 hover:text-error"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Review Coach"
              className="btn btn-ghost btn-xs btn-square text-base-content/60"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Focused Finding Selector */}
        <div className="px-5 py-3 bg-base-200/70 border-b border-base-300 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="coach-focus-finding" className="text-[11px] font-semibold text-base-content/70">
              Discussing Finding
            </label>
            {focusedFinding && (
              <button
                type="button"
                onClick={() => onSelectFocusFinding(null)}
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                Switch to General PR
              </button>
            )}
          </div>
          <select
            id="coach-focus-finding"
            value={focusedFinding?.id || ''}
            onChange={(e) => onSelectFocusFinding(e.target.value || null)}
            className="select select-bordered select-xs w-full bg-base-100 text-base-content"
          >
            <option value="">General PR Review &amp; Code Improvements</option>
            {prFindings.map((f) => (
              <option key={f.id} value={f.id}>
                [{f.status === 'open' ? f.severity.toUpperCase() : f.status.replace('_', ' ')}] {f.title} ({f.filePath}:{f.lineNumber})
              </option>
            ))}
          </select>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4 py-2">
              <div className="bg-base-200/70 border border-base-300 rounded-xl p-4 text-xs text-base-content/80 space-y-2">
                <p className="font-bold text-base-content flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-primary" />
                  Challenge mistakes &amp; teach your coding approach
                </p>
                <p className="leading-relaxed text-base-content/70">
                  If the AI flagged intentional code, explain why your approach is right. I will immediately dismiss the finding, recalculate the PR quality score, and offer to save a reusable rule for future reviews.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-base-content/60 uppercase tracking-wide">
                  Quick Prompts
                </p>
                <div className="space-y-1.5">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => void submitMessage(prompt)}
                      className="w-full text-left px-3 py-2 text-xs text-base-content/85 bg-base-100 border border-base-300 hover:border-primary/50 hover:bg-primary/5 rounded-lg transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                {msg.targetFindingTitle && msg.role === 'user' && (
                  <span className="text-[10px] font-mono text-base-content/50 mb-1 truncate max-w-[90%]">
                    Re: {msg.targetFindingTitle}
                  </span>
                )}
                <div
                  className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-primary text-primary-content'
                      : 'bg-base-200/70 border border-base-300 text-base-content'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.content}</p>

                  {msg.dismissedFindingId && (
                    <div className="mt-2.5 bg-success/10 border border-success/30 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] text-success">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Dismissed finding
                        {msg.scoreDelta && (
                          <span className="font-mono tabular-nums">
                            · Score {msg.scoreDelta.before} → {msg.scoreDelta.after}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => void updateFindingStatus(msg.dismissedFindingId, 'open')}
                        className="inline-flex items-center gap-1 font-semibold text-success hover:underline shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Undo
                      </button>
                    </div>
                  )}

                  {msg.suggestedRule && (
                    <SuggestedRuleCard
                      prId={pr.id}
                      repoFullName={pr.repoFullName || pr.repoName}
                      message={msg}
                      onManageMemory={() => {
                        onClose();
                        navigate('brain');
                      }}
                    />
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-base-content/60">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              AI Review Coach is analyzing your instruction...
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Input Composer */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-base-300 bg-base-100 space-y-2">
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void submitMessage(draft);
                }
              }}
              placeholder={
                focusedFinding
                  ? `Explain your approach for "${focusedFinding.title}"...`
                  : 'Ask about code improvements or instruct the AI on your approach...'
              }
              aria-label="Message AI Review Coach"
              className="textarea textarea-bordered flex-1 text-xs resize-none bg-base-100 leading-normal"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message to AI Review Coach"
              className="btn btn-primary btn-sm shrink-0"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Send
            </button>
          </div>
          <p className="text-[11px] text-base-content/50">
            Tip: Tell the AI when a flagged pattern is intentional to dismiss it, recalculate score, and save a rule.
          </p>
        </form>
      </div>
    </div>
  );
};
