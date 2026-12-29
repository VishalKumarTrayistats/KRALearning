import path from 'path';
import { buildRepoIntelligenceProfile, evaluateCustomRepoRules, extractModuleImportSpecifiers, parseTrayistatsConfig, parseTsConfigAliases, resolveModuleSpecifierWithAliases } from '../services/repoIntelligenceService.js';

const CODE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|java|rb|php|cs)$/i;
const RESOLVE_CANDIDATES = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js'];

function normalizePosix(p) {
  return path.posix.normalize(p.replace(/\\/g, '/')).replace(/^\.\//, '');
}

function isIgnoredAssetOrLock(filePath) {
  const lower = filePath.toLowerCase();
  return (
    lower.includes('node_modules/') ||
    lower.includes('dist/') ||
    lower.includes('build/') ||
    lower.includes('.next/') ||
    lower.endsWith('.lock') ||
    lower.endsWith('package-lock.json') ||
    lower.endsWith('.min.js') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.map')
  );
}

function extractRelativeImports(content) {
  const specs = [];
  const esmRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
  const reqRe = /\brequire\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  const dynRe = /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;

  for (const re of [esmRe, reqRe, dynRe]) {
    let m;
    while ((m = re.exec(content)) !== null) {
      specs.push(m[1]);
    }
  }
  return specs;
}

function resolveImportTarget(
  fromFile,
  specifier,
  knownPaths,
) {
  const dir = path.posix.dirname(normalizePosix(fromFile));
  const rawBase = normalizePosix(path.posix.join(dir, specifier));

  for (const suffix of RESOLVE_CANDIDATES) {
    const candidate = `${rawBase}${suffix}`;
    if (knownPaths.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

function detectLayer(filePath) {
  const lower = filePath.toLowerCase();
  if (/(^|\/)(routes?|controllers?|endpoints?|handlers?)(\/|\.)/.test(lower)) return 'controller_route';
  if (/(^|\/)(services?|usecases?|domain)(\/|\.)/.test(lower)) return 'service_domain';
  if (/(^|\/)(repositories?|dao|db|database|prisma|drizzle|models?)(\/|\.)/.test(lower)) return 'repository_db';
  if (/(^|\/)(components?|pages?|views?|ui|hooks)(\/|\.)/.test(lower)) return 'ui';
  if (/(^|\/)(shared|utils?|helpers?|common|lib)(\/|\.)/.test(lower)) return 'shared';
  if (/(^|\/)(config|settings|env)(\/|\.)/.test(lower)) return 'config';
  if (/(\.test\.|\.spec\.|__tests__|\/tests?\/)/.test(lower)) return 'test';
  return 'other';
}

function findCircularDependencies(adj) {
  const visited = new Set();
  const stack = new Set();
  const pathStack = [];
  const seenSignatures = new Set();
  const cycles = [];

  const dfs = (node) => {
    visited.add(node);
    stack.add(node);
    pathStack.push(node);

    for (const next of adj.get(node) || []) {
      if (!visited.has(next)) {
        dfs(next);
      } else if (stack.has(next)) {
        const idx = pathStack.indexOf(next);
        if (idx !== -1) {
          const cycle = [...pathStack.slice(idx), next];
          const canonical = [...cycle.slice(0, -1)].sort().join('::');
          if (!seenSignatures.has(canonical)) {
            seenSignatures.add(canonical);
            cycles.push(cycle);
          }
        }
      }
    }

    pathStack.pop();
    stack.delete(node);
  };

  for (const node of adj.keys()) {
    if (!visited.has(node)) {
      dfs(node);
    }
  }

  return cycles.slice(0, 6);
}

function detectStackProfile(
  allPaths,
  packageJsonRaw,
) {
  const parts = [];
  const deps = {};

  if (packageJsonRaw) {
    try {
      const pkg = JSON.parse(packageJsonRaw);
      Object.assign(deps, pkg.dependencies || {}, pkg.devDependencies || {});
    } catch {
      // Ignore malformed package.json
    }
  }

  const hasDep = (name) => Boolean(deps[name]);
  const hasExt = (ext) => allPaths.some((p) => p.toLowerCase().endsWith(ext));

  if (hasDep('next')) parts.push('Next.js');
  else if (hasDep('react')) parts.push('React');

  if (hasDep('express')) parts.push('Express');
  else if (hasDep('fastify')) parts.push('Fastify');
  else if (hasDep('@nestjs/core')) parts.push('NestJS');

  if (hasExt('.ts') || hasExt('.tsx') || hasDep('typescript')) parts.push('TypeScript');
  else if (hasExt('.js') || hasExt('.jsx')) parts.push('JavaScript');

  if (hasExt('.py') || allPaths.some((p) => p.endsWith('pyproject.toml') || p.endsWith('requirements.txt'))) {
    parts.push('Python');
  }
  if (hasExt('.go') || allPaths.some((p) => p.endsWith('go.mod'))) {
    parts.push('Go');
  }

  if (hasDep('mssql') || hasDep('tedious')) parts.push('MSSQL');
  else if (hasDep('pg') || hasDep('postgres')) parts.push('PostgreSQL');
  else if (hasDep('prisma') || hasDep('@prisma/client')) parts.push('Prisma');
  else if (hasDep('drizzle-orm')) parts.push('Drizzle');
  else if (hasDep('mongoose') || hasDep('mongodb')) parts.push('MongoDB');

  if (hasDep('firebase') || hasDep('firebase-admin')) parts.push('Firebase');
  if (hasDep('ioredis') || hasDep('redis')) parts.push('Redis');

  return parts.length > 0 ? Array.from(new Set(parts)).join(' · ') : 'General Source Repository';
}

/**
 * Deterministic Repository-Level & Structural Analyzer:
 * Inspects folder architecture, onboarding/operational readiness, import dependency graph,
 * circular dependencies, layer boundary leaks, God files, and cross-file blast radius.
 */
export function analyzeRepositoryStructure(input) {
  const start = Date.now();
  const now = new Date().toISOString();
  const enabled = input.enabledRuleIds ? new Set(input.enabledRuleIds) : null;
  const isRuleEnabled = (id) => !enabled || enabled.has(id);

  const normalizedSources = input.sourceFiles.map((f) => ({
    path: normalizePosix(f.path),
    content: f.content,
  }));

  const treePaths = (input.treeEntries || [])
    .map((e) => ({ path: normalizePosix(e.path), size: e.size }))
    .filter((e) => !isIgnoredAssetOrLock(e.path));

  const allPathSet = new Set([
    ...treePaths.map((e) => e.path),
    ...normalizedSources.map((s) => s.path),
  ]);
  const allPaths = Array.from(allPathSet);

  const hasReadme = allPaths.some((p) => /(^|\/)readme(\.md|\.txt)?$/i.test(p));
  const hasEnvExample = allPaths.some((p) => /(^|\/)\.env\.(example|template|sample)$/i.test(p));
  const hasTests = allPaths.some((p) => /(\.test\.|\.spec\.|__tests__|\/tests?\/)/i.test(p));
  const hasCiCd = allPaths.some((p) =>
    /(\.github\/workflows\/|jenkinsfile|\.gitlab-ci\.ya?ml|\.circleci\/)/i.test(p),
  );
  const hasDockerOrInfra = allPaths.some((p) =>
    /(^|\/)(dockerfile|docker-compose|k8s\/|helm\/|terraform\/)/i.test(p),
  );

  const entryPoints = allPaths
    .filter((p) =>
      /(^|\/)(server|app|index|main)\.(ts|tsx|js|jsx|py|go)$/.test(p.toLowerCase()) &&
      !p.includes('test'),
    )
    .slice(0, 6);

  // Classify folder organization & detected architectural layers
  const detectedLayersSet = new Set();
  let domainFolderSignal = 0;
  let technicalFolderSignal = 0;
  for (const p of allPaths) {
    if (!CODE_EXT_RE.test(p)) continue;
    const layer = detectLayer(p);
    if (layer !== 'other') detectedLayersSet.add(layer);
    if (/(^|\/)(modules?|features?|domains?|orders?|billing|users?|surveys?|payments?)(\/)/i.test(p)) {
      domainFolderSignal += 1;
    }
    if (/(^|\/)(controllers?|services?|routes?|utils?|models?|repositories?)(\/)/i.test(p)) {
      technicalFolderSignal += 1;
    }
  }

  let folderPattern = 'flat';
  if (domainFolderSignal > 0 && technicalFolderSignal > 0) folderPattern = 'mixed';
  else if (domainFolderSignal > 0) folderPattern = 'feature_domain';
  else if (technicalFolderSignal > 0) folderPattern = 'layered_technical';

  // God files check (both repo tree blob size and loaded source line counts)
  const godFilesMap = new Map();
  for (const entry of treePaths) {
    if (CODE_EXT_RE.test(entry.path) && (entry.size ?? 0) > 28_000) {
      godFilesMap.set(entry.path, { path: entry.path, bytes: entry.size });
    }
  }
  for (const src of normalizedSources) {
    const lineCount = src.content.split('\n').length;
    if (lineCount > 500) {
      const prev = godFilesMap.get(src.path);
      godFilesMap.set(src.path, {
        path: src.path,
        bytes: prev?.bytes,
        lines: lineCount,
      });
    }
  }
  const godFiles = Array.from(godFilesMap.values()).slice(0, 8);

  // Build directed import dependency graph across loaded source files (relative + tsconfig/workspace aliases)
  const pathAliases = parseTsConfigAliases(input.tsconfigRaw, input.packageJsonRaw, allPaths);
  const trayistatsConfig = parseTrayistatsConfig(input.trayistatsConfigRaw);
  const adj = new Map();
  const reverseAdj = new Map();
  const layerViolations = [];
  let techDebtMarkersCount = 0;
  let envReadWithoutExample = false;
  let aliasResolvedImportsCount = 0;

  for (const src of normalizedSources) {
    const debtMatches = src.content.match(/\b(TODO|FIXME|HACK|XXX)\b/g);
    if (debtMatches) techDebtMarkersCount += debtMatches.length;
    if (/\bprocess\.env\.[A-Z0-9_]+\b/.test(src.content) && !hasEnvExample && treePaths.length >= 4) {
      envReadWithoutExample = true;
    }

    const fromLayer = detectLayer(src.path);
    const imports = extractModuleImportSpecifiers(src.content);
    const targets = [];

    for (const spec of imports) {
      const resolution = resolveModuleSpecifierWithAliases(src.path, spec, allPathSet, pathAliases);
      const resolved = resolution.resolved;
      if (!resolved || resolved === src.path) continue;
      if (resolution.viaAlias) aliasResolvedImportsCount += 1;
      targets.push(resolved);

      if (!reverseAdj.has(resolved)) reverseAdj.set(resolved, new Set());
      reverseAdj.get(resolved).add(src.path);

      const toLayer = detectLayer(resolved);
      if (fromLayer === 'controller_route' && toLayer === 'repository_db') {
        layerViolations.push({
          from: src.path,
          to: resolved,
          rule: 'Controller/route bypasses service layer and imports repository/DB directly.',
        });
      } else if (fromLayer === 'ui' && toLayer === 'repository_db') {
        layerViolations.push({
          from: src.path,
          to: resolved,
          rule: 'UI module imports database/repository layer directly, leaking server data concerns.',
        });
      } else if (fromLayer === 'shared' && (toLayer === 'controller_route' || toLayer === 'ui')) {
        layerViolations.push({
          from: src.path,
          to: resolved,
          rule: 'Shared utility imports higher-level feature/controller module (inverted dependency direction).',
        });
      }
    }

    adj.set(src.path, Array.from(new Set(targets)));
  }

  const circularDependencies = findCircularDependencies(adj);

  const targetBlastFiles =
    input.touchedPaths && input.touchedPaths.length > 0
      ? input.touchedPaths.map((p) => normalizePosix(p))
      : normalizedSources.map((s) => s.path);

  const blastRadius = targetBlastFiles
    .map((file) => {
      const dependents = Array.from(reverseAdj.get(file) || []);
      return {
        file,
        dependentCount: dependents.length,
        dependents: dependents.slice(0, 6),
      };
    })
    .filter((b) => b.dependentCount > 0)
    .sort((a, b) => b.dependentCount - a.dependentCount)
    .slice(0, 6);

  const findings = [];

  if (isRuleEnabled('circular-dependency')) {
    circularDependencies.slice(0, 3).forEach((cycle, idx) => {
      findings.push({
        id: `arch-cycle-${input.prNumber}-${idx}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'high',
        category: 'architecture',
        title: `Circular module dependency detected (${cycle.length - 1} modules)`,
        description: `Modules form a dependency cycle: ${cycle.join(' -> ')}.`,
        whyItMatters:
          'Circular imports cause undefined exports at runtime, create tight coupling, and make unit testing or extracting modules difficult.',
        impact: 'Changes ripple across every module in the cycle and risk initialization-order bugs.',
        evidence: cycle.join(' -> '),
        verificationStep: 'Run a dependency-graph check (e.g. madge --circular) and verify 0 cycles remain.',
        remediationEffort: 'refactor',
        priorityOrder: 4,
        filePath: cycle[0],
        lineNumber: 1,
        source: 'repo_architecture',
        confidence: 0.95,
        status: 'open',
        suggestedFixBefore: `// Cyclic import chain:\n// ${cycle.join(' -> ')}`,
        suggestedFixAfter:
          `// Break cycle by extracting shared contract into a leaf module:\n// ${cycle[0]} -> shared/contracts.ts <- ${cycle[1] ?? cycle[0]}\nexport interface SharedDomainContract { id: string; }`,
        codeComparison: {
          oldCodeBenefits: [
            'Convenient cross-calling between sibling modules without extracting a shared contract file.',
          ],
          oldCodeDemerits: [
            'Risk of partially initialized/undefined exports at runtime due to module load ordering.',
            'Tightly couples modules so changes and unit tests ripple across the entire cycle.',
          ],
          newCodeBenefits: [
            'Enforces acyclic inward dependencies with clean unit-test mocking at the interface boundary.',
          ],
          newCodeDemerits: [
            'Introduces an extra contract/types file or dependency-injection wiring step.',
          ],
          oldCodeScenario:
            `At startup or after a bundler reorder, ${cycle[0]} imports ${cycle[1] ?? cycle[0]} before ${cycle[0]} finishes evaluating—resulting in \`TypeError: Cannot read properties of undefined\` on an exported helper or constant in production.`,
          newCodeScenario:
            'Extracting shared types/helpers into a leaf module (`shared/contracts.ts`) makes the import graph strictly acyclic, eliminating load-order crashes and letting each module be unit-tested in isolation.',
        },
        isActionable: true,
        detectedAt: now,
      });
    });
  }

  if (isRuleEnabled('layer-leakage')) {
    layerViolations.slice(0, 3).forEach((v, idx) => {
      findings.push({
        id: `arch-layer-${input.prNumber}-${idx}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'medium',
        category: 'architecture',
        title: 'Architectural layer boundary violation',
        description: `${v.from} imports ${v.to}. ${v.rule}`,
        whyItMatters:
          'Bypassing layer boundaries mixes HTTP/UI concerns with persistence details and prevents reusing domain logic cleanly.',
        impact: 'Duplicates validation/business rules across handlers and increases regression surface.',
        evidence: `${v.from} -> ${v.to}`,
        verificationStep: 'Confirm route/UI module delegates through a domain service interface instead.',
        remediationEffort: 'refactor',
        priorityOrder: 4,
        filePath: v.from,
        lineNumber: 1,
        source: 'repo_architecture',
        confidence: 0.87,
        status: 'open',
        suggestedFixBefore: `// In ${v.from}:\nimport { queryData } from '${v.to}';\n// Direct controller/UI access to DB layer`,
        suggestedFixAfter:
          `// Route -> Service -> Repository layering:\n// ${v.from} calls domainService.execute(input);\n// domainService delegates persistence to ${v.to}`,
        codeComparison: {
          oldCodeBenefits: [
            'Fewer wrapper files and indirection when shipping a quick endpoint or view.',
          ],
          oldCodeDemerits: [
            'Mixes HTTP/UI transport details with persistence queries, duplicating business rules.',
            'Harder to swap database drivers or unit-test business logic without a live DB.',
          ],
          newCodeBenefits: [
            'Keeps domain logic framework-agnostic, reusable across routes/jobs, and easy to mock.',
          ],
          newCodeDemerits: [
            'Adds an explicit service interface and extra call hop between controller and repository.',
          ],
          oldCodeScenario:
            `Business validation rules are embedded directly inside ${v.from} around calls to ${v.to}. When a second endpoint or background webhook needs the same operation, it calls ${v.to} directly and skips a critical tenant or permission check.`,
          newCodeScenario:
            'Routing all callers through a dedicated domain service enforces authorization, invariants, and audit logging in one place while keeping controllers thin and persistence swappable.',
        },
        isActionable: true,
        detectedAt: now,
      });
    });
  }

  if (isRuleEnabled('god-module')) {
    godFiles.slice(0, 2).forEach((gf, idx) => {
      const metric = gf.lines ? `${gf.lines} lines` : `${Math.round((gf.bytes || 0) / 1024)} KB`;
      findings.push({
        id: `arch-god-${input.prNumber}-${idx}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'medium',
        category: 'architecture',
        title: `Oversized module / God file (${metric})`,
        description: `${gf.path} (${metric}) likely combines multiple responsibilities in a single file.`,
        whyItMatters:
          'Large modules accumulate unrelated state and side effects, slowing code reviews, increasing merge conflicts, and hurting test isolation.',
        impact: 'High change-coupling hotspot where small edits carry unintended blast radius.',
        evidence: `${gf.path} (${metric})`,
        verificationStep: 'Split cohesive domain responsibilities into focused modules under 300-400 lines.',
        remediationEffort: 'refactor',
        priorityOrder: 4,
        filePath: gf.path,
        lineNumber: 1,
        source: 'repo_architecture',
        confidence: 0.88,
        status: 'open',
        suggestedFixBefore: `// ${gf.path} (${metric}) combines routing, validation, domain rules, and persistence in one file.`,
        suggestedFixAfter:
          `// Split ${gf.path} by cohesive responsibility:\n// - routes/handlers (HTTP validation)\n// - services/domain (business rules)\n// - repositories/db (persistence queries)`,
        codeComparison: {
          oldCodeBenefits: [
            'All related and unrelated logic lives in one place with zero cross-file navigation.',
          ],
          oldCodeDemerits: [
            'Slows code review comprehension, increases Git merge conflicts, and hides side effects.',
            'Makes isolated unit testing difficult due to tangled shared module state.',
          ],
          newCodeBenefits: [
            'Each smaller module has a single reason to change and clearer ownership boundaries.',
          ],
          newCodeDemerits: [
            'Requires splitting imports and updating callers across multiple focused files.',
          ],
          oldCodeScenario:
            `Three developers shipping features in the same sprint all modify ${gf.path} (${metric}), causing complex Git merge conflicts and accidentally breaking an unrelated workflow that shared file-scoped state.`,
          newCodeScenario:
            `Splitting ${gf.path} into focused route, domain-service, and repository modules scopes state tightly, eliminates cross-feature merge collisions, and keeps reviews fast and safe.`,
        },
        isActionable: true,
        detectedAt: now,
      });
    });
  }

  // Repository-level onboarding & test-pyramid gaps when full tree is visible
  if ((input.isFullBranchAudit || treePaths.length >= 10) && !hasTests) {
    findings.push({
      id: `repo-notests-${input.prNumber}`,
      prId: input.prId,
      prNumber: input.prNumber,
      repoId: input.repoId,
      repoName: input.repoName,
      severity: 'medium',
      category: 'testing',
      title: 'No automated test suite detected in repository tree',
      description:
        'Repository tree scan found no *.test.* / *.spec.* files or tests/ directory covering critical workflows.',
      whyItMatters:
        'Without automated tests covering critical paths and error boundaries, regressions reach production silently.',
      impact: 'Higher change failure rate and slower incident recovery.',
      evidence: `Scanned ${allPaths.length} repository path(s); 0 test files matched.`,
      verificationStep: 'Add unit tests covering core business rules, invalid inputs, and dependency failures.',
      remediationEffort: 'moderate',
      priorityOrder: 3,
      filePath: entryPoints[0] || normalizedSources[0]?.path || 'package.json',
      lineNumber: 1,
      source: 'repo_architecture',
      confidence: 0.86,
      status: 'open',
      suggestedFixBefore: '// No automated *.test.* or *.spec.* files covering critical execution or error paths.',
      suggestedFixAfter:
        "import assert from 'node:assert/strict';\nimport { describe, it } from 'node:test';\n\ndescribe('Core workflow', () => {\n  it('handles invalid input and downstream timeout safely', async () => {\n    // Assert behavior on both happy path and failure boundary\n  });\n});",
      codeComparison: {
        oldCodeBenefits: [
          'Zero time spent writing or maintaining test fixtures and CI test runners initially.',
        ],
        oldCodeDemerits: [
          'Regressions, edge cases, and error-path bugs reach production silently.',
          'Manual verification slows down every future refactor and release.',
        ],
        newCodeBenefits: [
          'Locks in critical behavior and error paths so refactors and upgrades are safe.',
        ],
        newCodeDemerits: [
          'Adds initial test authoring effort and CI build time to keep tests passing.',
        ],
        oldCodeScenario:
          'A seemingly minor refactor or dependency upgrade alters an edge-case calculation or error handler; with zero automated tests in the repo, the build passes and the broken logic ships straight to production users.',
        newCodeScenario:
          'Automated unit tests run on every PR via `node:test`, immediately failing CI if a change breaks core business logic, input validation, or downstream error handling.',
      },
      isActionable: true,
      detectedAt: now,
    });
  }

  if (envReadWithoutExample && isRuleEnabled('config-env')) {
    findings.push({
      id: `repo-envexample-${input.prNumber}`,
      prId: input.prId,
      prNumber: input.prNumber,
      repoId: input.repoId,
      repoName: input.repoName,
      severity: 'low',
      category: 'observability',
      title: 'Missing .env.example onboarding template',
      description:
        'Code reads process.env variables at runtime, but no .env.example template exists to document required configuration.',
      whyItMatters:
        'New engineers and deployments fail unpredictably when required environment variables are undocumented or silently undefined.',
      impact: 'Slows 15-minute developer onboarding and risks partial misconfiguration at startup.',
      evidence: 'process.env.* usage detected without .env.example in repository root.',
      verificationStep: 'Commit .env.example with placeholder keys (never real secrets) and validate env at startup.',
      remediationEffort: 'quick_win',
      priorityOrder: 6,
      filePath: '.env.example',
      lineNumber: 1,
      source: 'repo_architecture',
      confidence: 0.84,
      status: 'open',
      suggestedFixBefore: '// Code reads process.env.* directly without a checked-in .env.example contract.',
      suggestedFixAfter: 'PORT=3000\nDATABASE_URL=\nSERVICE_TIMEOUT_MS=5000',
      codeComparison: {
        oldCodeBenefits: [
          'One fewer config file to keep synced when adding experimental environment flags.',
        ],
        oldCodeDemerits: [
          'New developers cannot run the project in 15 minutes without guessing required env vars.',
          'Missing env keys can silently misbehave at runtime instead of failing fast at startup.',
        ],
        newCodeBenefits: [
          'Documents every required variable cleanly (without secrets) for fast onboarding and CI.',
        ],
        newCodeDemerits: [
          'Engineers must remember to append new required env var names to .env.example.',
        ],
        oldCodeScenario:
          'A new engineer or staging deployment boots the service without knowing a required `process.env.*` key exists; the app starts up with `undefined` config and fails mid-request when that code path is first hit.',
        newCodeScenario:
          'A checked-in `.env.example` documents every required variable name and default value upfront, enabling 15-minute local onboarding and predictable deployment configuration.',
      },
      isActionable: true,
      detectedAt: now,
    });
  }

  let overallGrade = 'healthy';
  if (circularDependencies.length > 0 || layerViolations.length >= 2 || godFiles.length >= 3) {
    overallGrade = 'at_risk';
  } else if (layerViolations.length > 0 || godFiles.length > 0 || (treePaths.length >= 10 && !hasTests)) {
    overallGrade = 'attention';
  }

  const customPolicyEval = evaluateCustomRepoRules({
    config: trayistatsConfig,
    prId: input.prId,
    prNumber: input.prNumber,
    repoId: input.repoId,
    repoName: input.repoName,
    files: normalizedSources,
  });
  if (customPolicyEval.findings.length > 0) {
    findings.push(...customPolicyEval.findings);
  }

  const intelligenceProfile = buildRepoIntelligenceProfile({
    sourceFiles: normalizedSources,
    aliases: pathAliases,
    aliasResolvedImportsCount,
    trayistatsConfig,
    touchedPaths: targetBlastFiles,
  });

  const stackProfile = detectStackProfile(allPaths, input.packageJsonRaw);

  const report = {
    overallGrade,
    stackProfile,
    folderPattern,
    totalFilesScanned: allPaths.length,
    entryPoints,
    hasReadme,
    hasEnvExample,
    hasTests,
    hasCiCd,
    hasDockerOrInfra,
    detectedLayers: Array.from(detectedLayersSet),
    godFiles,
    circularDependencies,
    layerViolations: layerViolations.slice(0, 6),
    blastRadius,
    techDebtMarkersCount,
    intelligenceProfile,
    analyzedAt: now,
  };

  const promptSummary = [
    `Stack: ${stackProfile} | Folder Pattern: ${folderPattern} | Files Indexed: ${allPaths.length}`,
    `Entrypoints: ${entryPoints.length ? entryPoints.join(', ') : 'not detected'}`,
    `Readiness: README=${hasReadme}, EnvTemplate=${hasEnvExample}, Tests=${hasTests}, CI=${hasCiCd}, Infra=${hasDockerOrInfra}`,
    circularDependencies.length > 0
      ? `Circular Dependencies: ${circularDependencies.map((c) => c.join(' -> ')).join(' | ')}`
      : 'Circular Dependencies: none detected in loaded files',
    layerViolations.length > 0
      ? `Layer Violations: ${layerViolations.map((v) => `${v.from} -> ${v.to}`).join(', ')}`
      : '',
    blastRadius.length > 0
      ? `Cross-File Blast Radius: ${blastRadius.map((b) => `${b.file} (imported by ${b.dependentCount}: ${b.dependents.join(', ')})`).join('; ')}`
      : '',
    intelligenceProfile.promptDigest,
  ]
    .filter(Boolean)
    .join('\n');

  const check = {
    id: 'chk-architecture',
    name: 'Repository Architecture, Aliases & Blast-Radius Scan',
    tool: 'AST Import Graph & Repo Intelligence Analyzer',
    status:
      circularDependencies.length > 0
        ? 'failed'
        : findings.length > 0
          ? 'warning'
          : 'passed',
    durationMs: Math.max(12, Date.now() - start),
    summary:
      findings.length > 0
        ? `${findings.length} structural/policy issue(s) (${circularDependencies.length} cycle(s), ${layerViolations.length} layer leak(s), ${aliasResolvedImportsCount} alias import(s) resolved)`
        : `Clean module structure across ${allPaths.length} indexed file(s) · ${aliasResolvedImportsCount} alias import(s) resolved · 0 cycles`,
    issuesCount: findings.length,
  };

  return {
    report,
    findings,
    check,
    promptSummary,
    trayistatsConfig,
    customPolicyPrompt: customPolicyEval.promptPolicyBlock,
  };
}
