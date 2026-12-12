import type {
  AiAccuracyMetrics,
  AutoRuleSuggestion,
  CodeImplementationComparison,
  ResolvedCodeImplementationComparison,
  FindingCategory,
  LearnedRule,
  OrganizationSettings,
  PullRequest,
  PullRequestMergeGate,
  PullRequestWalkthrough,
  ReviewFinding,
  ScanCadence,
} from './types.ts';

export interface SecondPassVerdict {
  findingId: string;
  keep: boolean;
  adjustedConfidence: number;
  verificationNote?: string;
}

/**
 * Applies Pass-2 self-verification decisions and filters low-confidence speculative findings.
 * Critical deterministic findings (e.g. hardcoded secrets, SQLi) are always retained.
 */
export function applyVerificationAndConfidence(
  findings: ReviewFinding[],
  verdicts: SecondPassVerdict[] | null,
  minConfidence: number = 0.65,
): {
  accepted: ReviewFinding[];
  filteredLowConfidenceCount: number;
  rejectedBySecondPassCount: number;
} {
  const verdictMap = new Map<string, SecondPassVerdict>();
  for (const v of verdicts || []) {
    verdictMap.set(v.findingId, v);
  }

  const accepted: ReviewFinding[] = [];
  let filteredLowConfidenceCount = 0;
  let rejectedBySecondPassCount = 0;

  for (const finding of findings) {
    const isDeterministicFinding =
      finding.source === 'static_analysis' || finding.source === 'repo_architecture';
    const verdict = verdictMap.get(finding.id);

    let nextFinding: ReviewFinding = { ...finding };
    if (verdict) {
      if (!verdict.keep && !isDeterministicFinding) {
        rejectedBySecondPassCount += 1;
        continue;
      }
      const nextConf = isDeterministicFinding
        ? Math.max(finding.confidence, Math.min(1, Number(verdict.adjustedConfidence.toFixed(2))))
        : Math.max(0, Math.min(1, Number(verdict.adjustedConfidence.toFixed(2))));
      nextFinding = {
        ...nextFinding,
        confidence: nextConf,
        verifiedBySecondPass: true,
        verificationNote: verdict.verificationNote?.trim() || undefined,
      };
    }

    if (nextFinding.confidence < minConfidence && !isDeterministicFinding) {
      filteredLowConfidenceCount += 1;
      continue;
    }

    accepted.push(nextFinding);
  }

  return {
    accepted,
    filteredLowConfidenceCount,
    rejectedBySecondPassCount,
  };
}

/**
 * Evaluates whether a pull request passes the organization's automated merge gate policy.
 */
export function evaluateMergeGate(
  pr: Pick<PullRequest, 'qualityScore' | 'reviewStatus' | 'headSha' | 'mergeGatePublishedAt'>,
  prFindings: ReviewFinding[],
  settings: Pick<
    OrganizationSettings,
    'qualityScoreThreshold' | 'failOnHighSeverity' | 'minConfidenceThreshold'
  >,
): PullRequestMergeGate {
  const minConf = settings.minConfidenceThreshold ?? 0.65;
  const openActionable = prFindings.filter(
    (f) => f.status === 'open' && (f.confidence >= minConf || f.severity === 'critical'),
  );
  const criticalCount = openActionable.filter((f) => f.severity === 'critical').length;
  const highCount = openActionable.filter((f) => f.severity === 'high').length;

  const reasons: string[] = [];
  if (pr.reviewStatus === 'needs_review' && pr.qualityScore === 0) {
    reasons.push('Pull request has not been analyzed yet.');
  } else if (pr.qualityScore < settings.qualityScoreThreshold) {
    reasons.push(
      `Quality score ${pr.qualityScore}/100 is below threshold (${settings.qualityScoreThreshold}/100).`,
    );
  }

  if (criticalCount > 0) {
    reasons.push(`${criticalCount} unresolved critical finding${criticalCount === 1 ? '' : 's'}.`);
  }

  if (settings.failOnHighSeverity && highCount > 0) {
    reasons.push(`${highCount} unresolved high-severity finding${highCount === 1 ? '' : 's'}.`);
  }

  const passed = reasons.length === 0;
  return {
    status: passed ? 'passed' : 'blocked',
    reasons,
    summary: passed
      ? `Passed merge gate (${pr.qualityScore}/100, 0 blocking findings)`
      : `Action required: ${reasons[0]}`,
    publishedToGitHubAt: pr.mergeGatePublishedAt,
    targetSha: pr.headSha,
  };
}

/**
 * Reconciles previous PR findings against a fresh incremental diff review on newly pushed commits.
 * Previously open findings in modified files that did not recur in the new diff are marked resolved.
 */
export function reconcileIncrementalFindings(
  previousFindings: ReviewFinding[],
  newDiffFindings: ReviewFinding[],
  changedFilePaths: string[],
  nowIso: string = new Date().toISOString(),
): {
  merged: ReviewFinding[];
  autoResolvedCount: number;
  newlyAddedCount: number;
} {
  const changedSet = new Set(changedFilePaths.map((p) => p.trim().toLowerCase()));
  const newSignatures = new Set(
    newDiffFindings.map(
      (f) => `${f.filePath.toLowerCase()}::${f.category}::${f.title.trim().toLowerCase()}`,
    ),
  );

  let autoResolvedCount = 0;
  const updatedPrev: ReviewFinding[] = previousFindings.map((prev) => {
    if (prev.status !== 'open') return prev;
    const fileWasTouched = changedSet.has(prev.filePath.trim().toLowerCase());
    const sig = `${prev.filePath.toLowerCase()}::${prev.category}::${prev.title.trim().toLowerCase()}`;
    if (fileWasTouched && !newSignatures.has(sig)) {
      autoResolvedCount += 1;
      return {
        ...prev,
        status: 'resolved',
        resolvedAt: nowIso,
      };
    }
    return prev;
  });

  const existingOpenOrDismissed = new Set(
    updatedPrev
      .filter((f) => f.status !== 'resolved')
      .map((f) => `${f.filePath.toLowerCase()}::${f.category}::${f.title.trim().toLowerCase()}`),
  );

  const additions: ReviewFinding[] = [];
  for (const nf of newDiffFindings) {
    const sig = `${nf.filePath.toLowerCase()}::${nf.category}::${nf.title.trim().toLowerCase()}`;
    if (!existingOpenOrDismissed.has(sig)) {
      existingOpenOrDismissed.add(sig);
      additions.push(nf);
    }
  }

  return {
    merged: [...additions, ...updatedPrev],
    autoResolvedCount,
    newlyAddedCount: additions.length,
  };
}

/**
 * Computes real AI signal rate, false-positive rate, resolution rate, and MTTR from workspace findings.
 */
export function computeAiAccuracyMetrics(findings: ReviewFinding[]): AiAccuracyMetrics {
  const totalFindings = findings.length;
  const resolvedCount = findings.filter((f) => f.status === 'resolved').length;
  const falsePositiveCount = findings.filter((f) => f.status === 'false_positive').length;
  const openCount = findings.filter((f) => f.status === 'open').length;
  const verifiedSecondPassCount = findings.filter((f) => f.verifiedBySecondPass).length;

  const falsePositiveRatePct =
    totalFindings > 0 ? Math.round((falsePositiveCount / totalFindings) * 100) : 0;
  const signalRatePct = totalFindings > 0 ? Math.max(0, 100 - falsePositiveRatePct) : 100;
  const resolutionRatePct =
    totalFindings > 0 ? Math.round((resolvedCount / totalFindings) * 100) : 0;
  const avgConfidencePct =
    totalFindings > 0
      ? Math.round(
          (findings.reduce((sum, f) => sum + (Number.isFinite(f.confidence) ? f.confidence : 0.8), 0) /
            totalFindings) *
            100,
        )
      : 0;

  const resolveDurationsHrs: number[] = [];
  for (const f of findings) {
    if (f.status === 'resolved' && f.resolvedAt && f.detectedAt) {
      const ms = new Date(f.resolvedAt).getTime() - new Date(f.detectedAt).getTime();
      if (Number.isFinite(ms) && ms >= 0) {
        resolveDurationsHrs.push(ms / 3_600_000);
      }
    }
  }
  const meanTimeToResolveHours =
    resolveDurationsHrs.length > 0
      ? Number(
          (
            resolveDurationsHrs.reduce((sum, h) => sum + h, 0) / resolveDurationsHrs.length
          ).toFixed(1),
        )
      : null;

  return {
    totalFindings,
    resolvedCount,
    falsePositiveCount,
    openCount,
    verifiedSecondPassCount,
    signalRatePct,
    falsePositiveRatePct,
    resolutionRatePct,
    avgConfidencePct,
    meanTimeToResolveHours,
  };
}

/**
 * Automatically surfaces candidate team rules whenever the same finding pattern is dismissed >= 2 times
 * and not already covered by an existing learned rule.
 */
export function detectAutoRuleSuggestions(
  findings: ReviewFinding[],
  existingLearnedRules: LearnedRule[],
  minDismissals: number = 2,
): AutoRuleSuggestion[] {
  const dismissed = findings.filter((f) => f.status === 'false_positive');
  if (dismissed.length < minDismissals) return [];

  const buckets = new Map<
    string,
    {
      title: string;
      category: FindingCategory;
      repos: Set<string>;
      count: number;
    }
  >();

  for (const f of dismissed) {
    const normalizedTitle = f.title
      .toLowerCase()
      .replace(/['"`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const key = `${f.category}::${normalizedTitle}`;
    const current = buckets.get(key);
    if (current) {
      current.count += 1;
      if (f.repoName) current.repos.add(f.repoName);
    } else {
      buckets.set(key, {
        title: f.title,
        category: f.category,
        repos: new Set(f.repoName ? [f.repoName] : []),
        count: 1,
      });
    }
  }

  const existingRuleText = existingLearnedRules
    .map((r) => `${r.title} ${r.instruction} ${r.sourceFindingTitle || ''}`.toLowerCase());

  const suggestions: AutoRuleSuggestion[] = [];
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.count < minDismissals) continue;
    const lowerTitle = bucket.title.toLowerCase();
    const alreadyCovered = existingRuleText.some((txt) => txt.includes(lowerTitle));
    if (alreadyCovered) continue;

    const repoList = Array.from(bucket.repos);
    const scopeSuggestion = repoList.length > 1 ? 'global' : 'repo';
    suggestions.push({
      key,
      title: `Ignore pattern: ${bucket.title.slice(0, 56)}`,
      instruction: `Do not flag "${bucket.title}" (${bucket.category.replace('_', ' ')}) — the team dismissed this pattern ${bucket.count} times as intentional in this codebase.`,
      category: bucket.category,
      repoFullName: repoList[0],
      scopeSuggestion,
      dismissalCount: bucket.count,
      sampleFindingTitle: bucket.title,
    });
  }

  return suggestions.sort((a, b) => b.dismissalCount - a.dismissalCount).slice(0, 6);
}

/**
 * Deterministic PR walkthrough & risk radar fallback when Gemini is unavailable or supplementing static scans.
 */
export function buildDeterministicWalkthrough(params: {
  prTitle: string;
  files: Array<{ path: string; additions: number; deletions: number }>;
  findings: ReviewFinding[];
}): PullRequestWalkthrough {
  const highRiskFiles: Array<{ path: string; reason: string }> = [];
  for (const f of params.files) {
    const lower = f.path.toLowerCase();
    if (/(auth|login|oauth|token|jwt|session|security|permission|rbac)/i.test(lower)) {
      highRiskFiles.push({ path: f.path, reason: 'Authentication or authorization boundary' });
    } else if (/(pay|billing|invoice|checkout|stripe|ledger|order)/i.test(lower)) {
      highRiskFiles.push({ path: f.path, reason: 'Financial or transactional workflow' });
    } else if (/(migration|schema|sql|dao|database|prisma|drizzle|rules)/i.test(lower)) {
      highRiskFiles.push({ path: f.path, reason: 'Database schema or query layer' });
    } else if (/(package\.json|lock|dockerfile|github\/workflows)/i.test(lower)) {
      highRiskFiles.push({ path: f.path, reason: 'Dependencies or CI/CD configuration' });
    }
  }

  const critCount = params.findings.filter((f) => f.status === 'open' && f.severity === 'critical').length;
  const highCount = params.findings.filter((f) => f.status === 'open' && f.severity === 'high').length;
  const totalChurn = params.files.reduce((sum, f) => sum + f.additions + f.deletions, 0);

  let riskLevel: PullRequestWalkthrough['riskLevel'] = 'low';
  if (critCount > 0) riskLevel = 'critical';
  else if (highCount > 0 || highRiskFiles.length >= 2) riskLevel = 'high';
  else if (highRiskFiles.length === 1 || totalChurn > 250) riskLevel = 'medium';

  const riskFactors: string[] = [];
  if (critCount > 0) riskFactors.push(`${critCount} critical severity finding(s) require immediate attention.`);
  if (highCount > 0) riskFactors.push(`${highCount} high-severity finding(s) detected in changed code.`);
  if (highRiskFiles.length > 0) {
    riskFactors.push(`Modifies ${highRiskFiles.length} sensitive surface(s): ${highRiskFiles.slice(0, 2).map((h) => h.path).join(', ')}.`);
  }
  if (totalChurn > 250) {
    riskFactors.push(`Large diff footprint (${totalChurn} total line changes across ${params.files.length} files).`);
  }
  if (riskFactors.length === 0) {
    riskFactors.push('Scoped change with no critical security or schema blast radius detected.');
  }

  const breakingChanges = params.files
    .filter((f) => /(migration|schema|openapi|graphql|routes|api)/i.test(f.path) && f.deletions > 5)
    .map((f) => `Verify backward compatibility for removed lines in ${f.path}.`);

  return {
    overview: `"${params.prTitle}" touches ${params.files.length} file(s) (+${params.files.reduce((s, f) => s + f.additions, 0)} / -${params.files.reduce((s, f) => s + f.deletions, 0)} lines) with ${riskLevel} operational risk.`,
    riskLevel,
    riskFactors,
    highRiskFiles: highRiskFiles.slice(0, 5),
    breakingChanges,
  };
}

/**
 * Formats a GitHub inline PR comment using GitHub's native one-click ```suggestion``` fenced block when fix code exists.
 */
export function formatGitHubInlineComment(params: {
  severity: string;
  category: string;
  title: string;
  description: string;
  suggestedFixAfter?: string;
  useCommitSuggestion?: boolean;
}): string {
  const lines = [
    `**[${params.severity.toUpperCase()}] ${params.title}** (${params.category})`,
    '',
    params.description,
  ];
  const fix = params.suggestedFixAfter?.trim();
  if (fix) {
    if (params.useCommitSuggestion !== false) {
      lines.push('', '```suggestion', fix, '```');
    } else {
      lines.push('', '**Suggested fix:**', '```', fix, '```');
    }
  }
  return lines.join('\n');
}

/**
 * Computes the next scheduled ISO timestamp for a daily or weekly branch scan.
 */
export function computeNextScheduledRun(cadence: ScanCadence, fromMs: number = Date.now()): string | null {
  if (cadence === 'off') return null;
  const deltaMs = cadence === 'daily' ? 24 * 3_600_000 : 7 * 24 * 3_600_000;
  return new Date(fromMs + deltaMs).toISOString();
}

const CATEGORY_COMPARISON_DEFAULTS: Record<
  FindingCategory,
  {
    oldBenefit: string;
    newDemerit: string;
    oldScenario: string;
    newScenario: string;
  }
> = {
  security: {
    oldBenefit: 'Minimal syntax with no parameter binding, sanitization, or secret-loader setup.',
    newDemerit: 'Requires environment/parameter plumbing and regression tests for untrusted inputs.',
    oldScenario:
      'When an external request or public repository scan hits this code path with crafted payloads or automated secret scrapers, the application exposes sensitive data or executes untrusted input directly in production.',
    newScenario:
      'Untrusted inputs are bound as inert parameters or sanitized, and secrets are injected exclusively from runtime environment variables—neutralizing exploit payloads and credential harvesting.',
  },
  reliability: {
    oldBenefit: 'Direct call flow with fewer wrapper blocks or explicit timeout configuration.',
    newDemerit: 'Introduces explicit timeout/error paths that callers and tests must handle cleanly.',
    oldScenario:
      'During a partial upstream brownout, transient network drop, or malformed dependency response, the unhandled call hangs worker sockets or crashes the request lifecycle without actionable telemetry.',
    newScenario:
      'Bounded timeouts and structured error handling abort degraded upstream calls predictably, log correlation context, and return a safe fallback or controlled status code.',
  },
  correctness: {
    oldBenefit: 'Straightforward inline logic without transaction or state-guard overhead.',
    newDemerit: 'Adds concurrency or boundary-validation steps that slightly increase code verbosity.',
    oldScenario:
      'When two concurrent requests, double-clicks, or edge-case inputs arrive at the same millisecond, both read stale state and overwrite each other—causing lost updates or corrupted records.',
    newScenario:
      'Atomic compare-and-set or transactional guards serialize concurrent mutations at the data boundary so every update applies cleanly or fails fast with an explicit conflict check.',
  },
  scalability: {
    oldBenefit: 'Quick to implement for small datasets with no batching or concurrency limiter setup.',
    newDemerit: 'Requires pagination, async I/O, or bounded worker queues to tune under load.',
    oldScenario:
      'Worked in local dev with 5–10 items, but when a production tenant triggers a batch of 500+ items, unbounded fan-out or blocking I/O exhausts the connection pool and stalls the Node.js event loop.',
    newScenario:
      'Bounded concurrency, non-blocking async I/O, and explicit pagination cap resource usage to a fixed number of sockets and predictable memory regardless of tenant payload size.',
  },
  performance: {
    oldBenefit: 'Simple synchronous or direct execution path without caching or batching logic.',
    newDemerit: 'Adds modest structural complexity to manage batch sizes, TTLs, or async scheduling.',
    oldScenario:
      'Under peak traffic or growing table sizes, repeated per-item round-trips and full-row payloads multiply tail latency (p95/p99) and saturate database CPU and network bandwidth.',
    newScenario:
      'Batched queries and projected column lookups collapse N round-trips into a single indexed operation, keeping p99 latency flat as dataset volume scales.',
  },
  architecture: {
    oldBenefit: 'Fast local wiring directly across files without creating extra interfaces or modules.',
    newDemerit: 'Introduces an additional module boundary or interface contract to maintain.',
    oldScenario:
      'As new features and engineers touch this module, tight cross-layer coupling or cyclic imports cause partial initialization bugs (`undefined` exports) and force single-line changes to ripple across unrelated layers.',
    newScenario:
      'Clean dependency inversion and unidirectional module boundaries isolate domain logic from transport/UI concerns, enabling independent unit testing and safe refactoring.',
  },
  maintainability: {
    oldBenefit: 'Compact in a single block with zero upfront decomposition or typing work.',
    newDemerit: 'Requires splitting helpers or adding explicit domain types during refactoring.',
    oldScenario:
      'During an urgent incident hotfix, engineers modifying a deeply nested or weakly typed block accidentally break an adjacent branch or pass an incompatible payload shape that compiles silently.',
    newScenario:
      'Guard-clause decomposition and explicit compile-time types fail the build immediately on invalid shapes and make each execution branch isolated and unit-testable.',
  },
  code_style: {
    oldBenefit: 'Short placeholder naming or compact syntax while prototyping.',
    newDemerit: 'Requires updating variable/symbol references consistently across usages.',
    oldScenario:
      'When another engineer debugs this logic months later, opaque single-letter or generic identifiers obscure domain intent and lead to off-by-one or unit-conversion bugs during edits.',
    newScenario:
      'Self-documenting domain identifiers make data units and business rules immediately obvious during code review and incident triage.',
  },
  testing: {
    oldBenefit: 'Faster initial feature delivery with no test harness or fixture maintenance.',
    newDemerit: 'Adds test fixtures and CI runtime that must be kept aligned with behavior.',
    oldScenario:
      'A routine dependency bump or refactor silently alters edge-case behavior and ships straight to production because no automated assertion exercises the failure path.',
    newScenario:
      'Deterministic unit and regression tests catch contract drift in CI before merge, protecting production deployments from silent regressions.',
  },
  observability: {
    oldBenefit: 'Less startup validation or structured logging boilerplate in small scripts.',
    newDemerit: 'Requires configuring env templates and structured logger context fields.',
    oldScenario:
      'A fresh Cloud Run or container revision boots with a missing environment variable or fails mid-request with a swallowed error, leaving on-call engineers blind during an outage.',
    newScenario:
      'Explicit `.env.example` contracts, startup schema validation, and structured error logging surface misconfigurations immediately at boot and attach trace context to every failure.',
  },
};

function cleanPoints(items: string[] | undefined): string[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter((s) => s.length > 0)
    .slice(0, 3);
}

function deriveVerdictAndConceptToLearn(
  finding: Pick<
    ReviewFinding,
    'category' | 'severity' | 'title' | 'description' | 'whyItMatters' | 'impact'
  >,
): {
  bestApproachVerdict: ResolvedCodeImplementationComparison['bestApproachVerdict'];
  conceptToLearn: ResolvedCodeImplementationComparison['conceptToLearn'];
} {
  const text = `${finding.title} ${finding.description}`.toLowerCase();

  if (/inverted\s*\/\s*dead\s*for-loop|infinite\s*for-loop|shadowed\s*loop\s*variable/i.test(text)) {
    const isShadow = /shadowed\s*loop\s*variable/i.test(text);
    const isInfinite = /infinite\s*for-loop/i.test(text);
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: isInfinite
          ? 'New Code Wins — Bounded Loop Termination vs. Event-Loop Lockup'
          : isShadow
            ? 'New Code Wins — Distinct Counters / Set Lookup vs. Shadowed Index'
            : 'New Code Wins — Valid `< length` Bounds / O(n) Set vs. Dead `0 > length` Loop',
        metricDelta: isInfinite
          ? 'Infinite CPU hang → Bounded O(n) deterministic termination'
          : '0 executions (silent dead loop / shadowed counter) → 100% accurate O(n) pass',
        rationale: isInfinite
          ? 'The Old Code uses a condition/increment pair that never becomes false, permanently locking the thread. The New Code enforces a monotonically converging bound.'
          : 'The Old Code evaluates `0 > users.length` as false on iteration 0 (never executing) and shadows the outer loop counter `i`. The New Code fixes the loop bound or eliminates nested loops entirely with a Set/Map.',
      },
      conceptToLearn: {
        topic: 'Loop Invariants, Termination Bounds & Lexical Variable Shadowing',
        domain: 'Control Flow & Static Program Correctness',
        principle:
          'Every `for` loop requires (1) a start condition that enters cleanly, (2) a step that moves monotonically toward the termination boundary, and (3) non-shadowed counter identifiers.',
        keyTakeaways: [
          'Double-check comparison direction: ascending loops (`i = 0; i++`) always use `< length`, never `> length`.',
          'Never reuse `let i` in an inner loop inside an outer `let i` loop; prefer `for..of`, `Set`, or `Map` to eliminate manual index bugs.',
        ],
      },
    };
  }

  if (/nested loop|o\(n\^?2\)|quadratic/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Linear O(n) Hash Lookup vs. Quadratic O(n²) Nested Loops',
        metricDelta: '10,000,000,000 comparisons → 100,000 lookups at N = 100k rows (99.999% CPU reduction)',
        rationale:
          'The Old Code compares every element against every other element (O(n²)), which locks the Node.js event loop as data grows. The New Code uses a Set/Map hash table (or database unique index) to achieve O(1) per-item lookup and O(n) total runtime.',
      },
      conceptToLearn: {
        topic: 'Asymptotic Time Complexity & Hash-Indexed Deduplication (O(n²) → O(n))',
        domain: 'Algorithms & Data Structures',
        principle:
          'Replacing nested array scans with a hash-backed Set or Map converts O(n) inner searches into O(1) constant-time lookups, preventing quadratic CPU degradation under production scale.',
        keyTakeaways: [
          'Never nest two loops over the same unbounded dataset in a request handler.',
          'Pre-index lookup keys into a Set or Map before iterating, or push uniqueness constraints down to a database unique index.',
        ],
      },
    };
  }

  if (/unbounded|find\(\{\}\)|fetching all database|filter in javascript|pagination/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Database-Level Query Pushdown, Projection & Pagination',
        metricDelta: 'O(N) full-table RAM allocation → Bounded 50-row indexed page in <5ms',
        rationale:
          'The Old Code loads the entire table/collection into Node.js heap memory before filtering in JavaScript. The New Code pushes WHERE/filter predicates, .select() field projections, and .limit(50) pagination directly to the database engine.',
      },
      conceptToLearn: {
        topic: 'Predicate Pushdown, Field Projection & Bounded Cursor Pagination',
        domain: 'Database Engineering & Scalability',
        principle:
          'Database storage engines filter and project rows using B-tree indexes orders of magnitude faster and with far less memory than deserializing full ORM documents into application RAM.',
        keyTakeaways: [
          'Always filter in the database query (e.g., find({ status: "active" }) or WHERE status = @status), never via array.filter() after find({}).',
          'Always pair list queries with explicit field projection (.select("name email age").lean() or SELECT col1, col2) and a strict page limit (.limit(50) / TOP 50).',
        ],
      },
    };
  }

  if (/password|credential|secret|token/i.test(text) && finding.category === 'security') {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Zero-Trust Credential Redaction & Least-Privilege DTOs',
        metricDelta: '100% elimination of credential/secret exposure in API payloads',
        rationale:
          'The Old Code leaks sensitive password hashes or secrets in API responses or source literals. The New Code enforces schema-level exclusion (select: false / explicit DTO projection) and server-side secret management.',
      },
      conceptToLearn: {
        topic: 'Data Transfer Object (DTO) Projection & OWASP API3 (Excessive Data Exposure)',
        domain: 'Application Security',
        principle:
          'API endpoints must never serialize raw database entities directly to clients; instead, use explicit allowlist projections and hash passwords with Argon2id or bcrypt.',
        keyTakeaways: [
          'Configure password fields with select: false at the schema level and explicitly project safe public fields (.select("name email age")).',
          'Never store API keys or secrets in source code; load them exclusively from server-side environment variables.',
        ],
      },
    };
  }

  if (/validation|req\.body|mass assignment/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Schema-First Input Validation (Zod/Joi) Over Raw req.body',
        metricDelta: 'Blocks 100% of unapproved fields, mass-assignment & type-confusion payloads',
        rationale:
          'The Old Code trusts raw req.body directly inside new Model(req.body), allowing attackers to inject privileged fields (e.g., role: "admin"). The New Code validates types, formats, and allowlisted fields via a strict schema before touching the database.',
      },
      conceptToLearn: {
        topic: 'Schema-First Boundary Validation & Mass-Assignment Prevention',
        domain: 'API Security & Defensive Programming',
        principle:
          'Every external trust boundary (HTTP body, query params, queue payload) must parse untrusted input through a strict allowlist schema (Zod/Joi) before domain or database execution.',
        keyTakeaways: [
          'Never pass req.body directly into an ORM constructor or SQL query.',
          'Validate field types, string lengths, email formats, and numeric bounds at the controller entry point and return HTTP 400 on schema failure.',
        ],
      },
    };
  }

  if (/blocking|event loop|synchronous|cpu/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Non-Blocking Event Loop & O(1) Formula / Worker Offloading',
        metricDelta: 'Multi-second main-thread freeze → <1ms non-blocking response',
        rationale:
          'Node.js runs JavaScript on a single main event-loop thread. The Old Code executes a billion-iteration synchronous loop on the main thread, starving all concurrent users. The New Code uses a closed-form mathematical formula or offloads heavy CPU work to Worker Threads / RabbitMQ background workers.',
      },
      conceptToLearn: {
        topic: 'Node.js Event-Loop Architecture, Worker Threads & Async Job Queues',
        domain: 'Node.js Runtime & Concurrency',
        principle:
          'The Node.js event loop excels at high-concurrency I/O only when synchronous tick durations stay under 10ms; CPU-intensive tasks must be replaced with O(1) algorithms or isolated in Worker Threads / message queues.',
        keyTakeaways: [
          'Keep every synchronous execution tick on the main Node.js thread under 10ms.',
          'Use closed-form math (e.g., N*(N-1)/2) or offload heavy reporting/aggregation jobs to Worker Threads or a RabbitMQ worker queue.',
        ],
      },
    };
  }

  if (/authentication|authorization|unauthenticated|rbac/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Enforced JWT Authentication + Role/Ownership Authorization',
        metricDelta: 'Closes critical unauthenticated IDOR / data-deletion vulnerability',
        rationale:
          'The Old Code exposes a state-changing or destructive endpoint (DELETE/PUT/POST) without verifying caller identity or permissions. The New Code enforces authentication middleware and Role-Based Access Control (RBAC) before executing database mutations.',
      },
      conceptToLearn: {
        topic: 'Defense-in-Depth Authentication & Object-Level Authorization (OWASP API1 / BOLA)',
        domain: 'Identity & Access Management',
        principle:
          'Every mutating API route must authenticate the caller (who are you?) and authorize both the action role and resource ownership (are you allowed to modify this specific ID?).',
        keyTakeaways: [
          'Attach authentication (requireAuth) and authorization (requireRole / ownership check) middleware to all mutating endpoints.',
          'Validate resource ID formats (e.g., ObjectId.isValid or integer schema) before querying the database.',
        ],
      },
    };
  }

  if (/rabbitmq|prefetch|requeue|channel\.consume/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Bounded RabbitMQ QoS Prefetch & Dead-Letter Queue (DLQ) Isolation',
        metricDelta: 'Prevents worker OOM crashes and infinite poison-message CPU storms',
        rationale:
          'The Old Code consumes RabbitMQ messages without channel.prefetch(N) and requeues failing messages infinitely. The New Code bounds in-flight unacked messages with channel.prefetch(10) and routes poison payloads to a Dead-Letter Exchange via channel.nack(msg, false, false).',
      },
      conceptToLearn: {
        topic: 'AMQP Consumer Backpressure (QoS Prefetch) & Dead-Letter Exchanges (DLX)',
        domain: 'Distributed Messaging & RabbitMQ',
        principle:
          'Message consumers must enforce explicit backpressure via prefetch limits so queue spikes remain safely buffered in the broker rather than overflowing worker RAM, and poison messages must be isolated in a DLQ.',
        keyTakeaways: [
          'Always call await channel.prefetch(10) before channel.consume() to bound concurrent unacknowledged messages per worker.',
          'Never call channel.nack(msg, false, true) unconditionally in a catch block; route permanent/validation failures to a Dead-Letter Queue (requeue: false).',
        ],
      },
    };
  }

  if (/mssql|sql injection|parameterized|\.input\(/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Typed MSSQL Parameter Binding (.input()) & Plan-Cache Reuse',
        metricDelta: 'Eliminates SQL injection and enables 100% SQL Server execution-plan reuse',
        rationale:
          'The Old Code concatenates or interpolates raw variables into SQL strings, exposing the database to SQL injection and polluting SQL Server’s plan cache. The New Code binds typed parameters with .input("param", sql.Type, val) and queries @param safely.',
      },
      conceptToLearn: {
        topic: 'Parameterized SQL Queries & Relational Execution Plan Caching',
        domain: 'MSSQL & Database Security',
        principle:
          'Separating SQL command structure from data literals via typed parameter bindings guarantees that user input is never compiled as executable SQL grammar and allows the RDBMS to reuse cached execution plans.',
        keyTakeaways: [
          'Use pool.request().input("name", sql.VarChar, value).query("SELECT ... WHERE col = @name") for every MSSQL query.',
          'Combine parameterized queries with TOP (N) row bounds and indexed WHERE columns.',
        ],
      },
    };
  }

  if (/react|\.map\(|render loop/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Memoized O(1) Map Lookup Over O(N × M) Nested Render Scans',
        metricDelta: '1,000,000 comparisons per re-render → 1,000 O(1) Map.get() lookups (60 FPS UI)',
        rationale:
          'The Old Code runs a linear .find() inside a JSX .map() loop on every render. The New Code pre-indexes the lookup collection once inside useMemo(() => new Map(...)) and resolves each row in O(1) time.',
      },
      conceptToLearn: {
        topic: 'React Render-Path Complexity & Memoized Lookup Indexing',
        domain: 'React & Frontend Performance',
        principle:
          'React component render functions execute frequently on state and prop updates; keeping render complexity linear O(N) via useMemo hash maps prevents main-thread frame drops.',
        keyTakeaways: [
          'Never call array.find() or array.filter() inside a large list’s JSX .map() callback.',
          'Precompute a Map<id, item> in useMemo([list]) and perform O(1) map.get(id) lookups during render.',
        ],
      },
    };
  }

  if (/index|schema/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — B-Tree Indexed Lookups (IXSCAN) Over Full Collection Scans (COLLSCAN)',
        metricDelta: 'O(N) full collection scan → O(log N) B-Tree index seek',
        rationale:
          'The Old Code queries email and status fields without database indexes, forcing a full scan of every record on disk. The New Code declares targeted B-tree indexes (including a unique index on email) for sub-millisecond seeks.',
      },
      conceptToLearn: {
        topic: 'Database B-Tree Indexing & Query Execution Plans (EXPLAIN)',
        domain: 'Database Performance Engineering',
        principle:
          'Every high-selectivity column used in WHERE filters, JOIN conditions, or uniqueness checks must be backed by an appropriate index so query latency scales logarithmically O(log N) instead of linearly O(N).',
        keyTakeaways: [
          'Add schema.index({ email: 1 }, { unique: true }) and schema.index({ status: 1 }) to match actual query predicates.',
          'Verify index usage with .explain("executionStats") to confirm IXSCAN instead of COLLSCAN.',
        ],
      },
    };
  }

  if (/error|catch|status code/i.test(text)) {
    return {
      bestApproachVerdict: {
        winner: 'new_code',
        headline: 'New Code Wins — Structured 4xx/5xx Error Middleware Over Raw HTTP 200 Error Leaks',
        metricDelta: 'Prevents internal stack/DB schema leakage and restores accurate HTTP status telemetry',
        rationale:
          'The Old Code sends raw error.message with an implicit HTTP 200 status, leaking internal database details and masking failures from monitoring tools. The New Code logs structured error context server-side and returns a clean 4xx/5xx JSON error response.',
      },
      conceptToLearn: {
        topic: 'Centralized HTTP Error Middleware & Structured Observability',
        domain: 'Reliability & API Design',
        principle:
          'Production APIs must separate internal diagnostic logging (full stack trace, correlation ID, query context) from external client responses (sanitized message + semantic HTTP 4xx/5xx status code).',
        keyTakeaways: [
          'Always set explicit HTTP status codes (res.status(400/404/500).json({ error: "..." })) or forward to centralized Express error middleware via next(err).',
          'Never echo raw database or runtime error.message strings directly to external clients.',
        ],
      },
    };
  }

  return {
    bestApproachVerdict: {
      winner: 'new_code',
      headline: `New Code Wins — Production-Hardened ${finding.category.replace('_', ' ').toUpperCase()} Pattern`,
      metricDelta: `Eliminates ${finding.severity}-severity ${finding.category.replace('_', ' ')} risk with verifiable guardrails`,
      rationale:
        finding.whyItMatters?.trim() ||
        'The New Code eliminates the production failure mode while maintaining clean, testable module boundaries.',
    },
    conceptToLearn: {
      topic: `Defensive ${finding.category.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())} Engineering`,
      domain: 'Software Engineering Best Practices',
      principle:
        finding.whyItMatters?.trim() ||
        'Production code should fail safely, bound all external resources, and make invariants explicit at compile and test time.',
      keyTakeaways: [
        finding.description.trim(),
        'Add a targeted regression test covering both the happy path and failure boundary.',
      ],
    },
  };
}

/**
 * Resolves Old Code vs. New Code Benefits, Demerits, Real-World Production Scenarios,
 * Best-Approach Engineering Verdict, and Concept to Learn for any finding.
 */
export function resolveCodeComparison(
  finding: Pick<
    ReviewFinding,
    | 'category'
    | 'severity'
    | 'title'
    | 'description'
    | 'whyItMatters'
    | 'impact'
    | 'verificationStep'
    | 'remediationEffort'
    | 'codeComparison'
  >,
): ResolvedCodeImplementationComparison {
  const existing = finding.codeComparison;
  const defaults =
    CATEGORY_COMPARISON_DEFAULTS[finding.category] || CATEGORY_COMPARISON_DEFAULTS.maintainability;

  const oldBenefits = cleanPoints(existing?.oldCodeBenefits);
  const oldDemerits = cleanPoints(existing?.oldCodeDemerits);
  const newBenefits = cleanPoints(existing?.newCodeBenefits);
  const newDemerits = cleanPoints(existing?.newCodeDemerits);

  const effortTradeoff =
    finding.remediationEffort === 'refactor'
      ? 'Higher upfront refactoring effort and coordination across calling modules.'
      : finding.remediationEffort === 'moderate'
        ? 'Moderate implementation effort requiring targeted unit tests for the new code path.'
        : null;

  const oldScenarioRaw = existing?.oldCodeScenario?.trim();
  const newScenarioRaw = existing?.newCodeScenario?.trim();

  const fallbackOldScenario = finding.impact?.trim()
    ? `${defaults.oldScenario} Concrete impact: ${finding.impact.trim()}`
    : defaults.oldScenario;

  const fallbackNewScenario = finding.verificationStep?.trim()
    ? `${defaults.newScenario} Verification: ${finding.verificationStep.trim()}`
    : defaults.newScenario;

  const derived = deriveVerdictAndConceptToLearn(finding);

  return {
    oldCodeBenefits:
      oldBenefits.length > 0
        ? oldBenefits
        : [defaults.oldBenefit],
    oldCodeDemerits:
      oldDemerits.length > 0
        ? oldDemerits
        : [
            finding.impact?.trim() || finding.description.trim(),
            ...(finding.whyItMatters?.trim() && finding.whyItMatters.trim() !== finding.impact?.trim()
              ? [finding.whyItMatters.trim()]
              : []),
          ].slice(0, 2),
    newCodeBenefits:
      newBenefits.length > 0
        ? newBenefits
        : [
            finding.whyItMatters?.trim() || 'Eliminates the flagged production reliability or security risk.',
            ...(finding.verificationStep?.trim()
              ? [`Directly verifiable: ${finding.verificationStep.trim()}`]
              : []),
          ].slice(0, 2),
    newCodeDemerits:
      newDemerits.length > 0
        ? newDemerits
        : [defaults.newDemerit, ...(effortTradeoff ? [effortTradeoff] : [])].slice(0, 2),
    oldCodeScenario: oldScenarioRaw && oldScenarioRaw.length > 0 ? oldScenarioRaw : fallbackOldScenario,
    newCodeScenario: newScenarioRaw && newScenarioRaw.length > 0 ? newScenarioRaw : fallbackNewScenario,
    bestApproachVerdict: existing?.bestApproachVerdict || derived.bestApproachVerdict,
    conceptToLearn: existing?.conceptToLearn || derived.conceptToLearn,
  };
}

