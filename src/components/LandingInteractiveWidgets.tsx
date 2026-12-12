import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  X,
} from 'lucide-react';
import {
  PIPELINE_STAGES,
  QUALITY_AXES,
  QUALITY_PRESETS,
  type QualityAxisId,
  type QualityAxisValues,
  type SafetyComparisonCategory,
  computeEightAxisScore,
  filterSafetyComparisons,
} from '../utils/landingShowcaseEngine';
import {
  MOTION_EASE_OUT,
  prefersReducedMotion,
  resolveSliderTone,
} from '../utils/motionHelpers';
import {
  AnimatedMetricValue,
  DarkGridParallaxBackdrop,
  GsapScrollReveal,
  SpotlightCard,
} from './MotionPrimitives';
import { ArtSurface } from './VisualAssets';

export const TwoPassPipelineSection: React.FC = () => {
  const [stageIndex, setStageIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);
  const stage = PIPELINE_STAGES[stageIndex];
  const progressPct = ((stageIndex + 1) / PIPELINE_STAGES.length) * 100;

  useEffect(() => {
    if (!autoPlay || prefersReducedMotion()) return;
    const timer = window.setInterval(() => {
      setStageIndex((prev) => (prev + 1) % PIPELINE_STAGES.length);
    }, 3400);
    return () => window.clearInterval(timer);
  }, [autoPlay]);

  const handleManualStage = (nextIndex: number) => {
    setAutoPlay(false);
    setStageIndex(nextIndex);
  };

  return (
    <section
      id="pipeline"
      aria-labelledby="pipeline-heading"
      data-testid="landing-pipeline-infographic"
      className="bg-[#F8FAFC] border-b border-slate-200/80"
    >
      <div className="max-w-7xl mx-auto px-6 py-20 lg:py-24">
        <GsapScrollReveal>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-semibold text-blue-700">
                Interactive Architecture Infographic
              </p>
              <h2
                id="pipeline-heading"
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance]"
              >
                Four deterministic stages from raw PR diff to verified fix.
              </h2>
              <p className="text-[15px] text-slate-600 leading-relaxed">
                Click each stage to inspect how Trayistats combines local AST static analysis,
                cross-file dependency graphs, and two-pass verification before showing a single
                recommendation.
              </p>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              data-testid="pipeline-autoplay-btn"
              onClick={() => setAutoPlay((v) => !v)}
              aria-pressed={autoPlay}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors self-start lg:self-auto whitespace-nowrap shrink-0 ${
                autoPlay
                  ? 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700'
                  : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
              }`}
            >
              {autoPlay ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Pause Tour
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 text-blue-700" />
                  Play Auto-Tour
                </>
              )}
            </motion.button>
          </div>

          {/* Interactive Stage Stepper Bar */}
          <div className="mb-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {PIPELINE_STAGES.map((item, idx) => {
                const active = idx === stageIndex;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={{ scale: 0.99 }}
                    data-testid={`pipeline-stage-${item.id}`}
                    onClick={() => handleManualStage(idx)}
                    aria-pressed={active}
                    className={`relative text-left p-4 rounded-2xl border transition-colors ${
                      active
                        ? 'bg-white border-blue-600/40 text-slate-900 shadow-sm'
                        : 'bg-white/70 border-slate-200/90 text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="pipeline-active-outline"
                        transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
                        className="absolute inset-x-4 bottom-0 h-0.5 bg-blue-600 rounded-full"
                        aria-hidden="true"
                      />
                    )}
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className={active ? 'text-blue-700 font-semibold' : 'text-slate-400'}>
                        {item.stepNum}.
                      </span>
                      <span className="text-slate-500">{item.costMetric}</span>
                    </div>
                    <p className="font-display text-sm font-bold mt-1.5 text-slate-900">
                      {item.label}
                    </p>
                  </motion.button>
                );
              })}
            </div>

            {/* Animated Pipeline Progress Track */}
            <div className="mt-4 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden relative">
              <motion.div
                className="h-full bg-blue-600 rounded-full relative overflow-hidden"
                initial={false}
                animate={{ width: `${progressPct}%` }}
                transition={{ duration: 0.28, ease: MOTION_EASE_OUT }}
              />
            </div>
          </div>

          {/* Stage Infographic Panel */}
          <SpotlightCard
            tone="light"
            className="bg-white border border-slate-200/90 rounded-2xl"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
              <div className="lg:col-span-6 relative min-h-[280px] sm:min-h-[340px] bg-slate-900 overflow-hidden">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={stage.id}
                    initial={{ opacity: 0, scale: 1.02 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.24, ease: MOTION_EASE_OUT }}
                    className="absolute inset-0"
                  >
                    <ArtSurface
                      visual={stage.visual}
                      alt={stage.visualAlt}
                      parallax={10}
                      className="w-full h-full"
                    />
                  </motion.div>
                </AnimatePresence>
              </div>

              <div className="lg:col-span-6 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={stage.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                    className="space-y-4"
                  >
                    <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                      <span className="font-semibold text-blue-700">Stage {stage.stepNum}</span>
                      <span aria-hidden="true">·</span>
                      <span>{stage.costMetric}</span>
                      <span aria-hidden="true">·</span>
                      <span>{stage.latencyMetric}</span>
                    </div>

                    <h3 className="font-display text-2xl font-bold tracking-tight text-slate-900 leading-snug">
                      {stage.headline}
                    </h3>

                    <p className="text-sm text-slate-600 leading-relaxed">{stage.description}</p>

                    <ul className="space-y-2.5 pt-2">
                      {stage.checks.map((check) => (
                        <li
                          key={check}
                          className="flex items-start gap-2.5 text-sm text-slate-700"
                        >
                          <Check className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                          <span>{check}</span>
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                </AnimatePresence>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    Stage {stageIndex + 1} of {PIPELINE_STAGES.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      disabled={stageIndex === 0}
                      onClick={() => handleManualStage(Math.max(0, stageIndex - 1))}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Previous
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      disabled={stageIndex === PIPELINE_STAGES.length - 1}
                      onClick={() =>
                        handleManualStage(Math.min(PIPELINE_STAGES.length - 1, stageIndex + 1))
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                    >
                      Next Stage
                      <ArrowRight className="w-3.5 h-3.5" />
                    </motion.button>
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>
        </GsapScrollReveal>
      </div>
    </section>
  );
};

export const EightAxisScoreSimulatorSection: React.FC = () => {
  const [presetId, setPresetId] = useState<string>(QUALITY_PRESETS[0].id);
  const [values, setValues] = useState<QualityAxisValues>(QUALITY_PRESETS[0].values);

  const summary = useMemo(() => computeEightAxisScore(values), [values]);
  const safetyCapActive = values.security < 40 || values.reliability < 40;

  const handleApplyPreset = (id: string) => {
    const found = QUALITY_PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPresetId(found.id);
    setValues({ ...found.values });
  };

  const handleAxisChange = (axisId: QualityAxisId, next: number) => {
    setPresetId('custom');
    setValues((prev) => ({ ...prev, [axisId]: next }));
  };

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (summary.compositeScore / 100) * circumference;

  const ringColor =
    summary.advisoryTone === 'safe'
      ? '#059669'
      : summary.advisoryTone === 'caution'
        ? '#D97706'
        : '#DC2626';

  return (
    <section
      id="scoring"
      aria-labelledby="scoring-heading"
      data-testid="landing-score-simulator"
      className="bg-white border-b border-slate-200/80"
    >
      <div className="max-w-7xl mx-auto px-6 py-20 lg:py-24">
        <GsapScrollReveal>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
            <div className="max-w-2xl space-y-2.5">
              <p className="text-xs font-semibold text-blue-700">
                Interactive 8-Axis Quality Score Simulator
              </p>
              <h2
                id="scoring-heading"
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 [text-wrap:balance]"
              >
                Transparent, deterministic 0–100 scoring across 8 engineering axes.
              </h2>
              <p className="text-[15px] text-slate-600 leading-relaxed">
                Drag any engineering slider or load a pull-request profile to test how critical
                security and fault-tolerance guardrails govern your merge readiness score.
              </p>
            </div>

            {/* Quick Presets */}
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80 self-start lg:self-auto flex-wrap">
              {QUALITY_PRESETS.map((preset) => {
                const active = presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`score-preset-${preset.id}`}
                    onClick={() => handleApplyPreset(preset.id)}
                    className={`relative px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="score-preset-pill"
                        transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                        className="absolute inset-0 rounded-lg bg-white shadow-sm border border-slate-200/80"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* 8 Interactive Color-Filled Sliders */}
            <div className="lg:col-span-7 bg-[#F8FAFC] border border-slate-200/90 rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5">
              {QUALITY_AXES.map((axis) => {
                const val = values[axis.id];
                const tone = resolveSliderTone(val);
                return (
                  <div key={axis.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`slider-${axis.id}`}
                        className="text-xs font-semibold text-slate-900"
                      >
                        {axis.label}
                      </label>
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${tone.textClass}`}
                      >
                        {val}
                      </span>
                    </div>
                    <input
                      id={`slider-${axis.id}`}
                      data-testid={`axis-slider-${axis.id}`}
                      type="range"
                      min={0}
                      max={100}
                      value={val}
                      onChange={(e) => handleAxisChange(axis.id, Number(e.target.value))}
                      style={{
                        background: `linear-gradient(to right, ${tone.fillHex} ${val}%, #E2E8F0 ${val}%)`,
                      }}
                      className="axis-slider w-full"
                    />
                    <p className="text-[11px] text-slate-500 leading-snug">{axis.shortHint}</p>
                  </div>
                );
              })}
            </div>

            {/* Live Score Gauge & Read-Only Advisory */}
            <SpotlightCard
              tone="light"
              className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6"
            >
              <div className="h-full flex flex-col justify-between gap-5">
                <div className="flex items-center gap-6">
                  <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
                    <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140" aria-hidden="true">
                      <circle
                        cx="70"
                        cy="70"
                        r={radius}
                        fill="none"
                        stroke="#E2E8F0"
                        strokeWidth="10"
                      />
                      <motion.circle
                        cx="70"
                        cy="70"
                        r={radius}
                        fill="none"
                        stroke={ringColor}
                        strokeWidth="10"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        animate={{ strokeDashoffset: dashOffset }}
                        transition={{ duration: 0.35, ease: MOTION_EASE_OUT }}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span
                        data-testid="simulator-composite-score"
                        className="font-mono text-3xl font-bold text-slate-900 tabular-nums"
                      >
                        <AnimatedMetricValue value={summary.compositeScore} />
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        Grade {summary.grade}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 min-w-0">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      {summary.advisoryTone === 'safe' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : summary.advisoryTone === 'caution' ? (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <span data-testid="simulator-advisory-label">{summary.advisoryLabel}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Security or fault-tolerance scores below 40 automatically cap the composite
                      score so critical production risks are never masked by clean style checks.
                    </p>
                  </div>
                </div>

                {/* Live Safety Cap Guardrail Callout */}
                <AnimatePresence initial={false}>
                  {safetyCapActive && (
                    <motion.div
                      data-testid="simulator-safety-cap-alert"
                      initial={{ opacity: 0, y: -6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.98 }}
                      transition={{ duration: 0.2, ease: MOTION_EASE_OUT }}
                      className="rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 flex items-start gap-2.5 text-xs text-red-900"
                    >
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-semibold">Safety Cap Active</p>
                        <p className="text-[11.5px] text-red-800 leading-snug">
                          {values.security < 40 && values.reliability < 40
                            ? 'Both Security & Auth and Fault Tolerance are below 40 — composite score is capped below shippable thresholds.'
                            : values.security < 40
                              ? 'Security & Auth is below 40 — composite score is capped so security risk cannot be masked.'
                              : 'Fault Tolerance is below 40 — composite score is capped until timeout/recovery paths are hardened.'}
                        </p>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100 text-xs">
                  <div>
                    <p className="text-slate-500">Strongest Axis</p>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      {summary.strongestAxis.label}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Top Focus Area</p>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      {summary.weakestAxis.label}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl overflow-hidden border border-slate-200/80 aspect-[16/6] relative">
                  <ArtSurface
                    visual="analyticsPrism"
                    alt="Architectural stepped glass and steel prism bars illustrating quality score progression"
                    parallax={8}
                    className="w-full h-full"
                  />
                  <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] font-medium text-slate-900 bg-white/90 backdrop-blur-sm px-3 py-1.5 rounded-lg border border-slate-200/80">
                    <span className="inline-flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-blue-700" />
                      <span>Weights match server scoring engine</span>
                    </span>
                    <span className="font-mono text-slate-600 tabular-nums">8 Axes</span>
                  </div>
                </div>
              </div>
            </SpotlightCard>
          </div>
        </GsapScrollReveal>
      </div>
    </section>
  );
};

export const ReadOnlyComparisonSection: React.FC = () => {
  const [filter, setFilter] = useState<SafetyComparisonCategory>('all');
  const rows = useMemo(() => filterSafetyComparisons(filter), [filter]);

  const filterTabs: Array<{ id: SafetyComparisonCategory; label: string }> = [
    { id: 'all', label: 'All Safeguards' },
    { id: 'permissions', label: 'GitHub Permissions' },
    { id: 'quality', label: 'Code Quality' },
    { id: 'limits', label: 'Rate Limits' },
  ];

  return (
    <section
      id="safety"
      aria-labelledby="safety-heading"
      data-testid="landing-safety-comparison"
      className="relative bg-[#0B1120] text-slate-100 border-y border-white/10 overflow-hidden"
    >
      <DarkGridParallaxBackdrop />

      <div className="relative z-10 max-w-7xl mx-auto px-6 py-20 lg:py-24">
        <GsapScrollReveal>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Left Architectural Vault Showcase */}
            <div className="lg:col-span-4 space-y-5">
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-emerald-400">
                  Strict Read-Only Guarantee
                </p>
                <h2
                  id="safety-heading"
                  className="font-display text-3xl font-bold tracking-tight text-white [text-wrap:balance]"
                >
                  Advisory precision without auto-merge bot noise.
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Trayistats inspects pull requests and full repository trees with zero write
                  mutations. Your engineers stay 100% in charge of every commit, approval, and
                  merge.
                </p>
              </div>

              <div className="rounded-2xl overflow-hidden border border-white/10 aspect-[4/3] relative">
                <ArtSurface
                  visual="readonlyVault"
                  alt="Precision brushed titanium geometric shield inside optical glass on dark obsidian plinth"
                  parallax={10}
                  className="w-full h-full"
                />
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Server-enforced HTTP 403 write protection</span>
              </div>
            </div>

            {/* Right Interactive Comparison Matrix */}
            <div className="lg:col-span-8 space-y-5">
              <div
                role="tablist"
                aria-label="Filter safety comparisons"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/[0.06] border border-white/10 flex-wrap"
              >
                {filterTabs.map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`safety-filter-${tab.id}`}
                      onClick={() => setFilter(tab.id)}
                      className={`relative px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        active ? 'text-white' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="safety-filter-pill"
                          transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                          className="absolute inset-0 rounded-lg bg-blue-600"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <SpotlightCard
                tone="dark"
                className="rounded-2xl border border-white/10 bg-[#111A2E]"
              >
                <div className="hidden sm:grid sm:grid-cols-12 px-5 py-3 bg-[#152036] border-b border-white/10 text-xs font-semibold text-slate-300">
                  <div className="sm:col-span-3">Safeguard</div>
                  <div className="sm:col-span-5 text-emerald-300">Trayistats Code Reviewer</div>
                  <div className="sm:col-span-4 text-slate-400">Typical Auto-Merge Bots</div>
                </div>

                <AnimatePresence mode="popLayout" initial={false}>
                  {rows.map((row) => (
                    <motion.div
                      key={row.id}
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18, ease: MOTION_EASE_OUT }}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-4 px-5 py-4 border-b border-white/[0.08] last:border-b-0 text-xs"
                    >
                      <div className="sm:col-span-3 font-semibold text-white">
                        {row.dimension}
                      </div>
                      <div className="sm:col-span-5 flex items-start gap-2 text-slate-200 leading-relaxed">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{row.trayistats}</span>
                      </div>
                      <div className="sm:col-span-4 flex items-start gap-2 text-slate-400 leading-relaxed">
                        <X className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        <span>{row.autoBot}</span>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </SpotlightCard>
            </div>
          </div>
        </GsapScrollReveal>
      </div>
    </section>
  );
};
