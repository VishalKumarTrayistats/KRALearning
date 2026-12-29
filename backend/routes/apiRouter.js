import crypto from 'crypto';
import express from 'express';
import {
  applyVerificationAndConfidence,
  buildDeterministicWalkthrough,
} from '../shared/reviewAccuracy.js';
import {
  buildOrUpdateMemoryCapsule,
  computeRulesetSignature,
  evaluateSmartDeltaDecision,
  filterContradictoryFindings,
  formatMemoryCapsuleForPrompt,
  formatRecommendationLedgerForPrompt,
  formatStaticFindingsDigestForPrompt,
  normalizeRepoKey,
  reconcileDecisionsAgainstCode,
  upsertDecisionsFromFindings,
} from '../shared/reviewMemory.js';
import {
  attributeFindingsToBrainRules,
  selectAndCompileBrainPrompt,
  synthesizePostScanBrainInsights,
} from '../shared/brainEngine.js';
import { runDeepDomainAnalysis } from '../analyzers/deepDomainAnalyzer.js';
import { runDependencySecretLicenseAudit } from '../analyzers/dependencyAuditor.js';
import { analyzeRepositoryStructure } from '../analyzers/repoAnalyzer.js';
import { runStaticAnalysis, sanitizeUntrustedCode } from '../analyzers/staticAnalyzer.js';
import {
  getProviderHealth,
  runDeveloperCoachingGenerator,
  runGeminiCodeReview,
  runMissingTestGenerator,
  runQuickTeachBrainRuleStructurer,
  runReviewCoachChat,
  runSecondPassVerification,
  SUPPORTED_GEMINI_MODELS,
  testGeminiConnection,
} from '../integrations/gemini/geminiReviewService.js';
import {
  computeGitHubSignature,
  verifyGitHubSignature,
  webhookStore,
} from '../integrations/github/webhookService.js';
import { QueueFullError, reviewQueue } from '../jobs/reviewQueue.js';
import { branchSchedulerStore } from '../services/branchSchedulerService.js';
import { formatRagContextForPrompt, vectorRagStore } from '../services/vectorRagService.js';
import { budgetDiffByRiskPriority } from '../services/aiOptimizationService.js';
import { blobFindingCache } from '../services/blobCacheService.js';
import { durableMemoryStore } from '../services/durableMemoryStore.js';
import {
  applyPrecisionCalibration,
  computeRepoPrecisionProfile,
  formatPrecisionProfileForPrompt,
} from '../services/precisionCalibrationService.js';
import {
  classifyPullRequestRiskAndSpecialists,
  extractEnclosingCodeWindows,
  reconcileIncrementalPrReview,
  tagFindingOriginScope,
} from '../services/prContextAndDeltaService.js';
import { geminiQuotaGovernor, githubQuotaGovernor } from '../services/quotaGovernor.js';
import { runStabilityAndScaleAudit } from '../services/stabilityBenchmarkService.js';
import { buildCrossFileSymbolContext } from '../services/symbolContextService.js';
import {
  buildPrioritizedRoadmap,
  calculateQualityBreakdown,
  calculateQualityScore,
  DEFAULT_SCORING_WEIGHTS,
  mergeAndDeduplicateFindings,
  SCORE_ALGORITHM_VERSION,
} from '../services/qualityScoreService.js';
import { createJobRouter } from './jobRoutes.js';
import { createMemoryRouter } from './memoryRoutes.js';
import { createScheduleAndAlertRouter } from './scheduleRoutes.js';
import {
  buildGitHubAuthorizeUrl,
  buildGitHubSessionCookieHeader,
  consumeCompletedOAuthPoll,
  deleteGitHubSession,
  fetchGitHubCodeForAnalysis,
  fetchGitHubCompareDiff,
  fetchGitHubPrIncrementalContext,
  fetchGitHubRepoBranches,
  fetchGitHubRepoCommits,
  fetchGitHubRepoFile,
  fetchGitHubRepoMetadata,
  fetchGitHubRepoPulls,
  fetchGitHubRepoTree,
  fetchGitHubReposByUsername,
  fetchUserGitHubRepos,
  getGitHubCallbackUrl,
  getGitHubSession,
  isGitHubOAuthConfigured,
  isOAuthRequestHttps,
  isValidGitRef,
  isValidRepoFilePath,
  parseCookieValue,
  parseGitHubRepoInput,
  syncGitHubRateLimit,
} from '../integrations/github/githubOAuthService.js';
import {
  AnalyzeGitHubTargetSchema,
  AnalyzePullRequestSchema,
  AnalyzeRepoFileSchema,
  CompareGitHubDiffSchema,
  DeveloperCoachingRequestSchema,
  GeneratePrTestsSchema,
  GitHubWebhookPayloadSchema,
  IncrementalGitHubReviewSchema,
  QuickTeachBrainRuleSchema,
  ReviewCoachChatSchema,
  SyncGitHubPullsSchema,
  TestAiConnectionSchema,
  TestWebhookRequestSchema,
} from '../validators/schemas.js';

export const apiRouter = express.Router();

/**
 * Express 4 safe async route wrapper: forwards rejected promises to centralized error middleware
 * so no route can ever trigger an UnhandledPromiseRejection.
 */
function asyncRoute(
  handler,
) {
  return (req, res, next) => {
    void handler(req, res, next).catch(next);
  };
}

// Runtime-generated ephemeral webhook test secret if GITHUB_WEBHOOK_SECRET is unset
const EPHEMERAL_WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');

// Cross-Model Memory Capsule & Anti-Contradiction Decision Ledger are persisted atomically
// via durableMemoryStore (bounded LRU 500 repos, ready to swap to MSSQL repository adapters).

function mergeDecisionLedgers(
  serverDecisions,
  clientDecisions,
) {
  const byId = new Map();
  for (const d of serverDecisions) {
    byId.set(d.id, { ...d });
  }
  for (const d of clientDecisions || []) {
    const existing = byId.get(d.id);
    if (!existing) {
      byId.set(d.id, { ...d });
    } else {
      const existingTime = new Date(existing.updatedAt).getTime();
      const incomingTime = new Date(d.updatedAt).getTime();
      if (incomingTime >= existingTime) {
        byId.set(d.id, { ...d });
      }
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 120);
}

function getWebhookSecret() {
  return process.env.GITHUB_WEBHOOK_SECRET || EPHEMERAL_WEBHOOK_SECRET;
}

function parsePriority(raw, fallback = 'high') {
  if (raw === 'high' || raw === 'normal' || raw === 'low') return raw;
  return fallback;
}

function formatConciseAiNotice(err) {
  const raw = err instanceof Error ? err.message : 'Gemini review provider unavailable';
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed?.error?.message) {
        const firstSentence = parsed.error.message.split('\n')[0].trim();
        const codePart = parsed.error.code ? `HTTP ${parsed.error.code}: ` : '';
        return `${codePart}${firstSentence}`.slice(0, 240);
      }
    } catch {
      // Fall back to sanitized truncation
    }
  }
  return trimmed.split('\n')[0].slice(0, 240);
}

async function runCodeReviewPipeline(
  payload,
  onStage,
  onPreviewFindings,
  abortSignal,
) {
  const scanMode = payload.scanMode === 'hard' ? 'hard' : 'smart_delta';
  const repoKey = normalizeRepoKey(payload.repoName);
  const existingCapsule = durableMemoryStore.getCapsule(repoKey);
  const preMergedDecisions = mergeDecisionLedgers(
    durableMemoryStore.getDecisions(repoKey),
    payload.recommendationDecisions,
  );
  const preReconciled = reconcileDecisionsAgainstCode({
    decisions: preMergedDecisions,
    repoFullName: payload.repoName,
    filePath: payload.filePath,
    codeOrDiff: payload.codeOrDiff,
  });
  const activeDecisions = preReconciled.updatedDecisions;
  if (preReconciled.newlyAppliedCount > 0) {
    durableMemoryStore.setDecisions(repoKey, activeDecisions);
  }

  const brainCompilation = selectAndCompileBrainPrompt({
    files: [{ path: payload.filePath, content: payload.codeOrDiff }],
    brain: payload.brain,
  });

  const rulesetSignature = computeRulesetSignature({
    enabledRuleIds: payload.enabledRuleIds,
    learnedRules: payload.learnedRules,
    recommendationDecisions: activeDecisions,
    customGuidelines: payload.customGuidelines,
    brainSignature: brainCompilation.brainSignature,
    minConfidenceThreshold: payload.minConfidenceThreshold,
    enableTwoPassVerification: payload.enableTwoPassVerification,
  });

  const cacheKey = geminiQuotaGovernor.computeReviewCacheKey({
    kind: 'code_review_v2',
    scanMode,
    repoName: payload.repoName,
    filePath: payload.filePath,
    codeOrDiff: payload.codeOrDiff,
    model: payload.model || process.env.GEMINI_DEFAULT_MODEL || 'gemini-4-hydrogen',
    thinkingLevel: payload.thinkingLevel || 'LOW',
    rulesetSignature,
  });

  const executePipeline = async () => {
    const start = Date.now();
    onStage?.(
      'static_scan',
      scanMode === 'hard'
        ? 'Running Hard Analyze deep 24-rule static, Code Doctor & architecture scan'
        : 'Running Smart Delta deterministic static, secret & dependency checks',
    );
    const riskBudget = budgetDiffByRiskPriority(payload.codeOrDiff, 60_000);
    const staticResult = runStaticAnalysis({
      prId: payload.prId,
      prNumber: payload.prNumber,
      repoId: payload.repoId,
      repoName: payload.repoName,
      filePath: payload.filePath,
      codeOrDiff: riskBudget.budgetedDiff,
      enabledRuleIds: payload.enabledRuleIds,
    });

    const depAudit = runDependencySecretLicenseAudit({
      prId: payload.prId,
      prNumber: payload.prNumber,
      repoId: payload.repoId,
      repoName: payload.repoName,
      codeOrDiff: riskBudget.budgetedDiff,
    });

    const repoArch = analyzeRepositoryStructure({
      prId: payload.prId,
      prNumber: payload.prNumber,
      repoId: payload.repoId,
      repoName: payload.repoName,
      sourceFiles: [{ path: payload.filePath, content: riskBudget.budgetedDiff }],
      touchedPaths: riskBudget.includedFiles.length > 0 ? riskBudget.includedFiles : [payload.filePath],
      enabledRuleIds: payload.enabledRuleIds,
    });

    const deepDomain = runDeepDomainAnalysis({
      prId: payload.prId,
      prNumber: payload.prNumber,
      repoId: payload.repoId,
      repoName: payload.repoName,
      files: [{ path: payload.filePath, contentOrPatch: riskBudget.budgetedDiff }],
    });

    const prRiskRouting = classifyPullRequestRiskAndSpecialists({
      files: [{ path: payload.filePath, patch: riskBudget.budgetedDiff }],
      prTitle: payload.prTitle,
      trayistatsConfig: repoArch.trayistatsConfig,
      enclosingWindowsCount: 0,
    });

    const combinedStaticPreview = mergeAndDeduplicateFindings(
      [...staticResult.findings, ...depAudit.findings, ...repoArch.findings, ...deepDomain.findings],
      [],
    );
    if (combinedStaticPreview.length > 0) {
      onPreviewFindings?.(combinedStaticPreview.slice(0, 12));
    }

    const precisionProfile = computeRepoPrecisionProfile({
      repoFullName: payload.repoName,
      decisions: activeDecisions,
      baseConfidenceFloor: payload.minConfidenceThreshold ?? 0.65,
    });
    const precisionCalibrationPrompt = formatPrecisionProfileForPrompt(precisionProfile);

    const deltaDecision = evaluateSmartDeltaDecision({
      scanMode,
      capsule: existingCapsule,
      filePath: payload.filePath,
      codeOrDiff: staticResult.sanitizedContext,
      rulesetSignature,
    });
    const memoryCapsulePrompt = formatMemoryCapsuleForPrompt(existingCapsule);
    const recommendationDecisionsPrompt = formatRecommendationLedgerForPrompt({
      decisions: activeDecisions,
      repoFullName: payload.repoName,
      filePath: payload.filePath,
      codeOrDiff: deltaDecision.deltaPayload || staticResult.sanitizedContext,
    });
    const staticFindingsDigest = formatStaticFindingsDigestForPrompt(combinedStaticPreview);

    // CONCEPT: Hybrid Vector RAG — retrieve top-3 relevant repo chunks (pgvector + BM25 RRF)
    // before prompting the LLM, then index the current sanitized file for future reviews.
    const ragHits = await vectorRagStore.hybridSearch({
      query: `${payload.filePath}\n${(deltaDecision.deltaPayload || staticResult.sanitizedContext).slice(0, 600)}`,
      repoId: repoKey,
      topK: 3,
    });
    const ragContextPrompt = formatRagContextForPrompt(ragHits);
    await vectorRagStore.upsertDocument({
      docId: payload.filePath,
      repoId: repoKey,
      filePath: payload.filePath,
      content: staticResult.sanitizedContext,
    });

    let aiSummary = '';
    let aiFindings = [];
    let aiWalkthrough;
    let suggestedTests = [];
    let aiStatus = 'completed';
    let aiError = null;
    let modelUsed = payload.model || process.env.GEMINI_DEFAULT_MODEL || 'gemini-4-hydrogen';
    let keySlotUsed = null;
    let promptTokens = 0;
    let outputTokens = 0;
    let usedReplayHit = false;

    if (deltaDecision.shouldSkipAiCall && Array.isArray(deltaDecision.replayedFindings)) {
      usedReplayHit = true;
      onStage?.(
        'ai_review',
        `Smart Delta Memory Hit: file fingerprint unchanged (${deltaDecision.estimatedTokensSaved} tokens saved)`,
      );
      aiFindings = deltaDecision.replayedFindings
        .filter((f) => f.source === 'gemini')
        .map((f) => ({
          ...f,
          prId: payload.prId,
          prNumber: payload.prNumber,
          repoId: payload.repoId,
          repoName: payload.repoName,
        }));
      aiWalkthrough = deltaDecision.replayedWalkthrough;
      suggestedTests = deltaDecision.replayedSuggestedTests || [];
      modelUsed = deltaDecision.replayedModelUsed || existingCapsule?.lastModelUsed || modelUsed;
      keySlotUsed = deltaDecision.replayedKeySlotUsed ?? existingCapsule?.lastKeySlotUsed ?? null;
      aiSummary =
        deltaDecision.replayedSummary ||
        `Smart Delta Memory Capsule hit: ${payload.filePath} fingerprint is unchanged (${modelUsed}). Preserved ${combinedStaticPreview.length + aiFindings.length} consistent finding(s) with 0 AI tokens spent.`;
    } else {
      if (abortSignal?.aborted) {
        throw new Error('Review job superseded by newer commit');
      }
      onStage?.(
        'ai_review',
        scanMode === 'hard'
          ? `Running Hard Analyze deep full-code AI review (${modelUsed})`
          : `Running Smart Delta AI review (${modelUsed} · ${deltaDecision.savingsPct}% token reduction)`,
      );
      try {
        const geminiResult = await runGeminiCodeReview({
          prId: payload.prId,
          prNumber: payload.prNumber,
          repoId: payload.repoId,
          repoName: payload.repoName,
          prTitle: payload.prTitle,
          filePath: payload.filePath,
          validFilePaths: riskBudget.includedFiles.length > 0 ? riskBudget.includedFiles : [payload.filePath],
          sanitizedDiff: deltaDecision.deltaPayload || staticResult.sanitizedContext,
          repoArchitectureSummary: repoArch.promptSummary,
          memoryCapsulePrompt: [memoryCapsulePrompt, ragContextPrompt].filter(Boolean).join('\n\n'),
          staticFindingsDigest,
          scanMode,
          customGuidelines: payload.customGuidelines,
          learnedRules: payload.learnedRules,
          recommendationDecisionsPrompt,
          precisionCalibrationPrompt: precisionCalibrationPrompt || undefined,
          specialistRubricPrompt: prRiskRouting.specialistRubricPrompt || undefined,
          customPolicyPrompt: repoArch.customPolicyPrompt || undefined,
          brainPromptBlock: brainCompilation.promptBlock || undefined,
          model: payload.model,
          thinkingLevel: payload.thinkingLevel,
        });
        aiSummary = geminiResult.summary;
        aiFindings = geminiResult.findings;
        aiWalkthrough = geminiResult.walkthrough;
        suggestedTests = geminiResult.suggestedTests;
        modelUsed = geminiResult.modelUsed;
        keySlotUsed = geminiResult.keySlotUsed || null;
        promptTokens = geminiResult.promptTokens;
        outputTokens = geminiResult.outputTokens;
      } catch (err) {
        aiStatus = 'degraded';
        aiError = formatConciseAiNotice(err);
        aiSummary =
          staticResult.findings.length > 0
            ? `Static analysis completed and detected ${staticResult.findings.length} deterministic Code Doctor issue(s). AI notice: ${aiError}`
            : `Static analysis passed with 0 deterministic issues. AI notice: ${aiError}`;
      }
    }

    const combinedStatic = [
      ...staticResult.findings,
      ...depAudit.findings,
      ...repoArch.findings,
      ...deepDomain.findings,
    ];
    const candidateFindings = mergeAndDeduplicateFindings(combinedStatic, aiFindings);

    let secondPassApplied = false;
    let pass2FallbackDegraded = false;
    let verdicts = null;
    const shouldRunPass2 =
      !usedReplayHit &&
      payload.enableTwoPassVerification !== false &&
      aiStatus === 'completed' &&
      aiFindings.length > 0 &&
      candidateFindings.length > 0;

    if (shouldRunPass2 && !abortSignal?.aborted) {
      onStage?.('verifying', 'Running Pass-2 self-verification against diff & rules');
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        if (abortSignal?.aborted) break;
        try {
          const pass2 = await runSecondPassVerification({
            repoName: payload.repoName,
            sanitizedDiff: staticResult.sanitizedContext,
            learnedRules: payload.learnedRules,
            recommendationDecisionsPrompt,
            findings: candidateFindings,
            model: payload.model,
          });
          verdicts = pass2.verdicts;
          secondPassApplied = true;
          pass2FallbackDegraded = false;
          promptTokens += pass2.promptTokens;
          outputTokens += pass2.outputTokens;
          break;
        } catch {
          secondPassApplied = false;
          if (attempt === 2) {
            pass2FallbackDegraded = true;
          }
        }
      }
    }

    const effectiveConfidenceFloor = pass2FallbackDegraded
      ? Math.max(payload.minConfidenceThreshold ?? 0.65, 0.78)
      : (payload.minConfidenceThreshold ?? 0.65);

    const verifiedResult = usedReplayHit
      ? {
          accepted: candidateFindings,
          filteredLowConfidenceCount: 0,
          rejectedBySecondPassCount: 0,
        }
      : applyVerificationAndConfidence(
          candidateFindings,
          verdicts,
          effectiveConfidenceFloor,
        );
    const precisionCalibrated = applyPrecisionCalibration({
      findings: verifiedResult.accepted,
      profile: precisionProfile,
    });
    const contradictionGuard = filterContradictoryFindings({
      findings: precisionCalibrated.accepted,
      decisions: activeDecisions,
      repoFullName: payload.repoName,
      filePath: payload.filePath,
    });
    const originScopedFindings = tagFindingOriginScope(contradictionGuard.accepted, [
      { path: payload.filePath, patch: riskBudget.budgetedDiff },
    ]);
    const incrementalReconciled = reconcileIncrementalPrReview({
      previousCapsule: existingCapsule,
      touchedFiles: [{ path: payload.filePath, patch: riskBudget.budgetedDiff }],
      currentFindings: originScopedFindings,
      decisions: activeDecisions,
    });
    const mergedFindings = attributeFindingsToBrainRules({
      findings: incrementalReconciled.findings,
      appliedRules: brainCompilation.appliedRules,
      allRules: payload.brain?.rules,
    });
    const brainInsights = synthesizePostScanBrainInsights({
      repoFullName: payload.repoName,
      scanLabel: `${payload.repoName} · PR #${payload.prNumber}`,
      files: [{ path: payload.filePath, content: riskBudget.budgetedDiff }],
      findings: mergedFindings,
      brain: payload.brain,
      detectedTechnologies: brainCompilation.detectedTechnologies,
      appliedRules: brainCompilation.appliedRules,
      promptTokensBudgeted: brainCompilation.promptTokensBudgeted,
      routingSummary: brainCompilation.routingSummary,
    });
    const weights = payload.scoringWeights ?? DEFAULT_SCORING_WEIGHTS;
    const scoreResult = calculateQualityScore(mergedFindings, weights);
    const breakdown = calculateQualityBreakdown(mergedFindings);
    const prioritizedRoadmap = buildPrioritizedRoadmap(mergedFindings);
    const durationSec = Math.max(1, Math.round((Date.now() - start) / 1000));

    const baseWalkthrough =
      aiWalkthrough ??
      buildDeterministicWalkthrough({
        prTitle: payload.prTitle,
        files: [{ path: payload.filePath, additions: payload.codeOrDiff.split('\n').length, deletions: 0 }],
        findings: mergedFindings,
      });
    const walkthrough = {
      ...baseWalkthrough,
      breakingChanges: Array.from(
        new Set([...(baseWalkthrough.breakingChanges || []), ...deepDomain.breakingChangeSummaries]),
      ).slice(0, 6),
    };

    const updatedCapsule = buildOrUpdateMemoryCapsule({
      previous: existingCapsule,
      repoFullName: payload.repoName,
      filePath: payload.filePath,
      codeOrDiff: staticResult.sanitizedContext,
      findings: mergedFindings,
      rulesetSignature,
      summary: aiSummary,
      walkthrough,
      suggestedTests,
      aiStatus: pass2FallbackDegraded ? 'degraded' : aiStatus,
      repoArchitectureSummary: repoArch.promptSummary,
      modelUsed,
      keySlotUsed,
      scanMode,
      tokensSavedThisRun: deltaDecision.estimatedTokensSaved,
    });
    const canPersistBaseline = aiStatus === 'completed' && !pass2FallbackDegraded;
    if (canPersistBaseline || !existingCapsule) {
      durableMemoryStore.setCapsule(repoKey, updatedCapsule);
    }

    const updatedDecisions = upsertDecisionsFromFindings({
      existing: activeDecisions,
      repoFullName: payload.repoName,
      defaultFilePath: payload.filePath,
      findings: mergedFindings,
      modelUsed,
    });
    durableMemoryStore.setDecisions(repoKey, updatedDecisions);

    const memoryTelemetry = {
      scanMode,
      cacheHit: deltaDecision.shouldSkipAiCall,
      unchangedFilesSkipped: deltaDecision.unchangedFilesSkipped,
      changedHunksScanned: deltaDecision.changedHunksCount,
      fullCharCount: deltaDecision.fullCharCount,
      transmittedCharCount: deltaDecision.transmittedCharCount,
      estimatedTokensSaved: deltaDecision.estimatedTokensSaved,
      savingsPct: deltaDecision.savingsPct,
      servedByModel: modelUsed,
      servedByKeySlot: keySlotUsed,
      memoryCapsuleUpdated: aiStatus === 'completed',
      blockedContradictionsCount: contradictionGuard.blocked.length,
      blockedContradictionTitles: contradictionGuard.blocked.map((b) => b.finding.title).slice(0, 5),
      adoptedDecisionsCount: updatedDecisions.filter((d) => d.status === 'applied_by_dev').length,
    };

    const checks = [
      ...staticResult.checks,
      depAudit.check,
      repoArch.check,
      deepDomain.check,
      {
        id: 'chk-memory-capsule',
        name:
          scanMode === 'hard'
            ? 'Cross-Model Memory Capsule (Hard Analyze Baseline Rebuild)'
            : 'Cross-Model Memory Capsule & Smart Delta Scanner',
        tool: 'Persistent Memory Engine',
        status: 'passed',
        durationMs: 18,
        summary:
          scanMode === 'hard'
            ? `Hard Analyze bypassed cache, scanned 100% of code (${deltaDecision.fullCharCount} chars), and rebuilt cross-model Memory Capsule`
            : `Smart Delta saved ~${deltaDecision.estimatedTokensSaved} tokens (${deltaDecision.savingsPct}% reduction · ${deltaDecision.changedHunksCount} changed hunk(s))`,
        issuesCount: 0,
      },
      {
        id: 'chk-gemini',
        name: `AI Structured Code Audit (${modelUsed}${keySlotUsed ? ` · ${keySlotUsed}` : ''})`,
        tool: secondPassApplied ? 'Multi-Provider Failover Pool · Two-Pass Verified' : 'Multi-Provider Failover Pool',
        status: aiStatus === 'completed' ? 'passed' : 'warning',
        durationMs: Math.max(50, Date.now() - start),
        summary:
          aiStatus === 'completed'
            ? `Verified ${mergedFindings.length} finding(s)${
                verifiedResult.rejectedBySecondPassCount + verifiedResult.filteredLowConfidenceCount > 0
                  ? ` (${verifiedResult.rejectedBySecondPassCount + verifiedResult.filteredLowConfidenceCount} low-signal filtered)`
                  : ''
              }${contradictionGuard.blocked.length > 0 ? ` · ${contradictionGuard.blocked.length} flip-flop contradiction(s) blocked` : ''} (${promptTokens + outputTokens} tokens)`
            : `Provider degraded: ${aiError ?? 'unavailable'}`,
        issuesCount: aiFindings.length,
      },
    ];

    return {
      summary: aiSummary,
      findings: mergedFindings,
      checks,
      walkthrough,
      suggestedTests,
      dependencyIssues: depAudit.issues,
      repoHealth: repoArch.report,
      prioritizedRoadmap,
      prRiskProfile: prRiskRouting.classification,
      incrementalSummary: incrementalReconciled.incrementalSummary,
      verifiedFixedFindings: incrementalReconciled.verifiedFixedFindings,
      customPolicyActive: repoArch.trayistatsConfig.detected,
      secondPassApplied,
      filteredLowConfidenceCount:
        verifiedResult.filteredLowConfidenceCount +
        verifiedResult.rejectedBySecondPassCount +
        precisionCalibrated.suppressed.length +
        contradictionGuard.blocked.length +
        incrementalReconciled.incrementalSummary.suppressedDismissedCount,
      qualityScore: scoreResult.score,
      algorithmVersion: scoreResult.algorithmVersion,
      countsBySeverity: scoreResult.countsBySeverity,
      breakdown,
      reviewDurationSec: durationSec,
      promptInjectionDetected: staticResult.promptInjectionDetected,
      aiStatus,
      aiError,
      modelUsed,
      tokenUsage: { promptTokens, outputTokens },
      memoryTelemetry,
      memoryCapsule: updatedCapsule,
      recommendationDecisions: updatedDecisions,
      brainInsights,
    };
  };

  // Hard Analyze ALWAYS bypasses the SHA cache and overwrites it only when AI + Pass-2 completed cleanly
  const isCleanCacheable = (res) => {
    if (res.aiStatus !== 'completed') return false;
    const hasAiFindings = res.findings.some((f) => f.source === 'gemini');
    const pass2Expected = payload.enableTwoPassVerification !== false && hasAiFindings && !res.memoryTelemetry?.cacheHit;
    return !pass2Expected || res.secondPassApplied;
  };

  if (scanMode === 'hard') {
    const freshResult = await executePipeline();
    if (isCleanCacheable(freshResult)) {
      geminiQuotaGovernor.setCachedReview(cacheKey, freshResult);
    }
    return { result: freshResult, cacheHit: false };
  }

  const cachedRun = await geminiQuotaGovernor.runWithCache(cacheKey, executePipeline, {
    shouldCache: isCleanCacheable,
  });
  if (cachedRun.cacheHit && cachedRun.result.memoryTelemetry) {
    cachedRun.result = {
      ...cachedRun.result,
      memoryTelemetry: {
        ...cachedRun.result.memoryTelemetry,
        cacheHit: true,
        unchangedFilesSkipped: Math.max(1, cachedRun.result.memoryTelemetry.unchangedFilesSkipped),
        estimatedTokensSaved: Math.max(
          cachedRun.result.memoryTelemetry.estimatedTokensSaved,
          Math.round((payload.codeOrDiff || '').length / 4),
        ),
        savingsPct: 100,
      },
    };
  }
  return cachedRun;
}

async function runGitHubTargetReviewPipeline(
  parsedRepo,
  payload,
  accessToken,
  onStage,
  onPreviewFindings,
  abortSignal,
) {
  const start = Date.now();
  const scanMode = payload.scanMode === 'hard' ? 'hard' : 'smart_delta';
  onStage?.('fetching_github', `Fetching PR/branch diff & configs from GitHub (${parsedRepo.owner}/${parsedRepo.repo})`);
  const [repoMeta, codeCtx] = await Promise.all([
    fetchGitHubRepoMetadata(parsedRepo.owner, parsedRepo.repo, accessToken),
    fetchGitHubCodeForAnalysis({
      owner: parsedRepo.owner,
      repo: parsedRepo.repo,
      prNumber: payload.prNumber,
      branch: payload.branch,
      accessToken,
    }),
  ]);

  const targetType =
    codeCtx.targetType === 'repo_branch' || !payload.prNumber ? 'repo_branch' : 'pull_request';
  const repoId = `gh-${parsedRepo.owner}-${parsedRepo.repo}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  const prId =
    targetType === 'repo_branch'
      ? `gh-branch-${repoId}-${codeCtx.sourceBranch.replace(/[^a-zA-Z0-9_-]/g, '-')}`
      : `gh-pr-${repoId}-${codeCtx.prNumber}`;
  const repoKey = normalizeRepoKey(repoMeta.fullName);
  const existingCapsule = durableMemoryStore.getCapsule(repoKey);
  const preMergedDecisions = mergeDecisionLedgers(
    durableMemoryStore.getDecisions(repoKey),
    payload.recommendationDecisions,
  );
  const preReconciled = reconcileDecisionsAgainstCode({
    decisions: preMergedDecisions,
    repoFullName: repoMeta.fullName,
    filePath: codeCtx.primaryFilePath,
    codeOrDiff: codeCtx.combinedDiff,
  });
  const activeDecisions = preReconciled.updatedDecisions;
  if (preReconciled.newlyAppliedCount > 0) {
    durableMemoryStore.setDecisions(repoKey, activeDecisions);
  }

  const brainCompilation = selectAndCompileBrainPrompt({
    files: [
      ...codeCtx.files.map((f) => ({ path: f.path, content: f.patch || '' })),
      ...(codeCtx.surroundingFiles || []).map((sf) => ({ path: sf.path, content: sf.content || '' })),
    ],
    brain: payload.brain,
  });

  const rulesetSignature = computeRulesetSignature({
    enabledRuleIds: payload.enabledRuleIds,
    learnedRules: payload.learnedRules,
    recommendationDecisions: activeDecisions,
    customGuidelines: payload.customGuidelines,
    brainSignature: brainCompilation.brainSignature,
    minConfidenceThreshold: payload.minConfidenceThreshold,
    enableTwoPassVerification: payload.enableTwoPassVerification,
  });

  const cacheKey = geminiQuotaGovernor.computeReviewCacheKey({
    kind: 'github_target_v2',
    scanMode,
    targetType,
    repoFullName: repoMeta.fullName,
    targetKey:
      targetType === 'repo_branch'
        ? `branch@${codeCtx.sourceBranch}`
        : `pr#${codeCtx.prNumber}`,
    headSha: codeCtx.headSha || codeCtx.sourceBranch,
    diffHash: crypto.createHash('sha256').update(codeCtx.combinedDiff).digest('hex').slice(0, 24),
    model: payload.model || process.env.GEMINI_DEFAULT_MODEL || 'gemini-4-hydrogen',
    thinkingLevel: payload.thinkingLevel || 'LOW',
    rulesetSignature,
  });

  const executeGitHubPipeline = async () => {
    onStage?.(
      'static_scan',
      scanMode === 'hard'
        ? `Running Hard Analyze deep static, Code Doctor & architecture scan on ${codeCtx.files.length} file(s)`
        : `Running Smart Delta static, secret & dependency audit on ${codeCtx.files.length} file(s)`,
    );
    const riskBudget = budgetDiffByRiskPriority(codeCtx.combinedDiff, 60_000);
    const staticResult = runStaticAnalysis({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: repoMeta.name,
      filePath: codeCtx.primaryFilePath,
      codeOrDiff: riskBudget.budgetedDiff,
      enabledRuleIds: payload.enabledRuleIds,
    });

    const depAudit = runDependencySecretLicenseAudit({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: repoMeta.name,
      packageJsonRaw: codeCtx.packageJsonRaw,
      codeOrDiff: riskBudget.budgetedDiff,
    });

    const sourceFileMap = new Map();
    for (const f of codeCtx.files) {
      if (f.patch) sourceFileMap.set(f.path, f.patch);
    }
    for (const sf of codeCtx.surroundingFiles || []) {
      if (sf.content) sourceFileMap.set(sf.path, sf.content);
    }

    const tsconfigEntry = (codeCtx.repoConfigs || []).find(
      (c) => c.path === 'tsconfig.json' || c.path === 'jsconfig.json',
    );
    const trayistatsConfigEntry = (codeCtx.repoConfigs || []).find(
      (c) => c.path === '.trayistats.yml' || c.path === '.trayistats.yaml',
    );
    const prismaSchemaEntry = (codeCtx.repoConfigs || []).find(
      (c) => c.path === 'prisma/schema.prisma',
    );
    if (prismaSchemaEntry?.content) {
      sourceFileMap.set(prismaSchemaEntry.path, prismaSchemaEntry.content);
    }

    const repoArch = analyzeRepositoryStructure({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: repoMeta.name,
      isFullBranchAudit: !payload.prNumber,
      treeEntries: codeCtx.repoTree,
      sourceFiles: Array.from(sourceFileMap.entries()).map(([path, content]) => ({ path, content })),
      touchedPaths: codeCtx.files.map((f) => f.path),
      packageJsonRaw: codeCtx.packageJsonRaw,
      tsconfigRaw: tsconfigEntry?.content ?? null,
      trayistatsConfigRaw: trayistatsConfigEntry?.content ?? null,
      enabledRuleIds: payload.enabledRuleIds,
    });

    const deepDomain = runDeepDomainAnalysis({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: repoMeta.name,
      files: codeCtx.files.map((f) => ({ path: f.path, contentOrPatch: f.patch || '' })),
    });

    // Extract full enclosing function/class scopes around every modified diff hunk
    const enclosingCtx = extractEnclosingCodeWindows({
      changedFiles: codeCtx.files.map((f) => ({ path: f.path, patch: f.patch })),
      fullSourceFiles: codeCtx.surroundingFiles || [],
    });

    const prRiskRouting = classifyPullRequestRiskAndSpecialists({
      files: codeCtx.files.map((f) => ({ path: f.path, patch: f.patch })),
      prTitle: codeCtx.title,
      trayistatsConfig: repoArch.trayistatsConfig,
      enclosingWindowsCount: enclosingCtx.windows.length,
    });

    const combinedStaticPreview = mergeAndDeduplicateFindings(
      [...staticResult.findings, ...depAudit.findings, ...repoArch.findings, ...deepDomain.findings],
      [],
    );
    if (combinedStaticPreview.length > 0) {
      onPreviewFindings?.(combinedStaticPreview.slice(0, 12));
    }

    // Cross-file caller/callee blast radius extraction
    const symbolBlastRadius = buildCrossFileSymbolContext({
      changedFiles: codeCtx.files.map((f) => ({ path: f.path, patch: f.patch })),
      repoContextFiles: codeCtx.surroundingFiles || [],
    });

    const surroundingRaw = [
      enclosingCtx.promptBlock,
      symbolBlastRadius.promptBlock,
      ...(codeCtx.surroundingFiles || []).map(
        (f) => `// === Full File Context: ${f.path} ===\n${f.content}`,
      ),
    ]
      .filter(Boolean)
      .join('\n\n');
    const repoConfigsRaw = (codeCtx.repoConfigs || [])
      .map((c) => `// === Repo Config: ${c.path} ===\n${c.content}`)
      .join('\n\n');

    const sanitizedSurrounding = surroundingRaw
      ? sanitizeUntrustedCode(surroundingRaw).sanitized
      : undefined;
    const sanitizedConfigs = repoConfigsRaw
      ? sanitizeUntrustedCode(repoConfigsRaw).sanitized
      : undefined;
    const sanitizedEnclosing = enclosingCtx.promptBlock
      ? sanitizeUntrustedCode(enclosingCtx.promptBlock).sanitized
      : undefined;

    const precisionProfile = computeRepoPrecisionProfile({
      repoFullName: repoMeta.fullName,
      decisions: activeDecisions,
      baseConfidenceFloor: payload.minConfidenceThreshold ?? 0.65,
    });
    const precisionCalibrationPrompt = formatPrecisionProfileForPrompt(precisionProfile);

    // Per-file Git Blob-SHA cache lookup (skips unchanged files across branches/rebases at 0 LLM tokens)
    const blobPartition =
      scanMode !== 'hard' && codeCtx.files.length > 0
        ? blobFindingCache.partitionFilesByBlobCache({
            files: codeCtx.files.map((f) => ({
              path: f.path,
              content: f.patch || '',
            })),
            rulesetSignature,
            prId,
            prNumber: codeCtx.prNumber,
            repoId,
            repoName: repoMeta.name,
          })
        : null;

    const deltaDecision = evaluateSmartDeltaDecision({
      scanMode,
      capsule: existingCapsule,
      filePath: codeCtx.primaryFilePath,
      codeOrDiff: staticResult.sanitizedContext,
      rulesetSignature,
    });
    const memoryCapsulePrompt = formatMemoryCapsuleForPrompt(existingCapsule);
    const recommendationDecisionsPrompt = formatRecommendationLedgerForPrompt({
      decisions: activeDecisions,
      repoFullName: repoMeta.fullName,
      filePath: codeCtx.primaryFilePath,
      codeOrDiff: deltaDecision.deltaPayload || staticResult.sanitizedContext,
    });
    const staticFindingsDigest = formatStaticFindingsDigestForPrompt(combinedStaticPreview);

    // CONCEPT: Hybrid Vector RAG — retrieve top-3 relevant repo chunks (pgvector + BM25 RRF)
    // before prompting the LLM, then index the current sanitized file for future reviews.
    const ragHits = await vectorRagStore.hybridSearch({
      query: `${payload.filePath}\n${(deltaDecision.deltaPayload || staticResult.sanitizedContext).slice(0, 600)}`,
      repoId: repoKey,
      topK: 3,
    });
    const ragContextPrompt = formatRagContextForPrompt(ragHits);
    await vectorRagStore.upsertDocument({
      docId: payload.filePath,
      repoId: repoKey,
      filePath: payload.filePath,
      content: staticResult.sanitizedContext,
    });

    let aiSummary = '';
    let aiFindings = [];
    let aiWalkthrough;
    let suggestedTests = [];
    let aiStatus = 'completed';
    let aiError = null;
    let modelUsed = payload.model || process.env.GEMINI_DEFAULT_MODEL || 'gemini-4-hydrogen';
    let keySlotUsed = null;
    let promptTokens = 0;
    let outputTokens = 0;
    let usedReplayHit = false;

    const allFilesBlobCached =
      Boolean(blobPartition) &&
      blobPartition.cachedFiles.length > 0 &&
      blobPartition.uncachedFiles.length === 0;

    if (allFilesBlobCached && blobPartition) {
      usedReplayHit = true;
      onStage?.(
        'ai_review',
        `Blob-SHA Cache Hit: all ${blobPartition.cachedFiles.length} file(s) unchanged (~${blobPartition.estimatedTokensSaved} tokens saved)`,
      );
      aiFindings = blobPartition.replayedFindings.filter((f) => f.source === 'gemini');
      modelUsed = blobPartition.cachedFiles[0]?.modelUsed || modelUsed;
      aiSummary = `Per-File Git Blob-SHA Cache Hit: all ${blobPartition.cachedFiles.length} changed file(s) matched verified blob fingerprints (${modelUsed}), replaying ${aiFindings.length + combinedStaticPreview.length} finding(s) at 0 LLM tokens.`;
    } else if (deltaDecision.shouldSkipAiCall && Array.isArray(deltaDecision.replayedFindings)) {
      usedReplayHit = true;
      onStage?.(
        'ai_review',
        `Smart Delta Memory Hit: diff fingerprint unchanged (${deltaDecision.estimatedTokensSaved} tokens saved)`,
      );
      aiFindings = deltaDecision.replayedFindings
        .filter((f) => f.source === 'gemini')
        .map((f) => ({
          ...f,
          prId,
          prNumber: codeCtx.prNumber,
          repoId,
          repoName: repoMeta.name,
        }));
      aiWalkthrough = deltaDecision.replayedWalkthrough;
      suggestedTests = deltaDecision.replayedSuggestedTests || [];
      modelUsed = deltaDecision.replayedModelUsed || existingCapsule?.lastModelUsed || modelUsed;
      keySlotUsed = deltaDecision.replayedKeySlotUsed ?? existingCapsule?.lastKeySlotUsed ?? null;
      aiSummary =
        deltaDecision.replayedSummary ||
        `Smart Delta Memory Capsule hit: ${repoMeta.fullName} diff fingerprint is unchanged (${modelUsed}). Preserved ${combinedStaticPreview.length + aiFindings.length} consistent finding(s) with 0 AI tokens spent.`;
    } else {
      if (abortSignal?.aborted) {
        throw new Error('Review job superseded by newer commit');
      }

      // If some files hit Blob-SHA cache, send only uncached files to Gemini and merge cached findings
      const partialBlobHit =
        Boolean(blobPartition) &&
        blobPartition.cachedFiles.length > 0 &&
        blobPartition.uncachedFiles.length > 0;
      const diffForAi = partialBlobHit
        ? sanitizeUntrustedCode(
            blobPartition.uncachedFiles
              .map((u) => `// === File: ${u.path} ===\n${u.content}`)
              .join('\n\n'),
          ).sanitized
        : deltaDecision.deltaPayload || staticResult.sanitizedContext;
      const validPathsForAi = partialBlobHit
        ? blobPartition.uncachedFiles.map((u) => u.path)
        : codeCtx.files.map((f) => f.path);

      onStage?.(
        'ai_review',
        scanMode === 'hard'
          ? `Running Hard Analyze deep full-context AI review (${modelUsed})`
          : partialBlobHit
            ? `Blob-SHA skipped ${blobPartition.cachedFiles.length} file(s); reviewing ${blobPartition.uncachedFiles.length} changed file(s) (${modelUsed})`
            : `Running Smart Delta AI review (${modelUsed} · ${deltaDecision.savingsPct}% token reduction)`,
      );
      try {
        const geminiResult = await runGeminiCodeReview({
          prId,
          prNumber: codeCtx.prNumber,
          repoId,
          repoName: repoMeta.fullName,
          prTitle: codeCtx.title,
          filePath: validPathsForAi[0] || codeCtx.primaryFilePath,
          validFilePaths: validPathsForAi,
          sanitizedDiff: diffForAi,
          sanitizedSurroundingContext: sanitizedSurrounding
            ? sanitizedSurrounding.slice(0, 12_000)
            : undefined,
          sanitizedRepoConfigs: sanitizedConfigs,
          repoArchitectureSummary: repoArch.promptSummary,
          memoryCapsulePrompt: [memoryCapsulePrompt, ragContextPrompt].filter(Boolean).join('\n\n'),
          staticFindingsDigest,
          scanMode,
          ciSignals: codeCtx.ciSignals,
          customGuidelines: payload.customGuidelines,
          learnedRules: payload.learnedRules,
          recommendationDecisionsPrompt,
          precisionCalibrationPrompt: precisionCalibrationPrompt || undefined,
          specialistRubricPrompt: prRiskRouting.specialistRubricPrompt || undefined,
          customPolicyPrompt: repoArch.customPolicyPrompt || undefined,
          brainPromptBlock: brainCompilation.promptBlock || undefined,
          enclosingContextPrompt: sanitizedEnclosing,
          model: payload.model,
          thinkingLevel: payload.thinkingLevel,
        });
        aiSummary = geminiResult.summary;
        aiFindings = partialBlobHit
          ? [
              ...blobPartition.replayedFindings.filter((f) => f.source === 'gemini'),
              ...geminiResult.findings,
            ]
          : geminiResult.findings;
        aiWalkthrough = geminiResult.walkthrough;
        suggestedTests = geminiResult.suggestedTests;
        modelUsed = geminiResult.modelUsed;
        keySlotUsed = geminiResult.keySlotUsed || null;
        promptTokens = geminiResult.promptTokens;
        outputTokens = geminiResult.outputTokens;
      } catch (err) {
        aiStatus = 'degraded';
        aiError = formatConciseAiNotice(err);
        aiSummary = `Static analysis scanned ${codeCtx.files.length} file(s) from ${repoMeta.fullName} and found ${staticResult.findings.length} deterministic issue(s). AI notice: ${aiError}`;
      }
    }

    const candidateFindings = mergeAndDeduplicateFindings(
      [...staticResult.findings, ...depAudit.findings, ...repoArch.findings, ...deepDomain.findings],
      aiFindings,
    );

    let secondPassApplied = false;
    let pass2FallbackDegraded = false;
    let verdicts = null;
    const shouldRunPass2 =
      !usedReplayHit &&
      payload.enableTwoPassVerification !== false &&
      aiStatus === 'completed' &&
      aiFindings.length > 0 &&
      candidateFindings.length > 0;

    if (shouldRunPass2 && !abortSignal?.aborted) {
      onStage?.('verifying', 'Running Pass-2 self-verification against full-file context');
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        if (abortSignal?.aborted) break;
        try {
          const pass2 = await runSecondPassVerification({
            repoName: repoMeta.fullName,
            sanitizedDiff: staticResult.sanitizedContext,
            sanitizedSurroundingContext: sanitizedSurrounding,
            learnedRules: payload.learnedRules,
            recommendationDecisionsPrompt,
            findings: candidateFindings,
            model: payload.model,
          });
          verdicts = pass2.verdicts;
          secondPassApplied = true;
          pass2FallbackDegraded = false;
          promptTokens += pass2.promptTokens;
          outputTokens += pass2.outputTokens;
          break;
        } catch {
          secondPassApplied = false;
          if (attempt === 2) {
            pass2FallbackDegraded = true;
          }
        }
      }
    }

    const effectiveConfidenceFloor = pass2FallbackDegraded
      ? Math.max(payload.minConfidenceThreshold ?? 0.65, 0.78)
      : (payload.minConfidenceThreshold ?? 0.65);

    const verifiedResult = usedReplayHit
      ? {
          accepted: candidateFindings,
          filteredLowConfidenceCount: 0,
          rejectedBySecondPassCount: 0,
        }
      : applyVerificationAndConfidence(
          candidateFindings,
          verdicts,
          effectiveConfidenceFloor,
        );
    const precisionCalibrated = applyPrecisionCalibration({
      findings: verifiedResult.accepted,
      profile: precisionProfile,
    });
    const contradictionGuard = filterContradictoryFindings({
      findings: precisionCalibrated.accepted,
      decisions: activeDecisions,
      repoFullName: repoMeta.fullName,
      filePath: codeCtx.primaryFilePath,
    });
    const originScopedFindings = tagFindingOriginScope(
      contradictionGuard.accepted,
      codeCtx.files.map((f) => ({ path: f.path, patch: f.patch })),
    );
    const incrementalReconciled = reconcileIncrementalPrReview({
      previousCapsule: existingCapsule,
      currentHeadSha: codeCtx.headSha,
      touchedFiles: codeCtx.files.map((f) => ({ path: f.path, patch: f.patch })),
      currentFindings: originScopedFindings,
      decisions: activeDecisions,
    });
    const mergedFindings = attributeFindingsToBrainRules({
      findings: incrementalReconciled.findings,
      appliedRules: brainCompilation.appliedRules,
      allRules: payload.brain?.rules,
    });
    const brainInsights = synthesizePostScanBrainInsights({
      repoFullName: repoMeta.fullName,
      scanLabel:
        targetType === 'repo_branch'
          ? `${repoMeta.fullName} @ ${codeCtx.sourceBranch}`
          : `${repoMeta.fullName} · PR #${codeCtx.prNumber}`,
      files: codeCtx.files.map((f) => ({ path: f.path, content: f.patch || '' })),
      findings: mergedFindings,
      brain: payload.brain,
      detectedTechnologies: brainCompilation.detectedTechnologies,
      appliedRules: brainCompilation.appliedRules,
      promptTokensBudgeted: brainCompilation.promptTokensBudgeted,
      routingSummary: brainCompilation.routingSummary,
    });
    const weights = payload.scoringWeights ?? DEFAULT_SCORING_WEIGHTS;
    const scoreResult = calculateQualityScore(mergedFindings, weights);
    const breakdown = calculateQualityBreakdown(mergedFindings);
    const prioritizedRoadmap = buildPrioritizedRoadmap(mergedFindings);
    const durationSec = Math.max(1, Math.round((Date.now() - start) / 1000));

    const baseWalkthrough =
      aiWalkthrough ??
      buildDeterministicWalkthrough({
        prTitle: codeCtx.title,
        files: codeCtx.files,
        findings: mergedFindings,
      });
    const walkthrough = {
      ...baseWalkthrough,
      breakingChanges: Array.from(
        new Set([...(baseWalkthrough.breakingChanges || []), ...deepDomain.breakingChangeSummaries]),
      ).slice(0, 6),
    };

    const updatedCapsule = buildOrUpdateMemoryCapsule({
      previous: existingCapsule,
      repoFullName: repoMeta.fullName,
      filePath: codeCtx.primaryFilePath,
      codeOrDiff: staticResult.sanitizedContext,
      findings: mergedFindings,
      rulesetSignature,
      summary: aiSummary,
      walkthrough,
      suggestedTests,
      aiStatus: pass2FallbackDegraded ? 'degraded' : aiStatus,
      repoArchitectureSummary: repoArch.promptSummary,
      modelUsed,
      keySlotUsed,
      scanMode,
      tokensSavedThisRun:
        deltaDecision.estimatedTokensSaved + (blobPartition?.estimatedTokensSaved ?? 0),
    });
    const canPersistBaseline = aiStatus === 'completed' && !pass2FallbackDegraded;
    if (canPersistBaseline || !existingCapsule) {
      durableMemoryStore.setCapsule(repoKey, updatedCapsule);
    }

    // Store per-file verified findings into Git Blob-SHA cache for zero-token cross-branch reuse
    if (canPersistBaseline && codeCtx.files.length > 0) {
      for (const file of codeCtx.files) {
        const fileFindings = mergedFindings.filter(
          (f) => f.filePath.toLowerCase() === file.path.toLowerCase(),
        );
        blobFindingCache.set({
          filePath: file.path,
          contentOrPatch: file.patch || '',
          rulesetSignature,
          modelUsed,
          findings: fileFindings,
        });
      }
      durableMemoryStore.persistBlobCacheSnapshot(blobFindingCache.exportSnapshot(500));
    }

    const updatedDecisions = upsertDecisionsFromFindings({
      existing: activeDecisions,
      repoFullName: repoMeta.fullName,
      defaultFilePath: codeCtx.primaryFilePath,
      findings: mergedFindings,
      modelUsed,
    });
    durableMemoryStore.setDecisions(repoKey, updatedDecisions);

    const memoryTelemetry = {
      scanMode,
      cacheHit: deltaDecision.shouldSkipAiCall,
      unchangedFilesSkipped: deltaDecision.unchangedFilesSkipped,
      changedHunksScanned: deltaDecision.changedHunksCount,
      fullCharCount: deltaDecision.fullCharCount,
      transmittedCharCount: deltaDecision.transmittedCharCount,
      estimatedTokensSaved: deltaDecision.estimatedTokensSaved,
      savingsPct: deltaDecision.savingsPct,
      servedByModel: modelUsed,
      servedByKeySlot: keySlotUsed,
      memoryCapsuleUpdated: aiStatus === 'completed',
      blockedContradictionsCount: contradictionGuard.blocked.length,
      blockedContradictionTitles: contradictionGuard.blocked.map((b) => b.finding.title).slice(0, 5),
      adoptedDecisionsCount: updatedDecisions.filter((d) => d.status === 'applied_by_dev').length,
    };

    if (!payload.prNumber && payload.branch) {
      branchSchedulerStore.markExecuted(repoMeta.fullName, payload.branch);
    }

    const checks = [
      ...staticResult.checks,
      depAudit.check,
      repoArch.check,
      deepDomain.check,
      {
        id: 'chk-memory-capsule',
        name:
          scanMode === 'hard'
            ? 'Cross-Model Memory Capsule (Hard Analyze Baseline Rebuild)'
            : 'Cross-Model Memory Capsule & Smart Delta Scanner',
        tool: 'Persistent Memory Engine',
        status: 'passed',
        durationMs: 18,
        summary:
          scanMode === 'hard'
            ? `Hard Analyze bypassed cache, scanned 100% of code (${deltaDecision.fullCharCount} chars), and rebuilt cross-model Memory Capsule`
            : `Smart Delta saved ~${deltaDecision.estimatedTokensSaved} tokens (${deltaDecision.savingsPct}% reduction · ${deltaDecision.changedHunksCount} changed hunk(s))`,
        issuesCount: 0,
      },
      {
        id: 'chk-context',
        name: 'Enclosing Scope, Repo Config & CI Context Loader',
        tool: 'GitHub Context & Scope Resolver',
        status: 'passed',
        durationMs: 110,
        summary: `Loaded ${codeCtx.surroundingFiles?.length ?? 0} full file(s), ${enclosingCtx.windows.length} enclosing scope(s), ${codeCtx.repoConfigs?.length ?? 0} repo config(s), and ${codeCtx.ciSignals?.length ?? 0} CI signal(s)`,
        issuesCount: 0,
      },
      {
        id: 'chk-gemini',
        name: `AI Structured Code Audit (${modelUsed}${keySlotUsed ? ` · ${keySlotUsed}` : ''})`,
        tool: secondPassApplied ? 'Multi-Provider Failover Pool · Two-Pass Verified' : 'Multi-Provider Failover Pool',
        status: aiStatus === 'completed' ? ('passed') : ('warning'),
        durationMs: Math.max(50, Date.now() - start),
        summary:
          aiStatus === 'completed'
            ? `Analyzed ${codeCtx.files.length} GitHub file(s); kept ${mergedFindings.length} verified finding(s) (${verifiedResult.rejectedBySecondPassCount + verifiedResult.filteredLowConfidenceCount} low-signal filtered${contradictionGuard.blocked.length > 0 ? ` · ${contradictionGuard.blocked.length} flip-flop contradiction(s) blocked` : ''}${incrementalReconciled.verifiedFixedFindings.length > 0 ? ` · ${incrementalReconciled.verifiedFixedFindings.length} verified fixed` : ''} · ${promptTokens + outputTokens} tokens)`
            : `Provider degraded: ${aiError ?? 'unavailable'}`,
        issuesCount: aiFindings.length,
      },
    ];

    return {
      targetType,
      repoMeta,
      prId,
      prNumber: codeCtx.prNumber,
      title: codeCtx.title,
      sourceBranch: codeCtx.sourceBranch,
      targetBranch: codeCtx.targetBranch,
      githubUrl: codeCtx.githubUrl,
      authorName: codeCtx.authorName,
      headSha: codeCtx.headSha,
      commits: codeCtx.commits || [],
      files: codeCtx.files,
      contextFilesCount: codeCtx.surroundingFiles?.length ?? 0,
      repoConfigsDetected: (codeCtx.repoConfigs || []).map((c) => c.path),
      ciSignalsCount: codeCtx.ciSignals?.length ?? 0,
      secondPassApplied,
      filteredLowConfidenceCount:
        verifiedResult.filteredLowConfidenceCount +
        verifiedResult.rejectedBySecondPassCount +
        precisionCalibrated.suppressed.length +
        contradictionGuard.blocked.length +
        incrementalReconciled.incrementalSummary.suppressedDismissedCount,
      walkthrough,
      suggestedTests,
      dependencyIssues: depAudit.issues,
      repoHealth: repoArch.report,
      prioritizedRoadmap,
      prRiskProfile: prRiskRouting.classification,
      incrementalSummary: incrementalReconciled.incrementalSummary,
      verifiedFixedFindings: incrementalReconciled.verifiedFixedFindings,
      customPolicyActive: repoArch.trayistatsConfig.detected,
      summary: aiSummary,
      findings: mergedFindings,
      checks,
      qualityScore: scoreResult.score,
      algorithmVersion: scoreResult.algorithmVersion,
      breakdown,
      aiStatus,
      aiError,
      modelUsed,
      reviewDurationSec: durationSec,
      promptTokens,
      outputTokens,
      promptInjectionDetected: staticResult.promptInjectionDetected,
      memoryTelemetry,
      memoryCapsule: updatedCapsule,
      recommendationDecisions: updatedDecisions,
      brainInsights,
    };
  };

  const isCleanGitHubCacheable = (res) => {
    if (res.aiStatus !== 'completed') return false;
    const hasAiFindings = res.findings.some((f) => f.source === 'gemini');
    const pass2Expected = payload.enableTwoPassVerification !== false && hasAiFindings && !res.memoryTelemetry?.cacheHit;
    return !pass2Expected || res.secondPassApplied;
  };

  if (scanMode === 'hard') {
    const freshResult = await executeGitHubPipeline();
    if (isCleanGitHubCacheable(freshResult)) {
      geminiQuotaGovernor.setCachedReview(cacheKey, freshResult);
    }
    return { result: freshResult, cacheHit: false };
  }

  const cachedRun = await geminiQuotaGovernor.runWithCache(cacheKey, executeGitHubPipeline, {
    shouldCache: isCleanGitHubCacheable,
  });
  if (cachedRun.cacheHit && cachedRun.result.memoryTelemetry) {
    cachedRun.result = {
      ...cachedRun.result,
      memoryTelemetry: {
        ...cachedRun.result.memoryTelemetry,
        cacheHit: true,
        unchangedFilesSkipped: Math.max(1, cachedRun.result.memoryTelemetry.unchangedFilesSkipped),
        estimatedTokensSaved: Math.max(
          cachedRun.result.memoryTelemetry.estimatedTokensSaved,
          Math.round((codeCtx.combinedDiff || '').length / 4),
        ),
        savingsPct: 100,
      },
    };
  }
  return cachedRun;
}

/**
 * POST /api/v1/reviews/analyze
 * Runs deterministic static analysis + prompt-injection sanitization + paced Gemini review (with SHA cache).
 */
apiRouter.post('/reviews/analyze', asyncRoute(async (req, res) => {
  const parsed = AnalyzePullRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsed.error.flatten(),
    });
  }

  const { result, cacheHit } = await runCodeReviewPipeline(parsed.data);
  return res.json({
    ok: true,
    data: {
      ...result,
      cacheHit,
    },
  });
}));

/**
 * POST /api/v1/reviews/enqueue
 * Non-blocking 202 Accepted queue ingestion endpoint for high-burst PR review workloads.
 * Coalesces duplicate queued PR jobs and executes smoothly under bounded concurrency + quota pacing.
 */
apiRouter.post('/reviews/enqueue', (req, res) => {
  const parsed = AnalyzePullRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsed.error.flatten(),
    });
  }

  const priority = parsePriority(req.body?.priority, 'high');
  const payload = parsed.data;

  try {
    const queued = reviewQueue.enqueueTask({
      repository: payload.repoName,
      prNumber: payload.prNumber,
      prTitle: payload.prTitle,
      priority,
      coalesceKey: `${payload.repoName.toLowerCase()}#${payload.prNumber}`,
      handler: async (ctx) => {
        const { result, cacheHit } = await runCodeReviewPipeline(
          payload,
          ctx.setStage,
          ctx.setPreviewFindings,
          ctx.signal,
        );
        return { data: result, cacheHit };
      },
    });

    return res.status(202).json({
      ok: true,
      data: {
        jobId: queued.job.id,
        status: queued.job.status,
        priority: queued.job.priority,
        position: queued.position,
        supersededCount: queued.supersededCount,
        estimatedWaitMs: queued.estimatedWaitMs,
        queueDepth: reviewQueue.getDepth(),
        streamUrl: `/api/v1/jobs/${queued.job.id}/stream`,
        statusUrl: `/api/v1/jobs/${queued.job.id}`,
      },
    });
  } catch (err) {
    if (err instanceof QueueFullError) {
      res.setHeader('Retry-After', String(err.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: err.message,
        retryAfterSec: err.retryAfterSec,
      });
    }
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to enqueue review job.',
    });
  }
});

// Mount modular job queue, SSE streaming, memory ledger, precision calibration, schedule, and alert routers
apiRouter.use(createJobRouter(resolveGitHubSessionId));
apiRouter.use(createScheduleAndAlertRouter());
apiRouter.use(createMemoryRouter(mergeDecisionLedgers));

/**
 * GET /api/v1/system/status
 * Real-time status endpoint: live GitHub /rate_limit (0 quota cost) + live server-observed Gemini telemetry.
 */
apiRouter.get('/system/status', asyncRoute(async (req, res) => {
  const session = getGitHubSession(resolveGitHubSessionId(req));
  const force = req.query.sync === 'true';
  await syncGitHubRateLimit(session?.accessToken, force);
  const gh = githubQuotaGovernor.getSnapshot(session?.accessToken);
  const gm = geminiQuotaGovernor.getSnapshot();
  const qm = reviewQueue.getMetrics();

  return res.json({
    ok: true,
    data: {
      githubAuthenticated: Boolean(session?.accessToken),
      githubQuota: gh,
      geminiPacer: gm,
      queueMetrics: qm,
      blobCache: blobFindingCache.getTelemetry(),
      durability: durableMemoryStore.getTelemetry(),
      health: getProviderHealth(reviewQueue.getDepth(), reviewQueue.getProcessedCount()),
    },
  });
}));

/**
 * GET /api/v1/system/stability-audit
 * Runs live deterministic verification across repeat consistency, anti-contradiction accuracy,
 * Smart Delta token compaction, restart durability, and scale bounds.
 */
apiRouter.get('/system/stability-audit', (_req, res) => {
  const report = runStabilityAndScaleAudit();
  return res.json({
    ok: true,
    data: report,
  });
});

/**
 * GET /api/v1/admin/ai/health
 * Returns live server-side Gemini provider telemetry, queue metrics, and real-time GitHub quota status.
 */
apiRouter.get('/admin/ai/health', asyncRoute(async (req, res) => {
  const session = getGitHubSession(resolveGitHubSessionId(req));
  const force = req.query.sync === 'true';
  await syncGitHubRateLimit(session?.accessToken, force);
  return res.json({
    ok: true,
    data: {
      health: getProviderHealth(reviewQueue.getDepth(), reviewQueue.getProcessedCount()),
      githubAuthenticated: Boolean(session?.accessToken),
      queueMetrics: reviewQueue.getMetrics(),
      githubQuota: githubQuotaGovernor.getSnapshot(session?.accessToken),
      geminiPacer: geminiQuotaGovernor.getSnapshot(),
      supportedModels: SUPPORTED_GEMINI_MODELS,
      scoringAlgorithmVersion: SCORE_ALGORITHM_VERSION,
      defaultWeights: DEFAULT_SCORING_WEIGHTS,
      jobs: reviewQueue.listJobs(15),
    },
  });
}));

/**
 * POST /api/v1/admin/ai/test
 * Executes a real server-side connectivity check against Gemini.
 */
apiRouter.post('/admin/ai/test', asyncRoute(async (req, res) => {
  const parsed = TestAiConnectionSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ ok: false, error: 'Invalid model parameter' });
  }
  const result = await testGeminiConnection(parsed.data.model);
  return res.status(result.ok ? 200 : 502).json({
    ok: result.ok,
    data: result,
  });
}));

/**
 * POST /api/v1/webhooks/github
 * Real GitHub webhook receiver with HMAC-SHA256 signature verification,
 * Zod payload validation, idempotent delivery deduplication, and async queueing.
 */
apiRouter.post('/webhooks/github', (req, res) => {
  const deliveryId = String(req.header('x-github-delivery') || '').trim();
  const eventName = String(req.header('x-github-event') || 'pull_request').trim();
  const signature = req.header('x-hub-signature-256');
  const rawBody = (req).rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

  if (!deliveryId || deliveryId.length > 128) {
    return res.status(400).json({ ok: false, error: 'Missing or invalid X-GitHub-Delivery header' });
  }

  const secret = getWebhookSecret();
  const verified = verifyGitHubSignature(rawBody, signature, secret);

  const payloadCheck = GitHubWebhookPayloadSchema.safeParse(req.body);
  const repoName = payloadCheck.success ? payloadCheck.data.repository.name : 'unknown-repo';
  const prNum = payloadCheck.success ? payloadCheck.data.number : undefined;

  if (!verified) {
    webhookStore.record({
      deliveryId,
      event: eventName,
      repository: repoName,
      prNumber: prNum,
      signatureVerified: false,
      status: 'rejected_signature',
      receivedAt: new Date().toISOString(),
    });
    return res.status(401).json({
      ok: false,
      error: 'Webhook HMAC-SHA256 signature verification failed',
    });
  }

  if (!payloadCheck.success) {
    return res.status(400).json({
      ok: false,
      error: 'Invalid GitHub webhook payload',
      details: payloadCheck.error.flatten(),
    });
  }

  const { duplicate, delivery } = webhookStore.record({
    deliveryId,
    event: `${eventName}.${payloadCheck.data.action}`,
    repository: payloadCheck.data.repository.name,
    prNumber: payloadCheck.data.number,
    signatureVerified: true,
    status: 'queued',
    receivedAt: new Date().toISOString(),
  });

  if (duplicate) {
    return res.status(200).json({
      ok: true,
      duplicate: true,
      message: `Delivery ${deliveryId} was already processed (idempotent skip).`,
      delivery,
    });
  }

  try {
    const job = reviewQueue.enqueue({
      deliveryId,
      repository: payloadCheck.data.repository.name,
      prNumber: payloadCheck.data.number,
      prTitle: payloadCheck.data.pull_request.title,
      priority: 'normal',
    });

    return res.status(202).json({
      ok: true,
      duplicate: false,
      message: 'Webhook verified and pull request review job queued asynchronously.',
      delivery,
      job,
    });
  } catch (err) {
    if (err instanceof QueueFullError) {
      res.setHeader('Retry-After', String(err.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: err.message,
        retryAfterSec: err.retryAfterSec,
      });
    }
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to enqueue webhook job.',
    });
  }
});

/**
 * GET /api/v1/integrations/github/deliveries
 * Lists recent webhook delivery verifications and deduplication events.
 */
apiRouter.get('/integrations/github/deliveries', (_req, res) => {
  return res.json({
    ok: true,
    data: {
      webhookConfigured: Boolean(process.env.GITHUB_WEBHOOK_SECRET),
      githubAppConfigured: Boolean(process.env.GITHUB_APP_ID && process.env.GITHUB_APP_PRIVATE_KEY),
      deliveries: webhookStore.listRecent(25),
      jobs: reviewQueue.listJobs(15),
    },
  });
});

/**
 * POST /api/v1/integrations/github/webhook-test
 * Exercises real server-side HMAC-SHA256 signing, signature verification, deduplication, and queueing.
 */
apiRouter.post('/integrations/github/webhook-test', (req, res) => {
  const parsed = TestWebhookRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ ok: false, error: 'Invalid test payload', details: parsed.error.flatten() });
  }

  const { deliveryId, repository, prNumber, prTitle, simulateBadSignature } = parsed.data;
  const bodyObj = {
    action: 'opened',
    number: prNumber,
    repository: { name: repository, full_name: `techplatform/${repository}` },
    pull_request: {
      title: prTitle,
      head: { ref: `feature/pr-${prNumber}` },
      base: { ref: 'develop' },
      user: { login: 'github-app-bot' },
    },
  };
  const rawBody = Buffer.from(JSON.stringify(bodyObj), 'utf8');
  const secret = getWebhookSecret();
  const signature = simulateBadSignature
    ? 'sha256=0000000000000000000000000000000000000000000000000000000000000000'
    : computeGitHubSignature(rawBody, secret);

  const verified = verifyGitHubSignature(rawBody, signature, secret);
  if (!verified) {
    const rec = webhookStore.record({
      deliveryId,
      event: 'pull_request.opened',
      repository,
      prNumber,
      signatureVerified: false,
      status: 'rejected_signature',
      receivedAt: new Date().toISOString(),
    });
    return res.status(200).json({
      ok: true,
      verified: false,
      duplicate: false,
      message: 'HMAC-SHA256 signature rejected as expected (tampered payload/signature blocked).',
      delivery: rec.delivery,
    });
  }

  const { duplicate, delivery } = webhookStore.record({
    deliveryId,
    event: 'pull_request.opened',
    repository,
    prNumber,
    signatureVerified: true,
    status: 'processed',
    receivedAt: new Date().toISOString(),
  });

  const job = duplicate
    ? null
    : reviewQueue.enqueue({ deliveryId, repository, prNumber, prTitle });

  return res.json({
    ok: true,
    verified: true,
    duplicate,
    message: duplicate
      ? `Idempotency guard active: duplicate delivery '${deliveryId}' ignored.`
      : `Signature verified (HMAC-SHA256) and review job '${job?.id}' queued.`,
    delivery,
    job,
  });
});

function resolveGitHubSessionId(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length >= 16) return token;
  }
  return parseCookieValue(req.headers.cookie, 'gh_session');
}

/**
 * GET /api/v1/github/status
 * Reports GitHub OAuth setup status and currently connected GitHub user (no secrets leaked).
 */
apiRouter.get('/github/status', (req, res) => {
  const sessionId = resolveGitHubSessionId(req);
  const session = getGitHubSession(sessionId);
  return res.json({
    ok: true,
    data: {
      oauthConfigured: isGitHubOAuthConfigured(),
      connected: Boolean(session),
      user: session?.user ?? null,
      callbackUrl: getGitHubCallbackUrl(),
    },
  });
});

/**
 * GET /api/v1/github/auth/url
 * Constructs the GitHub OAuth authorization URL with a single-use CSRF state token.
 */
apiRouter.get('/github/auth/url', (_req, res) => {
  if (!isGitHubOAuthConfigured()) {
    return res.status(400).json({
      ok: false,
      error:
        'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in AI Studio Secrets.',
      callbackUrl: getGitHubCallbackUrl(),
    });
  }
  try {
    const { url, callbackUrl, pollToken } = buildGitHubAuthorizeUrl();
    return res.json({ ok: true, data: { url, callbackUrl, pollToken } });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to construct GitHub OAuth URL.',
    });
  }
});

/**
 * POST /api/v1/github/auth/poll
 * Single-use handoff check so the originating tab signs in automatically even if GitHub COOP severs window.opener.
 */
apiRouter.post('/github/auth/poll', (req, res) => {
  const pollToken = typeof req.body?.pollToken === 'string' ? req.body.pollToken.trim() : '';
  if (pollToken.length < 32 || pollToken.length > 256) {
    return res.status(400).json({ ok: false, error: 'Invalid OAuth poll token.' });
  }
  const completed = consumeCompletedOAuthPoll(pollToken);
  if (!completed) {
    return res.json({ ok: true, data: { status: 'pending' } });
  }
  if (completed.status === 'error') {
    return res.json({ ok: true, data: { status: 'error', error: completed.error } });
  }
  res.setHeader(
    'Set-Cookie',
    buildGitHubSessionCookieHeader({
      sessionId: completed.sessionId,
      isHttps: isOAuthRequestHttps(req),
    }),
  );
  return res.json({
    ok: true,
    data: {
      status: 'completed',
      user: completed.user,
      sessionToken: completed.sessionId,
    },
  });
});

/**
 * POST /api/v1/github/disconnect
 * Clears the server-side GitHub OAuth session and removes the session cookie.
 */
apiRouter.post('/github/disconnect', (req, res) => {
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith !== 'XMLHttpRequest' && !req.headers.authorization) {
    return res.status(403).json({ ok: false, error: 'Missing required CSRF protection header.' });
  }
  const sessionId = resolveGitHubSessionId(req);
  deleteGitHubSession(sessionId);
  res.setHeader(
    'Set-Cookie',
    buildGitHubSessionCookieHeader({
      sessionId: '',
      isHttps: isOAuthRequestHttps(req),
      maxAgeSec: 0,
    }),
  );
  return res.json({ ok: true, message: 'Disconnected GitHub account.' });
});

/**
 * GET /api/v1/github/repos
 * Lists repositories accessible to the connected GitHub OAuth account (public + private).
 */
apiRouter.get('/github/repos', async (req, res) => {
  const session = getGitHubSession(resolveGitHubSessionId(req));
  if (!session) {
    return res.status(401).json({
      ok: false,
      error: 'Connect your GitHub account first to browse your personal and private repositories.',
    });
  }
  try {
    const repos = await fetchUserGitHubRepos(session.accessToken);
    return res.json({ ok: true, data: { repos, user: session.user } });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to fetch GitHub repositories.',
    });
  }
});

/**
 * GET /api/v1/github/users/:username/repos
 * Fetches public repositories for any GitHub username or organization (works immediately without OAuth).
 */
apiRouter.get('/github/users/:username/repos', async (req, res) => {
  const username = typeof req.params.username === 'string' ? req.params.username : '';
  const session = getGitHubSession(resolveGitHubSessionId(req));
  try {
    const repos = await fetchGitHubReposByUsername(username, session?.accessToken);
    return res.json({ ok: true, data: { username: username.trim().replace(/^@/, ''), repos } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to fetch repositories for that GitHub username.';
    return res.status(msg.includes('valid GitHub username') ? 400 : 404).json({
      ok: false,
      error: msg,
    });
  }
});

/**
 * GET /api/v1/github/repo-info?repo=owner/name
 * Fetches real repository metadata & open pull requests (works for public repos or authorized private repos).
 */
apiRouter.get('/github/repo-info', async (req, res) => {
  const rawRepo = typeof req.query.repo === 'string' ? req.query.repo : '';
  const parsed = parseGitHubRepoInput(rawRepo);
  if (!parsed) {
    return res.status(400).json({
      ok: false,
      error: 'Enter a valid GitHub repository like "owner/repo" or "https://github.com/owner/repo".',
    });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));
  try {
    const [repo, pulls] = await Promise.all([
      fetchGitHubRepoMetadata(parsed.owner, parsed.repo, session?.accessToken),
      fetchGitHubRepoPulls(parsed.owner, parsed.repo, session?.accessToken).catch(() => []),
    ]);
    return res.json({ ok: true, data: { repo, pulls } });
  } catch (err) {
    return res.status(404).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to access GitHub repository.',
    });
  }
});

/**
 * POST /api/v1/github/analyze
 * Fetches real files or PR diffs from GitHub, runs static analysis + Gemini structured audit, and scores it.
 */
apiRouter.post('/github/analyze', async (req, res) => {
  const parsedBody = AnalyzeGitHubTargetSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  const parsedRepo = parseGitHubRepoInput(parsedBody.data.repoInput);
  if (!parsedRepo) {
    return res.status(400).json({
      ok: false,
      error: 'Enter a valid GitHub repository like "owner/repo" or "https://github.com/owner/repo".',
    });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));

  try {
    const { result, cacheHit } = await runGitHubTargetReviewPipeline(
      parsedRepo,
      parsedBody.data,
      session?.accessToken,
    );
    return res.json({
      ok: true,
      data: {
        ...result,
        cacheHit,
      },
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to fetch and analyze GitHub repository.',
    });
  }
});

/**
 * POST /api/v1/github/analyze-async
 * Enqueues a GitHub PR or branch review into the priority queue (202 Accepted)
 * so bursts do not overload server workers or exhaust GitHub's 5,000 req/hr quota.
 */
apiRouter.post('/github/analyze-async', (req, res) => {
  const parsedBody = AnalyzeGitHubTargetSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  const parsedRepo = parseGitHubRepoInput(parsedBody.data.repoInput);
  if (!parsedRepo) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a valid GitHub repository like "owner/repo" or "https://github.com/owner/repo".',
    });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));
  const priority = parsePriority(req.body?.priority, parsedBody.data.prNumber ? 'high' : 'low');
  const repoFullName = `${parsedRepo.owner}/${parsedRepo.repo}`;
  const coalesceKey = parsedBody.data.prNumber
    ? `${repoFullName.toLowerCase()}#${parsedBody.data.prNumber}`
    : `${repoFullName.toLowerCase()}@${(parsedBody.data.branch || 'default').toLowerCase()}`;

  try {
    const queued = reviewQueue.enqueueTask({
      repository: repoFullName,
      prNumber: parsedBody.data.prNumber ?? 0,
      prTitle: parsedBody.data.prNumber
        ? `PR #${parsedBody.data.prNumber} (${repoFullName})`
        : `Branch ${parsedBody.data.branch || 'default'} (${repoFullName})`,
      priority,
      coalesceKey,
      handler: async (ctx) => {
        const { result, cacheHit } = await runGitHubTargetReviewPipeline(
          parsedRepo,
          parsedBody.data,
          session?.accessToken,
          ctx.setStage,
          ctx.setPreviewFindings,
          ctx.signal,
        );
        return { data: result, cacheHit };
      },
    });

    return res.status(202).json({
      ok: true,
      data: {
        jobId: queued.job.id,
        status: queued.job.status,
        priority: queued.job.priority,
        position: queued.position,
        supersededCount: queued.supersededCount,
        estimatedWaitMs: queued.estimatedWaitMs,
        queueDepth: reviewQueue.getDepth(),
        streamUrl: `/api/v1/jobs/${queued.job.id}/stream`,
        statusUrl: `/api/v1/jobs/${queued.job.id}`,
      },
    });
  } catch (err) {
    if (err instanceof QueueFullError) {
      res.setHeader('Retry-After', String(err.retryAfterSec));
      return res.status(429).json({
        ok: false,
        error: err.message,
        retryAfterSec: err.retryAfterSec,
      });
    }
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to enqueue GitHub review job.',
    });
  }
});

/**
 * POST /api/v1/github/sync-pulls
 * Fetches open GitHub Pull Requests across up to 25 connected repositories in bounded batches.
 */
apiRouter.post('/github/sync-pulls', async (req, res) => {
  const parsedBody = SyncGitHubPullsSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));
  const targets = parsedBody.data.repos
    .map((r) => parseGitHubRepoInput(r))
    .filter((v) => Boolean(v))
    .slice(0, 25);

  const collected = [];

  const succeededRepos = [];

  for (let i = 0; i < targets.length; i += 5) {
    const batch = targets.slice(i, i + 5);
    const batchResults = await Promise.all(
      batch.map(async ({ owner, repo }) => {
        try {
          const pulls = await fetchGitHubRepoPulls(owner, repo, session?.accessToken);
          succeededRepos.push(`${owner}/${repo}`);
          return pulls.map((pr) => ({
            ...pr,
            repoOwner: owner,
            repoName: repo,
            repoFullName: `${owner}/${repo}`,
          }));
        } catch {
          return [];
        }
      }),
    );
    collected.push(...batchResults.flat());
  }

  const pulls = collected.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  return res.json({
    ok: true,
    data: {
      pulls,
      reposChecked: targets.length,
      succeededRepos,
      syncedAt: new Date().toISOString(),
    },
  });
});

/**
 * GET /api/v1/github/repo-refs?repo=owner/name
 * Lists branches and recent commits for branch-to-branch or commit diff reviews.
 */
apiRouter.get('/github/repo-refs', async (req, res) => {
  const rawRepo = typeof req.query.repo === 'string' ? req.query.repo : '';
  const parsed = parseGitHubRepoInput(rawRepo);
  if (!parsed) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a valid GitHub repository like "owner/repo".',
    });
  }
  const branchParam = typeof req.query.branch === 'string' ? req.query.branch : undefined;
  const session = getGitHubSession(resolveGitHubSessionId(req));

  try {
    const [repo, branches, commits] = await Promise.all([
      fetchGitHubRepoMetadata(parsed.owner, parsed.repo, session?.accessToken),
      fetchGitHubRepoBranches(parsed.owner, parsed.repo, session?.accessToken),
      fetchGitHubRepoCommits(parsed.owner, parsed.repo, branchParam, session?.accessToken),
    ]);
    return res.json({
      ok: true,
      data: { repo, branches, commits },
    });
  } catch (err) {
    return res.status(404).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to load repository branches and commits.',
    });
  }
});

/**
 * GET /api/v1/github/repo-tree?repo=owner/name&ref=main
 * Returns repository metadata, branches, and recursive file/folder tree for the interactive Code Explorer drawer.
 */
apiRouter.get('/github/repo-tree', async (req, res) => {
  const rawRepo = typeof req.query.repo === 'string' ? req.query.repo : '';
  const parsed = parseGitHubRepoInput(rawRepo);
  if (!parsed) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a valid GitHub repository like "owner/repo".',
    });
  }
  const requestedRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';
  if (requestedRef && !isValidGitRef(requestedRef)) {
    return res.status(400).json({
      ok: false,
      error: 'Invalid branch, tag, or commit ref.',
    });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));
  try {
    const [repoMeta, branches] = await Promise.all([
      fetchGitHubRepoMetadata(parsed.owner, parsed.repo, session?.accessToken),
      fetchGitHubRepoBranches(parsed.owner, parsed.repo, session?.accessToken).catch(() => []),
    ]);
    const activeRef = requestedRef || repoMeta.defaultBranch || 'main';
    const treePayload = await fetchGitHubRepoTree({
      owner: parsed.owner,
      repo: parsed.repo,
      ref: activeRef,
      accessToken: session?.accessToken,
    });

    return res.json({
      ok: true,
      data: {
        repo: repoMeta,
        branches,
        ref: treePayload.ref,
        treeSha: treePayload.treeSha,
        truncated: treePayload.truncated,
        entries: treePayload.entries,
      },
    });
  } catch (err) {
    return res.status(404).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to load repository file tree.',
    });
  }
});

/**
 * GET /api/v1/github/repo-file?repo=owner/name&ref=main&path=src/index.ts
 * Fetches a single source file from GitHub for read-only viewing inside the Code Explorer drawer.
 */
apiRouter.get('/github/repo-file', async (req, res) => {
  const rawRepo = typeof req.query.repo === 'string' ? req.query.repo : '';
  const rawRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : 'main';
  const rawPath = typeof req.query.path === 'string' ? req.query.path.trim() : '';
  const parsed = parseGitHubRepoInput(rawRepo);
  if (!parsed) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a valid GitHub repository like "owner/repo".',
    });
  }
  if (!isValidGitRef(rawRef)) {
    return res.status(400).json({ ok: false, error: 'Invalid branch, tag, or commit ref.' });
  }
  if (!isValidRepoFilePath(rawPath)) {
    return res.status(400).json({ ok: false, error: 'Invalid repository file path.' });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));
  try {
    const file = await fetchGitHubRepoFile({
      owner: parsed.owner,
      repo: parsed.repo,
      ref: rawRef,
      path: rawPath,
      accessToken: session?.accessToken,
    });
    return res.json({ ok: true, data: file });
  } catch (err) {
    return res.status(404).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to fetch repository file contents.',
    });
  }
});

/**
 * POST /api/v1/github/analyze-file
 * Runs deterministic AST + Static checks (plus optional AI review) on a single file viewed in the Code Explorer drawer.
 */
apiRouter.post('/github/analyze-file', async (req, res) => {
  const parsedBody = AnalyzeRepoFileSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  const parsedRepo = parseGitHubRepoInput(parsedBody.data.repoInput);
  if (!parsedRepo) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a valid GitHub repository like "owner/repo".',
    });
  }
  const {
    ref,
    path: filePath,
    includeAi,
    model,
    thinkingLevel,
    enabledRuleIds,
    customGuidelines,
    startLine,
    endLine,
    focusMode,
  } = parsedBody.data;
  if (!isValidGitRef(ref) || !isValidRepoFilePath(filePath)) {
    return res.status(400).json({ ok: false, error: 'Invalid branch ref or file path.' });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));
  try {
    const file = await fetchGitHubRepoFile({
      owner: parsedRepo.owner,
      repo: parsedRepo.repo,
      ref,
      path: filePath,
      accessToken: session?.accessToken,
    });

    if (file.isBinary || file.tooLarge || !file.content.trim()) {
      return res.status(400).json({
        ok: false,
        error: file.tooLarge
          ? 'File exceeds 512 KB interactive review limit.'
          : file.isBinary
            ? 'Binary file cannot be code-reviewed.'
            : 'File is empty.',
      });
    }

    const allLines = file.content.split('\n');
    const hasSelectionRange = typeof startLine === 'number' || typeof endLine === 'number';
    const selStart = hasSelectionRange
      ? Math.min(allLines.length, Math.max(1, Math.min(startLine ?? endLine ?? 1, endLine ?? startLine ?? 1)))
      : null;
    const selEnd = hasSelectionRange
      ? Math.min(allLines.length, Math.max(1, Math.max(startLine ?? endLine ?? 1, endLine ?? startLine ?? 1)))
      : null;

    const selectedText =
      selStart !== null && selEnd !== null
        ? allLines.slice(selStart - 1, selEnd).join('\n')
        : file.content;

    // Preserve exact original line numbers for AST & static analyzers by prefixing blank lines before selStart
    const staticSource =
      selStart !== null && selEnd !== null
        ? `${'\n'.repeat(Math.max(0, selStart - 1))}${selectedText}`.slice(0, 50_000)
        : file.content.slice(0, 50_000);

    const repoFullName = `${parsedRepo.owner}/${parsedRepo.repo}`;
    const repoId = `gh-${parsedRepo.owner}-${parsedRepo.repo}`.replace(/[^a-zA-Z0-9_-]/g, '-');
    const rangeTag = selStart !== null && selEnd !== null ? `:L${selStart}-L${selEnd}` : '';
    const fileHashNum =
      1000 +
      (parseInt(
        crypto
          .createHash('sha256')
          .update(`${repoFullName}:${ref}:${file.path}${rangeTag}`)
          .digest('hex')
          .slice(0, 6),
        16,
      ) %
        8999);
    const prId = `gh-file-${repoId}-${fileHashNum}`;

    const staticResult = runStaticAnalysis({
      prId,
      prNumber: fileHashNum,
      repoId,
      repoName: parsedRepo.repo,
      filePath: file.path,
      codeOrDiff: staticSource,
      enabledRuleIds,
    });

    const depAudit = runDependencySecretLicenseAudit({
      prId,
      prNumber: fileHashNum,
      repoId,
      repoName: parsedRepo.repo,
      codeOrDiff: selectedText.slice(0, 50_000),
      packageJsonRaw: file.path.endsWith('package.json') ? file.content : undefined,
    });

    const rawStaticAndDepFindings = [...staticResult.findings, ...depAudit.findings];
    const staticAndDepFindings =
      selStart !== null && selEnd !== null
        ? rawStaticAndDepFindings.filter(
            (f) => f.lineNumber >= Math.max(1, selStart - 2) && f.lineNumber <= selEnd + 2,
          )
        : rawStaticAndDepFindings;

    let aiFindings = [];
    let aiSummary = '';
    let aiUsed = false;
    let modelUsed = model || process.env.GEMINI_DEFAULT_MODEL || 'gemini-4-hydrogen';
    let aiNotice = null;

    const fileBrainCompilation = selectAndCompileBrainPrompt({
      files: [{ path: file.path, content: selectedText }],
      brain: parsedBody.data.brain,
    });

    if (includeAi) {
      try {
        let numberedForAi;
        if (selStart !== null && selEnd !== null) {
          const ctxStart = Math.max(1, selStart - 6);
          const ctxEnd = Math.min(allLines.length, selEnd + 6);
          const contextSlice = [];
          for (let lineNo = ctxStart; lineNo <= ctxEnd; lineNo += 1) {
            const marker = lineNo >= selStart && lineNo <= selEnd ? '>>>' : '   ';
            contextSlice.push(`${marker} [L${lineNo}] ${allLines[lineNo - 1] ?? ''}`);
          }
          numberedForAi = contextSlice.slice(0, 420).join('\n');
        } else {
          numberedForAi = allLines
            .slice(0, 500)
            .map((line, idx) => `[L${idx + 1}] ${line}`)
            .join('\n');
        }

        const selectionTitleSuffix =
          selStart !== null && selEnd !== null ? ` (Lines L${selStart}–L${selEnd})` : '';
        const modeLabel = focusMode ? ` [${focusMode}]` : '';
        const geminiResult = await runGeminiCodeReview({
          prId,
          prNumber: fileHashNum,
          repoId,
          repoName: repoFullName,
          prTitle: `File inspection: ${file.path}${selectionTitleSuffix}${modeLabel} @ ${ref}`,
          filePath: file.path,
          validFilePaths: [file.path],
          sanitizedDiff: sanitizeUntrustedCode(numberedForAi).sanitized,
          staticFindingsDigest: formatStaticFindingsDigestForPrompt(staticAndDepFindings),
          customGuidelines: customGuidelines?.trim() || undefined,
          brainPromptBlock: fileBrainCompilation.promptBlock || undefined,
          scanMode: 'hard',
          model,
          thinkingLevel,
        });
        aiFindings = geminiResult.findings;
        aiSummary = geminiResult.summary;
        aiUsed = true;
        modelUsed = geminiResult.modelUsed;
      } catch (err) {
        aiNotice = formatConciseAiNotice(err);
      }
    }

    const merged = attributeFindingsToBrainRules({
      findings: mergeAndDeduplicateFindings(staticAndDepFindings, aiFindings).map((f) => ({
        ...f,
        filePath: file.path,
      })),
      appliedRules: fileBrainCompilation.appliedRules,
      allRules: parsedBody.data.brain?.rules,
    });
    const brainInsights = synthesizePostScanBrainInsights({
      repoFullName,
      scanLabel: `${repoFullName} · ${file.path}`,
      files: [{ path: file.path, content: selectedText }],
      findings: merged,
      brain: parsedBody.data.brain,
      detectedTechnologies: fileBrainCompilation.detectedTechnologies,
      appliedRules: fileBrainCompilation.appliedRules,
      promptTokensBudgeted: fileBrainCompilation.promptTokensBudgeted,
      routingSummary: fileBrainCompilation.routingSummary,
    });
    const scoreResult = calculateQualityScore(merged, DEFAULT_SCORING_WEIGHTS);
    const qualityScore = scoreResult.score;
    const scopeLabel =
      selStart !== null && selEnd !== null
        ? `${file.path} (L${selStart}–L${selEnd})`
        : `${file.path} (${file.lineCount} lines)`;

    return res.json({
      ok: true,
      data: {
        repoFullName,
        ref,
        path: file.path,
        selectionRange: selStart !== null && selEnd !== null ? { startLine: selStart, endLine: selEnd } : null,
        appliedCustomPrompt: Boolean(customGuidelines?.trim()),
        qualityScore,
        summary:
          aiSummary ||
          `Inspected ${scopeLabel} at ${ref}: found ${merged.length} finding(s) via AST + Static rules.`,
        usedAi: aiUsed,
        modelUsed: aiUsed ? modelUsed : 'AST + Static Rules',
        aiNotice,
        checks: staticResult.checks,
        findings: merged,
        brainInsights,
      },
    });
  } catch (err) {
    return res.status(404).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to analyze repository file.',
    });
  }
});

/**
 * POST /api/v1/github/compare-analyze
 * Fetches a real GitHub branch-to-branch compare diff or single commit diff and runs static + Gemini analysis.
 */
apiRouter.post('/github/compare-analyze', async (req, res) => {
  const parsedBody = CompareGitHubDiffSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  const parsedRepo = parseGitHubRepoInput(parsedBody.data.repoInput);
  if (!parsedRepo) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a valid GitHub repository like "owner/repo".',
    });
  }

  if (!parsedBody.data.commitSha && (!parsedBody.data.base || !parsedBody.data.head)) {
    return res.status(400).json({
      ok: false,
      error: 'Provide either a commitSha or both base and head branch refs.',
    });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));
  const start = Date.now();

  try {
    const [repoMeta, codeCtx] = await Promise.all([
      fetchGitHubRepoMetadata(parsedRepo.owner, parsedRepo.repo, session?.accessToken),
      fetchGitHubCompareDiff({
        owner: parsedRepo.owner,
        repo: parsedRepo.repo,
        base: parsedBody.data.base,
        head: parsedBody.data.head,
        commitSha: parsedBody.data.commitSha,
        accessToken: session?.accessToken,
      }),
    ]);

    const repoId = `gh-${parsedRepo.owner}-${parsedRepo.repo}`.replace(/[^a-zA-Z0-9_-]/g, '-');
    const prId = `gh-cmp-${repoId}-${codeCtx.prNumber}`;

    const staticResult = runStaticAnalysis({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: repoMeta.name,
      filePath: codeCtx.primaryFilePath,
      codeOrDiff: codeCtx.combinedDiff,
      enabledRuleIds: parsedBody.data.enabledRuleIds,
    });

    const depAudit = runDependencySecretLicenseAudit({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: repoMeta.name,
      codeOrDiff: codeCtx.combinedDiff,
    });

    const repoArch = analyzeRepositoryStructure({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: repoMeta.name,
      treeEntries: codeCtx.repoTree,
      sourceFiles: codeCtx.files.map((f) => ({ path: f.path, content: f.patch || '' })),
      touchedPaths: codeCtx.files.map((f) => f.path),
      packageJsonRaw: codeCtx.packageJsonRaw,
      enabledRuleIds: parsedBody.data.enabledRuleIds,
    });

    const repoKey = normalizeRepoKey(repoMeta.fullName);
    const preMergedDecisions = mergeDecisionLedgers(
      durableMemoryStore.getDecisions(repoKey),
      parsedBody.data.recommendationDecisions,
    );
    const preReconciled = reconcileDecisionsAgainstCode({
      decisions: preMergedDecisions,
      repoFullName: repoMeta.fullName,
      filePath: codeCtx.primaryFilePath,
      codeOrDiff: codeCtx.combinedDiff,
    });
    const activeDecisions = preReconciled.updatedDecisions;
    if (preReconciled.newlyAppliedCount > 0) {
      durableMemoryStore.setDecisions(repoKey, activeDecisions);
    }
    const recommendationDecisionsPrompt = formatRecommendationLedgerForPrompt({
      decisions: activeDecisions,
      repoFullName: repoMeta.fullName,
      filePath: codeCtx.primaryFilePath,
    });

    let aiSummary = '';
    let aiFindings = [];
    let aiWalkthrough;
    let suggestedTests = [];
    let aiStatus = 'completed';
    let aiError = null;
    let modelUsed = parsedBody.data.model || process.env.GEMINI_DEFAULT_MODEL || 'gemini-4-hydrogen';
    let keySlotUsed;
    let promptTokens = 0;
    let outputTokens = 0;

    const compareBrainCompilation = selectAndCompileBrainPrompt({
      files: codeCtx.files.map((f) => ({ path: f.path, content: f.patch || '' })),
      brain: parsedBody.data.brain,
    });

    try {
      const geminiResult = await runGeminiCodeReview({
        prId,
        prNumber: codeCtx.prNumber,
        repoId,
        repoName: repoMeta.fullName,
        prTitle: codeCtx.title,
        filePath: codeCtx.primaryFilePath,
        sanitizedDiff: staticResult.sanitizedContext,
        repoArchitectureSummary: repoArch.promptSummary,
        customGuidelines: parsedBody.data.customGuidelines,
        learnedRules: parsedBody.data.learnedRules,
        recommendationDecisionsPrompt: recommendationDecisionsPrompt || undefined,
        brainPromptBlock: compareBrainCompilation.promptBlock || undefined,
        model: parsedBody.data.model,
        thinkingLevel: parsedBody.data.thinkingLevel,
      });
      aiSummary = geminiResult.summary;
      aiFindings = geminiResult.findings;
      aiWalkthrough = geminiResult.walkthrough;
      suggestedTests = geminiResult.suggestedTests;
      modelUsed = geminiResult.modelUsed;
      keySlotUsed = geminiResult.keySlotUsed ?? undefined;
      promptTokens = geminiResult.promptTokens;
      outputTokens = geminiResult.outputTokens;
    } catch (err) {
      aiStatus = 'degraded';
      aiError = formatConciseAiNotice(err);
      aiSummary = `Static analysis scanned ${codeCtx.files.length} changed file(s) in ${repoMeta.fullName} and detected ${staticResult.findings.length + depAudit.findings.length + repoArch.findings.length} deterministic issue(s). Gemini notice: ${aiError}`;
    }

    const candidateFindings = mergeAndDeduplicateFindings(
      [...staticResult.findings, ...depAudit.findings, ...repoArch.findings],
      aiFindings,
    );
    let secondPassApplied = false;
    let verdicts = [];
    if (parsedBody.data.enableTwoPassVerification !== false && aiFindings.length > 0 && aiStatus === 'completed') {
      try {
        const secondPass = await runSecondPassVerification({
          repoName: repoMeta.fullName,
          sanitizedDiff: staticResult.sanitizedContext,
          findings: candidateFindings,
          learnedRules: parsedBody.data.learnedRules,
          recommendationDecisionsPrompt: recommendationDecisionsPrompt || undefined,
          model: parsedBody.data.model,
        });
        verdicts = secondPass.verdicts;
        promptTokens += secondPass.promptTokens;
        outputTokens += secondPass.outputTokens;
        secondPassApplied = verdicts.length > 0;
      } catch {
        secondPassApplied = false;
      }
    }

    const verifiedResult = applyVerificationAndConfidence(
      candidateFindings,
      verdicts,
      parsedBody.data.minConfidenceThreshold ?? 0.65,
    );
    const contradictionGuard = filterContradictoryFindings({
      findings: verifiedResult.accepted,
      decisions: activeDecisions,
      repoFullName: repoMeta.fullName,
      filePath: codeCtx.primaryFilePath,
    });
    const mergedFindings = attributeFindingsToBrainRules({
      findings: contradictionGuard.accepted,
      appliedRules: compareBrainCompilation.appliedRules,
      allRules: parsedBody.data.brain?.rules,
    });
    const compareBrainInsights = synthesizePostScanBrainInsights({
      repoFullName: repoMeta.fullName,
      scanLabel: `${repoMeta.fullName} · ${codeCtx.sourceBranch} vs ${codeCtx.targetBranch}`,
      files: codeCtx.files.map((f) => ({ path: f.path, content: f.patch || '' })),
      findings: mergedFindings,
      brain: parsedBody.data.brain,
      detectedTechnologies: compareBrainCompilation.detectedTechnologies,
      appliedRules: compareBrainCompilation.appliedRules,
      promptTokensBudgeted: compareBrainCompilation.promptTokensBudgeted,
      routingSummary: compareBrainCompilation.routingSummary,
    });
    const updatedDecisions = upsertDecisionsFromFindings({
      existing: activeDecisions,
      repoFullName: repoMeta.fullName,
      defaultFilePath: codeCtx.primaryFilePath,
      findings: mergedFindings,
      modelUsed,
    });
    durableMemoryStore.setDecisions(repoKey, updatedDecisions);

    const memoryTelemetry = {
      scanMode: 'hard',
      cacheHit: false,
      unchangedFilesSkipped: 0,
      changedHunksScanned: codeCtx.files.length,
      fullCharCount: codeCtx.combinedDiff.length,
      transmittedCharCount: staticResult.sanitizedContext.length,
      estimatedTokensSaved: 0,
      savingsPct: 0,
      servedByModel: modelUsed,
      servedByKeySlot: keySlotUsed,
      memoryCapsuleUpdated: aiStatus === 'completed',
      blockedContradictionsCount: contradictionGuard.blocked.length,
      blockedContradictionTitles: contradictionGuard.blocked.map((b) => b.finding.title).slice(0, 5),
      adoptedDecisionsCount: updatedDecisions.filter((d) => d.status === 'applied_by_dev').length,
    };

    const weights = parsedBody.data.scoringWeights ?? DEFAULT_SCORING_WEIGHTS;
    const scoreResult = calculateQualityScore(mergedFindings, weights);
    const breakdown = calculateQualityBreakdown(mergedFindings);
    const prioritizedRoadmap = buildPrioritizedRoadmap(mergedFindings);
    const durationSec = Math.max(1, Math.round((Date.now() - start) / 1000));
    const walkthrough =
      aiWalkthrough ??
      buildDeterministicWalkthrough({
        prTitle: codeCtx.title,
        files: codeCtx.files,
        findings: mergedFindings,
      });

    const checks = [
      ...staticResult.checks,
      depAudit.check,
      repoArch.check,
      {
        id: 'chk-gemini',
        name: `Gemini Structured Diff Audit (${modelUsed})`,
        tool: secondPassApplied ? 'Google GenAI SDK · Two-Pass Verified' : 'Google GenAI SDK',
        status: aiStatus === 'completed' ? 'passed' : 'warning',
        durationMs: Math.max(50, Date.now() - start),
        summary:
          aiStatus === 'completed'
            ? `Analyzed ${codeCtx.files.length} changed file(s); kept ${mergedFindings.length} verified finding(s) (${verifiedResult.filteredLowConfidenceCount + verifiedResult.rejectedBySecondPassCount} low-signal filtered${contradictionGuard.blocked.length > 0 ? ` · ${contradictionGuard.blocked.length} flip-flop contradiction(s) blocked` : ''} · ${promptTokens + outputTokens} tokens)`
            : `Provider degraded: ${aiError ?? 'unavailable'}`,
        issuesCount: aiFindings.length,
      },
    ];

    return res.json({
      ok: true,
      data: {
        repoMeta,
        prId,
        prNumber: codeCtx.prNumber,
        title: codeCtx.title,
        sourceBranch: codeCtx.sourceBranch,
        targetBranch: codeCtx.targetBranch,
        githubUrl: codeCtx.githubUrl,
        authorName: codeCtx.authorName,
        headSha: codeCtx.headSha,
        files: codeCtx.files,
        secondPassApplied,
        brainInsights: compareBrainInsights,
        filteredLowConfidenceCount:
          verifiedResult.filteredLowConfidenceCount +
          verifiedResult.rejectedBySecondPassCount +
          contradictionGuard.blocked.length,
        walkthrough,
        suggestedTests,
        dependencyIssues: depAudit.issues,
        repoHealth: repoArch.report,
        prioritizedRoadmap,
        summary: aiSummary,
        findings: mergedFindings,
        checks,
        qualityScore: scoreResult.score,
        algorithmVersion: scoreResult.algorithmVersion,
        breakdown,
        aiStatus,
        aiError,
        modelUsed,
        reviewDurationSec: durationSec,
        promptTokens,
        outputTokens,
        promptInjectionDetected: staticResult.promptInjectionDetected,
        memoryTelemetry,
        recommendationDecisions: updatedDecisions,
      },
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to analyze GitHub diff comparison.',
    });
  }
});

/**
 * POST /api/v1/github/post-review
 * Disabled under strict read-only policy: this tool only analyzes PRs and provides suggestions.
 */
apiRouter.post('/github/post-review', (_req, res) => {
  return res.status(403).json({
    ok: false,
    error:
      'Read-only policy: this workspace only analyzes pull requests and gives suggestions. It has no write or PR approval/merge permissions on GitHub.',
  });
});

/**
 * POST /api/v1/github/merge-gate
 * Disabled under strict read-only policy: this tool does not block merges or write status checks to GitHub.
 */
apiRouter.post('/github/merge-gate', (_req, res) => {
  return res.status(403).json({
    ok: false,
    error:
      'Read-only policy: this workspace only provides advisory quality assessments and suggestions. It has no merge gate or write permissions on GitHub.',
  });
});

/**
 * POST /api/v1/github/incremental-review
 * Checks for newly pushed commits on an open GitHub PR and audits only the incremental diff.
 */
apiRouter.post('/github/incremental-review', async (req, res) => {
  const parsedBody = IncrementalGitHubReviewSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  const parsedRepo = parseGitHubRepoInput(parsedBody.data.repoFullName);
  if (!parsedRepo) {
    return res.status(400).json({ ok: false, error: 'Invalid GitHub repository name.' });
  }

  const session = getGitHubSession(resolveGitHubSessionId(req));
  const start = Date.now();

  try {
    const inc = await fetchGitHubPrIncrementalContext({
      owner: parsedRepo.owner,
      repo: parsedRepo.repo,
      prNumber: parsedBody.data.prNumber,
      previousHeadSha: parsedBody.data.previousHeadSha,
      accessToken: session?.accessToken,
    });

    if (!inc.hasNewCommits || !inc.codeCtx) {
      return res.json({
        ok: true,
        data: {
          hasNewCommits: false,
          currentHeadSha: inc.currentHeadSha,
          previousHeadSha: inc.previousHeadSha,
          changedFilePaths: [],
          newFindings: [],
          summary: 'No new commits pushed since the last review.',
        },
      });
    }

    const codeCtx = inc.codeCtx;
    const repoId = `gh-${parsedRepo.owner}-${parsedRepo.repo}`.replace(/[^a-zA-Z0-9_-]/g, '-');
    const prId = `gh-pr-${repoId}-${codeCtx.prNumber}`;

    const staticResult = runStaticAnalysis({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: parsedRepo.repo,
      filePath: codeCtx.primaryFilePath,
      codeOrDiff: codeCtx.combinedDiff,
      enabledRuleIds: parsedBody.data.enabledRuleIds,
    });

    const depAudit = runDependencySecretLicenseAudit({
      prId,
      prNumber: codeCtx.prNumber,
      repoId,
      repoName: parsedRepo.repo,
      packageJsonRaw: codeCtx.packageJsonRaw,
      codeOrDiff: codeCtx.combinedDiff,
    });

    const fullRepoName = `${parsedRepo.owner}/${parsedRepo.repo}`;
    const repoKey = normalizeRepoKey(fullRepoName);
    const preMergedDecisions = mergeDecisionLedgers(
      durableMemoryStore.getDecisions(repoKey),
      parsedBody.data.recommendationDecisions,
    );
    const preReconciled = reconcileDecisionsAgainstCode({
      decisions: preMergedDecisions,
      repoFullName: fullRepoName,
      filePath: codeCtx.primaryFilePath,
      codeOrDiff: codeCtx.combinedDiff,
    });
    const activeDecisions = preReconciled.updatedDecisions;
    if (preReconciled.newlyAppliedCount > 0) {
      durableMemoryStore.setDecisions(repoKey, activeDecisions);
    }
    const recommendationDecisionsPrompt = formatRecommendationLedgerForPrompt({
      decisions: activeDecisions,
      repoFullName: fullRepoName,
      filePath: codeCtx.primaryFilePath,
    });

    let aiSummary = '';
    let aiFindings = [];
    let aiStatus = 'completed';
    let modelUsed = parsedBody.data.model || process.env.GEMINI_DEFAULT_MODEL || 'gemini-4-hydrogen';

    const incBrainCompilation = selectAndCompileBrainPrompt({
      files: codeCtx.files.map((f) => ({ path: f.path, content: f.patch || '' })),
      brain: parsedBody.data.brain,
    });

    try {
      const geminiResult = await runGeminiCodeReview({
        prId,
        prNumber: codeCtx.prNumber,
        repoId,
        repoName: fullRepoName,
        prTitle: `${codeCtx.title} (Incremental Commit Diff)`,
        filePath: codeCtx.primaryFilePath,
        sanitizedDiff: staticResult.sanitizedContext,
        customGuidelines: parsedBody.data.customGuidelines,
        learnedRules: parsedBody.data.learnedRules,
        recommendationDecisionsPrompt: recommendationDecisionsPrompt || undefined,
        brainPromptBlock: incBrainCompilation.promptBlock || undefined,
        model: parsedBody.data.model,
        thinkingLevel: parsedBody.data.thinkingLevel,
      });
      aiSummary = geminiResult.summary;
      aiFindings = geminiResult.findings;
      modelUsed = geminiResult.modelUsed;
    } catch (err) {
      aiStatus = 'degraded';
      aiSummary = `Incremental static scan checked ${codeCtx.files.length} changed file(s). (${err instanceof Error ? err.message : 'AI unavailable'})`;
    }

    const candidates = mergeAndDeduplicateFindings(
      [...staticResult.findings, ...depAudit.findings],
      aiFindings,
    );

    let verdicts = null;
    let secondPassApplied = false;
    if (
      parsedBody.data.enableTwoPassVerification !== false &&
      aiStatus === 'completed' &&
      candidates.length > 0
    ) {
      try {
        const pass2 = await runSecondPassVerification({
          repoName: fullRepoName,
          sanitizedDiff: staticResult.sanitizedContext,
          learnedRules: parsedBody.data.learnedRules,
          recommendationDecisionsPrompt: recommendationDecisionsPrompt || undefined,
          findings: candidates,
          model: parsedBody.data.model,
        });
        verdicts = pass2.verdicts;
        secondPassApplied = true;
      } catch {
        secondPassApplied = false;
      }
    }

    const verified = applyVerificationAndConfidence(
      candidates,
      verdicts,
      parsedBody.data.minConfidenceThreshold ?? 0.65,
    );
    const contradictionGuard = filterContradictoryFindings({
      findings: verified.accepted,
      decisions: activeDecisions,
      repoFullName: fullRepoName,
      filePath: codeCtx.primaryFilePath,
    });
    const attributedIncFindings = attributeFindingsToBrainRules({
      findings: contradictionGuard.accepted,
      appliedRules: incBrainCompilation.appliedRules,
      allRules: parsedBody.data.brain?.rules,
    });
    const incBrainInsights = synthesizePostScanBrainInsights({
      repoFullName: fullRepoName,
      scanLabel: `${fullRepoName} · PR #${codeCtx.prNumber} (Incremental)`,
      files: codeCtx.files.map((f) => ({ path: f.path, content: f.patch || '' })),
      findings: attributedIncFindings,
      brain: parsedBody.data.brain,
      detectedTechnologies: incBrainCompilation.detectedTechnologies,
      appliedRules: incBrainCompilation.appliedRules,
      promptTokensBudgeted: incBrainCompilation.promptTokensBudgeted,
      routingSummary: incBrainCompilation.routingSummary,
    });
    const updatedDecisions = upsertDecisionsFromFindings({
      existing: activeDecisions,
      repoFullName: fullRepoName,
      defaultFilePath: codeCtx.primaryFilePath,
      findings: attributedIncFindings,
      modelUsed,
    });
    durableMemoryStore.setDecisions(repoKey, updatedDecisions);

    return res.json({
      ok: true,
      data: {
        hasNewCommits: true,
        currentHeadSha: inc.currentHeadSha,
        previousHeadSha: inc.previousHeadSha,
        changedFilePaths: codeCtx.files.map((f) => f.path),
        files: codeCtx.files,
        newFindings: attributedIncFindings,
        dependencyIssues: depAudit.issues,
        secondPassApplied,
        summary: aiSummary,
        blockedContradictionsCount: contradictionGuard.blocked.length,
        recommendationDecisions: updatedDecisions,
        brainInsights: incBrainInsights,
        reviewDurationSec: Math.max(1, Math.round((Date.now() - start) / 1000)),
      },
    });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Incremental re-review failed.',
    });
  }
});

/**
 * POST /api/v1/reviews/generate-tests
 * On-demand missing unit test generator for any pull request diff.
 */
apiRouter.post('/reviews/generate-tests', async (req, res) => {
  const parsedBody = GeneratePrTestsSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  try {
    const sanitized = sanitizeUntrustedCode(parsedBody.data.codeOrDiff).sanitized;
    const result = await runMissingTestGenerator({
      prNumber: parsedBody.data.prNumber,
      prTitle: parsedBody.data.prTitle,
      repoName: parsedBody.data.repoName,
      sanitizedDiff: sanitized,
      model: parsedBody.data.model,
    });
    return res.json({ ok: true, data: result });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to generate unit tests.',
    });
  }
});

// Schedule & Alert routes mounted via createScheduleAndAlertRouter() above.

/**
 * POST /api/v1/reviews/chat
 * Interactive AI Review Coach: answers code questions, dismisses mistaken findings,
 * and suggests Global or Repo-specific Learned Rules to train future reviews.
 */
apiRouter.post('/reviews/chat', async (req, res) => {
  const parsedBody = ReviewCoachChatSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  try {
    const result = await runReviewCoachChat(parsedBody.data);
    return res.json({
      ok: true,
      data: result,
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'AI Review Coach could not process your message.',
    });
  }
});

/**
 * POST /api/v1/developers/coaching
 * Generates a personalized AI engineering & technology growth coaching plan for a developer
 * based on their overall and per-language (JS/TS, SQL, etc.) code review performance.
 */
apiRouter.post('/developers/coaching', async (req, res) => {
  const parsedBody = DeveloperCoachingRequestSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  try {
    const plan = await runDeveloperCoachingGenerator(parsedBody.data);
    return res.json({
      ok: true,
      data: { plan },
    });
  } catch (err) {
    // Graceful deterministic fallback if Gemini quota is in cooldown or key is missing
    const d = parsedBody.data;
    const fallbackPlan = {
      developerName: d.developerName,
      executiveSummary: `${d.developerName} holds an overall engineering efficiency score of ${d.overallEfficiencyScore}/100 across ${d.totalPrs} reviewed PR(s) (${d.cleanPassRatePct}% clean-pass rate). Targeting recurring watch areas in ${
        d.languageProfiles
          .filter((l) => l.openFindingsCount > 0)
          .map((l) => l.language)
          .join(' and ') || 'JavaScript/TypeScript and SQL'
      } will raise first-pass review quality and reduce production outage surface.`,
      topStrengths: [
        `Maintains ${d.overallEfficiencyScore}/100 overall engineering efficiency and ${d.avgQualityScore}/100 average PR quality.`,
        ...d.languageProfiles
          .slice(0, 2)
          .map((l) => `${l.language}: ${l.efficiencyScore}/100 efficiency (${l.proficiencyTier}) across ${l.prsTouched} PR(s).`),
      ],
      languageFocusAreas: d.languageProfiles.slice(0, 4).map((l) => ({
        language: l.language,
        currentAssessment: `${l.efficiencyScore}/100 (${l.proficiencyTier}) with ${l.openFindingsCount} open finding(s).`,
        nextMilestone:
          l.watchAreas.length > 0
            ? `Resolve recurring "${l.watchAreas[0]}" patterns to reach Expert (88+) proficiency.`
            : `Apply advanced concurrency, atomic SQL updates, and boundary validation patterns in ${l.language}.`,
      })),
      weeklyPracticeGoals: [
        'Use parameterized SQL bindings (`@id`) and batched `WHERE id IN` lookups for all database queries.',
        'Attach explicit `AbortSignal.timeout(5000)` budgets and structured error logging to every outbound API call.',
        'Add unit tests covering failure, timeout, and concurrent edge cases on modified modules.',
      ],
      generatedByModel: 'staff-engineering-analyzer',
      generatedAt: new Date().toISOString(),
    };
    return res.json({
      ok: true,
      data: { plan: fallbackPlan },
    });
  }
});

/**
 * POST /api/v1/brain/quick-teach
 * Converts a plain-English engineering standard into a structured Technology Brain Rule
 * with priority, architectural target layers, file pattern, and bad vs. preferred code examples.
 */
apiRouter.post('/brain/quick-teach', async (req, res) => {
  const parsedBody = QuickTeachBrainRuleSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({
      ok: false,
      error: 'Validation failed',
      details: parsedBody.error.flatten(),
    });
  }

  try {
    const structured = await runQuickTeachBrainRuleStructurer({
      technologyName: parsedBody.data.technologyName,
      rawInstruction: parsedBody.data.rawInstruction,
      codeSnippet: parsedBody.data.codeSnippet,
      model: parsedBody.data.model,
    });
    return res.json({
      ok: true,
      data: structured,
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to structure Brain instruction.',
    });
  }
});

// Decision Memory, Auto-Calibrated Precision & Blob-SHA Cache routes mounted via createMemoryRouter() above.

