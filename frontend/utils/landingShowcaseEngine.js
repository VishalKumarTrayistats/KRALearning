

export const QUALITY_AXES = [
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

export const QUALITY_PRESETS = [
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

export function clampAxisScore(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Pure deterministic 8-axis scoring engine mirroring the workspace quality rubric.
 * Applies a critical-floor penalty whenever Security or Fault Tolerance drops below 40.
 */
export function computeEightAxisScore(values) {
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

  let grade = 'A';
  let advisoryLabel = 'Low Risk · Ready for Human Approval';
  let advisoryTone = 'safe';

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

export const SANDBOX_SCENARIOS = [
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

export const PIPELINE_STAGES = [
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
    visual: 'fcAstScan',
    visualAlt: 'Isometric dark AST dependency graph isolating a flagged hazard node with emerald signal pathways',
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
    visual: 'fcTwoPass',
    visualAlt: 'Dual precision dark optical lenses filtering raw noisy rays into a single verified emerald beam',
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
    visual: 'fcReadOnlyVault',
    visualAlt: 'Brushed gunmetal titanium hexagonal vault shield sealed in optical glass above untouched code layers',
  },
];

export const EXPLORER_PREVIEW_FILES = [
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

export const SAFETY_COMPARISON_ROWS = [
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
  category,
) {
  if (category === 'all') return SAFETY_COMPARISON_ROWS;
  return SAFETY_COMPARISON_ROWS.filter((row) => row.category === category);
}

export const HERO_AUDIT_STEPS = [
  { step: '01 Diff Ingest', detail: 'Zero-write GitHub fetch', tone: 'red' },
  { step: '02 AST Pre-Pass', detail: 'Local Babel & cycle map', tone: 'blue' },
  { step: '03 Pass-2 Verify', detail: 'Drop noisy false alerts', tone: 'blue' },
  { step: '04 Clean Dossier', detail: '8-axis deterministic proof', tone: 'green' },
];

export const GLANCE_METRICS = [
  { value: '8 Axes', label: 'Deterministic rubric', accent: '#1D4ED8' },
  { value: 'Max-2 Queue', label: 'Concurrent PR guard', accent: '#64748B' },
  { value: '10 Keys', label: 'Gemini + OpenAI failover', accent: '#64748B' },
  { value: 'HTTP 403', label: 'Server write lock', accent: '#059669' },
  { value: 'Dark+ Tree', label: 'In-browser code viewer', accent: '#1D4ED8' },
];

export const SUPPORTED_STACK_MARQUEE = [
  'TypeScript',
  'React & TSX',
  'Node.js',
  'PostgreSQL',
  'Babel AST',
  'Python',
  'GitHub OAuth',
  'Gemini Pro & Flash',
  'OpenAI Fallback',
  'VS Code Dark+',
];

export const MENTAL_MODEL_CONTRAST = {
  mutedTitle: 'What slips past noisy bots',
  mutedItems: [
    'Single-pass LLM nitpicks on variable naming',
    'Writes unrequested comments directly onto team PRs',
    'Reads isolated 5-line diff hunks without imports',
  ],
  focusedTitle: 'What Trayistats Code Reviewer verifies',
  focusedItems: [
    'Deterministic AST complexity, timeouts & SQL sinks first',
    'Cross-file dependency context & Pass-2 patch verification',
    'Strict read-only delivery: copy fixes only when you agree',
  ],
};

export const SAMPLE_PROOF_DOSSIER = {
  serviceName: 'Trayistats Code Reviewer · payments-service',
  filePath: 'src/dao/invoiceDao.ts',
  compositeScore: 96,
  beforeScore: 54,
  metrics: [
    { value: '0', label: 'GitHub write scopes' },
    { value: '+42 pts', label: 'Verified uplift' },
    { value: '2 / 2', label: 'Pass-2 checks passed' },
  ],
  summary:
    'Replaced raw template interpolation on line 42 with parameterized $1 binding while preserving exact PostgreSQL index scan.',
};

export const LANDING_FAQS = [
  {
    q: 'Does Trayistats Code Reviewer ever push code or approve PRs?',
    a: 'Never. Write operations are blocked at both OAuth scope selection and the server layer with HTTP 403.',
  },
  {
    q: 'What happens before an AI model sees our diff?',
    a: 'Local Babel AST passes check complexity, timeouts, circular imports, and injection sinks at zero token cost.',
  },
  {
    q: 'How does Pass-2 stop repetitive false positives?',
    a: 'A second verification pass challenges each finding against surrounding imports and drops ungrounded style nitpicks.',
  },
  {
    q: 'Can we run high-volume audits without rate-limit failures?',
    a: 'Yes. Reviews queue at max 2 concurrent PRs with ETag 304 caching and automatic 10-key Gemini + OpenAI failover.',
  },
  {
    q: 'Can we browse repository code without cloning locally?',
    a: 'Yes. Switch any branch inside the built-in VS Code Dark+ explorer and run targeted file audits on demand.',
  },
  {
    q: 'Is it self-hostable on IIS or internal servers?',
    a: 'Yes. Deploy the production SPA plus Express backend directly behind Windows IIS reverse proxy or Docker with zero cloud lock-in.',
  },
];

export const TRUST_BAR_STATS = [
  { value: '8 Axes', label: 'Deterministic rubric' },
  { value: '2 Passes', label: 'AI false-positive filter' },
  { value: '10 Keys', label: 'Gemini + OpenAI failover' },
  { value: 'HTTP 403', label: 'Enforced write lock' },
];

export const FREECASH_TIMELINE_STEPS = [
  {
    step: '01',
    titlePrefix: 'Local Babel AST catches ',
    titleHighlight: 'outage risks',
    titleSuffix: ' at zero token cost',
    body: 'Before calling any LLM, Trayistats parses TypeScript, JavaScript, and SQL diffs locally—flagging SQL injection sinks, missing HTTP/DB timeouts, swallowed catch blocks, and deep cyclomatic nesting in under 120 ms.',
    proofLine: '0 AI tokens spent · Deterministic local static scan',
    visual: 'fcAstScan',
    visualAlt:
      'Isometric dark AST dependency tree with glowing emerald pathways isolating a red security hazard node',
  },
  {
    step: '02',
    titlePrefix: 'Cross-file context & ',
    titleHighlight: 'Pass-2 verification',
    titleSuffix: ' drop noisy alerts',
    body: 'Instead of lecturing on 5-line diff hunks in isolation, Pass-1 audits across imported modules and circular dependency graphs while Pass-2 challenges every candidate fix so only compiling, grounded patches reach reviewers.',
    proofLine: 'Cross-file import graph · Automatic 10-key AI failover',
    visual: 'fcTwoPass',
    visualAlt:
      'Two dark optical inspection lenses filtering chaotic grey and red noise into a single focused emerald beam',
  },
  {
    step: '03',
    titlePrefix: 'Strict read-only delivery. ',
    titleHighlight: 'Zero commits',
    titleSuffix: ' pushed behind your back',
    body: 'Inspect full repository branches inside the built-in VS Code Dark+ viewer, copy verified Before → After patches on your terms, and export printable release dossiers—while server-enforced HTTP 403 blocks every external write.',
    proofLine: '0 GitHub write scopes · Human-owned approvals & merges',
    visual: 'fcReadOnlyVault',
    visualAlt:
      'Brushed titanium hexagonal shield sealed inside beveled glass above untouched dark repository code layers',
  },
];

export const ENGINEERING_USE_CASES = [
  {
    team: 'Payments & Billing APIs',
    scope: 'SQL Injection & Timeout Guard',
    metric: '54 → 96/100',
    summary:
      'Caught raw template literal SQL interpolation and unbounded payment-gateway fetch calls before merge, delivering parameterized $1 queries and AbortSignal.timeout(8000) patches.',
  },
  {
    team: 'Core Platform Monorepos',
    scope: 'Cross-File Circular Import Map',
    metric: '0 Token Pre-Pass',
    summary:
      'Mapped cross-module cycles and oversized functions locally with Babel AST before invoking AI, keeping GitHub API calls cached via ETag 304.',
  },
  {
    team: 'High-Velocity Release Trains',
    scope: 'Max-2 Queue + 10-Key Failover',
    metric: 'Zero 429 Drops',
    summary:
      'Sustained peak sprint PR volume without rate-limit failures by queueing two concurrent audits at a time and automatically rotating across Gemini and OpenAI keys.',
  },
  {
    team: 'Regulated FinTech & Enterprise',
    scope: 'Strict Read-Only HTTP 403',
    metric: '0 Write Scopes',
    summary:
      'Audited private GitHub repositories inside the browser VS Code Dark+ explorer and exported formal signed-off PDF dossiers without granting repository write tokens.',
  },
  {
    team: 'Backend Data Services',
    scope: 'N+1 Query Loop Elimination',
    metric: '500 → 1 Query',
    summary:
      'Detected sequential await database queries inside a for-of loop and verified a single batched ANY($1) lookup preserving exact return ordering.',
  },
  {
    team: 'Self-Hosted IIS & Docker Ops',
    scope: 'Private Network Deployment',
    metric: '100% On-Prem',
    summary:
      'Deployed the full React SPA and Express API behind Windows IIS reverse proxy or Docker with organization-level learned review rules and zero cloud lock-in.',
  },
];

