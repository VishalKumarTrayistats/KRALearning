import { parse as babelParse } from '@babel/parser';
import { matchesSimplePathGlob } from './repoIntelligenceService.js';

const JS_TS_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;

function walkAst(node, visitor) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
  visitor(node);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'tokens' || key === 'comments') {
      continue;
    }
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object' && typeof (item).type === 'string') {
          walkAst(item, visitor);
        }
      }
    } else if (val && typeof val === 'object' && typeof (val).type === 'string') {
      walkAst(val, visitor);
    }
  }
}

/**
 * Extracts exact 1-based line numbers added (+) and context lines from a unified diff patch.
 */
export function parseChangedLineNumbersFromPatch(patch) {
  const addedLines = new Set();
  const hunkLines = new Set();
  if (!patch) return { addedLines, hunkLines, isUnifiedDiff: false };

  const lines = patch.replace(/\r\n/g, '\n').split('\n');
  let isUnifiedDiff = false;
  let newLine = 0;

  for (const line of lines) {
    const hunkMatch = /^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line);
    if (hunkMatch) {
      isUnifiedDiff = true;
      newLine = Number(hunkMatch[1]) - 1;
      continue;
    }
    if (/^(diff --git |index |--- |\+\+\+ )/.test(line)) {
      isUnifiedDiff = true;
      continue;
    }
    if (!isUnifiedDiff) continue;
    if (line.startsWith('-')) continue;
    newLine += 1;
    hunkLines.add(newLine);
    if (line.startsWith('+')) {
      addedLines.add(newLine);
    }
  }

  return { addedLines, hunkLines, isUnifiedDiff };
}

/**
 * Extracts full enclosing functions, methods, classes, or route handlers around changed diff lines
 * so Pass-1 and Pass-2 AI reviews see complete guard clauses, auth checks, and error handling
 * instead of truncated ±3 line diff hunks.
 */
export function extractEnclosingCodeWindows(params) {
  const maxChars = params.maxChars ?? 6_500;
  const maxWindows = params.maxWindows ?? 8;
  const fullMap = new Map();
  for (const f of params.fullSourceFiles) {
    if (f.content) fullMap.set(f.path.toLowerCase(), f.content);
  }

  const windows = [];
  const seenKeys = new Set();

  for (const cf of params.changedFiles) {
    if (windows.length >= maxWindows) break;
    const fullContent = fullMap.get(cf.path.toLowerCase());
    if (!fullContent) continue;

    const { addedLines, isUnifiedDiff } = parseChangedLineNumbersFromPatch(cf.patch);
    const targetLines = isUnifiedDiff && addedLines.size > 0
      ? Array.from(addedLines)
      : [1];

    const sourceLines = fullContent.replace(/\r\n/g, '\n').split('\n');
    const scopes = [];

    if (JS_TS_RE.test(cf.path)) {
      try {
        const isTs = /\.(ts|tsx)$/i.test(cf.path);
        const isJsx = /\.(tsx|jsx)$/i.test(cf.path);
        const ast = babelParse(fullContent, {
          sourceType: 'unambiguous',
          errorRecovery: true,
          allowReturnOutsideFunction: true,
          allowAwaitOutsideFunction: true,
          allowImportExportEverywhere: true,
          plugins: [
            ...(isTs ? (['typescript']) : []),
            ...(isJsx ? (['jsx']) : []),
            'decorators-legacy',
          ],
        });

        walkAst(ast, (node) => {
          if (!node.loc) return;
          const start = node.loc.start.line;
          const end = node.loc.end.line;
          if (end - start < 1 || end - start > 140) return;

          if (
            node.type === 'FunctionDeclaration' ||
            node.type === 'ClassMethod' ||
            node.type === 'ObjectMethod' ||
            node.type === 'ClassDeclaration'
          ) {
            const name = node.id?.name || node.key?.name || node.type;
            scopes.push({ name, start, end });
          } else if (node.type === 'VariableDeclarator') {
            const init = node.init;
            if (init && (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')) {
              const name = node.id?.name || 'arrowFn';
              scopes.push({ name, start, end });
            }
          }
        });
      } catch {
        // Fallback to brace/indent heuristic below
      }
    }

    // Fallback scope finder for Python, Go, Java, C#, or unparseable TS fragments
    if (scopes.length === 0) {
      const declRe =
        /^\s*(?:export\s+)?(?:async\s+)?(?:function\s+([A-Za-z_]\w*)|def\s+([A-Za-z_]\w*)|func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)|(?:public|private|protected)\s+(?:static\s+)?(?:async\s+)?[\w<>[\]]+\s+([A-Za-z_]\w*)\s*\()/;
      for (let idx = 0; idx < sourceLines.length; idx += 1) {
        const m = declRe.exec(sourceLines[idx]);
        if (m) {
          const name = m[1] || m[2] || m[3] || m[4] || 'block';
          const start = idx + 1;
          const end = Math.min(sourceLines.length, start + 45);
          scopes.push({ name, start, end });
        }
      }
    }

    for (const line of targetLines) {
      if (windows.length >= maxWindows) break;
      // Pick the tightest enclosing scope containing `line`
      const enclosing = scopes
        .filter((s) => line >= s.start && line <= s.end)
        .sort((a, b) => a.end - a.start - (b.end - b.start))[0];

      const startLine = enclosing ? enclosing.start : Math.max(1, line - 14);
      const endLine = enclosing
        ? Math.min(enclosing.end, enclosing.start + 90)
        : Math.min(sourceLines.length, line + 14);
      const symbolName = enclosing ? enclosing.name : `lines_${startLine}_${endLine}`;
      const key = `${cf.path}:${startLine}-${endLine}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const snippet = sourceLines
        .slice(startLine - 1, endLine)
        .map((text, idx) => `${startLine + idx} | ${text}`)
        .join('\n');

      windows.push({
        filePath: cf.path,
        symbolName,
        startLine,
        endLine,
        code: snippet,
      });
    }
  }

  let usedChars = 0;
  const formatted = [];
  for (const w of windows) {
    const block = `### Enclosing Context: ${w.filePath} :: ${w.symbolName} (L${w.startLine}–L${w.endLine})\n${w.code}`;
    if (usedChars + block.length > maxChars) break;
    usedChars += block.length;
    formatted.push(block);
  }

  const promptBlock =
    formatted.length > 0
      ? [
          'FULL ENCLOSING FUNCTION/CLASS CONTEXT AROUND MODIFIED DIFF LINES (use this to verify existing auth guards, early returns, error handling, and prevent false positives):',
          ...formatted,
        ].join('\n\n')
      : '';

  return { windows, promptBlock };
}

/**
 * Classifies PR risk tier, identifies protected paths, filters `.trayistats.yml` ignorePaths,
 * and generates domain-specific specialist review rubrics tailored to the touched files.
 */
export function classifyPullRequestRiskAndSpecialists(params) {
  const ignoreGlobs = params.trayistatsConfig?.ignorePaths || [];
  const protectedGlobs = params.trayistatsConfig?.protectedPaths || [];

  const activeFiles = [];
  let ignoredFilesSkipped = 0;

  for (const f of params.files) {
    const isIgnored =
      ignoreGlobs.some((g) => matchesSimplePathGlob(f.path, g)) ||
      /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|.*\.snap|.*\.min\.js)$/i.test(
        f.path,
      );
    if (isIgnored) {
      ignoredFilesSkipped += 1;
    } else {
      activeFiles.push(f);
    }
  }

  const protectedPathsHit = activeFiles
    .map((f) => f.path)
    .filter((p) => protectedGlobs.some((g) => matchesSimplePathGlob(p, g)));

  const domains = new Set();
  const rubrics = [];

  const hasMigration = activeFiles.some(
    (f) =>
      /\.(sql|prisma)$/i.test(f.path) ||
      /(^|\/)(migrations?|schema|drizzle)(\/|\.)/i.test(f.path),
  );
  const hasAuthOrPayment = activeFiles.some((f) =>
    /(auth|login|session|jwt|oauth|rbac|permission|payment|billing|invoice|checkout|stripe|webhook)/i.test(
      `${f.path} ${params.prTitle || ''}`,
    ),
  );
  const hasApiOrBackend = activeFiles.some((f) =>
    /(routes?|controllers?|handlers?|api|server|dao|repositories?|services?)/i.test(f.path),
  );
  const hasFrontend = activeFiles.some((f) =>
    /\.(tsx|jsx|vue|svelte)$/i.test(f.path) || /(components?|pages?|hooks?|views?)/i.test(f.path),
  );
  const hasWorker = activeFiles.some((f) =>
    /(worker|queue|consumer|cron|scheduler|job|rabbitmq|kafka)/i.test(f.path),
  );

  if (hasAuthOrPayment) {
    domains.add('Security & Auth Specialist');
    rubrics.push(
      '- [SECURITY & AUTH SPECIALIST]: Verify authentication/RBAC middleware on every route, tenant/owner isolation on queries, webhook signature verification, idempotency keys, and zero secret/password leakage.',
    );
  }
  if (hasMigration) {
    domains.add('DB Migration & Schema Specialist');
    rubrics.push(
      '- [DB MIGRATION SPECIALIST]: Verify zero-downtime migration safety (no destructive DROP COLUMN/TABLE without expand-contract, no NOT NULL without DEFAULT, CONCURRENTLY on large indexes, indexes on new FK/WHERE columns).',
    );
  }
  if (hasApiOrBackend) {
    domains.add('API Contract & Reliability Specialist');
    rubrics.push(
      '- [API & RELIABILITY SPECIALIST]: Verify backward compatibility of routes/DTOs, parameterized SQL queries, outbound HTTP/DB timeouts, structured 4xx/5xx error handling, and N+1 query avoidance.',
    );
  }
  if (hasWorker) {
    domains.add('Concurrency & Queue Specialist');
    rubrics.push(
      '- [CONCURRENCY & QUEUE SPECIALIST]: Verify consumer prefetch/concurrency bounds, dead-letter queue routing (no infinite nack requeue), idempotent retries, and graceful shutdown.',
    );
  }
  if (hasFrontend) {
    domains.add('Frontend State & XSS Specialist');
    rubrics.push(
      '- [FRONTEND SPECIALIST]: Verify React useEffect cleanup/race-condition cancellation, stale closures, O(n²) render loops, and zero raw HTML/script injection sinks.',
    );
  }
  if (domains.size === 0) {
    domains.add('General Engineering Correctness');
  }

  let prType = 'general';
  if (hasAuthOrPayment) prType = 'security_auth';
  else if (hasMigration) prType = 'db_migration';
  else if (hasWorker) prType = 'worker_queue';
  else if (hasApiOrBackend) prType = 'api_contract';
  else if (hasFrontend) prType = 'frontend_ui';

  let riskTier = 'low';
  if (protectedPathsHit.length > 0 || (hasAuthOrPayment && hasMigration)) {
    riskTier = 'critical';
  } else if (hasAuthOrPayment || hasMigration || activeFiles.length >= 12) {
    riskTier = 'high';
  } else if (hasApiOrBackend || hasWorker || activeFiles.length >= 4) {
    riskTier = 'medium';
  }

  const specialistRubricPrompt =
    rubrics.length > 0
      ? [
          `PR RISK CLASSIFICATION: ${prType.toUpperCase()} · Risk Tier: ${riskTier.toUpperCase()}${
            protectedPathsHit.length > 0
              ? ` · PROTECTED PATHS TOUCHED: ${protectedPathsHit.join(', ')}`
              : ''
          }`,
          'SPECIALIST DOMAIN CHECKLISTS ACTIVE FOR THIS PR:',
          ...rubrics,
        ].join('\n')
      : '';

  return {
    classification: {
      prType,
      riskTier,
      specialistDomains: Array.from(domains),
      protectedPathsHit,
      enclosingWindowsCount: params.enclosingWindowsCount ?? 0,
      ignoredFilesSkipped,
    },
    activeFiles: activeFiles.length > 0 ? activeFiles : params.files,
    specialistRubricPrompt,
  };
}

/**
 * Separates findings into `introduced_in_pr` (on an added `+` line), `modified_context`
 * (within an edited diff hunk), or `pre_existing` (outside the PR's diff lines) so developers
 * are never unfairly blamed for legacy code debt.
 */
export function tagFindingOriginScope(
  findings,
  files,
) {
  const fileLineInfo = new Map();

  for (const f of files) {
    fileLineInfo.set(f.path.toLowerCase(), parseChangedLineNumbersFromPatch(f.patch));
  }

  return findings.map((finding) => {
    if (finding.changeOrigin) return finding;
    const info = fileLineInfo.get((finding.filePath || '').toLowerCase());
    if (!info || !info.isUnifiedDiff) {
      // Full-file paste or branch audit without diff hunks: treat as introduced/active scope
      return { ...finding, changeOrigin: 'introduced_in_pr' };
    }

    const line = finding.lineNumber || 1;
    if (
      info.addedLines.has(line) ||
      info.addedLines.has(line - 1) ||
      info.addedLines.has(line + 1)
    ) {
      return { ...finding, changeOrigin: 'introduced_in_pr' };
    }
    if (info.hunkLines.has(line)) {
      return { ...finding, changeOrigin: 'modified_context' };
    }
    return { ...finding, changeOrigin: 'pre_existing' };
  });
}

function normalizeFindingMatchKey(filePath, title) {
  const cleanFile = (filePath || '').trim().toLowerCase();
  const cleanTitle = (title || '')
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 6)
    .join(' ');
  return `${cleanFile}::${cleanTitle}`;
}

/**
 * Reconciles a new commit's findings against the repository's prior Memory Capsule findings
 * and dismissed false-positive decisions:
 * - Marks prior open findings on modified files that no longer trigger as `VerifiedFixedFinding`
 * - Suppresses previously dismissed (`rejected_false_positive`) findings
 * - Computes incremental delta counts (`newlyIntroducedCount`, `preExistingCount`, `verifiedFixedCount`)
 */
export function reconcileIncrementalPrReview(params) {
  const {
    previousCapsule,
    previousHeadSha,
    currentHeadSha,
    touchedFiles,
    currentFindings,
    decisions = [],
  } = params;

  const rejectedKeys = new Set();
  for (const d of decisions) {
    if (d.status === 'rejected_false_positive') {
      rejectedKeys.add(normalizeFindingMatchKey(d.filePath, d.title));
    }
  }

  let suppressedDismissedCount = 0;
  const activeFindings = [];
  const activeKeySet = new Set();

  for (const f of currentFindings) {
    const key = normalizeFindingMatchKey(f.filePath, f.title);
    if (rejectedKeys.has(key)) {
      suppressedDismissedCount += 1;
      continue;
    }
    activeKeySet.add(key);
    activeFindings.push(f);
  }

  const touchedSet = new Set(touchedFiles.map((f) => f.path.toLowerCase()));
  const verifiedFixedFindings = [];
  const seenFixed = new Set();

  if (previousCapsule?.fileLedger) {
    for (const entry of Object.values(previousCapsule.fileLedger)) {
      const priorList = entry.cachedFindings || [];
      for (const prior of priorList) {
        if (prior.status !== 'open') continue;
        const priorFileLower = (prior.filePath || '').toLowerCase();
        // Only count as verified fixed when the file was touched in this review and no longer triggers
        if (touchedSet.size > 0 && !touchedSet.has(priorFileLower)) continue;
        const key = normalizeFindingMatchKey(prior.filePath, prior.title);
        if (!activeKeySet.has(key) && !rejectedKeys.has(key) && !seenFixed.has(key)) {
          seenFixed.add(key);
          verifiedFixedFindings.push({
            id: `vfix-${prior.id}`,
            title: prior.title,
            filePath: prior.filePath,
            lineNumber: prior.lineNumber,
            severity: prior.severity,
            category: prior.category,
            resolvedInSha: currentHeadSha,
          });
        }
      }
    }
  }

  const newlyIntroducedCount = activeFindings.filter(
    (f) => f.changeOrigin !== 'pre_existing',
  ).length;
  const preExistingCount = activeFindings.filter(
    (f) => f.changeOrigin === 'pre_existing',
  ).length;

  return {
    findings: activeFindings,
    verifiedFixedFindings: verifiedFixedFindings.slice(0, 12),
    incrementalSummary: {
      previousHeadSha,
      currentHeadSha,
      verifiedFixedCount: verifiedFixedFindings.length,
      newlyIntroducedCount,
      preExistingCount,
      suppressedDismissedCount,
    },
  };
}
