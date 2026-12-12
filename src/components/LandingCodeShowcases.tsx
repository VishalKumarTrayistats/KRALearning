import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Columns2,
  Copy,
  FileCode2,
  FolderOpen,
  RotateCcw,
  Rows2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  EXPLORER_PREVIEW_FILES,
  SANDBOX_SCENARIOS,
} from '../utils/landingShowcaseEngine';
import { MOTION_EASE_OUT, prefersReducedMotion } from '../utils/motionHelpers';
import { highlightCodeLines } from '../utils/prismHighlight';
import {
  AnimatedMetricValue,
  DarkGridParallaxBackdrop,
  GsapScrollReveal,
  SpotlightCard,
} from './MotionPrimitives';
import { ArtSurface } from './VisualAssets';

export const LiveAuditSandboxSection: React.FC = () => {
  const [activeScenarioId, setActiveScenarioId] = useState(SANDBOX_SCENARIOS[0].id);
  const [showFix, setShowFix] = useState(false);
  const [viewMode, setViewMode] = useState<'inline' | 'split'>('inline');
  const [copied, setCopied] = useState(false);
  const scanBeamRef = useRef<HTMLDivElement | null>(null);
  const codePaneRef = useRef<HTMLDivElement | null>(null);

  const scenario = useMemo(
    () => SANDBOX_SCENARIOS.find((s) => s.id === activeScenarioId) ?? SANDBOX_SCENARIOS[0],
    [activeScenarioId],
  );

  const activeCode = showFix ? scenario.fixedCode : scenario.buggyCode;
  const activeScore = showFix ? scenario.afterScore : scenario.beforeScore;

  const highlighted = useMemo(
    () => highlightCodeLines(activeCode, scenario.filePath),
    [activeCode, scenario.filePath],
  );

  const buggyHighlighted = useMemo(
    () => highlightCodeLines(scenario.buggyCode, scenario.filePath),
    [scenario.buggyCode, scenario.filePath],
  );

  const fixedHighlighted = useMemo(
    () => highlightCodeLines(scenario.fixedCode, scenario.filePath),
    [scenario.fixedCode, scenario.filePath],
  );

  // Fast GSAP scan beam sweep across code surface on scenario, fix, or layout changes
  useEffect(() => {
    if (prefersReducedMotion() || !scanBeamRef.current || !codePaneRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        scanBeamRef.current,
        { yPercent: -100, opacity: 0.9 },
        {
          yPercent: 600,
          opacity: 0,
          duration: 0.35,
          ease: 'power2.out',
        },
      );
    }, codePaneRef);
    return () => ctx.revert();
  }, [activeScenarioId, showFix, viewMode]);

  const handleSelectScenario = (id: string) => {
    setActiveScenarioId(id);
    setShowFix(false);
    setCopied(false);
  };

  const handleCopyFix = async () => {
    try {
      await navigator.clipboard.writeText(scenario.fixedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      id="sandbox"
      aria-labelledby="sandbox-heading"
      data-testid="landing-live-sandbox"
      className="relative bg-[#0B1120] text-slate-100 border-y border-white/10 overflow-hidden"
    >
      <DarkGridParallaxBackdrop />

      <div className="relative z-10 max-w-7xl mx-auto px-6 py-20 lg:py-24">
        <GsapScrollReveal>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-semibold text-blue-400">
                Interactive Live Audit Sandbox
              </p>
              <h2
                id="sandbox-heading"
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]"
              >
                Click any flagged defect to preview the verified fix.
              </h2>
              <p className="text-[15px] text-slate-300 leading-relaxed">
                Switch between real pull-request hazards, inspect the exact highlighted line, and
                compare inline or side-by-side Pass-2 patches to watch deterministic quality scores
                update.
              </p>
            </div>

            {/* Scenario Switcher Tabs */}
            <div
              role="tablist"
              aria-label="Live audit scenarios"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] border border-white/10 self-start lg:self-auto"
            >
              {SANDBOX_SCENARIOS.map((item) => {
                const active = item.id === scenario.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`sandbox-tab-${item.id}`}
                    onClick={() => handleSelectScenario(item.id)}
                    className={`relative px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      active ? 'text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="sandbox-scenario-pill"
                        transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                        className="absolute inset-0 rounded-lg bg-blue-600"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{item.tabLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Code Workbench Column */}
            <div className="lg:col-span-7 rounded-2xl bg-[#111827] border border-white/10 overflow-hidden flex flex-col">
              {/* Workbench Chrome Bar */}
              <div className="px-4 py-3 bg-[#151E31] border-b border-white/10 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileCode2 className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="font-mono text-xs font-medium text-slate-100 truncate">
                    {scenario.filePath}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 truncate hidden sm:inline">
                    {scenario.branchSummary}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {/* Inline | Side-by-Side Diff Toggle */}
                  <div
                    role="group"
                    aria-label="Code comparison layout"
                    className="inline-flex items-center p-0.5 rounded-lg bg-white/[0.06] border border-white/10"
                  >
                    <button
                      type="button"
                      data-testid="sandbox-view-inline"
                      aria-pressed={viewMode === 'inline'}
                      onClick={() => setViewMode('inline')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        viewMode === 'inline'
                          ? 'bg-white/15 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Rows2 className="w-3 h-3" />
                      Inline
                    </button>
                    <button
                      type="button"
                      data-testid="sandbox-view-split"
                      aria-pressed={viewMode === 'split'}
                      onClick={() => setViewMode('split')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        viewMode === 'split'
                          ? 'bg-white/15 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Columns2 className="w-3 h-3" />
                      Side-by-Side
                    </button>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    data-testid="sandbox-toggle-fix-btn"
                    onClick={() => setShowFix((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      showFix
                        ? 'bg-white/10 hover:bg-white/15 text-slate-100 border border-white/15'
                        : 'bg-blue-600 hover:bg-blue-500 text-white'
                    }`}
                  >
                    {showFix ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        Show Original PR Diff
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        Preview Verified Fix
                      </>
                    )}
                  </motion.button>
                </div>
              </div>

              {/* PrismJS Dark+ Code Surface with GSAP Scan Beam */}
              <div
                ref={codePaneRef}
                className="relative flex-1 bg-[#1e1e1e] overflow-x-auto overflow-y-hidden"
              >
                {/* GSAP GPU-only Scan Beam */}
                <div
                  ref={scanBeamRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-14 z-20 opacity-0"
                  style={{
                    background:
                      'linear-gradient(180deg, transparent 0%, rgba(59, 130, 246, 0.24) 50%, transparent 100%)',
                  }}
                />

                {viewMode === 'split' ? (
                  <div
                    data-testid="sandbox-split-view"
                    className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-white/10 h-full"
                  >
                    {/* Original Buggy Diff Pane */}
                    <div className="py-2.5 overflow-x-auto">
                      <div className="px-3 pb-2 mb-1 border-b border-white/[0.06] flex items-center justify-between text-[11px] font-mono">
                        <span className="text-red-300 font-semibold">Original PR Diff</span>
                        <span className="text-slate-500 tabular-nums">
                          {scenario.beforeScore}/100
                        </span>
                      </div>
                      {buggyHighlighted.highlightedLines.map((htmlLine, idx) => {
                        const lineNo = idx + 1;
                        const isFlaggedLine = lineNo === scenario.issueLine;
                        return (
                          <div
                            key={`bug-${lineNo}`}
                            onClick={isFlaggedLine ? () => setShowFix(true) : undefined}
                            className={`flex items-start font-mono text-[11.5px] leading-5 transition-colors ${
                              isFlaggedLine
                                ? 'bg-red-500/18 hover:bg-red-500/25 cursor-pointer'
                                : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <span className="w-9 shrink-0 select-none text-right pr-2.5 py-0.5 text-slate-500 tabular-nums border-r border-white/[0.06]">
                              {lineNo}
                            </span>
                            <pre
                              className="vscode-code-line flex-1 whitespace-pre overflow-visible"
                              dangerouslySetInnerHTML={{ __html: htmlLine || '&nbsp;' }}
                            />
                          </div>
                        );
                      })}
                    </div>

                    {/* Pass-2 Verified Fix Pane */}
                    <div
                      className={`py-2.5 overflow-x-auto transition-colors ${
                        showFix ? 'bg-emerald-950/15' : ''
                      }`}
                    >
                      <div className="px-3 pb-2 mb-1 border-b border-white/[0.06] flex items-center justify-between text-[11px] font-mono">
                        <span className="text-emerald-300 font-semibold">Pass-2 Verified Fix</span>
                        <span className="text-emerald-400 tabular-nums font-semibold">
                          {scenario.afterScore}/100
                        </span>
                      </div>
                      {fixedHighlighted.highlightedLines.map((htmlLine, idx) => {
                        const lineNo = idx + 1;
                        const isFlaggedLine = lineNo === scenario.issueLine;
                        return (
                          <div
                            key={`fix-${lineNo}`}
                            onClick={isFlaggedLine ? () => setShowFix(true) : undefined}
                            className={`flex items-start font-mono text-[11.5px] leading-5 transition-colors ${
                              isFlaggedLine
                                ? 'bg-emerald-500/18 hover:bg-emerald-500/25 cursor-pointer'
                                : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <span className="w-9 shrink-0 select-none text-right pr-2.5 py-0.5 text-slate-500 tabular-nums border-r border-white/[0.06]">
                              {lineNo}
                            </span>
                            <pre
                              className="vscode-code-line flex-1 whitespace-pre overflow-visible"
                              dangerouslySetInnerHTML={{ __html: htmlLine || '&nbsp;' }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="py-3">
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={`${scenario.id}-${showFix ? 'fixed' : 'buggy'}`}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                      >
                        {highlighted.highlightedLines.map((htmlLine, idx) => {
                          const lineNo = idx + 1;
                          const isFlaggedLine = lineNo === scenario.issueLine;
                          const rowBg = isFlaggedLine
                            ? showFix
                              ? 'bg-emerald-500/15 hover:bg-emerald-500/20'
                              : 'bg-red-500/15 hover:bg-red-500/25'
                            : 'hover:bg-white/[0.03]';

                          return (
                            <div
                              key={lineNo}
                              onClick={isFlaggedLine ? () => setShowFix((v) => !v) : undefined}
                              role={isFlaggedLine ? 'button' : undefined}
                              tabIndex={isFlaggedLine ? 0 : undefined}
                              onKeyDown={
                                isFlaggedLine
                                  ? (e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setShowFix((v) => !v);
                                      }
                                    }
                                  : undefined
                              }
                              title={
                                isFlaggedLine
                                  ? showFix
                                    ? 'Click to compare original code'
                                    : 'Click to preview Pass-2 verified fix'
                                  : undefined
                              }
                              className={`flex items-start font-mono text-xs leading-5 transition-colors ${rowBg} ${
                                isFlaggedLine ? 'cursor-pointer' : ''
                              }`}
                            >
                              <span className="w-11 shrink-0 select-none text-right pr-3 py-0.5 text-slate-500 tabular-nums border-r border-white/[0.06]">
                                {lineNo}
                              </span>
                              <pre
                                className="vscode-code-line flex-1 whitespace-pre overflow-visible"
                                dangerouslySetInnerHTML={{ __html: htmlLine || '&nbsp;' }}
                              />
                            </div>
                          );
                        })}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                )}
              </div>

              {/* Bottom Interactive Hint Strip */}
              <div className="px-4 py-2.5 bg-[#151E31] border-t border-white/10 flex items-center justify-between gap-3 text-xs text-slate-400">
                <span className="inline-flex items-center gap-2">
                  {showFix ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <span>
                    {showFix
                      ? `Line ${scenario.issueLine} remediated · click highlighted line to revert`
                      : `Line ${scenario.issueLine} flagged · click highlighted line to apply verified fix`}
                  </span>
                </span>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => void handleCopyFix()}
                  className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied Fix
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Fix
                    </>
                  )}
                </motion.button>
              </div>
            </div>

            {/* Diagnostic & Live Score Card */}
            <SpotlightCard
              tone="dark"
              className="lg:col-span-5 rounded-2xl bg-[#131C31] border border-white/10 p-6"
            >
              <div className="h-full flex flex-col justify-between gap-6">
                <div className="space-y-5">
                  {/* Score Delta Header */}
                  <div className="flex items-start justify-between gap-4 pb-5 border-b border-white/10">
                    <div>
                      <p className="text-xs font-medium text-slate-400">
                        {scenario.category} · {scenario.engineLabel}
                      </p>
                      <h3 className="font-display text-lg font-bold text-white mt-1.5 leading-snug">
                        {scenario.issueTitle}
                      </h3>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[11px] font-medium text-slate-400">PR Quality Score</p>
                      <p
                        data-testid="sandbox-live-score"
                        className={`font-mono text-3xl font-bold tabular-nums mt-0.5 ${
                          showFix ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        <AnimatedMetricValue value={activeScore} />
                        <span className="text-sm font-medium text-slate-500">/100</span>
                      </p>
                    </div>
                  </div>

                  {/* Production Impact */}
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-slate-200">Production Risk</p>
                    <p className="text-sm text-slate-300 leading-relaxed">{scenario.whyItMatters}</p>
                  </div>

                  {/* Pass-2 Verification Proof */}
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-4 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Pass-2 Verification Summary</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {scenario.verificationNote}
                    </p>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-3">
                  <div className="text-xs text-slate-400 font-mono tabular-nums min-h-[20px]">
                    <AnimatePresence mode="wait" initial={false}>
                      {showFix ? (
                        <motion.span
                          key="uplift"
                          initial={{ opacity: 0, y: 4, scale: 0.96 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                          className="inline-block text-emerald-400 font-semibold"
                        >
                          +{scenario.afterScore - scenario.beforeScore} pts verified uplift
                        </motion.span>
                      ) : (
                        <motion.span
                          key="severity"
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                          className="inline-block"
                        >
                          Severity: <strong className="text-red-400">{scenario.severity}</strong> ·
                          Line {scenario.issueLine}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setShowFix((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    {showFix ? 'Compare Before' : 'Inspect Patch'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </motion.button>
                </div>
              </div>
            </SpotlightCard>
          </div>
        </GsapScrollReveal>
      </div>
    </section>
  );
};

export const VsCodeExplorerPreviewSection: React.FC = () => {
  const [activePath, setActivePath] = useState(EXPLORER_PREVIEW_FILES[0].path);
  const [focusedLine, setFocusedLine] = useState<number>(EXPLORER_PREVIEW_FILES[0].findingLine);
  const [copiedFile, setCopiedFile] = useState(false);

  const activeFile = useMemo(
    () => EXPLORER_PREVIEW_FILES.find((f) => f.path === activePath) ?? EXPLORER_PREVIEW_FILES[0],
    [activePath],
  );

  const highlighted = useMemo(
    () => highlightCodeLines(activeFile.code, activeFile.path),
    [activeFile],
  );

  const handleSelectFile = (path: string, line: number) => {
    setActivePath(path);
    setFocusedLine(line);
    setCopiedFile(false);
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopiedFile(true);
      setTimeout(() => setCopiedFile(false), 1800);
    } catch {
      setCopiedFile(false);
    }
  };

  const segments = activeFile.path.split('/');

  return (
    <section
      id="explorer"
      aria-labelledby="explorer-heading"
      data-testid="landing-vscode-explorer"
      className="relative bg-[#0B1120] text-slate-100 border-y border-white/10 overflow-hidden"
    >
      <DarkGridParallaxBackdrop />

      <div className="relative z-10 max-w-7xl mx-auto px-6 py-20 lg:py-24">
        <GsapScrollReveal>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end mb-10">
            <div className="lg:col-span-7 space-y-2.5">
              <p className="text-xs font-semibold text-blue-400">
                Built-In Read-Only Code Browser
              </p>
              <h2
                id="explorer-heading"
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]"
              >
                Explore full repository branches in VS Code Dark+ colors.
              </h2>
              <p className="text-[15px] text-slate-300 leading-relaxed max-w-2xl">
                Review any pull request or branch without leaving your browser. Jump straight to
                annotated lines, copy clean snippets, and run targeted file audits on demand.
              </p>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl overflow-hidden border border-white/10 aspect-[16/7] relative">
                <ArtSurface
                  visual="workbenchInspector"
                  alt="Layered dark optical glass and graphite aluminum architectural code modules"
                  parallax={10}
                  className="w-full h-full"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B1120]/70 via-transparent to-transparent"
                />
              </div>
            </div>
          </div>

          {/* Interactive VS Code Split-Pane Widget */}
          <SpotlightCard
            tone="dark"
            className="rounded-2xl border border-white/15 bg-[#141923] shadow-2xl"
          >
            {/* Top Editor Toolbar */}
            <div className="px-4 py-3 bg-[#1A2130] border-b border-white/10 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-mono text-slate-300 min-w-0">
                <span className="text-slate-400">trayistats-payments</span>
                {segments.map((seg, i) => (
                  <React.Fragment key={`${seg}-${i}`}>
                    <span className="text-slate-600">/</span>
                    <span className={i === segments.length - 1 ? 'text-white font-semibold' : ''}>
                      {seg}
                    </span>
                  </React.Fragment>
                ))}
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-400 shrink-0">
                <span className="hidden sm:inline font-mono">
                  {activeFile.languageLabel} · {activeFile.sizeLabel}
                </span>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setFocusedLine(activeFile.findingLine)}
                  className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-slate-200 font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  Focus Line {activeFile.findingLine}
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/10 text-slate-200 font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedFile ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </motion.button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Left File Tree */}
              <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#111622] p-3 space-y-1">
                <p className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                  Branch: main · 3 inspected files
                </p>
                {EXPLORER_PREVIEW_FILES.map((file) => {
                  const selected = file.path === activeFile.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      data-testid={`explorer-file-${file.name}`}
                      onClick={() => handleSelectFile(file.path, file.findingLine)}
                      className={`relative w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-center justify-between gap-2 ${
                        selected ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="explorer-active-file"
                          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                          className="absolute inset-0 rounded-lg bg-blue-600/20 border border-blue-500/40"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-2 min-w-0">
                        <FolderOpen className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="truncate font-mono text-xs">{file.path}</span>
                      </span>
                      <span className="relative z-10 text-[11px] font-mono text-amber-400 shrink-0">
                        L{file.findingLine}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Right PrismJS Dark+ Code Viewer */}
              <div className="lg:col-span-9 bg-[#1e1e1e] py-3 overflow-x-auto">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={activeFile.path}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.16 }}
                  >
                    {highlighted.highlightedLines.map((htmlLine, idx) => {
                      const lineNo = idx + 1;
                      const isFinding = lineNo === activeFile.findingLine;
                      const isFocused = lineNo === focusedLine;
                      return (
                        <React.Fragment key={lineNo}>
                          <div
                            onClick={() => setFocusedLine(lineNo)}
                            className={`flex items-start font-mono text-xs leading-5 cursor-pointer transition-colors ${
                              isFinding
                                ? 'bg-amber-500/15'
                                : isFocused
                                  ? 'bg-blue-500/15'
                                  : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <span className="w-12 shrink-0 select-none text-right pr-3 py-0.5 text-slate-500 tabular-nums border-r border-white/[0.06]">
                              {lineNo}
                            </span>
                            <pre
                              className="vscode-code-line flex-1 whitespace-pre overflow-visible"
                              dangerouslySetInnerHTML={{ __html: htmlLine || '&nbsp;' }}
                            />
                          </div>

                          {isFinding && (
                            <div className="mx-4 my-2 rounded-xl bg-[#182132] border border-amber-400/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="space-y-0.5">
                                <p className="text-xs font-semibold text-amber-300">
                                  {activeFile.findingSeverity} · Line {activeFile.findingLine} ·{' '}
                                  {activeFile.findingTitle}
                                </p>
                                <p className="text-xs text-slate-300 leading-relaxed">
                                  {activeFile.findingTip}
                                </p>
                              </div>
                              <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                                Read-Only Advisory
                              </span>
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </SpotlightCard>
        </GsapScrollReveal>
      </div>
    </section>
  );
};
