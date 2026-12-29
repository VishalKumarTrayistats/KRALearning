
const SEED_TIMESTAMP = '2026-12-01T00:00:00.000Z';

export const DEFAULT_BRAIN_TECHNOLOGIES = [
  {
    id: 'tech-javascript',
    slug: 'javascript',
    name: 'JavaScript',
    description:
      'Core JS/TS algorithms, async promise discipline, memory safety, and runtime reliability.',
    isBuiltIn: true,
    filePatterns: ['*.js', '*.mjs', '*.cjs', '*.ts', '*.jsx', '*.tsx'],
    detectionKeywords: [
      'async ',
      'await ',
      'Promise.',
      'JSON.parse',
      '.forEach(',
      '.reduce(',
      'eval(',
      'Object.assign',
      'function ',
    ],
    enabled: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'tech-sql',
    slug: 'sql',
    name: 'SQL',
    description:
      'DAO query safety, parameterized bindings, index utilization, pagination, and N+1 prevention.',
    isBuiltIn: true,
    filePatterns: [
      '*.sql',
      '*dao*',
      '*repository*',
      '*repo.*',
      '*query*',
      '*queries*',
      '*migration*',
      '*db*',
    ],
    detectionKeywords: [
      'SELECT ',
      'INSERT INTO',
      'UPDATE ',
      'DELETE FROM',
      'pool.request',
      'db.query',
      '.query(',
      'knex(',
      'prisma.',
      'sequelize',
      'CREATE INDEX',
      'INNER JOIN',
      'LEFT JOIN',
      'WHERE ',
    ],
    enabled: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'tech-nodejs',
    slug: 'nodejs',
    name: 'Node.js',
    description:
      'Express/Fastify routes, controllers, services, event-loop non-blocking patterns, and auth/error hygiene.',
    isBuiltIn: true,
    filePatterns: [
      '*controller*',
      '*service*',
      '*route*',
      '*router*',
      '*middleware*',
      '*worker*',
      '*server*',
      '*api*',
    ],
    detectionKeywords: [
      'express',
      'require(',
      'req.body',
      'req.params',
      'req.query',
      'res.status(',
      'res.json(',
      'res.send(',
      'process.env',
      'fs.',
      'amqplib',
      'channel.consume',
      'mongoose',
      'app.get(',
      'app.post(',
      'router.get(',
      'router.post(',
    ],
    enabled: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'tech-reactjs',
    slug: 'reactjs',
    name: 'React.js',
    description:
      'Component render performance, hook cleanup, memoization, XSS safety, and state architecture.',
    isBuiltIn: true,
    filePatterns: ['*.tsx', '*.jsx', '*component*', '*page*', '*hook*', 'use*.ts', 'use*.js'],
    detectionKeywords: [
      'useState(',
      'useEffect(',
      'useMemo(',
      'useCallback(',
      'useRef(',
      'createContext(',
      'React.',
      'dangerouslySetInnerHTML',
      'className=',
      'from "react"',
      "from 'react'",
    ],
    enabled: true,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
];

export const DEFAULT_BRAIN_RULES = [
  // SQL Brain Starter Rules
  {
    id: 'br-sql-parameterized-dao',
    technologyId: 'tech-sql',
    title: 'Enforce Parameterized Queries in DAOs',
    instruction:
      'Every SQL query inside DAO or repository files must use bound parameters (.input(), $1, or ?) instead of string concatenation or template interpolation. Flag any dynamic WHERE/ORDER BY clause without strict allowlist validation.',
    priority: 'must_enforce',
    targetLayers: ['DAO', 'Query'],
    filePattern: '*dao*',
    badExample:
      'const rows = await pool.request().query(`SELECT id, total FROM Orders WHERE customerId = \'${customerId}\'`);',
    goodExample:
      'const rows = await pool.request().input("customerId", sql.Int, customerId).query("SELECT id, total FROM Orders WHERE customerId = @customerId");',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'br-sql-no-select-star-pagination',
    technologyId: 'tech-sql',
    title: 'Ban SELECT * and Require Bounded Pagination',
    instruction:
      'List queries in DAOs must project only required columns (never SELECT *) and enforce explicit TOP/LIMIT + OFFSET or keyset pagination to avoid full table scans and memory spikes.',
    priority: 'high',
    targetLayers: ['DAO', 'Query'],
    filePattern: '*dao*',
    badExample: 'SELECT * FROM Orders WHERE status = @status ORDER BY created_at DESC;',
    goodExample:
      'SELECT id, customer_id, total_cents, status FROM Orders WHERE status = @status ORDER BY created_at DESC OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'br-sql-no-n-plus-one',
    technologyId: 'tech-sql',
    title: 'Eliminate N+1 Queries Inside Loops',
    instruction:
      'Never execute database queries inside for/forEach/map loops. Batch lookups using WHERE id IN (...) / TVP / JOINs so each service request runs in O(1) database round-trips.',
    priority: 'must_enforce',
    targetLayers: ['DAO', 'Service'],
    badExample:
      'for (const order of orders) { order.items = await itemDao.findByOrderId(order.id); }',
    goodExample:
      'const itemsByOrder = await itemDao.findByOrderIds(orders.map((o) => o.id));',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },

  // Node.js Brain Starter Rules
  {
    id: 'br-node-validate-input-safe-errors',
    technologyId: 'tech-nodejs',
    title: 'Validate Request Bodies & Never Leak Raw error.message',
    instruction:
      'All POST/PUT/PATCH Express or Fastify handlers must validate req.body/req.params with a schema (Zod/Joi) before passing data to services/DAOs, and return sanitized 4xx/5xx error responses instead of raw error.message or stack traces.',
    priority: 'must_enforce',
    targetLayers: ['Controller', 'API Route'],
    badExample:
      'app.post("/users", async (req, res) => { try { await userDao.create(req.body); } catch (e) { res.send(e.message); } });',
    goodExample:
      'const parsed = CreateUserSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: "Invalid payload" });',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'br-node-non-blocking-event-loop',
    technologyId: 'tech-nodejs',
    title: 'Protect Node.js Event Loop from Sync I/O and Heavy Loops',
    instruction:
      'Reject synchronous fs.*Sync/crypto.*Sync calls and large synchronous CPU loops inside request handlers. Offload heavy aggregation or batch work to worker threads, streams, or background queues.',
    priority: 'must_enforce',
    targetLayers: ['Service', 'Worker', 'Controller'],
    badExample: 'const raw = fs.readFileSync(reportPath, "utf8");',
    goodExample: 'const raw = await fs.promises.readFile(reportPath, "utf8");',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'br-node-outbound-timeouts-auth',
    technologyId: 'tech-nodejs',
    title: 'Require AbortSignal Timeouts & Auth Guards on Mutating Routes',
    instruction:
      'Every outbound fetch/HTTP call must configure an explicit timeout (AbortSignal.timeout), and every DELETE/PUT/POST mutating route must verify authentication and role authorization middleware.',
    priority: 'high',
    targetLayers: ['API Route', 'Middleware', 'Service'],
    badExample: 'const res = await fetch(billingApiUrl);',
    goodExample:
      'const res = await fetch(billingApiUrl, { signal: AbortSignal.timeout(8000) });',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },

  // React.js Brain Starter Rules
  {
    id: 'br-react-no-on2-render-lookup',
    technologyId: 'tech-reactjs',
    title: 'Avoid O(n²) .find()/.filter() Inside JSX .map() Renders',
    instruction:
      'Pre-index related collections into a memoized Map or lookup object with useMemo() instead of calling .find() or .filter() inside a .map() render loop.',
    priority: 'high',
    targetLayers: ['Component', 'UI'],
    filePattern: '*.tsx',
    badExample:
      'orders.map((o) => <Row customer={customers.find((c) => c.id === o.customerId)} />)',
    goodExample:
      'const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'br-react-effect-cleanup-abort',
    technologyId: 'tech-reactjs',
    title: 'Clean Up Listeners, Timers, and Async Fetches in useEffect',
    instruction:
      'Every useEffect that subscribes to events, timers, or fetches data must return a cleanup function (AbortController.abort() or clearInterval) to prevent memory leaks and stale state updates on unmount.',
    priority: 'must_enforce',
    targetLayers: ['Hook', 'Component'],
    badExample:
      'useEffect(() => { fetch("/api/orders").then((r) => r.json()).then(setOrders); }, []);',
    goodExample:
      'useEffect(() => { const ctrl = new AbortController(); fetch("/api/orders", { signal: ctrl.signal }).then((r) => r.json()).then(setOrders); return () => ctrl.abort(); }, []);',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'br-react-xss-and-stable-keys',
    technologyId: 'tech-reactjs',
    title: 'Block Unsanitized dangerouslySetInnerHTML and Index List Keys',
    instruction:
      'Never pass unescaped user content into dangerouslySetInnerHTML, and avoid using array index as a React key on dynamic/reorderable lists.',
    priority: 'must_enforce',
    targetLayers: ['Component'],
    badExample: '<div dangerouslySetInnerHTML={{ __html: userBio }} />',
    goodExample: '<div>{userBio}</div>',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },

  // JavaScript Brain Starter Rules
  {
    id: 'br-js-map-set-over-nested-loops',
    technologyId: 'tech-javascript',
    title: 'Replace Nested O(n²) Loops with Map or Set Indexing',
    instruction:
      'When joining, deduplicating, or matching two arrays, index the inner dataset with a Set or Map to keep execution O(n) instead of O(n²).',
    priority: 'high',
    targetLayers: ['Utility', 'Service'],
    badExample:
      'for (const a of listA) { for (const b of listB) { if (a.id === b.id) matches.push(a); } }',
    goodExample:
      'const idsB = new Set(listB.map((b) => b.id)); const matches = listA.filter((a) => idsB.has(a.id));',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'br-js-safe-async-and-json',
    technologyId: 'tech-javascript',
    title: 'Guard JSON.parse and Unhandled Async Rejections',
    instruction:
      'Wrap JSON.parse() on external payloads in try/catch and handle Promise.all / async callback rejections explicitly so malformed input cannot crash the process.',
    priority: 'must_enforce',
    targetLayers: ['Utility', 'Service'],
    badExample: 'const payload = JSON.parse(rawMessage);',
    goodExample: 'let payload = null; try { payload = JSON.parse(rawMessage); } catch { return null; }',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
  {
    id: 'br-js-no-eval-prototype-pollution',
    technologyId: 'tech-javascript',
    title: 'Ban eval(), new Function(), and Unsafe Dynamic Property Writes',
    instruction:
      'Never execute strings with eval() or new Function(), and guard dynamic object key assignments against __proto__, constructor, and prototype pollution.',
    priority: 'must_enforce',
    targetLayers: ['Utility', 'Controller'],
    badExample: 'const discount = eval(req.body.formula);',
    goodExample: 'const discount = evaluateAllowedDiscountRule(req.body.ruleCode);',
    enabled: true,
    source: 'starter',
    timesApplied: 0,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  },
];

export function slugifyBrainTechName(name) {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'custom-tech';
}

function matchesSimpleGlob(filePath, pattern) {
  const normPath = (filePath || '').replace(/\\/g, '/').toLowerCase();
  const normPattern = (pattern || '').trim().toLowerCase();
  if (!normPattern) return false;

  // Convert simple * wildcard into safe regex
  const escaped = normPattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  const baseName = normPath.split('/').pop() || normPath;
  const regex = new RegExp(`^${escaped}$`, 'i');
  if (regex.test(normPath) || regex.test(baseName)) return true;

  // Substring fallback for patterns like *dao* when matched inside nested path
  const stripped = normPattern.replace(/^\*+|\*+$/g, '');
  if (stripped.length >= 2 && normPattern.includes('*') && normPath.includes(stripped)) {
    return true;
  }
  return false;
}

export function detectArchitecturalLayers(
  files,
) {
  const layers = new Set();
  for (const f of files) {
    const p = (f.path || '').toLowerCase();
    const c = (f.content || '').slice(0, 8000);
    if (/(?:^|\/|_)dao|repository|repo\.|queries|\.sql$/i.test(p) || /\b(?:SELECT|INSERT INTO|UPDATE|DELETE FROM)\b/i.test(c)) {
      layers.add('DAO');
      layers.add('Query');
    }
    if (/controller|handler/i.test(p)) layers.add('Controller');
    if (/service|usecase/i.test(p)) layers.add('Service');
    if (/route|router|endpoint|api\//i.test(p) || /\b(?:app|router)\.(?:get|post|put|patch|delete)\s*\(/i.test(c)) {
      layers.add('API Route');
    }
    if (/middleware|guard|auth/i.test(p)) layers.add('Middleware');
    if (/worker|queue|consumer|job/i.test(p) || /channel\.consume/i.test(c)) layers.add('Worker');
    if (/\.(tsx|jsx)$/i.test(p) || /component|page|modal|drawer/i.test(p)) {
      layers.add('Component');
      layers.add('UI');
    }
    if (/(?:^|\/)use[A-Z]|hooks?\//i.test(f.path || '') || /\buse(?:Effect|State|Memo|Callback)\s*\(/i.test(c)) {
      layers.add('Hook');
    }
    if (/util|helper|lib\//i.test(p)) layers.add('Utility');
  }
  return Array.from(layers);
}

function tokenizeText(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

function scoreTokenOverlap(sourceText, ruleText) {
  const sourceTokens = new Set(tokenizeText(sourceText));
  if (sourceTokens.size === 0) return 0;
  const ruleTokens = tokenizeText(ruleText);
  let hits = 0;
  for (const tok of ruleTokens) {
    if (sourceTokens.has(tok)) hits += 1;
  }
  return Math.min(24, hits * 3);
}

const PRIORITY_WEIGHT = {
  must_enforce: 32,
  high: 22,
  recommended: 12,
};

function matchesDetectionKeyword(content, keyword) {
  const cleanKw = keyword.trim();
  if (!cleanKw) return false;
  // Alphanumeric-only keywords (e.g., SELECT, UPDATE, WHERE, express) require word boundaries
  if (/^[a-z0-9_]+$/i.test(cleanKw)) {
    const escaped = cleanKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-z0-9_])${escaped}(?![a-z0-9_])`, 'i').test(content);
  }
  return content.toLowerCase().includes(cleanKw.toLowerCase());
}

export function detectTechnologiesForFiles(params) {
  const enabledTechs = (params.technologies || []).filter((t) => t.enabled);
  const enabledRules = (params.rules || []).filter((r) => r.enabled);
  const detected = [];

  for (const tech of enabledTechs) {
    const matchedFiles = new Set();
    const matchedSignals = new Set();

    for (const file of params.files) {
      const filePath = file.path || '';
      const content = (file.content || '').slice(0, 20_000);

      let fileMatched = false;
      for (const pat of tech.filePatterns || []) {
        if (matchesSimpleGlob(filePath, pat)) {
          fileMatched = true;
          matchedSignals.add(pat);
        }
      }

      let keywordHits = 0;
      for (const kw of tech.detectionKeywords || []) {
        const cleanKw = kw.trim();
        if (!cleanKw) continue;
        if (matchesDetectionKeyword(content, cleanKw)) {
          keywordHits += 1;
          matchedSignals.add(cleanKw);
        }
      }

      // Built-in JavaScript matches JS/TS files, whereas SQL/React/Node require path or keyword evidence
      const isJsFile = /\.(js|mjs|cjs|ts|jsx|tsx)$/i.test(filePath);
      if (tech.id === 'tech-javascript' && isJsFile) {
        fileMatched = true;
        matchedSignals.add('JS/TS file');
      } else if (keywordHits >= 1) {
        fileMatched = true;
      }

      if (fileMatched) {
        matchedFiles.add(filePath);
      }
    }

    if (matchedFiles.size > 0) {
      const activeRuleCount = enabledRules.filter((r) => r.technologyId === tech.id).length;
      detected.push({
        id: tech.id,
        name: tech.name,
        matchedFiles: Array.from(matchedFiles),
        activeRuleCount,
        matchedSignals: Array.from(matchedSignals).slice(0, 6),
      });
    }
  }

  // Sort specialized technologies (SQL, Node.js, React.js, custom) ahead of generic JavaScript
  return detected.sort((a, b) => {
    const aGen = a.id === 'tech-javascript' ? 1 : 0;
    const bGen = b.id === 'tech-javascript' ? 1 : 0;
    if (aGen !== bGen) return aGen - bGen;
    return b.matchedFiles.length - a.matchedFiles.length;
  });
}

function deterministicMiniHash(text) {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h1 ^= text.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `br-${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function selectAndCompileBrainPrompt(params) {
  if (!params.brain || !params.brain.technologies?.length) {
    return {
      detectedTechnologies: [],
      appliedRules: [],
      promptBlock: '',
      brainSignature: 'br-none',
      promptTokensBudgeted: 0,
      routingSummary: 'No Technology Brain rules configured.',
    };
  }

  const maxRules = params.maxRules ?? 10;
  const maxChars = params.maxChars ?? 3600;
  const detectedTechnologies = detectTechnologiesForFiles({
    files: params.files,
    technologies: params.brain.technologies,
    rules: params.brain.rules || [],
  });

  if (detectedTechnologies.length === 0) {
    return {
      detectedTechnologies: [],
      appliedRules: [],
      promptBlock: '',
      brainSignature: 'br-unmatched',
      promptTokensBudgeted: 0,
      routingSummary: 'No configured technologies matched the scanned files.',
    };
  }

  const techById = new Map(detectedTechnologies.map((t) => [t.id, t]));
  const detectedLayers = new Set(detectArchitecturalLayers(params.files));
  const combinedSourceSample = params.files
    .map((f) => `${f.path}\n${(f.content || '').slice(0, 6000)}`)
    .join('\n');

  const candidateRules = (params.brain.rules || [])
    .filter((r) => r.enabled && techById.has(r.technologyId))
    .map((rule) => {
      const tech = techById.get(rule.technologyId);
      let score = PRIORITY_WEIGHT[rule.priority] ?? 12;

      if (rule.filePattern && params.files.some((f) => matchesSimpleGlob(f.path, rule.filePattern))) {
        score += 26;
      }

      const layerMatches = (rule.targetLayers || []).filter((layer) =>
        Array.from(detectedLayers).some((dl) => dl.toLowerCase() === layer.toLowerCase()),
      ).length;
      score += layerMatches * 14;

      // Boost specialized tech rules (SQL, Node.js, React.js, custom) slightly over generic JS
      if (rule.technologyId !== 'tech-javascript') score += 8;

      score += scoreTokenOverlap(
        combinedSourceSample,
        `${rule.title} ${rule.instruction} ${(rule.targetLayers || []).join(' ')} ${rule.badExample || ''}`,
      );

      return { rule, tech, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxRules);

  const lines = [
    `ACTIVE TECHNOLOGY BRAIN MEMORIES (${detectedTechnologies.map((t) => t.name).join(', ')}):`,
    'Enforce these team-taught technology rules strictly on matching files/layers. When a finding violates a Brain rule, cite the Brain technology and rule title in your description or verificationNote.',
  ];

  const appliedRules = [];
  let currentChars = lines.join('\n').length;

  for (const { rule, tech } of candidateRules) {
    const priorityTag =
      rule.priority === 'must_enforce'
        ? 'MUST ENFORCE'
        : rule.priority === 'high'
          ? 'HIGH'
          : 'RECOMMENDED';
    const layerPart =
      rule.targetLayers && rule.targetLayers.length > 0
        ? ` · Layers: ${rule.targetLayers.join('/')}`
        : '';
    const patternPart = rule.filePattern ? ` · Files: ${rule.filePattern}` : '';

    let entry = `- [${tech.name} Brain · ${priorityTag}${layerPart}${patternPart}] ${rule.title}: ${rule.instruction.replace(/\s+/g, ' ').trim().slice(0, 320)}`;
    if (rule.badExample && rule.goodExample && rule.priority !== 'recommended') {
      const badOneLine = rule.badExample.replace(/\s+/g, ' ').trim().slice(0, 120);
      const goodOneLine = rule.goodExample.replace(/\s+/g, ' ').trim().slice(0, 140);
      entry += `\n  Avoid: ${badOneLine} -> Prefer: ${goodOneLine}`;
    }

    if (currentChars + entry.length + 2 > maxChars && appliedRules.length >= 3) {
      break;
    }

    lines.push(entry);
    currentChars += entry.length + 1;
    appliedRules.push({
      ruleId: rule.id,
      technologyId: tech.id,
      technologyName: tech.name,
      title: rule.title,
      priority: rule.priority,
    });
  }

  const promptBlock = appliedRules.length > 0 ? lines.join('\n') : '';
  const signaturePayload = JSON.stringify(
    appliedRules.map((a) => {
      const fullRule = (params.brain?.rules || []).find((r) => r.id === a.ruleId);
      return `${a.technologyId}:${a.ruleId}:${a.priority}:${fullRule?.title || ''}:${fullRule?.instruction || ''}:${fullRule?.filePattern || ''}`;
    }),
  );

  const routingSummary =
    appliedRules.length > 0
      ? `Activated ${detectedTechnologies.map((t) => t.name).join(' + ')} Brain (${appliedRules.length} tailored rule${appliedRules.length === 1 ? '' : 's'} applied).`
      : `Detected ${detectedTechnologies.map((t) => t.name).join(', ')} with 0 enabled rules.`;

  return {
    detectedTechnologies,
    appliedRules,
    promptBlock,
    brainSignature: deterministicMiniHash(signaturePayload),
    promptTokensBudgeted: Math.ceil(promptBlock.length / 4),
    routingSummary,
  };
}

export function attributeFindingsToBrainRules(params) {
  if (!params.findings.length || !params.appliedRules.length) {
    return params.findings;
  }

  const fullRuleMap = new Map((params.allRules || []).map((r) => [r.id, r]));

  return params.findings.map((finding) => {
    if (finding.brainAttribution) return finding;

    const findingText = `${finding.filePath} ${finding.title} ${finding.description} ${finding.whyItMatters || ''} ${finding.verificationNote || ''}`;
    let bestMatch = null;

    for (const applied of params.appliedRules) {
      const full = fullRuleMap.get(applied.ruleId);
      let score = 0;

      // Explicit citation by AI
      if (findingText.toLowerCase().includes(applied.title.toLowerCase())) {
        score += 40;
      }

      // File pattern alignment
      if (full?.filePattern && matchesSimpleGlob(finding.filePath, full.filePattern)) {
        score += 12;
      }

      // Lexical overlap between finding and rule
      const overlap = scoreTokenOverlap(
        findingText,
        `${applied.technologyName} ${applied.title} ${full?.instruction || ''} ${(full?.targetLayers || []).join(' ')}`,
      );
      score += overlap;

      if (score >= 15 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { applied, score };
      }
    }

    if (!bestMatch) return finding;

    const attribution = {
      technologyId: bestMatch.applied.technologyId,
      technologyName: bestMatch.applied.technologyName,
      ruleId: bestMatch.applied.ruleId,
      ruleTitle: bestMatch.applied.title,
      priority: bestMatch.applied.priority,
    };

    return {
      ...finding,
      brainAttribution: attribution,
    };
  });
}

const SCAN_ENHANCEMENT_PATTERNS = [
  {
    key: 'sql-transaction-isolation',
    technologySlug: 'sql',
    fallbackTechName: 'SQL',
    regex: /transaction|commit|rollback|multi-step|partial write|insert into[\s\S]{0,400}update /i,
    title: 'Wrap Multi-Statement DAO Writes in Explicit Transactions',
    rationale:
      'Multiple mutating SQL operations were detected without guaranteed atomic transaction rollback protection.',
    suggestedInstruction:
      'Whenever a DAO or service performs two or more SQL writes (INSERT/UPDATE/DELETE), execute them inside a single database transaction with explicit try/catch rollback on failure.',
    priority: 'must_enforce',
    targetLayers: ['DAO', 'Service'],
    filePattern: '*dao*',
    badExample: 'await orderDao.insertOrder(order); await inventoryDao.decrementStock(order.items);',
    goodExample:
      'await db.transaction(async (trx) => { await orderDao.insertOrder(order, trx); await inventoryDao.decrementStock(order.items, trx); });',
  },
  {
    key: 'sql-select-star-index',
    technologySlug: 'sql',
    fallbackTechName: 'SQL',
    regex: /select\s+\*|full table scan|missing.*index|unbounded.*query|find\(\{\}\)/i,
    title: 'Require Explicit Column Projection & Index-Friendly WHERE Clauses',
    rationale:
      'The scan surfaced wildcard column fetches or unindexed query predicates that degrade database throughput under load.',
    suggestedInstruction:
      'Specify explicit columns in every SELECT query, avoid wrapping indexed columns in SQL functions inside WHERE clauses, and verify composite indexes exist for filter + sort columns.',
    priority: 'high',
    targetLayers: ['DAO', 'Query'],
    filePattern: '*dao*',
    badExample: 'SELECT * FROM Orders WHERE YEAR(created_at) = 2026;',
    goodExample:
      "SELECT id, total_cents, status FROM Orders WHERE created_at >= '2026-01-01' AND created_at < '2027-01-01';",
  },
  {
    key: 'sql-connection-pool-release',
    technologySlug: 'sql',
    fallbackTechName: 'SQL',
    regex: /sql injection|concatenat|pool\.request|parameterized|\.input\(/i,
    title: 'Enforce Strict Bound Parameters & Connection Pool Reuse',
    rationale:
      'SQL query construction or pool usage in this repo requires strict parameter binding and shared singleton pool management.',
    suggestedInstruction:
      'Always bind query variables with typed parameters (.input() / $1 / ?) and reuse a singleton connection pool instead of opening per-request DB connections.',
    priority: 'must_enforce',
    targetLayers: ['DAO', 'Query'],
    filePattern: '*dao*',
    badExample: 'await pool.request().query("SELECT * FROM Users WHERE email = \'" + email + "\'");',
    goodExample:
      'await pool.request().input("email", sql.NVarChar(200), email).query("SELECT id, email FROM Users WHERE email = @email");',
  },
  {
    key: 'node-rate-limit-payload-bounds',
    technologySlug: 'nodejs',
    fallbackTechName: 'Node.js',
    regex: /express\.json\(\)|rate limit|unauthenticated|req\.body|mass assignment|delete\(/i,
    title: 'Enforce Payload Size Limits, Auth Guards, and Rate Limiting on APIs',
    rationale:
      'Backend endpoints in this scan expose write routes or JSON parsers without explicit body size limits or authorization guards.',
    suggestedInstruction:
      'Configure express.json({ limit: "100kb" }), attach authentication + RBAC middleware on all mutating routes, and apply rate limiting to public or auth endpoints.',
    priority: 'must_enforce',
    targetLayers: ['API Route', 'Middleware', 'Controller'],
    badExample: 'app.use(express.json()); app.delete("/users/:id", deleteUserHandler);',
    goodExample:
      'app.use(express.json({ limit: "100kb" })); app.delete("/users/:id", requireAuth, requireRole("Admin"), deleteUserHandler);',
  },
  {
    key: 'node-structured-logging-error-boundary',
    technologySlug: 'nodejs',
    fallbackTechName: 'Node.js',
    regex: /console\.log|error\.message|swallowed|unhandled|catch\s*\(/i,
    title: 'Use Structured Server Logging & Centralized Error Middleware',
    rationale:
      'The scan detected raw console.log statements or catch blocks leaking internal error.message text directly to API clients.',
    suggestedInstruction:
      'Forward unexpected errors via next(err) to centralized Express error middleware, log structured JSON context without secrets/PII, and return generic client-safe error payloads.',
    priority: 'high',
    targetLayers: ['Controller', 'Service', 'Middleware'],
    badExample: 'catch (err) { console.log(err); res.status(200).send(err.message); }',
    goodExample: 'catch (err) { logger.error({ err, requestId: req.id }, "Handler failed"); next(err); }',
  },
  {
    key: 'react-memo-selector-render',
    technologySlug: 'reactjs',
    fallbackTechName: 'React.js',
    regex: /\.find\(|re-render|useEffect|useMemo|dangerouslySetInnerHTML|innerHTML/i,
    title: 'Memoize Derived Collections & Isolate Heavy Subtree Re-Renders',
    rationale:
      'React components in this repo perform repeated work inside render loops or lack effect cancellation/sanitization safeguards.',
    suggestedInstruction:
      'Derive lookup Maps and filtered lists with useMemo(), keep useEffect dependencies minimal with cleanup/AbortController, and render user strings safely as JSX text nodes.',
    priority: 'high',
    targetLayers: ['Component', 'Hook'],
    filePattern: '*.tsx',
    badExample: 'return items.map((i) => <div>{users.find((u) => u.id === i.userId)?.name}</div>);',
    goodExample:
      'const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]); return items.map((i) => <div key={i.id}>{userById.get(i.userId)?.name}</div>);',
  },
  {
    key: 'js-complexity-and-defensive-guards',
    technologySlug: 'javascript',
    fallbackTechName: 'JavaScript',
    regex: /o\(n|nested loop|eval\(|secret|hardcoded|undefined|null/i,
    title: 'Guard External Data Shapes & Keep Collection Processing O(n)',
    rationale:
      'Scan findings highlighted algorithmic hotspots, unsafe dynamic execution, or missing defensive null/type guards in JavaScript modules.',
    suggestedInstruction:
      'Replace nested collection scans with Set/Map indexing, validate untrusted JSON/external inputs at module boundaries, and keep secrets strictly in environment variables.',
    priority: 'high',
    targetLayers: ['Utility', 'Service'],
    badExample: 'const dupes = rows.filter((r) => rows.filter((x) => x.email === r.email).length > 1);',
    goodExample:
      'const counts = new Map(); for (const r of rows) counts.set(r.email, (counts.get(r.email) || 0) + 1);',
  },
];

function isRuleAlreadyCovered(
  candidateTitle,
  candidateInstruction,
  existingRules,
  existingTips,
) {
  const normCandidate = candidateTitle.toLowerCase().trim();
  for (const r of existingRules) {
    const rt = r.title.toLowerCase().trim();
    if (rt === normCandidate) return true;
    const overlap = scoreTokenOverlap(`${r.title} ${r.instruction}`, `${candidateTitle} ${candidateInstruction}`);
    if (overlap >= 18) return true;
  }
  for (const t of existingTips) {
    if (t.title.toLowerCase().trim() === normCandidate) return true;
  }
  return false;
}

export function synthesizePostScanBrainInsights(params) {
  const openFindings = (params.findings || []).filter((f) => f.status !== 'false_positive');
  const technologies = params.brain?.technologies || [];
  const allRules = params.brain?.rules || [];
  const existingTips = params.existingTips || [];
  const nowIso = new Date().toISOString();

  // 1. Build Technology Optimization Breakdown per detected technology
  const technologyOptimizations = params.detectedTechnologies.map(
    (tech) => {
      const matchedFileSet = new Set(tech.matchedFiles);
      const techFindings = openFindings.filter(
        (f) =>
          f.brainAttribution?.technologyId === tech.id ||
          matchedFileSet.has(f.filePath) ||
          (tech.id === 'tech-sql' && /sql|query|dao|index|n\+1|database|mssql|postgres/i.test(`${f.title} ${f.description}`)) ||
          (tech.id === 'tech-reactjs' && /react|jsx|hook|useeffect|render|xss/i.test(`${f.title} ${f.description}`)) ||
          (tech.id === 'tech-nodejs' && /express|route|event loop|req\.body|middleware|node|timeout|auth/i.test(`${f.title} ${f.description}`)),
      );

      const matchedRuleTitles = Array.from(
        new Set([
          ...techFindings
            .map((f) => f.brainAttribution?.ruleTitle)
            .filter((x) => Boolean(x)),
          ...params.appliedRules
            .filter((r) => r.technologyId === tech.id)
            .map((r) => r.title),
        ]),
      ).slice(0, 4);

      const affectedFiles = Array.from(
        new Set([
          ...techFindings.map((f) => f.filePath),
          ...tech.matchedFiles,
        ]),
      ).slice(0, 5);

      const hasCriticalOrHigh = techFindings.some(
        (f) => f.severity === 'critical' || f.severity === 'high',
      );
      const priority = hasCriticalOrHigh
        ? 'must_enforce'
        : techFindings.length > 0
          ? 'high'
          : 'recommended';

      const topFindingTitles = techFindings.slice(0, 2).map((f) => f.title);
      const focusArea =
        tech.id === 'tech-sql'
          ? 'DAO Query Safety & DB Performance'
          : tech.id === 'tech-nodejs'
            ? 'API Validation, Auth & Event Loop'
            : tech.id === 'tech-reactjs'
              ? 'Render Complexity & Hook Lifecycle'
              : tech.id === 'tech-javascript'
                ? 'Algorithmic Efficiency & Async Safety'
                : `${tech.name} Standards & Optimization`;

      const summary =
        techFindings.length > 0
          ? `Found ${techFindings.length} ${tech.name} optimization/risk item${techFindings.length === 1 ? '' : 's'} across ${affectedFiles.length} file${affectedFiles.length === 1 ? '' : 's'} — top focus: ${topFindingTitles.join('; ')}.`
          : `Scanned ${tech.matchedFiles.length} ${tech.name} file${tech.matchedFiles.length === 1 ? '' : 's'} using ${tech.activeRuleCount} active Brain rule${tech.activeRuleCount === 1 ? '' : 's'} with no critical regressions detected.`;

      return {
        technologyId: tech.id,
        technologyName: tech.name,
        focusArea,
        summary,
        affectedFiles,
        matchedRuleTitles,
        openIssuesCount: techFindings.length,
        priority,
      };
    },
  );

  // 2. Synthesize deduplicated Brain Enhancement Tips from scan findings & code signals
  const enhancementTips = [];
  const corpus = [
    ...params.files.map((f) => `${f.path}\n${(f.content || '').slice(0, 4000)}`),
    ...openFindings.map((f) => `${f.filePath} ${f.title} ${f.description} ${f.whyItMatters || ''}`),
  ].join('\n');

  const techBySlug = new Map(
    technologies.map((t) => [t.slug || slugifyBrainTechName(t.name), t]),
  );

  // First: turn unattributed high/critical findings into direct Brain teaching suggestions
  const unattributedHigh = openFindings
    .filter((f) => !f.brainAttribution && (f.severity === 'critical' || f.severity === 'high'))
    .slice(0, 3);

  for (const finding of unattributedHigh) {
    // Infer best technology for this finding
    const text = `${finding.filePath} ${finding.title} ${finding.description}`;
    let targetTech =
      params.detectedTechnologies.find((dt) => dt.matchedFiles.includes(finding.filePath)) ||
      params.detectedTechnologies[0];

    if (/sql|query|dao|database|index|mssql|postgres|n\+1/i.test(text)) {
      const sqlTech = technologies.find((t) => t.id === 'tech-sql' || t.slug === 'sql');
      if (sqlTech) targetTech = { id: sqlTech.id, name: sqlTech.name, matchedFiles: [finding.filePath], activeRuleCount: 0, matchedSignals: [] };
    } else if (/react|jsx|useeffect|usememo|component|\.tsx$/i.test(text)) {
      const reactTech = technologies.find((t) => t.id === 'tech-reactjs' || t.slug === 'reactjs');
      if (reactTech) targetTech = { id: reactTech.id, name: reactTech.name, matchedFiles: [finding.filePath], activeRuleCount: 0, matchedSignals: [] };
    } else if (/express|route|req\.body|middleware|event loop|worker|rabbitmq/i.test(text)) {
      const nodeTech = technologies.find((t) => t.id === 'tech-nodejs' || t.slug === 'nodejs');
      if (nodeTech) targetTech = { id: nodeTech.id, name: nodeTech.name, matchedFiles: [finding.filePath], activeRuleCount: 0, matchedSignals: [] };
    }

    if (!targetTech) continue;

    const tipTitle = `Prevent: ${finding.title}`.slice(0, 110);
    const tipInstruction = `${finding.whyItMatters || finding.description}`.replace(/\s+/g, ' ').trim().slice(0, 360);

    if (
      isRuleAlreadyCovered(
        tipTitle,
        tipInstruction,
        allRules.filter((r) => r.technologyId === targetTech.id),
        [...existingTips, ...enhancementTips],
      )
    ) {
      continue;
    }

    const tipId = `tip-${deterministicMiniHash(`${params.repoFullName}:${targetTech.id}:${tipTitle}`).slice(3)}`;
    enhancementTips.push({
      id: tipId,
      technologyId: targetTech.id,
      technologyName: targetTech.name,
      title: tipTitle,
      rationale: `Detected in ${finding.filePath}:${finding.lineNumber} during ${params.scanLabel} without a dedicated ${targetTech.name} Brain rule.`,
      suggestedInstruction: tipInstruction,
      priority: finding.severity === 'critical' ? 'must_enforce' : 'high',
      targetLayers: detectArchitecturalLayers([{ path: finding.filePath, content: finding.description }]).slice(0, 2),
      filePattern: finding.filePath.includes('.') ? `*.${finding.filePath.split('.').pop()}` : undefined,
      badExample: finding.suggestedFixBefore?.slice(0, 280),
      goodExample: finding.suggestedFixAfter?.slice(0, 280),
      sourceRepo: params.repoFullName,
      sourceScanLabel: params.scanLabel,
      status: 'pending',
      createdAt: nowIso,
    });
  }

  // Second: match curated domain enhancement patterns for detected technologies
  for (const pat of SCAN_ENHANCEMENT_PATTERNS) {
    if (enhancementTips.length >= 4) break;
    const tech = techBySlug.get(pat.technologySlug);
    if (!tech || !tech.enabled) continue;
    const isTechActive = params.detectedTechnologies.some((dt) => dt.id === tech.id);
    if (!isTechActive && !pat.regex.test(corpus)) continue;
    if (!pat.regex.test(corpus)) continue;

    if (
      isRuleAlreadyCovered(
        pat.title,
        pat.suggestedInstruction,
        allRules.filter((r) => r.technologyId === tech.id),
        [...existingTips, ...enhancementTips],
      )
    ) {
      continue;
    }

    const tipId = `tip-${deterministicMiniHash(`${params.repoFullName}:${tech.id}:${pat.key}`).slice(3)}`;
    enhancementTips.push({
      id: tipId,
      technologyId: tech.id,
      technologyName: tech.name,
      title: pat.title,
      rationale: pat.rationale,
      suggestedInstruction: pat.suggestedInstruction,
      priority: pat.priority,
      targetLayers: pat.targetLayers,
      filePattern: pat.filePattern,
      badExample: pat.badExample,
      goodExample: pat.goodExample,
      sourceRepo: params.repoFullName,
      sourceScanLabel: params.scanLabel,
      status: 'pending',
      createdAt: nowIso,
    });
  }

  // Third: if a detected custom technology has 0 rules yet, suggest teaching its first baseline rule
  for (const dt of params.detectedTechnologies) {
    if (enhancementTips.length >= 4) break;
    if (dt.activeRuleCount === 0) {
      const tipTitle = `Add Baseline ${dt.name} Optimization & Safety Rule`;
      if (
        !isRuleAlreadyCovered(
          tipTitle,
          `Define core ${dt.name} review checks`,
          allRules.filter((r) => r.technologyId === dt.id),
          [...existingTips, ...enhancementTips],
        )
      ) {
        enhancementTips.push({
          id: `tip-${deterministicMiniHash(`${params.repoFullName}:${dt.id}:baseline`).slice(3)}`,
          technologyId: dt.id,
          technologyName: dt.name,
          title: tipTitle,
          rationale: `${dt.name} matched ${dt.matchedFiles.length} file(s) in ${params.repoFullName}, but this technology Brain currently has no active rules.`,
          suggestedInstruction: `Enforce error handling, input validation, and performance best practices across all ${dt.name} modules matched in ${params.repoFullName}.`,
          priority: 'recommended',
          targetLayers: ['Service'],
          sourceRepo: params.repoFullName,
          sourceScanLabel: params.scanLabel,
          status: 'pending',
          createdAt: nowIso,
        });
      }
    }
  }

  return {
    detectedTechnologies: params.detectedTechnologies,
    appliedRules: params.appliedRules,
    technologyOptimizations,
    enhancementTips,
    promptTokensBudgeted: params.promptTokensBudgeted ?? 0,
    routingSummary:
      params.routingSummary ||
      `Analyzed with ${params.detectedTechnologies.map((t) => t.name).join(', ') || 'default'} Brain context.`,
  };
}
