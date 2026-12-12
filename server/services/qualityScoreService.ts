import type {
  FindingCategory,
  PrioritizedRemediationItem,
  QualityCategoryScore,
  RemediationEffort,
  ReviewFinding,
  ScoringWeights,
  Severity,
} from '../../shared/types.ts';

export const SCORE_ALGORITHM_VERSION = 'v1.3.0';

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  critical: 22,
  high: 10,
  medium: 4,
  low: 1,
  informational: 0,
};

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  informational: 1,
};

const VETERAN_PRIORITY_ORDER: Record<FindingCategory, { order: number; rationale: string }> = {
  security: {
    order: 1,
    rationale: 'Fix security holes and data-exposure risks first.',
  },
  reliability: {
    order: 2,
    rationale: 'Close fault-tolerance gaps on critical paths before production outages.',
  },
  correctness: {
    order: 2,
    rationale: 'Prevent data corruption, race conditions, and silent failures on core flows.',
  },
  testing: {
    order: 3,
    rationale: 'Add missing regression tests around risky and failure-prone code paths.',
  },
  architecture: {
    order: 4,
    rationale: 'Resolve modularity, cycle, and layer-leakage issues slowing future changes.',
  },
  scalability: {
    order: 5,
    rationale: 'Address 10x traffic bottlenecks (N+1, unbounded queries, blocking hot paths).',
  },
  performance: {
    order: 5,
    rationale: 'Eliminate avoidable latency, memory bloat, and algorithmic bottlenecks.',
  },
  observability: {
    order: 6,
    rationale: 'Improve startup validation, health signals, and structured error visibility.',
  },
  maintainability: {
    order: 6,
    rationale: 'Refactor high-complexity code and dead paths to cut maintenance overhead.',
  },
  code_style: {
    order: 6,
    rationale: 'Polish naming and style consistency (prefer automated linters where possible).',
  },
};

export function assignVeteranPriority(finding: Pick<ReviewFinding, 'category' | 'severity'>): number {
  const base = VETERAN_PRIORITY_ORDER[finding.category]?.order ?? 6;
  if (finding.severity === 'critical' && base > 2) return 1;
  return base;
}

export function estimateRemediationEffort(
  finding: Pick<ReviewFinding, 'category' | 'severity' | 'suggestedFixAfter'>,
): RemediationEffort {
  if (finding.category === 'architecture') return 'refactor';
  if (
    finding.suggestedFixAfter &&
    finding.suggestedFixAfter.split('\n').length <= 6 &&
    finding.category !== 'testing'
  ) {
    return 'quick_win';
  }
  if (finding.severity === 'low' || finding.severity === 'informational') {
    return 'quick_win';
  }
  return 'moderate';
}

/**
 * Ranks active findings into a Technical Debt & Remediation Roadmap following
 * the Veteran's Prioritization Rule:
 * 1. Security & Data-Loss -> 2. Fault Tolerance & Correctness -> 3. Missing Tests
 * -> 4. Modularity & Architecture -> 5. Scalability/Perf -> 6. Maintainability/Style
 */
export function buildPrioritizedRoadmap(
  findings: ReviewFinding[],
  maxItems: number = 8,
): PrioritizedRemediationItem[] {
  const open = findings.filter((f) => f.status === 'open');
  const sorted = [...open].sort((a, b) => {
    const pA = a.priorityOrder ?? assignVeteranPriority(a);
    const pB = b.priorityOrder ?? assignVeteranPriority(b);
    if (pA !== pB) return pA - pB;
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    return b.confidence - a.confidence;
  });

  return sorted.slice(0, maxItems).map((f) => {
    const rule = VETERAN_PRIORITY_ORDER[f.category] ?? VETERAN_PRIORITY_ORDER.maintainability;
    return {
      rank: f.priorityOrder ?? assignVeteranPriority(f),
      title: f.title,
      categoryLabel: f.category.replace('_', ' '),
      severity: f.severity,
      effort: f.remediationEffort ?? estimateRemediationEffort(f),
      rationale: f.impact || f.whyItMatters || rule.rationale,
      filePath: f.filePath,
      lineNumber: f.lineNumber,
      findingId: f.id,
    };
  });
}

/**
 * Deterministic 0-100 quality score calculation.
 * Identical active findings and scoring weights always yield the exact same score.
 * Resolved or false-positive findings do not penalize the current PR score.
 */
export function calculateQualityScore(
  findings: Pick<ReviewFinding, 'severity' | 'status'>[],
  weights: ScoringWeights = DEFAULT_SCORING_WEIGHTS,
): {
  score: number;
  algorithmVersion: string;
  totalDeduction: number;
  countsBySeverity: Record<Severity, number>;
} {
  const countsBySeverity: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    informational: 0,
  };

  let totalDeduction = 0;

  for (const finding of findings) {
    if (finding.status === 'resolved' || finding.status === 'false_positive') {
      continue;
    }
    countsBySeverity[finding.severity] += 1;
    totalDeduction += weights[finding.severity] ?? 0;
  }

  const score = Math.max(0, Math.min(100, Math.round(100 - totalDeduction)));
  return {
    score,
    algorithmVersion: SCORE_ALGORITHM_VERSION,
    totalDeduction,
    countsBySeverity,
  };
}

/**
 * Computes transparent 8-axis quality breakdown totaling 100 max points:
 * Security (20), Reliability & Resilience (20), Correctness & Integrity (15),
 * Scalability & Performance (15), Modularity & Architecture (10),
 * Code Quality & Maintainability (10), Testing (5), Observability & Ops (5).
 */
export function calculateQualityBreakdown(
  findings: Pick<ReviewFinding, 'severity' | 'category' | 'status'>[],
): QualityCategoryScore[] {
  const axes: Array<{
    key: QualityCategoryScore['key'];
    label: string;
    maxScore: number;
    categories: string[];
  }> = [
    { key: 'security', label: 'Security', maxScore: 20, categories: ['security'] },
    {
      key: 'reliability',
      label: 'Reliability & Resilience',
      maxScore: 20,
      categories: ['reliability'],
    },
    {
      key: 'correctness',
      label: 'Correctness & Integrity',
      maxScore: 15,
      categories: ['correctness'],
    },
    {
      key: 'scalability',
      label: 'Scalability & Performance',
      maxScore: 15,
      categories: ['scalability', 'performance'],
    },
    {
      key: 'architecture',
      label: 'Modularity & Architecture',
      maxScore: 10,
      categories: ['architecture'],
    },
    {
      key: 'maintainability',
      label: 'Code Quality',
      maxScore: 10,
      categories: ['maintainability', 'code_style'],
    },
    { key: 'testing', label: 'Testing', maxScore: 5, categories: ['testing'] },
    { key: 'observability', label: 'Observability & Ops', maxScore: 5, categories: ['observability'] },
  ];

  const categoryDeduction: Record<Severity, number> = {
    critical: 8,
    high: 4,
    medium: 3,
    low: 1,
    informational: 0,
  };

  return axes.map((axis) => {
    let deduction = 0;
    let hasCriticalOrHigh = false;
    for (const f of findings) {
      if (f.status === 'resolved' || f.status === 'false_positive') continue;
      if (axis.categories.includes(f.category)) {
        deduction += categoryDeduction[f.severity];
        if (f.severity === 'critical' || f.severity === 'high') {
          hasCriticalOrHigh = true;
        }
      }
    }
    const score = Math.max(0, axis.maxScore - deduction);
    const ratio = score / axis.maxScore;
    const tone: QualityCategoryScore['tone'] =
      hasCriticalOrHigh || ratio < 0.7 ? 'red' : ratio < 0.85 ? 'amber' : 'blue';
    return {
      key: axis.key,
      label: axis.label,
      score,
      maxScore: axis.maxScore,
      tone,
    };
  });
}

/**
 * Merges static-analysis, repo-architecture, and Gemini AI findings, deduplicating
 * overlapping issues on the same file, nearby line (±2), and category while
 * preserving the higher-severity and higher-confidence record.
 */
export function mergeAndDeduplicateFindings(
  staticFindings: ReviewFinding[],
  aiFindings: ReviewFinding[],
): ReviewFinding[] {
  const merged: ReviewFinding[] = [...staticFindings];

  for (const candidate of aiFindings) {
    const existingIdx = merged.findIndex(
      (item) =>
        item.filePath.toLowerCase() === candidate.filePath.toLowerCase() &&
        item.category === candidate.category &&
        Math.abs(item.lineNumber - candidate.lineNumber) <= 2,
    );

    if (existingIdx === -1) {
      merged.push(candidate);
    } else {
      const current = merged[existingIdx];
      const shouldReplace =
        SEVERITY_RANK[candidate.severity] > SEVERITY_RANK[current.severity] ||
        (SEVERITY_RANK[candidate.severity] === SEVERITY_RANK[current.severity] &&
          candidate.confidence > current.confidence);
      if (shouldReplace) {
        merged[existingIdx] = {
          ...candidate,
          suggestedFixBefore: candidate.suggestedFixBefore || current.suggestedFixBefore,
          suggestedFixAfter: candidate.suggestedFixAfter || current.suggestedFixAfter,
          codeComparison: candidate.codeComparison || current.codeComparison,
          impact: candidate.impact || current.impact,
          evidence: candidate.evidence || current.evidence,
          verificationStep: candidate.verificationStep || current.verificationStep,
        };
      }
    }
  }

  return merged
    .map((f) => ({
      ...f,
      priorityOrder: f.priorityOrder ?? assignVeteranPriority(f),
      remediationEffort: f.remediationEffort ?? estimateRemediationEffort(f),
    }))
    .sort((a, b) => {
      const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      if (sevDiff !== 0) return sevDiff;
      const pDiff = (a.priorityOrder ?? 6) - (b.priorityOrder ?? 6);
      if (pDiff !== 0) return pDiff;
      return a.filePath.localeCompare(b.filePath) || a.lineNumber - b.lineNumber;
    });
}
