import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  FileCode2,
  FolderGit2,
  FolderOpen,
  Lightbulb,
  Search,
} from 'lucide-react';
import { SeverityBadge } from '../common/ui.jsx';

/**
 * Parses a GitHub unified diff patch into display rows with old/new line numbers.
 */
function parseUnifiedPatch(patch) {
  if (!patch || typeof patch !== 'string') return [];
  const rawLines = patch.split('\n');
  const rows = [];
  let oldLine = 0;
  let newLine = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
    if (hunkMatch) {
      oldLine = Number(hunkMatch[1]);
      newLine = Number(hunkMatch[2]);
      rows.push({ kind: 'hunk', text: line, oldNum: null, newNum: null, key: `h-${i}` });
      continue;
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      rows.push({ kind: 'add', text: line.slice(1), oldNum: null, newNum: newLine, key: `a-${i}` });
      newLine += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      rows.push({ kind: 'del', text: line.slice(1), oldNum: oldLine, newNum: null, key: `d-${i}` });
      oldLine += 1;
    } else {
      rows.push({ kind: 'ctx', text: line.startsWith(' ') ? line.slice(1) : line, oldNum: oldLine, newNum: newLine, key: `c-${i}` });
      oldLine += 1;
      newLine += 1;
    }
  }
  return rows;
}

/**
 * Simple GitHub-style file browser + full-width unified diff viewer.
 * Shows real unified diff lines (`file.patch`) when available, otherwise falls
 * back to finding before/after hunks. Hovering or clicking any flagged line
 * displays an inline suggestion tooltip with Copy Support.
 */
export const GitHubHealthDiffViewer = ({ audit, onBrowseRepo }) => {
  const openFindings = useMemo(
    () => (audit.findings || []).filter((f) => f.status === 'open'),
    [audit.findings],
  );

  const allFiles = useMemo(() => {
    const byPath = new Map();
    for (const f of audit.files || []) {
      byPath.set(f.path, {
        path: f.path,
        patch: f.patch || '',
        additions: f.additions || 0,
        deletions: f.deletions || 0,
        findings: [],
      });
    }
    for (const finding of openFindings) {
      const p = finding.filePath || 'unknown';
      const existing = byPath.get(p) || {
        path: p,
        patch: '',
        additions: 0,
        deletions: 0,
        findings: [],
      };
      existing.findings.push(finding);
      byPath.set(p, existing);
    }
    return Array.from(byPath.values()).sort((a, b) => {
      if (b.findings.length !== a.findings.length) return b.findings.length - a.findings.length;
      return a.path.localeCompare(b.path);
    });
  }, [audit.files, openFindings]);

  const [fileQuery, setFileQuery] = useState('');
  const [selectedPath, setSelectedPath] = useState(() => allFiles[0]?.path || '');
  const [activeTooltipId, setActiveTooltipId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  const filteredFiles = useMemo(() => {
    const q = fileQuery.trim().toLowerCase();
    if (!q) return allFiles;
    return allFiles.filter((f) => f.path.toLowerCase().includes(q));
  }, [allFiles, fileQuery]);

  const activeFile = useMemo(
    () => allFiles.find((f) => f.path === selectedPath) || allFiles[0] || null,
    [allFiles, selectedPath],
  );

  const patchRows = useMemo(
    () => (activeFile?.patch ? parseUnifiedPatch(activeFile.patch) : []),
    [activeFile?.patch],
  );

  const findingsByLine = useMemo(() => {
    const map = new Map();
    for (const f of activeFile?.findings || []) {
      const ln = Number(f.lineNumber);
      if (Number.isFinite(ln) && ln > 0) {
        const list = map.get(ln) || [];
        list.push(f);
        map.set(ln, list);
      }
    }
    return map;
  }, [activeFile?.findings]);

  const handleCopySuggestion = (finding) => {
    const text = finding.suggestedFixAfter || '';
    if (!text) return;
    void navigator.clipboard?.writeText(`\`\`\`suggestion\n${text}\n\`\`\``);
    setCopiedId(finding.id);
    setTimeout(() => setCopiedId((prev) => (prev === finding.id ? null : prev)), 1800);
  };

  const renderTooltip = (finding) => (
    <div
      role="tooltip"
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={() => setActiveTooltipId(finding.id)}
      onMouseLeave={() => setActiveTooltipId(null)}
      className="absolute right-3 top-full mt-1 z-40 w-[min(90vw,440px)] bg-base-100 border border-primary/40 rounded-xl shadow-2xl p-3.5 space-y-2.5 whitespace-normal"
    >
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <Lightbulb className="w-3.5 h-3.5 text-warning shrink-0" />
            <span className="text-xs font-bold text-base-content">{finding.title}</span>
          </div>
          <SeverityBadge severity={finding.severity} />
        </div>
        <p className="text-xs text-base-content/80 leading-relaxed">{finding.description}</p>
      </div>
      {finding.whyItMatters && (
        <p className="text-[11px] bg-base-200/80 border border-base-300 rounded-lg px-2.5 py-1.5 text-base-content/75">
          <span className="font-semibold text-base-content">Why: </span>
          {finding.whyItMatters}
        </p>
      )}
      {finding.suggestedFixAfter && (
        <div className="border border-success/30 bg-success/10 rounded-lg overflow-hidden">
          <div className="px-2.5 py-1 border-b border-success/20 flex items-center justify-between text-[10px] font-semibold text-success">
            <span>Suggested change</span>
            <button
              type="button"
              onClick={() => handleCopySuggestion(finding)}
              className="inline-flex items-center gap-1 hover:underline"
            >
              {copiedId === finding.id ? (
                <>
                  <Check className="w-3 h-3" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" /> Copy
                </>
              )}
            </button>
          </div>
          <pre className="p-2 text-[11px] font-mono text-base-content whitespace-pre overflow-x-auto">
            {finding.suggestedFixAfter}
          </pre>
        </div>
      )}
    </div>
  );

  if (allFiles.length === 0) {
    return (
      <div className="py-12 text-center border border-dashed border-base-300 rounded-xl bg-base-200/40">
        <FileCode2 className="w-8 h-8 text-base-content/40 mx-auto mb-2" />
        <p className="text-sm font-semibold text-base-content">No files available</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 border border-base-300 rounded-xl overflow-hidden bg-base-100 min-h-[520px]">
      {/* Left File Tree (GitHub Merge Screen style) */}
      <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-base-300 bg-base-200/40 flex flex-col">
        <div className="p-2.5 border-b border-base-300">
          <label className="input input-bordered input-xs h-8 w-full bg-base-100 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-base-content/45 shrink-0" />
            <input
              type="text"
              value={fileQuery}
              onChange={(e) => setFileQuery(e.target.value)}
              placeholder="Filter files..."
              aria-label="Filter repository files"
              className="grow text-xs"
            />
          </label>
        </div>

        <div className="px-3 py-1.5 text-[11px] font-semibold text-base-content/55 flex items-center gap-1.5 border-b border-base-300/70">
          <FolderOpen className="w-3.5 h-3.5" />
          <span>{filteredFiles.length} file{filteredFiles.length === 1 ? '' : 's'}</span>
        </div>

        <ul className="divide-y divide-base-300/50 overflow-y-auto max-h-[340px] lg:max-h-[600px]">
          {filteredFiles.map((file) => {
            const isSelected = activeFile?.path === file.path;
            const fileName = file.path.split('/').pop() || file.path;
            const dirName = file.path.includes('/')
              ? file.path.slice(0, file.path.lastIndexOf('/'))
              : '';
            const count = file.findings.length;
            return (
              <li key={file.path}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPath(file.path);
                    setActiveTooltipId(null);
                  }}
                  className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors border-l-2 ${
                    isSelected
                      ? 'bg-primary/10 border-primary text-base-content'
                      : 'border-transparent hover:bg-base-200/80 text-base-content/80'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <FileCode2 className="w-3.5 h-3.5 shrink-0 text-base-content/55" />
                      <span className="font-mono font-semibold truncate">{fileName}</span>
                    </div>
                    {dirName && (
                      <p className="text-[10px] font-mono text-base-content/45 truncate pl-5">
                        {dirName}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {count > 0 ? (
                      <span className="badge badge-xs badge-warning badge-soft font-mono font-bold">
                        {count}
                      </span>
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                    )}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Right Wide Diff Viewer (No Awkward Wrapping) */}
      <div className="lg:col-span-9 flex flex-col bg-base-100 min-w-0">
        {activeFile && (
          <>
            <div className="px-4 py-2.5 bg-base-200/70 border-b border-base-300 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <FileCode2 className="w-4 h-4 text-base-content/60 shrink-0" />
                <span className="font-mono text-xs font-bold text-base-content truncate">
                  {activeFile.path}
                </span>
                {(activeFile.additions > 0 || activeFile.deletions > 0) && (
                  <span className="text-[11px] font-mono shrink-0">
                    <span className="text-success font-semibold">+{activeFile.additions}</span>{' '}
                    <span className="text-error font-semibold">-{activeFile.deletions}</span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] shrink-0">
                <span
                  className={`font-semibold ${
                    activeFile.findings.length > 0 ? 'text-warning' : 'text-success'
                  }`}
                >
                  {activeFile.findings.length > 0
                    ? `${activeFile.findings.length} suggestion${activeFile.findings.length === 1 ? '' : 's'}`
                    : 'Clean'}
                </span>
                {onBrowseRepo && (
                  <button
                    type="button"
                    onClick={() => onBrowseRepo(activeFile.path)}
                    className="btn btn-xs h-6 px-2 gap-1 bg-base-100 border border-base-300 hover:border-primary hover:text-primary font-sans"
                  >
                    <FolderGit2 className="w-3 h-3" />
                    Browse Repo
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-auto max-h-[600px]">
              {patchRows.length > 0 ? (
                <div className="font-mono text-[12px] leading-6 min-w-max">
                  {patchRows.map((row) => {
                    if (row.kind === 'hunk') {
                      return (
                        <div
                          key={row.key}
                          className="px-3 py-1 bg-info/10 text-base-content/65 border-y border-base-300/60"
                        >
                          {row.text}
                        </div>
                      );
                    }
                    const lineFindings =
                      row.newNum !== null ? findingsByLine.get(row.newNum) || [] : [];
                    const primaryFinding = lineFindings[0] || null;
                    const isTipOpen = primaryFinding && activeTooltipId === primaryFinding.id;

                    const rowBg = primaryFinding
                      ? 'bg-warning/15 hover:bg-warning/25'
                      : row.kind === 'add'
                        ? 'bg-success/10'
                        : row.kind === 'del'
                          ? 'bg-error/10'
                          : 'bg-base-100';

                    return (
                      <div
                        key={row.key}
                        className={`relative flex items-stretch ${rowBg} ${
                          primaryFinding ? 'cursor-pointer' : ''
                        }`}
                        onMouseEnter={
                          primaryFinding ? () => setActiveTooltipId(primaryFinding.id) : undefined
                        }
                        onMouseLeave={
                          primaryFinding
                            ? () =>
                                setActiveTooltipId((prev) =>
                                  prev === primaryFinding.id ? null : prev,
                                )
                            : undefined
                        }
                        onClick={
                          primaryFinding
                            ? () => setActiveTooltipId(isTipOpen ? null : primaryFinding.id)
                            : undefined
                        }
                      >
                        <span className="w-11 shrink-0 text-right pr-2 select-none text-base-content/40 border-r border-base-300/40 tabular-nums">
                          {row.oldNum ?? ''}
                        </span>
                        <span className="w-11 shrink-0 text-right pr-2 select-none text-base-content/50 border-r border-base-300/40 tabular-nums">
                          {row.newNum ?? ''}
                        </span>
                        <span
                          className={`w-5 shrink-0 text-center select-none font-bold ${
                            row.kind === 'add'
                              ? 'text-success'
                              : row.kind === 'del'
                                ? 'text-error'
                                : 'text-base-content/30'
                          }`}
                        >
                          {row.kind === 'add' ? '+' : row.kind === 'del' ? '-' : ' '}
                        </span>
                        <pre className="px-2 whitespace-pre flex-1">{row.text}</pre>
                        {primaryFinding && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveTooltipId(isTipOpen ? null : primaryFinding.id);
                            }}
                            className="sticky right-2 my-0.5 mr-2 px-1.5 h-5 inline-flex items-center gap-1 rounded bg-warning/20 border border-warning/40 text-[10px] font-sans font-bold text-base-content shrink-0"
                          >
                            <Lightbulb className="w-3 h-3 text-warning" />
                            {lineFindings.length > 1 ? `${lineFindings.length} tips` : 'Tip'}
                          </button>
                        )}
                        {isTipOpen && renderTooltip(primaryFinding)}
                      </div>
                    );
                  })}
                </div>
              ) : activeFile.findings.length === 0 ? (
                <div className="p-12 text-center">
                  <CheckCircle2 className="w-7 h-7 text-success mx-auto mb-2" />
                  <p className="text-sm font-semibold text-base-content">No issues found</p>
                </div>
              ) : (
                <div className="p-4 space-y-3">
                  {activeFile.findings.map((finding) => {
                    const baseLine = Number(finding.lineNumber) || 1;
                    const beforeLines = (finding.suggestedFixBefore || finding.evidence || '// Flagged code').split('\n');
                    const afterLines = (finding.suggestedFixAfter || '')
                      .split('\n')
                      .filter((l, idx, arr) => !(arr.length === 1 && l === ''));
                    const isOpen = activeTooltipId === finding.id;

                    return (
                      <div
                        key={finding.id}
                        className="relative border border-base-300 rounded-lg bg-base-100"
                        onMouseEnter={() => setActiveTooltipId(finding.id)}
                        onMouseLeave={() => setActiveTooltipId((prev) => (prev === finding.id ? null : prev))}
                        onClick={() => setActiveTooltipId(isOpen ? null : finding.id)}
                      >
                        <div className="px-3 py-1.5 bg-info/10 border-b border-base-300 flex items-center justify-between gap-2 text-[11px] font-mono text-base-content/75 rounded-t-lg">
                          <span className="truncate">
                            @@ -{baseLine},{beforeLines.length} +{baseLine},{afterLines.length || beforeLines.length} @@ {finding.title}
                          </span>
                          <span className="inline-flex items-center gap-1.5 shrink-0 font-sans">
                            <SeverityBadge severity={finding.severity} />
                            <Lightbulb className="w-3.5 h-3.5 text-warning" />
                          </span>
                        </div>
                        <div className="font-mono text-[12px] leading-6 overflow-x-auto cursor-pointer">
                          {beforeLines.map((line, i) => (
                            <div key={`b-${i}`} className="flex bg-error/10 min-w-max">
                              <span className="w-11 shrink-0 text-right pr-2 select-none text-error/70 border-r border-error/20 tabular-nums">
                                {baseLine + i}
                              </span>
                              <span className="w-5 shrink-0 text-center select-none text-error font-bold">-</span>
                              <pre className="px-2 whitespace-pre">{line}</pre>
                            </div>
                          ))}
                          {afterLines.map((line, i) => (
                            <div key={`a-${i}`} className="flex bg-success/10 min-w-max">
                              <span className="w-11 shrink-0 text-right pr-2 select-none text-success/80 border-r border-success/20 tabular-nums">
                                {baseLine + i}
                              </span>
                              <span className="w-5 shrink-0 text-center select-none text-success font-bold">+</span>
                              <pre className="px-2 whitespace-pre">{line}</pre>
                            </div>
                          ))}
                        </div>
                        {isOpen && renderTooltip(finding)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
