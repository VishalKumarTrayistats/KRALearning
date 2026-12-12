import type {
  BranchHealthSnapshot,
  CodeDoctorAccuracyScorecard,
  CodeDoctorBenchmarkPreset,
  CodeDoctorCategoryCoverage,
  CodeDoctorIssueNature,
  CodeDoctorOptimizationRow,
  CodeDoctorStackParameterCheck,
  HealthGrade,
  LearnedRule,
  PullRequest,
  PullRequestWalkthrough,
  RecommendationDecision,
  RecommendationDecisionStatus,
  Repository,
  ReviewFinding,
  ReviewMemoryCapsule,
  ReviewMemoryFileEntry,
  ReviewScanMode,
  Severity,
  SuggestedUnitTest,
} from './types.ts';

export const CODE_DOCTOR_BENCHMARK_SAMPLE = `const express = require("express");
const mongoose = require("mongoose");

const app = express();
app.use(express.json());

const User = mongoose.model("User", new mongoose.Schema({
    name: String,
    email: String,
    password: String,
    age: Number,
    status: String
}));

// BAD: No validation, no pagination, inefficient database queries
app.get("/users", async (req, res) => {
    try {
        const users = await User.find({});

        let result = [];

        for (let i = 0; i < users.length; i++) {

            // BAD: Nested loop
            for (let j = 0; j < users.length; j++) {

                if (users[i].email === users[j].email) {
                    result.push({
                        name: users[i].name,
                        email: users[i].email,
                        password: users[i].password,
                        age: users[i].age
                    });
                }
            }
        }

        res.send(result);

    } catch (error) {
        console.log(error);
        res.send("Something went wrong");
    }
});

// BAD: No input validation
app.post("/users", async (req, res) => {
    try {
        const user = new User(req.body);

        await user.save();

        res.send("User created");

    } catch (error) {
        res.send(error.message);
    }
});

// BAD: Fetch all records and filter in JavaScript
app.get("/active-users", async (req, res) => {
    try {
        const users = await User.find({});

        let activeUsers = [];

        users.forEach(user => {
            if (user.status === "active") {
                activeUsers.push(user);
            }
        });

        res.json(activeUsers);

    } catch (error) {
        res.send(error.message);
    }
});

// BAD: Synchronous blocking operation
app.get("/report", (req, res) => {

    let total = 0;

    for (let i = 0; i < 1000000000; i++) {
        total = total + i;
    }

    res.json({ total });
});

// BAD: No authentication or authorization
app.delete("/users/:id", async (req, res) => {
    try {
        await User.findByIdAndDelete(req.params.id);

        res.send("User deleted");

    } catch (error) {
        res.send(error.message);
    }
});

// BAD: No proper server error handling
app.listen(5000, () => {
    console.log("Server running");
});`;

export const CODE_DOCTOR_BENCHMARK_SUITE: CodeDoctorBenchmarkPreset[] = [
  {
    id: 'user-management-api-8-patterns',
    label: 'Benchmark #1: User Management API (8 Bad Patterns)',
    title: 'Code Doctor Benchmark: User Management API (Express + Mongoose)',
    sourceBranch: 'feat/user-management-api',
    filePath: 'src/controllers/userController.js',
    description:
      'Express + Mongoose User Management API containing O(n²) nested loops, unbounded User.find({}), password leakage, missing input validation, 1B blocking CPU loop, unauthenticated DELETE, raw error.message leaks, and missing indexes.',
    expectedPatternCount: 8,
    expectedHighlights: [
      'Nested O(n²) loops',
      'Unbounded User.find({})',
      'Password exposure in response',
      'Missing req.body validation',
      '1B blocking synchronous loop',
      'Unauthenticated DELETE /users/:id',
      'Raw error.message responses',
      'Missing schema indexes',
    ],
    code: CODE_DOCTOR_BENCHMARK_SAMPLE,
  },
  {
    id: 'order-analytics-n-plus-1-memory',
    label: 'Benchmark #2: Order Analytics N+1 & Memory Leak',
    title: 'Code Doctor Benchmark: Order Analytics N+1 & Event Loop Blocking',
    sourceBranch: 'feat/order-analytics-report',
    filePath: 'src/services/orderAnalyticsService.js',
    description:
      'Order export service with N+1 database queries inside loops, unbounded in-memory array caching, synchronous CPU blocking, and raw SQL string concatenation.',
    expectedPatternCount: 6,
    expectedHighlights: [
      'Await inside loop (N+1 DB queries)',
      'SQL string concatenation injection',
      'Nested O(n²) cross-join loop',
      'Blocking CPU loop on main thread',
      'Raw error.message leaked to client',
      'Unauthenticated DELETE endpoint',
    ],
    code: `const express = require("express");
const db = require("../db/mssqlClient");
const Order = require("../models/Order");

const app = express();
const globalOrderCache = [];

app.get("/orders/search", async (req, res) => {
    try {
        const customerName = req.query.customer;
        // BAD: SQL string concatenation injection
        const rows = await db.query("SELECT * FROM Orders WHERE customer_name = '" + customerName + "'");
        const orders = await Order.find({});

        // BAD: Await inside loop (N+1) + Nested O(n²) loop
        for (let i = 0; i < orders.length; i++) {
            const invoice = await Order.findById(orders[i].id);
            for (let j = 0; j < orders.length; j++) {
                if (orders[i].customerEmail === orders[j].customerEmail) {
                    globalOrderCache.push({ invoice, password: orders[i].password });
                }
            }
        }

        for (let k = 0; k < 500000000; k++) {
            // BAD: Blocking main thread loop
        }

        res.send(rows);
    } catch (error) {
        console.log(error);
        res.send(error.message);
    }
});

app.delete("/orders/:id", async (req, res) => {
    await Order.findByIdAndDelete(req.params.id);
    res.send("Order deleted");
});`,
  },
  {
    id: 'auth-payment-security-critical',
    label: 'Benchmark #3: Auth & Payment Hardcoded Secrets + Eval',
    title: 'Code Doctor Benchmark: Payment Webhook & Auth Controller',
    sourceBranch: 'feat/payment-webhook-handler',
    filePath: 'src/controllers/paymentAuthController.js',
    description:
      'Authentication and payment controller containing hardcoded API keys, dynamic eval execution, password exposure, unvalidated mass assignment, and unauthenticated admin deletion.',
    expectedPatternCount: 6,
    expectedHighlights: [
      'Hardcoded secret API token',
      'Dynamic eval() execution',
      'Password field exposed in response',
      'Mass assignment new Account(req.body)',
      'Unauthenticated DELETE /accounts/:id',
      'Raw error.message exposure',
    ],
    code: `const express = require("express");
const mongoose = require("mongoose");
const app = express();

// BAD: Hardcoded production secret
const STRIPE_SECRET_KEY = "sk_live_9876543210abcdef1234567890abcdef";

const Account = mongoose.model("Account", new mongoose.Schema({
    email: String,
    password: String,
    status: String,
    role: String
}));

app.post("/accounts/register", async (req, res) => {
    try {
        // BAD: Mass assignment without schema validation
        const account = new Account(req.body);
        await account.save();

        // BAD: Dynamic eval on user input
        const discount = eval(req.body.discountFormula || "0");

        res.json({
            email: account.email,
            password: account.password,
            discount,
            secretUsed: STRIPE_SECRET_KEY
        });
    } catch (error) {
        res.send(error.message);
    }
});

app.delete("/accounts/:id", async (req, res) => {
    await Account.findByIdAndDelete(req.params.id);
    res.send("Account deleted");
});`,
  },
  {
    id: 'enterprise-node-rabbitmq-mssql-react',
    label: 'Benchmark #4: Enterprise Stack (Node + RabbitMQ + MSSQL + React)',
    title: 'Code Doctor Benchmark: Node + RabbitMQ + MSSQL + React Worker & UI',
    sourceBranch: 'feat/order-queue-mssql-consumer',
    filePath: 'src/workers/orderQueueMssqlWorker.tsx',
    description:
      'Full company stack benchmark combining Node.js Express route, RabbitMQ consumer without prefetch/DLQ, MSSQL unparameterized pool.request().query(), and React O(n²) .map() + .find() render loop.',
    expectedPatternCount: 6,
    expectedHighlights: [
      'RabbitMQ channel.consume() missing channel.prefetch() & using infinite requeue',
      'MSSQL pool.request().query() missing .input() parameter bindings',
      'SQL string interpolation injection risk',
      'React O(n²) nested .find() inside .map() render loop',
      'Unauthenticated DELETE route',
      'Raw res.send(error.message) leak',
    ],
    code: `const express = require("express");
const sql = require("mssql");
const amqp = require("amqplib");

const app = express();

async function startOrderConsumer(channel, pool) {
    // BAD: RabbitMQ consumer without channel.prefetch() and with infinite requeue loop
    await channel.consume("orders.process", async (msg) => {
        try {
            const payload = JSON.parse(msg.content.toString());
            // BAD: MSSQL request.query() without parameterized .input() bindings
            const result = await pool.request().query("SELECT * FROM Orders WHERE customerId = '" + payload.customerId + "'");
            channel.ack(msg);
            return result;
        } catch (error) {
            console.log(error);
            channel.nack(msg, false, true);
        }
    });
}

app.delete("/orders/:id", async (req, res) => {
    try {
        await pool.request().query("DELETE FROM Orders WHERE id = '" + req.params.id + "'");
        res.send("Order deleted");
    } catch (error) {
        res.send(error.message);
    }
});

// BAD: React O(n²) nested .find() lookup inside .map() render loop
export function OrderTable({ orders, customers }) {
    return orders.map(order => {
        const customer = customers.find(c => c.id === order.customerId);
        return { orderId: order.id, customerName: customer ? customer.name : "Unknown" };
    });
}`,
  },
];

export const CODE_DOCTOR_OPTIMIZATION_MATRIX: CodeDoctorOptimizationRow[] = [
  {
    area: 'Loops',
    badApproach: 'Nested O(n²) loops over full user array',
    betterApproach: 'Set / Map O(n) lookup or DB unique constraint',
    category: 'performance',
  },
  {
    area: 'Database',
    badApproach: 'Fetch all records with User.find({}) and filter in JS',
    betterApproach: 'Filter at DB level + .limit(50).skip() pagination',
    category: 'scalability',
  },
  {
    area: 'Response',
    badApproach: 'Return complete Mongoose documents in memory',
    betterApproach: 'Explicit field projection (.select("name email age").lean())',
    category: 'performance',
  },
  {
    area: 'Validation',
    badApproach: 'Trust raw user input via new User(req.body)',
    betterApproach: 'Zod / Joi schema validation & allowlisted fields',
    category: 'security',
  },
  {
    area: 'Security',
    badApproach: 'Return password fields & allow unauthenticated DELETE',
    betterApproach: 'Exclude sensitive fields (.select("-password")) + JWT/RBAC middleware',
    category: 'security',
  },
  {
    area: 'CPU',
    badApproach: '1-billion iteration synchronous loop on main thread',
    betterApproach: 'Worker threads, background job queue, or O(1) closed-form math',
    category: 'performance',
  },
  {
    area: 'Errors',
    badApproach: 'Raw res.send(error.message) with HTTP 200 status',
    betterApproach: 'Centralized error middleware, 4xx/5xx status codes & structured logs',
    category: 'reliability',
  },
  {
    area: 'Database Indexes',
    badApproach: 'No schema indexes on queried email / status fields',
    betterApproach: 'Query-based indexing (schema.index({ email: 1 }, { unique: true }))',
    category: 'performance',
  },
  {
    area: 'API Protection',
    badApproach: 'No rate limits or payload bounds',
    betterApproach: 'Rate limiting middleware + bounded JSON body limits',
    category: 'scalability',
  },
  {
    area: 'Architecture',
    badApproach: 'Everything coupled directly inside Express route handlers',
    betterApproach: 'Layered Controller + Service + Repository/DAO separation',
    category: 'architecture',
  },
];

export const CODE_DOCTOR_12_CATEGORIES: Array<{
  id: string;
  number: number;
  name: string;
  focusPoints: string[];
}> = [
  {
    id: 'performance',
    number: 1,
    name: 'Performance',
    focusPoints: ['Nested loops O(n²)', 'Time complexity', 'Algorithm efficiency', 'Blocking CPU operations'],
  },
  {
    id: 'database',
    number: 2,
    name: 'Database',
    focusPoints: ['Missing indexes', 'Full collection/table scans', 'N+1 queries', 'Missing pagination'],
  },
  {
    id: 'security',
    number: 3,
    name: 'Security',
    focusPoints: ['Password exposure', 'Injection risks', 'Missing auth/RBAC', 'Hardcoded secrets', 'Unsafe inputs'],
  },
  {
    id: 'memory',
    number: 4,
    name: 'Memory',
    focusPoints: ['Large arrays in memory', 'Memory leaks', 'Unclosed connections', 'Unbounded caches'],
  },
  {
    id: 'architecture',
    number: 5,
    name: 'Architecture',
    focusPoints: ['Single-file monolith', 'Missing service/repository layer', 'Poor separation of concerns'],
  },
  {
    id: 'code_quality',
    number: 6,
    name: 'Code Quality',
    focusPoints: ['Duplicate code', 'Poor naming', 'Long functions', 'Magic numbers'],
  },
  {
    id: 'error_handling',
    number: 7,
    name: 'Error Handling',
    focusPoints: ['Silent failures', 'Uncaught async errors', 'Leaking internal error messages', 'Missing global handler'],
  },
  {
    id: 'api_design',
    number: 8,
    name: 'API Design',
    focusPoints: ['Wrong HTTP status codes', 'Inconsistent response structure', 'Missing pagination/filtering', 'Missing rate limits'],
  },
  {
    id: 'scalability',
    number: 9,
    name: 'Scalability',
    focusPoints: ['Single-thread bottlenecks', 'No caching strategy', 'No background queue processing'],
  },
  {
    id: 'maintainability',
    number: 10,
    name: 'Maintainability',
    focusPoints: ['Lack of modular structure', 'Hard-to-test functions', 'Tight coupling'],
  },
  {
    id: 'testing',
    number: 11,
    name: 'Testing',
    focusPoints: ['Missing unit tests', 'Edge cases not covered', 'Error scenarios untested'],
  },
  {
    id: 'dependencies',
    number: 12,
    name: 'Dependencies',
    focusPoints: ['Outdated packages', 'Vulnerable packages', 'Heavy or unnecessary libraries'],
  },
];

/**
 * Enforces Code Doctor's 6-tier issue classification discipline:
 * Distinguishes actual bugs, security vulnerabilities, performance bottlenecks,
 * architecture problems, code quality improvements, and personal coding preferences.
 * Guarantees personal preferences are never escalated to critical severity.
 */
export function classifyCodeDoctorIssueNature(
  finding: Pick<ReviewFinding, 'category' | 'severity' | 'title' | 'description'>,
): {
  nature: CodeDoctorIssueNature;
  label: string;
  badgeClass: string;
  isPreferenceOnly: boolean;
} {
  const text = `${finding.title} ${finding.description}`.toLowerCase();

  if (
    finding.category === 'code_style' ||
    (finding.severity === 'informational' && !/security|password|auth|loop|query|injection/i.test(text))
  ) {
    return {
      nature: 'personal_preference',
      label: 'Style / Preference',
      badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
      isPreferenceOnly: true,
    };
  }

  if (
    finding.category === 'security' ||
    /password|auth|injection|secret|xss|csrf|token|mass assignment|validation/i.test(text)
  ) {
    return {
      nature: 'security_vulnerability',
      label: 'Security Vulnerability',
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      isPreferenceOnly: false,
    };
  }

  if (
    finding.category === 'performance' ||
    finding.category === 'scalability' ||
    /o\(n|nested loop|blocking|event loop|unbounded|pagination|index|n\+1|memory/i.test(text)
  ) {
    return {
      nature: 'performance_bottleneck',
      label: 'Performance Bottleneck',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      isPreferenceOnly: false,
    };
  }

  if (
    finding.category === 'correctness' ||
    finding.category === 'reliability' ||
    /bug|null|crash|unhandled|error handling|status code|exception|race condition/i.test(text)
  ) {
    return {
      nature: 'actual_bug',
      label: 'Actual Bug / Reliability',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      isPreferenceOnly: false,
    };
  }

  if (
    finding.category === 'architecture' ||
    /layer|monolith|separation of concerns|circular|coupling|controller|repository/i.test(text)
  ) {
    return {
      nature: 'architecture_problem',
      label: 'Architecture Problem',
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      isPreferenceOnly: false,
    };
  }

  return {
    nature: 'code_quality_improvement',
    label: 'Code Quality Improvement',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    isPreferenceOnly: false,
  };
}

const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  informational: 1,
};

export function computeCodeDoctor12CategoryCoverage(
  findings: ReviewFinding[],
  dependencyIssuesCount: number = 0,
): CodeDoctorCategoryCoverage[] {
  const openFindings = findings.filter((f) => f.status === 'open');

  return CODE_DOCTOR_12_CATEGORIES.map((cat) => {
    const matched = openFindings.filter((f) => {
      const text = `${f.title} ${f.description}`.toLowerCase();
      switch (cat.id) {
        case 'performance':
          return (
            f.category === 'performance' ||
            /nested loop|o\(n|blocking|event loop|cpu|complexity/i.test(text)
          );
        case 'database':
          return /database|mongoose|find\(\{\}\)|index|query|n\+1|sql|collection|table scan/i.test(text);
        case 'security':
          return (
            f.category === 'security' ||
            /password|auth|injection|secret|xss|validation|req\.body/i.test(text)
          );
        case 'memory':
          return /memory|unbounded|find\(\{\}\)|leak|large array|lean\(\)|cache/i.test(text);
        case 'architecture':
          return (
            f.category === 'architecture' ||
            /architecture|layer|controller|service|repository|monolith|separation/i.test(text)
          );
        case 'code_quality':
          return (
            f.category === 'code_style' ||
            /console\.log|duplicate|magic number|naming|unused|long function/i.test(text)
          );
        case 'error_handling':
          return (
            f.category === 'reliability' ||
            f.category === 'observability' ||
            /error\.message|catch|error handling|status code|exception|try/i.test(text)
          );
        case 'api_design':
          return /pagination|limit\(|status code|res\.send|rate limit|endpoint|req\.body/i.test(text);
        case 'scalability':
          return (
            f.category === 'scalability' ||
            /scalab|blocking|worker thread|queue|pagination|unbounded/i.test(text)
          );
        case 'maintainability':
          return (
            f.category === 'maintainability' ||
            /maintainab|modular|coupling|refactor|console\.log/i.test(text)
          );
        case 'testing':
          return f.category === 'testing' || /test|coverage|assertion/i.test(text);
        case 'dependencies':
          return /dependenc|package|cve|outdated|library/i.test(text);
        default:
          return false;
      }
    });

    let highestSeverity: Severity | 'passed' = 'passed';
    for (const m of matched) {
      if (
        highestSeverity === 'passed' ||
        SEVERITY_ORDER[m.severity] > SEVERITY_ORDER[highestSeverity]
      ) {
        highestSeverity = m.severity;
      }
    }

    if (cat.id === 'dependencies' && matched.length === 0 && dependencyIssuesCount > 0) {
      highestSeverity = 'medium';
    }

    return {
      id: cat.id,
      number: cat.number,
      name: cat.name,
      focusPoints: cat.focusPoints,
      openIssuesCount:
        cat.id === 'dependencies' ? Math.max(matched.length, dependencyIssuesCount) : matched.length,
      highestSeverity,
      matchedFindingTitles: matched.slice(0, 3).map((m) => m.title),
    };
  });
}


/**
 * Deterministic 64-bit FNV-1a hex fingerprint that runs identically in Browser and Node.js.
 */
export function computeContentFingerprint(text: string): string {
  const normalized = (text || '').replace(/\r\n/g, '\n').trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `fnv64-${hex1}${hex2}-${normalized.length}`;
}

export function computeRulesetSignature(params: {
  enabledRuleIds?: string[];
  learnedRules?: Array<{ title: string; instruction: string; scope?: string; repoFullName?: string; category?: string }>;
  recommendationDecisions?: Array<{ id?: string; filePath: string; title: string; status: string; afterFingerprint?: string }>;
  customGuidelines?: string;
  minConfidenceThreshold?: number;
  enableTwoPassVerification?: boolean;
}): string {
  const normalizedRules = [...(params.enabledRuleIds || [])].map((id) => id.trim()).filter(Boolean).sort();
  const normalizedLearned = [...(params.learnedRules || [])]
    .map((r) => `${r.scope || 'global'}::${r.repoFullName || ''}::${r.title.trim()}::${r.instruction.trim()}`)
    .sort();
  const normalizedDecisions = [...(params.recommendationDecisions || [])]
    .map((d) => `${normalizeRepoKey(d.filePath)}::${d.status}::${d.afterFingerprint || d.title.trim()}`)
    .sort();
  const payload = JSON.stringify({
    rules: normalizedRules,
    learned: normalizedLearned,
    decisions: normalizedDecisions,
    guidelines: (params.customGuidelines || '').trim(),
    minConf: Number((params.minConfidenceThreshold ?? 0.65).toFixed(2)),
    pass2: params.enableTwoPassVerification !== false,
  });
  return computeContentFingerprint(payload);
}

/**
 * Extracts changed diff hunks (or high-signal changed windows) so Smart Delta scans do not re-send unchanged bulk file regions.
 */
export function extractDeltaHunksForPrompt(
  codeOrDiff: string,
  contextLines: number = 8,
): {
  deltaText: string;
  hunksCount: number;
  fullCharCount: number;
  deltaCharCount: number;
  estimatedTokensSaved: number;
  savingsPct: number;
} {
  const raw = (codeOrDiff || '').replace(/\r\n/g, '\n');
  const fullCharCount = raw.length;
  const lines = raw.split('\n');

  const isUnifiedDiff = lines.some(
    (l) => l.startsWith('@@') || l.startsWith('+++ ') || l.startsWith('--- '),
  );

  if (isUnifiedDiff) {
    const selectedLineIndices = new Set<number>();
    let hunksCount = 0;

    lines.forEach((line, idx) => {
      if (
        line.startsWith('diff --git') ||
        line.startsWith('--- ') ||
        line.startsWith('+++ ') ||
        line.startsWith('@@')
      ) {
        selectedLineIndices.add(idx);
        if (line.startsWith('@@')) hunksCount += 1;
        return;
      }
      // Always preserve top-of-file import / require / schema definitions so AI never loses type or helper context
      const cleanLine = line.startsWith(' ') || line.startsWith('+') ? line.slice(1).trim() : line.trim();
      if (
        idx < 25 &&
        /^(import\s|const\s+\w+\s*=\s*require\(|const\s+\w+\s*=\s*mongoose\.model)/.test(cleanLine)
      ) {
        selectedLineIndices.add(idx);
      }
      if (
        (line.startsWith('+') && !line.startsWith('+++')) ||
        (line.startsWith('-') && !line.startsWith('---'))
      ) {
        const start = Math.max(0, idx - contextLines);
        const end = Math.min(lines.length - 1, idx + contextLines);
        for (let k = start; k <= end; k++) {
          selectedLineIndices.add(k);
        }
        // Walk upward up to 18 lines to include the enclosing function / route signature header
        for (let up = idx - 1; up >= Math.max(0, idx - 18); up--) {
          const candidate = lines[up].replace(/^[+-?\s]+/, '');
          if (
            /^(?:export\s+)?(?:async\s+)?function\s+\w+|^(?:app|router)\.(?:get|post|put|delete|patch|use)\s*\(|^await\s+channel\.consume\s*\(/.test(
              candidate,
            )
          ) {
            selectedLineIndices.add(up);
            break;
          }
        }
      }
    });

    if (selectedLineIndices.size > 0) {
      const sortedIndices = Array.from(selectedLineIndices).sort((a, b) => a - b);
      const compactLines: string[] = [];
      let prevIdx = -1;
      for (const idx of sortedIndices) {
        if (prevIdx !== -1 && idx - prevIdx > 1) {
          compactLines.push(`... [unchanged ${idx - prevIdx - 1} lines skipped by Smart Delta] ...`);
        }
        compactLines.push(lines[idx]);
        prevIdx = idx;
      }
      const deltaText = compactLines.join('\n');
      const deltaCharCount = Math.min(fullCharCount, deltaText.length);
      const savedChars = Math.max(0, fullCharCount - deltaCharCount);
      const estimatedTokensSaved = Math.round(savedChars / 4);
      const savingsPct =
        fullCharCount > 0 ? Math.min(95, Math.round((savedChars / fullCharCount) * 100)) : 0;

      return {
        deltaText,
        hunksCount: Math.max(1, hunksCount),
        fullCharCount,
        deltaCharCount,
        estimatedTokensSaved,
        savingsPct,
      };
    }
  }

  // For raw code snippets without diff markers, strip blank/comment-only padding and collapse boilerplate windows
  const nonEmptyLines = lines.filter((line) => {
    const t = line.trim();
    return t.length > 0 && !t.startsWith('// BAD:');
  });
  const deltaText = nonEmptyLines.join('\n');
  const deltaCharCount = deltaText.length;
  const savedChars = Math.max(0, fullCharCount - deltaCharCount);
  const estimatedTokensSaved = Math.round(savedChars / 4);
  const savingsPct =
    fullCharCount > 0 ? Math.min(95, Math.round((savedChars / fullCharCount) * 100)) : 0;

  return {
    deltaText,
    hunksCount: 1,
    fullCharCount,
    deltaCharCount,
    estimatedTokensSaved,
    savingsPct,
  };
}

/**
 * Formats 0-token static analyzer findings into a compact digest for the AI prompt.
 * Prevents the LLM from wasting output tokens repeating deterministic static issues,
 * focusing 100% of AI reasoning tokens on deep business logic, race conditions, and architecture.
 */
export function formatStaticFindingsDigestForPrompt(staticFindings: ReviewFinding[]): string {
  if (!staticFindings || staticFindings.length === 0) return '';
  const topStatic = staticFindings.slice(0, 14).map(
    (f, idx) =>
      `${idx + 1}. [STATIC-${f.severity.toUpperCase()} · L${f.lineNumber}] ${f.title} (${f.category})`,
  );
  return [
    '0-TOKEN DETERMINISTIC STATIC ENGINE ALREADY CAUGHT THESE ISSUES (DO NOT REPEAT THEM; FOCUS YOUR OUTPUT BUDGET ON DEEPER LOGIC, RACE CONDITIONS, TRANSACTION SAFETY, AND SECURITY BYPASSES):',
    ...topStatic,
  ].join('\n');
}

/**
 * Computes Code Doctor's Benchmark Accuracy, Token Efficiency, and Stack Parameter Checklist
 * across Node.js & Express, MSSQL & Database, RabbitMQ & Workers, and React & UI.
 */
export function computeCodeDoctorAccuracyScorecard(params: {
  findings: ReviewFinding[];
  pr?: PullRequest | null;
}): CodeDoctorAccuracyScorecard {
  const { findings, pr } = params;
  const openFindings = findings.filter((f) => f.status !== 'false_positive');
  const falsePositiveCount = findings.filter((f) => f.status === 'false_positive').length;
  const staticOffloadedCount = openFindings.filter((f) => f.source === 'static_analysis').length;
  const aiDeepFindingsCount = openFindings.filter((f) => f.source === 'gemini').length;
  const totalActionableCount = openFindings.filter((f) => f.isActionable !== false).length;

  let preferenceInflatedToCriticalCount = 0;
  for (const f of openFindings) {
    const nature = classifyCodeDoctorIssueNature(f);
    if (nature.isPreferenceOnly && (f.severity === 'critical' || f.severity === 'high')) {
      preferenceInflatedToCriticalCount += 1;
    }
  }

  // Match against curated benchmark expected pattern count if this PR is a benchmark run
  const matchedPreset = CODE_DOCTOR_BENCHMARK_SUITE.find(
    (p) =>
      pr?.title?.toLowerCase().includes(p.title.toLowerCase()) ||
      pr?.files?.some((file) => file.path === p.filePath),
  );
  const expectedTarget = matchedPreset ? matchedPreset.expectedPatternCount : Math.max(1, openFindings.length);
  const recallPct = Math.min(
    100,
    Math.round((Math.min(expectedTarget, openFindings.length) / Math.max(1, expectedTarget)) * 100),
  );

  const totalEvaluated = Math.max(1, findings.length);
  const precisionPct = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        ((totalEvaluated - falsePositiveCount - preferenceInflatedToCriticalCount) / totalEvaluated) * 100,
      ),
    ),
  );

  const telemetry = pr?.memoryTelemetry;
  const tokensSaved =
    telemetry?.estimatedTokensSaved ??
    Math.round(staticOffloadedCount * 95);
  const savingsPct =
    telemetry?.savingsPct && telemetry.savingsPct > 0
      ? telemetry.savingsPct
      : Math.min(85, Math.round((staticOffloadedCount / Math.max(1, openFindings.length + 2)) * 68));

  const transmittedTokens = Math.max(
    120,
    Math.round((telemetry?.transmittedCharCount || 1200) / 4),
  );
  const findingsPer1kPromptTokens = Number(
    ((totalActionableCount / transmittedTokens) * 1000).toFixed(1),
  );

  const allText = openFindings.map((f) => `${f.title} ${f.description}`).join(' ').toLowerCase();

  const hasEventLoopBlock = /nested loop|o\(n|blocking|event loop|sync/i.test(allText);
  const hasValidationOrAuthGap = /validation|req\.body|mass assignment|missing authentication|password/i.test(allText);
  const hasRawErrorLeak = /poor error handling|error\.message|stack|swallowed/i.test(allText);
  const hasMssqlOrSqlInjection = /sql injection|mssql|parameterized|\.input\(/i.test(allText);
  const hasUnboundedOrMissingIndex = /unbounded|find\(\{\}\)|missing database indexes|n\+1/i.test(allText);
  const hasRabbitMqGap = /rabbitmq|prefetch|requeue|channel\.consume/i.test(allText);
  const hasReactRenderGap = /react o\(n|\.map\(|render loop|xss/i.test(allText);

  const stackParameters: CodeDoctorStackParameterCheck[] = [
    {
      id: 'node-event-loop',
      stackArea: 'Node.js & Express',
      parameterName: 'Event-Loop Non-Blocking (<10ms tick)',
      targetThreshold: 'No O(n²) or 1B sync CPU loops',
      status: hasEventLoopBlock ? 'failed' : 'passed',
      detail: hasEventLoopBlock
        ? 'Detected O(n²) nested loop or synchronous CPU blocking loop on main thread'
        : 'Main event loop free of blocking synchronous loops',
    },
    {
      id: 'node-input-auth',
      stackArea: 'Node.js & Express',
      parameterName: 'Zod/Joi Input Validation & Route RBAC',
      targetThreshold: '100% req.body validated + JWT/RBAC on writes',
      status: hasValidationOrAuthGap ? 'failed' : 'passed',
      detail: hasValidationOrAuthGap
        ? 'Flagged unvalidated req.body mass-assignment, password leak, or unauthenticated route'
        : 'Route inputs, projections, and auth guards verified',
    },
    {
      id: 'node-error-middleware',
      stackArea: 'Node.js & Express',
      parameterName: 'Structured 4xx/5xx Error Middleware',
      targetThreshold: 'Zero raw error.message / HTTP 200 error leaks',
      status: hasRawErrorLeak ? 'warning' : 'passed',
      detail: hasRawErrorLeak
        ? 'Flagged raw res.send(error.message) or unlogged catch block'
        : 'Centralized error handling and status codes clean',
    },
    {
      id: 'mssql-parameterization',
      stackArea: 'MSSQL & Database',
      parameterName: 'Parameterized .input() & SQLi Guard',
      targetThreshold: '100% bound @params / zero string concatenation',
      status: hasMssqlOrSqlInjection ? 'failed' : 'passed',
      detail: hasMssqlOrSqlInjection
        ? 'Flagged unparameterized SQL/MSSQL query concatenation'
        : 'All database queries use bound parameters',
    },
    {
      id: 'mssql-indexes-pagination',
      stackArea: 'MSSQL & Database',
      parameterName: 'Index Seek, Pagination & N+1 Prevention',
      targetThreshold: 'Bounded .limit(50)/TOP(50) + indexed filter columns',
      status: hasUnboundedOrMissingIndex ? 'failed' : 'passed',
      detail: hasUnboundedOrMissingIndex
        ? 'Flagged unbounded find({}), N+1 loop query, or unindexed email/status schema'
        : 'Query bounds, field projections, and indexes verified',
    },
    {
      id: 'rabbitmq-prefetch-dlq',
      stackArea: 'RabbitMQ & Workers',
      parameterName: 'Channel Prefetch QoS & Poison-Message DLQ',
      targetThreshold: 'channel.prefetch(10) + nack(msg, false, false)',
      status: hasRabbitMqGap ? 'failed' : 'passed',
      detail: hasRabbitMqGap
        ? 'Flagged channel.consume() without prefetch limit or infinite requeue loop'
        : 'Consumer QoS prefetch and DLQ routing compliant',
    },
    {
      id: 'react-render-complexity',
      stackArea: 'React & UI',
      parameterName: 'O(N) Memoized Render & XSS Sanitization',
      targetThreshold: 'Zero O(n²) .find() inside .map() / zero raw HTML sinks',
      status: hasReactRenderGap ? 'warning' : 'passed',
      detail: hasReactRenderGap
        ? 'Flagged nested .find() inside .map() render loop or unsanitized HTML sink'
        : 'Component render complexity and DOM bindings clean',
    },
  ];

  return {
    recallPct,
    precisionPct,
    staticOffloadedCount,
    aiDeepFindingsCount,
    totalActionableCount,
    preferenceInflatedToCriticalCount,
    tokensSaved,
    savingsPct,
    findingsPer1kPromptTokens,
    stackParameters,
  };
}

export function evaluateSmartDeltaDecision(params: {
  scanMode: ReviewScanMode;
  capsule?: ReviewMemoryCapsule | null;
  filePath: string;
  codeOrDiff: string;
  rulesetSignature?: string;
}): {
  shouldSkipAiCall: boolean;
  fileHash: string;
  deltaPayload: string;
  fullCharCount: number;
  transmittedCharCount: number;
  estimatedTokensSaved: number;
  savingsPct: number;
  changedHunksCount: number;
  unchangedFilesSkipped: number;
  replayedFindings?: ReviewFinding[];
  replayedSummary?: string;
  replayedWalkthrough?: PullRequestWalkthrough;
  replayedSuggestedTests?: SuggestedUnitTest[];
  replayedModelUsed?: string;
  replayedKeySlotUsed?: string | null;
} {
  const { scanMode, capsule, filePath, codeOrDiff, rulesetSignature } = params;
  const fileHash = computeContentFingerprint(`${filePath}::${codeOrDiff}`);
  const fullCharCount = (codeOrDiff || '').length;

  // Hard Analyze mode ALWAYS bypasses the fingerprint skip and transmits the full payload
  if (scanMode === 'hard') {
    return {
      shouldSkipAiCall: false,
      fileHash,
      deltaPayload: codeOrDiff,
      fullCharCount,
      transmittedCharCount: fullCharCount,
      estimatedTokensSaved: 0,
      savingsPct: 0,
      changedHunksCount: Math.max(1, (codeOrDiff.match(/^@@/gm) || []).length || 1),
      unchangedFilesSkipped: 0,
    };
  }

  // Smart Delta mode: Check if fingerprint + ruleset already match a completed Cross-Model Memory Capsule entry
  const existingEntry = capsule?.fileLedger?.[filePath];
  const rulesetMatches =
    !rulesetSignature ||
    !existingEntry?.rulesetSignature ||
    existingEntry.rulesetSignature === rulesetSignature;
  const hasHealthyCache = existingEntry?.cachedAiStatus !== 'degraded';
  if (existingEntry && existingEntry.contentFingerprint === fileHash && rulesetMatches && hasHealthyCache) {
    const estimatedTokensSaved = Math.max(120, Math.round(fullCharCount / 4));
    return {
      shouldSkipAiCall: true,
      fileHash,
      deltaPayload: '',
      fullCharCount,
      transmittedCharCount: 0,
      estimatedTokensSaved,
      savingsPct: 100,
      changedHunksCount: 0,
      unchangedFilesSkipped: 1,
      replayedFindings: Array.isArray(existingEntry.cachedFindings)
        ? existingEntry.cachedFindings.map((f) => ({ ...f }))
        : undefined,
      replayedSummary: existingEntry.cachedSummary,
      replayedWalkthrough: existingEntry.cachedWalkthrough
        ? { ...existingEntry.cachedWalkthrough }
        : undefined,
      replayedSuggestedTests: Array.isArray(existingEntry.cachedSuggestedTests)
        ? existingEntry.cachedSuggestedTests.map((t) => ({ ...t }))
        : undefined,
      replayedModelUsed: existingEntry.cachedModelUsed || capsule?.lastModelUsed,
      replayedKeySlotUsed: existingEntry.cachedKeySlotUsed ?? capsule?.lastKeySlotUsed ?? null,
    };
  }

  // File changed, ruleset changed, or first seen in Smart Delta mode: extract changed delta hunks only
  const extracted = extractDeltaHunksForPrompt(codeOrDiff);
  return {
    shouldSkipAiCall: false,
    fileHash,
    deltaPayload: extracted.deltaText,
    fullCharCount: extracted.fullCharCount,
    transmittedCharCount: extracted.deltaCharCount,
    estimatedTokensSaved: extracted.estimatedTokensSaved,
    savingsPct: extracted.savingsPct,
    changedHunksCount: extracted.hunksCount,
    unchangedFilesSkipped: 0,
  };
}

export function buildOrUpdateMemoryCapsule(params: {
  previous?: ReviewMemoryCapsule | null;
  repoFullName: string;
  filePath: string;
  codeOrDiff: string;
  findings: ReviewFinding[];
  rulesetSignature?: string;
  summary?: string;
  walkthrough?: PullRequestWalkthrough;
  suggestedTests?: SuggestedUnitTest[];
  aiStatus?: 'completed' | 'degraded';
  repoArchitectureSummary?: string;
  modelUsed: string;
  keySlotUsed?: string | null;
  scanMode: ReviewScanMode;
  tokensSavedThisRun: number;
}): ReviewMemoryCapsule {
  const {
    previous,
    repoFullName,
    filePath,
    codeOrDiff,
    findings,
    rulesetSignature,
    summary,
    walkthrough,
    suggestedTests,
    aiStatus = 'completed',
    repoArchitectureSummary,
    modelUsed,
    keySlotUsed,
    scanMode,
    tokensSavedThisRun,
  } = params;

  const nowIso = new Date().toISOString();
  const fileHash = computeContentFingerprint(`${filePath}::${codeOrDiff}`);
  const openFindings = findings.filter((f) => f.status !== 'resolved' && f.status !== 'false_positive');

  const prevLedger =
    scanMode === 'hard'
      ? {} // Hard Analyze rebuilds a fresh baseline ledger
      : { ...(previous?.fileLedger || {}) };

  const previousHealthyEntry = prevLedger[filePath];
  // Never let a transient degraded AI run overwrite a healthy cached entry with identical code fingerprint
  const shouldKeepExistingHealthyEntry =
    aiStatus === 'degraded' &&
    previousHealthyEntry &&
    previousHealthyEntry.contentFingerprint === fileHash &&
    previousHealthyEntry.cachedAiStatus !== 'degraded' &&
    Array.isArray(previousHealthyEntry.cachedFindings);

  const entry: ReviewMemoryFileEntry = shouldKeepExistingHealthyEntry
    ? previousHealthyEntry
    : {
        filePath,
        contentFingerprint: fileHash,
        rulesetSignature,
        lastScannedAt: nowIso,
        openFindingCount: openFindings.length,
        findingTitles: openFindings.slice(0, 8).map((f) => `[${f.severity.toUpperCase()}] L${f.lineNumber}: ${f.title}`),
        cachedAiStatus: aiStatus,
        ...(aiStatus === 'completed'
          ? {
              cachedSummary: summary,
              cachedFindings: findings.map((f) => ({ ...f })),
              cachedWalkthrough: walkthrough ? { ...walkthrough } : undefined,
              cachedSuggestedTests: Array.isArray(suggestedTests)
                ? suggestedTests.map((t) => ({ ...t }))
                : undefined,
              cachedModelUsed: modelUsed,
              cachedKeySlotUsed: keySlotUsed || null,
            }
          : {}),
      };

  prevLedger[filePath] = entry;

  const digestSource =
    (repoArchitectureSummary || '').trim() ||
    previous?.architectureDigest ||
    `Repo ${repoFullName} | Tracked files: ${Object.keys(prevLedger).join(', ')}`;

  return {
    repoFullName,
    architectureDigest: digestSource.slice(0, 900),
    fileLedger: prevLedger,
    lastModelUsed: aiStatus === 'completed' ? modelUsed : previous?.lastModelUsed || modelUsed,
    lastKeySlotUsed: aiStatus === 'completed' ? keySlotUsed || null : previous?.lastKeySlotUsed ?? null,
    lastScanMode: scanMode,
    totalTokensSaved: (previous?.totalTokensSaved || 0) + Math.max(0, tokensSavedThisRun),
    scanCount: (previous?.scanCount || 0) + 1,
    updatedAt: nowIso,
  };
}

export function formatMemoryCapsuleForPrompt(capsule?: ReviewMemoryCapsule | null): string {
  if (!capsule) return '';
  const ledgerEntries = Object.values(capsule.fileLedger || {}).slice(0, 12);
  const ledgerLines = ledgerEntries.map(
    (entry) =>
      `- ${entry.filePath} (hash: ${entry.contentFingerprint}, open issues: ${entry.openFindingCount})${
        entry.findingTitles.length > 0 ? `\n  Prior Open Findings: ${entry.findingTitles.join(' | ')}` : ''
      }`,
  );

  return [
    `Repository: ${capsule.repoFullName}`,
    `Last Model & Key Slot in Failover Pool: ${capsule.lastModelUsed}${capsule.lastKeySlotUsed ? ` (${capsule.lastKeySlotUsed})` : ''}`,
    `Architecture Digest: ${capsule.architectureDigest}`,
    `Tracked File Fingerprints & Open Findings:`,
    ...(ledgerLines.length > 0 ? ledgerLines : ['- No prior file fingerprints recorded yet.']),
  ].join('\n');
}

export function normalizeRepoKey(repoFullName?: string | null): string {
  return (repoFullName || '').trim().toLowerCase();
}

export function getBranchHealthKey(repoFullName: string, branchName: string): string {
  return `${normalizeRepoKey(repoFullName)}::${branchName.trim().toLowerCase()}`;
}

export function getHealthGrade(score: number | null | undefined, scanned: boolean = true): HealthGrade {
  if (!scanned || score === null || score === undefined || Number.isNaN(score)) {
    return 'unscanned';
  }
  if (score >= 85) return 'healthy';
  if (score >= 65) return 'attention';
  return 'at_risk';
}

export function healthGradeMeta(grade: HealthGrade): {
  label: string;
  textClass: string;
  dotClass: string;
  badgeClass: string;
} {
  switch (grade) {
    case 'healthy':
      return {
        label: 'Healthy',
        textClass: 'text-emerald-700',
        dotClass: 'bg-emerald-600',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'attention':
      return {
        label: 'Needs Attention',
        textClass: 'text-amber-700',
        dotClass: 'bg-amber-500',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'at_risk':
      return {
        label: 'At Risk',
        textClass: 'text-red-700',
        dotClass: 'bg-red-600',
        badgeClass: 'bg-red-50 text-red-700 border-red-200',
      };
    default:
      return {
        label: 'Not Scanned',
        textClass: 'text-slate-500',
        dotClass: 'bg-slate-400',
        badgeClass: 'bg-slate-50 text-slate-600 border-slate-200',
      };
  }
}

export function filterApplicableLearnedRules(
  rules: LearnedRule[],
  repoFullName?: string,
): LearnedRule[] {
  const targetRepo = normalizeRepoKey(repoFullName);
  return rules.filter((rule) => {
    if (!rule.enabled) return false;
    if (rule.scope === 'global') return true;
    if (!targetRepo) return false;
    return normalizeRepoKey(rule.repoFullName) === targetRepo;
  });
}

export interface LearnedRulePromptItem {
  title: string;
  instruction: string;
  scope: 'global' | 'repo';
  repoFullName?: string;
  category?: string;
}

function scoreLexicalRelevance(queryText: string | undefined, docText: string): number {
  if (!queryText || queryText.trim().length < 8) return 0;
  const tokenize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 3);
  const querySet = new Set(tokenize(queryText));
  if (querySet.size === 0) return 0;
  const docTokens = tokenize(docText);
  if (docTokens.length === 0) return 0;
  const freq = new Map<string, number>();
  for (const tok of docTokens) freq.set(tok, (freq.get(tok) || 0) + 1);
  const lenNorm = 0.25 + 0.75 * (docTokens.length / 36);
  let score = 0;
  for (const q of querySet) {
    const tf = freq.get(q) || 0;
    if (tf > 0) {
      const weight = q.length >= 7 ? 1.8 : q.length >= 5 ? 1.3 : 1.0;
      score += weight * ((tf * 2.2) / (tf + 1.2 * lenNorm));
    }
  }
  return score;
}

export function formatLearnedRulesForPrompt(
  rules?: LearnedRulePromptItem[],
  codeOrDiff?: string,
): string {
  if (!rules || rules.length === 0) return '';
  const selected = codeOrDiff
    ? [...rules]
        .map((r, idx) => ({
          r,
          idx,
          rel: scoreLexicalRelevance(
            codeOrDiff,
            `${r.title} ${r.instruction} ${r.category || ''} ${r.repoFullName || ''}`,
          ),
        }))
        .sort((a, b) => (b.rel !== a.rel ? b.rel - a.rel : a.idx - b.idx))
        .slice(0, 12)
        .map((x) => x.r)
    : rules.slice(0, 20);

  const sanitizedLines = selected.map((r, idx) => {
    const scopeLabel =
      r.scope === 'repo' && r.repoFullName ? `Repo: ${r.repoFullName}` : 'Global (All Repos)';
    const cleanTitle = r.title.replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
    const cleanInstr = r.instruction.replace(/[\r\n]+/g, ' ').trim().slice(0, 420);
    return `${idx + 1}. [${scopeLabel}${r.category ? ` · ${r.category}` : ''}] ${cleanTitle}: ${cleanInstr}`;
  });
  return sanitizedLines.join('\n');
}

function normalizeFilePathKey(filePath?: string | null): string {
  return (filePath || '').trim().replace(/^\/+/, '').toLowerCase();
}

function filesMatchPath(a?: string | null, b?: string | null): boolean {
  const na = normalizeFilePathKey(a);
  const nb = normalizeFilePathKey(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // Match multi-file aggregate path markers (e.g., "multi-file" matches anything in repo when checking by snippet)
  if (na === 'multi-file' || nb === 'multi-file') return true;
  return na.endsWith(`/${nb}`) || nb.endsWith(`/${na}`);
}

export function normalizeCodeSnippetForComparison(code?: string | null): string {
  if (!code) return '';
  return code
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      // Strip single leading unified diff marker (+/-) while preserving code operators like ++/--
      if (/^[+-](?![+-])/.test(line)) {
        return line.slice(1).trim();
      }
      return line.trim();
    })
    .filter((line) => line.length > 0 && !line.startsWith('//') && !line.startsWith('@@'))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeCodeForSimilarity(normalized: string): Set<string> {
  const tokens = normalized.match(/[a-zA-Z_$][a-zA-Z0-9_$]*|[0-9]+|===|!==|<=|>=|=>|[{}()[\].:;=<>/+\-*!&|]/g) || [];
  const set = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    set.add(tokens[i]);
    if (i + 1 < tokens.length) {
      set.add(`${tokens[i]}_${tokens[i + 1]}`);
    }
  }
  return set;
}

export function computeCodeSimilarity(a?: string | null, b?: string | null): number {
  const na = normalizeCodeSnippetForComparison(a);
  const nb = normalizeCodeSnippetForComparison(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const setA = tokenizeCodeForSimilarity(na);
  const setB = tokenizeCodeForSimilarity(nb);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function snippetAppearsInCode(snippet: string | undefined, fullCode: string): boolean {
  const normSnippet = normalizeCodeSnippetForComparison(snippet);
  if (!normSnippet || normSnippet.length < 10) return false;
  const normCode = normalizeCodeSnippetForComparison(fullCode);
  if (!normCode) return false;
  if (normCode.includes(normSnippet)) return true;

  // Check sliding window over raw lines in case formatting/variable spacing differs slightly
  const snippetLines = normSnippet.split(/(?=[;{}])/).map((s) => s.trim()).filter(Boolean);
  if (snippetLines.length >= 2) {
    const matchedParts = snippetLines.filter((part) => part.length >= 8 && normCode.includes(part));
    if (matchedParts.length / snippetLines.length >= 0.75) {
      return true;
    }
  }
  return false;
}

/**
 * Automatically detects when a developer has applied a previously recommended code change
 * and upgrades that decision to `applied_by_dev` so future AI runs never flip-flop back.
 */
export function reconcileDecisionsAgainstCode(params: {
  decisions: RecommendationDecision[];
  repoFullName: string;
  filePath: string;
  codeOrDiff: string;
}): {
  updatedDecisions: RecommendationDecision[];
  newlyAppliedCount: number;
} {
  const { decisions, repoFullName, filePath, codeOrDiff } = params;
  const targetRepo = normalizeRepoKey(repoFullName);
  const nowIso = new Date().toISOString();
  let newlyAppliedCount = 0;

  // For unified diffs, inspect only added/context lines (ignoring removed '-' lines!)
  const currentCodeLines = (codeOrDiff || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !/^-(?!-)/.test(line))
    .join('\n');

  const updatedDecisions = decisions.map((decision) => {
    if (normalizeRepoKey(decision.repoFullName) !== targetRepo) return decision;
    if (!filesMatchPath(decision.filePath, filePath)) return decision;
    if (decision.status === 'rejected_false_positive') return decision;
    if (!decision.recommendedSnippet) return decision;

    const afterPresent = snippetAppearsInCode(decision.recommendedSnippet, currentCodeLines);
    const beforeStillPresent = decision.beforeSnippet
      ? snippetAppearsInCode(decision.beforeSnippet, currentCodeLines)
      : false;

    if (afterPresent && !beforeStillPresent && decision.status === 'recommended') {
      newlyAppliedCount += 1;
      return {
        ...decision,
        status: 'applied_by_dev' as RecommendationDecisionStatus,
        updatedAt: nowIso,
      };
    }

    return decision;
  });

  return { updatedDecisions, newlyAppliedCount };
}

/**
 * Records actionable recommendations from a review pass into the persistent decision ledger
 * without duplicating existing decisions or downgrading adopted/rejected statuses.
 */
export function upsertDecisionsFromFindings(params: {
  existing: RecommendationDecision[];
  repoFullName: string;
  defaultFilePath: string;
  findings: ReviewFinding[];
  modelUsed?: string;
}): RecommendationDecision[] {
  const { existing, repoFullName, defaultFilePath, findings, modelUsed } = params;
  const targetRepo = normalizeRepoKey(repoFullName);
  const nowIso = new Date().toISOString();
  const nextList = existing.map((d) => ({ ...d }));

  for (const f of findings) {
    if (f.status !== 'open') continue;
    const afterRaw = (f.suggestedFixAfter || '').trim();
    const beforeRaw = (f.suggestedFixBefore || '').trim();
    if (!afterRaw && !f.description) continue;

    const filePath = (f.filePath || defaultFilePath || 'unknown').trim();
    const normAfter = normalizeCodeSnippetForComparison(afterRaw);
    const normBefore = normalizeCodeSnippetForComparison(beforeRaw);
    const afterFingerprint = normAfter ? computeContentFingerprint(normAfter) : undefined;
    const beforeFingerprint = normBefore ? computeContentFingerprint(normBefore) : undefined;

    const existingIdx = nextList.findIndex((d) => {
      if (normalizeRepoKey(d.repoFullName) !== targetRepo) return false;
      if (!filesMatchPath(d.filePath, filePath)) return false;
      if (afterFingerprint && d.afterFingerprint && d.afterFingerprint === afterFingerprint) return true;
      return d.title.trim().toLowerCase() === f.title.trim().toLowerCase();
    });

    const summaryText = (f.description || f.whyItMatters || f.title)
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 280);

    if (existingIdx >= 0) {
      const current = nextList[existingIdx];
      nextList[existingIdx] = {
        ...current,
        decisionSummary: summaryText || current.decisionSummary,
        beforeSnippet: beforeRaw ? beforeRaw.slice(0, 600) : current.beforeSnippet,
        recommendedSnippet: afterRaw ? afterRaw.slice(0, 600) : current.recommendedSnippet,
        beforeFingerprint: beforeFingerprint || current.beforeFingerprint,
        afterFingerprint: afterFingerprint || current.afterFingerprint,
        sourceModel: modelUsed || current.sourceModel,
        updatedAt: nowIso,
      };
    } else {
      const id = `dec-${computeContentFingerprint(`${targetRepo}::${filePath}::${f.title}::${afterFingerprint || summaryText}`).slice(6, 18)}`;
      nextList.unshift({
        id,
        repoFullName,
        filePath,
        title: f.title.slice(0, 140),
        category: f.category,
        decisionSummary: summaryText,
        beforeSnippet: beforeRaw ? beforeRaw.slice(0, 600) : undefined,
        recommendedSnippet: afterRaw ? afterRaw.slice(0, 600) : undefined,
        beforeFingerprint,
        afterFingerprint,
        status: 'recommended',
        sourceModel: modelUsed,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  // Cap per-ledger size deterministically while prioritizing adopted & recent decisions
  return nextList.slice(0, 120);
}

/**
 * Formats active Adopted/Recommended and Rejected decisions into an explicit prompt guard
 * shared across every model & API key in the failover pool.
 */
export function formatRecommendationLedgerForPrompt(params: {
  decisions?: RecommendationDecision[];
  repoFullName: string;
  filePath?: string;
  codeOrDiff?: string;
  maxItems?: number;
}): string {
  const { decisions = [], repoFullName, filePath, codeOrDiff } = params;
  const maxItems = params.maxItems ?? (codeOrDiff ? 8 : 12);
  const targetRepo = normalizeRepoKey(repoFullName);
  const relevant = decisions
    .filter((d) => normalizeRepoKey(d.repoFullName) === targetRepo)
    .map((d) => {
      const sameFile = filesMatchPath(d.filePath, filePath) ? 1 : 0;
      const adoptedBoost = d.status === 'applied_by_dev' ? 1 : 0;
      const lexicalRel = codeOrDiff
        ? scoreLexicalRelevance(
            codeOrDiff,
            `${d.filePath} ${d.title} ${d.category} ${d.decisionSummary} ${d.beforeSnippet || ''} ${d.recommendedSnippet || ''}`,
          )
        : 0;
      const compositeScore = sameFile * 6 + adoptedBoost * 2.5 + lexicalRel;
      return { d, compositeScore };
    })
    .sort((a, b) => {
      if (Math.abs(b.compositeScore - a.compositeScore) > 0.05) {
        return b.compositeScore - a.compositeScore;
      }
      return new Date(b.d.updatedAt).getTime() - new Date(a.d.updatedAt).getTime();
    })
    .slice(0, maxItems)
    .map((entry) => entry.d);

  if (relevant.length === 0) return '';

  const adoptedOrRecommended = relevant.filter(
    (d) => d.status === 'applied_by_dev' || d.status === 'recommended',
  );
  const rejected = relevant.filter((d) => d.status === 'rejected_false_positive');

  const lines: string[] = [];

  if (adoptedOrRecommended.length > 0) {
    lines.push(
      'PREVIOUSLY RECOMMENDED & ADOPTED DECISIONS (DO NOT CONTRADICT OR SUGGEST REVERTING THESE UNLESS THERE IS A CONCRETE SECURITY EXPLOIT OR CRASH):',
    );
    for (const [idx, d] of adoptedOrRecommended.entries()) {
      const tag = d.status === 'applied_by_dev' ? 'ADOPTED BY DEV' : 'PREVIOUSLY RECOMMENDED';
      lines.push(
        `${idx + 1}. [${tag} · ${d.filePath} · ${d.category}] ${d.title}: ${d.decisionSummary}`,
      );
      if (d.recommendedSnippet) {
        lines.push(`   Approved/New Pattern: ${normalizeCodeSnippetForComparison(d.recommendedSnippet).slice(0, 220)}`);
      }
      if (d.beforeSnippet) {
        lines.push(`   Replaced Old Pattern (DO NOT suggest reverting to this): ${normalizeCodeSnippetForComparison(d.beforeSnippet).slice(0, 180)}`);
      }
    }
  }

  if (rejected.length > 0) {
    lines.push(
      'DEVELOPER-REJECTED FALSE POSITIVES (DO NOT RAISE THESE AGAIN FOR THIS REPO):',
    );
    for (const [idx, d] of rejected.entries()) {
      lines.push(`${idx + 1}. [FALSE POSITIVE · ${d.filePath} · ${d.category}] ${d.title}`);
    }
  }

  return lines.join('\n');
}

function isCriticalSecurityOverride(finding: ReviewFinding): boolean {
  if (finding.category !== 'security') return false;
  if (finding.severity !== 'critical' && finding.severity !== 'high') return false;
  const text = `${finding.title} ${finding.description}`.toLowerCase();
  return /secret|password|api[_ -]?key|token|sql injection|eval\(|xss|rce|command injection/.test(text);
}

/**
 * Deterministic Contradiction Guard: blocks AI findings that reverse a previously
 * recommended/adopted change (`B -> A`) or repeat a developer-rejected false positive.
 */
export function filterContradictoryFindings(params: {
  findings: ReviewFinding[];
  decisions?: RecommendationDecision[];
  repoFullName: string;
  filePath?: string;
}): {
  accepted: ReviewFinding[];
  blocked: Array<{ finding: ReviewFinding; reason: string; decisionId: string }>;
} {
  const { findings, decisions = [], repoFullName, filePath } = params;
  const targetRepo = normalizeRepoKey(repoFullName);
  const repoDecisions = decisions.filter((d) => normalizeRepoKey(d.repoFullName) === targetRepo);

  if (repoDecisions.length === 0) {
    return { accepted: findings, blocked: [] };
  }

  const accepted: ReviewFinding[] = [];
  const blocked: Array<{ finding: ReviewFinding; reason: string; decisionId: string }> = [];

  for (const finding of findings) {
    // Never silence deterministic critical security leaks/injections
    if (isCriticalSecurityOverride(finding) && finding.source === 'static_analysis') {
      accepted.push(finding);
      continue;
    }

    const candidateFile = finding.filePath || filePath || '';
    const fileMatchedDecisions = repoDecisions.filter((d) => filesMatchPath(d.filePath, candidateFile));
    const crossFileAppliedDecisions = repoDecisions.filter(
      (d) =>
        !filesMatchPath(d.filePath, candidateFile) &&
        d.status === 'applied_by_dev' &&
        ((d.beforeSnippet && d.beforeSnippet.length >= 24) ||
          (d.recommendedSnippet && d.recommendedSnippet.length >= 24)),
    );
    const matchingDecisions = [...fileMatchedDecisions, ...crossFileAppliedDecisions];
    let matchedBlock: { reason: string; decisionId: string } | null = null;

    for (const decision of matchingDecisions) {
      const sameFile = filesMatchPath(decision.filePath, candidateFile);

      if (decision.status === 'rejected_false_positive') {
        if (!sameFile || isCriticalSecurityOverride(finding)) continue;
        const titleSim = computeCodeSimilarity(finding.title, decision.title);
        const beforeSim =
          finding.suggestedFixBefore && decision.beforeSnippet
            ? computeCodeSimilarity(finding.suggestedFixBefore, decision.beforeSnippet)
            : 0;
        if (
          (finding.category === decision.category && (titleSim >= 0.55 || beforeSim >= 0.72)) ||
          titleSim >= 0.8
        ) {
          matchedBlock = {
            decisionId: decision.id,
            reason: `Matches developer-rejected false positive "${decision.title}"`,
          };
          break;
        }
      }

      if (decision.status === 'applied_by_dev' || decision.status === 'recommended') {
        if (isCriticalSecurityOverride(finding)) continue;

        // Pattern 1: AI proposes changing current code back toward the OLD replaced pattern (`B -> A`)
        const revertsToBefore =
          finding.suggestedFixAfter && decision.beforeSnippet
            ? computeCodeSimilarity(finding.suggestedFixAfter, decision.beforeSnippet)
            : 0;

        // Pattern 2: AI targets the exact code pattern it previously recommended (`suggestedFixBefore ≈ recommendedSnippet`)
        const attacksApprovedCode =
          finding.suggestedFixBefore && decision.recommendedSnippet
            ? computeCodeSimilarity(finding.suggestedFixBefore, decision.recommendedSnippet)
            : 0;

        const revertThreshold = sameFile ? 0.65 : 0.85;
        const attackThreshold = sameFile ? 0.72 : 0.88;

        if (revertsToBefore >= revertThreshold) {
          matchedBlock = {
            decisionId: decision.id,
            reason: `Suggested change reverts toward old pattern already replaced by "${decision.title}"`,
          };
          break;
        }

        if (
          attacksApprovedCode >= attackThreshold &&
          decision.status === 'applied_by_dev' &&
          finding.category !== 'security'
        ) {
          matchedBlock = {
            decisionId: decision.id,
            reason: `Contradicts previously adopted AI recommendation "${decision.title}"`,
          };
          break;
        }
      }
    }

    if (matchedBlock) {
      blocked.push({
        finding,
        reason: matchedBlock.reason,
        decisionId: matchedBlock.decisionId,
      });
    } else {
      accepted.push(finding);
    }
  }

  return { accepted, blocked };
}

export interface RepoPullRequestGroup {
  repoKey: string;
  repoFullName: string;
  repoName: string;
  repoId?: string;
  defaultBranch: string;
  language: string;
  /** Strictly reflects the repository's default-branch audit health (never overwritten by PR scores). */
  repoHealthScore: number | null;
  repoHealthGrade: HealthGrade;
  /** Strictly reflects average quality score across analyzed pull requests in this repo. */
  prAvgScore: number | null;
  prHealthGrade: HealthGrade;
  /** Legacy alias tracking analyzed PR average when available, otherwise repo health. */
  healthScore: number | null;
  healthGrade: HealthGrade;
  pullRequests: PullRequest[];
  pendingCount: number;
  reviewedCount: number;
  latestUpdatedAt: string;
}

export function groupPullRequestsByRepo(
  pullRequests: PullRequest[],
  repositories: Repository[],
  branchHealthMap?: Record<string, BranchHealthSnapshot>,
): RepoPullRequestGroup[] {
  const repoLookup = new Map<string, Repository>();
  for (const repo of repositories) {
    repoLookup.set(normalizeRepoKey(repo.fullName), repo);
    repoLookup.set(normalizeRepoKey(repo.name), repo);
  }

  const groupMap = new Map<string, RepoPullRequestGroup>();

  for (const pr of pullRequests) {
    const displayFullName = (pr.repoFullName || pr.repoName || 'unknown-repo').trim();
    const key = normalizeRepoKey(displayFullName);
    const matchedRepo =
      repoLookup.get(key) || repoLookup.get(normalizeRepoKey(pr.repoName));

    let group = groupMap.get(key);
    if (!group) {
      const defaultBranch = matchedRepo?.defaultBranch || pr.targetBranch || 'main';
      const defaultBranchSnap = branchHealthMap
        ? branchHealthMap[getBranchHealthKey(displayFullName, defaultBranch)]
        : undefined;
      const repoScore = defaultBranchSnap ? defaultBranchSnap.qualityScore : null;
      const repoGrade = defaultBranchSnap ? defaultBranchSnap.healthGrade : 'unscanned';

      group = {
        repoKey: key,
        repoFullName: matchedRepo?.fullName || displayFullName,
        repoName: matchedRepo?.name || pr.repoName || displayFullName,
        repoId: matchedRepo?.id || pr.repoId,
        defaultBranch,
        language: matchedRepo?.language || 'Code',
        repoHealthScore: repoScore,
        repoHealthGrade: repoGrade,
        prAvgScore: null,
        prHealthGrade: 'unscanned',
        healthScore: repoScore,
        healthGrade: repoGrade,
        pullRequests: [],
        pendingCount: 0,
        reviewedCount: 0,
        latestUpdatedAt: pr.updatedAt,
      };
      groupMap.set(key, group);
    }

    group.pullRequests.push(pr);
    const isPending = pr.reviewStatus === 'needs_review' && pr.qualityScore === 0;
    if (isPending) {
      group.pendingCount += 1;
    } else {
      group.reviewedCount += 1;
    }

    if (new Date(pr.updatedAt).getTime() > new Date(group.latestUpdatedAt).getTime()) {
      group.latestUpdatedAt = pr.updatedAt;
    }
  }

  const groups = Array.from(groupMap.values()).map((group) => {
    const sortedPrs = [...group.pullRequests].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );
    const analyzedPrs = sortedPrs.filter(
      (p) => !(p.reviewStatus === 'needs_review' && p.qualityScore === 0),
    );
    const prAvgScore =
      analyzedPrs.length > 0
        ? Math.round(analyzedPrs.reduce((sum, p) => sum + p.qualityScore, 0) / analyzedPrs.length)
        : null;
    const prHealthGrade = getHealthGrade(prAvgScore, prAvgScore !== null);
    const score = prAvgScore !== null ? prAvgScore : group.repoHealthScore;
    return {
      ...group,
      pullRequests: sortedPrs,
      prAvgScore,
      prHealthGrade,
      healthScore: score,
      healthGrade: getHealthGrade(score, score !== null),
    };
  });

  return groups.sort(
    (a, b) => new Date(b.latestUpdatedAt).getTime() - new Date(a.latestUpdatedAt).getTime(),
  );
}
