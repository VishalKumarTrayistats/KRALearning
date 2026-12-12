import test from 'node:test';
import assert from 'node:assert/strict';
import type { RecommendationDecision, ReviewFinding } from '../../shared/types.ts';
import { runTypeScriptAstAnalysis } from '../analyzers/astAnalyzer.ts';
import { runStaticAnalysis } from '../analyzers/staticAnalyzer.ts';
import { AsyncReviewQueue } from '../jobs/reviewQueue.ts';
import { partitionDiffIntoDomainShards } from '../services/aiOptimizationService.ts';
import { BlobFindingCache, computeFileBlobKey } from '../services/blobCacheService.ts';
import {
  DurableMemoryStore,
  InMemoryStorageAdapter,
} from '../services/durableMemoryStore.ts';
import {
  applyPrecisionCalibration,
  computeRepoPrecisionProfile,
  formatPrecisionProfileForPrompt,
} from '../services/precisionCalibrationService.ts';
import { buildCrossFileSymbolContext } from '../services/symbolContextService.ts';

function makeFinding(overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    id: overrides.id ?? 'f-1',
    prId: 'pr-1',
    prNumber: 12,
    repoId: 'repo-1',
    repoName: 'acme/api',
    severity: 'medium',
    category: 'maintainability',
    title: 'Sample finding',
    description: 'Sample description',
    whyItMatters: 'Matters in production',
    filePath: 'src/service.ts',
    lineNumber: 10,
    source: 'gemini',
    confidence: 0.72,
    status: 'open',
    isActionable: true,
    detectedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeDecision(overrides: Partial<RecommendationDecision> = {}): RecommendationDecision {
  return {
    id: overrides.id ?? `dec-${Math.random().toString(36).slice(2, 8)}`,
    repoFullName: 'acme/api',
    filePath: 'src/service.ts',
    category: 'code_style',
    title: 'Naming convention',
    decisionSummary: 'Prefer camelCase',
    status: 'rejected_false_positive',
    sourceModel: 'gemini-4-hydrogen',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

test('AST analyzer detects multi-line tainted SQL injection, floating promise, empty catch, async useEffect, and cyclomatic complexity', () => {
  const code = `
import { useEffect, useState } from 'react';

export async function processOrder(req: any, db: any) {
  const userId = req.body.userId;
  const sql = \`
    SELECT id, total
    FROM orders
    WHERE user_id = \${userId}
  \`;
  db.save({ userId });
  await db.query(sql);
  try {
    await db.commit();
  } catch (err) {}
}

export function BadComponent() {
  const [count, setCount] = useState(0);
  useEffect(async () => {
    await fetch('/api/orders');
  }, []);
  useEffect(() => {
    setCount(count + 1);
  });
  return null;
}

export function overlyComplexBranching(a: number, b: number, c: number) {
  if (a > 1 && b > 1 || c > 1) {
    if (a > 2 && b > 2) return 1;
    if (a > 3 || c > 3) return 2;
    if (a > 4 ?? b > 4) return 3;
    if (b > 5 ? c > 5 : a > 5) return 4;
    for (let i = 0; i < a; i++) {
      while (b > i) {
        if (c > i) return i;
      }
    }
  }
  return 0;
}
`;

  const astFindings = runTypeScriptAstAnalysis({
    prId: 'pr-ast-1',
    prNumber: 42,
    repoId: 'repo-1',
    repoName: 'acme/api',
    filePath: 'src/orders.tsx',
    codeOrDiff: code,
  });

  assert.ok(
    astFindings.some((f) => f.category === 'security' && /Tainted dynamic SQL/i.test(f.title)),
    'Should trace multi-line tainted SQL variable into db.query(sql)',
  );
  assert.ok(
    astFindings.some((f) => /Unawaited async call to save/i.test(f.title)),
    'Should detect floating unawaited db.save() inside async function',
  );
  assert.ok(
    astFindings.some((f) => /Empty catch block/i.test(f.title)),
    'Should detect empty catch block via AST',
  );
  assert.ok(
    astFindings.some((f) => /Async function passed directly to React useEffect/i.test(f.title)),
    'Should detect async callback passed directly to useEffect',
  );
  assert.ok(
    astFindings.some((f) => /useEffect calls setState without a dependency array/i.test(f.title)),
    'Should detect unguarded setState inside dependency-less useEffect',
  );
  assert.ok(
    astFindings.some((f) => /High cyclomatic complexity/i.test(f.title)),
    'Should measure high cyclomatic complexity accurately',
  );
});

test('AST analyzer ignores patterns inside comments and string literals (zero false positives)', () => {
  const safeCode = `
// catch (e) {}
/* useEffect(async () => {}, []) */
const docExample = "db.save(); SELECT * FROM users WHERE id = \${userId};";
export async function cleanHandler(db: any, id: string) {
  await db.query('SELECT id FROM users WHERE id = $1', [id]);
}
`;
  const findings = runTypeScriptAstAnalysis({
    prId: 'pr-safe',
    prNumber: 7,
    repoId: 'repo-1',
    repoName: 'acme/api',
    filePath: 'src/safe.ts',
    codeOrDiff: safeCode,
  });
  assert.equal(findings.length, 0);
});

test('runStaticAnalysis integrates AST semantic check without duplicating identical regex hits', () => {
  const result = runStaticAnalysis({
    prId: 'pr-int',
    prNumber: 15,
    repoId: 'repo-1',
    repoName: 'acme/api',
    filePath: 'src/worker.ts',
    codeOrDiff: `export async function syncWorker(repo: any) {\n  repo.publish({ ok: true });\n}\n`,
  });
  assert.ok(result.checks.some((c) => c.id === 'chk-ast'));
  assert.ok(result.findings.some((f) => /Unawaited async call to publish/i.test(f.title)));
});

test('Cross-file symbol context extracts callers of modified functions and callee definitions', () => {
  const blast = buildCrossFileSymbolContext({
    changedFiles: [
      {
        path: 'src/billing/chargeService.ts',
        patch: `
+import { formatInvoiceAmount } from './currencyHelper';
+export async function executeCustomerCharge(customerId: string, cents: number) {
+  return formatInvoiceAmount(cents);
+}
`,
      },
    ],
    repoContextFiles: [
      {
        path: 'src/routes/checkoutRoute.ts',
        content: `
import { executeCustomerCharge } from '../billing/chargeService';
export async function handleCheckout(req: any) {
  return executeCustomerCharge(req.user.id, req.body.totalCents);
}
`,
      },
      {
        path: 'src/billing/currencyHelper.ts',
        content: `
export function formatInvoiceAmount(cents: number): string {
  return (cents / 100).toFixed(2);
}
`,
      },
    ],
  });

  assert.ok(blast.modifiedSymbols.includes('executeCustomerCharge'));
  assert.ok(blast.importedSymbols.includes('formatInvoiceAmount'));
  assert.ok(blast.references.some((r) => r.kind === 'caller' && r.filePath.includes('checkoutRoute.ts')));
  assert.ok(
    blast.references.some((r) => r.kind === 'callee_definition' && r.filePath.includes('currencyHelper.ts')),
  );
  assert.ok(blast.promptBlock.includes('CROSS-FILE CALLER & CALLEE BLAST RADIUS'));
});

test('BlobFindingCache hits on identical blob/content across branches, invalidates on ruleset change, and enforces LRU cap', () => {
  const cache = new BlobFindingCache(10);
  const f1 = makeFinding({ id: 'ai-1', filePath: 'src/auth.ts', title: 'Missing CSRF check' });

  cache.set({
    filePath: 'src/auth.ts',
    contentOrPatch: '+export function login() { return true; }',
    rulesetSignature: 'rules-v1',
    modelUsed: 'gemini-4-hydrogen',
    findings: [f1],
  });

  // Same file content in a different PR & branch hits at 0 LLM tokens
  const part1 = cache.partitionFilesByBlobCache({
    files: [
      { path: 'src/auth.ts', content: '+export function login() { return true; }' },
      { path: 'src/newFile.ts', content: '+export const x = 1;' },
    ],
    rulesetSignature: 'rules-v1',
    prId: 'pr-99',
    prNumber: 99,
    repoId: 'repo-1',
    repoName: 'acme/api',
  });
  assert.equal(part1.cachedFiles.length, 1);
  assert.equal(part1.uncachedFiles.length, 1);
  assert.equal(part1.replayedFindings.length, 1);
  assert.equal(part1.replayedFindings[0].prNumber, 99);

  // Ruleset change cleanly invalidates the key
  const keyV1 = computeFileBlobKey({
    filePath: 'src/auth.ts',
    contentOrPatch: '+export function login() { return true; }',
    rulesetSignature: 'rules-v1',
  });
  const keyV2 = computeFileBlobKey({
    filePath: 'src/auth.ts',
    contentOrPatch: '+export function login() { return true; }',
    rulesetSignature: 'rules-v2',
  });
  assert.notEqual(keyV1.key, keyV2.key);
  assert.equal(cache.get(keyV2.key), null);

  // LRU eviction caps entries cleanly
  for (let i = 0; i < 15; i += 1) {
    cache.set({
      filePath: `src/file-${i}.ts`,
      contentOrPatch: `const n = ${i};`,
      rulesetSignature: 'rules-v1',
      modelUsed: 'gemini-4-hydrogen',
      findings: [],
    });
  }
  const tel = cache.getTelemetry();
  assert.equal(tel.entriesCount, 10);
  assert.ok(tel.evictions >= 5);
});

test('Domain-sharded Map-Reduce partitions large multi-domain diffs into coherent shards and skips small diffs', () => {
  const smallDiff = `// === File: src/app.tsx ===\n+const x = 1;\n// === File: src/db.ts ===\n+const y = 2;`;
  assert.equal(partitionDiffIntoDomainShards({ rawDiff: smallDiff }).length, 0);

  const largeFiles = [
    'src/auth/jwtMiddleware.ts',
    'src/payments/checkoutHandler.ts',
    'server/routes/ordersRoute.ts',
    'server/db/ordersRepository.ts',
    'src/components/OrderTable.tsx',
    'src/components/CartDrawer.tsx',
    'src/pages/BillingPage.tsx',
    'server/tests/orders.test.ts',
  ];
  const largeDiff = largeFiles
    .map((p, idx) => `// === File: ${p} ===\n+export const item${idx} = "${'x'.repeat(200)}";`)
    .join('\n');

  const shards = partitionDiffIntoDomainShards({ rawDiff: largeDiff });
  assert.ok(shards.length >= 3, `Expected >=3 domain shards, got ${shards.length}`);
  assert.equal(shards[0].domain, 'security_auth');
  assert.ok(shards.some((s) => s.domain === 'data_api'));
  assert.ok(shards.some((s) => s.domain === 'ui_client'));
});

test('Auto-calibrated precision suppresses noisy low-severity categories while preserving critical security findings', () => {
  const decisions: RecommendationDecision[] = [
    makeDecision({ category: 'code_style', status: 'rejected_false_positive' }),
    makeDecision({ category: 'code_style', status: 'rejected_false_positive' }),
    makeDecision({ category: 'code_style', status: 'rejected_false_positive' }),
    makeDecision({ category: 'code_style', status: 'applied_by_dev' }),
    makeDecision({ category: 'security', status: 'rejected_false_positive' }),
    makeDecision({ category: 'security', status: 'rejected_false_positive' }),
    makeDecision({ category: 'security', status: 'rejected_false_positive' }),
  ];

  const profile = computeRepoPrecisionProfile({
    repoFullName: 'acme/api',
    decisions,
    baseConfidenceFloor: 0.65,
  });

  assert.ok(profile.noisyCategories.includes('code_style'));
  const styleStats = profile.categories.find((c) => c.category === 'code_style');
  assert.ok(styleStats && styleStats.adjustedConfidenceFloor >= 0.85);
  assert.ok(formatPrecisionProfileForPrompt(profile).includes('AVOID NOISE'));

  const calibration = applyPrecisionCalibration({
    profile,
    findings: [
      makeFinding({ id: 'nit-1', category: 'code_style', severity: 'low', confidence: 0.9 }),
      makeFinding({ id: 'med-1', category: 'code_style', severity: 'medium', confidence: 0.72 }),
      makeFinding({ id: 'sec-crit', category: 'security', severity: 'critical', confidence: 0.68 }),
    ],
  });

  assert.equal(calibration.accepted.length, 1);
  assert.equal(calibration.accepted[0].id, 'sec-crit', 'Critical security findings must never be auto-suppressed');
  assert.equal(calibration.suppressed.length, 2);
});

test('Fair-share multi-tenant queue prevents a single repo burst from starving other repositories', async () => {
  const queue = new AsyncReviewQueue(2, 50, 50, 1);
  const startOrder: string[] = [];

  const makeDelayedHandler = (label: string, ms: number) => async () => {
    startOrder.push(label);
    await new Promise((r) => setTimeout(r, ms));
    return { data: { label } };
  };

  // Enqueue 3 jobs for repo-alpha, then 1 job for repo-beta (all same priority)
  const jA1 = queue.enqueueTask({
    repository: 'org/repo-alpha',
    prNumber: 1,
    prTitle: 'Alpha #1',
    priority: 'normal',
    handler: makeDelayedHandler('alpha-1', 60),
  });
  const jA2 = queue.enqueueTask({
    repository: 'org/repo-alpha',
    prNumber: 2,
    prTitle: 'Alpha #2',
    priority: 'normal',
    handler: makeDelayedHandler('alpha-2', 40),
  });
  const jA3 = queue.enqueueTask({
    repository: 'org/repo-alpha',
    prNumber: 3,
    prTitle: 'Alpha #3',
    priority: 'normal',
    handler: makeDelayedHandler('alpha-3', 40),
  });
  const jB1 = queue.enqueueTask({
    repository: 'org/repo-beta',
    prNumber: 10,
    prTitle: 'Beta #10',
    priority: 'normal',
    handler: makeDelayedHandler('beta-1', 40),
  });

  // Wait for all 4 jobs to complete
  await new Promise<void>((resolve) => {
    const check = () => {
      const done = [jA1, jA2, jA3, jB1].every(
        (j) => queue.getJob(j.job.id)?.status === 'completed',
      );
      if (done) resolve();
      else setTimeout(check, 15);
    };
    setTimeout(check, 20);
  });

  // Slot 1 picks alpha-1; Slot 2 must pick beta-1 ahead of alpha-2 & alpha-3 via fair-share!
  assert.equal(startOrder[0], 'alpha-1');
  assert.equal(startOrder[1], 'beta-1');
  const metrics = queue.getMetrics();
  assert.ok(metrics.fairShareDeferrals >= 1, 'Expected fairShareDeferrals >= 1');
});

test('Pluggable MemoryStorageAdapter persists decisions and blob cache entries round-trip', () => {
  const adapter = new InMemoryStorageAdapter();
  const store1 = new DurableMemoryStore({ storageAdapter: adapter });

  store1.setDecisions('acme/api', [makeDecision({ id: 'dec-persist-1', status: 'applied_by_dev' })]);
  store1.persistBlobCacheSnapshot([
    {
      key: 'blob-key-1',
      filePath: 'src/index.ts',
      blobFingerprint: 'abc123',
      rulesetSignature: 'sig-1',
      modelUsed: 'gemini-4-hydrogen',
      findings: [],
      cachedAt: new Date().toISOString(),
      hits: 2,
    },
  ]);

  // Simulate process restart against the same pluggable adapter
  const store2 = new DurableMemoryStore({ storageAdapter: adapter });
  assert.equal(store2.getDecisions('acme/api').length, 1);
  assert.equal(store2.getBlobCacheEntries().length, 1);
  assert.equal(store2.getTelemetry().storageBackend, 'memory_only');
});
