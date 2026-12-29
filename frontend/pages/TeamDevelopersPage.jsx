import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  FileCode2,
  GitBranch,
  GitPullRequest,
  Layers,
  Loader2,
  Plus,
  Shield,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  buildDeterministicCoachingPlan,
  buildDeveloperMarkdownReport,
  buildDeveloperProfiles,
} from '../shared/developerAnalytics.js';
import { AnalyticsLoadingScene } from '../components/common/LoadingScenes.jsx';
import { PageVisualBanner } from '../components/common/VisualAssets.jsx';
import { EmptyState, SearchInput } from '../components/common/ui.jsx';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch } from '../services/http.js';
import { formatRelativeTime, scoreColorClasses } from '../utils/formatters.js';

const AVATAR_TONES = {
  blue: 'bg-primary/15 text-primary',
  rose: 'bg-error/15 text-error',
  amber: 'bg-warning/20 text-warning',
  teal: 'bg-accent/15 text-accent',
  slate: 'bg-base-300 text-base-content',
};

const TIER_STYLES = {
  Expert: 'badge-success badge-soft',
  Proficient: 'badge-primary badge-soft',
  Developing: 'badge-warning badge-soft',
  'Focus Area': 'badge-error badge-soft',
};

const PRIORITY_STYLES = {
  high: 'badge-error badge-soft',
  medium: 'badge-warning badge-soft',
  growth: 'badge-primary badge-soft',
};

export const TeamDevelopersPage = ({ initialSection = 'skills' }) => {
  const {
    teamMembers,
    auditLogs,
    pullRequests,
    findings,
    selectedDeveloperId,
    setSelectedDeveloperId,
    selectPrAndNavigate,
    workspaceHydrating,
    settings,
    currentRole,
    inviteTeamMember,
    updateTeamMemberRole,
    toggleTeamMemberStatus,
    pushToast,
  } = useApp();

  const [section, setSection] = useState(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Developer Skills & Coaching State
  const [devSearch, setDevSearch] = useState('');
  const [devTab, setDevTab] = useState('skills');
  const [expandedPrId, setExpandedPrId] = useState(null);
  const [coachingByDev, setCoachingByDev] = useState({});
  const [generatingCoaching, setGeneratingCoaching] = useState(false);

  // Team Members & Invite State
  const [memberSearch, setMemberSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('Developer');
  const [inviteError, setInviteError] = useState('');

  const isAdmin = currentRole === 'Admin';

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
    const q = devSearch.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.role.toLowerCase().includes(q) ||
        p.primaryLanguages.some((l) => l.toLowerCase().includes(q)),
    );
  }, [profiles, devSearch]);

  const activeProfile = useMemo(() => {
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

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return teamMembers.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (
        q &&
        !m.name.toLowerCase().includes(q) &&
        !m.email.toLowerCase().includes(q) &&
        !m.role.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [teamMembers, memberSearch, roleFilter]);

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

      const res = await apiFetch('/api/v1/developers/coaching', {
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

      const payload = (await res.json());

      if (res.ok && payload.ok && payload.data?.plan) {
        setCoachingByDev((prev) => ({
          ...prev,
          [activeProfile.id]: payload.data.plan,
        }));
        setSection('skills');
        setDevTab('coaching');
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
      setSection('skills');
      setDevTab('coaching');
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

  const handleInvite = async (e) => {
    e.preventDefault();
    if (!inviteName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) {
      setInviteError('Enter a valid full name and organization email address.');
      return;
    }
    setInviteError('');
    await inviteTeamMember({ name: inviteName, email: inviteEmail, role: inviteRole });
    setInviteName('');
    setInviteEmail('');
    setInviteRole('Developer');
    setInviteOpen(false);
  };

  if (workspaceHydrating && profiles.length === 0 && teamMembers.length === 0) {
    return <AnalyticsLoadingScene />;
  }

  return (
    <div className="space-y-6">
      <PageVisualBanner
        visual={section === 'skills' ? 'analyticsPrism' : 'integrationsBridge'}
        alt="Team management, RBAC governance, and developer language mastery"
        eyebrow="Engineering & Access"
        title="Team & Developers"
        description="Track per-developer language mastery & AI coaching alongside organization RBAC roles and activity logs."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {section === 'skills' && activeProfile && (
              <>
                <button
                  type="button"
                  onClick={handleExportReport}
                  className="btn btn-outline border-base-300 bg-base-100 btn-sm text-xs font-semibold gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Report
                </button>
                <button
                  type="button"
                  disabled={generatingCoaching}
                  onClick={() => void handleGenerateAiCoaching()}
                  className="btn btn-primary btn-sm text-xs font-semibold gap-1.5 whitespace-nowrap"
                >
                  {generatingCoaching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {generatingCoaching ? 'Generating Plan...' : 'AI Coaching Plan'}
                </button>
              </>
            )}
            <button
              type="button"
              disabled={!isAdmin}
              title={isAdmin ? 'Invite a new member' : 'Only Admins can invite team members'}
              onClick={() => setInviteOpen(true)}
              className="btn btn-outline border-base-300 bg-base-100 btn-sm text-xs font-semibold gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Invite Member
            </button>
          </div>
        }
      />

      {/* Unified Hub Section Tabs */}
      <div
        role="tablist"
        aria-label="Team and developers sections"
        className="tabs tabs-border border-b border-base-300 overflow-x-auto flex-nowrap"
      >
        <button
          type="button"
          role="tab"
          aria-selected={section === 'skills'}
          onClick={() => setSection('skills')}
          className={`tab font-semibold gap-2 whitespace-nowrap shrink-0 ${
            section === 'skills' ? 'tab-active text-primary' : 'text-base-content/65 hover:text-base-content'
          }`}
        >
          <Code2 className="w-4 h-4" />
          Skills &amp; AI Coaching ({profiles.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'members'}
          onClick={() => setSection('members')}
          className={`tab font-semibold gap-2 whitespace-nowrap shrink-0 ${
            section === 'members' ? 'tab-active text-primary' : 'text-base-content/65 hover:text-base-content'
          }`}
        >
          <Users className="w-4 h-4" />
          Members &amp; Roles ({teamMembers.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'activity'}
          onClick={() => setSection('activity')}
          className={`tab font-semibold gap-2 whitespace-nowrap shrink-0 ${
            section === 'activity' ? 'tab-active text-primary' : 'text-base-content/65 hover:text-base-content'
          }`}
        >
          <Activity className="w-4 h-4" />
          Activity &amp; Audit Log ({auditLogs.length})
        </button>
      </div>

      {/* Section 1: Developer Skills & Coaching */}
      {section === 'skills' && (
        profiles.length === 0 ? (
          <EmptyState
            title="No developer profiles yet"
            description="Connect a GitHub repository or analyze a pull request to start tracking per-developer efficiency, language mastery, and coaching insights."
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Developer Directory Sidebar */}
            <aside className="lg:col-span-4 xl:col-span-3 bg-base-100 border border-base-300 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-base-content/60">
                  Engineers ({filteredProfiles.length})
                </h2>
              </div>
              <SearchInput
                value={devSearch}
                onChange={setDevSearch}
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
                          ? 'bg-primary/10 border-primary/40 shadow-xs'
                          : 'bg-base-100 border-transparent hover:bg-base-200 hover:border-base-300'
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
                            <p className="text-sm font-semibold text-base-content truncate">
                              {dev.name}
                            </p>
                            <p className="text-[11px] text-base-content/60 truncate">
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
                              className="px-1.5 py-0.5 text-[10px] font-medium bg-base-200 text-base-content/75 rounded"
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
                <div className="bg-base-100 border border-base-300 rounded-xl p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <span
                        className={`w-12 h-12 rounded-full text-sm font-bold flex items-center justify-center shrink-0 ${AVATAR_TONES[activeProfile.avatarTone]}`}
                      >
                        {activeProfile.initials}
                      </span>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-lg font-bold text-base-content">{activeProfile.name}</h2>
                          <span className="px-2 py-0.5 text-xs font-medium bg-base-200 text-base-content/80 rounded-md">
                            {activeProfile.role}
                          </span>
                        </div>
                        <p className="text-xs text-base-content/60 mt-0.5">
                          {activeProfile.email} · Last active {formatRelativeTime(activeProfile.lastActiveAt)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-base-content/60">
                          Efficiency Score
                        </p>
                        <div className="flex items-center justify-end gap-1.5 mt-0.5">
                          <span className="text-2xl font-bold font-mono tabular-nums text-base-content">
                            {activeProfile.overallEfficiencyScore}
                          </span>
                          <span className="text-xs text-base-content/50">/100</span>
                        </div>
                      </div>
                      <div
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 ${
                          activeProfile.scoreTrendDelta >= 0
                            ? 'bg-success/10 text-success border-success/30'
                            : 'bg-warning/15 text-warning border-warning/30'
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
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 pt-4 border-t border-base-200">
                    <div className="bg-base-200/70 rounded-lg p-3 border border-base-300">
                      <p className="text-[11px] font-medium text-base-content/60">Avg PR Quality</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-base-content mt-0.5">
                        {activeProfile.avgQualityScore}/100
                      </p>
                      <p className="text-[11px] text-base-content/60 mt-0.5">
                        {activeProfile.vsTeamBenchmarkDelta >= 0 ? '+' : ''}
                        {activeProfile.vsTeamBenchmarkDelta} vs team avg
                      </p>
                    </div>
                    <div className="bg-base-200/70 rounded-lg p-3 border border-base-300">
                      <p className="text-[11px] font-medium text-base-content/60">Clean Pass Rate</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-base-content mt-0.5">
                        {activeProfile.cleanPassRatePct}%
                      </p>
                      <p className="text-[11px] text-base-content/60 mt-0.5">
                        {activeProfile.totalPrs} analyzed PR{activeProfile.totalPrs === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="bg-base-200/70 rounded-lg p-3 border border-base-300">
                      <p className="text-[11px] font-medium text-base-content/60">Resolution Rate</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-base-content mt-0.5">
                        {activeProfile.resolutionRatePct}%
                      </p>
                      <p className="text-[11px] text-base-content/60 mt-0.5">
                        {activeProfile.openFindingsCount} open ({activeProfile.criticalOrHighOpenCount} high/crit)
                      </p>
                    </div>
                    <div className="bg-base-200/70 rounded-lg p-3 border border-base-300">
                      <p className="text-[11px] font-medium text-base-content/60">Code Throughput</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-base-content mt-0.5">
                        +{activeProfile.totalAdditions} / -{activeProfile.totalDeletions}
                      </p>
                      <p className="text-[11px] text-base-content/60 mt-0.5">
                        {activeProfile.defectDensityPer100Lines} defects / 100 LoC
                      </p>
                    </div>
                  </div>
                </div>

                {/* Developer Detail Sub-Tabs */}
                <div className="flex items-center gap-6 border-b border-base-300 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setDevTab('skills')}
                    className={`pb-3 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      devTab === 'skills'
                        ? 'border-primary text-primary'
                        : 'border-transparent text-base-content/65 hover:text-base-content'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                    Language Mastery &amp; Skills ({activeProfile.languageProfiles.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDevTab('prs')}
                    className={`pb-3 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      devTab === 'prs'
                        ? 'border-primary text-primary'
                        : 'border-transparent text-base-content/65 hover:text-base-content'
                    }`}
                  >
                    <GitPullRequest className="w-4 h-4" />
                    PR Work &amp; Diff Ledger ({activeProfile.prWorkItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDevTab('coaching')}
                    className={`pb-3 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      devTab === 'coaching'
                        ? 'border-primary text-primary'
                        : 'border-transparent text-base-content/65 hover:text-base-content'
                    }`}
                  >
                    <Award className="w-4 h-4" />
                    Growth &amp; Coaching ({activeProfile.techImprovements.length})
                  </button>
                </div>

                {devTab === 'skills' && (
                  <div className="space-y-5">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {activeProfile.languageProfiles.length === 0 ? (
                        <div className="md:col-span-2 bg-base-100 border border-base-300 rounded-xl p-6 text-center text-sm text-base-content/60">
                          No language-level PR diff data recorded for {activeProfile.name} yet.
                        </div>
                      ) : (
                        activeProfile.languageProfiles.map((lp) => (
                          <div
                            key={lp.language}
                            className="bg-base-100 border border-base-300 rounded-xl p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h3 className="text-sm font-bold text-base-content">{lp.language}</h3>
                                <p className="text-xs text-base-content/60 mt-0.5">
                                  {lp.prsTouched} PR{lp.prsTouched === 1 ? '' : 's'} · {lp.filesTouched} file
                                  {lp.filesTouched === 1 ? '' : 's'} · +{lp.additions} / -{lp.deletions}
                                </p>
                              </div>
                              <span
                                className={`badge badge-sm font-semibold ${
                                  TIER_STYLES[lp.proficiencyTier] || TIER_STYLES.Proficient
                                }`}
                              >
                                {lp.proficiencyTier}
                              </span>
                            </div>

                            <div>
                              <div className="flex items-center justify-between text-xs mb-1">
                                <span className="text-base-content/70 font-medium">Efficiency</span>
                                <span className="font-mono font-bold text-base-content tabular-nums">
                                  {lp.efficiencyScore}/100
                                </span>
                              </div>
                              <progress
                                className={`progress w-full h-2 ${
                                  lp.efficiencyScore >= 85
                                    ? 'progress-success'
                                    : lp.efficiencyScore >= 70
                                      ? 'progress-primary'
                                      : 'progress-warning'
                                }`}
                                value={lp.efficiencyScore}
                                max={100}
                              />
                            </div>

                            <div className="text-xs space-y-1.5 pt-1">
                              {lp.strengths.slice(0, 2).map((s) => (
                                <p key={s} className="text-success flex items-start gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                  <span>{s}</span>
                                </p>
                              ))}
                              {lp.watchAreas.slice(0, 2).map((w) => (
                                <p
                                  key={w}
                                  className="text-warning bg-warning/10 border border-warning/25 rounded px-2 py-1"
                                >
                                  Watch area: {w}
                                </p>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {/* 6-Axis Skill Matrix */}
                    <div className="bg-base-100 border border-base-300 rounded-xl p-5 space-y-4">
                      <div>
                        <h3 className="text-sm font-bold text-base-content">
                          6-Axis Engineering Skill Matrix
                        </h3>
                        <p className="text-xs text-base-content/60">
                          Compared against organization benchmark thresholds
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {activeProfile.skillAxes.map((axis) => {
                          const delta = axis.score - axis.benchmarkScore;
                          return (
                            <div key={axis.key} className="space-y-1.5">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-base-content/80">{axis.label}</span>
                                <span className="font-mono tabular-nums text-base-content font-semibold">
                                  {axis.score}
                                  <span
                                    className={`ml-1.5 text-[11px] font-medium ${
                                      delta >= 0 ? 'text-success' : 'text-warning'
                                    }`}
                                  >
                                    ({delta >= 0 ? '+' : ''}
                                    {delta} vs {axis.benchmarkScore})
                                  </span>
                                </span>
                              </div>
                              <progress
                                className={`progress w-full h-2 ${
                                  axis.score >= axis.benchmarkScore ? 'progress-primary' : 'progress-warning'
                                }`}
                                value={axis.score}
                                max={100}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {devTab === 'prs' && (
                  <div className="space-y-3">
                    {activeProfile.prWorkItems.length === 0 ? (
                      <div className="bg-base-100 border border-base-300 rounded-xl p-8 text-center text-sm text-base-content/60">
                        No pull requests attributed to {activeProfile.name} yet.
                      </div>
                    ) : (
                      activeProfile.prWorkItems.map((pr) => {
                        const isExpanded = expandedPrId === pr.prId;
                        return (
                          <div
                            key={pr.prId}
                            className="bg-base-100 border border-base-300 rounded-xl overflow-hidden"
                          >
                            <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedPrId(isExpanded ? null : pr.prId)}
                                    className="text-base-content/60 hover:text-base-content"
                                    aria-label={`Toggle diff details for PR #${pr.prNumber}`}
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="w-4 h-4" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4" />
                                    )}
                                  </button>
                                  <span className="font-mono text-xs font-semibold text-primary">
                                    #{pr.prNumber}
                                  </span>
                                  <h3 className="text-sm font-bold text-base-content truncate">
                                    {pr.title}
                                  </h3>
                                </div>
                                <div className="flex items-center gap-2.5 text-xs text-base-content/60 mt-1 ml-6 flex-wrap">
                                  <span className="font-medium text-base-content/80">{pr.repoFullName}</span>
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
                                        ? 'text-success'
                                        : 'text-warning'
                                    }`}
                                  >
                                    {pr.scoreDeltaFromPrevPr >= 0 ? '+' : ''}
                                    {pr.scoreDeltaFromPrevPr}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => selectPrAndNavigate(pr.prId)}
                                  className="btn btn-soft btn-primary btn-xs gap-1"
                                >
                                  Inspect
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {isExpanded && (
                              <div className="border-t border-base-200 bg-base-200/50 p-4 space-y-3">
                                {pr.summary && (
                                  <p className="text-xs text-base-content/80 leading-relaxed">{pr.summary}</p>
                                )}
                                <div className="flex flex-wrap gap-1.5">
                                  {pr.languagesTouched.map((lang) => (
                                    <span
                                      key={lang}
                                      className="px-2 py-0.5 text-[11px] font-medium bg-base-100 border border-base-300 text-base-content/80 rounded"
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
                                        className="bg-base-100 border border-base-300 rounded-lg p-3"
                                      >
                                        <div className="flex items-center justify-between text-xs mb-1.5">
                                          <span className="font-mono font-semibold text-base-content inline-flex items-center gap-1.5">
                                            <FileCode2 className="w-3.5 h-3.5 text-base-content/55" />
                                            {fd.path}
                                          </span>
                                          <span className="font-mono text-[11px] text-base-content/60">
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

                {devTab === 'coaching' && (
                  <div className="space-y-5">
                    {activeCoachingPlan && (
                      <div className="bg-base-100 border border-base-300 rounded-xl p-5 space-y-4">
                        <div>
                          <h3 className="text-sm font-bold text-base-content">
                            Personalized Engineering Coaching Plan
                          </h3>
                          <p className="text-xs text-base-content/60 mt-0.5">
                            Model: {activeCoachingPlan.generatedByModel} · Updated{' '}
                            {formatRelativeTime(activeCoachingPlan.generatedAt)}
                          </p>
                        </div>
                        <p className="text-sm text-base-content/80 leading-relaxed">
                          {activeCoachingPlan.executiveSummary}
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="bg-success/10 border border-success/25 rounded-lg p-3.5 space-y-2">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-success">
                              Top Strengths
                            </h4>
                            <ul className="space-y-1.5 text-xs text-base-content/85">
                              {activeCoachingPlan.topStrengths.map((s) => (
                                <li key={s} className="flex items-start gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 text-success shrink-0" />
                                  <span>{s}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div className="bg-primary/10 border border-primary/25 rounded-lg p-3.5 space-y-2">
                            <h4 className="text-xs font-bold uppercase tracking-wide text-primary">
                              Weekly Practice Goals
                            </h4>
                            <ol className="space-y-1.5 text-xs text-base-content/85 list-decimal list-inside">
                              {activeCoachingPlan.weeklyPracticeGoals.map((goal) => (
                                <li key={goal}>{goal}</li>
                              ))}
                            </ol>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-3">
                      {activeProfile.techImprovements.map((imp) => (
                        <div
                          key={imp.id}
                          className="bg-base-100 border border-base-300 rounded-xl p-5 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 text-[11px] font-semibold bg-base-200 text-base-content/80 rounded">
                                {imp.technology}
                              </span>
                              <h4 className="text-sm font-bold text-base-content">{imp.title}</h4>
                            </div>
                            <span
                              className={`badge badge-sm font-semibold uppercase ${
                                PRIORITY_STYLES[imp.priority] || PRIORITY_STYLES.medium
                              }`}
                            >
                              {imp.priority}
                            </span>
                          </div>
                          <p className="text-xs text-base-content/80">{imp.observedPattern}</p>
                          <p className="text-xs text-base-content/70">
                            <strong className="text-base-content">Why it matters:</strong> {imp.whyImprove}
                          </p>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                            <div>
                              <p className="text-[11px] font-semibold text-error mb-1">
                                Current Pattern
                              </p>
                              <pre className="text-[11px] font-mono bg-error/10 border border-error/25 text-base-content p-2.5 rounded-lg overflow-x-auto">
                                {imp.currentPatternExample}
                              </pre>
                            </div>
                            <div>
                              <p className="text-[11px] font-semibold text-success mb-1">
                                Recommended Pattern
                              </p>
                              <pre className="text-[11px] font-mono bg-success/10 border border-success/25 text-base-content p-2.5 rounded-lg overflow-x-auto">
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
        )
      )}

      {/* Section 2: Members & RBAC Roles */}
      {section === 'members' && (
        <div className="space-y-4">
          {!isAdmin && (
            <div className="alert alert-warning alert-soft text-xs py-3">
              <Shield className="w-4 h-4 shrink-0" />
              <span>
                Viewing as <strong className="font-semibold">{currentRole}</strong>. Role management and invitations are restricted to Admins.
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <SearchInput
              value={memberSearch}
              onChange={setMemberSearch}
              placeholder="Search members by name, email, or role..."
              ariaLabel="Search team members"
              className="flex-1 max-w-md"
            />
            <select
              aria-label="Filter members by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="select select-bordered select-sm h-10 bg-base-100 text-sm"
            >
              <option value="all">All Roles</option>
              <option value="Admin">Admin</option>
              <option value="Tech Lead">Tech Lead</option>
              <option value="Reviewer">Reviewer</option>
              <option value="Developer">Developer</option>
            </select>
          </div>

          <div className="bg-base-100 border border-base-300 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table table-sm w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-base-300 bg-base-200/70 text-xs font-semibold text-base-content/70">
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4 text-right">PRs Reviewed</th>
                    <th className="py-3 px-4 text-right">Findings Raised</th>
                    <th className="py-3 px-4 text-center">Avg. Score</th>
                    <th className="py-3 px-4">Last Activity</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-base-200 text-sm">
                  {filteredMembers.map((m) => (
                    <tr
                      key={m.id}
                      className={`hover:bg-base-200/50 ${m.status === 'inactive' ? 'opacity-55' : ''}`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <span
                            className={`w-9 h-9 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${AVATAR_TONES[m.avatarTone]}`}
                          >
                            {m.initials}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-base-content truncate">{m.name}</p>
                            <p className="text-xs text-base-content/60 truncate">{m.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {isAdmin ? (
                          <select
                            aria-label={`Change role for ${m.name}`}
                            value={m.role}
                            onChange={(e) => void updateTeamMemberRole(m.id, e.target.value)}
                            className="select select-bordered select-xs bg-base-100 text-xs font-medium"
                          >
                            <option value="Admin">Admin</option>
                            <option value="Tech Lead">Tech Lead</option>
                            <option value="Reviewer">Reviewer</option>
                            <option value="Developer">Developer</option>
                          </select>
                        ) : (
                          <span className="text-xs font-medium text-base-content/80">{m.role}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-base-content tabular-nums">
                        {m.prsReviewed}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-base-content/75 tabular-nums">
                        {m.findingsRaised}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-md text-xs font-bold font-mono tabular-nums border ${scoreColorClasses(
                            m.avgScore || 85,
                          )}`}
                        >
                          {m.avgScore || '—'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-base-content/60 tabular-nums whitespace-nowrap">
                        {formatRelativeTime(m.lastActivity)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDeveloperId(m.id);
                              setSection('skills');
                            }}
                            className="btn btn-soft btn-primary btn-xs gap-1 whitespace-nowrap"
                          >
                            <Code2 className="w-3.5 h-3.5" />
                            Code Profile
                          </button>
                          <button
                            type="button"
                            disabled={!isAdmin}
                            onClick={() => void toggleTeamMemberStatus(m.id)}
                            className="btn btn-ghost btn-xs border border-base-300 bg-base-100 gap-1"
                          >
                            {m.status === 'active' ? (
                              <>
                                <UserX className="w-3.5 h-3.5 text-error" />
                                Deactivate
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5 text-success" />
                                Activate
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Activity & Audit Log */}
      {section === 'activity' && (
        <div className="bg-base-100 border border-base-300 rounded-xl divide-y divide-base-200 overflow-hidden">
          {auditLogs.map((log) => (
            <div key={log.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="badge badge-soft badge-primary badge-xs font-mono font-semibold">
                    {log.action}
                  </span>
                  <span className="text-sm font-semibold text-base-content">{log.actorName}</span>
                  <span className="text-xs text-base-content/60">({log.actorRole})</span>
                </div>
                <p className="text-xs text-base-content/70 mt-1">{log.details}</p>
              </div>
              <span className="text-xs text-base-content/50 tabular-nums whitespace-nowrap shrink-0">
                {formatRelativeTime(log.createdAt)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Invite Member Modal */}
      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-member-title"
        >
          <div className="bg-base-100 text-base-content border border-base-300 rounded-box max-w-md w-full p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 id="invite-member-title" className="text-base font-bold text-base-content">
                Invite Team Member
              </h2>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite dialog"
                className="btn btn-ghost btn-xs btn-square"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleInvite} className="space-y-4">
              <div>
                <label htmlFor="invite-name" className="block text-xs font-semibold text-base-content/80 mb-1">
                  Full Name
                </label>
                <input
                  id="invite-name"
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="e.g. Rohan Mehta"
                  className="input input-bordered input-sm h-10 w-full bg-base-100"
                />
              </div>
              <div>
                <label htmlFor="invite-email" className="block text-xs font-semibold text-base-content/80 mb-1">
                  Work Email
                </label>
                <input
                  id="invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="rohan@techplatform.io"
                  className="input input-bordered input-sm h-10 w-full bg-base-100"
                />
              </div>
              <div>
                <label htmlFor="invite-role" className="block text-xs font-semibold text-base-content/80 mb-1">
                  RBAC Role
                </label>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="select select-bordered select-sm h-10 w-full bg-base-100"
                >
                  <option value="Developer">Developer</option>
                  <option value="Reviewer">Reviewer</option>
                  <option value="Tech Lead">Tech Lead</option>
                  <option value="Admin">Admin</option>
                </select>
              </div>
              {inviteError && <p className="text-xs text-error">{inviteError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="btn btn-ghost btn-sm border border-base-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                >
                  Send Invitation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
