export type QualityAxisId =
  | 'security'
  | 'reliability'
  | 'architecture'
  | 'performance'
  | 'maintainability'
  | 'correctness'
  | 'testing'
  | 'observability';

export interface QualityAxisMeta {
  id: QualityAxisId;
  label: string;
  weight: number;
  shortHint: string;
}

export type QualityAxisValues = Record<QualityAxisId, number>;

export interface QualityScoreSummary {
  compositeScore: number;
  grade: 'A' | 'B' | 'C' | 'D';
  advisoryLabel: string;
  advisoryTone: 'safe' | 'caution' | 'blocker';
  weakestAxis: QualityAxisMeta;
  strongestAxis: QualityAxisMeta;
}

export const QUALITY_AXES: QualityAxisMeta[] = [
  {
    id: 'security',
    label: 'Security & Injection',
    weight: 0.2,
    shortHint: 'Parameterized SQL, secret hygiene, safe HTML & auth guards',
  },
  {
    id: 'reliability',
    label: 'Fault Tolerance',
    weight: 0.16,
    shortHint: 'HTTP/DB timeouts, bounded retries, explicit catch handling',
  },
  {
    id: 'correctness',
    label: 'Logic Correctness',
    weight: 0.14,
    shortHint: 'Edge-case null safety, race-condition and state guards',
  },
  {
    id: 'architecture',
    label: 'Modular Architecture',
    weight: 0.12,
    shortHint: 'Acyclic imports, clean layer boundaries, low coupling',
  },
  {
    id: 'performance',
    label: 'Query & Runtime Speed',
    weight: 0.12,
    shortHint: 'No N+1 DB loops, bounded payloads, memoized hot paths',
  },
  {
    id: 'maintainability',
    label: 'AST Maintainability',
    weight: 0.1,
    shortHint: 'Low cyclomatic complexity, clear control flow, readable modules',
  },
  {
    id: 'testing',
    label: 'Test Coverage Signal',
    weight: 0.08,
    shortHint: 'Unit & integration test presence for changed critical paths',
  },
  {
    id: 'observability',
    label: 'Observability & Logs',
    weight: 0.08,
    shortHint: 'Structured error telemetry without leaking sensitive tokens',
  },
];

export interface QualityPreset {
  id: string;
  label: string;
  summary: string;
  values: QualityAxisValues;
}

export const QUALITY_PRESETS: QualityPreset[] = [
  {
    id: 'production-ready',
    label: 'Production-Ready PR',
    summary: 'Parameterized queries, AbortSignal timeouts, and clean module boundaries.',
    values: {
      security: 96,
      reliability: 94,
      correctness: 92,
      architecture: 90,
      performance: 89,
      maintainability: 91,
      testing: 86,
      observability: 88,
    },
  },
  {
    id: 'risky-hotfix',
    label: 'Unbounded Hotfix PR',
    summary: 'Fast patch with a missing fetch timeout, swallowed catch block, and N+1 loop.',
    values: {
      security: 76,
      reliability: 42,
      correctness: 68,
      architecture: 72,
      performance: 48,
      maintainability: 64,
      testing: 38,
      observability: 52,
    },
  },
  {
    id: 'security-blocker',
    label: 'Critical Security Drift',
    summary: 'Direct template interpolation in SQL query and unvalidated request params.',
    values: {
      security: 24,
      reliability: 60,
      correctness: 58,
      architecture: 65,
      performance: 74,
      maintainability: 70,
      testing: 45,
      observability: 50,
    },
  },
];

export function clampAxisScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Pure deterministic 8-axis scoring engine mirroring the workspace quality rubric.
 * Applies a critical-floor penalty whenever Security or Fault Tolerance drops below 40.
 */
export function computeEightAxisScore(values: QualityAxisValues): QualityScoreSummary {
  let weightedSum = 0;
  let totalWeight = 0;
  let weakest = QUALITY_AXES[0];
  let strongest = QUALITY_AXES[0];
  let weakestVal = Infinity;
  let strongestVal = -Infinity;

  for (const axis of QUALITY_AXES) {
    const score = clampAxisScore(values[axis.id]);
    weightedSum += score * axis.weight;
    totalWeight += axis.weight;
    if (score < weakestVal) {
      weakestVal = score;
      weakest = axis;
    }
    if (score > strongestVal) {
      strongestVal = score;
      strongest = axis;
    }
  }

  let composite = totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 0;

  // Deterministic production safety guard: severe security/reliability drop caps score
  const securityScore = clampAxisScore(values.security);
  const reliabilityScore = clampAxisScore(values.reliability);
  if (securityScore < 40) {
    composite = Math.min(composite, 59);
  } else if (reliabilityScore < 40) {
    composite = Math.min(composite, 68);
  }

  let grade: QualityScoreSummary['grade'] = 'A';
  let advisoryLabel = 'Low Risk · Ready for Human Approval';
  let advisoryTone: QualityScoreSummary['advisoryTone'] = 'safe';

  if (composite < 65) {
    grade = 'D';
    advisoryLabel = 'Changes Recommended · Blocker Risk Detected';
    advisoryTone = 'blocker';
  } else if (composite < 80) {
    grade = 'C';
    advisoryLabel = 'Review Carefully · Reliability Gaps Found';
    advisoryTone = 'caution';
  } else if (composite < 90) {
    grade = 'B';
    advisoryLabel = 'Healthy Diff · Minor Suggestions Available';
    advisoryTone = 'safe';
  }

  return {
    compositeScore: composite,
    grade,
    advisoryLabel,
    advisoryTone,
    weakestAxis: weakest,
    strongestAxis: strongest,
  };
}

export interface SandboxScenario {
  id: string;
  tabLabel: string;
  filePath: string;
  branchSummary: string;
  severity: 'Critical' | 'High';
  category: string;
  engineLabel: string;
  issueTitle: string;
  issueLine: number;
  beforeScore: number;
  afterScore: number;
  whyItMatters: string;
  verificationNote: string;
  buggyCode: string;
  fixedCode: string;
}

export const SANDBOX_SCENARIOS: SandboxScenario[] = [
  {
    id: 'sql-injection',
    tabLabel: 'SQL Injection',
    filePath: 'src/dao/invoiceDao.ts',
    branchSummary: 'feat/invoice-search → main',
    severity: 'Critical',
    category: 'Security',
    engineLabel: 'AST Static + Pass-2 Verified',
    issueTitle: 'Unsanitized string interpolation inside SQL query',
    issueLine: 4,
    beforeScore: 54,
    afterScore: 96,
    whyItMatters:
      'Interpolating user-supplied tenantId directly into SQL allows attackers to bypass tenant isolation or dump tables.',
    verificationNote:
      'Pass-2 confirmed parameterized bindings preserve exact query index usage with zero behavior regression.',
    buggyCode: `export async function findTenantInvoices(db: SqlPool, tenantId: string) {
  const status = "OPEN";
  // Vulnerable: raw input concatenated directly into SQL statement
  const sql = \`SELECT id, amount_cents FROM invoices WHERE tenant_id = '\${tenantId}' AND status = '\${status}'\`;
  const result = await db.query(sql);
  return result.rows;
}`,
    fixedCode: `export async function findTenantInvoices(db: SqlPool, tenantId: string) {
  const status = "OPEN";
  // Verified fix: bind tenantId & status as typed SQL parameters
  const sql = "SELECT id, amount_cents FROM invoices WHERE tenant_id = $1 AND status = $2";
  const result = await db.query(sql, [tenantId, status]);
  return result.rows;
}`,
  },
  {
    id: 'missing-timeout',
    tabLabel: 'Missing Timeout',
    filePath: 'src/api/billingClient.ts',
    branchSummary: 'fix/retry-webhook → main',
    severity: 'High',
    category: 'Fault Tolerance',
    engineLabel: 'Deterministic Outage Check',
    issueTitle: 'Outbound HTTP fetch lacks AbortSignal timeout & status check',
    issueLine: 3,
    beforeScore: 63,
    afterScore: 95,
    whyItMatters:
      'An unresponsive upstream payment gateway can hang Node.js worker sockets indefinitely and exhaust your connection pool.',
    verificationNote:
      'Pass-2 verified AbortSignal.timeout(8000) and explicit non-2xx guard cleanly surface retriable failures.',
    buggyCode: `export async function syncSettlement(endpoint: string, payload: SettlementBody) {
  // Risk: unbounded wait + silent failure on HTTP 502/503 responses
  const response = await fetch(endpoint, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return response.json();
}`,
    fixedCode: `export async function syncSettlement(endpoint: string, payload: SettlementBody) {
  // Verified fix: bounded 8s timeout + explicit HTTP error propagation
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(\`Settlement sync failed: HTTP \${response.status}\`);
  return response.json();
}`,
  },
  {
    id: 'n-plus-one',
    tabLabel: 'N+1 Query Loop',
    filePath: 'src/services/reportService.ts',
    branchSummary: 'feat/org-audit-export → main',
    severity: 'High',
    category: 'Performance',
    engineLabel: 'Cross-File Context Audit',
    issueTitle: 'Sequential database round-trip executed inside a for-of loop',
    issueLine: 4,
    beforeScore: 66,
    afterScore: 94,
    whyItMatters:
      'A 500-member organization triggers 500 serial database queries per request, spiking p99 latency and locking pool slots.',
    verificationNote:
      'Pass-2 confirmed a single batched ANY($1) lookup returns identical order and shape in 1 round-trip.',
    buggyCode: `export async function loadReviewerStats(db: SqlPool, userIds: string[]) {
  const summaries = [];
  for (const id of userIds) {
    const row = await db.queryOne("SELECT * FROM reviewer_metrics WHERE user_id = $1", [id]);
    if (row) summaries.push(row);
  }
  return summaries;
}`,
    fixedCode: `export async function loadReviewerStats(db: SqlPool, userIds: string[]) {
  if (userIds.length === 0) return [];
  // Verified fix: single batched query replaces N sequential round-trips
  const { rows } = await db.query(
    "SELECT * FROM reviewer_metrics WHERE user_id = ANY($1::text[])",
    [userIds],
  );
  return rows;
}`,
  },
];

export interface PipelineStage {
  id: string;
  stepNum: string;
  label: string;
  headline: string;
  costMetric: string;
  latencyMetric: string;
  description: string;
  checks: string[];
  visual: 'astGraph' | 'twopassPipeline' | 'workbenchInspector' | 'readonlyVault';
  visualAlt: string;
}

export const PIPELINE_STAGES: PipelineStage[] = [
  {
    id: 'ast-prepass',
    stepNum: '01',
    label: 'AST Static Pre-Pass',
    headline: 'Deterministic syntax & outage checks run locally at zero token cost',
    costMetric: '0 AI tokens',
    latencyMetric: '< 120 ms',
    description:
      'Before any AI model is called, Trayistats parses TypeScript, JavaScript, and SQL diffs via Babel AST to catch complexity spikes, swallowed exceptions, missing timeouts, and unsafe sinks deterministically.',
    checks: [
      'Cyclomatic complexity & deep nesting thresholds',
      'Missing fetch / DB AbortSignal timeouts',
      'Hardcoded secrets, eval, and unsafe innerHTML sinks',
    ],
    visual: 'astGraph',
    visualAlt: 'Isometric architectural visualization of AST dependency nodes and bridges',
  },
  {
    id: 'context-graph',
    stepNum: '02',
    label: 'Cross-File Context',
    headline: 'Reads imported modules and branch history so reviews understand your architecture',
    costMetric: 'ETag 304 cached',
    latencyMetric: '~350 ms',
    description:
      'Instead of judging isolated 5-line diff hunks blindly, the analyzer resolves surrounding imports, detects circular module loops, and respects your organization’s learned review rules.',
    checks: [
      'Circular import & layer boundary leak detection',
      'Organization learned rules & accepted trade-off memory',
      'GitHub ETag conditional caching to protect API quota',
    ],
    visual: 'workbenchInspector',
    visualAlt: 'Layered smoked optical glass and milled graphite blocks representing software modules',
  },
  {
    id: 'two-pass-ai',
    stepNum: '03',
    label: 'Two-Pass Verification',
    headline: 'Pass-1 audits deeply, Pass-2 verifies every patch and drops false positives',
    costMetric: 'Max-2 Queue',
    latencyMetric: '2-Stage Verify',
    description:
      'A dedicated second verification pass challenges every candidate finding against the actual diff context—eliminating stylistic nitpicks and ensuring every Before → After patch compiles cleanly.',
    checks: [
      'Pass-2 cross-checks line numbers & patch validity',
      'Automatic multi-key failover across Gemini & OpenAI slots',
      'Deterministic 0–100 score anchored across 8 quality axes',
    ],
    visual: 'twopassPipeline',
    visualAlt: 'Dual precision optical inspection lenses filtering fractured light into a verified beam',
  },
  {
    id: 'readonly-report',
    stepNum: '04',
    label: 'Read-Only Delivery',
    headline: 'Actionable VS Code diffs and PDF dossiers with zero GitHub write access',
    costMetric: '0 Write Scopes',
    latencyMetric: '403 Write Guard',
    description:
      'Findings land in your private Trayistats workspace with copy-ready suggestions, inline developer notes, and exportable executive dossiers—without ever touching branches, commits, or PR status checks.',
    checks: [
      'Server-enforced HTTP 403 block on external write mutations',
      'Built-in VS Code Dark+ repository code browser',
      'Print-ready formal developer engineering dossier export',
    ],
    visual: 'readonlyVault',
    visualAlt: 'Brushed titanium geometric shield encased in clear beveled optical glass',
  },
];

export interface ExplorerPreviewFile {
  path: string;
  folder: string;
  name: string;
  languageLabel: string;
  sizeLabel: string;
  findingLine: number;
  findingSeverity: 'Critical' | 'High' | 'Medium';
  findingTitle: string;
  findingTip: string;
  code: string;
}

export const EXPLORER_PREVIEW_FILES: ExplorerPreviewFile[] = [
  {
    path: 'src/api/payments.ts',
    folder: 'src/api',
    name: 'payments.ts',
    languageLabel: 'TypeScript',
    sizeLabel: '1.4 KB',
    findingLine: 8,
    findingSeverity: 'High',
    findingTitle: 'Unbounded upstream charge request',
    findingTip: 'Attach AbortSignal.timeout(10_000) and an idempotency key header before retrying.',
    code: `import type { ChargeRequest, ChargeReceipt } from "../types/billing";

const GATEWAY_URL = "https://api.payments.internal/v2/charges";

export async function authorizeCharge(input: ChargeRequest): Promise<ChargeReceipt> {
  if (input.amountCents <= 0) throw new Error("Amount must be positive");

  const res = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  if (!res.ok) throw new Error(\`Gateway rejected charge: \${res.status}\`);
  return (await res.json()) as ChargeReceipt;
}`,
  },
  {
    path: 'src/db/invoiceDao.ts',
    folder: 'src/db',
    name: 'invoiceDao.ts',
    languageLabel: 'TypeScript',
    sizeLabel: '1.1 KB',
    findingLine: 5,
    findingSeverity: 'Critical',
    findingTitle: 'Template literal interpolation in SQL',
    findingTip: 'Replace template literal with parameterized $1 placeholder to prevent SQL injection.',
    code: `import type { SqlPool } from "./pool";

export async function getInvoiceByRef(pool: SqlPool, externalRef: string) {
  // Flagged by AST + Pass-2 Security Auditor
  const query = \`SELECT id, total_cents, paid_at FROM invoices WHERE ref = '\${externalRef}'\`;
  const { rows } = await pool.query(query);
  return rows[0] ?? null;
}`,
  },
  {
    path: 'src/components/Checkout.tsx',
    folder: 'src/components',
    name: 'Checkout.tsx',
    languageLabel: 'TSX / React',
    sizeLabel: '1.3 KB',
    findingLine: 9,
    findingSeverity: 'Medium',
    findingTitle: 'Missing cleanup in async effect',
    findingTip: 'Use an AbortController in useEffect cleanup to prevent stale state updates on fast navigation.',
    code: `import React, { useEffect, useState } from "react";

export function CheckoutSummary({ cartId }: { cartId: string }) {
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    fetch(\`/api/carts/\${cartId}/quote\`)
      .then((r) => r.json())
      .then((data) => setTotal(data.totalCents));
  }, [cartId]);

  return (
    <section className="rounded-xl border border-slate-200 p-4">
      <h3 className="text-sm font-semibold">Order Total</h3>
      <p className="font-mono text-lg">{total !== null ? \`$\${(total / 100).toFixed(2)}\` : "Calculating..."}</p>
    </section>
  );
}`,
  },
];

export type SafetyComparisonCategory = 'all' | 'permissions' | 'quality' | 'limits';

export interface SafetyComparisonRow {
  id: string;
  category: Exclude<SafetyComparisonCategory, 'all'>;
  dimension: string;
  trayistats: string;
  autoBot: string;
}

export const SAFETY_COMPARISON_ROWS: SafetyComparisonRow[] = [
  {
    id: 'write-perms',
    category: 'permissions',
    dimension: 'GitHub Write Permissions',
    trayistats: 'Never required — strict read-only advisory enforced at server layer (HTTP 403)',
    autoBot: 'Requests write access to push commits, edit branches, or post noisy PR comments',
  },
  {
    id: 'merge-control',
    category: 'permissions',
    dimension: 'PR Approvals & Merging',
    trayistats: '100% human-owned — developers copy verified patches only when they agree',
    autoBot: 'Auto-approves or blocks CI checks on noisy style nitpicks',
  },
  {
    id: 'false-positives',
    category: 'quality',
    dimension: 'False-Positive Filtering',
    trayistats: 'Deterministic AST pre-pass + Pass-2 verification drops ungrounded noise',
    autoBot: 'Single-pass prompt generates repetitive style complaints on every commit',
  },
  {
    id: 'cross-file',
    category: 'quality',
    dimension: 'Codebase Context & Cycles',
    trayistats: 'Inspects full branch trees, circular imports, and built-in VS Code Dark+ viewer',
    autoBot: 'Reads isolated diff hunks without surrounding file or architecture awareness',
  },
  {
    id: 'rate-limits',
    category: 'limits',
    dimension: 'API Quota & Concurrency',
    trayistats: 'Max-2 concurrent queue, ETag 304 caching, and live GitHub/Gemini quota meters',
    autoBot: 'Fires unbounded parallel webhooks that burn rate limits during release bursts',
  },
  {
    id: 'failover',
    category: 'limits',
    dimension: 'Provider Resilience',
    trayistats: 'Automatic failover across up to 10 Gemini keys + OpenAI fallback slots',
    autoBot: 'Fails entire PR review job on a single 429 rate-limit response',
  },
];

export function filterSafetyComparisons(
  category: SafetyComparisonCategory,
): SafetyComparisonRow[] {
  if (category === 'all') return SAFETY_COMPARISON_ROWS;
  return SAFETY_COMPARISON_ROWS.filter((row) => row.category === category);
}
