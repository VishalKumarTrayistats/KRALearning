import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileCode2,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReviewFinding, StaticCheckResult } from '../../shared/types';
import { useApp, type GitHubBranchSummary } from '../context/AppContext';
import { isSafeHttpUrl, scoreColorClasses } from '../utils/formatters';
import { MOTION_BUDGET, MOTION_EASE_OUT } from '../utils/motionHelpers';
import { highlightCodeLines } from '../utils/prismHighlight';
import {
  buildRepoFileTree,
  detectCodeLanguage,
  filterRepoTreeFiles,
  formatFileByteSize,
  getAncestorFolders,
  pickDefaultRepoFile,
  summarizeFileFindings,
  type LineRangeSelection,
  type RepoTreeEntry,
  type RepoTreeNode,
} from '../utils/repoExplorerHelpers';
import { SeverityBadge } from './ui';

interface RepoCodeExplorerDrawerProps {
  open: boolean;
  repoFullName: string;
  initialBranch?: string;
  initialFilePath?: string;
  existingFindings?: ReviewFinding[];
  onClose: () => void;
}

interface LoadedRepoFile {
  owner: string;
  repo: string;
  ref: string;
  path: string;
  sha: string;
  size: number;
  lineCount: number;
  content: string;
  htmlUrl: string;
  isBinary: boolean;
  isImage: boolean;
  tooLarge: boolean;
}

interface FileAuditState {
  qualityScore: number;
  summary: string;
  usedAi: boolean;
  modelUsed: string;
  aiNotice: string | null;
  checks: StaticCheckResult[];
  findings: ReviewFinding[];
}

export const RepoCodeExplorerDrawer: React.FC<RepoCodeExplorerDrawerProps> = ({
  open,
  repoFullName,
  initialBranch,
  initialFilePath,
  existingFindings = [],
  onClose,
}) => {
  const {
    fetchGitHubRepoTree,
    fetchGitHubRepoFile,
    analyzeGitHubRepoFile,
    pushToast,
  } = useApp();

  const [activeRef, setActiveRef] = useState(initialBranch || 'main');
  const [branches, setBranches] = useState<GitHubBranchSummary[]>([]);
  const [repoHtmlUrl, setRepoHtmlUrl] = useState<string>('');
  const [entries, setEntries] = useState<RepoTreeEntry[]>([]);
  const [treeTruncated, setTreeTruncated] = useState(false);
  const [loadingTree, setLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState('');

  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [fileQuery, setFileQuery] = useState('');
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(
    initialFilePath || null,
  );
  const [loadedFile, setLoadedFile] = useState<LoadedRepoFile | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState('');

  const [lineSelection, setLineSelection] = useState<LineRangeSelection | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [analyzingFile, setAnalyzingFile] = useState(false);
  const [fileAudit, setFileAudit] = useState<FileAuditState | null>(null);

  const fileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Close drawer on Escape (when quick search input isn't consuming Esc)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (fileQuery.trim()) {
          setFileQuery('');
          return;
        }
        onClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        fileSearchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, fileQuery, onClose]);

  const loadFile = useCallback(
    async (repo: string, filePath: string, ref: string) => {
      setSelectedFilePath(filePath);
      setLoadingFile(true);
      setFileError('');
      setFileAudit(null);
      setLineSelection(null);

      // Expand all parent folders so active file stays visible in tree
      const ancestors = getAncestorFolders(filePath);
      if (ancestors.length > 0) {
        setExpandedFolders((prev) => {
          const next = { ...prev };
          for (const folder of ancestors) next[folder] = true;
          return next;
        });
      }

      const res = await fetchGitHubRepoFile(repo, filePath, ref);
      setLoadingFile(false);
      if (!res.ok || !res.file) {
        setLoadedFile(null);
        setFileError(res.error || `Could not load ${filePath}`);
        return;
      }
      setLoadedFile(res.file);
    },
    [fetchGitHubRepoFile],
  );

  const loadTree = useCallback(
    async (repo: string, ref?: string, preferredPath?: string | null) => {
      if (!repo.trim()) return;
      setLoadingTree(true);
      setTreeError('');
      const res = await fetchGitHubRepoTree(repo, ref);
      setLoadingTree(false);

      if (!res.ok) {
        setEntries([]);
        setTreeError(res.error || 'Unable to load repository file tree.');
        return;
      }

      const resolvedRef = res.ref || ref || res.defaultBranch || 'main';
      setActiveRef(resolvedRef);
      setBranches(res.branches);
      setRepoHtmlUrl(res.htmlUrl || `https://github.com/${repo}`);
      setTreeTruncated(res.truncated);
      setEntries(res.entries);

      // Determine which file to open on this branch
      const hasPreferred =
        preferredPath &&
        res.entries.some((e) => e.type === 'blob' && e.path === preferredPath);
      const targetPath = hasPreferred
        ? preferredPath!
        : pickDefaultRepoFile(res.entries);

      if (targetPath) {
        void loadFile(repo, targetPath, resolvedRef);
      } else {
        setSelectedFilePath(null);
        setLoadedFile(null);
      }
    },
    [fetchGitHubRepoTree, loadFile],
  );

  useEffect(() => {
    if (!open || !repoFullName.trim()) return;
    setFileQuery('');
    setFileAudit(null);
    setLineSelection(null);
    setExpandedFolders({});
    const targetRef = initialBranch?.trim() || undefined;
    void loadTree(repoFullName, targetRef, initialFilePath || null);
  }, [open, repoFullName, initialBranch, initialFilePath, loadTree]);

  const nestedTree = useMemo(() => buildRepoFileTree(entries), [entries]);
  const quickSearchMatches = useMemo(
    () => (fileQuery.trim() ? filterRepoTreeFiles(entries, fileQuery, 40) : []),
    [entries, fileQuery],
  );
  const blobCount = useMemo(
    () => entries.filter((e) => e.type === 'blob').length,
    [entries],
  );

  const branchOptions = useMemo(() => {
    const names = new Set<string>();
    if (activeRef) names.add(activeRef);
    for (const b of branches) names.add(b.name);
    return Array.from(names);
  }, [branches, activeRef]);

  // Combine existing PR/repo findings + on-demand single-file scan findings for the active file
  const activeFileFindings = useMemo(() => {
    if (fileAudit) return fileAudit.findings;
    if (!selectedFilePath) return [];
    return existingFindings.filter(
      (f) => f.filePath === selectedFilePath || f.filePath.endsWith(`/${selectedFilePath}`),
    );
  }, [fileAudit, existingFindings, selectedFilePath]);

  const findingsByLine = useMemo(() => {
    const map = new Map<number, ReviewFinding[]>();
    for (const f of activeFileFindings) {
      const line = Math.max(1, f.lineNumber || 1);
      const bucket = map.get(line) || [];
      bucket.push(f);
      map.set(line, bucket);
    }
    return map;
  }, [activeFileFindings]);

  const fileFindingsByPath = useMemo(() => {
    const counts = new Map<string, number>();
    const combined = fileAudit
      ? [...existingFindings.filter((f) => f.filePath !== selectedFilePath), ...fileAudit.findings]
      : existingFindings;
    for (const f of combined) {
      if (f.status !== 'open') continue;
      counts.set(f.filePath, (counts.get(f.filePath) || 0) + 1);
    }
    return counts;
  }, [existingFindings, fileAudit, selectedFilePath]);

  const auditSummary = useMemo(
    () => summarizeFileFindings(activeFileFindings),
    [activeFileFindings],
  );

  const highlightedCode = useMemo(() => {
    if (!loadedFile?.content || loadedFile.isBinary || loadedFile.tooLarge) {
      return { lang: 'plain', highlightedLines: [] as string[] };
    }
    return highlightCodeLines(loadedFile.content, loadedFile.path);
  }, [loadedFile]);

  // Drawer renders inside AnimatePresence below so open/close transitions smoothly

  const handleToggleFolder = (folderPath: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folderPath]: !prev[folderPath],
    }));
  };

  const handleSelectBranch = (nextRef: string) => {
    if (!nextRef || nextRef === activeRef) return;
    setActiveRef(nextRef);
    void loadTree(repoFullName, nextRef, selectedFilePath);
  };

  const handleCopyFileCode = async () => {
    if (!loadedFile?.content) return;
    try {
      await navigator.clipboard.writeText(loadedFile.content);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      pushToast({
        type: 'warning',
        title: 'Copy unavailable',
        description: 'Clipboard access was denied by browser settings.',
      });
    }
  };

  const handleRunFileAnalysis = async () => {
    if (!selectedFilePath || !loadedFile || loadedFile.isBinary || loadedFile.tooLarge) return;
    setAnalyzingFile(true);
    const res = await analyzeGitHubRepoFile({
      repoInput: repoFullName,
      ref: activeRef,
      path: selectedFilePath,
      includeAi: true,
    });
    setAnalyzingFile(false);

    if (!res.ok) {
      pushToast({
        type: 'error',
        title: 'File Scan Failed',
        description: res.error || 'Could not inspect this file.',
      });
      return;
    }

    const nextFindings = res.findings || [];
    const safeScore =
      typeof res.qualityScore === 'number' && Number.isFinite(res.qualityScore)
        ? res.qualityScore
        : 100;
    setFileAudit({
      qualityScore: safeScore,
      summary: res.summary || 'File inspection complete.',
      usedAi: Boolean(res.usedAi),
      modelUsed: res.modelUsed || 'AST + Static Rules',
      aiNotice: res.aiNotice ?? null,
      checks: res.checks || [],
      findings: nextFindings,
    });

    if (nextFindings.length > 0) {
      const firstLine = nextFindings[0].lineNumber;
      setLineSelection({ startLine: firstLine, endLine: firstLine });
      setTimeout(() => {
        lineRefs.current[firstLine]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
  };

  const handleLineClick = (lineNo: number, shiftKey: boolean) => {
    setLineSelection((prev) => {
      if (shiftKey && prev) {
        return {
          startLine: Math.min(prev.startLine, lineNo),
          endLine: Math.max(prev.startLine, lineNo),
        };
      }
      return { startLine: lineNo, endLine: lineNo };
    });
  };

  const highlightedLines = highlightedCode.highlightedLines;
  const pathSegments = selectedFilePath ? selectedFilePath.split('/') : [];
  const showDarkCodeSurface = Boolean(
    !loadingFile && !fileError && loadedFile && !loadedFile.tooLarge && !loadedFile.isBinary,
  );

  const renderTreeNodes = (nodes: RepoTreeNode[], depth = 0): React.ReactNode => {
    return nodes.map((node) => {
      const paddingLeft = 10 + depth * 14;
      if (node.type === 'tree') {
        const isOpen = Boolean(expandedFolders[node.path]);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => handleToggleFolder(node.path)}
              style={{ paddingLeft }}
              aria-expanded={isOpen}
              className="w-full flex items-center gap-1.5 pr-2 py-1 text-left text-xs text-slate-700 hover:bg-slate-200/60 rounded transition-colors"
            >
              {isOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              {isOpen ? (
                <FolderOpen className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              )}
              <span className="truncate font-medium">{node.name}</span>
            </button>
            {isOpen && node.children.length > 0 && (
              <div>{renderTreeNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const isSelected = selectedFilePath === node.path;
      const issueCount = fileFindingsByPath.get(node.path) || 0;
      return (
        <button
          key={node.path}
          type="button"
          onClick={() => {
            setFileQuery('');
            void loadFile(repoFullName, node.path, activeRef);
          }}
          style={{ paddingLeft: paddingLeft + 16 }}
          className={`w-full flex items-center justify-between gap-2 pr-2.5 py-1 text-left text-xs rounded transition-colors ${
            isSelected
              ? 'bg-blue-50 text-blue-700 font-semibold'
              : 'text-slate-700 hover:bg-slate-200/60'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <FileCode2
              className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-blue-600' : 'text-slate-400'}`}
            />
            <span className="truncate font-mono text-[11.5px]">{node.name}</span>
          </span>
          {issueCount > 0 && (
            <span
              title={`${issueCount} finding(s) in this file`}
              className="w-2 h-2 rounded-full bg-red-500 shrink-0"
            />
          )}
        </button>
      );
    });
  };

  const drawerContent = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="repo-code-explorer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="repo-code-explorer-title"
          data-testid="repo-code-explorer-drawer"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: MOTION_BUDGET.drawerEnterSec, ease: MOTION_EASE_OUT }}
            className="w-full max-w-[1360px] h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
          >
        {/* Top GitHub-Style Repository Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <FolderGit2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="repo-code-explorer-title"
                  className="text-sm font-bold font-mono text-slate-900 truncate"
                >
                  {repoFullName}
                </h2>
                <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                  Read-Only Code Browser
                </span>
              </div>
            </div>

            {/* Branch Switcher */}
            <div className="flex items-center gap-1.5 ml-1">
              <GitBranch className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <select
                aria-label="Select repository branch or ref"
                data-testid="explorer-branch-select"
                value={activeRef}
                onChange={(e) => handleSelectBranch(e.target.value)}
                disabled={loadingTree}
                className="px-2.5 py-1 text-xs font-mono font-semibold bg-slate-50 border border-slate-200 rounded-md text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              >
                {branchOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void loadTree(repoFullName, activeRef, selectedFilePath)}
                disabled={loadingTree}
                aria-label="Refresh repository tree"
                title="Refresh files & branches from GitHub"
                className="p-1.5 text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-md disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingTree ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Quick Go-To-File Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={fileSearchInputRef}
                type="search"
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                placeholder="Go to file (Cmd+P)..."
                aria-label="Filter repository files"
                data-testid="explorer-file-search-input"
                className="w-56 sm:w-64 pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              {fileQuery.trim() && (
                <div className="absolute right-0 mt-1.5 w-80 sm:w-96 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl z-30 divide-y divide-slate-100">
                  {quickSearchMatches.length === 0 ? (
                    <div className="px-3.5 py-3 text-xs text-slate-500">
                      No files match <span className="font-mono font-semibold">{fileQuery}</span>
                    </div>
                  ) : (
                    quickSearchMatches.map((match) => (
                      <button
                        key={match.path}
                        type="button"
                        onClick={() => {
                          setFileQuery('');
                          void loadFile(repoFullName, match.path, activeRef);
                        }}
                        className="w-full text-left px-3.5 py-2 hover:bg-blue-50/70 flex items-center justify-between gap-2 text-xs transition-colors"
                      >
                        <span className="font-mono text-slate-800 truncate">{match.path}</span>
                        {typeof match.size === 'number' && (
                          <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                            {formatFileByteSize(match.size)}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {isSafeHttpUrl(loadedFile?.htmlUrl || repoHtmlUrl) && (
              <a
                href={loadedFile?.htmlUrl || repoHtmlUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                GitHub
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close repository code explorer"
              data-testid="close-code-explorer-btn"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Split Layout: File Tree + Code Viewer */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Folder/File Tree Sidebar */}
          <aside
            aria-label="Repository file tree"
            className="w-full md:w-72 lg:w-80 border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50/70 flex flex-col max-h-56 md:max-h-none shrink-0"
          >
            <div className="px-3.5 py-2 border-b border-slate-200/80 flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="font-semibold text-slate-700">
                Files ({blobCount.toLocaleString()})
              </span>
              <button
                type="button"
                onClick={() => setExpandedFolders({})}
                className="text-slate-500 hover:text-slate-800 font-medium"
              >
                Collapse all
              </button>
            </div>

            {treeTruncated && (
              <div className="px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-800">
                Large repository tree truncated to first 5,000 entries.
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
              {loadingTree ? (
                <div className="flex items-center gap-2 px-2 py-4 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                  <span>Loading repository tree...</span>
                </div>
              ) : treeError ? (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg space-y-2">
                  <p>{treeError}</p>
                  <button
                    type="button"
                    onClick={() => void loadTree(repoFullName, activeRef, selectedFilePath)}
                    className="font-semibold text-red-800 underline"
                  >
                    Retry
                  </button>
                </div>
              ) : nestedTree.length === 0 ? (
                <p className="px-2 py-4 text-xs text-slate-500">
                  This branch has no viewable files yet.
                </p>
              ) : (
                renderTreeNodes(nestedTree)
              )}
            </div>
          </aside>

          {/* Right Code & Analysis Pane */}
          <div className="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
            {/* Active File Breadcrumbs & Actions */}
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/50 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-xs min-w-0 flex-wrap">
                <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                {selectedFilePath ? (
                  <nav aria-label="File path breadcrumb" className="flex items-center gap-1 font-mono flex-wrap">
                    <span className="text-slate-500">{repoFullName.split('/')[1] || repoFullName}</span>
                    {pathSegments.map((seg, idx) => {
                      const isLast = idx === pathSegments.length - 1;
                      const folderPath = pathSegments.slice(0, idx + 1).join('/');
                      return (
                        <React.Fragment key={folderPath}>
                          <span className="text-slate-400">/</span>
                          {isLast ? (
                            <span className="font-bold text-slate-900">{seg}</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedFolders((prev) => ({
                                  ...prev,
                                  [folderPath]: true,
                                }))
                              }
                              className="text-blue-600 hover:underline"
                            >
                              {seg}
                            </button>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </nav>
                ) : (
                  <span className="text-slate-500">Select a file from the tree</span>
                )}

                {loadedFile && (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 ml-2">
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-medium text-slate-700">
                      {detectCodeLanguage(loadedFile.path)}
                    </span>
                    {!loadedFile.isBinary && !loadedFile.tooLarge && (
                      <span className="tabular-nums">{loadedFile.lineCount} lines</span>
                    )}
                    <span className="tabular-nums">· {formatFileByteSize(loadedFile.size)}</span>
                    {lineSelection && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-mono font-semibold tabular-nums">
                        {lineSelection.startLine === lineSelection.endLine
                          ? `L${lineSelection.startLine}`
                          : `L${lineSelection.startLine}-L${lineSelection.endLine}`}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {selectedFilePath && loadedFile && !loadedFile.isBinary && !loadedFile.tooLarge && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyFileCode()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedCode ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRunFileAnalysis()}
                    disabled={analyzingFile}
                    data-testid="explorer-analyze-file-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
                  >
                    {analyzingFile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {analyzingFile ? 'Analyzing File...' : 'Analyze This File'}
                  </button>
                </div>
              )}
            </div>

            {/* File Inspection Summary Banner (when analyzed or PR findings exist) */}
            {(fileAudit || activeFileFindings.length > 0) && (
              <div
                data-testid="explorer-file-audit-banner"
                className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 flex-wrap"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                  {fileAudit ? (
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-xs font-bold border tabular-nums ${scoreColorClasses(
                        fileAudit.qualityScore,
                      )}`}
                    >
                      {fileAudit.qualityScore} / 100
                    </span>
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                  )}
                  <div className="text-xs text-slate-700">
                    <span className="font-semibold text-slate-900">
                      {auditSummary.total} finding{auditSummary.total === 1 ? '' : 's'} highlighted inline
                    </span>
                    {fileAudit && (
                      <span className="text-slate-500 ml-2">
                        ({fileAudit.modelUsed}) — {fileAudit.summary}
                      </span>
                    )}
                    {fileAudit?.aiNotice && (
                      <span className="text-amber-700 ml-2">· {fileAudit.aiNotice}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                  {auditSummary.bySeverity.critical > 0 && (
                    <span className="px-2 py-0.5 rounded bg-red-100 text-red-800">
                      {auditSummary.bySeverity.critical} critical
                    </span>
                  )}
                  {auditSummary.bySeverity.high > 0 && (
                    <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-800">
                      {auditSummary.bySeverity.high} high
                    </span>
                  )}
                  {auditSummary.bySeverity.medium > 0 && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                      {auditSummary.bySeverity.medium} medium
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Code Canvas */}
            <div className={`flex-1 overflow-auto ${showDarkCodeSurface ? 'bg-[#1e1e1e] text-[#d4d4d4]' : 'bg-white'}`}>
              {loadingFile ? (
                <div className="flex items-center justify-center h-64 gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  <span>Loading {selectedFilePath} from {activeRef}...</span>
                </div>
              ) : fileError ? (
                <div className="m-6 p-4 rounded-xl border border-red-200 bg-red-50 flex items-start gap-2.5 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Unable to load file</p>
                    <p className="mt-0.5">{fileError}</p>
                  </div>
                </div>
              ) : !loadedFile ? (
                <div className="flex flex-col items-center justify-center h-64 text-center px-6">
                  <Code2 className="w-8 h-8 text-slate-300 mb-2" />
                  <p className="text-sm font-semibold text-slate-700">
                    Browse repository files across branches
                  </p>
                  <p className="text-xs text-slate-500 mt-1 max-w-md">
                    Pick any folder or file on the left, press Cmd+P to jump directly to a file, or switch branches above.
                  </p>
                </div>
              ) : loadedFile.tooLarge ? (
                <div className="m-6 p-5 rounded-xl border border-slate-200 bg-slate-50 space-y-2 text-xs text-slate-700">
                  <p className="font-semibold text-slate-900">
                    Large file ({formatFileByteSize(loadedFile.size)})
                  </p>
                  <p>
                    Files larger than 512 KB are skipped from interactive browser rendering to keep the workspace fast.
                  </p>
                  {isSafeHttpUrl(loadedFile.htmlUrl) && (
                    <a
                      href={loadedFile.htmlUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                    >
                      Open raw file on GitHub
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ) : loadedFile.isBinary ? (
                <div className="m-6 p-5 rounded-xl border border-slate-200 bg-slate-50 space-y-2 text-xs text-slate-700">
                  <p className="font-semibold text-slate-900">
                    Binary or media asset ({formatFileByteSize(loadedFile.size)})
                  </p>
                  <p>This asset cannot be displayed as UTF-8 source text.</p>
                  {isSafeHttpUrl(loadedFile.htmlUrl) && (
                    <a
                      href={loadedFile.htmlUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                    >
                      View asset on GitHub
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              ) : (
                <div
                  className="font-mono text-[12px] leading-5.5 min-w-full w-max py-2"
                  data-testid="explorer-code-lines"
                >
                  {highlightedLines.map((highlightedHtml, idx) => {
                    const lineNo = idx + 1;
                    const lineFindings = findingsByLine.get(lineNo) || [];
                    const isSelectedLine =
                      lineSelection &&
                      lineNo >= lineSelection.startLine &&
                      lineNo <= lineSelection.endLine;

                    return (
                      <div
                        key={lineNo}
                        ref={(el) => {
                          lineRefs.current[lineNo] = el;
                        }}
                      >
                        <div
                          className={`flex items-stretch group transition-colors ${
                            lineFindings.length > 0
                              ? 'bg-[#3d171c]'
                              : isSelectedLine
                                ? 'bg-[#362f18]'
                                : 'hover:bg-[#2a2d2e]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => handleLineClick(lineNo, e.shiftKey)}
                            aria-label={`Select line ${lineNo}`}
                            className={`w-14 px-2.5 py-0.5 text-right select-none border-r border-[#2d2d2d] shrink-0 tabular-nums transition-colors ${
                              isSelectedLine
                                ? 'text-[#e5c07b] font-bold bg-[#443b1b]'
                                : 'text-[#858585] group-hover:text-[#c6c6c6]'
                            }`}
                          >
                            {lineNo}
                          </button>
                          <div className="w-3 flex items-center justify-center shrink-0">
                            {lineFindings.length > 0 && (
                              <span
                                title={`${lineFindings.length} finding(s) on line ${lineNo}`}
                                className="w-1.5 h-1.5 rounded-full bg-red-400"
                              />
                            )}
                          </div>
                          <pre
                            className={`px-3 py-0.5 whitespace-pre flex-1 vscode-code-line language-${highlightedCode.lang}`}
                            dangerouslySetInnerHTML={{ __html: highlightedHtml }}
                          />
                        </div>

                        {lineFindings.map((finding) => (
                          <div
                            key={finding.id}
                            className="mx-4 my-2 p-3.5 rounded-xl border border-red-200 bg-white shadow-sm font-sans space-y-2 max-w-4xl"
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2 flex-wrap">
                                <SeverityBadge severity={finding.severity} />
                                <span className="text-xs font-bold text-slate-900">
                                  {finding.title}
                                </span>
                              </div>
                              <span className="text-[11px] font-mono text-slate-500">
                                Line {finding.lineNumber} · {finding.category}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600">{finding.description}</p>
                            {finding.suggestedFixAfter && (
                              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5">
                                <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-800 mb-1">
                                  Suggested Fix
                                </p>
                                <pre className="text-[11.5px] font-mono text-emerald-950 whitespace-pre-wrap overflow-x-auto">
                                  {finding.suggestedFixAfter}
                                </pre>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return drawerContent;
  return createPortal(drawerContent, document.body);
};
