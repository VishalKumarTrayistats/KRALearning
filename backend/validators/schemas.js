import { z } from 'zod';

const ScoringWeightsSchema = z.object({
  critical: z.number().min(0).max(50),
  high: z.number().min(0).max(40),
  medium: z.number().min(0).max(25),
  low: z.number().min(0).max(15),
  informational: z.number().min(0).max(5),
});

export const LearnedRuleInputSchema = z.object({
  title: z.string().min(2).max(140),
  instruction: z.string().min(4).max(500),
  scope: z.enum(['global', 'repo']),
  repoFullName: z.string().max(200).optional(),
  category: z.string().max(40).optional(),
});

export const RecommendationDecisionInputSchema = z.object({
  id: z.string().min(2).max(120),
  repoFullName: z.string().min(1).max(200),
  filePath: z.string().min(1).max(300),
  title: z.string().min(1).max(200),
  category: z.string().max(40),
  decisionSummary: z.string().max(400),
  beforeSnippet: z.string().max(800).optional(),
  recommendedSnippet: z.string().max(800).optional(),
  beforeFingerprint: z.string().max(120).optional(),
  afterFingerprint: z.string().max(120).optional(),
  status: z.enum(['recommended', 'applied_by_dev', 'rejected_false_positive']),
  sourceModel: z.string().max(120).optional(),
  createdAt: z.string().max(80),
  updatedAt: z.string().max(80),
});

export const BrainTechnologyInputSchema = z.object({
  id: z.string().min(1).max(128),
  slug: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  description: z.string().max(400).default(''),
  iconKey: z.enum(['javascript', 'sql', 'nodejs', 'react', 'custom']).default('custom'),
  filePatterns: z.array(z.string().max(80)).max(30).default([]),
  detectionKeywords: z.array(z.string().max(80)).max(40).default([]),
  isCore: z.boolean().default(false),
  enabled: z.boolean().default(true),
  createdAt: z.string().max(80).default(''),
  updatedAt: z.string().max(80).default(''),
});

export const BrainRuleInputSchema = z.object({
  id: z.string().min(1).max(128),
  technologyId: z.string().min(1).max(128),
  title: z.string().min(1).max(160),
  instruction: z.string().min(1).max(2000),
  priority: z.enum(['must_enforce', 'high', 'recommended']).default('high'),
  targetLayers: z.array(z.string().max(40)).max(15).default([]),
  filePattern: z.string().max(240).default(''),
  badExample: z.string().max(2000).default(''),
  goodExample: z.string().max(2000).default(''),
  enabled: z.boolean().default(true),
  source: z.enum(['starter', 'manual', 'ai_quick_teach', 'scan_tip']).default('manual'),
  timesApplied: z.number().int().min(0).max(1_000_000).default(0),
  createdAt: z.string().max(80).default(''),
  updatedAt: z.string().max(80).default(''),
});

export const BrainPayloadSchema = z.object({
  technologies: z.array(BrainTechnologyInputSchema).max(40).default([]),
  rules: z.array(BrainRuleInputSchema).max(160).default([]),
});

export const QuickTeachBrainRuleSchema = z.object({
  technologyName: z.string().min(1).max(80),
  rawInstruction: z.string().min(6).max(2000),
  codeSnippet: z.string().max(4000).optional(),
  model: z.string().min(1).max(80).optional(),
});

export const AnalyzePullRequestSchema = z.object({
  prId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  prNumber: z.number().int().min(1).max(1_000_000),
  repoId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  repoName: z.string().min(1).max(120),
  prTitle: z.string().min(1).max(240),
  filePath: z.string().min(1).max(260),
  codeOrDiff: z.string().min(1).max(60_000),
  customGuidelines: z.string().max(4000).optional(),
  learnedRules: z.array(LearnedRuleInputSchema).max(25).optional(),
  recommendationDecisions: z.array(RecommendationDecisionInputSchema).max(60).optional(),
  brain: BrainPayloadSchema.optional(),
  model: z.string().min(1).max(80).optional(),
  thinkingLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  scanMode: z.enum(['smart_delta', 'hard']).optional().default('smart_delta'),
  enabledRuleIds: z.array(z.string().max(60)).max(60).optional(),
  scoringWeights: ScoringWeightsSchema.optional(),
  enableTwoPassVerification: z.boolean().optional().default(true),
  minConfidenceThreshold: z.number().min(0).max(0.95).optional().default(0.65),
});

export const GitHubWebhookPayloadSchema = z.object({
  action: z.enum(['opened', 'synchronize', 'reopened', 'closed']),
  number: z.number().int().min(1),
  repository: z.object({
    name: z.string().min(1).max(120),
    full_name: z.string().min(1).max(200),
  }),
  pull_request: z.object({
    title: z.string().min(1).max(240),
    head: z.object({ ref: z.string().min(1).max(120) }),
    base: z.object({ ref: z.string().min(1).max(120) }),
    user: z.object({ login: z.string().min(1).max(100) }),
  }),
});

export const TestWebhookRequestSchema = z.object({
  deliveryId: z.string().min(4).max(120),
  repository: z.string().min(1).max(120),
  prNumber: z.number().int().min(1).max(1_000_000),
  prTitle: z.string().min(1).max(240),
  simulateBadSignature: z.boolean().optional().default(false),
});

export const TestAiConnectionSchema = z.object({
  model: z.string().min(1).max(80).optional(),
});

export const AnalyzeGitHubTargetSchema = z.object({
  repoInput: z.string().min(3).max(240),
  prNumber: z.number().int().min(1).max(1_000_000).optional(),
  branch: z.string().min(1).max(120).optional(),
  customGuidelines: z.string().max(4000).optional(),
  learnedRules: z.array(LearnedRuleInputSchema).max(25).optional(),
  recommendationDecisions: z.array(RecommendationDecisionInputSchema).max(60).optional(),
  brain: BrainPayloadSchema.optional(),
  model: z.string().min(1).max(80).optional(),
  thinkingLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  scanMode: z.enum(['smart_delta', 'hard']).optional().default('smart_delta'),
  enabledRuleIds: z.array(z.string().max(60)).max(60).optional(),
  scoringWeights: ScoringWeightsSchema.optional(),
  enableTwoPassVerification: z.boolean().optional().default(true),
  minConfidenceThreshold: z.number().min(0).max(0.95).optional().default(0.65),
});

export const SyncGitHubPullsSchema = z.object({
  repos: z.array(z.string().min(3).max(200)).min(1).max(25),
});

export const CompareGitHubDiffSchema = z.object({
  repoInput: z.string().min(3).max(240),
  base: z.string().min(1).max(120).optional(),
  head: z.string().min(1).max(120).optional(),
  commitSha: z.string().min(4).max(80).optional(),
  customGuidelines: z.string().max(4000).optional(),
  learnedRules: z.array(LearnedRuleInputSchema).max(25).optional(),
  recommendationDecisions: z.array(RecommendationDecisionInputSchema).max(60).optional(),
  brain: BrainPayloadSchema.optional(),
  model: z.string().min(1).max(80).optional(),
  thinkingLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  scanMode: z.enum(['smart_delta', 'hard']).optional().default('smart_delta'),
  enabledRuleIds: z.array(z.string().max(60)).max(60).optional(),
  scoringWeights: ScoringWeightsSchema.optional(),
  enableTwoPassVerification: z.boolean().optional().default(true),
  minConfidenceThreshold: z.number().min(0).max(0.95).optional().default(0.65),
});

export const ReviewCoachChatSchema = z.object({
  prId: z.string().min(1).max(128),
  prNumber: z.number().int().min(1).max(1_000_000),
  prTitle: z.string().min(1).max(240),
  repoFullName: z.string().min(1).max(200),
  sourceBranch: z.string().max(120).optional(),
  targetBranch: z.string().max(120).optional(),
  summary: z.string().max(2500).optional(),
  userMessage: z.string().min(2).max(2000),
  targetFindingId: z.string().max(128).optional(),
  findings: z
    .array(
      z.object({
        id: z.string().max(128),
        title: z.string().max(240),
        severity: z.string().max(30),
        category: z.string().max(40),
        status: z.string().max(30),
        filePath: z.string().max(300),
        lineNumber: z.number().int().min(1).max(1_000_000),
        description: z.string().max(1600),
        suggestedFixBefore: z.string().max(1500).optional(),
        suggestedFixAfter: z.string().max(1500).optional(),
        codeComparison: z
          .object({
            oldCodeBenefits: z.array(z.string().max(300)).max(3),
            oldCodeDemerits: z.array(z.string().max(300)).max(3),
            newCodeBenefits: z.array(z.string().max(300)).max(3),
            newCodeDemerits: z.array(z.string().max(300)).max(3),
            oldCodeScenario: z.string().max(700).optional(),
            newCodeScenario: z.string().max(700).optional(),
          })
          .optional(),
      }),
    )
    .max(30),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(1500),
      }),
    )
    .max(16)
    .optional(),
  learnedRules: z.array(LearnedRuleInputSchema).max(25).optional(),
  model: z.string().min(1).max(80).optional(),
});

export const PostGitHubReviewSchema = z.object({
  repoFullName: z.string().min(3).max(200),
  prNumber: z.number().int().min(1).max(1_000_000),
  event: z.enum(['COMMENT', 'APPROVE', 'REQUEST_CHANGES']).default('COMMENT'),
  qualityScore: z.number().min(0).max(100),
  summary: z.string().min(1).max(4000),
  includeInlineComments: z.boolean().optional().default(true),
  useGitHubSuggestions: z.boolean().optional().default(true),
  findings: z
    .array(
      z.object({
        severity: z.string().max(30),
        category: z.string().max(40),
        title: z.string().max(240),
        filePath: z.string().max(300),
        lineNumber: z.number().int().min(1).max(1_000_000),
        description: z.string().max(2000),
        suggestedFixAfter: z.string().max(2000).optional(),
      }),
    )
    .max(50),
});

export const PublishMergeGateSchema = z.object({
  repoFullName: z.string().min(3).max(200),
  sha: z.string().min(7).max(64),
  state: z.enum(['success', 'failure', 'pending']),
  description: z.string().min(3).max(140),
  targetUrl: z.string().max(400).optional(),
});

export const IncrementalGitHubReviewSchema = z.object({
  repoFullName: z.string().min(3).max(200),
  prNumber: z.number().int().min(1).max(1_000_000),
  previousHeadSha: z.string().max(80).optional(),
  customGuidelines: z.string().max(4000).optional(),
  learnedRules: z.array(LearnedRuleInputSchema).max(25).optional(),
  recommendationDecisions: z.array(RecommendationDecisionInputSchema).max(60).optional(),
  brain: BrainPayloadSchema.optional(),
  model: z.string().min(1).max(80).optional(),
  thinkingLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  enabledRuleIds: z.array(z.string().max(60)).max(60).optional(),
  scoringWeights: ScoringWeightsSchema.optional(),
  enableTwoPassVerification: z.boolean().optional().default(true),
  minConfidenceThreshold: z.number().min(0).max(0.95).optional().default(0.65),
});

export const SyncRecommendationDecisionsSchema = z.object({
  repoFullName: z.string().min(1).max(200).optional(),
  decisions: z.array(RecommendationDecisionInputSchema).max(120),
});

export const UpdateRecommendationDecisionStatusSchema = z.object({
  status: z.enum(['recommended', 'applied_by_dev', 'rejected_false_positive']),
  repoFullName: z.string().min(1).max(200).optional(),
});

export const GeneratePrTestsSchema = z.object({
  prNumber: z.number().int().min(1).max(1_000_000),
  prTitle: z.string().min(1).max(240),
  repoName: z.string().min(1).max(200),
  codeOrDiff: z.string().min(1).max(40_000),
  model: z.string().min(1).max(80).optional(),
});

export const UpsertBranchScheduleSchema = z.object({
  repoFullName: z.string().min(3).max(200),
  branch: z.string().min(1).max(120),
  cadence: z.enum(['off', 'daily', 'weekly']),
});

export const SendAlertSchema = z.object({
  webhookUrl: z.string().min(10).max(500),
  title: z.string().min(1).max(140),
  repoName: z.string().min(1).max(200),
  prNumber: z.number().int().min(1).max(1_000_000).optional(),
  qualityScore: z.number().min(0).max(100).optional(),
  criticalCount: z.number().int().min(0).max(1000).optional(),
  highCount: z.number().int().min(0).max(1000).optional(),
  summary: z.string().min(1).max(1500),
  githubUrl: z.string().max(500).optional(),
});

export const DeveloperCoachingRequestSchema = z.object({
  developerName: z.string().min(1).max(120),
  overallEfficiencyScore: z.number().min(0).max(100),
  avgQualityScore: z.number().min(0).max(100),
  cleanPassRatePct: z.number().min(0).max(100),
  totalPrs: z.number().int().min(0).max(100_000),
  languageProfiles: z
    .array(
      z.object({
        language: z.string().max(80),
        efficiencyScore: z.number().min(0).max(100),
        proficiencyTier: z.string().max(40),
        prsTouched: z.number().int().min(0).max(100_000),
        openFindingsCount: z.number().int().min(0).max(100_000),
        watchAreas: z.array(z.string().max(240)).max(5),
      }),
    )
    .max(10),
  recentFindings: z
    .array(
      z.object({
        title: z.string().max(240),
        severity: z.string().max(30),
        category: z.string().max(40),
        filePath: z.string().max(300),
      }),
    )
    .max(20)
    .optional(),
  model: z.string().min(1).max(80).optional(),
});

export const AnalyzeRepoFileSchema = z.object({
  repoInput: z.string().min(3).max(240),
  ref: z.string().min(1).max(120),
  path: z.string().min(1).max(512),
  includeAi: z.boolean().optional().default(true),
  model: z.string().min(1).max(80).optional(),
  thinkingLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  enabledRuleIds: z.array(z.string().max(60)).max(60).optional(),
  customGuidelines: z.string().max(4000).optional(),
  brain: BrainPayloadSchema.optional(),
  startLine: z.number().int().min(1).max(200_000).optional(),
  endLine: z.number().int().min(1).max(200_000).optional(),
  focusMode: z
    .enum([
      'full_audit',
      'security_auth',
      'performance_sql',
      'architecture_refactor',
      'bug_hunt',
      'custom',
    ])
    .optional(),
});

