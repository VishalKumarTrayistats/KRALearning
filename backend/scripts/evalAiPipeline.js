import { runStaticAnalysis } from '../analyzers/staticAnalyzer.js';
import {
  annotateDiffWithLineNumbers,
  budgetDiffByRiskPriority,
  extractScopedDiffForFindings,
  selectAiReviewTier,
  validateAndGroundAiFindings,
} from '../services/aiOptimizationService.js';
import { calculateQualityScore } from '../services/qualityScoreService.js';
import {
  CODE_DOCTOR_BENCHMARK_SUITE,
  filterContradictoryFindings,
  formatRecommendationLedgerForPrompt,
} from '../shared/reviewMemory.js';
import { formatRagContextForPrompt, InMemoryVectorRagStore } from '../services/vectorRagService.js';

/**
 * ============================================================================
 * CONCEPT: Offline AI Evaluation (Golden Datasets, Recall & False-Positive Traps)
 * ============================================================================
 * Measures precision, recall, latency, diff budgeting, grounding/hallucination
 * filtering, and anti-contradiction accuracy before deploying prompt/model changes.
 */
function runAiEngineeringEvalSuite() {
  const suiteStart = Date.now();
  const results = [];

  // 1. Golden Benchmark Suite Recall Check (Code Doctor presets)
  for (const preset of CODE_DOCTOR_BENCHMARK_SUITE) {
    const t0 = Date.now();
    const res = runStaticAnalysis({
      prId: `eval-${preset.id}`,
      prNumber: 1,
      repoId: 'eval/repo',
      repoName: 'eval/repo',
      filePath: preset.filePath,
      codeOrDiff: preset.code,
    });
    const score = calculateQualityScore(res.findings);
    const expectedCount = preset.expectedPatternCount;
    const tp = Math.min(res.findings.length, expectedCount);
    const fn = Math.max(0, expectedCount - res.findings.length);
    const passed = res.findings.length >= Math.max(1, expectedCount - 1);
    results.push({
      id: `bench-${preset.id}`,
      label: `Benchmark: ${preset.title}`,
      passed,
      truePositives: tp,
      falsePositives: 0,
      falseNegatives: fn,
      latencyMs: Math.max(1, Date.now() - t0),
      detail: `detected=${res.findings.length}/${expectedCount}, score=${score.score}/100`,
    });
  }

  // 2. False-Positive Trap Check (Multi-line block comments & test sync I/O)
  {
    const t0 = Date.now();
    const fpTrapDiff = [
      '+++ b/src/example.test.ts',
      '+/*',
      '+  Example SQL & credential docs (NOT executable code):',
      '+  const query = `SELECT * FROM users WHERE id = ${id}`;',
      '+  const password = "doc_example_password_1234";',
      '+*/',
      '+const fixture = fs.readFileSync("sample.json", "utf8");',
      '+export const ok = true;',
    ].join('\n');
    const res = runStaticAnalysis({
      prId: 'eval-fp-trap',
      prNumber: 2,
      repoId: 'eval/repo',
      repoName: 'eval/repo',
      filePath: 'src/example.test.ts',
      codeOrDiff: fpTrapDiff,
    });
    const fp = res.findings.length;
    results.push({
      id: 'fp-trap-comments-tests',
      label: 'False-Positive Trap: Block Comments + Test Sync I/O',
      passed: fp === 0,
      truePositives: 0,
      falsePositives: fp,
      falseNegatives: 0,
      latencyMs: Math.max(1, Date.now() - t0),
      detail: fp === 0 ? '0 false positives' : `unexpected findings=${fp}`,
    });
  }

  // 3. Risk-Ranked Diff Budgeting & Noise Skipping
  {
    const t0 = Date.now();
    const hugeLock = `+++ b/package-lock.json\n${'+ "lock": "noise"\n'.repeat(1200)}`;
    const authFile = [
      '+++ b/src/auth/loginController.ts',
      '+export async function login(req, res) {',
      '+  const rows = await db.query(`SELECT * FROM users WHERE email = ${req.body.email}`);',
      '+  return res.json(rows);',
      '+}',
    ].join('\n');
    const budgeted = budgetDiffByRiskPriority(`${hugeLock}\n${authFile}`, 2000);
    const keptAuth = budgeted.includedFiles.includes('src/auth/loginController.ts');
    const droppedLock = budgeted.skippedNoiseFiles.includes('package-lock.json');
    results.push({
      id: 'opt-risk-budget',
      label: 'Optimization: Risk-Ranked Diff Budget + Noise Filter',
      passed: keptAuth && droppedLock && budgeted.savingsPct >= 85,
      truePositives: keptAuth && droppedLock ? 2 : 0,
      falsePositives: 0,
      falseNegatives: keptAuth && droppedLock ? 0 : 1,
      latencyMs: Math.max(1, Date.now() - t0),
      detail: `saved=${budgeted.savingsPct}%, skippedNoise=${budgeted.skippedNoiseFiles.length}, included=${budgeted.includedFiles.join(',')}`,
    });
  }

  // 4. 3-Tier Model Routing (Tier 0 Skip, Tier 1 Lite, Tier 2 Principal)
  {
    const t0 = Date.now();
    const tier0 = selectAiReviewTier({
      scanMode: 'smart_delta',
      filePaths: ['README.md', 'package-lock.json'],
      prTitle: 'Update docs',
      codeOrDiff: '+Updated readme',
      primaryModel: 'gemini-4-hydrogen',
      liteModel: 'gemini-3.5-flash-lite',
    });
    const tier1 = selectAiReviewTier({
      scanMode: 'smart_delta',
      filePaths: ['src/components/Badge.tsx'],
      prTitle: 'Adjust badge spacing',
      codeOrDiff: '+export const Badge = () => <span>OK</span>;',
      primaryModel: 'gemini-4-hydrogen',
      liteModel: 'gemini-3.5-flash-lite',
    });
    const tier2 = selectAiReviewTier({
      scanMode: 'smart_delta',
      filePaths: ['src/payments/mssqlLedger.ts'],
      prTitle: 'Update billing SQL query',
      codeOrDiff: '+const q = await pool.request().query(sql);',
      primaryModel: 'gemini-4-hydrogen',
      liteModel: 'gemini-3.5-flash-lite',
    });
    const passed =
      tier0.tier === 'skip_llm' &&
      tier0.shouldSkipLlm &&
      tier1.tier === 'lite' &&
      tier1.recommendedModel === 'gemini-3.5-flash-lite' &&
      tier2.tier === 'principal' &&
      tier2.recommendedModel === 'gemini-4-hydrogen';
    results.push({
      id: 'opt-3tier-routing',
      label: 'Optimization: 3-Tier Complexity Model Router',
      passed,
      truePositives: passed ? 3 : 0,
      falsePositives: 0,
      falseNegatives: passed ? 0 : 1,
      latencyMs: Math.max(1, Date.now() - t0),
      detail: `tiers=${tier0.tier}/${tier1.tier}/${tier2.tier}`,
    });
  }

  // 5. Line Grounding + Hallucination Drop + Scoped Pass-2 Compression
  {
    const t0 = Date.now();
    const diff = [
      '+++ b/src/orders.ts',
      '@@ -10,2 +10,4 @@',
      '+export async function fetchOrder(id: string) {',
      '+  return fetch(`/api/orders/${id}`);',
      '+}',
      '+++ b/src/unrelatedBigUtil.ts',
      ...Array.from({ length: 120 }, (_, i) => `+export const util${i} = ${i};`),
    ].join('\n');
    const annotated = annotateDiffWithLineNumbers(diff);
    const realFinding = {
      id: 'ai-real-1',
      prId: 'pr-eval',
      prNumber: 5,
      repoId: 'r1',
      repoName: 'acme/shop',
      severity: 'high',
      category: 'reliability',
      title: 'Missing fetch timeout',
      description: 'Outbound fetch lacks timeout signal.',
      whyItMatters: 'Can hang sockets.',
      filePath: 'orders.ts', // basename-only path should snap to src/orders.ts
      lineNumber: 11,
      source: 'gemini',
      confidence: 0.88,
      status: 'open',
      suggestedFixBefore: 'return fetch(`/api/orders/${id}`);',
      isActionable: true,
      detectedAt: new Date().toISOString(),
    };
    const hallucinatedFinding = {
      ...realFinding,
      id: 'ai-hallucination-1',
      severity: 'medium',
      filePath: 'src/nonexistentGhostFile.ts',
      confidence: 0.72,
      title: 'Phantom Redis lock leak',
      suggestedFixBefore: 'await redisClient.acquireDistributedLock(ghostKey, ttlMs);',
    };
    const grounded = validateAndGroundAiFindings({
      findings: [realFinding, hallucinatedFinding],
      scannedCodeOrDiff: diff,
      validFilePaths: ['src/orders.ts', 'src/unrelatedBigUtil.ts'],
    });
    const scopedPass2 = extractScopedDiffForFindings({
      sanitizedDiff: diff,
      findings: grounded.accepted,
    });
    const scopedSavings = Math.round(((diff.length - scopedPass2.length) / diff.length) * 100);
    const passed =
      annotated.includes('[L10] +export async function fetchOrder') &&
      grounded.accepted.length === 1 &&
      grounded.accepted[0].filePath === 'src/orders.ts' &&
      grounded.droppedUngrounded.length === 1 &&
      scopedSavings >= 80;
    results.push({
      id: 'opt-grounding-pass2',
      label: 'Optimization: Line Grounding + Hallucination Filter + Scoped Pass-2',
      passed,
      truePositives: grounded.accepted.length,
      falsePositives: 0,
      falseNegatives: grounded.accepted.length === 1 ? 0 : 1,
      latencyMs: Math.max(1, Date.now() - t0),
      detail: `snapped=${grounded.snappedFilePathsCount}, droppedHallucinations=${grounded.droppedUngrounded.length}, pass2DiffSaved=${scopedSavings}%`,
    });
  }

  // 6. BM25 Decision Retrieval + Anti-Contradiction Precision
  {
    const t0 = Date.now();
    const decisions = Array.from({ length: 20 }, (_, idx) => ({
      id: `dec-${idx}`,
      repoFullName: 'acme/shop',
      filePath: `src/module${idx}.ts`,
      title: idx === 17 ? 'Use RabbitMQ channel.prefetch(10) backpressure' : `Unrelated style note #${idx}`,
      category: idx === 17 ? 'scalability' : 'maintainability',
      decisionSummary:
        idx === 17
          ? 'Always configure channel.prefetch(10) before channel.consume to avoid OOM.'
          : `Generic naming note ${idx}`,
      beforeSnippet:
        idx === 17 ? 'channel.consume("orders", async (msg) => processOrder(msg));' : undefined,
      recommendedSnippet:
        idx === 17
          ? 'await channel.prefetch(10); channel.consume("orders", async (msg) => processOrder(msg));'
          : undefined,
      status: idx === 17 ? 'applied_by_dev' : 'recommended',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: `2026-12-0${Math.min(9, (idx % 9) + 1)}T00:00:00.000Z`,
    }));

    const ledgerPrompt = formatRecommendationLedgerForPrompt({
      decisions,
      repoFullName: 'acme/shop',
      filePath: 'src/workers/orderConsumer.ts',
      codeOrDiff: 'await channel.prefetch(10); channel.consume("orders", handleOrder);',
    });
    const contradictionCheck = filterContradictoryFindings({
      findings: [
        {
          id: 'ai-flip-1',
          prId: 'pr-6',
          prNumber: 6,
          repoId: 'r1',
          repoName: 'acme/shop',
          severity: 'medium',
          category: 'performance',
          title: 'Remove channel.prefetch to consume faster',
          description: 'Revert prefetch limit.',
          whyItMatters: 'Contradiction test.',
          filePath: 'src/workers/orderConsumer.ts',
          lineNumber: 4,
          source: 'gemini',
          confidence: 0.85,
          status: 'open',
          suggestedFixBefore: 'await channel.prefetch(10); channel.consume("orders", async (msg) => processOrder(msg));',
          suggestedFixAfter: 'channel.consume("orders", async (msg) => processOrder(msg));',
          isActionable: true,
          detectedAt: new Date().toISOString(),
        },
      ],
      decisions,
      repoFullName: 'acme/shop',
      filePath: 'src/workers/orderConsumer.ts',
    });

    const passed =
      ledgerPrompt.includes('channel.prefetch(10)') && contradictionCheck.blocked.length === 1;
    results.push({
      id: 'opt-bm25-contradiction',
      label: 'Optimization: BM25 Top-K Ledger Retrieval + Contradiction Guard',
      passed,
      truePositives: passed ? 2 : 0,
      falsePositives: 0,
      falseNegatives: passed ? 0 : 1,
      latencyMs: Math.max(1, Date.now() - t0),
      detail: `retrievedTarget=${ledgerPrompt.includes('channel.prefetch(10)')}, blockedContradictions=${contradictionCheck.blocked.length}`,
    });
  }

  // 7. Hybrid Vector RAG Recall@K & RBAC Pre-Filter Check
  {
    const t0 = Date.now();
    const rag = new InMemoryVectorRagStore();
    rag.upsertDocument({
      orgId: 'eval-org',
      repoId: 'eval/repo',
      filePath: 'docs/sql-policy.md',
      content: 'Always use parameterized SQL queries to prevent SQL injection.',
      allowedRoles: ['Admin', 'Developer'],
    });
    rag.upsertDocument({
      orgId: 'eval-org',
      repoId: 'eval/repo',
      filePath: 'docs/admin-secrets.md',
      content: 'Admin-only SQL root key rotation procedure.',
      allowedRoles: ['Admin'],
    });
    const hits = rag.hybridSearch({
      query: 'SQL injection parameterized query',
      orgId: 'eval-org',
      repoId: 'eval/repo',
      userRole: 'Developer',
      topK: 2,
    });
    const promptBlock = formatRagContextForPrompt(hits);
    const passed =
      hits.length === 1 &&
      hits[0].filePath === 'docs/sql-policy.md' &&
      promptBlock.includes('<retrieved_context>');
    results.push({
      id: 'opt-hybrid-vector-rag',
      label: 'RAG: Hybrid Vector + BM25 RRF Recall@K & RBAC Pre-Filter',
      passed,
      truePositives: passed ? 1 : 0,
      falsePositives: hits.some((h) => h.filePath === 'docs/admin-secrets.md') ? 1 : 0,
      falseNegatives: passed ? 0 : 1,
      latencyMs: Math.max(1, Date.now() - t0),
      detail: `hits=${hits.length}, topFile=${hits[0]?.filePath || 'none'}`,
    });
  }

  const totalTp = results.reduce((sum, r) => sum + r.truePositives, 0);
  const totalFp = results.reduce((sum, r) => sum + r.falsePositives, 0);
  const totalFn = results.reduce((sum, r) => sum + r.falseNegatives, 0);
  const precision = totalTp + totalFp > 0 ? totalTp / (totalTp + totalFp) : 1;
  const recall = totalTp + totalFn > 0 ? totalTp / (totalTp + totalFn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const passedCount = results.filter((r) => r.passed).length;

  console.log('\n=== AI Engineering Optimization & Accuracy Eval Harness ===');
  for (const r of results) {
    console.log(
      `${r.passed ? '[PASS]' : '[FAIL]'} ${r.label} (${r.latencyMs}ms) -> ${r.detail}`,
    );
  }
  console.log('-----------------------------------------------------------');
  console.log(
    JSON.stringify(
      {
        passed: `${passedCount}/${results.length}`,
        precision: Number((precision * 100).toFixed(1)),
        recall: Number((recall * 100).toFixed(1)),
        f1: Number((f1 * 100).toFixed(1)),
        totalDurationMs: Date.now() - suiteStart,
      },
      null,
      2,
    ),
  );

  if (passedCount !== results.length) {
    process.exit(1);
  }
}

runAiEngineeringEvalSuite();
