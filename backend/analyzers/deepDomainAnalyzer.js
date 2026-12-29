

function parseDiffOrSourceLines(contentOrPatch) {
  const raw = (contentOrPatch || '').replace(/\r\n/g, '\n').split('\n');
  const isUnifiedDiff = raw.some(
    (l) => /^@@\s+-\d+(?:,\d+)?\s+\+\d+/.test(l) || /^diff --git /.test(l),
  );

  if (!isUnifiedDiff) {
    return {
      isUnifiedDiff: false,
      lines: raw.map((text, idx) => ({
        lineNumber: idx + 1,
        kind: 'added',
        text,
      })),
    };
  }

  const out = [];
  let newLine = 0;
  let oldLine = 0;

  for (const line of raw) {
    const hunk = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]) - 1;
      newLine = Number(hunk[2]) - 1;
      continue;
    }
    if (/^(diff --git |index |--- |\+\+\+ )/.test(line)) continue;

    if (line.startsWith('+')) {
      newLine += 1;
      out.push({ lineNumber: Math.max(1, newLine), kind: 'added', text: line.slice(1) });
    } else if (line.startsWith('-')) {
      oldLine += 1;
      out.push({ lineNumber: Math.max(1, oldLine), kind: 'removed', text: line.slice(1) });
    } else {
      oldLine += 1;
      newLine += 1;
      out.push({
        lineNumber: Math.max(1, newLine),
        kind: 'context',
        text: line.startsWith(' ') ? line.slice(1) : line,
      });
    }
  }

  return { lines: out, isUnifiedDiff: true };
}

function buildFinding(params) {
  return {
    id: params.id,
    prId: params.input.prId,
    prNumber: params.input.prNumber,
    repoId: params.input.repoId,
    repoName: params.input.repoName,
    severity: params.severity,
    category: params.category,
    title: params.title,
    description: params.description,
    whyItMatters: params.whyItMatters,
    evidence: params.evidence.slice(0, 260),
    verificationStep: params.verificationStep,
    remediationEffort: params.severity === 'critical' ? 'moderate' : 'quick_win',
    filePath: params.filePath,
    lineNumber: Math.max(1, params.lineNumber),
    source: 'static_analysis',
    ruleOrigin: params.ruleOrigin,
    changeOrigin: 'introduced_in_pr',
    confidence: params.confidence ?? 0.93,
    status: 'open',
    suggestedFixBefore: params.suggestedFixBefore,
    suggestedFixAfter: params.suggestedFixAfter,
    isActionable: true,
    detectedAt: new Date().toISOString(),
  };
}

/**
 * 1. Deterministic Database Migration & Schema Safety Auditor
 * Catches production table locks, destructive schema drops, NOT NULL without DEFAULT,
 * and unbounded UPDATE/DELETE statements in SQL, Prisma, and Drizzle migrations.
 */
export function analyzeDatabaseMigrations(input) {
  const findings = [];

  for (const file of input.files) {
    const isMigrationFile =
      /\.(sql|prisma)$/i.test(file.path) ||
      /(^|\/)(migrations?|schema|drizzle)(\/|\.)/i.test(file.path);
    if (!isMigrationFile) continue;

    const { lines } = parseDiffOrSourceLines(file.contentOrPatch);
    const addedLines = lines.filter((l) => l.kind === 'added');

    for (const line of addedLines) {
      const trimmed = line.text.trim();
      if (!trimmed || trimmed.startsWith('--') || trimmed.startsWith('//')) continue;

      if (/\b(?:DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE\s+TABLE)\b/i.test(trimmed)) {
        findings.push(
          buildFinding({
            id: `db-drop-${input.prNumber}-${findings.length + 1}`,
            input,
            filePath: file.path,
            lineNumber: line.lineNumber,
            severity: 'critical',
            category: 'reliability',
            ruleOrigin: 'db_migration',
            title: 'Destructive schema drop breaks zero-downtime rollout',
            description:
              'Migration drops a table or column directly. Running application instances deployed before this migration will immediately throw SQL errors when reading/writing the removed object.',
            whyItMatters:
              'Destructive drops cannot be safely rolled back without data loss and break rolling deployments.',
            evidence: trimmed,
            verificationStep:
              'Use an expand-and-contract two-step deploy: stop reading/writing the column in app code first, then drop in a follow-up migration.',
            suggestedFixBefore: trimmed,
            suggestedFixAfter:
              '-- Step 1: Deprecate column in app code and deploy first.\n-- Step 2 (next release): Drop column after zero active references are confirmed.',
            confidence: 0.96,
          }),
        );
      }

      if (
        /\bALTER\s+TABLE\b/i.test(trimmed) &&
        /\bADD\s+(?:COLUMN\s+)?/i.test(trimmed) &&
        /\bNOT\s+NULL\b/i.test(trimmed) &&
        !/\bDEFAULT\b/i.test(trimmed)
      ) {
        findings.push(
          buildFinding({
            id: `db-notnull-${input.prNumber}-${findings.length + 1}`,
            input,
            filePath: file.path,
            lineNumber: line.lineNumber,
            severity: 'high',
            category: 'reliability',
            ruleOrigin: 'db_migration',
            title: 'ALTER TABLE ADD NOT NULL column without DEFAULT',
            description:
              'Adding a non-nullable column without a DEFAULT value fails immediately on non-empty tables and acquires an ACCESS EXCLUSIVE table lock.',
            whyItMatters:
              'Fails production migrations on populated tables and blocks concurrent reads/writes.',
            evidence: trimmed,
            verificationStep:
              'Add the column as nullable (or with a safe DEFAULT), backfill existing rows in batches, then apply NOT NULL.',
            suggestedFixBefore: trimmed,
            suggestedFixAfter: trimmed.replace(/\bNOT\s+NULL\b/i, "NOT NULL DEFAULT ''"),
            confidence: 0.95,
          }),
        );
      }

      if (
        /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(trimmed) &&
        !/\bCONCURRENTLY\b/i.test(trimmed) &&
        /\.sql$/i.test(file.path)
      ) {
        findings.push(
          buildFinding({
            id: `db-index-lock-${input.prNumber}-${findings.length + 1}`,
            input,
            filePath: file.path,
            lineNumber: line.lineNumber,
            severity: 'medium',
            category: 'scalability',
            ruleOrigin: 'db_migration',
            title: 'CREATE INDEX without CONCURRENTLY locks table writes',
            description:
              'Standard CREATE INDEX blocks INSERT, UPDATE, and DELETE operations on the target table until index construction completes.',
            whyItMatters:
              'On large production tables, blocking index builds cause request timeouts and cascading 503 errors.',
            evidence: trimmed,
            verificationStep:
              'Use CREATE INDEX CONCURRENTLY (outside a transaction block) so writes stay unblocked during build.',
            suggestedFixBefore: trimmed,
            suggestedFixAfter: trimmed.replace(/\bCREATE\s+(UNIQUE\s+)?INDEX\b/i, 'CREATE $1INDEX CONCURRENTLY'),
            confidence: 0.9,
          }),
        );
      }

      if (
        /^\s*(?:DELETE\s+FROM|UPDATE)\s+[`"[\w.]+/i.test(trimmed) &&
        !/\bWHERE\b/i.test(trimmed) &&
        trimmed.endsWith(';')
      ) {
        findings.push(
          buildFinding({
            id: `db-unbounded-dml-${input.prNumber}-${findings.length + 1}`,
            input,
            filePath: file.path,
            lineNumber: line.lineNumber,
            severity: 'critical',
            category: 'correctness',
            ruleOrigin: 'db_migration',
            title: 'Unbounded UPDATE/DELETE statement without WHERE clause',
            description:
              'Migration executes a table-wide UPDATE or DELETE with no WHERE predicate, mutating or erasing every row in the table.',
            whyItMatters:
              'Unbounded DML causes irreversible data corruption and massive WAL/lock amplification.',
            evidence: trimmed,
            verificationStep:
              'Add an explicit WHERE filter (and batch large backfills) before executing against production.',
            suggestedFixBefore: trimmed,
            suggestedFixAfter: `${trimmed.slice(0, -1)} WHERE /* explicit scoped predicate */;`,
            confidence: 0.96,
          }),
        );
      }
    }
  }

  return findings.slice(0, 8);
}

/**
 * 2. API & Exported TypeScript Contract Breaking-Change Detector
 * Inspects unified diff deletions vs additions to catch removed HTTP endpoints,
 * removed exported functions/interfaces, and newly required parameters on public APIs.
 */
export function analyzeApiBreakingChanges(input) {
  const findings = [];
  const breakingChangeSummaries = [];

  const routeSigRe = /\b(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/i;
  const exportFnRe =
    /^\s*export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/;
  const exportTypeRe =
    /^\s*export\s+(?:interface|type|class)\s+([A-Za-z_]\w*)\b/;

  for (const file of input.files) {
    const { lines, isUnifiedDiff } = parseDiffOrSourceLines(file.contentOrPatch);
    if (!isUnifiedDiff) continue;

    const removedLines = lines.filter((l) => l.kind === 'removed');
    const addedLines = lines.filter((l) => l.kind === 'added');

    // A) Removed HTTP route endpoints
    const addedRoutes = new Set();
    for (const a of addedLines) {
      const m = routeSigRe.exec(a.text);
      if (m) addedRoutes.add(`${m[1].toUpperCase()} ${m[2]}`);
    }
    for (const r of removedLines) {
      const m = routeSigRe.exec(r.text);
      if (!m) continue;
      const routeSig = `${m[1].toUpperCase()} ${m[2]}`;
      if (!addedRoutes.has(routeSig)) {
        const summary = `Removed HTTP endpoint ${routeSig} in ${file.path}`;
        breakingChangeSummaries.push(summary);
        findings.push(
          buildFinding({
            id: `api-route-removed-${input.prNumber}-${findings.length + 1}`,
            input,
            filePath: file.path,
            lineNumber: r.lineNumber,
            severity: 'high',
            category: 'architecture',
            ruleOrigin: 'api_contract',
            title: `Breaking API change: removed endpoint ${routeSig}`,
            description: `Route ${routeSig} was removed without a matching replacement in ${file.path}. Existing frontend clients, mobile apps, or external webhooks calling this path will receive HTTP 404.`,
            whyItMatters:
              'Removing live HTTP routes without versioning or deprecation breaks active consumers immediately on deploy.',
            evidence: r.text.trim(),
            verificationStep:
              'Confirm zero active traffic hits this route, or keep a deprecated alias returning 301/410 during transition.',
            suggestedFixBefore: `// Removed: ${r.text.trim()}`,
            suggestedFixAfter: `// Keep backward-compatible alias or versioned route before sunsetting ${routeSig}`,
            confidence: 0.92,
          }),
        );
      }
    }

    // B) Exported function removed or gained new required parameter
    const addedFnMap = new Map();
    for (const a of addedLines) {
      const m = exportFnRe.exec(a.text);
      if (m) addedFnMap.set(m[1], { paramsRaw: m[2].trim(), lineNumber: a.lineNumber, text: a.text.trim() });
    }

    const countRequiredParams = (paramsRaw) => {
      if (!paramsRaw.trim()) return 0;
      return paramsRaw
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p && !p.startsWith('...') && !p.includes('?:') && !p.includes('=')).length;
    };

    for (const r of removedLines) {
      const m = exportFnRe.exec(r.text);
      if (!m) continue;
      const fnName = m[1];
      const oldRequired = countRequiredParams(m[2]);
      const replacement = addedFnMap.get(fnName);

      if (!replacement) {
        const summary = `Removed exported function ${fnName}() in ${file.path}`;
        breakingChangeSummaries.push(summary);
        findings.push(
          buildFinding({
            id: `api-fn-removed-${input.prNumber}-${findings.length + 1}`,
            input,
            filePath: file.path,
            lineNumber: r.lineNumber,
            severity: 'high',
            category: 'architecture',
            ruleOrigin: 'api_contract',
            title: `Breaking contract change: exported function "${fnName}" removed`,
            description: `Exported symbol \`${fnName}\` was deleted in ${file.path}, which can break downstream callers importing it across the repository.`,
            whyItMatters:
              'Deleting exported module symbols breaks compile-time or runtime imports for downstream consumers.',
            evidence: r.text.trim(),
            verificationStep: `Search all callers of "${fnName}" across the repo or re-export a deprecated wrapper.`,
            suggestedFixBefore: r.text.trim(),
            suggestedFixAfter: `/** @deprecated */ export { newImplementation as ${fnName} };`,
            confidence: 0.89,
          }),
        );
      } else {
        const newRequired = countRequiredParams(replacement.paramsRaw);
        if (newRequired > oldRequired) {
          const summary = `Exported function ${fnName}() now requires ${newRequired} params (was ${oldRequired}) in ${file.path}`;
          breakingChangeSummaries.push(summary);
          findings.push(
            buildFinding({
              id: `api-fn-arity-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: replacement.lineNumber,
              severity: 'high',
              category: 'correctness',
              ruleOrigin: 'api_contract',
              title: `Breaking signature change: "${fnName}" added required parameter(s)`,
              description: `Exported function \`${fnName}\` increased required parameter count from ${oldRequired} to ${newRequired}. Callers passing the old arity will receive undefined arguments or fail TypeScript compilation.`,
              whyItMatters:
                'Adding mandatory arguments to exported functions breaks existing call sites unless made optional with a safe default.',
              evidence: `${r.text.trim()}  -->  ${replacement.text}`,
              verificationStep:
                'Make newly added parameters optional (`?:`) or provide a safe default value, or update all repository callers in this PR.',
              suggestedFixBefore: replacement.text,
              suggestedFixAfter: `// Make the new parameter optional or give it a default value so existing callers keep working.`,
              confidence: 0.91,
            }),
          );
        }
      }
    }

    // C) Removed exported interface / type / class
    const addedTypes = new Set();
    for (const a of addedLines) {
      const m = exportTypeRe.exec(a.text);
      if (m) addedTypes.add(m[1]);
    }
    for (const r of removedLines) {
      const m = exportTypeRe.exec(r.text);
      if (!m) continue;
      if (!addedTypes.has(m[1])) {
        const summary = `Removed exported type/class ${m[1]} in ${file.path}`;
        breakingChangeSummaries.push(summary);
        findings.push(
          buildFinding({
            id: `api-type-removed-${input.prNumber}-${findings.length + 1}`,
            input,
            filePath: file.path,
            lineNumber: r.lineNumber,
            severity: 'medium',
            category: 'architecture',
            ruleOrigin: 'api_contract',
            title: `Exported contract "${m[1]}" removed`,
            description: `Exported type/class \`${m[1]}\` was removed from ${file.path}. Downstream modules referencing this contract will fail type-checking.`,
            whyItMatters: 'Removing shared contracts breaks dependent modules and public SDK consumers.',
            evidence: r.text.trim(),
            verificationStep: `Verify no imports of "${m[1]}" remain across the workspace or export a backward-compatible type alias.`,
            suggestedFixBefore: r.text.trim(),
            suggestedFixAfter: `export type ${m[1]} = ReplacementType; // backward-compatible alias`,
            confidence: 0.87,
          }),
        );
      }
    }
  }

  return {
    findings: findings.slice(0, 8),
    breakingChangeSummaries: breakingChangeSummaries.slice(0, 8),
  };
}

/**
 * 3. Polyglot Deterministic Structural Analyzer (Python, Go, Java, C#)
 * Extends zero-token precision rules beyond JS/TS Babel to polyglot backend repositories.
 */
export function analyzePolyglotSources(input) {
  const findings = [];

  for (const file of input.files) {
    const lower = file.path.toLowerCase();
    const isPy = lower.endsWith('.py');
    const isGo = lower.endsWith('.go');
    const isJava = lower.endsWith('.java');
    const isCs = lower.endsWith('.cs');
    if (!isPy && !isGo && !isJava && !isCs) continue;

    const { lines } = parseDiffOrSourceLines(file.contentOrPatch);
    const addedLines = lines.filter((l) => l.kind === 'added');
    let insideGoForLoop = false;

    for (const line of addedLines) {
      const trimmed = line.text.trim();
      if (!trimmed) continue;

      if (isPy) {
        if (trimmed.startsWith('#')) continue;

        if (/\b(?:execute|executemany)\s*\(\s*(?:f["']|["'][^"']*["']\s*(?:%|\+|\.format\())/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `py-sqli-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'critical',
              category: 'security',
              ruleOrigin: 'polyglot_ast',
              title: 'Python SQL injection via string formatting in cursor.execute()',
              description:
                'Interpolating variables via f-strings, %, +, or .format() into SQL execution allows attackers to inject arbitrary SQL statements.',
              whyItMatters: 'Enables full database exfiltration or unauthorized modification.',
              evidence: trimmed,
              verificationStep: 'Pass query parameters as a separate tuple/dict argument to cursor.execute(sql, (val,)).',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: 'cursor.execute("SELECT * FROM users WHERE id = %s", (user_id,))',
              confidence: 0.96,
            }),
          );
        }

        if (/\bsubprocess\.(?:run|Popen|call|check_output|check_call)\s*\([^)]*shell\s*=\s*True/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `py-shell-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'critical',
              category: 'security',
              ruleOrigin: 'polyglot_ast',
              title: 'Python OS command injection risk (subprocess shell=True)',
              description:
                'Invoking subprocess with shell=True passes the command through /bin/sh, enabling command injection if any argument contains untrusted input.',
              whyItMatters: 'Allows arbitrary remote command execution on the server host.',
              evidence: trimmed,
              verificationStep: 'Pass an explicit argument list (`["cmd", arg]`) with `shell=False`.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: 'subprocess.run(["cmd", safe_arg], check=True, shell=False)',
              confidence: 0.95,
            }),
          );
        }

        if (/\bpickle\.loads?\s*\(/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `py-pickle-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'critical',
              category: 'security',
              ruleOrigin: 'polyglot_ast',
              title: 'Unsafe Python pickle deserialization',
              description:
                'Deserializing data with pickle.load/loads can execute arbitrary Python code during unpickling.',
              whyItMatters: 'Untrusted payloads lead directly to remote code execution.',
              evidence: trimmed,
              verificationStep: 'Replace pickle with JSON, msgpack, or Pydantic schema validation.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: 'payload = json.loads(raw_bytes.decode("utf-8"))',
              confidence: 0.95,
            }),
          );
        }

        if (/\brequests\.(?:get|post|put|patch|delete|request)\s*\(/.test(trimmed) && !/\btimeout\s*=/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `py-timeout-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'high',
              category: 'reliability',
              ruleOrigin: 'polyglot_ast',
              title: 'Python requests call missing explicit timeout',
              description:
                'The Python requests library defaults to an infinite timeout. A stalled upstream socket will hang the worker thread indefinitely.',
              whyItMatters: 'Exhausts Gunicorn/Celery worker pools during upstream network brownouts.',
              evidence: trimmed,
              verificationStep: 'Pass an explicit connect/read timeout (e.g. `timeout=(3, 10)`).',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: trimmed.replace(/\)\s*$/, ', timeout=(3, 10))'),
              confidence: 0.92,
            }),
          );
        }

        if (/^except\s*:\s*$/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `py-bare-except-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'medium',
              category: 'reliability',
              ruleOrigin: 'polyglot_ast',
              title: 'Bare Python except: swallows KeyboardInterrupt and SystemExit',
              description:
                'A bare `except:` catches BaseException subclasses including SystemExit and KeyboardInterrupt, hiding fatal errors and preventing clean process shutdown.',
              whyItMatters: 'Masks unexpected bugs and breaks graceful container termination.',
              evidence: trimmed,
              verificationStep: 'Catch specific exception types or `except Exception as exc:` with structured logging.',
              suggestedFixBefore: 'except:',
              suggestedFixAfter: 'except Exception as exc:',
              confidence: 0.91,
            }),
          );
        }

        if (/^def\s+\w+\s*\([^)]*=\s*(?:\[\]|\{\})/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `py-mutable-default-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'medium',
              category: 'correctness',
              ruleOrigin: 'polyglot_ast',
              title: 'Python mutable default argument leaks state across calls',
              description:
                'Using a mutable list `[]` or dict `{}` as a default parameter shares the same object instance across all subsequent function calls.',
              whyItMatters: 'Causes subtle cross-request data corruption bugs in production.',
              evidence: trimmed,
              verificationStep: 'Default to `None` and initialize a fresh list/dict inside the function body.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: trimmed.replace(/=\s*(\[\]|\{\})/, '=None'),
              confidence: 0.93,
            }),
          );
        }
      }

      if (isGo) {
        if (trimmed.startsWith('//')) continue;
        if (/^for\b/.test(trimmed)) insideGoForLoop = true;
        if (trimmed === '}') insideGoForLoop = false;

        if (/\b(?:Query|Exec|QueryRow)(?:Context)?\s*\(\s*(?:ctx\s*,\s*)?fmt\.Sprintf\s*\(/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `go-sqli-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'critical',
              category: 'security',
              ruleOrigin: 'polyglot_ast',
              title: 'Go SQL injection via fmt.Sprintf inside database query',
              description:
                'Formatting SQL queries with fmt.Sprintf bypasses driver parameterization and exposes the database to SQL injection.',
              whyItMatters: 'Permits unauthorized data extraction or mutation.',
              evidence: trimmed,
              verificationStep: 'Use positional placeholders ($1 or ?) and pass parameters as arguments to QueryContext.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: 'db.QueryContext(ctx, "SELECT * FROM orders WHERE id = $1", id)',
              confidence: 0.96,
            }),
          );
        }

        if (/\bhttp\.(?:Get|Post|Head)\s*\(/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `go-http-timeout-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'high',
              category: 'reliability',
              ruleOrigin: 'polyglot_ast',
              title: 'Go http.DefaultClient has no timeout (goroutine leak risk)',
              description:
                'Package-level http.Get/http.Post uses http.DefaultClient which has a zero (infinite) timeout, leaking goroutines and sockets when peers stall.',
              whyItMatters: 'Causes memory growth and file descriptor exhaustion under upstream outages.',
              evidence: trimmed,
              verificationStep: 'Use a configured `&http.Client{Timeout: 8 * time.Second}` and `http.NewRequestWithContext`.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: 'client := &http.Client{Timeout: 8 * time.Second}\nresp, err := client.Do(req)',
              confidence: 0.92,
            }),
          );
        }

        if (insideGoForLoop && /\bdefer\s+/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `go-defer-loop-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'high',
              category: 'performance',
              ruleOrigin: 'polyglot_ast',
              title: 'Go defer inside for-loop delays resource cleanup until function exit',
              description:
                'Deferred calls inside a loop do not run at the end of each iteration; they accumulate until the enclosing function returns, exhausting file handles or DB connections.',
              whyItMatters: 'Triggers "too many open files" or connection pool exhaustion on large batches.',
              evidence: trimmed,
              verificationStep: 'Extract the loop body into a helper function or close resources explicitly at iteration end.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: '// Move resource open + defer close into a per-item helper function',
              confidence: 0.9,
            }),
          );
        }
      }

      if (isJava || isCs) {
        if (trimmed.startsWith('//')) continue;

        if (/\b(?:executeQuery|executeUpdate|SqlCommand)\s*\([^)]*\+/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `jvm-dotnet-sqli-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'critical',
              category: 'security',
              ruleOrigin: 'polyglot_ast',
              title: `${isCs ? 'C#' : 'Java'} SQL injection via string concatenation`,
              description:
                'Concatenating variables directly into SQL command text enables SQL injection attacks.',
              whyItMatters: 'Compromises database confidentiality and integrity.',
              evidence: trimmed,
              verificationStep: isCs
                ? 'Use SqlCommand with `cmd.Parameters.AddWithValue("@id", id)`.'
                : 'Use `PreparedStatement` with positional `?` parameter bindings.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: isCs
                ? 'cmd.CommandText = "SELECT * FROM Orders WHERE Id = @id"; cmd.Parameters.Add("@id", SqlDbType.Int).Value = id;'
                : 'PreparedStatement ps = conn.prepareStatement("SELECT * FROM orders WHERE id = ?"); ps.setLong(1, id);',
              confidence: 0.95,
            }),
          );
        }

        if (isCs && /\.(?:Result|Wait\(\))\b/.test(trimmed) && !/Task\.FromResult/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `cs-sync-over-async-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'high',
              category: 'reliability',
              ruleOrigin: 'polyglot_ast',
              title: 'C# sync-over-async (.Result / .Wait()) risks thread-pool starvation & deadlocks',
              description:
                'Blocking synchronously on a Task via .Result or .Wait() stalls ASP.NET thread-pool workers and deadlocks SynchronizationContext apps.',
              whyItMatters: 'Causes severe tail-latency spikes and deadlocked request threads under concurrency.',
              evidence: trimmed,
              verificationStep: 'Propagate `async`/`await` end-to-end instead of blocking on `.Result` or `.Wait()`.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: trimmed.replace(/\.(?:Result|Wait\(\))/, ' /* use await instead */'),
              confidence: 0.9,
            }),
          );
        }

        if (/\bcatch\s*\([^)]*\)\s*\{\s*\}/.test(trimmed)) {
          findings.push(
            buildFinding({
              id: `jvm-dotnet-empty-catch-${input.prNumber}-${findings.length + 1}`,
              input,
              filePath: file.path,
              lineNumber: line.lineNumber,
              severity: 'medium',
              category: 'observability',
              ruleOrigin: 'polyglot_ast',
              title: 'Empty catch block silently swallows runtime exceptions',
              description:
                'Catching and discarding an exception hides production failures and breaks incident observability.',
              whyItMatters: 'Makes outages and partial data corruption nearly impossible to diagnose.',
              evidence: trimmed,
              verificationStep: 'Log the exception with structured context or rethrow a domain error.',
              suggestedFixBefore: trimmed,
              suggestedFixAfter: 'catch (Exception ex) { logger.error("Operation failed", ex); throw; }',
              confidence: 0.91,
            }),
          );
        }
      }
    }
  }

  return findings.slice(0, 10);
}

/**
 * Runs all deep domain deterministic engines (DB migrations, API breaking changes, and polyglot AST checks).
 */
export function runDeepDomainAnalysis(input) {
  const start = Date.now();
  const dbFindings = analyzeDatabaseMigrations(input);
  const apiResult = analyzeApiBreakingChanges(input);
  const polyglotFindings = analyzePolyglotSources(input);

  const findings = [...dbFindings, ...apiResult.findings, ...polyglotFindings];
  const criticalOrHigh = findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length;

  const check = {
    id: 'chk-deep-domain',
    name: 'DB Migration, API Contract & Polyglot (Py/Go/Java/C#) Audit',
    tool: 'Deterministic Domain & Contract Engine',
    status: criticalOrHigh > 0 ? 'failed' : findings.length > 0 ? 'warning' : 'passed',
    durationMs: Math.max(8, Date.now() - start),
    summary:
      findings.length > 0
        ? `Detected ${findings.length} domain issue(s) (${dbFindings.length} DB migration, ${apiResult.findings.length} API contract, ${polyglotFindings.length} polyglot)`
        : `Zero destructive migrations, API contract breaks, or polyglot hazards across ${input.files.length} file(s)`,
    issuesCount: findings.length,
  };

  return {
    findings,
    check,
    breakingChangeSummaries: apiResult.breakingChangeSummaries,
  };
}
