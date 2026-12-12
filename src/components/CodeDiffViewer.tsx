import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Code2,
  Columns2,
  Copy,
  FileCode2,
  Filter,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Plus,
  Rows2,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { PullRequestFile, ReviewFinding } from '../../shared/types';
import { useApp } from '../context/AppContext';
import { formatRelativeTime } from '../utils/formatters';
import { findBestMatchingDiffFile } from '../utils/uxHelpers';
import { CodeComparisonBlock } from './CodeComparisonBlock';
import { SeverityBadge } from './ui';

interface ParsedDiffRow {
  oldLineNo: number | null;
  newLineNo: number | null;
  type: 'add' | 'del' | 'context' | 'hunk';
  oldText: string;
  newText: string;
  rawLine: string;
}

function parsePatchRows(patch: string): ParsedDiffRow[] {
  const lines = (patch || '').replace(/\r\n/g, '\n').split('\n');
  const isUnifiedDiff = lines.some(
    (l) =>
      l.startsWith('@@') ||
      l.startsWith('+++ ') ||
      l.startsWith('--- ') ||
      l.startsWith('+') ||
      l.startsWith('-'),
  );

  const rows: ParsedDiffRow[] = [];
  let oldCursor = 1;
  let newCursor = 1;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    if (line.startsWith('@@')) {
      const match = line.match(/@@\s*-(\d+)(?:,\d+)?\s*\+(\d+)(?:,\d+)?\s*@@/);
      if (match) {
        oldCursor = Number.parseInt(match[1], 10);
        newCursor = Number.parseInt(match[2], 10);
      }
      rows.push({
        oldLineNo: null,
        newLineNo: null,
        type: 'hunk',
        oldText: line,
        newText: line,
        rawLine: line,
      });
      continue;
    }

    if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('diff --git')) {
      continue;
    }

    if (isUnifiedDiff && line.startsWith('-') && !line.startsWith('---')) {
      rows.push({
        oldLineNo: oldCursor++,
        newLineNo: null,
        type: 'del',
        oldText: line.slice(1),
        newText: '',
        rawLine: line,
      });
      continue;
    }

    if (isUnifiedDiff && line.startsWith('+') && !line.startsWith('+++')) {
      rows.push({
        oldLineNo: null,
        newLineNo: newCursor++,
        type: 'add',
        oldText: '',
        newText: line.slice(1),
        rawLine: line,
      });
      continue;
    }

    const cleanContext = isUnifiedDiff && line.startsWith(' ') ? line.slice(1) : line;
    rows.push({
      oldLineNo: oldCursor++,
      newLineNo: newCursor++,
      type: 'context',
      oldText: cleanContext,
      newText: cleanContext,
      rawLine: line,
    });
  }

  return rows;
}

function parseNoteContentWithSuggestion(raw: string): {
  noteBody: string;
  suggestionCode: string | null;
} {
  const match = raw.match(/```suggestion\n([\s\S]*?)\n```/);
  if (!match) {
    return { noteBody: raw, suggestionCode: null };
  }
  const noteBody = raw.replace(/```suggestion\n[\s\S]*?\n```/, '').trim();
  return {
    noteBody,
    suggestionCode: match[1],
  };
}

export interface DiffFocusTarget {
  filePath: string;
  lineNumber: number;
  findingId?: string;
  nonce: number;
}

function makeDiffRowDomId(filePath: string, lineNumber: number): string {
  const safePath = filePath.replace(/[^a-zA-Z0-9_-]+/g, '-');
  return `diff-line-${safePath}-L${lineNumber}`;
}

function makeDiffFileDomId(filePath: string): string {
  return `diff-file-${filePath.replace(/[^a-zA-Z0-9_-]+/g, '-')}`;
}

export const CodeDiffViewer: React.FC<{
  prId?: string;
  files: PullRequestFile[];
  findings?: ReviewFinding[];
  isRealGitHubPr?: boolean;
  focusTarget?: DiffFocusTarget | null;
  onClearFocus?: () => void;
  onBackToFindings?: () => void;
  onOpenFullFile?: (filePath: string) => void;
}> = ({
  prId,
  files,
  findings = [],
  isRealGitHubPr = false,
  focusTarget = null,
  onClearFocus,
  onBackToFindings,
  onOpenFullFile,
}) => {
  const { addInlineCodeNote, postReviewToGitHub, currentUserName, currentUserInitials } = useApp();

  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [diffMode, setDiffMode] = useState<'side_by_side' | 'unified'>('side_by_side');
  const [changesOnly, setChangesOnly] = useState<boolean>(false);

  // Active inline line-comment composer state: keyed by `${filePath}:${lineNo}`
  const [activeCommentTarget, setActiveCommentTarget] = useState<{
    filePath: string;
    lineNo: number;
    codeLine: string;
  } | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [includeSuggestion, setIncludeSuggestion] = useState<boolean>(false);
  const [suggestionDraft, setSuggestionDraft] = useState<string>('');
  const [noteSeverity, setNoteSeverity] = useState<ReviewFinding['severity']>('medium');
  const [expandedComparisonIds, setExpandedComparisonIds] = useState<Record<string, boolean>>({});
  const [syncingToGitHub, setSyncingToGitHub] = useState<boolean>(false);

  const resolvedFocusFile = useMemo(
    () => (focusTarget ? findBestMatchingDiffFile(files, focusTarget.filePath) : null),
    [files, focusTarget],
  );

  useEffect(() => {
    if (!focusTarget || !resolvedFocusFile) return;
    if (changesOnly) {
      setChangesOnly(false);
    }
    if (focusTarget.findingId) {
      setExpandedComparisonIds((prev) => ({ ...prev, [focusTarget.findingId!]: true }));
    }
    const timer = window.setTimeout(() => {
      const lineEl = document.getElementById(
        makeDiffRowDomId(resolvedFocusFile.path, focusTarget.lineNumber),
      );
      const fileEl = document.getElementById(makeDiffFileDomId(resolvedFocusFile.path));
      (lineEl || fileEl)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focusTarget, resolvedFocusFile]);

  if (files.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        No file diff patches attached to this pull request snapshot.
      </div>
    );
  }

  const copyPatch = async (file: PullRequestFile) => {
    try {
      await navigator.clipboard.writeText(file.patch);
      setCopiedPath(file.path);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const openLineComposer = (filePath: string, lineNo: number, codeLine: string) => {
    setActiveCommentTarget({ filePath, lineNo, codeLine });
    setNoteDraft('');
    setSuggestionDraft(codeLine);
    setIncludeSuggestion(false);
    setNoteSeverity('medium');
  };

  const handleSaveInlineNote = async (postToGitAfter = false) => {
    if (!activeCommentTarget) return;
    if (!noteDraft.trim() && (!includeSuggestion || !suggestionDraft.trim())) return;

    const targetPrId = prId || findings[0]?.prId || 'pr-1';
    await addInlineCodeNote({
      prId: targetPrId,
      filePath: activeCommentTarget.filePath,
      lineNumber: activeCommentTarget.lineNo,
      noteContent: noteDraft.trim(),
      oldCodeLine: activeCommentTarget.codeLine,
      suggestedCode: includeSuggestion ? suggestionDraft : undefined,
      severity: noteSeverity,
    });

    setActiveCommentTarget(null);
    setNoteDraft('');
    setIncludeSuggestion(false);

    if (postToGitAfter && targetPrId && isRealGitHubPr) {
      setSyncingToGitHub(true);
      await postReviewToGitHub({
        prId: targetPrId,
        event: 'COMMENT',
        includeInlineComments: true,
        useGitHubSuggestions: true,
      });
      setSyncingToGitHub(false);
    }
  };

  const handleSyncAllInlineNotesToGitHub = async () => {
    const targetPrId = prId || findings[0]?.prId;
    if (!targetPrId) return;
    setSyncingToGitHub(true);
    await postReviewToGitHub({
      prId: targetPrId,
      event: 'COMMENT',
      includeInlineComments: true,
      useGitHubSuggestions: true,
    });
    setSyncingToGitHub(false);
  };

  const totalInlineNotesCount = findings.reduce(
    (sum, f) => sum + (f.notes ? f.notes.length : 0),
    0,
  );

  const renderInlineThreadAndComposer = (
    filePath: string,
    lineNo: number,
    codeLine: string,
    lineFindings: ReviewFinding[],
  ) => {
    const isComposerOpen =
      activeCommentTarget?.filePath === filePath && activeCommentTarget?.lineNo === lineNo;

    if (lineFindings.length === 0 && !isComposerOpen) return null;

    return (
      <div
        className="bg-slate-50/95 border-y border-blue-200/80 px-4 py-3 space-y-3 font-sans"
        data-testid={`inline-code-thread-${lineNo}`}
      >
        {/* Existing Findings & Reviewer Inline Notes on this exact line */}
        {lineFindings.map((finding) => {
          const isCompExpanded = Boolean(expandedComparisonIds[finding.id]);
          return (
            <div
              key={finding.id}
              className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden"
            >
              <div className="px-3.5 py-2 bg-slate-900 text-white flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-[11px] font-bold bg-blue-500/25 text-blue-200 border border-blue-400/30 px-2 py-0.5 rounded">
                    Line {lineNo}
                  </span>
                  <SeverityBadge severity={finding.severity} />
                  <span className="text-xs font-bold text-white">{finding.title}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedComparisonIds((prev) => ({
                        ...prev,
                        [finding.id]: !prev[finding.id],
                      }))
                    }
                    className="text-[11px] font-semibold text-blue-300 hover:text-white px-2 py-0.5 rounded bg-white/10"
                  >
                    {isCompExpanded ? 'Hide Old vs. New Code' : 'View Old vs. New Code'}
                  </button>
                  {!isComposerOpen && (
                    <button
                      type="button"
                      onClick={() => openLineComposer(filePath, lineNo, codeLine)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300 hover:text-white px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30"
                    >
                      <MessageSquarePlus className="w-3 h-3" />
                      Add Note Here
                    </button>
                  )}
                </div>
              </div>

              <div className="p-3.5 space-y-2.5 text-xs">
                <p className="text-slate-700 leading-relaxed">{finding.description}</p>

                {isCompExpanded && (
                  <div className="pt-1">
                    <CodeComparisonBlock finding={finding} compact />
                  </div>
                )}

                {/* Developer / Reviewer Inline Notes on this line */}
                {finding.notes && finding.notes.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                      Reviewer Inline Code Notes ({finding.notes.length})
                    </div>
                    {finding.notes.map((n) => {
                      const parsed = parseNoteContentWithSuggestion(n.content);
                      return (
                        <div
                          key={n.id}
                          data-testid="inline-saved-code-note"
                          className="bg-blue-50/50 border border-blue-200/80 rounded-lg p-2.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                              <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold inline-flex items-center justify-center">
                                {n.authorName.slice(0, 2).toUpperCase()}
                              </span>
                              {n.authorName}
                              <span className="text-[10px] font-medium text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded">
                                Inline Line {lineNo} Note
                              </span>
                            </span>
                            <span className="text-slate-400">{formatRelativeTime(n.createdAt)}</span>
                          </div>
                          {parsed.noteBody && (
                            <p className="text-xs text-slate-800 leading-relaxed pl-6">
                              {parsed.noteBody}
                            </p>
                          )}
                          {parsed.suggestionCode && (
                            <div className="ml-6 border border-emerald-300 rounded-md overflow-hidden bg-emerald-50/50">
                              <div className="px-2.5 py-1 bg-emerald-100/80 border-b border-emerald-200 text-[10px] font-bold text-emerald-950 flex items-center justify-between">
                                <span className="inline-flex items-center gap-1.5">
                                  <Check className="w-3 h-3 text-emerald-700" />
                                  Suggested Code Change on Line {lineNo}
                                </span>
                                <span className="font-mono">GitHub Suggestion Block</span>
                              </div>
                              <pre className="p-2.5 font-mono text-xs text-emerald-950 whitespace-pre-wrap break-all">
                                + {parsed.suggestionCode}
                              </pre>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* GitHub-Style Inline Line Comment & Code Suggestion Composer */}
        {isComposerOpen && (
          <div
            data-testid="inline-code-note-composer"
            className="bg-white border-2 border-blue-500 rounded-xl shadow-md overflow-hidden"
          >
            <div className="px-3.5 py-2 bg-blue-50 border-b border-blue-200 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold inline-flex items-center justify-center">
                  {currentUserInitials || 'RV'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  <MessageSquare className="w-3.5 h-3.5 text-blue-600" />
                  Write Inline Developer Note on <code className="font-mono text-blue-700">{filePath}:{lineNo}</code>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Inline note severity"
                  value={noteSeverity}
                  onChange={(e) => setNoteSeverity(e.target.value as ReviewFinding['severity'])}
                  className="px-2 py-1 text-[11px] font-semibold bg-white border border-slate-200 rounded-md text-slate-700"
                >
                  <option value="informational">Note / Comment</option>
                  <option value="low">Low Suggestion</option>
                  <option value="medium">Medium Issue</option>
                  <option value="high">High Issue</option>
                  <option value="critical">Critical Blocker</option>
                </select>

                <button
                  type="button"
                  data-testid="toggle-inline-code-suggestion-btn"
                  onClick={() => {
                    setIncludeSuggestion((v) => !v);
                    if (!suggestionDraft) setSuggestionDraft(codeLine);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border ${
                    includeSuggestion
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <Code2 className="w-3 h-3" />
                  {includeSuggestion ? 'Code Suggestion Added' : '+/- Insert Code Suggestion'}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveCommentTarget(null)}
                  aria-label="Cancel inline note"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-3.5 space-y-3">
              <textarea
                rows={3}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={`Write a review note for the developer on line ${lineNo} (e.g., why this line needs changing or what pattern to use)...`}
                aria-label={`Inline review note for line ${lineNo}`}
                data-testid="inline-code-note-textarea"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />

              {includeSuggestion && (
                <div className="border border-emerald-300 rounded-lg overflow-hidden bg-emerald-50/40">
                  <div className="px-3 py-1.5 bg-emerald-100/70 border-b border-emerald-200 flex items-center justify-between text-[11px] font-bold text-emerald-950">
                    <span className="inline-flex items-center gap-1.5">
                      <Code2 className="w-3.5 h-3.5 text-emerald-700" />
                      Suggested Code Replacement for Line {lineNo}
                    </span>
                    <span className="font-mono text-[10px] text-emerald-800">```suggestion</span>
                  </div>
                  <textarea
                    rows={3}
                    value={suggestionDraft}
                    onChange={(e) => setSuggestionDraft(e.target.value)}
                    aria-label={`Suggested code replacement for line ${lineNo}`}
                    data-testid="inline-code-suggestion-textarea"
                    className="w-full p-2.5 font-mono text-xs bg-white text-slate-900 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] text-slate-500">
                  Posting as <strong className="text-slate-700">{currentUserName}</strong> · Visible inline on code line {lineNo} &amp; in Formal PR Report
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveCommentTarget(null)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveInlineNote(false)}
                    data-testid="save-inline-code-note-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-2xs"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    Add Note on Line {lineNo}
                  </button>
                  {isRealGitHubPr && (
                    <button
                      type="button"
                      disabled={syncingToGitHub}
                      onClick={() => void handleSaveInlineNote(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Save &amp; Post to GitHub PR
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {focusTarget && resolvedFocusFile && (
        <div
          data-testid="diff-jump-banner"
          className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs"
        >
          <span className="text-blue-900 font-medium">
            Jumped to{' '}
            <code className="font-mono font-bold text-blue-800">
              {resolvedFocusFile.path}:{focusTarget.lineNumber}
            </code>
          </span>
          <div className="flex items-center gap-2">
            {onBackToFindings && (
              <button
                type="button"
                data-testid="diff-jump-back-btn"
                onClick={onBackToFindings}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-100 rounded-md whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Findings
              </button>
            )}
            {onClearFocus && (
              <button
                type="button"
                onClick={onClearFocus}
                aria-label="Clear focused diff line"
                className="p-1 text-blue-600 hover:text-blue-900 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Global Diff Toolbar: Side-by-Side (Old vs New) vs Unified + Changes Only toggle + GitHub Sync */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs font-bold text-slate-900">
              PR Code Diff &amp; GitHub-Style Inline Line Notes
            </h3>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
              <MessageSquarePlus className="w-3.5 h-3.5" />
              Click + on any code line to write a note for the developer
            </span>
            {totalInlineNotesCount > 0 && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                {totalInlineNotesCount} Inline Developer Note{totalInlineNotesCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Click the <strong className="text-blue-700">+</strong> button next to any line number to attach a review note or code suggestion directly to that line of code.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {isRealGitHubPr && (
            <button
              type="button"
              disabled={syncingToGitHub}
              onClick={() => void handleSyncAllInlineNotesToGitHub()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
            >
              {syncingToGitHub ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              Post Inline Notes to GitHub PR
            </button>
          )}

          <button
            type="button"
            onClick={() => setChangesOnly((prev) => !prev)}
            data-testid="diff-changes-only-toggle"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
              changesOnly
                ? 'bg-blue-50 text-blue-700 border-blue-200'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            {changesOnly ? 'Showing Changes Only' : 'Show Changes Only'}
          </button>

          <div
            role="group"
            aria-label="PR diff comparison layout"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          >
            <button
              type="button"
              onClick={() => setDiffMode('side_by_side')}
              data-testid="diff-mode-side-by-side"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                diffMode === 'side_by_side'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              Side-by-Side (Old vs New)
            </button>
            <button
              type="button"
              onClick={() => setDiffMode('unified')}
              data-testid="diff-mode-unified"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                diffMode === 'unified'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Rows2 className="w-3.5 h-3.5" />
              Unified Diff
            </button>
          </div>
        </div>
      </div>

      {files.map((file) => {
        const parsedRows = parsePatchRows(file.patch);
        const hasExplicitDelOrAdd = parsedRows.some((r) => r.type === 'add' || r.type === 'del');
        const visibleRows =
          changesOnly && hasExplicitDelOrAdd
            ? parsedRows.filter((r) => r.type === 'add' || r.type === 'del' || r.type === 'hunk')
            : parsedRows;

        const fileFindings = findings.filter(
          (f) =>
            f.status === 'open' &&
            (f.filePath === file.path ||
              file.path.endsWith(f.filePath) ||
              f.filePath.endsWith(file.path)),
        );

        return (
          <div
            key={file.path}
            id={makeDiffFileDomId(file.path)}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden space-y-0"
          >
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <FileCode2 className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="text-xs font-mono font-semibold text-slate-900 truncate">
                  {file.path}
                </span>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-200/70 text-slate-700 capitalize">
                  {file.status}
                </span>
                {fileFindings.length > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                    {fileFindings.length} inline finding(s) / note(s)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs font-mono font-semibold tabular-nums text-emerald-700">
                  +{file.additions}
                </span>
                <span className="text-xs font-mono font-semibold tabular-nums text-red-600">
                  -{file.deletions}
                </span>
                {isRealGitHubPr && onOpenFullFile && (
                  <button
                    type="button"
                    onClick={() => onOpenFullFile(file.path)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors"
                  >
                    <Code2 className="w-3 h-3 text-blue-600" />
                    Full File
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void copyPatch(file)}
                  aria-label={`Copy patch for ${file.path}`}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors"
                >
                  {copiedPath === file.path ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {diffMode === 'side_by_side' ? (
              <div className="overflow-x-auto">
                <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-100/70 text-[11px] font-semibold">
                  <div className="px-3.5 py-1.5 text-red-900 border-r border-slate-200">
                    Old Code (Base / Removed `-`)
                  </div>
                  <div className="px-3.5 py-1.5 text-emerald-900">
                    New Code (PR Changes / Added `+` · Click + on any line to add note)
                  </div>
                </div>
                <div className="divide-y divide-slate-100 font-mono text-xs leading-5">
                  {visibleRows.map((row, idx) => {
                    if (row.type === 'hunk') {
                      return (
                        <div
                          key={idx}
                          className="px-4 py-1 bg-blue-50/70 text-blue-800 font-mono text-[11px]"
                        >
                          {row.rawLine}
                        </div>
                      );
                    }

                    const isDel = row.type === 'del';
                    const isAdd = row.type === 'add';
                    const effectiveLineNo = row.newLineNo ?? row.oldLineNo ?? idx + 1;
                    const codeText = (row.newText || row.oldText || '').trim();
                    const rowFindings = fileFindings.filter(
                      (f) => f.lineNumber === row.newLineNo || f.lineNumber === row.oldLineNo,
                    );

                    const isFocusedLine = Boolean(
                      focusTarget &&
                        resolvedFocusFile?.path === file.path &&
                        (row.newLineNo === focusTarget.lineNumber ||
                          row.oldLineNo === focusTarget.lineNumber ||
                          effectiveLineNo === focusTarget.lineNumber),
                    );

                    return (
                      <div
                        key={idx}
                        id={makeDiffRowDomId(file.path, effectiveLineNo)}
                        data-diff-focused={isFocusedLine ? 'true' : undefined}
                      >
                        <div
                          className={`group grid grid-cols-2 divide-x divide-slate-200 ${
                            isFocusedLine
                              ? 'ring-2 ring-inset ring-blue-500 bg-blue-50/70'
                              : 'hover:bg-blue-50/20'
                          }`}
                        >
                          {/* Left column: Old Code */}
                          <div
                            className={`flex items-start px-2 py-0.5 min-w-0 ${
                              isDel
                                ? 'bg-red-50 text-red-950'
                                : isAdd
                                  ? 'bg-slate-50/50 text-slate-300'
                                  : 'text-slate-600'
                            }`}
                          >
                            <span className="w-8 shrink-0 select-none text-slate-400 tabular-nums text-right pr-2">
                              {row.oldLineNo ?? ''}
                            </span>
                            <span className="w-4 shrink-0 select-none text-red-500">
                              {isDel ? '-' : ' '}
                            </span>
                            <pre className="whitespace-pre-wrap break-all flex-1">
                              {isAdd ? '' : row.oldText || ' '}
                            </pre>
                          </div>

                          {/* Right column: New Code + GitHub-style '+' inline comment button */}
                          <div
                            className={`flex items-start px-2 py-0.5 min-w-0 ${
                              isAdd
                                ? 'bg-emerald-50 text-emerald-950'
                                : isDel
                                  ? 'bg-slate-50/50 text-slate-300'
                                  : 'text-slate-800'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => openLineComposer(file.path, effectiveLineNo, codeText)}
                              title={`Add inline review note on ${file.path}:${effectiveLineNo}`}
                              aria-label={`Add inline review note on line ${effectiveLineNo}`}
                              data-testid={`add-line-note-btn-${effectiveLineNo}`}
                              className="w-5 h-5 mr-1 rounded bg-blue-600 text-white inline-flex items-center justify-center opacity-80 group-hover:opacity-100 hover:bg-blue-700 hover:scale-105 transition-all shrink-0 shadow-2xs"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            <span className="w-7 shrink-0 select-none text-slate-400 tabular-nums text-right pr-2">
                              {row.newLineNo ?? ''}
                            </span>
                            <span className="w-4 shrink-0 select-none text-emerald-600">
                              {isAdd ? '+' : ' '}
                            </span>
                            <pre className="whitespace-pre-wrap break-all flex-1">
                              {isDel ? '' : row.newText || ' '}
                            </pre>
                          </div>
                        </div>

                        {/* Inline Thread & Composer directly below this line */}
                        {renderInlineThreadAndComposer(
                          file.path,
                          effectiveLineNo,
                          codeText,
                          rowFindings,
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto font-mono text-xs leading-6 divide-y divide-slate-100">
                {visibleRows.map((row, idx) => {
                  const isAdd = row.type === 'add';
                  const isDel = row.type === 'del';
                  const isHunk = row.type === 'hunk';
                  const effectiveLineNo = row.newLineNo ?? row.oldLineNo ?? idx + 1;
                  const codeText = (row.newText || row.oldText || '').trim();
                  const rowFindings = isHunk
                    ? []
                    : fileFindings.filter(
                        (f) => f.lineNumber === row.newLineNo || f.lineNumber === row.oldLineNo,
                      );

                  const isFocusedLine = Boolean(
                    !isHunk &&
                      focusTarget &&
                      resolvedFocusFile?.path === file.path &&
                      (row.newLineNo === focusTarget.lineNumber ||
                        row.oldLineNo === focusTarget.lineNumber ||
                        effectiveLineNo === focusTarget.lineNumber),
                  );

                  return (
                    <div
                      key={idx}
                      id={!isHunk ? makeDiffRowDomId(file.path, effectiveLineNo) : undefined}
                      data-diff-focused={isFocusedLine ? 'true' : undefined}
                    >
                      <div
                        className={`group flex items-start px-3 py-0.5 ${
                          isFocusedLine
                            ? 'ring-2 ring-inset ring-blue-500 bg-blue-100/70 text-slate-900'
                            : isAdd
                              ? 'bg-emerald-50 text-emerald-950'
                              : isDel
                                ? 'bg-red-50 text-red-950'
                                : isHunk
                                  ? 'bg-blue-50/70 text-blue-800'
                                  : 'text-slate-700'
                        }`}
                      >
                        {!isHunk ? (
                          <button
                            type="button"
                            onClick={() => openLineComposer(file.path, effectiveLineNo, codeText)}
                            title={`Add inline review note on ${file.path}:${effectiveLineNo}`}
                            aria-label={`Add inline review note on line ${effectiveLineNo}`}
                            data-testid={`add-line-note-btn-${effectiveLineNo}`}
                            className="w-5 h-5 mr-1.5 mt-0.5 rounded bg-blue-600 text-white inline-flex items-center justify-center opacity-80 group-hover:opacity-100 hover:bg-blue-700 transition-all shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="w-5 mr-1.5 shrink-0" />
                        )}
                        <span className="w-9 shrink-0 select-none text-slate-400 tabular-nums text-right pr-3">
                          {isHunk ? '' : effectiveLineNo}
                        </span>
                        <pre className="whitespace-pre flex-1">{row.rawLine}</pre>
                      </div>

                      {!isHunk &&
                        renderInlineThreadAndComposer(
                          file.path,
                          effectiveLineNo,
                          codeText,
                          rowFindings,
                        )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Inline Code Doctor Old Code vs Suggested New Code Comparisons for this file */}
            {fileFindings.length > 0 && (
              <div className="border-t border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                    Trayistats Code Summary: Old Code vs. Suggested New Code in{' '}
                    <code className="font-mono">{file.path}</code>
                  </p>
                  <span className="text-[11px] text-slate-500">
                    Side-by-side comparison of current PR code vs. optimized replacement
                  </span>
                </div>
                <div className="space-y-3">
                  {fileFindings.slice(0, 6).map((finding) => (
                    <div key={finding.id} className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <SeverityBadge severity={finding.severity} />
                        <span className="text-xs font-bold text-slate-900">{finding.title}</span>
                        <span className="text-[11px] font-mono text-blue-700">
                          Line {finding.lineNumber}
                        </span>
                      </div>
                      <CodeComparisonBlock finding={finding} compact />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
