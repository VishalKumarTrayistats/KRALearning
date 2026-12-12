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
import type {
  LearnedRuleScope,
  PullRequest,
  ReviewChatMessage,
  ReviewFinding,
} from '../../shared/types';
import { useApp } from '../context/AppContext';

interface ReviewCoachChatProps {
  open: boolean;
  pr: PullRequest;
  prFindings: ReviewFinding[];
  focusedFindingId: string | null;
  onSelectFocusFinding: (findingId: string | null) => void;
  onClose: () => void;
}

const SuggestedRuleCard: React.FC<{
  prId: string;
  repoFullName: string;
  message: ReviewChatMessage;
  onManageMemory: () => void;
}> = ({ prId, repoFullName, message, onManageMemory }) => {
  const { addLearnedRule } = useApp();
  const suggested = message.suggestedRule;
  const [title, setTitle] = useState(suggested?.title || '');
  const [instruction, setInstruction] = useState(suggested?.instruction || '');
  const [scope, setScope] = useState<LearnedRuleScope>(suggested?.scopeSuggestion || 'repo');

  if (!suggested) return null;

  if (suggested.savedRuleId) {
    return (
      <div className="mt-2.5 bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-emerald-800 inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            Saved to AI Memory ({suggested.scopeSuggestion === 'global' ? 'All repos' : repoFullName})
          </span>
          <button
            type="button"
            onClick={onManageMemory}
            className="text-emerald-700 hover:text-emerald-900 font-semibold underline"
          >
            Manage
          </button>
        </div>
        <p className="font-semibold text-slate-900">{suggested.title}</p>
        <p className="text-slate-700 leading-relaxed">{suggested.instruction}</p>
      </div>
    );
  }

  return (
    <div className="mt-2.5 bg-blue-50/70 border border-blue-200 rounded-lg p-3 text-xs space-y-2.5">
      <div className="flex items-center gap-1.5 font-semibold text-blue-900">
        <BookMarked className="w-3.5 h-3.5 text-blue-600 shrink-0" />
        Train AI to Remember Your Approach
      </div>

      <div className="space-y-1.5">
        <label className="block text-[11px] font-semibold text-slate-700">
          Rule Title
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </label>
        <label className="block text-[11px] font-semibold text-slate-700">
          Instruction for Future Reviews
          <textarea
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </label>
      </div>

      <div>
        <span className="block text-[11px] font-semibold text-slate-700 mb-1">Apply Rule To</span>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setScope('repo')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-semibold transition-colors ${
              scope === 'repo'
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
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
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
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
        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
      >
        <Check className="w-3.5 h-3.5" />
        Save Rule to AI Memory
      </button>
    </div>
  );
};

export const ReviewCoachChat: React.FC<ReviewCoachChatProps> = ({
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
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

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

  const submitMessage = async (text: string) => {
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

  const handleSubmit = (e: React.FormEvent) => {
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
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
      role="dialog"
      aria-modal="true"
      aria-label="AI Review Coach Chat"
    >
      <div className="w-full max-w-md bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
              AI Review Coach
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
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
                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Review Coach"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Focused Finding Selector */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="coach-focus-finding" className="text-[11px] font-semibold text-slate-600">
              Discussing Finding
            </label>
            {focusedFinding && (
              <button
                type="button"
                onClick={() => onSelectFocusFinding(null)}
                className="text-[11px] font-semibold text-blue-600 hover:text-blue-700"
              >
                Switch to General PR
              </button>
            )}
          </div>
          <select
            id="coach-focus-finding"
            value={focusedFinding?.id || ''}
            onChange={(e) => onSelectFocusFinding(e.target.value || null)}
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-800"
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
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 space-y-2">
                <p className="font-bold text-slate-900 flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                  Challenge mistakes &amp; teach your coding approach
                </p>
                <p className="leading-relaxed text-slate-600">
                  If the AI flagged intentional code, explain why your approach is right. I will immediately dismiss the finding, recalculate the PR quality score, and offer to save a reusable rule for future reviews.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Quick Prompts
                </p>
                <div className="space-y-1.5">
                  {quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={sending}
                      onClick={() => void submitMessage(prompt)}
                      className="w-full text-left px-3 py-2 text-xs text-slate-700 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50/40 rounded-lg transition-colors"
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
                  <span className="text-[10px] font-mono text-slate-400 mb-1 truncate max-w-[90%]">
                    Re: {msg.targetFindingTitle}
                  </span>
                )}
                <div
                  className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-50 border border-slate-200 text-slate-800'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.content}</p>

                  {msg.dismissedFindingId && (
                    <div className="mt-2.5 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] text-emerald-900">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        Dismissed finding
                        {msg.scoreDelta && (
                          <span className="font-mono tabular-nums">
                            · Score {msg.scoreDelta.before} → {msg.scoreDelta.after}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => void updateFindingStatus(msg.dismissedFindingId!, 'open')}
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-900 shrink-0"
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
                        navigate('settings');
                      }}
                    />
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              AI Review Coach is analyzing your instruction...
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Input Composer */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 bg-white space-y-2">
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
              className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message to AI Review Coach"
              className="px-3.5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-40 inline-flex items-center gap-1.5 shrink-0"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Send
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Tip: Tell the AI when a flagged pattern is intentional to dismiss it, recalculate score, and save a rule.
          </p>
        </form>
      </div>
    </div>
  );
};
