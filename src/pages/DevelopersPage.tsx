import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  GitBranch,
  GitPullRequest,
  Layers,
  Loader2,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  buildDeterministicCoachingPlan,
  buildDeveloperMarkdownReport,
  buildDeveloperProfiles,
} from '../../shared/developerAnalytics';
import type { DeveloperCoachingPlan, DeveloperProfile, TeamMember } from '../../shared/types';
import { AnalyticsLoadingScene } from '../components/LoadingScenes';
import { PageVisualBanner } from '../components/VisualAssets';
import { EmptyState, SearchInput } from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatRelativeTime, scoreColorClasses } from '../utils/formatters';

const AVATAR_TONES: Record<TeamMember['avatarTone'], string> = {
  blue: 'bg-blue-100 text-blue-700',
  rose: 'bg-red-100 text-red-700',
  amber: 'bg-amber-100 text-amber-800',
  teal: 'bg-teal-100 text-teal-800',
  slate: 'bg-slate-200 text-slate-800',
};

const TIER_STYLES: Record<string, string> = {
  Expert: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Proficient: 'bg-blue-50 text-blue-700 border-blue-200',
  Developing: 'bg-amber-50 text-amber-800 border-amber-200',
  'Focus Area': 'bg-red-50 text-red-700 border-red-200',
};

const PRIORITY_STYLES: Record<string, string> = {
  high: 'bg-red-50 text-red-700 border-red-200',
  medium: 'bg-amber-50 text-amber-800 border-amber-200',
  growth: 'bg-blue-50 text-blue-700 border-blue-200',
};

type DeveloperDetailTab = 'skills' | 'prs' | 'coaching';

export const DevelopersPage: React.FC = () => {
  const {
    teamMembers,
    pullRequests,
    findings,
    selectedDeveloperId,
    setSelectedDeveloperId,
    selectPrAndNavigate,
    workspaceHydrating,
    settings,
    pushToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<DeveloperDetailTab>('skills');
  const [expandedPrId, setExpandedPrId] = useState<string | null>(null);
  const [coachingByDev, setCoachingByDev] = useState<Record<string, DeveloperCoachingPlan>>({});
  const [generatingCoaching, setGeneratingCoaching] = useState(false);

  const profiles = useMemo(
    () =>
      buildDeveloperProfiles({
        teamMembers,
        pullRequests,
        findings,
      }),
    [teamMembers, pullRequests, findings],
  );

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.role.toLowerCase().includes(q) ||
        p.primaryLanguages.some((l) => l.toLowerCase().includes(q)),
    );
  }, [profiles, search]);

  const activeProfile: DeveloperProfile | null = useMemo(() => {
    if (profiles.length === 0) return null;
    if (selectedDeveloperId) {
      const exact = profiles.find(
        (p) =>
          p.id === selectedDeveloperId ||
          p.name.toLowerCase() === selectedDeveloperId.toLowerCase(),
      );
      if (exact) return exact;
    }
    return filteredProfiles[0] || profiles[0];
  }, [profiles, filteredProfiles, selectedDeveloperId]);

  useEffect(() => {
    if (activeProfile && activeProfile.id !== selectedDeveloperId) {
      setSelectedDeveloperId(activeProfile.id);
    }
  }, [activeProfile, selectedDeveloperId, setSelectedDeveloperId]);

  const activeCoachingPlan = useMemo(() => {
    if (!activeProfile) return null;
    return coachingByDev[activeProfile.id] || buildDeterministicCoachingPlan(activeProfile);
  }, [activeProfile, coachingByDev]);

  const handleGenerateAiCoaching = async () => {
    if (!activeProfile) return;
    setGeneratingCoaching(true);
    try {
      const recentFindings = activeProfile.prWorkItems
        .flatMap((pr) => pr.findings)
        .slice(0, 15)
        .map((f) => ({
          title: f.title,
          severity: f.severity,
          category: f.category,
          filePath: f.filePath,
        }));

      const res = await fetch('/api/v1/developers/coaching', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          developerName: activeProfile.name,
          overallEfficiencyScore: activeProfile.overallEfficiencyScore,
          avgQualityScore: activeProfile.avgQualityScore,
          cleanPassRatePct: activeProfile.cleanPassRatePct,
          totalPrs: activeProfile.totalPrs,
          languageProfiles: activeProfile.languageProfiles.slice(0, 10).map((l) => ({
            language: l.language,
            efficiencyScore: l.efficiencyScore,
            proficiencyTier: l.proficiencyTier,
            prsTouched: l.prsTouched,
            openFindingsCount: l.openFindingsCount,
            watchAreas: l.watchAreas.slice(0, 5),
          })),
          recentFindings,
          model: settings.defaultModel,
        }),
      });

      const payload = (await res.json()) as {
        ok?: boolean;
        data?: { plan?: DeveloperCoachingPlan };
        error?: string;
      };

      if (res.ok && payload.ok && payload.data?.plan) {
        setCoachingByDev((prev) => ({
          ...prev,
          [activeProfile.id]: payload.data!.plan!,
        }));
        setActiveTab('coaching');
        pushToast({
          type: 'success',
          title: 'Coaching Plan Updated',
          description: `Generated personalized growth plan for ${activeProfile.name}.`,
        });
      } else {
        throw new Error(payload.error || 'Could not generate AI coaching plan');
      }
    } catch {
      const fallback = buildDeterministicCoachingPlan(activeProfile);
      setCoachingByDev((prev) => ({ ...prev, [activeProfile.id]: fallback }));
      setActiveTab('coaching');
      pushToast({
        type: 'info',
        title: 'Deterministic Coaching Plan Ready',
        description: `Built engineering growth plan for ${activeProfile.name} from PR metrics.`,
      });
    } finally {
      setGeneratingCoaching(false);
    }
  };

  const handleExportReport = () => {
    if (!activeProfile) return;
    const markdown = buildDeveloperMarkdownReport(activeProfile, activeCoachingPlan);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeProfile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-engineering-report.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast({
      type: 'success',
      title: 'Report Exported',
      description: `Downloaded Markdown report for ${activeProfile.name}.`,
    });
  };

  if (workspaceHydrating && profiles.length === 0) {
    return <AnalyticsLoadingScene />;
  }

  return (
    <div className="space-y-6">
      <PageVisualBanner
        visual="analyticsPrism"
        alt="Developer intelligence and language mastery architectural visualization"
        eyebrow="Engineering Mastery"
        title="Developer Intelligence"
        description="Track per-developer code quality, language mastery (JS/TS, SQL, React), PR diff ledger, and tailored coaching"
        actions={
          activeProfile ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export Report
              </button>
              <button
                type="button"
                disabled={generatingCoaching}
                onClick={() => void handleGenerateAiCoaching()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60 whitespace-nowrap"
              >
                {generatingCoaching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {generatingCoaching ? 'Generating Plan...' : 'AI Coaching Plan'}
              </button>
            </div>
          ) : undefined
        }
      />

      {profiles.length === 0 ? (
        <EmptyState
          title="No developer profiles yet"
          description="Connect a GitHub repository or analyze a pull request to start tracking per-developer efficiency, language mastery, and coaching insights."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Developer Directory Sidebar */}
          <aside className="lg:col-span-4 xl:col-span-3 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Engineers ({filteredProfiles.length})
              </h2>
            </div>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search developer or stack..."
              ariaLabel="Search developers"
            />
            <div className="space-y-1.5 max-h-[560px] overflow-y-auto pr-1">
              {filteredProfiles.map((dev) => {
                const isSelected = activeProfile?.id === dev.id;
                return (
                  <button
                    key={dev.id}
                    type="button"
                    onClick={() => setSelectedDeveloperId(dev.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 border-blue-300 shadow-xs'
                        : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${AVATAR_TONES[dev.avatarTone]}`}
                        >
                          {dev.initials}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {dev.name}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {dev.role} · {dev.totalPrs} PR{dev.totalPrs === 1 ? '' : 's'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums border shrink-0 ${scoreColorClasses(
                          dev.overallEfficiencyScore || 80,
                        )}`}
                      >
                        {dev.overallEfficiencyScore || '—'}
                      </span>
                    </div>
                    {dev.primaryLanguages.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {dev.languageProfiles.slice(0, 3).map((lp) => (
                          <span
                            key={lp.language}
                            className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 rounded"
                          >
                            {lp.shortLabel}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Active Developer Detail Workspace */}
          {activeProfile && (
            <div className="lg:col-span-8 xl:col-span-9 space-y-5 min-w-0">
              {/* Developer Hero Summary Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <span
                      className={`w-12 h-12 rounded-full text-sm font-bold flex items-center justify-center shrink-0 ${AVATAR_TONES[activeProfile.avatarTone]}`}
                    >
                      {activeProfile.initials}
                    </span>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg font-bold text-slate-900">{activeProfile.name}</h2>
                        <span className="px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-md">
                          {activeProfile.role}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {activeProfile.email} · Last active {formatRelativeTime(activeProfile.lastActiveAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                        Efficiency Score
                      </p>
                      <div className="flex items-center justify-end gap-1.5 mt-0.5">
                        <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                          {activeProfile.overallEfficiencyScore}
                        </span>
                        <span className="text-xs text-slate-400">/100</span>
                      </div>
                    </div>
                    <div
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 ${
                        activeProfile.scoreTrendDelta >= 0
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {activeProfile.scoreTrendDelta >= 0 ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5" />
                      )}
                      {activeProfile.scoreTrendDelta >= 0 ? '+' : ''}
                      {activeProfile.scoreTrendDelta} pts
                    </div>
                  </div>
                </div>

                {/* KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-4 border-t border-slate-100">
                  <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                    <p className="text-[11px] font-medium text-slate-500">Avg PR Quality</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {activeProfile.avgQualityScore}/100
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {activeProfile.vsTeamBenchmarkDelta >= 0 ? '+' : ''}
                      {activeProfile.vsTeamBenchmarkDelta} vs team avg
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                    <p className="text-[11px] font-medium text-slate-500">Clean Pass Rate</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {activeProfile.cleanPassRatePct}%
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {activeProfile.totalPrs} analyzed PR{activeProfile.totalPrs === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                    <p className="text-[11px] font-medium text-slate-500">Resolution Rate</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      {activeProfile.resolutionRatePct}%
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {activeProfile.openFindingsCount} open ({activeProfile.criticalOrHighOpenCount} high/crit)
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                    <p className="text-[11px] font-medium text-slate-500">Code Throughput</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                      +{activeProfile.totalAdditions} / -{activeProfile.totalDeletions}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {activeProfile.defectDensityPer100Lines} defects / 100 LoC
                    </p>
                  </div>
                </div>
              </div>

              {/* Detail Tabs */}
              <div className="flex items-center gap-6 border-b border-slate-200">
                <button
                  type="button"
                  onClick={() => setActiveTab('skills')}
                  className={`pb-3 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                    activeTab === 'skills'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                  Language Mastery & Skills ({activeProfile.languageProfiles.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('prs')}
                  className={`pb-3 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                    activeTab === 'prs'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <GitPullRequest className="w-4 h-4" />
                  PR Work & Diff Ledger ({activeProfile.prWorkItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('coaching')}
                  className={`pb-3 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                    activeTab === 'coaching'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Award className="w-4 h-4" />
                  Growth & Coaching ({activeProfile.techImprovements.length})
                </button>
              </div>

              {/* Tab 1: Language Mastery & 6-Axis Skill Matrix */}
              {activeTab === 'skills' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {activeProfile.languageProfiles.length === 0 ? (
                      <div className="md:col-span-2 bg-white border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-500">
                        No language-level PR diff data recorded for {activeProfile.name} yet.
                      </div>
                    ) : (
                      activeProfile.languageProfiles.map((lp) => (
                        <div
                          key={lp.language}
                          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">{lp.language}</h3>
                              <p className="text-xs text-slate-500 mt-0.5">
                                {lp.prsTouched} PR{lp.prsTouched === 1 ? '' : 's'} · {lp.filesTouched} file
                                {lp.filesTouched === 1 ? '' : 's'} · +{lp.additions} / -{lp.deletions}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                                TIER_STYLES[lp.proficiencyTier] || TIER_STYLES.Proficient
                              }`}
                            >
                              {lp.proficiencyTier}
                            </span>
                          </div>

                          <div>
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="text-slate-600 font-medium">Efficiency</span>
                              <span className="font-mono font-bold text-slate-900 tabular-nums">
                                {lp.efficiencyScore}/100
                              </span>
                            </div>
                            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  lp.efficiencyScore >= 85
                                    ? 'bg-emerald-500'
                                    : lp.efficiencyScore >= 70
                                      ? 'bg-blue-600'
                                      : 'bg-amber-500'
                                }`}
                                style={{ width: `${lp.efficiencyScore}%` }}
                              />
                            </div>
                          </div>

                          <div className="text-xs space-y-1.5 pt-1">
                            {lp.strengths.slice(0, 2).map((s) => (
                              <p key={s} className="text-emerald-700 flex items-start gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                <span>{s}</span>
                              </p>
                            ))}
                            {lp.watchAreas.slice(0, 2).map((w) => (
                              <p key={w} className="text-amber-800 bg-amber-50 border border-amber-100 rounded px-2 py-1">
                                Watch area: {w}
                              </p>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* 6-Axis Skill Matrix */}
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          6-Axis Engineering Skill Matrix
                        </h3>
                        <p className="text-xs text-slate-500">
                          Compared against organization benchmark thresholds
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {activeProfile.skillAxes.map((axis) => {
                        const delta = axis.score - axis.benchmarkScore;
                        return (
                          <div key={axis.key} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-700">{axis.label}</span>
                              <span className="font-mono tabular-nums text-slate-900 font-semibold">
                                {axis.score}
                                <span
                                  className={`ml-1.5 text-[11px] font-medium ${
                                    delta >= 0 ? 'text-emerald-600' : 'text-amber-700'
                                  }`}
                                >
                                  ({delta >= 0 ? '+' : ''}
                                  {delta} vs {axis.benchmarkScore})
                                </span>
                              </span>
                            </div>
                            <div className="relative h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  axis.score >= axis.benchmarkScore ? 'bg-blue-600' : 'bg-amber-500'
                                }`}
                                style={{ width: `${axis.score}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: PR Work & Diff Ledger */}
              {activeTab === 'prs' && (
                <div className="space-y-3">
                  {activeProfile.prWorkItems.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                      No pull requests attributed to {activeProfile.name} yet.
                    </div>
                  ) : (
                    activeProfile.prWorkItems.map((pr) => {
                      const isExpanded = expandedPrId === pr.prId;
                      return (
                        <div
                          key={pr.prId}
                          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                        >
                          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => setExpandedPrId(isExpanded ? null : pr.prId)}
                                  className="text-slate-500 hover:text-slate-900"
                                  aria-label={`Toggle diff details for PR #${pr.prNumber}`}
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-4 h-4" />
                                  ) : (
                                    <ChevronRight className="w-4 h-4" />
                                  )}
                                </button>
                                <span className="font-mono text-xs font-semibold text-blue-700">
                                  #{pr.prNumber}
                                </span>
                                <h3 className="text-sm font-bold text-slate-900 truncate">
                                  {pr.title}
                                </h3>
                              </div>
                              <div className="flex items-center gap-2.5 text-xs text-slate-500 mt-1 ml-6 flex-wrap">
                                <span className="font-medium text-slate-700">{pr.repoFullName}</span>
                                <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                                  <GitBranch className="w-3 h-3" />
                                  {pr.sourceBranch} → {pr.targetBranch}
                                </span>
                                <span>
                                  +{pr.additions} / -{pr.deletions} ({pr.filesChanged} files)
                                </span>
                                <span>{formatRelativeTime(pr.createdAt)}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-6 sm:ml-0">
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums border ${scoreColorClasses(
                                  pr.qualityScore,
                                )}`}
                              >
                                {pr.qualityScore}/100
                              </span>
                              {pr.scoreDeltaFromPrevPr !== null && (
                                <span
                                  className={`text-xs font-mono font-semibold ${
                                    pr.scoreDeltaFromPrevPr >= 0
                                      ? 'text-emerald-600'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {pr.scoreDeltaFromPrevPr >= 0 ? '+' : ''}
                                  {pr.scoreDeltaFromPrevPr}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => selectPrAndNavigate(pr.prId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md"
                              >
                                Inspect
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="border-t border-slate-100 bg-slate-50/60 p-4 space-y-3">
                              {pr.summary && (
                                <p className="text-xs text-slate-700 leading-relaxed">{pr.summary}</p>
                              )}
                              <div className="flex flex-wrap gap-1.5">
                                {pr.languagesTouched.map((lang) => (
                                  <span
                                    key={lang}
                                    className="px-2 py-0.5 text-[11px] font-medium bg-white border border-slate-200 text-slate-700 rounded"
                                  >
                                    {lang}
                                  </span>
                                ))}
                              </div>
                              {pr.fileDiffs.length > 0 && (
                                <div className="space-y-2">
                                  {pr.fileDiffs.slice(0, 5).map((fd) => (
                                    <div
                                      key={fd.path}
                                      className="bg-white border border-slate-200 rounded-lg p-3"
                                    >
                                      <div className="flex items-center justify-between text-xs mb-1.5">
                                        <span className="font-mono font-semibold text-slate-800 inline-flex items-center gap-1.5">
                                          <FileCode2 className="w-3.5 h-3.5 text-slate-500" />
                                          {fd.path}
                                        </span>
                                        <span className="font-mono text-[11px] text-slate-500">
                                          +{fd.additions} / -{fd.deletions}
                                        </span>
                                      </div>
                                      {fd.patch && (
                                        <pre className="text-[11px] font-mono bg-slate-900 text-slate-100 p-2.5 rounded overflow-x-auto max-h-40">
                                          {fd.patch.slice(0, 1200)}
                                        </pre>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* Tab 3: Technical Improvements & Coaching Plan */}
              {activeTab === 'coaching' && (
                <div className="space-y-5">
                  {activeCoachingPlan && (
                    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">
                            Personalized Engineering Coaching Plan
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Model: {activeCoachingPlan.generatedByModel} · Updated{' '}
                            {formatRelativeTime(activeCoachingPlan.generatedAt)}
                          </p>
                        </div>
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {activeCoachingPlan.executiveSummary}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-emerald-50/60 border border-emerald-200 rounded-lg p-3.5 space-y-2">
                          <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                            Top Strengths
                          </h4>
                          <ul className="space-y-1.5 text-xs text-emerald-950">
                            {activeCoachingPlan.topStrengths.map((s) => (
                              <li key={s} className="flex items-start gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" />
                                <span>{s}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="bg-blue-50/60 border border-blue-200 rounded-lg p-3.5 space-y-2">
                          <h4 className="text-xs font-bold uppercase tracking-wide text-blue-800">
                            Weekly Practice Goals
                          </h4>
                          <ol className="space-y-1.5 text-xs text-blue-950 list-decimal list-inside">
                            {activeCoachingPlan.weeklyPracticeGoals.map((goal) => (
                              <li key={goal}>{goal}</li>
                            ))}
                          </ol>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Concrete Before/After Tech Improvements */}
                  <div className="space-y-3">
                    {activeProfile.techImprovements.map((imp) => (
                      <div
                        key={imp.id}
                        className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded">
                              {imp.technology}
                            </span>
                            <h4 className="text-sm font-bold text-slate-900">{imp.title}</h4>
                          </div>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-semibold uppercase rounded border ${
                              PRIORITY_STYLES[imp.priority] || PRIORITY_STYLES.medium
                            }`}
                          >
                            {imp.priority}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700">{imp.observedPattern}</p>
                        <p className="text-xs text-slate-600">
                          <strong className="text-slate-800">Why it matters:</strong> {imp.whyImprove}
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                          <div>
                            <p className="text-[11px] font-semibold text-red-700 mb-1">
                              Current Pattern
                            </p>
                            <pre className="text-[11px] font-mono bg-red-50/70 border border-red-200 text-red-950 p-2.5 rounded-lg overflow-x-auto">
                              {imp.currentPatternExample}
                            </pre>
                          </div>
                          <div>
                            <p className="text-[11px] font-semibold text-emerald-700 mb-1">
                              Recommended Pattern
                            </p>
                            <pre className="text-[11px] font-mono bg-emerald-50/70 border border-emerald-200 text-emerald-950 p-2.5 rounded-lg overflow-x-auto">
                              {imp.recommendedPatternExample}
                            </pre>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
