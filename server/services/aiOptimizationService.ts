import type { ReviewFinding, ReviewScanMode } from '../../shared/types.ts';

export type AiRoutingTier = 'skip_llm' | 'lite' | 'principal';

export interface DiffFileSection {
  path: string;
  content: string;
  riskScore: number;
  isNoise: boolean;
  addedLines: number;
}

export interface RiskBudgetResult {
  budgetedDiff: string;
  includedFiles: string[];
  skippedNoiseFiles: string[];
  truncatedFiles: string[];
  originalChars: number;
  budgetedChars: number;
  savingsPct: number;
}

export interface AiTierDecision {
  tier: AiRoutingTier;
  recommendedModel: string;
  thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  shouldSkipLlm: boolean;
  reason: string;
  changedLines: number;
  highRiskFiles: string[];
}

export interface GroundingValidationResult {
  accepted: ReviewFinding[];
  droppedUngrounded: Array<{ finding: ReviewFinding; reason: string }>;
  snappedFilePathsCount: number;
  penalizedCount: number;
}

const NOISE_FILE_PATTERNS: RegExp[] = [
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|composer\.lock|Cargo\.lock|Gemfile\.lock|poetry\.lock)$/i,
  /\.min\.(js|css|mjs)$/i,
  /\.(snap|map|svg|png|jpe?g|gif|ico|webp|woff2?|ttf|eot|pdf|zip|tar|gz)$/i,
  /(^|\/)(dist|build|coverage|\.next|out|vendor|node_modules)\//i,
  /\.generated\.(ts|tsx|js|jsx|d\.ts)$/i,
];

const DOC_OR_STYLE_ONLY_PATTERN =
  /(\.(md|mdx|txt|rst|css|scss|less|svg|png|jpe?g|gif|ico|snap|lock|yaml|yml)$|(^|\/)(LICENSE|CHANGELOG|README|\.gitignore|\.prettierrc|\.editorconfig))/i;

const HIGH_RISK_PATH_PATTERN =
  /(auth|security|crypto|token|oauth|jwt|session|payment|billing|checkout|wallet|sql|mssql|postgres|mongo|mongoose|prisma|drizzle|db|query|repository|rabbitmq|amqp|kafka|queue|consumer|worker|middleware|webhook|route|controller|api|server)/i;

const CORE_LOGIC_PATH_PATTERN =
  /(service|domain|engine|handler|store|model|schema|manager|client|integration|analyzer|validator)/i;

const LOW_RISK_PATH_PATTERN =
  /(\.test\.|\.spec\.|__tests__|\/tests?\/|\/stories\/|\.stories\.|\/docs?\/|\.css$|\.scss$|\.md$)/i;

export function isNoiseFilePath(filePath: string): boolean {
  const clean = filePath.trim();
  if (!clean) return false;
  return NOISE_FILE_PATTERNS.some((re) => re.test(clean));
}

export function scoreFileRiskPriority(filePath: string): number {
  const clean = filePath.trim();
  if (!clean) return 50;
  if (isNoiseFilePath(clean)) return 0;
  if (HIGH_RISK_PATH_PATTERN.test(clean)) return 100;
  if (CORE_LOGIC_PATH_PATTERN.test(clean)) return 75;
  if (LOW_RISK_PATH_PATTERN.test(clean)) return 20;
  return 50;
}

/**
 * Splits a combined unified diff (`diff --git` / `+++ b/...`) or multi-file audit (`// === File: ... ===`)
 * into individual file sections. Returns empty array if input is plain single-file source code.
 */
export function splitDiffIntoFileSections(rawDiff: string): DiffFileSection[] {
  const lines = rawDiff.split('\n');
  const sections: Array<{ path: string; lines: string[]; addedLines: number }> = [];
  let current: { path: string; lines: string[]; addedLines: number } | null = null;

  for (const line of lines) {
    const gitHeader = line.match(/^diff --git a\/.+ b\/(.+)$/);
    const plusHeader = !gitHeader ? line.match(/^\+\+\+\s+b\/(.+)$/) : null;
    const customHeader = !gitHeader && !plusHeader ? line.match(/^\/\/\s*===\s*File:\s*(.+?)\s*===$/) : null;

    if (gitHeader?.[1]) {
      if (current) sections.push(current);
      current = { path: gitHeader[1].trim(), lines: [line], addedLines: 0 };
      continue;
    }

    if (plusHeader?.[1]) {
      const pathName = plusHeader[1].trim();
      if (!current) {
        current = { path: pathName, lines: [line], addedLines: 0 };
      } else if (current.path === pathName || current.lines.every((l) => l.startsWith('diff --git') || l.startsWith('index ') || l.startsWith('--- '))) {
        current.path = pathName;
        current.lines.push(line);
      } else {
        sections.push(current);
        current = { path: pathName, lines: [line], addedLines: 0 };
      }
      continue;
    }

    if (customHeader?.[1]) {
      if (current) sections.push(current);
      current = { path: customHeader[1].trim(), lines: [line], addedLines: 0 };
      continue;
    }

    if (current) {
      current.lines.push(line);
      if (line.startsWith('+') && !line.startsWith('+++')) {
        current.addedLines += 1;
      }
    }
  }

  if (current) {
    sections.push(current);
  }

  return sections.map((s) => ({
    path: s.path,
    content: s.lines.join('\n'),
    riskScore: scoreFileRiskPriority(s.path),
    isNoise: isNoiseFilePath(s.path),
    addedLines: s.addedLines,
  }));
}

/**
 * Drops non-reviewable lockfiles/generated/minified noise files and orders remaining files
 * by risk priority (Security/DB/Queue/API first) before applying the character budget.
 * Ensures critical code is never silently truncated behind alphabetical fixtures.
 */
export function budgetDiffByRiskPriority(
  rawDiff: string,
  maxChars = 60_000,
): RiskBudgetResult {
  const originalChars = rawDiff.length;
  const sections = splitDiffIntoFileSections(rawDiff);

  // Plain single-file code without multi-file headers: keep exact content up to budget
  if (sections.length === 0) {
    const budgetedDiff = rawDiff.slice(0, maxChars);
    return {
      budgetedDiff,
      includedFiles: [],
      skippedNoiseFiles: [],
      truncatedFiles: originalChars > maxChars ? ['primary'] : [],
      originalChars,
      budgetedChars: budgetedDiff.length,
      savingsPct:
        originalChars > 0
          ? Math.max(0, Math.round(((originalChars - budgetedDiff.length) / originalChars) * 100))
          : 0,
    };
  }

  const skippedNoiseFiles: string[] = [];
  const reviewable: DiffFileSection[] = [];
  for (const section of sections) {
    if (section.isNoise) {
      skippedNoiseFiles.push(section.path);
    } else {
      reviewable.push(section);
    }
  }

  // Stable sort: higher risk score first, preserve original order within equal priority
  const ranked = reviewable
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => (b.item.riskScore !== a.item.riskScore ? b.item.riskScore - a.item.riskScore : a.idx - b.idx))
    .map((entry) => entry.item);

  const chunks: string[] = [];
  const includedFiles: string[] = [];
  const truncatedFiles: string[] = [];
  let usedChars = 0;

  for (const section of ranked) {
    const remaining = maxChars - usedChars;
    if (remaining < 180) {
      truncatedFiles.push(section.path);
      continue;
    }
    if (section.content.length <= remaining) {
      chunks.push(section.content);
      includedFiles.push(section.path);
      usedChars += section.content.length + 1;
    } else {
      const partial = `${section.content.slice(0, remaining - 64)}\n// ... [truncated ${section.content.length - (remaining - 64)} chars in ${section.path}]`;
      chunks.push(partial);
      includedFiles.push(section.path);
      truncatedFiles.push(section.path);
      usedChars += partial.length + 1;
    }
  }

  const budgetedDiff = chunks.join('\n');
  const savingsPct =
    originalChars > 0
      ? Math.max(0, Math.round(((originalChars - budgetedDiff.length) / originalChars) * 100))
      : 0;

  return {
    budgetedDiff,
    includedFiles,
    skippedNoiseFiles,
    truncatedFiles,
    originalChars,
    budgetedChars: budgetedDiff.length,
    savingsPct,
  };
}

/**
 * Complexity-based 3-tier AI model router:
 * - Tier 0 (`skip_llm`): Docs/lockfile/style-only diffs in smart_delta mode -> 0 LLM tokens.
 * - Tier 1 (`lite`): Small, low-risk diffs (<=80 changed lines, <=2 files, no high-risk paths) -> fast lite model.
 * - Tier 2 (`principal`): High-risk paths, large/multi-file PRs, or Hard Analyze -> primary principal model.
 */
export function selectAiReviewTier(params: {
  scanMode: ReviewScanMode;
  filePaths: string[];
  prTitle: string;
  codeOrDiff: string;
  primaryModel: string;
  liteModel: string;
  requestedModel?: string;
  requestedThinkingLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
}): AiTierDecision {
  const sections = splitDiffIntoFileSections(params.codeOrDiff);
  const paths =
    params.filePaths.length > 0
      ? params.filePaths
      : sections.length > 0
        ? sections.map((s) => s.path)
        : [];

  const nonEmptyPaths = paths.map((p) => p.trim()).filter(Boolean);
  const highRiskFiles = nonEmptyPaths.filter((p) => HIGH_RISK_PATH_PATTERN.test(p));
  const titleHighRisk = HIGH_RISK_PATH_PATTERN.test(params.prTitle || '');

  const diffLines = params.codeOrDiff.split('\n');
  const addedDiffLines = diffLines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
  const changedLines = addedDiffLines > 0 ? addedDiffLines : diffLines.length;

  // Tier 0: Docs/lock/style-only PR in Smart Delta mode -> skip LLM cleanly
  const allNonCodeOrNoise =
    nonEmptyPaths.length > 0 &&
    nonEmptyPaths.every((p) => isNoiseFilePath(p) || DOC_OR_STYLE_ONLY_PATTERN.test(p));

  if (params.scanMode !== 'hard' && allNonCodeOrNoise && !titleHighRisk) {
    return {
      tier: 'skip_llm',
      recommendedModel: params.liteModel,
      thinkingLevel: 'LOW',
      shouldSkipLlm: true,
      reason: 'Docs/style/lockfile-only diff detected (Tier 0 zero-LLM skip)',
      changedLines,
      highRiskFiles: [],
    };
  }

  // Tier 2: Hard Analyze, high-risk paths, or larger/multi-file changes
  const isComplexOrHighRisk =
    params.scanMode === 'hard' ||
    highRiskFiles.length > 0 ||
    titleHighRisk ||
    changedLines > 80 ||
    nonEmptyPaths.length > 2;

  if (isComplexOrHighRisk) {
    const model = params.requestedModel || params.primaryModel;
    const thinkingLevel =
      params.scanMode === 'hard'
        ? params.requestedThinkingLevel === 'HIGH'
          ? 'HIGH'
          : 'MEDIUM'
        : params.requestedThinkingLevel === 'HIGH'
          ? 'HIGH'
          : highRiskFiles.length > 0 || titleHighRisk
            ? 'MEDIUM'
            : (params.requestedThinkingLevel ?? 'LOW');
    return {
      tier: 'principal',
      recommendedModel: model,
      thinkingLevel,
      shouldSkipLlm: false,
      reason:
        params.scanMode === 'hard'
          ? 'Hard Analyze full re-scan routed to Principal model'
          : highRiskFiles.length > 0 || titleHighRisk
            ? `High-risk security/DB/queue scope (${highRiskFiles[0] || 'PR title'}) routed to Principal model`
            : `Large/multi-file change (${changedLines} lines, ${Math.max(1, nonEmptyPaths.length)} files) routed to Principal model`,
      changedLines,
      highRiskFiles,
    };
  }

  // Tier 1: Small, low-risk change -> fast Lite model (unless user explicitly requested a different non-default model)
  const userPinnedCustomModel =
    Boolean(params.requestedModel) && params.requestedModel !== params.primaryModel;
  return {
    tier: 'lite',
    recommendedModel: userPinnedCustomModel ? (params.requestedModel as string) : params.liteModel,
    thinkingLevel: params.requestedThinkingLevel ?? 'LOW',
    shouldSkipLlm: false,
    reason: `Small low-risk change (${changedLines} lines) routed to Lite tier for lower latency & token cost`,
    changedLines,
    highRiskFiles: [],
  };
}

/**
 * Annotates unified diffs or plain source code with exact `[L<num>]` line tags for the LLM prompt
 * so AI findings report exact, grounded line numbers instead of guessing.
 */
export function annotateDiffWithLineNumbers(rawDiff: string): string {
  const lines = rawDiff.split('\n');
  const hasUnifiedHunks = lines.some((l) => /^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.test(l));

  if (!hasUnifiedHunks) {
    let lineCursor = 0;
    return lines
      .map((line) => {
        if (/^\/\/\s*===\s*File:\s*.+\s*===$/.test(line) || /^\+\+\+\s+b\//.test(line)) {
          lineCursor = 0;
          return line;
        }
        lineCursor += 1;
        return `[L${lineCursor}] ${line}`;
      })
      .join('\n');
  }

  let newLineNum = 0;
  return lines
    .map((line) => {
      const hunk = line.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/);
      if (hunk) {
        newLineNum = Number(hunk[1]) - 1;
        return line;
      }
      if (
        line.startsWith('diff --git ') ||
        line.startsWith('index ') ||
        line.startsWith('--- ') ||
        line.startsWith('+++ ') ||
        line.startsWith('// === File:')
      ) {
        newLineNum = 0;
        return line;
      }
      if (line.startsWith('-')) {
        return line;
      }
      if (line.startsWith('+') || line.startsWith(' ')) {
        newLineNum += 1;
        return `[L${newLineNum}] ${line}`;
      }
      return line;
    })
    .join('\n');
}

/**
 * Extracts only the files/line windows referenced by Pass-1 AI (`gemini`) findings
 * so Pass-2 verification never wastes tokens re-reading unrelated files or static findings.
 */
export function extractScopedDiffForFindings(params: {
  sanitizedDiff: string;
  findings: ReviewFinding[];
  maxChars?: number;
}): string {
  const maxChars = params.maxChars ?? 7000;
  const aiFindings = params.findings.filter((f) => f.source === 'gemini');
  if (aiFindings.length === 0) return '';

  const sections = splitDiffIntoFileSections(params.sanitizedDiff);
  if (sections.length <= 1) {
    return params.sanitizedDiff.slice(0, maxChars);
  }

  const normalize = (p: string) => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const targetPaths = new Set(aiFindings.map((f) => normalize(f.filePath)));

  const matched = sections.filter((s) => {
    const norm = normalize(s.path);
    if (targetPaths.has(norm)) return true;
    for (const target of targetPaths) {
      if (norm.endsWith(`/${target}`) || target.endsWith(`/${norm}`)) return true;
    }
    return false;
  });

  const chosen = matched.length > 0 ? matched : sections;
  const out: string[] = [];
  let used = 0;
  for (const sec of chosen) {
    const remaining = maxChars - used;
    if (remaining < 160) break;
    const chunk = sec.content.length <= remaining ? sec.content : sec.content.slice(0, remaining);
    out.push(chunk);
    used += chunk.length + 1;
  }
  return out.join('\n');
}

function tokenizeCodeForGrounding(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length >= 3);
}

/**
 * Deterministic 0-token post-parse grounding validator for AI findings:
 * - Preserves deterministic `static_analysis` and `repo_architecture` findings untouched.
 * - Snaps AI finding file paths to real PR files when basename matches.
 * - Penalizes or drops AI findings whose `suggestedFixBefore` code does not exist in the scanned diff/context.
 */
export function validateAndGroundAiFindings(params: {
  findings: ReviewFinding[];
  scannedCodeOrDiff: string;
  surroundingContext?: string;
  validFilePaths?: string[];
  defaultFilePath?: string;
}): GroundingValidationResult {
  const corpus = `${params.scannedCodeOrDiff}\n${params.surroundingContext || ''}`;
  const corpusTokens = new Set(tokenizeCodeForGrounding(corpus));
  const normalizedValidPaths = (params.validFilePaths || [])
    .map((p) => p.trim())
    .filter(Boolean);
  const normalizePath = (p: string) => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const validPathMap = new Map(normalizedValidPaths.map((p) => [normalizePath(p), p]));
  const basenameMap = new Map<string, string>();
  for (const p of normalizedValidPaths) {
    const base = normalizePath(p).split('/').pop();
    if (base && !basenameMap.has(base)) {
      basenameMap.set(base, p);
    }
  }

  const accepted: ReviewFinding[] = [];
  const droppedUngrounded: Array<{ finding: ReviewFinding; reason: string }> = [];
  let snappedFilePathsCount = 0;
  let penalizedCount = 0;

  for (const finding of params.findings) {
    // Deterministic engine findings are already grounded directly on exact parsed lines
    if (finding.source !== 'gemini') {
      accepted.push(finding);
      continue;
    }

    let resolvedPath = finding.filePath || params.defaultFilePath || 'unknown';
    let confidencePenalty = 0;
    const notes: string[] = [];

    if (normalizedValidPaths.length > 0) {
      const normCandidate = normalizePath(resolvedPath);
      const exactMatch = validPathMap.get(normCandidate);
      if (exactMatch) {
        resolvedPath = exactMatch;
      } else {
        const suffixMatch = normalizedValidPaths.find((vp) => {
          const nv = normalizePath(vp);
          return nv.endsWith(`/${normCandidate}`) || normCandidate.endsWith(`/${nv}`);
        });
        const base = normCandidate.split('/').pop() || '';
        const baseMatch = suffixMatch || basenameMap.get(base);
        if (baseMatch) {
          resolvedPath = baseMatch;
          snappedFilePathsCount += 1;
        } else if (normalizedValidPaths.length > 1) {
          confidencePenalty += 0.25;
          notes.push(`filePath "${resolvedPath}" not found in PR diff`);
        }
      }
    }

    // Check snippet grounding when a non-trivial suggestedFixBefore is provided
    const beforeSnippet = (finding.suggestedFixBefore || '').trim();
    if (beforeSnippet.length >= 16) {
      const snippetTokens = tokenizeCodeForGrounding(beforeSnippet);
      if (snippetTokens.length >= 3) {
        let matched = 0;
        for (const tok of snippetTokens) {
          if (corpusTokens.has(tok)) matched += 1;
        }
        const overlapRatio = matched / snippetTokens.length;
        if (overlapRatio < 0.25) {
          confidencePenalty += 0.28;
          notes.push(`snippet tokens grounded=${Math.round(overlapRatio * 100)}%`);
        }
      }
    }

    const adjustedConfidence = Math.max(0.1, Number((finding.confidence - confidencePenalty).toFixed(2)));
    if (confidencePenalty > 0) {
      penalizedCount += 1;
    }

    // Drop clearly hallucinated non-critical AI findings that fail grounding severely
    if (confidencePenalty >= 0.28 && adjustedConfidence < 0.55 && finding.severity !== 'critical') {
      droppedUngrounded.push({
        finding,
        reason: `Ungrounded AI finding (${notes.join('; ')})`,
      });
      continue;
    }

    accepted.push({
      ...finding,
      filePath: resolvedPath,
      confidence: adjustedConfidence,
    });
  }

  return {
    accepted,
    droppedUngrounded,
    snappedFilePathsCount,
    penalizedCount,
  };
}

/**
 * Lightweight lexical BM25-style relevance scorer used to select the highest-signal
 * decisions and learned rules for a specific PR diff (instead of blindly dumping recency-only slices).
 */
export function scoreTextRelevance(queryText: string, documentText: string): number {
  const queryTokens = tokenizeCodeForGrounding(queryText);
  if (queryTokens.length === 0) return 0;
  const docTokens = tokenizeCodeForGrounding(documentText);
  if (docTokens.length === 0) return 0;

  const querySet = new Set(queryTokens);
  const docFreq = new Map<string, number>();
  for (const tok of docTokens) {
    docFreq.set(tok, (docFreq.get(tok) || 0) + 1);
  }

  let score = 0;
  const avgLen = 40;
  const k1 = 1.2;
  const b = 0.75;
  const lenNorm = 1 - b + b * (docTokens.length / avgLen);

  for (const q of querySet) {
    const tf = docFreq.get(q) || 0;
    if (tf > 0) {
      // Longer identifiers (e.g. `AbortSignal`, `prefetch`, `request`) carry higher signal weight
      const idfWeight = q.length >= 7 ? 1.8 : q.length >= 5 ? 1.3 : 1.0;
      score += idfWeight * ((tf * (k1 + 1)) / (tf + k1 * lenNorm));
    }
  }
  return Number(score.toFixed(4));
}

export type ReviewShardDomain = 'security_auth' | 'data_api' | 'ui_client' | 'infra_tests';

export interface ReviewDomainShard {
  domain: ReviewShardDomain;
  label: string;
  filePaths: string[];
  diffContent: string;
  charCount: number;
  maxRiskScore: number;
}

const DOMAIN_SECURITY_RE =
  /(auth|security|crypto|token|oauth|jwt|session|permission|rbac|acl|payment|billing|checkout|wallet|webhook|middleware)/i;
const DOMAIN_DATA_API_RE =
  /(sql|mssql|postgres|mongo|mongoose|prisma|drizzle|db|query|repository|rabbitmq|amqp|kafka|queue|consumer|worker|route|controller|api|server|service|model|schema)/i;
const DOMAIN_INFRA_TEST_RE =
  /(\.test\.|\.spec\.|__tests__|\/tests?\/|docker|k8s|helm|terraform|\.github\/|ci\/|scripts?\/|config|tsconfig|eslint|package\.json)/i;

export function classifyFileDomain(filePath: string): ReviewShardDomain {
  const clean = filePath.trim();
  if (DOMAIN_SECURITY_RE.test(clean)) return 'security_auth';
  if (DOMAIN_INFRA_TEST_RE.test(clean)) return 'infra_tests';
  if (DOMAIN_DATA_API_RE.test(clean)) return 'data_api';
  return 'ui_client';
}

const DOMAIN_LABELS: Record<ReviewShardDomain, string> = {
  security_auth: 'Security, Auth & Payments',
  data_api: 'Backend API, Data & Queues',
  ui_client: 'Frontend UI & Client State',
  infra_tests: 'Infrastructure, Config & Tests',
};

/**
 * Partitions large multi-file PR diffs (>= 8 reviewable files or > 18,000 chars spanning >= 2 domains)
 * into balanced domain-coherent shards for Map-Reduce AI review so large PRs never lose recall
 * from single-prompt context dilution.
 */
export function partitionDiffIntoDomainShards(params: {
  rawDiff: string;
  minFilesForSharding?: number;
  minCharsForSharding?: number;
  maxCharsPerShard?: number;
  maxShards?: number;
}): ReviewDomainShard[] {
  const minFiles = params.minFilesForSharding ?? 8;
  const minChars = params.minCharsForSharding ?? 18_000;
  const maxCharsPerShard = params.maxCharsPerShard ?? 22_000;
  const maxShards = Math.max(2, Math.min(4, params.maxShards ?? 4));

  const sections = splitDiffIntoFileSections(params.rawDiff).filter((s) => !s.isNoise);
  if (sections.length < 2) return [];

  const totalChars = sections.reduce((sum, s) => sum + s.content.length, 0);
  if (sections.length < minFiles && totalChars <= minChars) {
    return [];
  }

  const buckets = new Map<ReviewShardDomain, DiffFileSection[]>();
  for (const sec of sections) {
    const domain = classifyFileDomain(sec.path);
    const list = buckets.get(domain) ?? [];
    list.push(sec);
    buckets.set(domain, list);
  }

  // Only shard when files naturally span >= 2 distinct domains
  if (buckets.size < 2) {
    return [];
  }

  const orderedDomains: ReviewShardDomain[] = [
    'security_auth',
    'data_api',
    'ui_client',
    'infra_tests',
  ];

  const shards: ReviewDomainShard[] = [];
  for (const domain of orderedDomains) {
    const files = buckets.get(domain);
    if (!files || files.length === 0) continue;

    // Sort highest risk files first inside each domain shard
    files.sort((a, b) => b.riskScore - a.riskScore);
    const chunks: string[] = [];
    const filePaths: string[] = [];
    let used = 0;
    let maxRiskScore = 0;

    for (const f of files) {
      const remaining = maxCharsPerShard - used;
      if (remaining < 180) break;
      const chunk =
        f.content.length <= remaining
          ? f.content
          : `${f.content.slice(0, remaining - 64)}\n// ... [truncated in ${f.path}]`;
      chunks.push(chunk);
      filePaths.push(f.path);
      used += chunk.length + 1;
      if (f.riskScore > maxRiskScore) maxRiskScore = f.riskScore;
    }

    if (filePaths.length > 0) {
      const diffContent = chunks.join('\n');
      shards.push({
        domain,
        label: DOMAIN_LABELS[domain],
        filePaths,
        diffContent,
        charCount: diffContent.length,
        maxRiskScore,
      });
    }
    if (shards.length >= maxShards) break;
  }

  return shards.length >= 2 ? shards : [];
}

