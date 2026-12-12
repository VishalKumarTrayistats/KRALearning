import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  BookMarked,
  CheckCircle2,
  FileText,
  FolderGit2,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { computeAiAccuracyMetrics, detectAutoRuleSuggestions } from '../../shared/reviewAccuracy';
import type {
  FindingCategory,
  LearnedRuleScope,
  OrganizationSettings,
  RecommendationDecisionStatus,
} from '../../shared/types';
import { motion } from 'motion/react';
import { InlineSyncNotice, SettingsLoadingScene } from '../components/LoadingScenes';
import { PageVisualBanner } from '../components/VisualAssets';
import { SeverityBadge } from '../components/ui';
import { useApp } from '../context/AppContext';
import { formatRelativeTime } from '../utils/formatters';
import { safeReadJson } from '../utils/http';
import { MOTION_EASE_OUT } from '../utils/motionHelpers';

type SettingsTab = 'general' | 'rules' | 'ai_model' | 'notifications' | 'security';

const ToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, description, checked, disabled, onChange }) => (
  <div className="flex items-center justify-between gap-4 py-3.5 border-b border-slate-100 last:border-b-0">
    <div>
      <p className="text-sm font-medium text-slate-900">{label}</p>
      {description && <p className="text-xs text-slate-500 mt-0.5">{description}</p>}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full transition-colors relative shrink-0 disabled:opacity-40 ${
        checked ? 'bg-blue-600' : 'bg-slate-200'
      }`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-white shadow transform transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
    </button>
  </div>
);

export const SettingsPage: React.FC = () => {
  const {
    settings,
    currentRole,
    aiHealth,
    repositories,
    findings,
    learnedRules,
    addLearnedRule,
    updateLearnedRule,
    deleteLearnedRule,
    recommendationDecisions,
    updateRecommendationDecisionStatus,
    deleteRecommendationDecision,
    quotaStatus,
    refreshAiHealth,
    saveSettings,
    resetSettings,
    pushToast,
    workspaceHydrating,
    cancelQueuedJob,
  } = useApp();

  const accuracyMetrics = computeAiAccuracyMetrics(findings);
  const autoSuggestions = detectAutoRuleSuggestions(findings, learnedRules);

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [draft, setDraft] = useState<OrganizationSettings>(settings);
  const [testingAi, setTestingAi] = useState(false);
  const [testingSlack, setTestingSlack] = useState(false);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueSnapshot, setQueueSnapshot] = useState<{
    metrics: {
      queuedCount: number;
      activeWorkers: number;
      maxConcurrency: number;
      maxQueueDepth: number;
      processedCount: number;
      failedCount: number;
      supersededCount: number;
      avgProcessingMs: number;
    };
    githubQuota: {
      synced?: boolean;
      source?: 'github_rate_limit_api' | 'github_response_headers' | 'unsynced';
      syncedAt?: string | null;
      limit: number | null;
      remaining: number | null;
      used?: number | null;
      resetAt?: string | null;
      pointsUsedLastMinute: number;
      maxPointsPerMinute: number;
      etagHits304: number;
      cacheHits: number;
      singleFlightCoalesced: number;
    };
    geminiPacer: {
      activeRequests: number;
      maxConcurrent: number;
      requestsLastMinute: number;
      actualTokensLastMinute?: number;
      totalRequestsObserved?: number;
      totalPromptTokensObserved?: number;
      totalOutputTokensObserved?: number;
      rateLimited?: boolean;
      cooldownUntil?: string | null;
      lastRateLimitError?: string | null;
      remainingRpm?: number;
      maxRpm: number;
      estimatedTokensLastMinute?: number;
      remainingTpm?: number;
      maxTpm?: number;
      reviewCacheHits: number;
      reviewCacheHitRatePct: number;
    };
    jobs: Array<{
      id: string;
      repository: string;
      prNumber: number;
      prTitle: string;
      priority: string;
      status: string;
      stage: string;
      durationMs?: number;
      cacheHit?: boolean;
      createdAt: string;
    }>;
  } | null>(null);

  // Add Learned Rule Form State
  const [newRuleTitle, setNewRuleTitle] = useState('');
  const [newRuleInstruction, setNewRuleInstruction] = useState('');
  const [newRuleScope, setNewRuleScope] = useState<LearnedRuleScope>('global');
  const [newRuleRepo, setNewRuleRepo] = useState('');
  const [newRuleCategory, setNewRuleCategory] = useState<FindingCategory>('architecture');
  const [decisionFilter, setDecisionFilter] = useState<'all' | RecommendationDecisionStatus>('all');

  const [loadingAudit, setLoadingAudit] = useState(false);
  const [stabilityAudit, setStabilityAudit] = useState<{
    auditedAt: string;
    overallStatus: 'verified_healthy' | 'attention_needed';
    durationMs: number;
    checksPassed: number;
    checksTotal: number;
    improvements: Array<{
      id: string;
      problem: string;
      before: string;
      after: string;
      improvementDelta: string;
      verified: boolean;
    }>;
    liveTelemetry: {
      durability: {
        storageBackend: string;
        mssqlMigrationReady: boolean;
        maxReposCap: number;
        maxDecisionsPerRepoCap: number;
        trackedCapsuleRepos: number;
        trackedLedgerRepos: number;
        totalDecisionsStored: number;
        scheduledScansCount: number;
        evictedRepoCount: number;
        flushCount: number;
      };
    };
    scaleCeilings: {
      maxReposInMemoryLru: number;
      maxDecisionsPerRepo: number;
      maxReviewCacheEntries: number;
      maxGitHubEtagCacheEntries: number;
      maxGitHubOAuthScopes: number;
      maxQueueDepth: number;
      maxConcurrentAiWorkers: number;
      githubPointsPerMinCap: number;
      geminiLocalRpmCap: number;
      geminiLocalTpmCap: number;
    };
    scaleRoadmap: Array<{
      tier: string;
      singleNodeCapacity: string;
      primaryBottleneck: string;
      recommendedUpgrade: string;
    }>;
  } | null>(null);

  const fetchStabilityAudit = async () => {
    setLoadingAudit(true);
    try {
      const res = await fetch('/api/v1/system/stability-audit', { credentials: 'include' });
      const json = await safeReadJson<any>(res);
      if (res.ok && json.ok && json.data) {
        setStabilityAudit(json.data);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingAudit(false);
    }
  };

  const fetchQueueSnapshot = async (forceQuotaSync = false) => {
    setLoadingQueue(true);
    try {
      if (forceQuotaSync) {
        await refreshAiHealth(true);
      }
      const res = await fetch(`/api/v1/jobs?limit=10${forceQuotaSync ? '&sync=true' : ''}`, {
        credentials: 'include',
      });
      const json = await safeReadJson<any>(res);
      if (res.ok && json.ok && json.data) {
        setQueueSnapshot(json.data);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingQueue(false);
    }
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (activeTab === 'ai_model') {
      void fetchQueueSnapshot(true);
      void fetchStabilityAudit();
    }
  }, [activeTab]);

  const canEdit = currentRole === 'Admin' || currentRole === 'Tech Lead';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.organizationName.trim()) {
      pushToast({ type: 'error', title: 'Validation error', description: 'Organization name cannot be empty.' });
      return;
    }
    await saveSettings(draft);
  };

  const handleTestAiProvider = async () => {
    setTestingAi(true);
    try {
      const res = await fetch('/api/v1/admin/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: draft.defaultModel }),
      });
      const json = await safeReadJson<any>(res);
      await refreshAiHealth();
      pushToast({
        type: json.ok ? 'success' : 'error',
        title: json.ok ? 'Gemini Provider Verified' : 'Gemini Provider Check Failed',
        description: json.data?.message || json.error || 'Check server environment secret.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Provider check error',
        description: err instanceof Error ? err.message : 'Unable to reach API server.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleTestSlackAlert = async () => {
    const url = draft.slackWebhookUrl.trim();
    if (!url) {
      pushToast({
        type: 'warning',
        title: 'Webhook URL Required',
        description: 'Enter an HTTPS Slack or alert webhook URL first.',
      });
      return;
    }
    setTestingSlack(true);
    try {
      const res = await fetch('/api/v1/alerts/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: url,
          title: 'Test Alert Connection',
          repoName: draft.organizationName || 'Workspace',
          qualityScore: 94,
          criticalCount: 0,
          highCount: 0,
          summary: 'AI Code Reviewer alert webhook is connected and ready to report high/critical findings.',
        }),
      });
      const json = await safeReadJson<any>(res);
      pushToast({
        type: json.ok ? 'success' : 'error',
        title: json.ok ? 'Test Alert Delivered' : 'Alert Delivery Failed',
        description: json.data?.message || json.error || 'Check your webhook URL and try again.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Alert Test Error',
        description: err instanceof Error ? err.message : 'Unable to reach server.',
      });
    } finally {
      setTestingSlack(false);
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: 'General' },
    {
      id: 'rules',
      label:
        learnedRules.length + recommendationDecisions.length > 0
          ? `Review Rules & AI Memory (${learnedRules.length + recommendationDecisions.length})`
          : 'Review Rules & AI Memory',
    },
    { id: 'ai_model', label: 'AI Model & Provider Health' },
    { id: 'notifications', label: 'Notifications' },
    { id: 'security', label: 'Security & RBAC' },
  ];

  if (workspaceHydrating && !settings.organizationName) {
    return <SettingsLoadingScene />;
  }

  return (
    <div className="space-y-6">
      <PageVisualBanner
        visual="integrationsBridge"
        alt="Workspace policy and AI review configuration bridge illustration"
        eyebrow="Workspace Policy"
        title="Settings"
        description="Configure AI review rules, quality checks, model settings, and organization preferences"
      />

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="flex items-center gap-6 border-b border-slate-200 overflow-x-auto"
      >
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`relative pb-3 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'text-blue-600'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
              {active && (
                <motion.span
                  layoutId="settings-active-tab"
                  transition={{ duration: 0.22, ease: MOTION_EASE_OUT }}
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 rounded-full"
                />
              )}
            </button>
          );
        })}
      </div>

      <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
        {activeTab === 'general' && (
          <div className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <h2 className="text-base font-bold text-slate-900">Project Settings</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="org-name-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Organization Name
                  </label>
                  <input
                    id="org-name-input"
                    type="text"
                    disabled={!canEdit}
                    value={draft.organizationName}
                    onChange={(e) => setDraft({ ...draft, organizationName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label htmlFor="default-lang-select" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Default Language
                  </label>
                  <select
                    id="default-lang-select"
                    disabled={!canEdit}
                    value={draft.defaultLanguage}
                    onChange={(e) => setDraft({ ...draft, defaultLanguage: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                  >
                    <option>JavaScript / TypeScript</option>
                    <option>Node.js / Express</option>
                    <option>Python</option>
                    <option>Go</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="threshold-slider" className="text-xs font-semibold text-slate-700">
                    Quality Score Threshold
                  </label>
                  <span className="px-2.5 py-1 text-xs font-bold font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-900">
                    {draft.qualityScoreThreshold}
                  </span>
                </div>
                <input
                  id="threshold-slider"
                  type="range"
                  min={50}
                  max={98}
                  disabled={!canEdit}
                  value={draft.qualityScoreThreshold}
                  onChange={(e) =>
                    setDraft({ ...draft, qualityScoreThreshold: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600"
                />
                <p className="text-xs text-slate-500 mt-1">
                  Pull requests scoring below {draft.qualityScoreThreshold}/100 are highlighted for closer human inspection.
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-bold text-slate-900 mb-2">Review Preferences</h2>
              <ToggleRow
                label="Auto review new pull requests"
                description="Queue static analysis and Gemini audit automatically when GitHub webhooks arrive."
                checked={draft.autoReview}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, autoReview: v })}
              />
              <ToggleRow
                label="Anchor suggestions to file & line"
                description="Pin every finding and suggested code fix to its exact file path and line number in the review report."
                checked={draft.inlineComments}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, inlineComments: v })}
              />
              <ToggleRow
                label="Include improvement suggestions"
                description="Generate diff-formatted suggested code fixes alongside each finding."
                checked={draft.includeSuggestions}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, includeSuggestions: v })}
              />
              <ToggleRow
                label="Flag high-severity issues in readiness assessment"
                description="Mark the advisory readiness indicator as Suggestions Pending whenever unresolved Critical or High issues exist."
                checked={draft.failOnHighSeverity}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, failOnHighSeverity: v })}
              />
              <ToggleRow
                label="Two-pass AI self-verification"
                description="Run a second verification pass to double-check every AI finding against the diff and drop false positives."
                checked={draft.enableTwoPassVerification !== false}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, enableTwoPassVerification: v })}
              />
              <ToggleRow
                label="Generate copy-ready patch suggestions"
                description="Format suggested code fixes as copyable patch diffs for developers to review and apply in their own branch (read-only; never commits to GitHub)."
                checked={draft.useGitHubCommitSuggestions !== false}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, useGitHubCommitSuggestions: v })}
              />
              <div className="pt-4 mt-1 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="confidence-slider" className="text-xs font-semibold text-slate-700">
                    Minimum AI Confidence Threshold
                  </label>
                  <span className="px-2.5 py-1 text-xs font-bold font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-900">
                    {Math.round((draft.minConfidenceThreshold ?? 0.65) * 100)}%
                  </span>
                </div>
                <input
                  id="confidence-slider"
                  type="range"
                  min={40}
                  max={95}
                  step={5}
                  disabled={!canEdit}
                  value={Math.round((draft.minConfidenceThreshold ?? 0.65) * 100)}
                  onChange={(e) =>
                    setDraft({ ...draft, minConfidenceThreshold: Number(e.target.value) / 100 })
                  }
                  className="w-full accent-blue-600"
                />
                <p className="text-xs text-slate-500 mt-1">
                  AI findings scoring below {Math.round((draft.minConfidenceThreshold ?? 0.65) * 100)}% confidence are automatically filtered to keep review noise low (critical static security rules always remain active).
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'rules' && (
          <div className="space-y-5">
            {/* AI Accuracy & Precision Telemetry */}
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-bold text-slate-900">AI Review Precision &amp; Signal Quality</h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {accuracyMetrics.totalFindings} total findings tracked
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Signal Rate</span>
                  <span className="text-lg font-bold font-mono text-emerald-700 tabular-nums mt-0.5 block">
                    {accuracyMetrics.totalFindings > 0 ? `${accuracyMetrics.signalRatePct}%` : '—'}
                  </span>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">False-Positive Rate</span>
                  <span className="text-lg font-bold font-mono text-slate-900 tabular-nums mt-0.5 block">
                    {accuracyMetrics.totalFindings > 0 ? `${accuracyMetrics.falsePositiveRatePct}%` : '—'}
                  </span>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Pass-2 Verified</span>
                  <span className="text-lg font-bold font-mono text-blue-700 tabular-nums mt-0.5 block">
                    {accuracyMetrics.verifiedSecondPassCount}
                  </span>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Avg Confidence</span>
                  <span className="text-lg font-bold font-mono text-slate-900 tabular-nums mt-0.5 block">
                    {accuracyMetrics.totalFindings > 0 ? `${accuracyMetrics.avgConfidencePct}%` : '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Auto-Suggested Team Rules learned from repeated dismissals */}
            {autoSuggestions.length > 0 && (
              <div className="bg-white border border-blue-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-blue-600" />
                      Auto-Suggested Rules from Team Dismissals ({autoSuggestions.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      These finding patterns were marked false positive 2+ times. Save them to AI Memory to suppress noise automatically.
                    </p>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {autoSuggestions.map((sug) => (
                    <div key={sug.key} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-900">{sug.title}</span>
                          <span className="text-[11px] font-mono text-amber-700 tabular-nums">
                            Dismissed {sug.dismissalCount}x
                          </span>
                          {sug.repoFullName && (
                            <span className="text-[11px] font-mono text-slate-500">· {sug.repoFullName}</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600">{sug.instruction}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {sug.repoFullName && (
                          <button
                            type="button"
                            onClick={() =>
                              addLearnedRule({
                                title: sug.title,
                                instruction: sug.instruction,
                                scope: 'repo',
                                repoFullName: sug.repoFullName,
                                category: sug.category,
                                sourceFindingTitle: sug.sampleFindingTitle,
                              })
                            }
                            className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap"
                          >
                            Save Repo Rule
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            addLearnedRule({
                              title: sug.title,
                              instruction: sug.instruction,
                              scope: 'global',
                              category: sug.category,
                              sourceFindingTitle: sug.sampleFindingTitle,
                            })
                          }
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap"
                        >
                          Save Global Rule
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Adaptive AI Memory — Learned Rules trained from your coding approach */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <BookMarked className="w-4 h-4 text-blue-600" />
                    AI Memory — Learned Coding Approach Rules ({learnedRules.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Rules taught via AI Review Coach chat or added manually below. Active matching rules automatically guide future Gemini reviews.
                  </p>
                </div>
              </div>

              {/* Add new learned rule manually */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                <p className="text-xs font-semibold text-slate-800">Teach New Rule</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    aria-label="New learned rule title"
                    value={newRuleTitle}
                    onChange={(e) => setNewRuleTitle(e.target.value)}
                    placeholder="Short title (e.g., Allow internal dbWrapper.exec)"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Learned rule scope"
                      value={newRuleScope}
                      onChange={(e) => setNewRuleScope(e.target.value as LearnedRuleScope)}
                      className="flex-1 px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="global">All Repositories (Global)</option>
                      <option value="repo">Specific Repository</option>
                    </select>
                    <select
                      aria-label="Learned rule category"
                      value={newRuleCategory}
                      onChange={(e) => setNewRuleCategory(e.target.value as FindingCategory)}
                      className="px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg capitalize"
                    >
                      <option value="architecture">Architecture</option>
                      <option value="reliability">Reliability</option>
                      <option value="scalability">Scalability</option>
                      <option value="security">Security</option>
                      <option value="correctness">Correctness</option>
                      <option value="performance">Performance</option>
                      <option value="testing">Testing</option>
                      <option value="observability">Observability</option>
                      <option value="maintainability">Maintainability</option>
                      <option value="code_style">Code Style</option>
                    </select>
                  </div>
                </div>

                {newRuleScope === 'repo' && (
                  <div>
                    <input
                      type="text"
                      list="workspace-repos-datalist"
                      aria-label="Target repository for repo-specific rule"
                      value={newRuleRepo}
                      onChange={(e) => setNewRuleRepo(e.target.value)}
                      placeholder="owner/repo (e.g., octocat/hello-world)"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                    />
                    <datalist id="workspace-repos-datalist">
                      {repositories.map((r) => (
                        <option key={r.id} value={r.fullName} />
                      ))}
                    </datalist>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    aria-label="New learned rule instruction"
                    value={newRuleInstruction}
                    onChange={(e) => setNewRuleInstruction(e.target.value)}
                    placeholder="Explain how the AI should treat this pattern in future reviews..."
                    className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={
                      !newRuleTitle.trim() ||
                      !newRuleInstruction.trim() ||
                      (newRuleScope === 'repo' && !newRuleRepo.trim())
                    }
                    onClick={() => {
                      addLearnedRule({
                        title: newRuleTitle,
                        instruction: newRuleInstruction,
                        scope: newRuleScope,
                        repoFullName: newRuleScope === 'repo' ? newRuleRepo : undefined,
                        category: newRuleCategory,
                      });
                      setNewRuleTitle('');
                      setNewRuleInstruction('');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add to AI Memory
                  </button>
                </div>
              </div>

              {learnedRules.length === 0 ? (
                <div className="text-center py-6 border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                  No learned rules yet. Open any Pull Request Review and click <strong>Ask / Teach AI</strong> or add a rule above to train Gemini on your coding approach.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {learnedRules.map((rule) => (
                    <div key={rule.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 bg-white">
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-slate-900">{rule.title}</span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                            {rule.scope === 'global' ? (
                              <>
                                <Globe className="w-3 h-3 text-blue-600" />
                                All Repositories
                              </>
                            ) : (
                              <>
                                <FolderGit2 className="w-3 h-3 text-slate-600" />
                                <span className="font-mono">{rule.repoFullName || 'Repo-specific'}</span>
                              </>
                            )}
                          </span>
                          <span className="text-[11px] text-slate-400 capitalize">
                            · {rule.category.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">{rule.instruction}</p>
                        {rule.sourceFindingTitle && (
                          <p className="text-[11px] text-slate-400">
                            Learned from finding: {rule.sourceFindingTitle}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            updateLearnedRule(rule.id, {
                              scope: rule.scope === 'global' ? 'repo' : 'global',
                              repoFullName:
                                rule.scope === 'global'
                                  ? repositories[0]?.fullName || rule.repoFullName || 'workspace/repo'
                                  : undefined,
                            })
                          }
                          className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md"
                        >
                          {rule.scope === 'global' ? 'Make Repo-only' : 'Make Global'}
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rule.enabled}
                          aria-label={`Toggle learned rule ${rule.title}`}
                          onClick={() => updateLearnedRule(rule.id, { enabled: !rule.enabled })}
                          className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${
                            rule.enabled ? 'bg-blue-600' : 'bg-slate-200'
                          }`}
                        >
                          <span
                            className={`block w-4 h-4 rounded-full bg-white shadow transform transition-transform ${
                              rule.enabled ? 'translate-x-5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteLearnedRule(rule.id)}
                          aria-label={`Delete learned rule ${rule.title}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recommendation Decision Ledger (Anti-Contradiction Memory) */}
            <div
              data-testid="recommendation-decision-ledger"
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Shield className="w-4 h-4 text-emerald-600" />
                    Recommendation Decision Ledger — Anti-Contradiction Memory ({recommendationDecisions.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tracks prior AI suggestions, adopted fixes, and rejected false positives so future reviews across all Gemini and OpenAI keys never flip-flop or contradict accepted changes.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  {(
                    [
                      { id: 'all', label: `All (${recommendationDecisions.length})` },
                      {
                        id: 'applied_by_dev',
                        label: `Adopted (${recommendationDecisions.filter((d) => d.status === 'applied_by_dev').length})`,
                      },
                      {
                        id: 'recommended',
                        label: `Recommended (${recommendationDecisions.filter((d) => d.status === 'recommended').length})`,
                      },
                      {
                        id: 'rejected_false_positive',
                        label: `Rejected FP (${recommendationDecisions.filter((d) => d.status === 'rejected_false_positive').length})`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDecisionFilter(tab.id)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                        decisionFilter === tab.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const visibleDecisions = recommendationDecisions.filter(
                  (d) => decisionFilter === 'all' || d.status === decisionFilter,
                );
                if (visibleDecisions.length === 0) {
                  return (
                    <div className="text-center py-6 border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                      {recommendationDecisions.length === 0
                        ? 'No recommendation decisions recorded yet. Run a PR or repository review, or mark findings as Resolved / False Positive to populate anti-contradiction memory.'
                        : 'No decisions match the selected status filter.'}
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                    {visibleDecisions.slice(0, 40).map((decision) => {
                      const statusBadge =
                        decision.status === 'applied_by_dev'
                          ? {
                              label: 'Adopted by Dev',
                              cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                            }
                          : decision.status === 'rejected_false_positive'
                            ? {
                                label: 'Rejected FP',
                                cls: 'bg-slate-100 text-slate-700 border-slate-300',
                              }
                            : {
                                label: 'Recommended',
                                cls: 'bg-blue-50 text-blue-700 border-blue-200',
                              };
                      return (
                        <div
                          key={decision.id}
                          className="p-4 flex flex-col lg:flex-row lg:items-start justify-between gap-3 bg-white"
                        >
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${statusBadge.cls}`}
                              >
                                {statusBadge.label}
                              </span>
                              <span className="text-sm font-semibold text-slate-900">
                                {decision.title}
                              </span>
                              <span className="text-[11px] font-mono text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                {decision.repoFullName}
                              </span>
                              <span className="text-[11px] font-mono text-slate-500 truncate max-w-[260px]">
                                {decision.filePath}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">
                              {decision.decisionSummary}
                            </p>
                            {(decision.beforeSnippet || decision.recommendedSnippet) && (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                                {decision.beforeSnippet && (
                                  <div className="bg-red-50/70 border border-red-200/70 rounded px-2.5 py-1.5 text-[11px] font-mono text-red-900 overflow-x-auto whitespace-pre-wrap break-words">
                                    <span className="font-sans font-semibold text-red-700 block mb-0.5">
                                      Replaced Pattern (Blocked Revert)
                                    </span>
                                    {decision.beforeSnippet}
                                  </div>
                                )}
                                {decision.recommendedSnippet && (
                                  <div className="bg-emerald-50/70 border border-emerald-200/70 rounded px-2.5 py-1.5 text-[11px] font-mono text-emerald-900 overflow-x-auto whitespace-pre-wrap break-words">
                                    <span className="font-sans font-semibold text-emerald-700 block mb-0.5">
                                      Recommended / Approved Pattern
                                    </span>
                                    {decision.recommendedSnippet}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                            {decision.status !== 'applied_by_dev' && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateRecommendationDecisionStatus(decision.id, 'applied_by_dev')
                                }
                                aria-label={`Mark decision ${decision.title} as adopted`}
                                className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                              >
                                Mark Adopted
                              </button>
                            )}
                            {decision.status !== 'rejected_false_positive' && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateRecommendationDecisionStatus(
                                    decision.id,
                                    'rejected_false_positive',
                                  )
                                }
                                aria-label={`Reject decision ${decision.title} as false positive`}
                                className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-md"
                              >
                                Reject / FP
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => deleteRecommendationDecision(decision.id)}
                              aria-label={`Delete recommendation decision ${decision.title}`}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-bold text-slate-900 mb-1 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-blue-600" />
                Active Deterministic & AI Rule Packs
              </h2>
              <p className="text-xs text-slate-500 mb-4">
                Toggle individual analyzers executed during every pull request review.
              </p>
              <div className="divide-y divide-slate-100">
                {draft.rules.map((rule) => (
                  <div key={rule.id} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-slate-900">{rule.name}</span>
                        <SeverityBadge severity={rule.severity} />
                      </div>
                      <p className="text-xs text-slate-500 mt-1">{rule.description}</p>
                    </div>
                    <input
                      type="checkbox"
                      aria-label={`Enable rule ${rule.name}`}
                      disabled={!canEdit}
                      checked={rule.enabled}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          rules: draft.rules.map((r) =>
                            r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                          ),
                        })
                      }
                      className="w-4 h-4 accent-blue-600 shrink-0"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-bold text-slate-900 mb-3">
                Deterministic Score Deduction Weights
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {(['critical', 'high', 'medium', 'low', 'informational'] as const).map((sev) => (
                  <div key={sev}>
                    <label
                      htmlFor={`weight-${sev}`}
                      className="block text-xs font-semibold text-slate-700 capitalize mb-1"
                    >
                      {sev}
                    </label>
                    <input
                      id={`weight-${sev}`}
                      type="number"
                      min={0}
                      max={40}
                      disabled={!canEdit}
                      value={draft.scoringWeights[sev]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          scoringWeights: {
                            ...draft.scoringWeights,
                            [sev]: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                      className="w-full px-3 py-1.5 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                    />
                  </div>
                ))}
              </div>
            </div>
            {/* Custom Organization REVIEW_RULES.md Guidelines */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-blue-600" />
                    Custom Organization Review Guidelines (REVIEW_RULES.md)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Enforced automatically on every Pull Request, Repository Audit, and Branch/Commit Diff review.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        customReviewGuidelines: `# REVIEW_RULES.md — Node.js / Express Architecture Rules
- Route handlers in routes/ must attach Joi/Zod validators before calling serviceController/.
- Controllers in serviceController/ must never import databaseDao/ directly; always go through services/.
- All MSSQL/MySQL queries in databaseDao/ must use parameterized inputs (never string interpolation).
- RabbitMQ consumers and vendor HTTP calls must implement timeouts, idempotency, and structured Winston logging.
- Avoid N+1 awaits inside for/forEach loops; batch database lookups with IN clauses or Promise.allSettled.`,
                      })
                    }
                    className="px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md disabled:opacity-40"
                  >
                    Load Layered Node.js Preset
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setDraft({ ...draft, customReviewGuidelines: '' })}
                    className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <textarea
                aria-label="Custom organization review guidelines"
                rows={7}
                maxLength={4000}
                disabled={!canEdit}
                value={draft.customReviewGuidelines}
                onChange={(e) => setDraft({ ...draft, customReviewGuidelines: e.target.value })}
                placeholder="# REVIEW_RULES.md&#10;- Describe architecture, security, naming, and testing conventions for your repositories..."
                className="w-full px-3.5 py-2.5 text-xs font-mono leading-relaxed border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>Applied alongside deterministic security checks (cannot weaken security guards).</span>
                <span className="font-mono tabular-nums">{draft.customReviewGuidelines.length} / 4000 chars</span>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'ai_model' && (
          <div className="space-y-5">
            {/* Server-side Provider Health & Telemetry */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Activity className="w-4 h-4 text-blue-600" />
                    Gemini AI Provider Health & Failover Telemetry
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Server-managed credentials via <code className="font-mono">GEMINI_API_KEY</code> secret. Keys never leave the backend runtime.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void refreshAiHealth(true)}
                    aria-label="Refresh provider telemetry"
                    className="p-2 text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={testingAi}
                    onClick={() => void handleTestAiProvider()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
                  >
                    {testingAi ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    Test Provider Connection
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Provider Status</span>
                  <span className="font-bold text-slate-900 capitalize mt-1 block">
                    {aiHealth?.status ?? 'Checking...'}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Requests (OK / Err)</span>
                  <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                    {aiHealth?.successfulRequests ?? 0} / {aiHealth?.failedRequests ?? 0}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Tokens Used</span>
                  <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                    {((aiHealth?.totalPromptTokens ?? 0) + (aiHealth?.totalOutputTokens ?? 0)).toLocaleString()}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Avg Latency</span>
                  <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                    {aiHealth?.avgLatencyMs ? `${aiHealth.avgLatencyMs}ms` : '—'}
                  </span>
                </div>
              </div>

              {aiHealth?.lastSuccessAt && (
                <p className="text-xs text-slate-500">
                  Last successful provider response: {formatRelativeTime(aiHealth.lastSuccessAt)} · Rate-limit cooldown events: {aiHealth.rateLimitedCount}
                </p>
              )}
              {aiHealth?.lastError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  Last provider error:{' '}
                  {(() => {
                    const raw = aiHealth.lastError.trim();
                    if (raw.startsWith('{')) {
                      try {
                        const parsed = JSON.parse(raw) as {
                          error?: { code?: number; message?: string; status?: string };
                        };
                        if (parsed?.error?.message) {
                          const firstLine = parsed.error.message.split('\n')[0];
                          const prefix = parsed.error.code ? `HTTP ${parsed.error.code}: ` : '';
                          return `${prefix}${firstLine}`.slice(0, 220);
                        }
                      } catch {
                        // Fall through
                      }
                    }
                    return raw.slice(0, 220);
                  })()}
                </p>
              )}
            </div>

            {/* Async Review Queue & Real-Time Telemetry */}
            {(() => {
              const gh = quotaStatus?.githubQuota ?? queueSnapshot?.githubQuota;
              const gem = quotaStatus?.geminiPacer ?? queueSnapshot?.geminiPacer;
              const ghSynced = Boolean(gh?.synced && gh.limit !== null && gh.remaining !== null);
              const ghLimit = gh?.limit ?? null;
              const ghRemaining = gh?.remaining ?? null;
              const ghPct =
                ghSynced && ghLimit && ghLimit > 0 && ghRemaining !== null
                  ? Math.max(0, Math.min(100, Math.round((ghRemaining / ghLimit) * 100)))
                  : null;
              const ghResetAt = gh?.resetAt ?? null;
              const ghResetMins = ghResetAt ? Math.max(0, Math.ceil((new Date(ghResetAt).getTime() - Date.now()) / 60_000)) : null;

              const apiReqLastMin = gem?.requestsLastMinute ?? 0;
              const apiTokensLastMin = gem?.actualTokensLastMinute ?? 0;
              const apiTotalReq = gem?.totalRequestsObserved ?? aiHealth?.totalRequests ?? 0;
              const apiTotalTok =
                (gem?.totalPromptTokensObserved ?? aiHealth?.totalPromptTokens ?? 0) +
                (gem?.totalOutputTokensObserved ?? aiHealth?.totalOutputTokens ?? 0);
              const apiRateLimited = Boolean(gem?.rateLimited || aiHealth?.status === 'cooldown');
              const fmtTokens = (n: number) =>
                n >= 1_000_000
                  ? `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`
                  : n >= 1_000
                    ? `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`
                    : n.toLocaleString();

              return (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Async Review Queue &amp; Real-Time Quota Telemetry
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    GitHub limits come live from <code className="font-mono">/rate_limit</code> (0 quota cost). Gemini usage reflects real <code className="font-mono">usageMetadata</code> tokens &amp; live 429 detection (Gemini API does not expose upstream remaining-quota headers).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingQueue}
                  onClick={() => void fetchQueueSnapshot(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
                  Sync Live Telemetry
                </button>
              </div>

              {loadingQueue && (
                <InlineSyncNotice label="Syncing live quota & max-2 queue workers..." icon="cpu" />
              )}

              {loadingQueue && !queueSnapshot ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2 animate-pulse"
                    >
                      <div className="h-3 w-24 bg-slate-200 rounded" />
                      <div className="h-4 w-32 bg-slate-200 rounded" />
                      <div className="h-2.5 w-28 bg-slate-100 rounded" />
                    </div>
                  ))}
                </div>
              ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Queue / Workers</span>
                  <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                    {queueSnapshot?.metrics.queuedCount ?? quotaStatus?.queueMetrics.queuedCount ?? 0} queued · {queueSnapshot?.metrics.activeWorkers ?? quotaStatus?.queueMetrics.activeWorkers ?? 0}/{queueSnapshot?.metrics.maxConcurrency ?? quotaStatus?.queueMetrics.maxConcurrency ?? 2} active
                  </span>
                  <span className="text-[11px] text-slate-500 mt-1 block tabular-nums">
                    Max depth: {queueSnapshot?.metrics.maxQueueDepth ?? quotaStatus?.queueMetrics.maxQueueDepth ?? 500}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">GitHub Req Limit (Live)</span>
                  <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                    {ghSynced && ghRemaining !== null && ghLimit !== null
                      ? `${ghRemaining.toLocaleString()} / ${ghLimit.toLocaleString()} req/hr`
                      : 'Syncing with GitHub…'}
                  </span>
                  <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden mt-1.5">
                    <div
                      className={`h-full rounded-full ${
                        ghPct === null ? 'bg-slate-300' : ghPct <= 10 ? 'bg-red-500' : ghPct <= 25 ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${ghPct ?? 0}%` }}
                    />
                  </div>
                  <span className="text-[11px] text-emerald-700 mt-1 block tabular-nums">
                    {(gh?.etagHits304 ?? 0) + (gh?.cacheHits ?? 0)} cached{ghResetMins !== null ? ` · resets ${ghResetMins}m` : ''}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-slate-500">Gemini Live (60s)</span>
                    <a
                      href="https://ai.dev/usage?tab=rate-limit"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-medium text-blue-600 hover:text-blue-700"
                    >
                      AI Studio ↗
                    </a>
                  </div>
                  <span className={`font-bold font-mono tabular-nums mt-1 block ${apiRateLimited ? 'text-red-600' : 'text-slate-900'}`}>
                    {apiRateLimited
                      ? '429 Rate Limited'
                      : `${apiReqLastMin} req · ${fmtTokens(apiTokensLastMin)} tok`}
                  </span>
                  <span className="text-[11px] text-slate-500 mt-1 block tabular-nums">
                    Session: {apiTotalReq} req · {fmtTokens(apiTotalTok)} tok · {gem?.reviewCacheHitRatePct ?? 0}% SHA cache
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <span className="text-slate-500 block">Processed / Coalesced</span>
                  <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                    {queueSnapshot?.metrics.processedCount ?? quotaStatus?.queueMetrics.processedCount ?? 0} done · {queueSnapshot?.metrics.supersededCount ?? quotaStatus?.queueMetrics.supersededCount ?? 0} coalesced
                  </span>
                  <span className="text-[11px] text-slate-500 mt-1 block tabular-nums">
                    Avg {queueSnapshot?.metrics.avgProcessingMs ?? quotaStatus?.queueMetrics.avgProcessingMs ?? 0}ms / job
                  </span>
                </div>
              </div>
              )}

              {queueSnapshot && queueSnapshot.jobs.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                    Recent Queued &amp; Processed Jobs
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {queueSnapshot.jobs.slice(0, 6).map((job) => (
                      <div key={job.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-mono text-slate-900 font-semibold">
                            {job.repository}#{job.prNumber}
                          </span>{' '}
                          <span className="text-slate-600 truncate">{job.prTitle}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] tabular-nums">
                          <span className="uppercase text-slate-500">{job.priority}</span>
                          <span
                            className={
                              job.status === 'completed'
                                ? 'text-emerald-700 font-semibold'
                                : job.status === 'failed' || job.status === 'cancelled'
                                  ? 'text-red-700 font-semibold'
                                  : job.status === 'superseded'
                                    ? 'text-slate-500'
                                    : 'text-blue-700 font-semibold'
                            }
                          >
                            {job.status}
                          </span>
                          {job.cacheHit && <span className="text-emerald-700">cached</span>}
                          {job.durationMs !== undefined && (
                            <span className="text-slate-400">{job.durationMs}ms</span>
                          )}
                          {job.status === 'queued' && (
                            <button
                              type="button"
                              onClick={() =>
                                void cancelQueuedJob(job.id).then(() => fetchQueueSnapshot(false))
                              }
                              className="px-2 py-0.5 text-[11px] font-sans font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 rounded"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
              );
            })()}

            {/* Verified Stability, Durability & Scale Audit */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Stability, Durability &amp; Scale Audit
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Live server benchmark verifying deterministic repeats, contradiction guard, disk persistence across restarts, and bounded heap LRU caps.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {stabilityAudit && (
                    <span
                      className={`text-xs font-semibold font-mono tabular-nums ${
                        stabilityAudit.overallStatus === 'verified_healthy'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {stabilityAudit.checksPassed}/{stabilityAudit.checksTotal} verified ({stabilityAudit.durationMs}ms)
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={loadingAudit}
                    onClick={() => void fetchStabilityAudit()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
                    Run Live Audit
                  </button>
                </div>
              </div>

              {stabilityAudit ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                      <span className="text-slate-500 block">Persistence Backend</span>
                      <span className="font-bold font-mono text-slate-900 mt-1 block">
                        Atomic JSON + MSSQL-Ready
                      </span>
                      <span className="text-[11px] text-slate-500 mt-1 block tabular-nums">
                        {stabilityAudit.liveTelemetry.durability.trackedLedgerRepos} ledger repo(s) ·{' '}
                        {stabilityAudit.liveTelemetry.durability.totalDecisionsStored} decisions
                      </span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                      <span className="text-slate-500 block">Repo &amp; Scope LRU Caps</span>
                      <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                        {stabilityAudit.scaleCeilings.maxReposInMemoryLru} repos ·{' '}
                        {stabilityAudit.scaleCeilings.maxGitHubOAuthScopes} tokens
                      </span>
                      <span className="text-[11px] text-slate-500 mt-1 block tabular-nums">
                        {stabilityAudit.scaleCeilings.maxDecisionsPerRepo} decisions/repo max
                      </span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                      <span className="text-slate-500 block">Bounded Cache &amp; ETag</span>
                      <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                        {stabilityAudit.scaleCeilings.maxReviewCacheEntries} AI ·{' '}
                        {stabilityAudit.scaleCeilings.maxGitHubEtagCacheEntries} GH ETag
                      </span>
                      <span className="text-[11px] text-slate-500 mt-1 block">
                        Canonical key-order invariant SHA
                      </span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                      <span className="text-slate-500 block">Concurrency &amp; Pacer Caps</span>
                      <span className="font-bold font-mono text-slate-900 tabular-nums mt-1 block">
                        {stabilityAudit.scaleCeilings.maxConcurrentAiWorkers} workers ·{' '}
                        {stabilityAudit.scaleCeilings.maxQueueDepth} queue
                      </span>
                      <span className="text-[11px] text-slate-500 mt-1 block tabular-nums">
                        {stabilityAudit.scaleCeilings.githubPointsPerMinCap} GH pts/min ·{' '}
                        {stabilityAudit.scaleCeilings.geminiLocalRpmCap} AI RPM
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2 px-3 font-semibold">Reliability Area</th>
                          <th className="py-2 px-3 font-semibold">Before</th>
                          <th className="py-2 px-3 font-semibold">Verified After</th>
                          <th className="py-2 px-3 font-semibold text-right">Measured Gain</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-slate-700">
                        {stabilityAudit.improvements.map((row) => (
                          <tr key={row.id}>
                            <td className="py-2.5 px-3 font-semibold text-slate-900 align-top">
                              {row.problem}
                            </td>
                            <td className="py-2.5 px-3 text-slate-500 align-top">{row.before}</td>
                            <td className="py-2.5 px-3 text-slate-800 align-top">{row.after}</td>
                            <td
                              className={`py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap align-top ${
                                row.verified ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {row.improvementDelta}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    {stabilityAudit.scaleRoadmap.map((tier) => (
                      <div key={tier.tier} className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                        <p className="font-semibold text-slate-900">{tier.tier}</p>
                        <p className="text-slate-600">
                          <span className="font-medium text-slate-800">Capacity:</span> {tier.singleNodeCapacity}
                        </p>
                        <p className="text-slate-600">
                          <span className="font-medium text-slate-800">Bottleneck:</span> {tier.primaryBottleneck}
                        </p>
                        <p className="text-slate-600">
                          <span className="font-medium text-slate-800">Next Trigger:</span> {tier.recommendedUpgrade}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <InlineSyncNotice label="Running live stability, durability & scale benchmark..." icon="cpu" />
              )}
            </div>

            {/* Model Config */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Model & Pipeline Limits</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ai-model-select" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Default Gemini Model
                  </label>
                  <select
                    id="ai-model-select"
                    disabled={!canEdit}
                    value={draft.defaultModel}
                    onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="gemini-4-hydrogen">gemini-4-hydrogen (Recommended)</option>
                    <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Fast)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="ai-thinking-select" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Reasoning Depth (ThinkingLevel)
                  </label>
                  <select
                    id="ai-thinking-select"
                    disabled={!canEdit}
                    value={draft.thinkingLevel}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        thinkingLevel: e.target.value as OrganizationSettings['thinkingLevel'],
                      })
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="LOW">LOW (Fastest PR turnaround)</option>
                    <option value="MEDIUM">MEDIUM (Balanced depth)</option>
                    <option value="HIGH">HIGH (Deep security & architecture audit)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="ai-timeout-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Request Timeout (ms)
                  </label>
                  <input
                    id="ai-timeout-input"
                    type="number"
                    min={5000}
                    max={180000}
                    step={5000}
                    disabled={!canEdit}
                    value={draft.timeoutMs}
                    onChange={(e) => setDraft({ ...draft, timeoutMs: Number(e.target.value) || 60000 })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label htmlFor="ai-retries-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Max Retries (Exponential Backoff)
                  </label>
                  <input
                    id="ai-retries-input"
                    type="number"
                    min={0}
                    max={5}
                    disabled={!canEdit}
                    value={draft.maxRetries}
                    onChange={(e) => setDraft({ ...draft, maxRetries: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'notifications' && (
          <div className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-bold text-slate-900 mb-2">Alert & Digest Preferences</h2>
              <ToggleRow
                label="Critical & High security finding alerts"
                description="Automatically notify in-app and dispatch to your Slack/webhook URL when critical or high issues are found."
                checked={draft.notifyOnCriticalFinding}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, notifyOnCriticalFinding: v })}
              />
              <ToggleRow
                label="Pull request review completion alerts"
                description="Send in-app notification once deterministic checks and Gemini audit finish."
                checked={draft.notifyOnPrReviewed}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, notifyOnPrReviewed: v })}
              />
              <ToggleRow
                label="Weekly quality executive digest"
                description="Deliver a weekly summary of repository quality score trends and recurring findings."
                checked={draft.weeklyDigestEmail}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, weeklyDigestEmail: v })}
              />
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Bell className="w-4 h-4 text-blue-600" />
                    Slack / Webhook Security Alerts
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Send real-time Slack or webhook notifications whenever a review detects critical or high-severity findings.
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="url"
                  aria-label="Slack or alert webhook URL"
                  disabled={!canEdit}
                  value={draft.slackWebhookUrl}
                  onChange={(e) => setDraft({ ...draft, slackWebhookUrl: e.target.value })}
                  placeholder="https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXX"
                  className="flex-1 px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                <button
                  type="button"
                  disabled={testingSlack || !draft.slackWebhookUrl.trim()}
                  onClick={() => void handleTestSlackAlert()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 whitespace-nowrap"
                >
                  {testingSlack ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Send Test Alert
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Only public HTTPS webhook endpoints are permitted (private IPs and localhost are blocked server-side).
              </p>
            </div>
          </div>
        )}

        {activeTab === 'security' && (
          <div className="space-y-5">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-bold text-slate-900 mb-2 flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-600" />
                Webhook & Prompt-Injection Safeguards
              </h2>
              <ToggleRow
                label="Enforce GitHub HMAC-SHA256 webhook verification"
                description="Reject any webhook delivery lacking a valid constant-time X-Hub-Signature-256 header."
                checked={draft.enforceWebhookHmac}
                disabled={!canEdit}
                onChange={(v) => setDraft({ ...draft, enforceWebhookHmac: v })}
              />
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-bold text-slate-900 mb-3">
                Role-Based Access Control (RBAC) Matrix
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-semibold">Capability</th>
                      <th className="py-2 px-3 font-semibold text-center">Admin</th>
                      <th className="py-2 px-3 font-semibold text-center">Tech Lead</th>
                      <th className="py-2 px-3 font-semibold text-center">Reviewer</th>
                      <th className="py-2 px-3 font-semibold text-center">Developer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {[
                      ['Manage team members & roles', true, false, false, false],
                      ['Connect / disconnect repositories & integrations', true, false, false, false],
                      ['Configure global AI model & review rules', true, true, false, false],
                      ['Mark advisory review status & export suggestions', true, true, true, false],
                      ['Trigger AI PR review & resolve findings', true, true, true, true],
                    ].map(([cap, a, tl, rev, dev]) => (
                      <tr key={String(cap)}>
                        <td className="py-2.5 pr-4 font-medium">{String(cap)}</td>
                        {[a, tl, rev, dev].map((allowed, i) => (
                          <td key={i} className="py-2.5 px-3 text-center font-mono">
                            {allowed ? (
                              <span className="text-emerald-700 font-bold">Yes</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Save / Reset Footer */}
        <div className="flex items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={!canEdit}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Save Changes
          </button>
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => {
              resetSettings();
            }}
            className="px-5 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-40"
          >
            Reset
          </button>
        </div>
      </form>
    </div>
  );
};
