import { parse as babelParse } from '@babel/parser';
import type { ReviewFinding } from '../../shared/types.ts';

export interface AstAnalysisInput {
  prId: string;
  prNumber: number;
  repoId: string;
  repoName: string;
  filePath: string;
  codeOrDiff: string;
  enabledRuleIds?: string[];
}

export interface AstFileTarget {
  filePath: string;
  sourceCode: string;
  /** Maps 1-based reconstructed source line -> actual PR/file line number */
  lineMap: Map<number, number>;
  /** Set of actual line numbers that were added in a diff (empty when analyzing full file) */
  addedLines: Set<number>;
}

interface AstNode {
  type: string;
  start?: number | null;
  end?: number | null;
  loc?: { start: { line: number; column: number }; end: { line: number; column: number } } | null;
  [key: string]: unknown;
}

const JS_TS_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;

const ASYNC_SIDE_EFFECT_METHODS = new Set([
  'save',
  'create',
  'insert',
  'insertMany',
  'update',
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'delete',
  'deleteOne',
  'deleteMany',
  'remove',
  'query',
  'execute',
  'commit',
  'rollback',
  'publish',
  'sendToQueue',
  'sendMail',
  'dispatch',
  'fetch',
  'writeFile',
  'appendFile',
  'unlink',
]);

const QUERY_SINK_METHODS = new Set(['query', 'execute', 'raw', 'exec', 'unsafe', 'batch']);

const TAINT_SOURCE_RE =
  /\b(req\.(body|query|params|headers)|request\.(body|query|params|headers)|ctx\.request\.body|searchParams\.get)\b/;

/**
 * Splits a single-file source or multi-file unified diff into parseable JS/TS targets,
 * preserving accurate line numbers for unified diff hunks (`@@ -a,b +c,d @@`).
 */
export function extractAstTargets(defaultFilePath: string, codeOrDiff: string): AstFileTarget[] {
  const rawLines = codeOrDiff.split('\n');
  const hasMultiFileHeaders = rawLines.some(
    (l) =>
      /^diff --git /.test(l) ||
      /^\+\+\+\s+b\//.test(l) ||
      /^\/\/\s*===\s*File:\s*.+\s*===$/.test(l),
  );
  const isUnifiedDiff = rawLines.some((l) => /^@@\s+-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s+@@/.test(l));

  if (!hasMultiFileHeaders && !isUnifiedDiff) {
    if (
      !JS_TS_EXT_RE.test(defaultFilePath) &&
      !/\b(function|const|let|import|export|async|class)\b/.test(codeOrDiff)
    ) {
      return [];
    }
    const lineMap = new Map<number, number>();
    for (let i = 1; i <= rawLines.length; i += 1) {
      lineMap.set(i, i);
    }
    return [
      {
        filePath: defaultFilePath,
        sourceCode: codeOrDiff,
        lineMap,
        addedLines: new Set(),
      },
    ];
  }

  const targets: AstFileTarget[] = [];
  let currentPath = defaultFilePath;
  let currentSourceLines: string[] = [];
  let currentLineMap = new Map<number, number>();
  let currentAddedLines = new Set<number>();
  let currentNewLineNo = 1;
  let inHunk = !isUnifiedDiff;

  const flush = () => {
    if (currentSourceLines.length > 0 && JS_TS_EXT_RE.test(currentPath)) {
      targets.push({
        filePath: currentPath,
        sourceCode: currentSourceLines.join('\n'),
        lineMap: currentLineMap,
        addedLines: currentAddedLines,
      });
    }
    currentSourceLines = [];
    currentLineMap = new Map();
    currentAddedLines = new Set();
    currentNewLineNo = 1;
    inHunk = !isUnifiedDiff;
  };

  for (const line of rawLines) {
    const plusHeader = line.match(/^\+\+\+\s+b\/(.+)$/);
    if (plusHeader?.[1]) {
      flush();
      currentPath = plusHeader[1].trim();
      inHunk = false;
      continue;
    }

    const customHeader = line.match(/^\/\/\s*===\s*File:\s*(.+?)\s*===$/);
    if (customHeader?.[1]) {
      flush();
      currentPath = customHeader[1].trim();
      inHunk = true;
      continue;
    }

    if (/^(diff --git |index |--- )/.test(line)) {
      continue;
    }

    const hunk = line.match(/^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/);
    if (hunk?.[1]) {
      currentNewLineNo = Number(hunk[1]);
      inHunk = true;
      continue;
    }

    if (!inHunk) continue;

    if (isUnifiedDiff) {
      if (line.startsWith('-') && !line.startsWith('---')) {
        continue;
      }
      const isAdded = line.startsWith('+') && !line.startsWith('+++');
      const stripped = isAdded || line.startsWith(' ') ? line.slice(1) : line;
      currentSourceLines.push(stripped);
      const syntheticLine = currentSourceLines.length;
      currentLineMap.set(syntheticLine, currentNewLineNo);
      if (isAdded) {
        currentAddedLines.add(currentNewLineNo);
      }
      currentNewLineNo += 1;
    } else {
      currentSourceLines.push(line);
      const syntheticLine = currentSourceLines.length;
      currentLineMap.set(syntheticLine, syntheticLine);
    }
  }

  flush();
  return targets;
}

function parseSourceToAst(filePath: string, sourceCode: string): AstNode | null {
  const isTs = /\.(ts|tsx)$/i.test(filePath) || !/\.(js|jsx|mjs|cjs)$/i.test(filePath);
  const isJsx = /\.(tsx|jsx)$/i.test(filePath) || /<[A-Z][A-Za-z0-9]*/.test(sourceCode);
  try {
    return babelParse(sourceCode, {
      sourceType: 'unambiguous',
      errorRecovery: true,
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
      allowImportExportEverywhere: true,
      allowSuperOutsideMethod: true,
      plugins: [
        ...(isTs ? (['typescript'] as const) : []),
        ...(isJsx ? (['jsx'] as const) : []),
        'decorators-legacy',
      ],
    }) as unknown as AstNode;
  } catch {
    return null;
  }
}

function sliceNodeText(source: string, node: AstNode): string {
  if (typeof node.start === 'number' && typeof node.end === 'number' && node.end >= node.start) {
    return source.slice(node.start, node.end);
  }
  return '';
}

function getActualLine(node: AstNode, lineMap: Map<number, number>): number {
  const synthetic = node.loc?.start?.line ?? 1;
  return lineMap.get(synthetic) ?? synthetic;
}

function getCalleeMethodName(callee: AstNode | undefined): string | null {
  if (!callee) return null;
  if (callee.type === 'Identifier' && typeof callee.name === 'string') {
    return callee.name;
  }
  if (callee.type === 'MemberExpression' && callee.computed !== true) {
    const prop = callee.property as AstNode | undefined;
    if (prop?.type === 'Identifier' && typeof prop.name === 'string') {
      return prop.name;
    }
  }
  return null;
}

function isFunctionNode(node: AstNode): boolean {
  return (
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'ClassMethod' ||
    node.type === 'ObjectMethod'
  );
}

function walkAst(
  node: AstNode | null | undefined,
  visitor: (node: AstNode, parent: AstNode | null, enclosingAsync: boolean) => void,
  parent: AstNode | null = null,
  enclosingAsync = false,
): void {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;

  visitor(node, parent, enclosingAsync);

  const nextAsync = isFunctionNode(node) ? Boolean(node.async) : enclosingAsync;

  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'tokens' || key === 'comments') {
      continue;
    }
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object' && typeof (item as AstNode).type === 'string') {
          walkAst(item as AstNode, visitor, node, nextAsync);
        }
      }
    } else if (val && typeof val === 'object' && typeof (val as AstNode).type === 'string') {
      walkAst(val as AstNode, visitor, node, nextAsync);
    }
  }
}

function computeCyclomaticComplexity(fnBody: AstNode): number {
  let complexity = 1;
  const walk = (n: AstNode | null | undefined) => {
    if (!n || typeof n !== 'object' || typeof n.type !== 'string') return;
    if (n !== fnBody && isFunctionNode(n)) {
      // Do not double-count nested functions into outer function complexity
      return;
    }

    if (
      n.type === 'IfStatement' ||
      n.type === 'ForStatement' ||
      n.type === 'ForInStatement' ||
      n.type === 'ForOfStatement' ||
      n.type === 'WhileStatement' ||
      n.type === 'DoWhileStatement' ||
      n.type === 'CatchClause' ||
      n.type === 'ConditionalExpression' ||
      (n.type === 'SwitchCase' && n.test != null && Array.isArray(n.consequent) && n.consequent.length > 0) ||
      (n.type === 'LogicalExpression' &&
        (n.operator === '&&' || n.operator === '||' || n.operator === '??'))
    ) {
      complexity += 1;
    }

    for (const key of Object.keys(n)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra') continue;
      const val = n[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === 'object' && typeof (item as AstNode).type === 'string') {
            walk(item as AstNode);
          }
        }
      } else if (val && typeof val === 'object' && typeof (val as AstNode).type === 'string') {
        walk(val as AstNode);
      }
    }
  };
  walk(fnBody);
  return complexity;
}

function containsTaintOrDynamicSql(
  arg: AstNode,
  taintedSqlVars: Set<string>,
  source: string,
): boolean {
  const text = sliceNodeText(source, arg);

  if (arg.type === 'TemplateLiteral') {
    const expressions = Array.isArray(arg.expressions) ? arg.expressions : [];
    if (expressions.length > 0 && /\b(SELECT|INSERT|UPDATE|DELETE|FROM|WHERE)\b/i.test(text)) {
      return true;
    }
  }

  if (arg.type === 'BinaryExpression' && arg.operator === '+') {
    if (/\b(SELECT|INSERT|UPDATE|DELETE|FROM|WHERE)\b/i.test(text)) {
      return true;
    }
  }

  if (arg.type === 'Identifier' && typeof arg.name === 'string' && taintedSqlVars.has(arg.name)) {
    return true;
  }

  if (TAINT_SOURCE_RE.test(text) && /\b(SELECT|INSERT|UPDATE|DELETE|WHERE)\b/i.test(text)) {
    return true;
  }

  return false;
}

/**
 * Scope-aware TypeScript/JavaScript AST static analyzer powered by @babel/parser.
 * Complements regex rules with zero-token, comment/string-safe checks:
 * 1. Empty or swallowed catch blocks
 * 2. Floating/unawaited async DB/network calls inside async functions
 * 3. Multi-line taint-tracked SQL injection across local bindings
 * 4. Unsafe React `useEffect(async () => ...)` and unguarded setState effect loops
 * 5. Exact function cyclomatic complexity threshold
 */
export function runTypeScriptAstAnalysis(input: AstAnalysisInput): ReviewFinding[] {
  const targets = extractAstTargets(input.filePath, input.codeOrDiff);
  if (targets.length === 0) return [];

  const enabled = input.enabledRuleIds ? new Set(input.enabledRuleIds) : null;
  const isRuleEnabled = (...ids: string[]) => !enabled || ids.some((id) => enabled.has(id));
  const now = new Date().toISOString();
  const findings: ReviewFinding[] = [];
  const seenKeys = new Set<string>();

  const pushFinding = (f: ReviewFinding) => {
    const key = `${f.filePath}:${f.lineNumber}:${f.category}:${f.title.slice(0, 32)}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    findings.push(f);
  };

  for (const target of targets) {
    const ast = parseSourceToAst(target.filePath, target.sourceCode);
    if (!ast) continue;

    const isTestFile = /(\.test\.|\.spec\.|__tests__|\/tests?\/)/i.test(target.filePath);
    const taintedSqlVars = new Set<string>();
    const taintedInputVars = new Set<string>();

    const shouldReportLine = (line: number) =>
      target.addedLines.size === 0 || target.addedLines.has(line);

    walkAst(ast, (node, parent, enclosingAsync) => {
      // Track local variable taint propagation (multi-line SQL strings or req.body/params/query)
      if (node.type === 'VariableDeclarator') {
        const idNode = node.id as AstNode | undefined;
        const initNode = node.init as AstNode | undefined;
        if (idNode?.type === 'Identifier' && typeof idNode.name === 'string' && initNode) {
          const varName = idNode.name;
          const initText = sliceNodeText(target.sourceCode, initNode);

          if (TAINT_SOURCE_RE.test(initText)) {
            taintedInputVars.add(varName);
          }

          if (initNode.type === 'TemplateLiteral') {
            const expressions = Array.isArray(initNode.expressions) ? initNode.expressions : [];
            if (
              expressions.length > 0 &&
              /\b(SELECT|INSERT|UPDATE|DELETE|FROM|WHERE)\b/i.test(initText)
            ) {
              taintedSqlVars.add(varName);
            }
          } else if (
            initNode.type === 'BinaryExpression' &&
            initNode.operator === '+' &&
            /\b(SELECT|INSERT|UPDATE|DELETE|FROM|WHERE)\b/i.test(initText)
          ) {
            taintedSqlVars.add(varName);
          } else if (
            taintedInputVars.size > 0 &&
            /\b(SELECT|INSERT|UPDATE|DELETE|WHERE)\b/i.test(initText)
          ) {
            for (const tv of taintedInputVars) {
              if (initText.includes(tv)) {
                taintedSqlVars.add(varName);
                break;
              }
            }
          }
        }
      }

      // AST-1: Empty / swallowed catch blocks
      if (
        node.type === 'CatchClause' &&
        isRuleEnabled('error-handling-swallowed-catch', 'swallowed-error')
      ) {
        const body = node.body as AstNode | undefined;
        const stmts = Array.isArray(body?.body) ? body.body : [];
        const line = getActualLine(node, target.lineMap);
        if (stmts.length === 0 && shouldReportLine(line)) {
          const snippet = sliceNodeText(target.sourceCode, node).slice(0, 220);
          pushFinding({
            id: `ast-catch-${input.prNumber}-${target.filePath}-${line}`,
            prId: input.prId,
            prNumber: input.prNumber,
            repoId: input.repoId,
            repoName: input.repoName,
            severity: 'high',
            category: 'reliability',
            title: 'Empty catch block silently swallows runtime exceptions',
            description:
              'AST analysis detected an empty catch block that discards thrown errors without logging, rethrowing, or returning a safe fallback response.',
            whyItMatters:
              'Swallowed exceptions hide outages, corrupt state transitions, and make production incidents nearly impossible to diagnose.',
            impact: 'Silent data corruption and invisible production failures without telemetry.',
            evidence: snippet.slice(0, 180),
            verificationStep:
              'Trigger the wrapped operation to throw in a unit test and assert the error is logged with context and either rethrown or mapped to an explicit error response.',
            filePath: target.filePath,
            lineNumber: line,
            source: 'static_analysis',
            confidence: 0.96,
            status: 'open',
            suggestedFixBefore: snippet,
            suggestedFixAfter:
              'catch (err) {\n  logger.error({ err }, "Operation failed");\n  throw err;\n}',
            codeComparison: {
              oldCodeBenefits: [
                'Prevents an uncaught exception from crashing the immediate call frame.',
              ],
              oldCodeDemerits: [
                'Discards the stack trace and failure reason completely, leaving zero logs or alerts.',
                'Allows execution to continue with partial or corrupted state.',
              ],
              newCodeBenefits: [
                'Records structured error telemetry for incident triage and alerting.',
                'Propagates or maps the failure explicitly so callers can retry or roll back safely.',
              ],
              newCodeDemerits: [
                'Requires callers or global error middleware to handle the rethrown exception.',
              ],
              oldCodeScenario:
                'When the database or downstream API fails in production, the empty catch block swallows the error and returns an implicit undefined result, silently corrupting user state with zero alerts.',
              newCodeScenario:
                'Structured error logging captures the stack trace and correlation context while rethrowing ensures the HTTP layer returns a 500/503 status and triggers monitoring alerts.',
            },
            remediationEffort: 'quick_win',
            isActionable: true,
            detectedAt: now,
          });
        }
      }

      // AST-2, AST-3 & AST-4: Call expressions
      if (node.type === 'CallExpression') {
        const calleeName = getCalleeMethodName(node.callee as AstNode | undefined);
        const args = Array.isArray(node.arguments) ? (node.arguments as AstNode[]) : [];
        const line = getActualLine(node, target.lineMap);

        // AST-3: Multi-line taint-aware SQL query injection
        if (
          calleeName &&
          QUERY_SINK_METHODS.has(calleeName) &&
          args.length > 0 &&
          isRuleEnabled('sec-sql-injection', 'sql-injection') &&
          !isTestFile
        ) {
          const firstArg = args[0];
          if (
            containsTaintOrDynamicSql(firstArg, taintedSqlVars, target.sourceCode) &&
            shouldReportLine(line)
          ) {
            const snippet = sliceNodeText(target.sourceCode, node).slice(0, 260);
            pushFinding({
              id: `ast-sqli-${input.prNumber}-${target.filePath}-${line}`,
              prId: input.prId,
              prNumber: input.prNumber,
              repoId: input.repoId,
              repoName: input.repoName,
              severity: 'critical',
              category: 'security',
              title: `Tainted dynamic SQL query passed to .${calleeName}()`,
              description: `AST taint analysis traced an interpolated or concatenated SQL statement into .${calleeName}() on line ${line}.`,
              whyItMatters:
                'Interpolating variables into SQL strings enables SQL injection attacks and prevents database execution-plan caching.',
              impact: 'Full database read/write compromise via crafted request parameters.',
              evidence: snippet.slice(0, 220),
              verificationStep:
                'Pass a payload containing single quotes (`1 OR 1=1`) in an integration test and confirm parameterized binding treats it strictly as data.',
              filePath: target.filePath,
              lineNumber: line,
              source: 'static_analysis',
              confidence: 0.97,
              status: 'open',
              suggestedFixBefore: snippet,
              suggestedFixAfter:
                '// Bind all dynamic values via parameterized placeholders:\nawait db.query("SELECT * FROM table WHERE id = $1", [id]);',
              codeComparison: {
                oldCodeBenefits: [
                  'Builds the SQL string in a single template expression without maintaining a separate parameter array.',
                ],
                oldCodeDemerits: [
                  'Allows untrusted input to break out of SQL literals and execute arbitrary queries or dump tables.',
                  'Forces the database to re-parse a unique query plan on every distinct parameter value.',
                ],
                newCodeBenefits: [
                  'Separates SQL syntax from user data using bound placeholders, neutralizing SQL injection completely.',
                  'Enables database prepared-statement plan reuse for lower CPU and faster p95 latency.',
                ],
                newCodeDemerits: [
                  'Dynamic identifiers like table or column names must be mapped through an explicit allowlist rather than parameters.',
                ],
                oldCodeScenario:
                  'An attacker sends `id = "1 OR 1=1; --"` in the request; the interpolated query returns every row in the table or executes unauthorized mutations.',
                newCodeScenario:
                  'The database binds `id` strictly as a typed scalar parameter (`$1`), so SQL metacharacters are treated as literal text and never alter query structure.',
              },
              remediationEffort: 'quick_win',
              isActionable: true,
              detectedAt: now,
            });
          }
        }

        // AST-2: Floating / unawaited async side-effect call inside async function
        if (
          calleeName &&
          ASYNC_SIDE_EFFECT_METHODS.has(calleeName) &&
          parent?.type === 'ExpressionStatement' &&
          enclosingAsync &&
          !isTestFile &&
          shouldReportLine(line)
        ) {
          const snippet = sliceNodeText(target.sourceCode, node).slice(0, 180);
          pushFinding({
            id: `ast-floating-promise-${input.prNumber}-${target.filePath}-${line}`,
            prId: input.prId,
            prNumber: input.prNumber,
            repoId: input.repoId,
            repoName: input.repoName,
            severity: 'high',
            category: 'reliability',
            title: `Unawaited async call to ${calleeName}() inside async function`,
            description: `AST scope analysis detected a standalone call to ${calleeName}() inside an async function without await, return, or .catch() error handling.`,
            whyItMatters:
              'Unawaited promises cause race conditions, silently drop write failures, and trigger unhandledRejection crashes in Node.js.',
            impact: 'Lost writes, out-of-order state mutations, and unhandled promise rejections.',
            evidence: snippet,
            verificationStep:
              'Mock the async call to reject in a unit test and verify the enclosing async function catches or propagates the rejection before returning.',
            filePath: target.filePath,
            lineNumber: line,
            source: 'static_analysis',
            confidence: 0.91,
            status: 'open',
            suggestedFixBefore: `${snippet};`,
            suggestedFixAfter: `await ${snippet};`,
            codeComparison: {
              oldCodeBenefits: [
                'Returns immediately without waiting for the side-effect I/O operation to complete.',
              ],
              oldCodeDemerits: [
                'If the promise rejects after the handler returns, Node.js emits an unhandledRejection or drops the write silently.',
                'Callers immediately reading the persisted entity can observe stale data due to the race window.',
              ],
              newCodeBenefits: [
                'Guarantees the async write completes (or raises a catchable error) before the handler responds.',
                'Eliminates fire-and-forget race conditions and unhandled promise rejections.',
              ],
              newCodeDemerits: [
                'Adds the I/O latency of the awaited operation to the enclosing function duration.',
              ],
              oldCodeScenario:
                'The API handler returns HTTP 200 before `save()` finishes; a transient database timeout rejects 200ms later, losing the user update while the client believes it succeeded.',
              newCodeScenario:
                'Awaiting the call ensures the database write commits before returning 200, and routes any failure cleanly into the handler try/catch block.',
            },
            remediationEffort: 'quick_win',
            isActionable: true,
            detectedAt: now,
          });
        }

        // AST-4: React useEffect(async () => ...) or missing dependency array with setState
        if (calleeName === 'useEffect' && args.length >= 1 && shouldReportLine(line)) {
          const effectCallback = args[0];
          const isAsyncCallback =
            (effectCallback.type === 'ArrowFunctionExpression' ||
              effectCallback.type === 'FunctionExpression') &&
            Boolean(effectCallback.async);
          const snippet = sliceNodeText(target.sourceCode, node).slice(0, 180);

          if (isAsyncCallback) {
            pushFinding({
              id: `ast-react-async-effect-${input.prNumber}-${target.filePath}-${line}`,
              prId: input.prId,
              prNumber: input.prNumber,
              repoId: input.repoId,
              repoName: input.repoName,
              severity: 'high',
              category: 'correctness',
              title: 'Async function passed directly to React useEffect()',
              description:
                'Passing an async callback directly to useEffect() returns a Promise instead of a cleanup function, preventing React from running teardown logic.',
              whyItMatters:
                'Causes memory leaks, stale state updates after unmount, and React runtime warnings.',
              impact: 'Broken effect cleanup, race conditions on rapid navigation, and React warnings.',
              evidence: snippet,
              verificationStep:
                'Mount and immediately unmount the component in React StrictMode and verify in-flight requests abort cleanly with zero console warnings.',
              filePath: target.filePath,
              lineNumber: line,
              source: 'static_analysis',
              confidence: 0.97,
              status: 'open',
              suggestedFixBefore: 'useEffect(async () => {\n  await loadData();\n}, []);',
              suggestedFixAfter:
                'useEffect(() => {\n  const controller = new AbortController();\n  void loadData(controller.signal);\n  return () => controller.abort();\n}, []);',
              codeComparison: {
                oldCodeBenefits: [
                  'Saves declaring an inner async helper function inside the effect body.',
                ],
                oldCodeDemerits: [
                  'Returns a Promise to React instead of a cleanup callback, triggering runtime warnings and disabling teardown.',
                  'Cannot cancel in-flight requests when dependencies change or the component unmounts.',
                ],
                newCodeBenefits: [
                  'Returns a synchronous cleanup function that aborts stale async work on unmount or dependency updates.',
                  'Prevents race conditions where slower responses overwrite newer UI state.',
                ],
                newCodeDemerits: [
                  'Requires threading an AbortSignal or cancelled flag into the async helper.',
                ],
                oldCodeScenario:
                  'A user switches tabs quickly; the uncancelled first request resolves after unmount and overwrites state or logs React destroy-is-not-a-function errors.',
                newCodeScenario:
                  'Returning `() => controller.abort()` cancels the stale request immediately on cleanup so only the active view updates React state.',
              },
              remediationEffort: 'quick_win',
              isActionable: true,
              detectedAt: now,
            });
          } else if (
            args.length === 1 &&
            /\bset[A-Z]\w*\s*\(/.test(sliceNodeText(target.sourceCode, effectCallback))
          ) {
            pushFinding({
              id: `ast-react-effect-loop-${input.prNumber}-${target.filePath}-${line}`,
              prId: input.prId,
              prNumber: input.prNumber,
              repoId: input.repoId,
              repoName: input.repoName,
              severity: 'high',
              category: 'performance',
              title: 'useEffect calls setState without a dependency array',
              description:
                'AST analysis found a useEffect() hook updating React state with no dependency array, which executes after every single render.',
              whyItMatters:
                'Triggers an infinite re-render loop that freezes the browser tab and hammers backend APIs.',
              impact: 'Infinite React render loop, frozen UI, and runaway API traffic.',
              evidence: snippet,
              verificationStep:
                'Render the component in a test and verify the effect runs only when its explicit dependencies change.',
              filePath: target.filePath,
              lineNumber: line,
              source: 'static_analysis',
              confidence: 0.93,
              status: 'open',
              suggestedFixBefore: 'useEffect(() => {\n  setState(nextValue);\n});',
              suggestedFixAfter: 'useEffect(() => {\n  setState(nextValue);\n}, [nextValue]);',
              codeComparison: {
                oldCodeBenefits: [
                  'Runs unconditionally after every render without manually maintaining a dependency list.',
                ],
                oldCodeDemerits: [
                  'Every state update triggers a re-render, which immediately re-runs the effect in an infinite loop.',
                  'Spikes CPU to 100% and can trigger React Maximum Update Depth errors.',
                ],
                newCodeBenefits: [
                  'Restricts effect execution strictly to mounts or explicit dependency changes.',
                  'Eliminates infinite render loops and redundant state updates.',
                ],
                newCodeDemerits: [
                  'Dependencies must stay accurate (enforced via eslint react-hooks/exhaustive-deps).',
                ],
                oldCodeScenario:
                  'Opening the screen triggers `setState(...)` on render 1, which schedules render 2, re-running `useEffect` indefinitely until the browser tab hangs.',
                newCodeScenario:
                  'Supplying `[nextValue]` ensures the effect runs only when `nextValue` actually changes, keeping renders bounded and responsive.',
              },
              remediationEffort: 'quick_win',
              isActionable: true,
              detectedAt: now,
            });
          }
        }
      }

      // AST-5: High cyclomatic complexity in a single function/method
      if (
        isFunctionNode(node) &&
        (node.body as AstNode | undefined)?.type === 'BlockStatement' &&
        !isTestFile &&
        isRuleEnabled('complexity-cyclomatic', 'long-function')
      ) {
        const complexity = computeCyclomaticComplexity(node.body as AstNode);
        const line = getActualLine(node, target.lineMap);
        if (complexity >= 14 && shouldReportLine(line)) {
          const idObj = node.id as AstNode | undefined;
          const keyObj = node.key as AstNode | undefined;
          const fnName =
            typeof idObj?.name === 'string'
              ? idObj.name
              : typeof keyObj?.name === 'string'
                ? keyObj.name
                : 'anonymous function';
          pushFinding({
            id: `ast-complexity-${input.prNumber}-${target.filePath}-${line}`,
            prId: input.prId,
            prNumber: input.prNumber,
            repoId: input.repoId,
            repoName: input.repoName,
            severity: complexity >= 22 ? 'high' : 'medium',
            category: 'maintainability',
            title: `High cyclomatic complexity (${complexity}) in ${fnName}`,
            description: `AST control-flow analysis measured cyclomatic complexity of ${complexity} in ${fnName} (recommended threshold <= 12).`,
            whyItMatters:
              'Functions with excessive branching are error-prone to modify, hard to unit test completely, and frequently hide edge-case regressions.',
            impact: 'Elevated regression rate and low branch test coverage.',
            evidence: `${target.filePath}:${line} -> ${fnName}() cyclomatic complexity = ${complexity}`,
            verificationStep:
              'Extract cohesive sub-handlers or lookup tables and verify each resulting function has cyclomatic complexity <= 10 with unit tests.',
            filePath: target.filePath,
            lineNumber: line,
            source: 'static_analysis',
            confidence: 0.92,
            status: 'open',
            suggestedFixBefore: `// ${fnName}() has ${complexity} branching paths`,
            suggestedFixAfter:
              '// Extract cohesive helper functions or strategy lookup maps to bring branching <= 10 per function.',
            codeComparison: {
              oldCodeBenefits: [
                'Keeps all decision branches inline inside a single function body.',
              ],
              oldCodeDemerits: [
                'Requires at least 14+ distinct test paths to achieve full branch coverage.',
                'Makes subtle interaction bugs between conditional guards easy to introduce during maintenance.',
              ],
              newCodeBenefits: [
                'Decomposes complex rules into focused, independently testable helpers or declarative dispatch maps.',
                'Lowers cognitive load and makes future feature additions localized.',
              ],
              newCodeDemerits: [
                'Adds small helper functions or strategy objects to navigate across the module.',
              ],
              oldCodeScenario:
                'A developer adds one more tier check to the 16-branch conditional chain and accidentally shadows an earlier fallback condition, causing silent billing or routing miscalculations.',
              newCodeScenario:
                'Splitting the decision table into cohesive helpers or a strategy map lets each rule be verified in isolation with clear preconditions and simple unit tests.',
            },
            remediationEffort: 'moderate',
            isActionable: true,
            detectedAt: now,
          });
        }
      }
    });
  }

  return findings;
}
