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
  RotateCcw,
  Rows2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { SANDBOX_SCENARIOS } from '../../utils/landingShowcaseEngine.js';
import { MOTION_EASE_OUT, prefersReducedMotion } from '../../utils/motionHelpers.js';
import { highlightCodeLines } from '../../utils/prismHighlight.js';
import { AnimatedMetricValue, GsapScrollReveal } from '../common/MotionPrimitives.jsx';

export const LiveAuditSandboxSection = () => {
  const [activeScenarioId, setActiveScenarioId] = useState(SANDBOX_SCENARIOS[0].id);
  const [showFix, setShowFix] = useState(false);
  const [viewMode, setViewMode] = useState('inline');
  const [copied, setCopied] = useState(false);
  const scanBeamRef = useRef(null);
  const codePaneRef = useRef(null);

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

  const handleSelectScenario = (id) => {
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
      className="relative bg-base-200/55 text-base-content border-y border-base-300/70 overflow-hidden"
    >
      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
        <GsapScrollReveal>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
            <div className="max-w-xl space-y-2">
              <p className="text-xs font-semibold text-primary">Interactive Live Audit Sandbox</p>
              <h2
                id="sandbox-heading"
                className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-base-content leading-tight [text-wrap:balance]"
              >
                Inspect real PR hazards. <span className="text-primary">Preview verified fixes.</span>
              </h2>
              <p className="text-sm text-base-content/70 leading-relaxed">
                Switch between production bug scenarios, click the flagged line, and compare the
                Pass-2 verified patch inline or side-by-side.
              </p>
            </div>

            {/* DaisyUI Scenario Switcher Tabs */}
            <div
              role="tablist"
              aria-label="Live audit scenarios"
              className="tabs tabs-box bg-base-100 border border-base-300 p-1 self-start lg:self-auto"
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
                    className={`tab text-xs font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'tab-active bg-primary text-primary-content rounded-lg'
                        : 'text-base-content/70 hover:text-base-content'
                    }`}
                  >
                    {item.tabLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Code Workbench Column (DaisyUI card framing a crisp Dark+ IDE pane) */}
            <div className="lg:col-span-7 card bg-base-100 border border-base-300 overflow-hidden flex flex-col shadow-sm">
              {/* Workbench Chrome Bar */}
              <div className="px-4 py-3 bg-base-200/80 border-b border-base-300 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <FileCode2 className="w-4 h-4 text-primary shrink-0" />
                  <span className="font-mono text-xs font-semibold text-base-content truncate">
                    {scenario.filePath}
                  </span>
                  <span className="text-base-content/35" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono text-[11px] text-base-content/60 truncate hidden sm:inline">
                    {scenario.branchSummary}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  {/* Inline | Side-by-Side Diff Toggle */}
                  <div
                    role="group"
                    aria-label="Code comparison layout"
                    className="join border border-base-300 rounded-lg bg-base-100"
                  >
                    <button
                      type="button"
                      data-testid="sandbox-view-inline"
                      aria-pressed={viewMode === 'inline'}
                      onClick={() => setViewMode('inline')}
                      className={`join-item btn btn-xs border-0 gap-1 font-semibold ${
                        viewMode === 'inline'
                          ? 'btn-neutral'
                          : 'btn-ghost text-base-content/70'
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
                      className={`join-item btn btn-xs border-0 gap-1 font-semibold ${
                        viewMode === 'split'
                          ? 'btn-neutral'
                          : 'btn-ghost text-base-content/70'
                      }`}
                    >
                      <Columns2 className="w-3 h-3" />
                      Split
                    </button>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    data-testid="sandbox-toggle-fix-btn"
                    onClick={() => setShowFix((prev) => !prev)}
                    className={`btn btn-xs gap-1.5 font-semibold whitespace-nowrap shrink-0 ${
                      showFix ? 'btn-soft btn-primary' : 'btn-primary'
                    }`}
                  >
                    {showFix ? (
                      <>
                        <RotateCcw className="w-3 h-3" />
                        Original Diff
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3 h-3" />
                        Preview Fix
                      </>
                    )}
                  </motion.button>
                </div>
              </div>

              {/* PrismJS Dark+ Code Surface with GSAP Scan Beam */}
              <div
                ref={codePaneRef}
                className="relative flex-1 bg-[#0f141d] overflow-x-auto overflow-y-hidden"
              >
                <div
                  ref={scanBeamRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-14 z-20 opacity-0"
                  style={{
                    background:
                      'linear-gradient(180deg, transparent 0%, color-mix(in oklab, var(--color-primary) 26%, transparent) 50%, transparent 100%)',
                  }}
                />

                {viewMode === 'split' ? (
                  <div
                    data-testid="sandbox-split-view"
                    className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-white/10 h-full"
                  >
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
              <div className="px-4 py-2.5 bg-base-200/80 border-t border-base-300 flex items-center justify-between gap-3 text-xs text-base-content/70">
                <span className="inline-flex items-center gap-2 min-w-0">
                  {showFix ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0" />
                  )}
                  <span className="truncate">
                    {showFix
                      ? `Line ${scenario.issueLine} remediated · click line to revert`
                      : `Line ${scenario.issueLine} flagged · click line to preview verified fix`}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyFix()}
                  className="btn btn-ghost btn-xs gap-1.5 font-medium whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-success" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Fix
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Diagnostic & Live Score Card (DaisyUI Card + Alert) */}
            <div className="lg:col-span-5 card bg-base-100 border border-base-300 shadow-sm">
              <div className="card-body p-6 justify-between gap-5">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-base-300">
                    <div>
                      <p className="text-xs font-medium text-base-content/60">
                        {scenario.category} · {scenario.engineLabel}
                      </p>
                      <h3 className="font-display text-lg font-bold text-base-content mt-1 leading-snug">
                        {scenario.issueTitle}
                      </h3>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[11px] font-medium text-base-content/60">PR Score</p>
                      <p
                        data-testid="sandbox-live-score"
                        className={`font-display text-3xl font-bold tracking-[-0.03em] tabular-nums mt-0.5 ${
                          showFix ? 'text-success' : 'text-error'
                        }`}
                      >
                        <AnimatedMetricValue value={activeScore} />
                        <span className="text-sm font-medium text-base-content/45">/100</span>
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-base-content">Production Risk</p>
                    <p className="text-sm text-base-content/75 leading-relaxed">
                      {scenario.whyItMatters}
                    </p>
                  </div>

                  <div className="alert alert-success alert-soft alert-vertical items-start gap-1.5 text-xs">
                    <div className="flex items-center gap-2 font-semibold">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Pass-2 Verification Summary</span>
                    </div>
                    <p className="leading-relaxed opacity-90">{scenario.verificationNote}</p>
                  </div>
                </div>

                <div className="pt-4 border-t border-base-300 flex items-center justify-between gap-3">
                  <div className="text-xs text-base-content/65 font-mono tabular-nums">
                    {showFix ? (
                      <span className="text-success font-semibold">
                        +{scenario.afterScore - scenario.beforeScore} pts verified uplift
                      </span>
                    ) : (
                      <span>
                        Severity: <strong className="text-error">{scenario.severity}</strong> · Line{' '}
                        {scenario.issueLine}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowFix((v) => !v)}
                    className="btn btn-ghost btn-xs text-primary gap-1 font-semibold whitespace-nowrap shrink-0"
                  >
                    {showFix ? 'Compare Before' : 'Inspect Patch'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </GsapScrollReveal>
      </div>
    </section>
  );
};

