export type UserRole = 'Admin' | 'Tech Lead' | 'Developer' | 'Reviewer';

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'informational';

export type FindingCategory =
  | 'security'
  | 'reliability'
  | 'correctness'
  | 'scalability'
  | 'performance'
  | 'architecture'
  | 'maintainability'
  | 'code_style'
  | 'testing'
  | 'observability';

export type FindingStatus = 'open' | 'resolved' | 'false_positive';

export type FindingSource = 'gemini' | 'static_analysis' | 'repo_architecture';

export type ReviewStatus = 'queued' | 'in_progress' | 'ai_reviewed' | 'needs_review' | 'failed';

export type ReviewOutcome = 'open' | 'approved' | 'changes_requested' | 'closed';

export type DateRangePreset = '7d' | '30d' | '90d' | 'custom';

export interface ScoringWeights {
  critical: number;
  high: number;
  medium: number;
  low: number;
  informational: number;
}

export interface QualityCategoryScore {
  key:
    | 'security'
    | 'reliability'
    | 'correctness'
    | 'scalability'
    | 'performance'
    | 'architecture'
    | 'maintainability'
    | 'testing'
    | 'observability';
  label: string;
  score: number;
  maxScore: number;
  tone: 'blue' | 'red' | 'amber';
}

export interface FindingNote {
  id: string;
  findingId: string;
  authorId: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export type RemediationEffort = 'quick_win' | 'moderate' | 'refactor';

export interface CodeBestApproachVerdict {
  winner: 'new_code';
  headline: string;
  metricDelta: string;
  rationale: string;
}

export interface EngineeringConceptToLearn {
  topic: string;
  domain: string;
  principle: string;
  keyTakeaways: string[];
}

export interface CodeImplementationComparison {
  oldCodeBenefits: string[];
  oldCodeDemerits: string[];
  newCodeBenefits: string[];
  newCodeDemerits: string[];
  oldCodeScenario?: string;
  newCodeScenario?: string;
  bestApproachVerdict?: CodeBestApproachVerdict;
  conceptToLearn?: EngineeringConceptToLearn;
}

export interface ResolvedCodeImplementationComparison extends CodeImplementationComparison {
  oldCodeScenario: string;
  newCodeScenario: string;
  bestApproachVerdict: CodeBestApproachVerdict;
  conceptToLearn: EngineeringConceptToLearn;
}

export interface ReviewFinding {
  id: string;
  prId: string;
  prNumber: number;
  repoId: string;
  repoName: string;
  severity: Severity;
  category: FindingCategory;
  title: string;
  description: string;
  whyItMatters: string;
  impact?: string;
  evidence?: string;
  verificationStep?: string;
  remediationEffort?: RemediationEffort;
  priorityOrder?: number;
  filePath: string;
  lineNumber: number;
  source: FindingSource;
  confidence: number;
  status: FindingStatus;
  suggestedFixBefore?: string;
  suggestedFixAfter?: string;
  codeComparison?: CodeImplementationComparison;
  isActionable: boolean;
  detectedAt: string;
  notes?: FindingNote[];
  verifiedBySecondPass?: boolean;
  verificationNote?: string;
  resolvedAt?: string;
}

export interface RepoHealthReport {
  overallGrade: 'healthy' | 'attention' | 'at_risk';
  stackProfile: string;
  folderPattern: 'feature_domain' | 'layered_technical' | 'mixed' | 'flat';
  totalFilesScanned: number;
  entryPoints: string[];
  hasReadme: boolean;
  hasEnvExample: boolean;
  hasTests: boolean;
  hasCiCd: boolean;
  hasDockerOrInfra: boolean;
  detectedLayers: string[];
  godFiles: Array<{ path: string; bytes?: number; lines?: number }>;
  circularDependencies: string[][];
  layerViolations: Array<{ from: string; to: string; rule: string }>;
  blastRadius: Array<{ file: string; dependentCount: number; dependents: string[] }>;
  techDebtMarkersCount: number;
  analyzedAt: string;
}

export interface PrioritizedRemediationItem {
  rank: number;
  title: string;
  categoryLabel: string;
  severity: Severity;
  effort: RemediationEffort;
  rationale: string;
  filePath: string;
  lineNumber: number;
  findingId: string;
}

export interface PullRequestWalkthrough {
  overview: string;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  riskFactors: string[];
  highRiskFiles: Array<{ path: string; reason: string }>;
  breakingChanges: string[];
}

export interface SuggestedUnitTest {
  id: string;
  title: string;
  targetFile: string;
  scenario: string;
  testCode: string;
}

export interface DependencyAuditIssue {
  id: string;
  packageName: string;
  currentVersion: string;
  issueType: 'vulnerability' | 'deprecated' | 'unpinned' | 'license' | 'secret';
  severity: Severity;
  advisory: string;
  recommendation: string;
}

export interface PullRequestMergeGate {
  status: 'passed' | 'blocked';
  reasons: string[];
  summary: string;
  publishedToGitHubAt?: string;
  targetSha?: string;
}

export interface PullRequestFile {
  path: string;
  status: 'added' | 'modified' | 'removed';
  additions: number;
  deletions: number;
  patch: string;
}

export interface PullRequestCommit {
  sha: string;
  message: string;
  author: string;
  timestamp: string;
}

export interface StaticCheckResult {
  id: string;
  name: string;
  tool: string;
  status: 'passed' | 'warning' | 'failed';
  durationMs: number;
  summary: string;
  issuesCount: number;
}

export type ReviewScanMode = 'smart_delta' | 'hard';

export interface ReviewMemoryFileEntry {
  filePath: string;
  contentFingerprint: string;
  rulesetSignature?: string;
  lastScannedAt: string;
  openFindingCount: number;
  findingTitles: string[];
  cachedSummary?: string;
  cachedFindings?: ReviewFinding[];
  cachedWalkthrough?: PullRequestWalkthrough;
  cachedSuggestedTests?: SuggestedUnitTest[];
  cachedModelUsed?: string;
  cachedKeySlotUsed?: string | null;
  cachedAiStatus?: 'completed' | 'degraded';
}

export interface ReviewMemoryCapsule {
  repoFullName: string;
  architectureDigest: string;
  fileLedger: Record<string, ReviewMemoryFileEntry>;
  lastModelUsed: string;
  lastKeySlotUsed?: string | null;
  lastScanMode: ReviewScanMode;
  totalTokensSaved: number;
  scanCount: number;
  updatedAt: string;
}

export interface RepoAuditRecord {
  auditKey: string;
  repoFullName: string;
  repoName: string;
  branchName: string;
  headSha?: string;
  title: string;
  qualityScore: number;
  healthGrade: HealthGrade;
  summary: string;
  findings: ReviewFinding[];
  files: PullRequestFile[];
  checks: StaticCheckResult[];
  repoHealth?: RepoHealthReport;
  dependencyIssues?: DependencyAuditIssue[];
  prioritizedRoadmap?: PrioritizedRemediationItem[];
  walkthrough?: PullRequestWalkthrough;
  aiStatus: 'completed' | 'degraded';
  aiError?: string | null;
  modelUsed: string;
  reviewDurationSec: number;
  secondPassApplied?: boolean;
  filteredLowConfidenceCount?: number;
  memoryTelemetry?: ReviewMemoryTelemetry;
  recommendationDecisions?: RecommendationDecision[];
  analyzedAt: string;
  githubUrl?: string;
}

export type RecommendationDecisionStatus =
  | 'recommended'
  | 'applied_by_dev'
  | 'rejected_false_positive';

export interface RecommendationDecision {
  id: string;
  repoFullName: string;
  filePath: string;
  title: string;
  category: FindingCategory;
  decisionSummary: string;
  beforeSnippet?: string;
  recommendedSnippet?: string;
  beforeFingerprint?: string;
  afterFingerprint?: string;
  status: RecommendationDecisionStatus;
  sourceModel?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewMemoryTelemetry {
  scanMode: ReviewScanMode;
  cacheHit: boolean;
  unchangedFilesSkipped: number;
  changedHunksScanned: number;
  fullCharCount: number;
  transmittedCharCount: number;
  estimatedTokensSaved: number;
  savingsPct: number;
  servedByModel: string;
  servedByKeySlot?: string | null;
  memoryCapsuleUpdated: boolean;
  reconciledResolvedCount?: number;
  blockedContradictionsCount?: number;
  blockedContradictionTitles?: string[];
  adoptedDecisionsCount?: number;
}

export interface CodeDoctorOptimizationRow {
  area: string;
  badApproach: string;
  betterApproach: string;
  category: FindingCategory;
}

export type CodeDoctorIssueNature =
  | 'security_vulnerability'
  | 'performance_bottleneck'
  | 'actual_bug'
  | 'architecture_problem'
  | 'code_quality_improvement'
  | 'personal_preference';

export interface CodeDoctorCategoryCoverage {
  id: string;
  number: number;
  name: string;
  focusPoints: string[];
  openIssuesCount: number;
  highestSeverity: Severity | 'passed';
  matchedFindingTitles: string[];
}

export interface CodeDoctorBenchmarkPreset {
  id: string;
  label: string;
  title: string;
  sourceBranch: string;
  filePath: string;
  description: string;
  expectedPatternCount: number;
  expectedHighlights: string[];
  code: string;
}

export interface CodeDoctorStackParameterCheck {
  id: string;
  stackArea: 'Node.js & Express' | 'MSSQL & Database' | 'RabbitMQ & Workers' | 'React & UI';
  parameterName: string;
  targetThreshold: string;
  status: 'passed' | 'warning' | 'failed';
  detail: string;
}

export interface CodeDoctorAccuracyScorecard {
  recallPct: number;
  precisionPct: number;
  staticOffloadedCount: number;
  aiDeepFindingsCount: number;
  totalActionableCount: number;
  preferenceInflatedToCriticalCount: number;
  tokensSaved: number;
  savingsPct: number;
  findingsPer1kPromptTokens: number;
  stackParameters: CodeDoctorStackParameterCheck[];
}



export interface PullRequest {
  id: string;
  prNumber: number;
  title: string;
  repoId: string;
  repoName: string;
  repoFullName: string;
  authorName: string;
  authorInitials: string;
  sourceBranch: string;
  targetBranch: string;
  filesChanged: number;
  additions: number;
  deletions: number;
  commitsCount: number;
  qualityScore: number;
  reviewStatus: ReviewStatus;
  outcome: ReviewOutcome;
  reviewDurationSec: number;
  summary: string;
  createdAt: string;
  updatedAt: string;
  githubUrl: string;
  files: PullRequestFile[];
  commits: PullRequestCommit[];
  checks: StaticCheckResult[];
  headSha?: string;
  lastReviewedHeadSha?: string;
  contextFilesCount?: number;
  repoConfigsDetected?: string[];
  ciSignalsCount?: number;
  secondPassApplied?: boolean;
  filteredLowConfidenceCount?: number;
  walkthrough?: PullRequestWalkthrough;
  suggestedTests?: SuggestedUnitTest[];
  dependencyIssues?: DependencyAuditIssue[];
  repoHealth?: RepoHealthReport;
  prioritizedRoadmap?: PrioritizedRemediationItem[];
  mergeGatePublishedAt?: string;
  memoryTelemetry?: ReviewMemoryTelemetry;
  memoryCapsule?: ReviewMemoryCapsule;
  recommendationDecisions?: RecommendationDecision[];
}

export type ScanCadence = 'off' | 'daily' | 'weekly';

export interface Repository {
  id: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  language: string;
  prCount: number;
  findingCount: number;
  qualityScore: number;
  autoReview: boolean;
  status: 'connected' | 'paused' | 'disconnected';
  lastReviewAt: string;
  rulesProfile: 'strict' | 'balanced' | 'advisory';
  scanCadence?: ScanCadence;
  scheduledBranch?: string;
  lastScheduledScanAt?: string;
  nextScheduledScanAt?: string;
}

export interface ReviewHistoryItem {
  id: string;
  prId: string;
  prNumber: number;
  prTitle: string;
  repoId: string;
  repoName: string;
  qualityScore: number;
  outcome: ReviewOutcome;
  reviewDurationSec: number;
  reviewerName: string;
  issuesFound: number;
  improved: boolean;
  scoreAlgorithmVersion: string;
  reviewedAt: string;
}

export interface TeamMember {
  id: string;
  uid: string;
  name: string;
  initials: string;
  handle: string;
  email: string;
  role: UserRole;
  status: 'active' | 'inactive';
  prsReviewed: number;
  avgScore: number;
  findingsRaised: number;
  lastActivity: string;
  avatarTone: 'blue' | 'rose' | 'amber' | 'teal' | 'slate';
}

export interface IntegrationItem {
  id: string;
  provider: 'github' | 'gitlab' | 'bitbucket' | 'jenkins' | 'jira' | 'slack';
  displayName: string;
  description: string;
  status: 'connected' | 'not_configured' | 'available' | 'planned';
  installationId?: string;
  webhookConfigured: boolean;
  webhookUrl?: string;
  connectedReposCount: number;
  lastHealthCheckAt?: string;
}

export interface WebhookDelivery {
  deliveryId: string;
  event: string;
  repository: string;
  prNumber?: number;
  signatureVerified: boolean;
  status: 'processed' | 'duplicate_ignored' | 'rejected_signature' | 'queued';
  receivedAt: string;
}

export interface ReviewRuleConfig {
  id: string;
  name: string;
  category: FindingCategory;
  severity: Severity;
  enabled: boolean;
  description: string;
}

export interface OrganizationSettings {
  organizationName: string;
  plan: string;
  defaultLanguage: string;
  qualityScoreThreshold: number;
  autoReview: boolean;
  inlineComments: boolean;
  includeSuggestions: boolean;
  failOnHighSeverity: boolean;
  enableTwoPassVerification?: boolean;
  minConfidenceThreshold?: number;
  useGitHubCommitSuggestions?: boolean;
  defaultModel: string;
  thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  timeoutMs: number;
  maxRetries: number;
  maxDiffSizeKb: number;
  enforceWebhookHmac: boolean;
  notifyOnCriticalFinding: boolean;
  notifyOnPrReviewed: boolean;
  weeklyDigestEmail: boolean;
  slackWebhookUrl: string;
  customReviewGuidelines: string;
  scoringWeights: ScoringWeights;
  rules: ReviewRuleConfig[];
}

export interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  read: boolean;
  createdAt: string;
  linkPage?: string;
  linkPrId?: string;
}

export interface AiKeySlotStatus {
  id: string;
  provider: 'gemini' | 'openai';
  name: string;
  maskedKey: string;
  priority: number;
  healthStatus: 'healthy' | 'rate_limited' | 'invalid';
  usageCount: number;
  failoverCount: number;
  lastModelUsed: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
}

export interface AiKeyPoolSummary {
  maxKeysPerProvider: number;
  geminiConfigured: number;
  geminiHealthy: number;
  openaiConfigured: number;
  openaiHealthy: number;
  totalConfigured: number;
  totalHealthy: number;
  rateLimitedSlots: number;
  invalidSlots: number;
  failoverChain: string[];
  slots: AiKeySlotStatus[];
}

export interface AiProviderHealth {
  configured: boolean;
  activeModel: string;
  activeProvider?: 'gemini' | 'openai';
  activeKeySlot?: string | null;
  status: 'healthy' | 'degraded' | 'cooldown' | 'unconfigured';
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  rateLimitedCount: number;
  failoverSwitchCount?: number;
  lastFailoverEvent?: string | null;
  totalPromptTokens: number;
  totalOutputTokens: number;
  avgLatencyMs: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  cooldownUntil: string | null;
  keyManagementMode: 'server_secret_managed';
  queueDepth: number;
  processedJobs: number;
  keyPool?: AiKeyPoolSummary;
}

export type HealthGrade = 'healthy' | 'attention' | 'at_risk' | 'unscanned';

export type LearnedRuleScope = 'global' | 'repo';

export interface LearnedRule {
  id: string;
  title: string;
  instruction: string;
  scope: LearnedRuleScope;
  repoFullName?: string;
  category: FindingCategory;
  enabled: boolean;
  sourceFindingTitle?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BranchHealthSnapshot {
  repoFullName: string;
  branchName: string;
  qualityScore: number;
  healthGrade: HealthGrade;
  openFindingsCount: number;
  criticalCount: number;
  highCount: number;
  lastScannedAt: string;
  lastReviewPrId?: string;
  dependencyIssuesCount?: number;
}

export interface ReviewChatSuggestedRule {
  title: string;
  instruction: string;
  scopeSuggestion: LearnedRuleScope;
  repoFullName?: string;
  category: FindingCategory;
  savedRuleId?: string;
}

export interface ReviewChatMessage {
  id: string;
  prId: string;
  role: 'user' | 'assistant';
  content: string;
  targetFindingId?: string;
  targetFindingTitle?: string;
  dismissedFindingId?: string;
  dismissedFindingTitle?: string;
  scoreDelta?: {
    before: number;
    after: number;
  };
  suggestedRule?: ReviewChatSuggestedRule | null;
  createdAt: string;
}

export interface AutoRuleSuggestion {
  key: string;
  title: string;
  instruction: string;
  category: FindingCategory;
  repoFullName?: string;
  scopeSuggestion: LearnedRuleScope;
  dismissalCount: number;
  sampleFindingTitle: string;
}

export interface AiAccuracyMetrics {
  totalFindings: number;
  resolvedCount: number;
  falsePositiveCount: number;
  openCount: number;
  verifiedSecondPassCount: number;
  signalRatePct: number;
  falsePositiveRatePct: number;
  resolutionRatePct: number;
  avgConfidencePct: number;
  meanTimeToResolveHours: number | null;
}

export interface ScheduledBranchScan {
  id: string;
  repoFullName: string;
  branch: string;
  cadence: ScanCadence;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export type CanonicalCodeLanguage =
  | 'JavaScript / TypeScript'
  | 'SQL & Database'
  | 'React & Frontend UI'
  | 'Architecture & Config'
  | 'Python'
  | 'Go';

export interface DeveloperLanguageProfile {
  language: CanonicalCodeLanguage;
  shortLabel: string;
  efficiencyScore: number;
  proficiencyTier: 'Expert' | 'Proficient' | 'Developing' | 'Focus Area';
  prsTouched: number;
  filesTouched: number;
  additions: number;
  deletions: number;
  linesChanged: number;
  findingsCount: number;
  openFindingsCount: number;
  criticalHighCount: number;
  defectDensityPer100Lines: number;
  strengths: string[];
  watchAreas: string[];
}

export interface DeveloperSkillAxis {
  key: string;
  label: string;
  score: number;
  benchmarkScore: number;
}

export interface DeveloperPrFileDiff {
  path: string;
  additions: number;
  deletions: number;
  languages: CanonicalCodeLanguage[];
  patch: string;
}

export interface DeveloperPrWorkItem {
  prId: string;
  prNumber: number;
  title: string;
  repoName: string;
  repoFullName: string;
  sourceBranch: string;
  targetBranch: string;
  createdAt: string;
  qualityScore: number;
  scoreDeltaFromPrevPr: number | null;
  reviewStatus: ReviewStatus;
  outcome: ReviewOutcome;
  filesChanged: number;
  additions: number;
  deletions: number;
  linesChanged: number;
  languagesTouched: CanonicalCodeLanguage[];
  findingsCount: number;
  openFindingsCount: number;
  openCriticalHighCount: number;
  summary: string;
  fileDiffs: DeveloperPrFileDiff[];
  findings: ReviewFinding[];
}

export interface DeveloperTechImprovement {
  id: string;
  technology: CanonicalCodeLanguage;
  priority: 'high' | 'medium' | 'growth';
  title: string;
  observedPattern: string;
  whyImprove: string;
  recommendedPractice: string;
  currentPatternExample: string;
  recommendedPatternExample: string;
  actionItems: string[];
}

export interface DeveloperCoachingPlan {
  developerName: string;
  executiveSummary: string;
  topStrengths: string[];
  languageFocusAreas: Array<{
    language: string;
    currentAssessment: string;
    nextMilestone: string;
  }>;
  weeklyPracticeGoals: string[];
  generatedByModel: string;
  generatedAt: string;
}

export interface DeveloperProfile {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: UserRole;
  avatarTone: 'blue' | 'rose' | 'amber' | 'teal' | 'slate';
  overallEfficiencyScore: number;
  avgQualityScore: number;
  scoreTrendDelta: number;
  vsTeamBenchmarkDelta: number;
  cleanPassRatePct: number;
  resolutionRatePct: number;
  totalPrs: number;
  totalFilesChanged: number;
  totalAdditions: number;
  totalDeletions: number;
  totalLinesChanged: number;
  defectDensityPer100Lines: number;
  totalFindingsCount: number;
  openFindingsCount: number;
  resolvedFindingsCount: number;
  criticalOrHighOpenCount: number;
  primaryLanguages: CanonicalCodeLanguage[];
  languageProfiles: DeveloperLanguageProfile[];
  skillAxes: DeveloperSkillAxis[];
  prWorkItems: DeveloperPrWorkItem[];
  techImprovements: DeveloperTechImprovement[];
  lastActiveAt: string;
}


