import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { MOTION_EASE_OUT } from '../utils/motionHelpers';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Columns2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  FlaskConical,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Info,
  Keyboard,
  Layers,
  LayoutList,
  ListOrdered,
  Loader2,
  MessageSquare,
  Network,
  PackageSearch,
  Printer,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  buildPrioritizedRoadmap,
  calculateQualityBreakdown,
  SCORE_ALGORITHM_VERSION,
} from '../../server/services/qualityScoreService';
import { evaluateMergeGate, resolveCodeComparison } from '../../shared/reviewAccuracy';
import {
  CODE_DOCTOR_OPTIMIZATION_MATRIX,
  computeCodeDoctor12CategoryCoverage,
  computeCodeDoctorAccuracyScorecard,
} from '../../shared/reviewMemory';
import type { ReviewFinding, ReviewScanMode } from '../../shared/types';
import { CodeDiffViewer, type DiffFocusTarget } from '../components/CodeDiffViewer';
import { DecisionMemoryDrawer } from '../components/DecisionMemoryDrawer';
import {
  AnalysisStageScene,
  InlineSyncNotice,
  PrDetailLoadingScene,
} from '../components/LoadingScenes';
import { PrDeveloperReportModal } from '../components/PrDeveloperReportModal';
import { RepoCodeExplorerDrawer } from '../components/RepoCodeExplorerDrawer';
import { ReviewCoachChat } from '../components/ReviewCoachChat';
import { ReviewFindingCard } from '../components/ReviewFindingCard';
import { QualityScoreRingGauge } from '../components/TechBrandVisuals';
import { EmptyState, SeverityBadge } from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatDuration, formatRelativeTime, isSafeHttpUrl } from '../utils/formatters';
import { downloadMarkdownReport } from '../utils/reportExport';
import { describeScanRoutingBadge, type PrDetailTabId } from '../utils/uxHelpers';

type DetailTab = PrDetailTabId;

export const PrReviewDetailsPage: React.FC = () => {
  const {
    selectedPrId,
    prDetailTab,
    setPrDetailTab,
    pullRequests,
    findings,
    settings,
    recommendationDecisions,
    reviewJobs,
    queueMetrics,
    cancelQueuedJob,
    navigate,
    updateFindingStatus,
    bulkUpdateFindingStatus,
    addFindingNote,
    runLivePrAnalysis,
    analyzeGitHubTarget,
    runIncrementalPrReview,
    generateMissingTestsForPr,
    sendPrSlackAlert,
    prChats,
    pushToast,
  } = useApp();

  const activeTab: DetailTab = prDetailTab;
  const setActiveTab = setPrDetailTab;
  const [issueFilter, setIssueFilter] = useState<string>('all');
  const [hideLowConfidence, setHideLowConfidence] = useState(false);
  const [rerunning, setRerunning] = useState(false);
  const [activeScanMode, setActiveScanMode] = useState<ReviewScanMode>('smart_delta');
  const [showOptimizationMatrix, setShowOptimizationMatrix] = useState(false);
  const [show12Categories, setShow12Categories] = useState(false);
  const [showAccuracyScorecard, setShowAccuracyScorecard] = useState(false);
  const [runningIncremental, setRunningIncremental] = useState(false);
  const [generatingTests, setGeneratingTests] = useState(false);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const [formalReportOpen, setFormalReportOpen] = useState(false);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const [splitView, setSplitView] = useState(false);
  const [diffFocusTarget, setDiffFocusTarget] = useState<DiffFocusTarget | null>(null);
  const [selectedFindingIds, setSelectedFindingIds] = useState<Record<string, boolean>>({});
  const [focusedFindingIdx, setFocusedFindingIdx] = useState<number>(-1);
  const [expandNonceByFinding, setExpandNonceByFinding] = useState<Record<string, number>>({});
  const [coachFindingId, setCoachFindingId] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedTestIdx, setCopiedTestIdx] = useState<number | null>(null);
  const [codeExplorerTarget, setCodeExplorerTarget] = useState<{
    branch?: string;
    filePath?: string;
  } | null>(null);

  const pr = useMemo(
    () => pullRequests.find((p) => p.id === selectedPrId) ?? pullRequests[0],
    [pullRequests, selectedPrId],
  );

  const prFindings = useMemo(
    () => (pr ? findings.filter((f) => f.prId === pr.id) : []),
    [findings, pr],
  );

  const minConfidence = settings.minConfidenceThreshold ?? 0.65;

  const filteredFindings = useMemo(() => {
    let list = prFindings;
    if (hideLowConfidence) {
      list = list.filter((f) => f.confidence >= minConfidence || f.severity === 'critical');
    }
    if (issueFilter === 'all') return list;
    if (
      issueFilter === 'gemini' ||
      issueFilter === 'static_analysis' ||
      issueFilter === 'repo_architecture'
    ) {
      return list.filter((f) => f.source === issueFilter);
    }
    return list.filter((f) => f.severity === issueFilter);
  }, [prFindings, issueFilter, hideLowConfidence, minConfidence]);

  const breakdown = useMemo(() => calculateQualityBreakdown(prFindings), [prFindings]);
  const prioritizedRoadmap = useMemo(
    () => buildPrioritizedRoadmap(prFindings, 8),
    [prFindings],
  );

  const mergeGate = useMemo(
    () => (pr ? evaluateMergeGate(pr, prFindings, settings) : null),
    [pr, prFindings, settings],
  );

  const categoryCoverage = useMemo(
    () => computeCodeDoctor12CategoryCoverage(prFindings, pr?.dependencyIssues?.length || 0),
    [prFindings, pr?.dependencyIssues?.length],
  );

  const accuracyScorecard = useMemo(
    () => computeCodeDoctorAccuracyScorecard({ findings: prFindings, pr }),
    [prFindings, pr],
  );

  const activePrJob = useMemo(() => {
    if (!pr) return null;
    return (
      reviewJobs.find(
        (j) =>
          (j.status === 'queued' || j.status === 'processing') &&
          (j.resultPrId === pr.id ||
            (j.repository.toLowerCase() === (pr.repoFullName || pr.repoName).toLowerCase() &&
              j.prNumber === pr.prNumber)),
      ) ?? null
    );
  }, [pr, reviewJobs]);

  const repoDecisionCount = useMemo(() => {
    if (!pr) return 0;
    const normRepo = (pr.repoFullName || pr.repoName).trim().toLowerCase();
    return recommendationDecisions.filter(
      (d) => d.repoFullName.trim().toLowerCase() === normRepo,
    ).length;
  }, [pr, recommendationDecisions]);

  const routingBadge = useMemo(
    () =>
      describeScanRoutingBadge({
        scanMode: pr?.memoryTelemetry?.scanMode,
        servedByModel: pr?.memoryTelemetry?.servedByModel || settings.defaultModel,
        savingsPct: pr?.memoryTelemetry?.savingsPct,
      }),
    [pr?.memoryTelemetry, settings.defaultModel],
  );

  // Reset per-PR UI selection & keyboard cursor when switching PRs
  useEffect(() => {
    setSelectedFindingIds({});
    setFocusedFindingIdx(-1);
    setDiffFocusTarget(null);
  }, [pr?.id]);

  // Clamp keyboard cursor if filter shrinks the visible list
  useEffect(() => {
    if (focusedFindingIdx >= filteredFindings.length) {
      setFocusedFindingIdx(filteredFindings.length > 0 ? filteredFindings.length - 1 : -1);
    }
  }, [filteredFindings.length, focusedFindingIdx]);

  const handleJumpToDiff = useCallback(
    (target: Pick<ReviewFinding, 'filePath' | 'lineNumber'> & { id?: string }) => {
      setDiffFocusTarget({
        filePath: target.filePath,
        lineNumber: target.lineNumber,
        findingId: target.id,
        nonce: Date.now(),
      });
      if (!splitView) {
        setActiveTab('files');
      }
    },
    [splitView, setActiveTab],
  );

  const toggleSelectFinding = useCallback((id: string) => {
    setSelectedFindingIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const selectedVisibleIds = useMemo(
    () => filteredFindings.filter((f) => selectedFindingIds[f.id]).map((f) => f.id),
    [filteredFindings, selectedFindingIds],
  );

  const allVisibleSelected =
    filteredFindings.length > 0 && selectedVisibleIds.length === filteredFindings.length;

  const toggleSelectAllVisible = useCallback(() => {
    if (allVisibleSelected) {
      setSelectedFindingIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const f of filteredFindings) next[f.id] = true;
    setSelectedFindingIds(next);
  }, [allVisibleSelected, filteredFindings]);

  const handleBulkStatus = useCallback(
    async (status: ReviewFinding['status']) => {
      if (selectedVisibleIds.length === 0) return;
      await bulkUpdateFindingStatus(selectedVisibleIds, status);
      setSelectedFindingIds({});
    },
    [selectedVisibleIds, bulkUpdateFindingStatus],
  );

  // Keyboard shortcuts for rapid findings triage (J/K navigate, R resolve, F false positive, Space expand)
  useEffect(() => {
    if (!pr || (activeTab !== 'ai_review' && !splitView)) return;
    if (coachOpen || formalReportOpen || memoryDrawerOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (filteredFindings.length === 0) return;

      const key = e.key.toLowerCase();
      if (key === 'j') {
        e.preventDefault();
        setFocusedFindingIdx((prev) =>
          prev < filteredFindings.length - 1 ? prev + 1 : 0,
        );
      } else if (key === 'k') {
        e.preventDefault();
        setFocusedFindingIdx((prev) =>
          prev > 0 ? prev - 1 : filteredFindings.length - 1,
        );
      } else if (key === 'r' && focusedFindingIdx >= 0) {
        e.preventDefault();
        const item = filteredFindings[focusedFindingIdx];
        if (item) {
          void updateFindingStatus(item.id, item.status === 'resolved' ? 'open' : 'resolved');
        }
      } else if (key === 'f' && focusedFindingIdx >= 0) {
        e.preventDefault();
        const item = filteredFindings[focusedFindingIdx];
        if (item) {
          void updateFindingStatus(
            item.id,
            item.status === 'false_positive' ? 'open' : 'false_positive',
          );
        }
      } else if (e.code === 'Space' && focusedFindingIdx >= 0) {
        e.preventDefault();
        const item = filteredFindings[focusedFindingIdx];
        if (item) {
          setExpandNonceByFinding((prev) => ({
            ...prev,
            [item.id]: (prev[item.id] ?? 0) + 1,
          }));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    pr,
    activeTab,
    splitView,
    coachOpen,
    formalReportOpen,
    memoryDrawerOpen,
    filteredFindings,
    focusedFindingIdx,
    updateFindingStatus,
  ]);

  if (!pr) {
    return (
      <EmptyState
        title="Pull request not found"
        description="Select a pull request from the Pull Requests list to inspect AI and static analysis findings."
        action={
          <button
            type="button"
            onClick={() => navigate('pull-requests')}
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg"
          >
            Back to Pull Requests
          </button>
        }
      />
    );
  }

  if ((rerunning || activePrJob) && prFindings.length === 0) {
    return (
      <PrDetailLoadingScene
        activeJob={activePrJob}
        maxConcurrency={queueMetrics.maxConcurrency}
        activeWorkers={queueMetrics.activeWorkers}
        onCancel={(jobId) => void cancelQueuedJob(jobId)}
      />
    );
  }

  const openFindings = prFindings.filter((f) => f.status === 'open');
  const criticalOnlyCount = openFindings.filter((f) => f.severity === 'critical').length;
  const highOnlyCount = openFindings.filter((f) => f.severity === 'high').length;
  const highCount = criticalOnlyCount + highOnlyCount;
  const medCount = openFindings.filter((f) => f.severity === 'medium').length;
  const lowCount = openFindings.filter((f) => f.severity === 'low' || f.severity === 'informational').length;

  const isRealGitHubPr = Boolean(
    pr.repoFullName.includes('/') && pr.githubUrl && pr.githubUrl.includes('/pull/'),
  );

  const handleRerun = async (mode: ReviewScanMode = 'smart_delta') => {
    setActiveScanMode(mode);
    setRerunning(true);
    try {
      if (isRealGitHubPr) {
        await analyzeGitHubTarget({
          repoInput: pr.repoFullName,
          prNumber: pr.prNumber,
          scanMode: mode,
        });
        return;
      }
      const primaryFile = pr.files[0];
      await runLivePrAnalysis({
        prId: pr.id,
        prNumber: pr.prNumber,
        repoId: pr.repoId,
        title: pr.title,
        sourceBranch: pr.sourceBranch,
        targetBranch: pr.targetBranch,
        filePath: primaryFile?.path || 'src/index.js',
        codeOrDiff: primaryFile?.patch || `// Re-analysis for PR #${pr.prNumber}`,
        scanMode: mode,
      });
    } finally {
      setRerunning(false);
    }
  };

  const handleDownloadMd = () => {
    downloadMarkdownReport(pr, prFindings, breakdown);
    pushToast({
      type: 'success',
      title: 'Audit Report Downloaded',
      description: `Saved audit-${pr.repoName}-pr-${pr.prNumber}.md`,
    });
  };

  const handleCopySuggestionsSummary = async () => {
    const lines = [
      `## AI Code Analysis & Suggestions for ${pr.repoFullName} #${pr.prNumber}`,
      `Quality Score: ${pr.qualityScore}/100 (${openFindings.length} open suggestion(s))`,
      '',
      pr.summary,
      ...openFindings.slice(0, 12).map((f, i) => {
        const cmp = resolveCodeComparison(f);
        return [
          `${i + 1}. [${f.severity.toUpperCase()}] ${f.title} (${f.filePath}:${f.lineNumber}) — ${f.description}`,
          f.suggestedFixBefore ? `   Old Code:\n   \`\`\`\n   ${f.suggestedFixBefore}\n   \`\`\`` : '',
          f.suggestedFixAfter ? `   Suggested New Code:\n   \`\`\`\n   ${f.suggestedFixAfter}\n   \`\`\`` : '',
          `   Real-Life Problem (Old Code): ${cmp.oldCodeScenario}`,
          `   How New Code Solves It: ${cmp.newCodeScenario}`,
          `   Old Code Benefits: ${cmp.oldCodeBenefits.join('; ')}`,
          `   Old Code Demerits: ${cmp.oldCodeDemerits.join('; ')}`,
          `   New Code Benefits: ${cmp.newCodeBenefits.join('; ')}`,
          `   New Code Demerits: ${cmp.newCodeDemerits.join('; ')}`,
          `   Which Is Best: ${cmp.bestApproachVerdict.headline} (${cmp.bestApproachVerdict.metricDelta}) — ${cmp.bestApproachVerdict.rationale}`,
          `   Concept to Learn: ${cmp.conceptToLearn.topic} [${cmp.conceptToLearn.domain}] — ${cmp.conceptToLearn.principle}`,
        ]
          .filter(Boolean)
          .join('\n');
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1800);
      pushToast({
        type: 'success',
        title: 'Suggestions Copied',
        description: 'Copied review summary and fix suggestions to clipboard.',
      });
    } catch {
      pushToast({ type: 'error', title: 'Copy Failed', description: 'Unable to access clipboard.' });
    }
  };

  const handleIncrementalReview = async () => {
    setRunningIncremental(true);
    await runIncrementalPrReview(pr.id);
    setRunningIncremental(false);
  };

  const handleGenerateTests = async () => {
    setGeneratingTests(true);
    await generateMissingTestsForPr(pr.id);
    setGeneratingTests(false);
  };

  const handleSendAlert = async () => {
    setSendingAlert(true);
    await sendPrSlackAlert(pr.id);
    setSendingAlert(false);
  };

  const isBusyAnalyzing = rerunning || Boolean(activePrJob);

  return (
    <div className="space-y-5">
      {/* PR Title Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
              <GitPullRequest className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight break-words">
                <span className="font-mono text-slate-700 mr-2 tabular-nums">#{pr.prNumber}</span>
                {pr.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-slate-600 mt-1.5">
                <span className="font-mono font-semibold text-slate-800">{pr.repoFullName}</span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="inline-flex items-center gap-1 font-mono bg-blue-50 text-blue-700 px-2 py-0.5 rounded">
                    <GitBranch className="w-3 h-3" />
                    {pr.sourceBranch}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="inline-flex items-center gap-1 font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                    <GitBranch className="w-3 h-3" />
                    {pr.targetBranch}
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 mt-2">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold inline-flex items-center justify-center">
                    {pr.authorInitials}
                  </span>
                  {pr.authorName} opened {formatRelativeTime(pr.createdAt)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{pr.commitsCount} commits</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{pr.filesChanged} files changed</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold">
                  <span className="text-emerald-700">+{pr.additions}</span>{' '}
                  <span className="text-red-600">-{pr.deletions}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <QualityScoreRingGauge score={pr.qualityScore} size={56} />
            {pr.reviewStatus === 'needs_review' && pr.qualityScore === 0 ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold shrink-0">
                <AlertCircle className="w-4 h-4 text-amber-600" />
                Pending Analysis
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold shrink-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                {highCount > 0 ? '🛑 Action Required' : '🟢 Ready to Merge'}
              </span>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center gap-2 flex-wrap print:hidden">

          <button
            type="button"
            onClick={() => {
              setCoachFindingId(null);
              setCoachOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Ask / Teach AI
            {(prChats[pr.id]?.length ?? 0) > 0 && (
              <span className="font-mono text-[11px] tabular-nums">({prChats[pr.id].length})</span>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadMd}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export .md
          </button>

          <button
            type="button"
            onClick={() => setFormalReportOpen(true)}
            data-testid="open-formal-pr-report-btn"
            title="Open formal, print-isolated Developer PR Engineering Dossier & PDF Preview"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-300 hover:bg-slate-200 rounded-lg whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-slate-700" />
            Formal PR Report / PDF
          </button>

          {settings.slackWebhookUrl.trim() && (
            <button
              type="button"
              disabled={sendingAlert}
              onClick={() => void handleSendAlert()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {sendingAlert ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bell className="w-3.5 h-3.5" />
              )}
              Send Alert
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleRerun('smart_delta')}
            disabled={isBusyAnalyzing}
            data-testid="pr-smart-delta-btn"
            title="Smart Delta Re-Scan: Uses Cross-Model Persistent Memory Capsule and only scans changed hunks to save tokens"
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap ${
              pr.reviewStatus === 'needs_review' && pr.qualityScore === 0
                ? 'text-white bg-blue-600 hover:bg-blue-700'
                : 'text-slate-700 bg-white border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {isBusyAnalyzing && activeScanMode === 'smart_delta' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5 text-blue-600" />
            )}
            {pr.reviewStatus === 'needs_review' && pr.qualityScore === 0
              ? isBusyAnalyzing && activeScanMode === 'smart_delta'
                ? 'Scanning...'
                : 'Smart Delta Scan'
              : isBusyAnalyzing && activeScanMode === 'smart_delta'
                ? 'Delta Scanning...'
                : 'Smart Delta (Memory)'}
          </button>

          <button
            type="button"
            onClick={() => void handleRerun('hard')}
            disabled={isBusyAnalyzing}
            data-testid="pr-hard-analyze-btn"
            title="Hard Analyze: Bypasses SHA cache, runs deep full-code audit across all 24 Code Doctor rules, and rebuilds the Cross-Model Memory Capsule baseline"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            {isBusyAnalyzing && activeScanMode === 'hard' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-amber-700" />
            )}
            {isBusyAnalyzing && activeScanMode === 'hard' ? 'Hard Analyzing...' : 'Hard Analyze (Deep)'}
          </button>

          {isRealGitHubPr && (
            <button
              type="button"
              onClick={() => void handleIncrementalReview()}
              disabled={runningIncremental || isBusyAnalyzing}
              title="Audit only new commits pushed since the last review and auto-resolve fixed issues"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {runningIncremental ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <GitCommit className="w-3.5 h-3.5" />
              )}
              {runningIncremental ? 'Checking...' : 'Review New Commits'}
            </button>
          )}

          {pr.repoFullName.includes('/') && (
            <button
              type="button"
              onClick={() =>
                setCodeExplorerTarget({
                  branch: pr.sourceBranch || 'main',
                  filePath: pr.files[0]?.path,
                })
              }
              data-testid="pr-browse-repo-code-btn"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5 text-blue-600" />
              Browse Repo Code
            </button>
          )}

          {isSafeHttpUrl(pr.githubUrl) && (
            <a
              href={pr.githubUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
            >
              View on GitHub
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Live Queue / Pipeline Progress Banner when PR is executing or queued */}
      {activePrJob && (
        <AnalysisStageScene
          job={activePrJob}
          maxConcurrency={queueMetrics.maxConcurrency}
          activeWorkers={queueMetrics.activeWorkers}
          onCancel={(jobId) => void cancelQueuedJob(jobId)}
        />
      )}
      {!activePrJob && rerunning && (
        <InlineSyncNotice
          label={
            activeScanMode === 'hard'
              ? 'Running Hard Analyze (bypassing cache & rebuilding Cross-Model Memory Capsule)...'
              : 'Running Smart Delta scan with Cross-Model Persistent Memory...'
          }
          icon="ai"
        />
      )}

      {/* Read-Only Advisory Quality Assessment & Context Telemetry Bar */}
      {mergeGate && !(pr.reviewStatus === 'needs_review' && pr.qualityScore === 0) && (
        <div
          className={`bg-white border rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            mergeGate.status === 'passed' ? 'border-emerald-200' : 'border-red-200'
          }`}
        >
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {mergeGate.status === 'passed' ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span
                className={`text-xs font-bold ${
                  mergeGate.status === 'passed' ? 'text-emerald-800' : 'text-red-700'
                }`}
              >
                Advisory Readiness: {mergeGate.status === 'passed' ? 'Looks Good' : 'Suggestions Pending'}
              </span>
              <span className="text-xs text-slate-600">
                {mergeGate.status === 'passed'
                  ? `Score ${pr.qualityScore}/100 meets threshold (${settings.qualityScoreThreshold}) with no critical/high findings.`
                  : mergeGate.reasons.join(' · ')}
              </span>
            </div>

            {(pr.secondPassApplied ||
              (pr.contextFilesCount ?? 0) > 0 ||
              (pr.repoConfigsDetected?.length ?? 0) > 0 ||
              (pr.ciSignalsCount ?? 0) > 0 ||
              (pr.filteredLowConfidenceCount ?? 0) > 0 ||
              (pr.dependencyIssues?.length ?? 0) > 0) && (
              <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                {pr.secondPassApplied && (
                  <span className="text-emerald-700 font-medium">Two-Pass Verified</span>
                )}
                {(pr.contextFilesCount ?? 0) > 0 && (
                  <span>· {pr.contextFilesCount} full-file context</span>
                )}
                {(pr.repoConfigsDetected?.length ?? 0) > 0 && (
                  <span className="font-mono">
                    · Configs: {pr.repoConfigsDetected?.slice(0, 3).join(', ')}
                  </span>
                )}
                {(pr.ciSignalsCount ?? 0) > 0 && (
                  <span>· {pr.ciSignalsCount} CI signal(s)</span>
                )}
                {(pr.filteredLowConfidenceCount ?? 0) > 0 && (
                  <span>· {pr.filteredLowConfidenceCount} low-signal filtered</span>
                )}
                {(pr.dependencyIssues?.length ?? 0) > 0 && (
                  <span className="text-amber-700 font-medium">
                    · {pr.dependencyIssues?.length} dep/secret/license alert(s)
                  </span>
                )}
              </div>
            )}
          </div>

          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 shrink-0">
            <Shield className="w-3.5 h-3.5 text-slate-400" />
            Read-only analysis · No merge/write permissions
          </span>
        </div>
      )}

      {/* Cross-Model Persistent Memory Capsule & Code Doctor Optimization Report Banner */}
      {!(pr.reviewStatus === 'needs_review' && pr.qualityScore === 0) && (
        <div
          data-testid="cross-model-memory-banner"
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="space-y-3">
            {/* Row 1: Cross-Model Routing & Memory Transparency Strip + Decision Memory Trigger */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
                  <Cpu className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-900">
                      Cross-Model Persistent Memory Capsule
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-[11px] font-semibold text-slate-700 tabular-nums">
                      {routingBadge.label}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-[11px] font-mono text-slate-600">
                      {pr.memoryTelemetry?.servedByModel || settings.defaultModel}
                      {pr.memoryTelemetry?.servedByKeySlot ? ` · ${pr.memoryTelemetry.servedByKeySlot}` : ''}
                    </span>
                    {pr.memoryTelemetry && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                          {pr.memoryTelemetry.savingsPct}% token reduction (~{pr.memoryTelemetry.estimatedTokensSaved} saved)
                        </span>
                      </>
                    )}
                    {(pr.memoryTelemetry?.blockedContradictionsCount ?? 0) > 0 && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span
                          title={pr.memoryTelemetry?.blockedContradictionTitles?.join(', ')}
                          className="text-[11px] font-semibold text-amber-800 tabular-nums"
                        >
                          {pr.memoryTelemetry?.blockedContradictionsCount} flip-flop blocked
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Shared across all failover keys with BM25 memory retrieval &amp; line-grounded hallucination filtering. Open{' '}
                    <strong className="font-semibold text-slate-800">Decision Memory</strong> to inspect or reset remembered team rules.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMemoryDrawerOpen(true)}
                data-testid="open-decision-memory-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start"
              >
                <BookOpenCheck className="w-3.5 h-3.5" />
                Decision Memory ({repoDecisionCount || pr.memoryTelemetry?.adoptedDecisionsCount || 0})
              </button>
            </div>

            {/* Row 2: Severity Counters + Diagnostic Toggles */}
            <div
              data-testid="code-doctor-report-card"
              className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <div className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-center min-w-[74px]">
                  <div className="text-sm font-bold text-red-700 tabular-nums">{criticalOnlyCount}</div>
                  <div className="text-[10px] font-semibold text-red-700 uppercase">Critical</div>
                </div>
                <div className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-center min-w-[74px]">
                  <div className="text-sm font-bold text-amber-800 tabular-nums">{highOnlyCount}</div>
                  <div className="text-[10px] font-semibold text-amber-800 uppercase">High</div>
                </div>
                <div className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-center min-w-[74px]">
                  <div className="text-sm font-bold text-blue-700 tabular-nums">{medCount}</div>
                  <div className="text-[10px] font-semibold text-blue-700 uppercase">Medium</div>
                </div>
                <div className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-center min-w-[88px]">
                  <div className="text-sm font-bold text-emerald-700 tabular-nums">{openFindings.length}</div>
                  <div className="text-[10px] font-semibold text-emerald-700 uppercase">Optimizations</div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowAccuracyScorecard((prev) => !prev)}
                  data-testid="toggle-code-doctor-scorecard-btn"
                  className="px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {showAccuracyScorecard ? 'Hide Accuracy & Stack' : 'Accuracy & Stack Parameters'}
                </button>
                <button
                  type="button"
                  onClick={() => setShow12Categories((prev) => !prev)}
                  data-testid="toggle-code-doctor-12-categories-btn"
                  className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {show12Categories ? 'Hide 12 Categories' : '12-Category Diagnostic'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowOptimizationMatrix((prev) => !prev)}
                  data-testid="toggle-code-doctor-matrix-btn"
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {showOptimizationMatrix ? 'Hide Code Doctor Matrix' : 'Bad vs Better Matrix'}
                </button>
              </div>
            </div>
          </div>

          {showAccuracyScorecard && (
            <div
              data-testid="code-doctor-accuracy-scorecard"
              className="pt-3 border-t border-slate-200 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-bold text-slate-900">
                  Code Doctor Accuracy, Token Efficiency &amp; Enterprise Stack Parameter Checklist (Node · MSSQL · RabbitMQ · React)
                </p>
                <span className="text-[11px] font-medium text-slate-500">
                  0-Token Static Engine offloads deterministic checks before calling AI · Function-boundary slicing preserves enclosing context
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-medium text-slate-500">Detection Recall</div>
                  <div className="text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                    {accuracyScorecard.recallPct}%
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Expected benchmark patterns caught
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-medium text-slate-500">Signal Precision</div>
                  <div className="text-base font-bold text-blue-700 tabular-nums mt-0.5">
                    {accuracyScorecard.precisionPct}%
                  </div>
                  <div className="text-[10px] text-slate-500">
                    0 style preferences inflated to critical
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-medium text-slate-500">0-Token Static Offloaded</div>
                  <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                    {accuracyScorecard.staticOffloadedCount} issue(s)
                  </div>
                  <div className="text-[10px] text-slate-500">
                    + {accuracyScorecard.aiDeepFindingsCount} deep AI logic finding(s)
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[11px] font-medium text-slate-500">Token Efficiency Ratio</div>
                  <div className="text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                    {accuracyScorecard.findingsPer1kPromptTokens} / 1K tok
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Actionable findings per 1,000 prompt tokens
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-1.5 pr-3">Stack Area</th>
                      <th className="py-1.5 px-3">Parameter Checked</th>
                      <th className="py-1.5 px-3">Target Threshold</th>
                      <th className="py-1.5 px-3">Status</th>
                      <th className="py-1.5 pl-3">Diagnostic Verification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {accuracyScorecard.stackParameters.map((param) => (
                      <tr key={param.id} className="hover:bg-slate-50/80">
                        <td className="py-1.5 pr-3 font-semibold text-slate-800 whitespace-nowrap">
                          {param.stackArea}
                        </td>
                        <td className="py-1.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                          {param.parameterName}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-[11px] text-slate-600">
                          {param.targetThreshold}
                        </td>
                        <td className="py-1.5 px-3 whitespace-nowrap">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                              param.status === 'failed'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : param.status === 'warning'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {param.status === 'passed' ? 'Passed' : 'Issue Detected'}
                          </span>
                        </td>
                        <td className="py-1.5 pl-3 text-[11px] text-slate-600">
                          {param.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {show12Categories && (
            <div
              data-testid="code-doctor-12-category-grid"
              className="pt-3 border-t border-slate-200 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-bold text-slate-900">
                  12 Code Doctor Diagnostic Categories (Real-Time PR Coverage)
                </p>
                <span className="text-[11px] font-medium text-slate-500">
                  Distinguishes Security Vulnerabilities · Performance Bottlenecks · Actual Bugs · Architecture · Code Quality · Style Preferences
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {categoryCoverage.map((cat) => {
                  const isCriticalOrHigh =
                    cat.highestSeverity === 'critical' || cat.highestSeverity === 'high';
                  const isMedOrLow =
                    cat.highestSeverity === 'medium' ||
                    cat.highestSeverity === 'low' ||
                    cat.highestSeverity === 'informational';

                  return (
                    <div
                      key={cat.id}
                      className={`p-2.5 rounded-lg border text-xs ${
                        isCriticalOrHigh
                          ? 'bg-red-50/40 border-red-200'
                          : isMedOrLow
                            ? 'bg-amber-50/40 border-amber-200'
                            : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-bold text-slate-900">
                          {cat.number}. {cat.name}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border tabular-nums ${
                            cat.highestSeverity === 'critical'
                              ? 'bg-red-100 text-red-800 border-red-200'
                              : cat.highestSeverity === 'high'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : isMedOrLow
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {cat.highestSeverity === 'passed'
                            ? 'Passed'
                            : `${cat.openIssuesCount} · ${cat.highestSeverity}`}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                        {cat.focusPoints.join(' · ')}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {showOptimizationMatrix && (
            <div className="pt-2 border-t border-slate-200 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                    <th className="py-1.5 pr-3">Area</th>
                    <th className="py-1.5 px-3 text-red-700">Bad Approach (Detected by Code Doctor)</th>
                    <th className="py-1.5 pl-3 text-emerald-700">Better Production Approach</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {CODE_DOCTOR_OPTIMIZATION_MATRIX.map((row) => (
                    <tr key={row.area} className="hover:bg-slate-50/80">
                      <td className="py-1.5 pr-3 font-semibold text-slate-800 whitespace-nowrap">{row.area}</td>
                      <td className="py-1.5 px-3 text-slate-600 font-mono text-[11px]">{row.badApproach}</td>
                      <td className="py-1.5 pl-3 text-slate-800 font-mono text-[11px]">{row.betterApproach}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Unified Section Tabs + Desktop Split View Toggle */}
      <div className="flex items-end justify-between gap-4 border-b border-slate-200">
        <div
          role="tablist"
          aria-label="Pull request detail sections"
          className="flex items-center gap-5 overflow-x-auto min-w-0 flex-1"
        >
          {(
            [
              {
                id: 'ai_review',
                label: `Findings (${prFindings.length})`,
                icon: <Sparkles className="w-4 h-4" />,
              },
              {
                id: 'architecture',
                label: 'Architecture & Roadmap',
                icon: <Layers className="w-4 h-4" />,
              },
              {
                id: 'walkthrough',
                label: `Walkthrough & Tests${pr.suggestedTests?.length ? ` (${pr.suggestedTests.length})` : ''}`,
                icon: <FlaskConical className="w-4 h-4" />,
              },
              {
                id: 'files',
                label: `Files Changed (${pr.files.length || pr.filesChanged})`,
                icon: <FileCode2 className="w-4 h-4" />,
              },
              {
                id: 'commits',
                label: `Commits (${pr.commits.length || pr.commitsCount})`,
                icon: <GitCommit className="w-4 h-4" />,
              },
              {
                id: 'checks',
                label: `Checks (${pr.checks.length})`,
                icon: <CheckCircle2 className="w-4 h-4" />,
              },
            ] as Array<{ id: DetailTab; label: string; icon: React.ReactNode }>
          ).map((tabItem) => {
            const active = !splitView && activeTab === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSplitView(false);
                  setActiveTab(tabItem.id);
                }}
                className={`relative pb-3 inline-flex items-center gap-1.5 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-blue-600'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tabItem.icon}
                {tabItem.label}
                {active && (
                  <motion.span
                    layoutId="pr-detail-active-tab"
                    transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 rounded-full"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Desktop Split-View Workspace Mode Toggle */}
        <div
          role="group"
          aria-label="Workspace layout mode"
          className="hidden lg:inline-flex items-center gap-1 p-1 mb-2 bg-slate-100 rounded-lg shrink-0"
        >
          <button
            type="button"
            onClick={() => setSplitView(false)}
            data-testid="layout-standard-btn"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              !splitView
                ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LayoutList className="w-3.5 h-3.5" />
            Standard
          </button>
          <button
            type="button"
            onClick={() => setSplitView(true)}
            data-testid="layout-split-btn"
            title="Split View: Diff + Findings side-by-side"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              splitView
                ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            Split View
          </button>
        </div>
      </div>

      {/* Split View Workspace: Side-by-Side Diff (Left) + Findings Triage (Right) */}
      {splitView ? (
        <div
          data-testid="pr-split-view-workspace"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
        >
          <div className="lg:col-span-7 lg:max-h-[calc(100vh-12rem)] lg:overflow-y-auto lg:pr-1 space-y-4">
            <CodeDiffViewer
              prId={pr.id}
              files={pr.files}
              findings={prFindings}
              isRealGitHubPr={isRealGitHubPr}
              focusTarget={diffFocusTarget}
              onClearFocus={() => setDiffFocusTarget(null)}
              onOpenFullFile={(filePath) =>
                setCodeExplorerTarget({
                  branch: pr.sourceBranch || 'main',
                  filePath,
                })
              }
            />
          </div>

          <div className="lg:col-span-5 lg:max-h-[calc(100vh-12rem)] lg:overflow-y-auto lg:pr-1 space-y-3.5">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5 sticky top-0 z-10">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    aria-label="Select all visible findings"
                    className="w-4 h-4 rounded accent-blue-600 cursor-pointer"
                  />
                  <h2 className="text-xs font-bold text-slate-900">
                    Findings ({filteredFindings.length})
                  </h2>
                </div>
                <select
                  aria-label="Filter review comments in split view"
                  value={issueFilter}
                  onChange={(e) => setIssueFilter(e.target.value)}
                  className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
                >
                  <option value="all">All Issues</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                  <option value="gemini">Gemini AI Only</option>
                  <option value="static_analysis">Static Only</option>
                </select>
              </div>
              {selectedVisibleIds.length > 0 && (
                <div
                  data-testid="pr-bulk-triage-bar"
                  className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-slate-100 text-xs"
                >
                  <span className="font-semibold text-blue-700 tabular-nums">
                    {selectedVisibleIds.length} selected
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void handleBulkStatus('resolved')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Resolve
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkStatus('false_positive')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      False Positive
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkStatus('open')}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-md whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reopen
                    </button>
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <Keyboard className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Keys: J/K Navigate · R Resolve · F False Positive · Space Fix</span>
              </div>
            </div>

            {filteredFindings.length === 0 ? (
              <EmptyState
                title="No issues match this filter"
                description="Adjust the severity or source filter to view other findings."
              />
            ) : (
              filteredFindings.map((finding, idx) => (
                <ReviewFindingCard
                  key={finding.id}
                  finding={finding}
                  defaultExpanded={false}
                  selectable
                  selected={Boolean(selectedFindingIds[finding.id])}
                  isKeyboardFocused={focusedFindingIdx === idx}
                  toggleExpandNonce={expandNonceByFinding[finding.id] ?? 0}
                  onToggleSelect={toggleSelectFinding}
                  onJumpToDiff={handleJumpToDiff}
                  onCopyFeedback={(msg) =>
                    pushToast({ type: 'success', title: 'Copied', description: msg })
                  }
                  onStatusChange={(id, st) => void updateFindingStatus(id, st)}
                  onAddNote={(id, note) => void addFindingNote(id, note)}
                  onChallengeAi={(target) => {
                    setCoachFindingId(target.id);
                    setCoachOpen(true);
                  }}
                />
              ))
            )}
          </div>
        </div>
      ) : (
      /* Main 2-Column Content */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Main Area (8 cols) */}
        <div className="lg:col-span-8 space-y-5">
          {/* 4-Metric Strip */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-2 sm:grid-cols-4 gap-5">
            <div>
              <div className="flex items-center gap-1 text-xs font-medium text-slate-500">
                <span>PR Quality Score</span>
                <span title="Deterministic 0-100 score based on active finding severity deductions (advisory, never auto-approves).">
                  <Info className="w-3.5 h-3.5 text-slate-400" />
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-1">
                <span className="text-2xl font-bold text-slate-900 tabular-nums">
                  {pr.reviewStatus === 'needs_review' && pr.qualityScore === 0 ? '—' : pr.qualityScore}
                </span>
                {!(pr.reviewStatus === 'needs_review' && pr.qualityScore === 0) && (
                  <span className="text-xs text-slate-400">/ 100</span>
                )}
              </div>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden mt-2.5">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all"
                  style={{ width: `${pr.qualityScore}%` }}
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-500">Issues Found</p>
              <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
                {openFindings.length}
              </p>
              <div className="flex items-center gap-1.5 flex-wrap mt-2 text-[11px] font-semibold tabular-nums">
                {highCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700">
                    {highCount} High
                  </span>
                )}
                {medCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">
                    {medCount} Med
                  </span>
                )}
                {lowCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                    {lowCount} Low
                  </span>
                )}
                {openFindings.length === 0 && (
                  <span className="text-emerald-700">All clear</span>
                )}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
                <Code2 className="w-3.5 h-3.5 text-slate-400" />
                Lines Changed
              </p>
              <p className="text-xl font-bold font-mono mt-2 tabular-nums">
                <span className="text-emerald-700">+{pr.additions}</span>{' '}
                <span className="text-red-600">-{pr.deletions}</span>
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-500 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                Review Time
              </p>
              <p className="text-xl font-bold text-slate-900 mt-2 tabular-nums">
                {formatDuration(pr.reviewDurationSec)}
              </p>
            </div>
          </div>

          {/* Tab 1: Findings & Code Suggestions (Single non-duplicated list) */}
          {activeTab === 'ai_review' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5">
                  {filteredFindings.length > 0 && (
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all visible findings"
                      className="w-4 h-4 rounded accent-blue-600 cursor-pointer"
                    />
                  )}
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-slate-500" />
                    AI &amp; Static Review Findings ({filteredFindings.length})
                  </h2>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideLowConfidence}
                      onChange={(e) => setHideLowConfidence(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Hide &lt;{Math.round(minConfidence * 100)}% confidence</span>
                  </label>
                  <select
                    aria-label="Filter review comments"
                    value={issueFilter}
                    onChange={(e) => setIssueFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
                  >
                    <option value="all">All Issues</option>
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                    <option value="gemini">Gemini AI Only</option>
                    <option value="static_analysis">Static Analysis Only</option>
                    <option value="repo_architecture">Repo Architecture Only</option>
                  </select>
                </div>
              </div>

              {/* Bulk Triage Bar + Keyboard Shortcut Hint */}
              {selectedVisibleIds.length > 0 ? (
                <div
                  data-testid="pr-bulk-triage-bar"
                  className="bg-slate-900 text-white rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs"
                >
                  <span className="font-semibold tabular-nums">
                    {selectedVisibleIds.length} finding{selectedVisibleIds.length === 1 ? '' : 's'} selected
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => void handleBulkStatus('resolved')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Resolved
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkStatus('false_positive')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 bg-slate-700 hover:bg-slate-600 rounded-lg whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Mark False Positive
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkStatus('open')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 rounded-lg whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reopen
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedFindingIds({})}
                      className="px-2 py-1.5 text-xs text-slate-300 hover:text-white"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              ) : (
                filteredFindings.length > 0 && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 px-1">
                    <span className="inline-flex items-center gap-1.5">
                      <Keyboard className="w-3.5 h-3.5 text-slate-400" />
                      Shortcuts: <strong className="font-mono text-slate-700">J</strong>/<strong className="font-mono text-slate-700">K</strong> navigate · <strong className="font-mono text-slate-700">R</strong> resolve · <strong className="font-mono text-slate-700">F</strong> false positive · <strong className="font-mono text-slate-700">Space</strong> toggle fix
                    </span>
                    <span>Click any file:line to jump straight into the diff</span>
                  </div>
                )
              )}

              {filteredFindings.length === 0 ? (
                <EmptyState
                  title="No issues match this filter"
                  description="No AI or static analysis findings match the currently selected severity, source, or confidence filter."
                />
              ) : (
                <div className="space-y-3.5">
                  {filteredFindings.map((finding, idx) => (
                    <ReviewFindingCard
                      key={finding.id}
                      finding={finding}
                      defaultExpanded={idx < 2}
                      selectable
                      selected={Boolean(selectedFindingIds[finding.id])}
                      isKeyboardFocused={focusedFindingIdx === idx}
                      toggleExpandNonce={expandNonceByFinding[finding.id] ?? 0}
                      onToggleSelect={toggleSelectFinding}
                      onJumpToDiff={handleJumpToDiff}
                      onCopyFeedback={(msg) =>
                        pushToast({ type: 'success', title: 'Copied', description: msg })
                      }
                      onStatusChange={(id, st) => void updateFindingStatus(id, st)}
                      onAddNote={(id, note) => void addFindingNote(id, note)}
                      onChallengeAi={(target) => {
                        setCoachFindingId(target.id);
                        setCoachOpen(true);
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Architecture, Prioritized Roadmap & Dependency Audit */}
          {activeTab === 'architecture' && (
            <div className="space-y-5">
              {/* Prioritized Remediation Roadmap */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <ListOrdered className="w-4 h-4 text-blue-600" />
                      Prioritized Remediation Roadmap
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Ordered by production risk: Security → Fault Tolerance → Tests → Architecture → Scalability → Maintainability
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    Top {prioritizedRoadmap.length} open item(s)
                  </span>
                </div>
                {prioritizedRoadmap.length === 0 ? (
                  <p className="text-xs text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    No open remediation items pending in this pull request.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {prioritizedRoadmap.map((item, idx) => (
                      <div
                        key={item.findingId || `${item.filePath}:${item.lineNumber}:${idx}`}
                        className="py-3 first:pt-1 last:pb-0 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap min-w-0">
                            <span className="font-mono text-xs font-bold text-slate-700 tabular-nums">
                              P{item.rank}
                            </span>
                            <SeverityBadge severity={item.severity} />
                            <span className="text-xs font-bold text-slate-900">{item.title}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 shrink-0">
                            <span className="capitalize">{item.categoryLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-slate-700">
                              {item.effort === 'quick_win'
                                ? 'Quick win'
                                : item.effort === 'moderate'
                                  ? 'Moderate'
                                  : 'Refactor'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() =>
                                handleJumpToDiff({
                                  id: item.findingId,
                                  filePath: item.filePath,
                                  lineNumber: item.lineNumber,
                                })
                              }
                              className="font-mono text-blue-700 hover:underline"
                            >
                              {item.filePath}:{item.lineNumber}
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-slate-600">{item.rationale}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Repository Architecture & System Health */}
              {pr.repoHealth ? (
                <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Layers className="w-4 h-4 text-blue-600" />
                        Repository Architecture &amp; System Health
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {pr.repoHealth.stackProfile} · {pr.repoHealth.folderPattern.replace('_', ' ')} structure ·{' '}
                        <span className="tabular-nums">{pr.repoHealth.totalFilesScanned}</span> file(s) indexed
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-md border capitalize ${
                        pr.repoHealth.overallGrade === 'at_risk'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : pr.repoHealth.overallGrade === 'attention'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {pr.repoHealth.overallGrade.replace('_', ' ')}
                    </span>
                  </div>

                  {/* Readiness Signals */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                    {(
                      [
                        { label: 'README', ok: pr.repoHealth.hasReadme },
                        { label: 'Automated Tests', ok: pr.repoHealth.hasTests },
                        { label: '.env.example', ok: pr.repoHealth.hasEnvExample },
                        { label: 'CI/CD Pipeline', ok: pr.repoHealth.hasCiCd },
                        { label: 'Docker / Infra', ok: pr.repoHealth.hasDockerOrInfra },
                      ] as const
                    ).map((sig) => (
                      <span key={sig.label} className="inline-flex items-center gap-1.5">
                        {sig.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span className={sig.ok ? 'text-slate-700 font-medium' : 'text-slate-500'}>
                          {sig.label}
                        </span>
                      </span>
                    ))}
                    {pr.repoHealth.techDebtMarkersCount > 0 && (
                      <span className="text-slate-500 tabular-nums">
                        · {pr.repoHealth.techDebtMarkersCount} TODO/FIXME marker(s)
                      </span>
                    )}
                  </div>

                  {pr.repoHealth.entryPoints.length > 0 && (
                    <p className="text-xs text-slate-600">
                      <span className="font-semibold text-slate-800">Entrypoints:</span>{' '}
                      <span className="font-mono">{pr.repoHealth.entryPoints.join(', ')}</span>
                    </p>
                  )}

                  {pr.repoHealth.circularDependencies.length > 0 && (
                    <div className="space-y-1 text-xs">
                      <p className="font-semibold text-red-700 flex items-center gap-1.5">
                        <Network className="w-3.5 h-3.5" />
                        Circular Dependencies ({pr.repoHealth.circularDependencies.length})
                      </p>
                      <ul className="space-y-1 font-mono text-slate-700 pl-5 list-disc">
                        {pr.repoHealth.circularDependencies.slice(0, 4).map((cycle, idx) => (
                          <li key={idx}>{cycle.join(' → ')}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {pr.repoHealth.layerViolations.length > 0 && (
                    <div className="space-y-1 text-xs">
                      <p className="font-semibold text-amber-800">
                        Layer Boundary Violations ({pr.repoHealth.layerViolations.length})
                      </p>
                      <ul className="space-y-1 text-slate-700 pl-5 list-disc">
                        {pr.repoHealth.layerViolations.slice(0, 4).map((lv, idx) => (
                          <li key={idx}>
                            <span className="font-mono">{lv.from}</span> →{' '}
                            <span className="font-mono">{lv.to}</span> ({lv.rule})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {pr.repoHealth.godFiles.length > 0 && (
                    <div className="space-y-1 text-xs">
                      <p className="font-semibold text-slate-800">
                        Oversized Modules / God Files ({pr.repoHealth.godFiles.length})
                      </p>
                      <ul className="space-y-1 font-mono text-slate-600 pl-5 list-disc">
                        {pr.repoHealth.godFiles.slice(0, 4).map((gf) => (
                          <li key={gf.path}>
                            {gf.path} (
                            {gf.lines ? `${gf.lines} lines` : `${Math.round((gf.bytes || 0) / 1024)} KB`})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {pr.repoHealth.blastRadius.length > 0 && (
                    <div className="space-y-1 text-xs">
                      <p className="font-semibold text-slate-800">Cross-File Blast Radius</p>
                      <ul className="space-y-1 text-slate-600 pl-5 list-disc">
                        {pr.repoHealth.blastRadius.slice(0, 4).map((b) => (
                          <li key={b.file}>
                            <span className="font-mono text-slate-800">{b.file}</span> imported by{' '}
                            <span className="tabular-nums font-semibold">{b.dependentCount}</span> module(s):{' '}
                            <span className="font-mono">{b.dependents.join(', ')}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>
              ) : (
                <section className="bg-white border border-slate-200 rounded-xl p-5">
                  <h2 className="text-base font-bold text-slate-900">Repository Architecture &amp; System Health</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Re-run analysis on a connected GitHub PR to inspect repo folder structure, dependency cycles, God files, and blast radius.
                  </p>
                </section>
              )}

              {/* Dependency, Secret & License Audit */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <PackageSearch className="w-4 h-4 text-blue-600" />
                    Dependency, Secret &amp; License Audit
                  </h2>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {pr.dependencyIssues?.length ?? 0} alert(s)
                  </span>
                </div>
                {!pr.dependencyIssues || pr.dependencyIssues.length === 0 ? (
                  <p className="text-xs text-emerald-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    No vulnerable packages, unpinned dependencies, copyleft license risks, or leaked cloud/DB secrets detected.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                    {pr.dependencyIssues.map((issue) => (
                      <div key={issue.id} className="p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-wrap">
                            <SeverityBadge severity={issue.severity} />
                            <span className="text-xs font-bold text-slate-900">
                              {issue.packageName}
                            </span>
                            <span className="text-[11px] font-mono uppercase text-slate-500">
                              · {issue.issueType}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500">
                            {issue.currentVersion}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">{issue.advisory}</p>
                        <p className="text-xs text-blue-700 font-medium">
                          Recommendation: {issue.recommendation}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* Tab 3: Walkthrough & Unit Tests */}
          {activeTab === 'walkthrough' && (
            <div className="space-y-5">
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">PR Walkthrough &amp; Risk Radar</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Architectural summary, highest-risk touched files, and potential breaking changes
                    </p>
                  </div>
                  {pr.walkthrough && (
                    <span
                      className={`text-xs font-bold uppercase px-2.5 py-1 rounded-md border ${
                        pr.walkthrough.riskLevel === 'critical' || pr.walkthrough.riskLevel === 'high'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : pr.walkthrough.riskLevel === 'medium'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {pr.walkthrough.riskLevel} Risk
                    </span>
                  )}
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">
                  {pr.walkthrough?.overview || pr.summary || 'Re-run AI analysis to generate a structured walkthrough for this pull request.'}
                </p>

                {pr.walkthrough && pr.walkthrough.riskFactors.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wide mb-2">
                      Key Risk Signals
                    </h3>
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      {pr.walkthrough.riskFactors.map((factor, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>{factor}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {pr.walkthrough && pr.walkthrough.highRiskFiles.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wide mb-1.5">
                      High-Risk Files to Inspect First
                    </h3>
                    <div className="space-y-1.5">
                      {pr.walkthrough.highRiskFiles.map((file) => (
                        <div
                          key={file.path}
                          className="flex flex-wrap items-center gap-2 text-xs text-slate-700"
                        >
                          <code className="font-mono text-slate-900 bg-slate-100 px-2 py-0.5 rounded">
                            {file.path}
                          </code>
                          {file.reason && (
                            <span className="text-slate-500">{file.reason}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {pr.walkthrough && pr.walkthrough.breakingChanges.length > 0 && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 space-y-1 text-xs text-red-900">
                    <p className="font-bold">Potential Breaking Changes</p>
                    <ul className="list-disc pl-4 space-y-1">
                      {pr.walkthrough.breakingChanges.map((bc, i) => (
                        <li key={i}>{bc}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              {/* Missing Unit Test Generator */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-blue-600" />
                      Missing Unit Test Generator
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Copy-ready unit tests targeting edge cases, security boundaries, and newly modified logic
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={generatingTests}
                    onClick={() => void handleGenerateTests()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    {generatingTests ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {generatingTests
                      ? 'Generating...'
                      : pr.suggestedTests?.length
                        ? 'Regenerate Tests'
                        : 'Generate Missing Tests'}
                  </button>
                </div>

                {generatingTests ? (
                  <div className="border border-slate-200 rounded-lg p-6 flex items-center justify-center gap-2 text-xs text-slate-600">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                    <span>Drafting unit tests for edge cases and failure paths...</span>
                  </div>
                ) : !pr.suggestedTests || pr.suggestedTests.length === 0 ? (
                  <div className="text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg p-6 text-center">
                    No generated unit tests attached yet. Click <strong>Generate Missing Tests</strong> to draft test cases from this PR&apos;s diff.
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {pr.suggestedTests.map((t, idx) => (
                      <div key={t.id || `${t.targetFile}-${idx}`} className="border border-slate-200 rounded-lg overflow-hidden">
                        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {t.title}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Target: <span className="font-mono">{t.targetFile}</span> · {t.scenario}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(t.testCode);
                                setCopiedTestIdx(idx);
                                setTimeout(() => setCopiedTestIdx(null), 1800);
                              } catch {
                                // Clipboard unavailable
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md shrink-0"
                          >
                            {copiedTestIdx === idx ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            {copiedTestIdx === idx ? 'Copied' : 'Copy Test'}
                          </button>
                        </div>
                        <pre className="p-4 text-xs font-mono text-slate-800 bg-white overflow-x-auto leading-relaxed whitespace-pre-wrap">
                          {t.testCode}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === 'files' && (
            <CodeDiffViewer
              prId={pr.id}
              files={pr.files}
              findings={prFindings}
              isRealGitHubPr={isRealGitHubPr}
              focusTarget={diffFocusTarget}
              onClearFocus={() => setDiffFocusTarget(null)}
              onBackToFindings={() => setActiveTab('ai_review')}
              onOpenFullFile={(filePath) =>
                setCodeExplorerTarget({
                  branch: pr.sourceBranch || 'main',
                  filePath,
                })
              }
            />
          )}

          {activeTab === 'commits' && (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {pr.commits.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No commit metadata attached to this PR snapshot.
                </div>
              ) : (
                pr.commits.map((c) => (
                  <div key={c.sha} className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">{c.message}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {c.author} · {formatRelativeTime(c.timestamp)}
                      </p>
                    </div>
                    <span className="font-mono text-xs px-2 py-1 rounded bg-slate-100 text-slate-700 shrink-0">
                      {c.sha}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'checks' && (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              {pr.checks.map((chk) => (
                <div key={chk.id} className="px-5 py-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    {chk.status === 'passed' && (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                    )}
                    {chk.status === 'warning' && (
                      <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    )}
                    {chk.status === 'failed' && (
                      <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{chk.name}</p>
                      <p className="text-xs text-slate-600 mt-0.5">{chk.summary}</p>
                      <p className="text-[11px] text-slate-400 mt-1">{chk.tool}</p>
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-500 tabular-nums shrink-0">
                    {(chk.durationMs / 1000).toFixed(2)}s
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Rail (4 cols) */}
        <div className="lg:col-span-4 space-y-5">
          {/* Review Summary (Read-Only Analysis & Suggestions) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                Review Summary
              </h2>
              <span className="text-[11px] font-medium text-slate-500">Advisory</span>
            </div>
            <p className="text-xs text-slate-600 mt-2.5 leading-relaxed break-words">{pr.summary}</p>

            <div className="mt-4 pt-3.5 border-t border-slate-100 space-y-2.5">
              <button
                type="button"
                onClick={() => void handleCopySuggestionsSummary()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                {copiedSummary ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copied Suggestions
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-500" />
                    Copy Review &amp; Suggestions
                  </>
                )}
              </button>
              <p className="text-[11px] text-slate-500 flex items-start gap-1.5 leading-relaxed">
                <Shield className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  Analysis and suggestions only. This workspace never writes code, approves, or merges PRs on GitHub.
                </span>
              </p>
            </div>
          </div>

          {/* Quality Breakdown */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-slate-900">Quality Breakdown</h2>
              <span className="text-[11px] font-mono text-slate-400">{SCORE_ALGORITHM_VERSION}</span>
            </div>
            <div className="space-y-3.5">
              {breakdown.map((axis) => {
                const pct = Math.round((axis.score / axis.maxScore) * 100);
                return (
                  <div key={axis.key}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-700">{axis.label}</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {axis.score} / {axis.maxScore}
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          axis.tone === 'red'
                            ? 'bg-red-500'
                            : axis.tone === 'amber'
                              ? 'bg-amber-500'
                              : 'bg-blue-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Changed Files Summary */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-slate-900">
                Changed Files ({pr.files.length || pr.filesChanged})
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('files')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                View All
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2.5">
              {pr.files.slice(0, 4).map((f) => (
                <button
                  key={f.path}
                  type="button"
                  onClick={() =>
                    handleJumpToDiff({
                      filePath: f.path,
                      lineNumber: 1,
                    })
                  }
                  className="w-full text-left flex items-center justify-between gap-2 text-xs py-1.5 px-2 -mx-2 rounded-lg hover:bg-slate-50"
                >
                  <span className="font-mono text-slate-700 truncate">{f.path}</span>
                  <span className="font-mono tabular-nums shrink-0">
                    <span className="text-emerald-700 font-semibold">+{f.additions}</span>{' '}
                    <span className="text-red-600 font-semibold">-{f.deletions}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      )}

      <ReviewCoachChat
        open={coachOpen}
        pr={pr}
        prFindings={prFindings}
        focusedFindingId={coachFindingId}
        onSelectFocusFinding={setCoachFindingId}
        onClose={() => setCoachOpen(false)}
      />

      <PrDeveloperReportModal
        open={formalReportOpen}
        pr={pr}
        findings={prFindings}
        breakdown={breakdown}
        onClose={() => setFormalReportOpen(false)}
      />

      <DecisionMemoryDrawer
        open={memoryDrawerOpen}
        repoFullName={pr.repoFullName}
        blockedTitles={pr.memoryTelemetry?.blockedContradictionTitles}
        onClose={() => setMemoryDrawerOpen(false)}
      />

      <RepoCodeExplorerDrawer
        open={codeExplorerTarget !== null}
        repoFullName={pr.repoFullName}
        initialBranch={codeExplorerTarget?.branch || pr.sourceBranch}
        initialFilePath={codeExplorerTarget?.filePath}
        existingFindings={prFindings}
        onClose={() => setCodeExplorerTarget(null)}
      />
    </div>
  );
};
