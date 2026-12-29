import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRepositoryStructure } from '../analyzers/repoAnalyzer.js';
import { runDeepDomainAnalysis } from '../analyzers/deepDomainAnalyzer.js';
import {
  buildRepoIntelligenceProfile,
  evaluateCustomRepoRules,
  parseTrayistatsConfig,
  parseTsConfigAliases,
  resolveModuleSpecifierWithAliases,
} from '../services/repoIntelligenceService.js';
import {
  classifyPullRequestRiskAndSpecialists,
  extractEnclosingCodeWindows,
  reconcileIncrementalPrReview,
  tagFindingOriginScope,
} from '../services/prContextAndDeltaService.js';

test('parseTsConfigAliases handles JSONC comments and resolves @/* imports across cycles & layers', () => {
  const tsconfig = `{
    // Path alias configuration
    "compilerOptions": {
      "baseUrl": ".",
      "paths": {
        "@/*": ["src/*"],
        "@db/*": ["src/db/*"],
      },
    }
  }`;
  const knownPaths = [
    'src/routes/ordersRoute.ts',
    'src/db/ordersDao.ts',
    'src/services/aService.ts',
    'src/services/bService.ts',
  ];
  const aliases = parseTsConfigAliases(tsconfig, null, knownPaths);
  assert.ok(aliases.some((a) => a.rawAlias === '@/*'));

  const res = resolveModuleSpecifierWithAliases(
    'src/routes/ordersRoute.ts',
    '@db/ordersDao',
    new Set(knownPaths),
    aliases,
  );
  assert.equal(res.resolved, 'src/db/ordersDao.ts');
  assert.equal(res.viaAlias, true);

  const arch = analyzeRepositoryStructure({
    prId: 'pr-alias-1',
    prNumber: 42,
    repoId: 'repo-1',
    repoName: 'acme/api',
    tsconfigRaw: tsconfig,
    sourceFiles: [
      {
        path: 'src/routes/ordersRoute.ts',
        content: `import { findOrders } from '@db/ordersDao';\napp.delete('/api/orders/:id', handler);`,
      },
      {
        path: 'src/db/ordersDao.ts',
        content: `export const Orders = pgTable('orders', {});\nexport function findOrders() { return []; }`,
      },
      {
        path: 'src/services/aService.ts',
        content: `import { bFn } from '@/services/bService';\nexport const aFn = () => bFn();`,
      },
      {
        path: 'src/services/bService.ts',
        content: `import { aFn } from '@/services/aService';\nexport const bFn = () => aFn();`,
      },
    ],
  });

  assert.ok(arch.report.circularDependencies.length >= 1, 'Expected alias-based cycle detection');
  assert.ok(arch.report.layerViolations.length >= 1, 'Expected controller -> db layer leak via @db/* alias');
  assert.ok((arch.report.intelligenceProfile?.aliasResolvedImportsCount ?? 0) >= 3);
  assert.ok(arch.report.intelligenceProfile?.routeInventory.some((r) => r.method === 'DELETE' && r.path === '/api/orders/:id'));
  assert.ok(arch.report.intelligenceProfile?.dbSchemaTables.some((t) => t.name === 'orders'));
});

test('parseTrayistatsConfig and evaluateCustomRepoRules enforce .trayistats.yml policies safely', () => {
  const yaml = `
strict_mode: true
min_confidence: 0.72
ignore_paths:
  - "dist/**"
  - "**/*.generated.ts"
protected_paths:
  - "src/auth/**"
  - "migrations/**"
rules:
  - id: require-tenant-scope
    title: Direct raw fetch banned in services
    severity: high
    category: reliability
    path_glob: "src/services/**"
    pattern: "\\bfetch\\s*\\("
    instruction: Always use shared httpClient with automatic timeout and retries instead of raw fetch().
`;

  const parsed = parseTrayistatsConfig(yaml);
  assert.equal(parsed.detected, true);
  assert.equal(parsed.strictMode, true);
  assert.equal(parsed.minConfidence, 0.72);
  assert.deepEqual(parsed.ignorePaths, ['dist/**', '**/*.generated.ts']);
  assert.equal(parsed.rules.length, 1);

  const evalRes = evaluateCustomRepoRules({
    config: parsed,
    prId: 'pr-policy-1',
    prNumber: 7,
    repoId: 'r-1',
    repoName: 'acme/core',
    files: [
      {
        path: 'src/services/billingService.ts',
        content: `export async function sync() {\n  return fetch('https://billing.internal/sync');\n}`,
      },
    ],
  });

  assert.equal(evalRes.findings.length, 1);
  assert.equal(evalRes.findings[0].ruleOrigin, 'trayistats_yml');
  assert.equal(evalRes.findings[0].severity, 'high');
  assert.ok(evalRes.promptPolicyBlock.includes('STRICT MODE'));

  const profile = buildRepoIntelligenceProfile({
    sourceFiles: [],
    aliases: [],
    aliasResolvedImportsCount: 0,
    trayistatsConfig: parsed,
    touchedPaths: ['src/auth/jwtMiddleware.ts'],
  });
  assert.deepEqual(profile.protectedPathsMatched, ['src/auth/jwtMiddleware.ts']);
});

test('extractEnclosingCodeWindows extracts complete enclosing function body around diff hunk', () => {
  const fullFile = [
    `import { requireAuth } from './auth';`,
    ``,
    `export async function updateInvoice(req: any, res: any) {`,
    `  if (!req.user?.orgId) return res.status(403).end();`,
    `  const id = req.params.id;`,
    `  const row = await db.query('SELECT * FROM invoices WHERE id = $1 AND org_id = $2', [id, req.user.orgId]);`,
    `  return res.json(row);`,
    `}`,
  ].join('\n');

  const patch = [
    `@@ -5,2 +5,2 @@`,
    `-  const row = await db.query('SELECT * FROM invoices WHERE id = $1', [id]);`,
    `+  const row = await db.query('SELECT * FROM invoices WHERE id = $1 AND org_id = $2', [id, req.user.orgId]);`,
  ].join('\n');

  const res = extractEnclosingCodeWindows({
    changedFiles: [{ path: 'src/routes/invoice.ts', patch }],
    fullSourceFiles: [{ path: 'src/routes/invoice.ts', content: fullFile }],
  });

  assert.equal(res.windows.length, 1);
  assert.equal(res.windows[0].symbolName, 'updateInvoice');
  assert.ok(res.windows[0].code.includes('if (!req.user?.orgId)'));
  assert.ok(res.promptBlock.includes('FULL ENCLOSING FUNCTION/CLASS CONTEXT'));
});

test('classifyPullRequestRiskAndSpecialists routes protected/migration/auth PRs to critical specialists', () => {
  const cfg = parseTrayistatsConfig(`
ignore_paths:
  - "generated/**"
protected_paths:
  - "src/auth/**"
`);

  const routing = classifyPullRequestRiskAndSpecialists({
    prTitle: 'Add tenant auth check and orders migration',
    trayistatsConfig: cfg,
    enclosingWindowsCount: 3,
    files: [
      { path: 'src/auth/session.ts', patch: '+verifyJwt()' },
      { path: 'migrations/004_orders.sql', patch: '+ALTER TABLE orders ADD COLUMN tenant_id INT;' },
      { path: 'generated/client.ts', patch: '+// auto' },
    ],
  });

  assert.equal(routing.classification.riskTier, 'critical');
  assert.equal(routing.classification.ignoredFilesSkipped, 1);
  assert.equal(routing.activeFiles.length, 2);
  assert.ok(routing.classification.specialistDomains.includes('Security & Auth Specialist'));
  assert.ok(routing.classification.specialistDomains.includes('DB Migration & Schema Specialist'));
  assert.ok(routing.specialistRubricPrompt.includes('PROTECTED PATHS TOUCHED'));
});

test('tagFindingOriginScope separates introduced vs pre-existing and reconcileIncrementalPrReview detects Verified Fixed', () => {
  const patch = [
    `@@ -10,3 +10,3 @@`,
    ` const safe = 1;`,
    `-const sql = 'SELECT * FROM users WHERE id = ' + id;`,
    `+const sql = 'SELECT * FROM users WHERE id = $1';`,
    ` return db.query(sql, [id]);`,
  ].join('\n');

  const mkFinding = (overrides) => ({
    id: 'f-1',
    prId: 'pr-1',
    prNumber: 10,
    repoId: 'r-1',
    repoName: 'acme/api',
    severity: 'high',
    category: 'security',
    title: 'Sample Finding',
    description: 'Desc',
    whyItMatters: 'Matters',
    filePath: 'src/dao/users.ts',
    lineNumber: 11,
    source: 'static_analysis',
    confidence: 0.9,
    status: 'open',
    isActionable: true,
    detectedAt: new Date().toISOString(),
    ...overrides,
  });

  const tagged = tagFindingOriginScope(
    [
      mkFinding({ id: 'f-new', title: 'New line issue', lineNumber: 11 }),
      mkFinding({ id: 'f-old', title: 'Legacy line issue', lineNumber: 95 }),
    ],
    [{ path: 'src/dao/users.ts', patch }],
  );

  assert.equal(tagged[0].changeOrigin, 'introduced_in_pr');
  assert.equal(tagged[1].changeOrigin, 'pre_existing');

  const priorCapsule = {
    repoFullName: 'acme/api',
    architectureDigest: 'Node API',
    lastModelUsed: 'gemini-4-hydrogen',
    lastScanMode: 'smart_delta',
    totalTokensSaved: 0,
    scanCount: 1,
    updatedAt: new Date().toISOString(),
    fileLedger: {
      'src/dao/users.ts': {
        filePath: 'src/dao/users.ts',
        contentFingerprint: 'old-hash',
        lastScannedAt: new Date().toISOString(),
        openFindingCount: 1,
        findingTitles: ['SQL Injection risk'],
        cachedFindings: [
          mkFinding({ id: 'old-sqli', title: 'SQL Injection risk', lineNumber: 11, status: 'open' }),
        ],
      },
    },
  };

  const reconciled = reconcileIncrementalPrReview({
    previousCapsule: priorCapsule,
    previousHeadSha: 'aaa1111',
    currentHeadSha: 'bbb2222',
    touchedFiles: [{ path: 'src/dao/users.ts', patch }],
    currentFindings: tagged,
    decisions: [
      {
        id: 'dec-1',
        repoFullName: 'acme/api',
        filePath: 'src/dao/users.ts',
        title: 'Legacy line issue',
        category: 'security',
        decisionSummary: 'False positive',
        status: 'rejected_false_positive',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
  });

  assert.equal(reconciled.verifiedFixedFindings.length, 1);
  assert.equal(reconciled.verifiedFixedFindings[0].title, 'SQL Injection risk');
  assert.equal(reconciled.incrementalSummary.suppressedDismissedCount, 1);
  assert.equal(reconciled.findings.length, 1);
  assert.equal(reconciled.findings[0].id, 'f-new');
});

test('runDeepDomainAnalysis detects DB migration locks, API breaking changes, and Python/Go/C# hazards', () => {
  const result = runDeepDomainAnalysis({
    prId: 'pr-deep-1',
    prNumber: 99,
    repoId: 'r-deep',
    repoName: 'acme/platform',
    files: [
      {
        path: 'migrations/2026_drop_legacy.sql',
        contentOrPatch: [
          'ALTER TABLE invoices DROP COLUMN legacy_code;',
          'ALTER TABLE invoices ADD COLUMN tax_id VARCHAR(32) NOT NULL;',
          'CREATE INDEX idx_invoices_tax ON invoices (tax_id);',
          'DELETE FROM audit_temp;',
        ].join('\n'),
      },
      {
        path: 'src/routes/v1.ts',
        contentOrPatch: [
          '@@ -1,4 +1,3 @@',
          "-app.get('/api/v1/legacy-status', statusHandler);",
          '-export function computeTax(amount: number) {',
          '+export function computeTax(amount: number, regionCode: string) {',
        ].join('\n'),
      },
      {
        path: 'services/worker.py',
        contentOrPatch: [
          'def enqueue(items=[]):',
          '    cursor.execute(f"SELECT * FROM jobs WHERE id = {job_id}")',
          '    subprocess.run(cmd, shell=True)',
          '    requests.get("https://api.example.com/health")',
        ].join('\n'),
      },
      {
        path: 'cmd/server/handler.go',
        contentOrPatch: [
          'resp, err := http.Get("https://internal/ping")',
          'rows, err := db.QueryContext(ctx, fmt.Sprintf("SELECT * FROM users WHERE id = %s", id))',
        ].join('\n'),
      },
      {
        path: 'Billing/InvoiceRepo.cs',
        contentOrPatch: [
          'var cmd = new SqlCommand("SELECT * FROM Invoices WHERE Id = " + id, conn);',
          'var data = FetchAsync().Result;',
        ].join('\n'),
      },
    ],
  });

  const titles = result.findings.map((f) => f.title).join(' | ');
  assert.ok(titles.includes('Destructive schema drop'), 'Expected destructive drop detection');
  assert.ok(titles.includes('NOT NULL column without DEFAULT'), 'Expected NOT NULL without default detection');
  assert.ok(titles.includes('CREATE INDEX without CONCURRENTLY'), 'Expected index lock detection');
  assert.ok(titles.includes('Unbounded UPDATE/DELETE'), 'Expected unbounded DML detection');
  assert.ok(titles.includes('removed endpoint GET /api/v1/legacy-status'), 'Expected removed route detection');
  assert.ok(titles.includes('added required parameter'), 'Expected arity breaking change detection');
  assert.ok(titles.includes('Python SQL injection'), 'Expected Python SQLi detection');
  assert.ok(titles.includes('subprocess shell=True'), 'Expected Python command injection detection');
  assert.ok(titles.includes('Go SQL injection'), 'Expected Go SQLi detection');
  assert.ok(titles.includes('C# SQL injection'), 'Expected C# SQLi detection');
  assert.ok(titles.includes('sync-over-async'), 'Expected C# .Result deadlock detection');
  assert.ok(result.breakingChangeSummaries.length >= 2);
});
