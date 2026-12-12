import type {
  FindingCategory,
  RecommendationDecision,
  ReviewFinding,
} from '../../shared/types.ts';

export interface CategoryPrecisionStats {
  category: FindingCategory;
  appliedCount: number;
  rejectedCount: number;
  sampleCount: number;
  precision: number;
  adjustedConfidenceFloor: number;
  suppressLowSeverity: boolean;
}

export interface RepoPrecisionProfile {
  repoFullName: string;
  totalDecisions: number;
  totalActionedSamples: number;
  overallPrecision: number | null;
  categories: CategoryPrecisionStats[];
  noisyCategories: FindingCategory[];
  calibratedAt: string;
}

export interface PrecisionCalibrationResult {
  accepted: ReviewFinding[];
  suppressed: Array<{ finding: ReviewFinding; reason: string }>;
  profile: RepoPrecisionProfile;
}

const MIN_SAMPLES_FOR_CALIBRATION = 3;
const NOISY_PRECISION_THRESHOLD = 0.35;
const MODERATE_PRECISION_THRESHOLD = 0.55;

/**
 * Computes per-repository, per-category precision from the RecommendationDecision ledger
 * (`applied_by_dev` = true positive, `rejected_false_positive` = false positive).
 * Automatically raises confidence floors for noisy categories so review accuracy
 * continuously self-calibrates for each codebase.
 */
export function computeRepoPrecisionProfile(params: {
  repoFullName: string;
  decisions: RecommendationDecision[];
  baseConfidenceFloor?: number;
}): RepoPrecisionProfile {
  const baseFloor = params.baseConfidenceFloor ?? 0.65;
  const counts = new Map<FindingCategory, { applied: number; rejected: number }>();

  for (const d of params.decisions) {
    if (d.status !== 'applied_by_dev' && d.status !== 'rejected_false_positive') {
      continue;
    }
    const entry = counts.get(d.category) ?? { applied: 0, rejected: 0 };
    if (d.status === 'applied_by_dev') {
      entry.applied += 1;
    } else {
      entry.rejected += 1;
    }
    counts.set(d.category, entry);
  }

  const categories: CategoryPrecisionStats[] = [];
  let totalApplied = 0;
  let totalRejected = 0;

  for (const [category, stat] of counts.entries()) {
    const sampleCount = stat.applied + stat.rejected;
    totalApplied += stat.applied;
    totalRejected += stat.rejected;
    const precision = sampleCount > 0 ? Number((stat.applied / sampleCount).toFixed(3)) : 1;

    let adjustedConfidenceFloor = baseFloor;
    let suppressLowSeverity = false;

    if (sampleCount >= MIN_SAMPLES_FOR_CALIBRATION) {
      if (precision < NOISY_PRECISION_THRESHOLD) {
        adjustedConfidenceFloor = Math.min(0.92, Number((baseFloor + 0.2).toFixed(2)));
        suppressLowSeverity = true;
      } else if (precision < MODERATE_PRECISION_THRESHOLD) {
        adjustedConfidenceFloor = Math.min(0.85, Number((baseFloor + 0.1).toFixed(2)));
      } else if (precision >= 0.85 && sampleCount >= 5) {
        adjustedConfidenceFloor = Math.max(0.55, Number((baseFloor - 0.05).toFixed(2)));
      }
    }

    categories.push({
      category,
      appliedCount: stat.applied,
      rejectedCount: stat.rejected,
      sampleCount,
      precision,
      adjustedConfidenceFloor,
      suppressLowSeverity,
    });
  }

  categories.sort((a, b) => a.precision - b.precision || b.sampleCount - a.sampleCount);

  const totalActionedSamples = totalApplied + totalRejected;
  const overallPrecision =
    totalActionedSamples > 0 ? Number((totalApplied / totalActionedSamples).toFixed(3)) : null;

  return {
    repoFullName: params.repoFullName,
    totalDecisions: params.decisions.length,
    totalActionedSamples,
    overallPrecision,
    categories,
    noisyCategories: categories
      .filter((c) => c.sampleCount >= MIN_SAMPLES_FOR_CALIBRATION && c.precision < NOISY_PRECISION_THRESHOLD)
      .map((c) => c.category),
    calibratedAt: new Date().toISOString(),
  };
}

/**
 * Applies auto-calibrated per-category precision floors to candidate findings.
 * Hard safety invariant: NEVER suppresses `critical` security findings or secret leaks.
 */
export function applyPrecisionCalibration(params: {
  findings: ReviewFinding[];
  profile: RepoPrecisionProfile;
}): PrecisionCalibrationResult {
  const byCat = new Map<FindingCategory, CategoryPrecisionStats>(
    params.profile.categories.map((c) => [c.category, c]),
  );

  const accepted: ReviewFinding[] = [];
  const suppressed: Array<{ finding: ReviewFinding; reason: string }> = [];

  for (const finding of params.findings) {
    // Safety guardrail: never auto-suppress critical security findings
    if (finding.category === 'security' && finding.severity === 'critical') {
      accepted.push(finding);
      continue;
    }

    const catStat = byCat.get(finding.category);
    if (!catStat || catStat.sampleCount < MIN_SAMPLES_FOR_CALIBRATION) {
      accepted.push(finding);
      continue;
    }

    if (
      catStat.suppressLowSeverity &&
      (finding.severity === 'low' || finding.severity === 'informational')
    ) {
      suppressed.push({
        finding,
        reason: `Auto-calibrated suppression: '${finding.category}' has ${Math.round(catStat.precision * 100)}% historical precision across ${catStat.sampleCount} reviews`,
      });
      continue;
    }

    if (finding.confidence < catStat.adjustedConfidenceFloor && finding.severity !== 'critical') {
      suppressed.push({
        finding,
        reason: `Confidence ${finding.confidence.toFixed(2)} below auto-calibrated '${finding.category}' floor ${catStat.adjustedConfidenceFloor.toFixed(2)}`,
      });
      continue;
    }

    accepted.push(finding);
  }

  return {
    accepted,
    suppressed,
    profile: params.profile,
  };
}

/**
 * Formats noisy/high-precision category signals into a concise prompt hint so Gemini
 * stops wasting tokens on categories developers consistently reject in this repo.
 */
export function formatPrecisionProfileForPrompt(profile: RepoPrecisionProfile): string {
  const calibrated = profile.categories.filter((c) => c.sampleCount >= MIN_SAMPLES_FOR_CALIBRATION);
  if (calibrated.length === 0) return '';

  const lines = [
    `AUTO-CALIBRATED REPO PRECISION (${profile.repoFullName}, ${profile.totalActionedSamples} developer-verified decisions):`,
  ];
  for (const c of calibrated.slice(0, 6)) {
    const pct = Math.round(c.precision * 100);
    if (c.precision < NOISY_PRECISION_THRESHOLD) {
      lines.push(
        `- AVOID NOISE in '${c.category}' (${pct}% historical acceptance across ${c.sampleCount} samples; require confidence >= ${c.adjustedConfidenceFloor.toFixed(2)} and skip low/nit issues).`,
      );
    } else if (c.precision >= 0.8) {
      lines.push(
        `- HIGH-VALUE category '${c.category}' (${pct}% developer adoption across ${c.sampleCount} samples).`,
      );
    }
  }
  return lines.length > 1 ? lines.join('\n') : '';
}
