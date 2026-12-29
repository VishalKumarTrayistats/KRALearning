import path from 'path';

const RESOLVE_CANDIDATES = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
];

const MAX_CONFIG_CHARS = 32_000;
const MAX_CUSTOM_RULES = 25;
const MAX_PATTERN_LENGTH = 140;

function normalizePosix(p) {
  return path.posix.normalize(p.replace(/\\/g, '/')).replace(/^\.\//, '');
}

/**
 * Strips single-line (//) and multi-line comments and trailing commas from JSONC
 * (e.g. tsconfig.json / jsconfig.json) safely without evaluating code.
 */
function stripJsonCommentsAndTrailingCommas(raw) {
  let out = '';
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < raw.length && raw[i] !== '\n') i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out.replace(/,\s*([}\]])/g, '$1');
}

/**
 * Parses compilerOptions.baseUrl + compilerOptions.paths from tsconfig.json/jsconfig.json
 * and monorepo workspaces from package.json into deterministic path alias rewrite rules.
 */
export function parseTsConfigAliases(
  tsconfigRaw,
  packageJsonRaw,
  knownPaths,
) {
  const rules = [];
  const seen = new Set();

  const pushRule = (rawAlias, rawTarget, baseUrl) => {
    const isWildcard = rawAlias.endsWith('/*') || rawAlias.endsWith('*');
    const prefix = rawAlias.replace(/\*$/, '');
    const cleanedTarget = rawTarget.replace(/\*$/, '').replace(/^\.\//, '');
    const joinedTarget = baseUrl
      ? normalizePosix(path.posix.join(baseUrl, cleanedTarget))
      : normalizePosix(cleanedTarget);
    const targetPrefix = joinedTarget === '.' ? '' : joinedTarget.endsWith('/') ? joinedTarget : `${joinedTarget}${prefix.endsWith('/') ? '/' : ''}`;

    const key = `${prefix}=>${targetPrefix}`;
    if (!prefix || seen.has(key)) return;
    seen.add(key);
    rules.push({
      prefix,
      targetPrefix,
      isWildcard,
      rawAlias,
      rawTarget: joinedTarget,
    });
  };

  if (tsconfigRaw && tsconfigRaw.trim().length > 0) {
    try {
      const cleaned = stripJsonCommentsAndTrailingCommas(tsconfigRaw.slice(0, MAX_CONFIG_CHARS));
      const parsed = JSON.parse(cleaned);
      const baseUrl = normalizePosix(parsed.compilerOptions?.baseUrl || '').replace(/^\.$/, '');
      const pathsObj = parsed.compilerOptions?.paths || {};

      for (const [aliasKey, targets] of Object.entries(pathsObj)) {
        const list = Array.isArray(targets) ? targets : typeof targets === 'string' ? [targets] : [];
        for (const t of list.slice(0, 2)) {
          if (typeof t === 'string' && t.trim()) {
            pushRule(aliasKey.trim(), t.trim(), baseUrl);
          }
        }
      }

      if (baseUrl && baseUrl !== '.') {
        pushRule(`${baseUrl}/*`, `${baseUrl}/*`, '');
      }
    } catch {
      // Ignore malformed tsconfig.json safely
    }
  }

  // Fallback / monorepo workspaces from package.json
  if (packageJsonRaw && packageJsonRaw.trim().length > 0) {
    try {
      const pkg = JSON.parse(packageJsonRaw.slice(0, MAX_CONFIG_CHARS));

      // Node.js subpath imports ("#utils/*": "./src/utils/*")
      if (pkg.imports && typeof pkg.imports === 'object') {
        for (const [k, v] of Object.entries(pkg.imports)) {
          if (typeof v === 'string' && k.startsWith('#')) {
            pushRule(k, v, '');
          }
        }
      }

      const workspaceGlobs = Array.isArray(pkg.workspaces)
        ? pkg.workspaces
        : Array.isArray(pkg.workspaces?.packages)
          ? pkg.workspaces.packages
          : [];

      if (workspaceGlobs.length > 0 && knownPaths && knownPaths.length > 0) {
        const packageRoots = new Set();
        for (const g of workspaceGlobs) {
          const base = g.replace(/\/?\*.*$/, '').replace(/^\.\//, '');
          if (!base) continue;
          for (const kp of knownPaths) {
            const norm = normalizePosix(kp);
            if (norm.startsWith(`${base}/`)) {
              const segs = norm.split('/');
              if (segs.length >= 2) {
                packageRoots.add(`${segs[0]}/${segs[1]}`);
              }
            }
          }
        }
        for (const root of packageRoots) {
          const pkgName = root.split('/')[1];
          if (pkgName) {
            pushRule(`@${pkgName}/*`, `${root}/src/*`, '');
            pushRule(`${pkgName}/*`, `${root}/src/*`, '');
          }
        }
      }
    } catch {
      // Ignore malformed package.json safely
    }
  }

  // Common convention fallbacks if knownPaths contain src/ and no explicit @/ alias was defined
  if (
    knownPaths &&
    knownPaths.some((p) => normalizePosix(p).startsWith('src/')) &&
    !rules.some((r) => r.prefix === '@/')
  ) {
    pushRule('@/*', 'src/*', '');
    pushRule('~/*', 'src/*', '');
  }

  return rules.sort((a, b) => b.prefix.length - a.prefix.length);
}

/**
 * Extracts both relative (./, ../) and aliased (@/, ~/, #/, src/, packages/) import specifiers.
 */
export function extractModuleImportSpecifiers(content) {
  const specs = [];
  const seen = new Set();
  const esmRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  const reqRe = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  const dynRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (const re of [esmRe, reqRe, dynRe]) {
    let m;
    while ((m = re.exec(content)) !== null) {
      const spec = (m[1] || '').trim();
      if (!spec || seen.has(spec)) continue;
      if (
        spec.startsWith('.') ||
        spec.startsWith('@/') ||
        spec.startsWith('~/') ||
        spec.startsWith('#') ||
        spec.startsWith('src/') ||
        spec.startsWith('shared/') ||
        spec.startsWith('server/') ||
        spec.startsWith('@')
      ) {
        seen.add(spec);
        specs.push(spec);
      }
    }
  }
  return specs;
}

/**
 * Resolves relative OR tsconfig/workspace aliased imports against known repository paths.
 */
export function resolveModuleSpecifierWithAliases(
  fromFile,
  specifier,
  knownPaths,
  aliases,
) {
  const tryMatch = (rawBase) => {
    const clean = normalizePosix(rawBase).replace(/^\//, '');
    // Handle TS ESM .js -> .ts mapping (e.g. import './foo.js' when file is foo.ts)
    const strippedJs = clean.replace(/\.js$/i, '');
    const bases = strippedJs !== clean ? [clean, strippedJs] : [clean];

    for (const base of bases) {
      for (const suffix of RESOLVE_CANDIDATES) {
        const candidate = `${base}${suffix}`;
        if (knownPaths.has(candidate)) {
          return candidate;
        }
      }
    }
    return null;
  };

  if (specifier.startsWith('.')) {
    const dir = path.posix.dirname(normalizePosix(fromFile));
    const rawBase = path.posix.join(dir, specifier);
    return { resolved: tryMatch(rawBase), viaAlias: false };
  }

  for (const rule of aliases) {
    if (rule.isWildcard && specifier.startsWith(rule.prefix)) {
      const rest = specifier.slice(rule.prefix.length);
      const rewritten = `${rule.targetPrefix}${rest}`;
      const match = tryMatch(rewritten);
      if (match) return { resolved: match, viaAlias: true };
    } else if (!rule.isWildcard && specifier === rule.prefix) {
      const match = tryMatch(rule.targetPrefix);
      if (match) return { resolved: match, viaAlias: true };
    }
  }

  // Direct root-relative fallback (e.g. 'src/utils/auth' or 'shared/types')
  const direct = tryMatch(specifier);
  if (direct) return { resolved: direct, viaAlias: true };

  return { resolved: null, viaAlias: false };
}

function normalizeSeverity(val) {
  const lower = (val || '').trim().toLowerCase();
  if (
    lower === 'critical' ||
    lower === 'high' ||
    lower === 'medium' ||
    lower === 'low' ||
    lower === 'informational'
  ) {
    return lower;
  }
  return 'medium';
}

function normalizeCategory(val) {
  const lower = (val || '').trim().toLowerCase();
  const allowed = [
    'security',
    'reliability',
    'correctness',
    'scalability',
    'performance',
    'architecture',
    'maintainability',
    'code_style',
    'testing',
    'observability',
  ];
  return (allowed.includes(lower) ? lower : 'architecture');
}

function unquoteYamlScalar(raw) {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Parses a repository-level `.trayistats.yml` / `.trayistats.yaml` policy file
 * using a deterministic, dependency-free, injection-safe line parser.
 */
export function parseTrayistatsConfig(rawYaml) {
  const empty = {
    detected: false,
    strictMode: false,
    ignorePaths: [],
    protectedPaths: [],
    rules: [],
  };

  if (!rawYaml || !rawYaml.trim()) return empty;

  const lines = rawYaml.slice(0, MAX_CONFIG_CHARS).replace(/\r\n/g, '\n').split('\n');
  const ignorePaths = [];
  const protectedPaths = [];
  const rules = [];
  let strictMode = false;
  let minConfidence;

  let section = 'root';
  let currentRule = null;

  const flushRule = () => {
    if (!currentRule) return;
    const title = (currentRule.title || currentRule.id || '').trim();
    const instruction = (currentRule.instruction || title).trim();
    if (title && instruction && rules.length < MAX_CUSTOM_RULES) {
      rules.push({
        id: (currentRule.id || `custom-rule-${rules.length + 1}`)
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '-'),
        title: title.slice(0, 140),
        severity: normalizeSeverity(currentRule.severity),
        category: normalizeCategory(currentRule.category),
        pattern:
          currentRule.pattern && currentRule.pattern.length <= MAX_PATTERN_LENGTH
            ? currentRule.pattern
            : undefined,
        pathGlob: currentRule.pathGlob?.slice(0, 120),
        instruction: instruction.slice(0, 360),
      });
    }
    currentRule = null;
  };

  for (const rawLine of lines) {
    const commentStripped = rawLine.replace(/\s+#.*$/, '');
    const trimmed = commentStripped.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const indent = rawLine.length - rawLine.trimStart().length;

    if (indent === 0 && !trimmed.startsWith('-')) {
      flushRule();
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx === -1) continue;
      const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
      const val = unquoteYamlScalar(trimmed.slice(colonIdx + 1));

      if (key === 'strict_mode' || key === 'strictmode') {
        strictMode = val.toLowerCase() === 'true';
        section = 'root';
      } else if (key === 'min_confidence' || key === 'minconfidence') {
        const num = Number(val);
        if (Number.isFinite(num) && num >= 0.4 && num <= 0.95) {
          minConfidence = Number(num.toFixed(2));
        }
        section = 'root';
      } else if (key === 'ignore_paths' || key === 'ignorepaths' || key === 'ignore') {
        section = 'ignore_paths';
      } else if (key === 'protected_paths' || key === 'protectedpaths') {
        section = 'protected_paths';
      } else if (key === 'rules' || key === 'custom_rules') {
        section = 'rules';
      } else {
        section = 'root';
      }
      continue;
    }

    if (section === 'ignore_paths' && trimmed.startsWith('-')) {
      const val = unquoteYamlScalar(trimmed.slice(1));
      if (val && ignorePaths.length < 40) ignorePaths.push(val);
      continue;
    }

    if (section === 'protected_paths' && trimmed.startsWith('-')) {
      const val = unquoteYamlScalar(trimmed.slice(1));
      if (val && protectedPaths.length < 40) protectedPaths.push(val);
      continue;
    }

    if (section === 'rules') {
      if (trimmed.startsWith('-')) {
        flushRule();
        currentRule = {};
        const rest = trimmed.slice(1).trim();
        if (rest) {
          const ci = rest.indexOf(':');
          if (ci !== -1) {
            const k = rest.slice(0, ci).trim().toLowerCase();
            const v = unquoteYamlScalar(rest.slice(ci + 1));
            assignRuleField(currentRule, k, v);
          } else {
            currentRule.title = unquoteYamlScalar(rest);
            currentRule.instruction = unquoteYamlScalar(rest);
          }
        }
      } else if (currentRule) {
        const ci = trimmed.indexOf(':');
        if (ci !== -1) {
          const k = trimmed.slice(0, ci).trim().toLowerCase();
          const v = unquoteYamlScalar(trimmed.slice(ci + 1));
          assignRuleField(currentRule, k, v);
        }
      }
    }
  }

  flushRule();

  return {
    detected: true,
    strictMode,
    minConfidence,
    ignorePaths,
    protectedPaths,
    rules,
  };
}

function assignRuleField(rule, key, value) {
  if (!value) return;
  if (key === 'id') rule.id = value;
  else if (key === 'title' || key === 'name') rule.title = value;
  else if (key === 'severity') rule.severity = normalizeSeverity(value);
  else if (key === 'category') rule.category = normalizeCategory(value);
  else if (key === 'pattern' || key === 'match') rule.pattern = value;
  else if (key === 'path' || key === 'paths' || key === 'path_glob' || key === 'pathglob') {
    rule.pathGlob = value;
  } else if (key === 'instruction' || key === 'message' || key === 'description') {
    rule.instruction = value;
  }
}

/**
 * Simple safe glob matcher (* and **) without unbounded backtracking.
 */
export function matchesSimplePathGlob(filePath, globPattern) {
  const normPath = normalizePosix(filePath).toLowerCase();
  const normGlob = normalizePosix(globPattern).toLowerCase();
  if (!normGlob) return true;
  if (!normGlob.includes('*')) {
    return (
      normPath === normGlob ||
      normPath.startsWith(`${normGlob.replace(/\/$/, '')}/`) ||
      normPath.endsWith(`/${normGlob}`) ||
      normPath.includes(normGlob)
    );
  }
  const escaped = normGlob
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '::DOUBLE_STAR::')
    .replace(/\*/g, '[^/]*')
    .replace(/::DOUBLE_STAR::/g, '.*');
  try {
    return new RegExp(`^${escaped}$`).test(normPath);
  } catch {
    return false;
  }
}

function isSafeDeterministicRegex(pattern) {
  if (!pattern || pattern.length > MAX_PATTERN_LENGTH) return false;
  // Reject nested quantifiers that could trigger catastrophic backtracking (ReDoS)
  if (/(\+|\*|\{\d+,\})\s*\)?\s*(\+|\*|\?|\{)/.test(pattern)) return false;
  if (/\([^)]*\|[^)]*\)\+/.test(pattern)) return false;
  return true;
}

/**
 * Evaluates deterministic pattern-based rules from `.trayistats.yml` against files
 * and formats instruction-only rules into a compact AI policy block.
 */
export function evaluateCustomRepoRules(params) {
  const { config, prId, prNumber, repoId, repoName, files } = params;
  if (!config.detected || config.rules.length === 0) {
    return { findings: [], promptPolicyBlock: '' };
  }

  const findings = [];
  const now = new Date().toISOString();

  for (const rule of config.rules) {
    if (!rule.pattern || !isSafeDeterministicRegex(rule.pattern)) continue;
    let re;
    try {
      re = new RegExp(rule.pattern);
    } catch {
      continue;
    }

    for (const file of files) {
      if (rule.pathGlob && !matchesSimplePathGlob(file.path, rule.pathGlob)) continue;
      const lines = file.content.split('\n');
      let currentLine = 0;

      for (let i = 0; i < lines.length; i += 1) {
        const raw = lines[i];
        const hunk = /^@@\s+-\d+(?:,\d+)?\s+\+(\d+)/.exec(raw);
        if (hunk) {
          currentLine = Number(hunk[1]) - 1;
          continue;
        }
        if (/^(diff --git |index |--- |\+\+\+ )/.test(raw)) continue;
        if (raw.startsWith('-')) continue;
        currentLine = currentLine > 0 ? currentLine + 1 : i + 1;

        const cleanLine = raw.startsWith('+') || raw.startsWith(' ') ? raw.slice(1) : raw;
        if (re.test(cleanLine)) {
          findings.push({
            id: `policy-${rule.id}-${prNumber}-${findings.length + 1}`,
            prId,
            prNumber,
            repoId,
            repoName,
            severity: rule.severity,
            category: rule.category,
            title: `[.trayistats.yml] ${rule.title}`,
            description: `${rule.instruction} (Matched custom repository policy pattern in ${file.path} line ${currentLine}).`,
            whyItMatters:
              'Enforces repository-specific engineering invariants defined in .trayistats.yml.',
            evidence: cleanLine.trim().slice(0, 220),
            verificationStep: `Verify line ${currentLine} of ${file.path} complies with rule "${rule.id}".`,
            remediationEffort: 'quick_win',
            filePath: file.path,
            lineNumber: Math.max(1, currentLine),
            source: 'static_analysis',
            ruleOrigin: 'trayistats_yml',
            confidence: 0.94,
            status: 'open',
            isActionable: true,
            detectedAt: now,
          });
          break; // Max 1 finding per rule per file to avoid noise
        }
      }
    }
  }

  const promptLines = config.rules.map(
    (r, idx) =>
      `${idx + 1}. [${r.severity.toUpperCase()} · ${r.category}${r.pathGlob ? ` · paths: ${r.pathGlob}` : ''}] ${r.title}: ${r.instruction}`,
  );
  const promptPolicyBlock = [
    `REPOSITORY POLICY (.trayistats.yml${config.strictMode ? ' · STRICT MODE' : ''}):`,
    ...promptLines,
    ...(config.protectedPaths.length > 0
      ? [`Protected High-Risk Paths: ${config.protectedPaths.join(', ')}`]
      : []),
  ].join('\n');

  return { findings: findings.slice(0, 12), promptPolicyBlock };
}

/**
 * Extracts HTTP routes (and whether an auth/rbac middleware is attached) and database
 * tables/models from repository source files for the cached Repo Intelligence Profile.
 */
export function buildRepoIntelligenceProfile(params) {
  const routeInventory = [];
  const dbSchemaTables = [];
  const seenRoutes = new Set();
  const seenTables = new Set();

  const routeRe =
    /\b(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]\s*,([^\n;]{0,160})/gi;
  const authTokenRe =
    /\b(auth|requireAuth|authenticate|verifyToken|verifyJwt|requireRole|rbac|guard|protect|session|adminOnly)\b/i;

  const prismaModelRe = /^\s*model\s+([A-Z][A-Za-z0-9_]*)\s*\{/gm;
  const sqlTableRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?([A-Za-z0-9_.-]+)[`"\]]?/gi;
  const drizzleTableRe = /\b(?:pgTable|mysqlTable|sqliteTable)\s*\(\s*['"`]([A-Za-z0-9_]+)['"`]/g;
  const mongooseModelRe = /\bmongoose\.model\s*\(\s*['"`]([A-Za-z0-9_]+)['"`]/g;

  for (const file of params.sourceFiles) {
    const content = file.content || '';

    let rm;
    routeRe.lastIndex = 0;
    while ((rm = routeRe.exec(content)) !== null) {
      const method = rm[1].toUpperCase();
      const routePath = rm[2];
      const trailing = rm[3] || '';
      const key = `${method}:${routePath}:${file.path}`;
      if (!seenRoutes.has(key) && routeInventory.length < 24) {
        seenRoutes.add(key);
        routeInventory.push({
          method,
          path: routePath,
          filePath: file.path,
          hasAuthMiddleware: authTokenRe.test(trailing),
        });
      }
    }

    for (const re of [prismaModelRe, sqlTableRe, drizzleTableRe, mongooseModelRe]) {
      re.lastIndex = 0;
      let tm;
      while ((tm = re.exec(content)) !== null) {
        const name = tm[1];
        const key = `${name.toLowerCase()}::${file.path}`;
        if (name && !seenTables.has(key) && dbSchemaTables.length < 24) {
          seenTables.add(key);
          dbSchemaTables.push({ name, filePath: file.path });
        }
      }
    }
  }

  const resolvedAliases = params.aliases.slice(0, 10).map((a) => ({
    alias: a.rawAlias,
    target: a.rawTarget,
  }));

  const protectedPathsMatched = (params.touchedPaths || []).filter((tp) =>
    params.trayistatsConfig.protectedPaths.some((glob) => matchesSimplePathGlob(tp, glob)),
  );

  const unguardedWriteRoutes = routeInventory.filter(
    (r) => !r.hasAuthMiddleware && (r.method === 'POST' || r.method === 'PUT' || r.method === 'PATCH' || r.method === 'DELETE'),
  );

  const promptParts = [
    resolvedAliases.length > 0
      ? `Path Aliases (${params.aliasResolvedImportsCount} resolved): ${resolvedAliases.map((a) => `${a.alias}->${a.target}`).join(', ')}`
      : null,
    dbSchemaTables.length > 0
      ? `Detected DB Tables/Models: ${dbSchemaTables.slice(0, 12).map((t) => t.name).join(', ')}`
      : null,
    routeInventory.length > 0
      ? `Detected HTTP Routes: ${routeInventory.length} (${unguardedWriteRoutes.length} mutating route(s) without visible inline auth middleware)`
      : null,
    params.trayistatsConfig.detected
      ? `.trayistats.yml Policy: ${params.trayistatsConfig.rules.length} custom rule(s), ${params.trayistatsConfig.protectedPaths.length} protected path(s), ${params.trayistatsConfig.ignorePaths.length} ignored path(s)`
      : null,
  ].filter(Boolean);

  return {
    resolvedAliases,
    aliasResolvedImportsCount: params.aliasResolvedImportsCount,
    routeInventory,
    dbSchemaTables,
    customPolicyDetected: params.trayistatsConfig.detected,
    customRulesCount: params.trayistatsConfig.rules.length,
    ignoredPathsCount: params.trayistatsConfig.ignorePaths.length,
    protectedPathsMatched,
    promptDigest: promptParts.join('\n'),
  };
}
