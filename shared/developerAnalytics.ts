import type {
  CanonicalCodeLanguage,
  DeveloperCoachingPlan,
  DeveloperLanguageProfile,
  DeveloperPrFileDiff,
  DeveloperPrWorkItem,
  DeveloperProfile,
  DeveloperSkillAxis,
  DeveloperTechImprovement,
  PullRequest,
  ReviewFinding,
  TeamMember,
} from './types';

const SHORT_LABELS: Record<CanonicalCodeLanguage, string> = {
  'JavaScript / TypeScript': 'JS / TS',
  'SQL & Database': 'SQL / DB',
  'React & Frontend UI': 'React UI',
  'Architecture & Config': 'Arch / Cfg',
  Python: 'Python',
  Go: 'Go',
};

const EMBEDDED_SQL_REGEX =
  /\b(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(?:UNIQUE\s+)?INDEX|ALTER\s+TABLE|WHERE\s+\w+|JOIN\s+\w+|pool\.request\(\)|db\.query|sequelize|prisma|mongoose|mssql|sql\s+injection)\b/i;

const REACT_SIGNAL_REGEX =
  /\b(useEffect|useState|useMemo|useCallback|React\.FC|createRoot|jsx|tsx)\b|<[A-Z][A-Za-z0-9]*[\s/>]/;

export function detectCodeLanguages(params: {
  filePath?: string;
  codeOrPatch?: string;
  findingTitle?: string;
}): CanonicalCodeLanguage[] {
  const path = (params.filePath || '').trim().toLowerCase();
  const body = `${params.codeOrPatch || ''}\n${params.findingTitle || ''}`;
  const langs = new Set<CanonicalCodeLanguage>();

  const isPureSql = /\.(sql|ddl|dml|prisma|psql|tsql)$/.test(path);
  const isReactFile = /\.(tsx|jsx|css|scss|less|html|vue|svelte)$/.test(path);
  const isJsTsFile = /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(path);
  const isPythonFile = /\.py$/.test(path);
  const isGoFile = /\.go$/.test(path);
  const isConfigFile =
    /\.(json|ya?ml|toml|env|md|dockerfile|tf|hcl|sh)$/.test(path) ||
    /(^|\/)(dockerfile|makefile|\.eslintrc|tsconfig|vite\.config|package\.json)/i.test(path);

  if (isPureSql) {
    langs.add('SQL & Database');
    return Array.from(langs);
  }

  if (isReactFile) {
    langs.add('React & Frontend UI');
  }
  if (isJsTsFile) {
    langs.add('JavaScript / TypeScript');
  }
  if (isPythonFile) {
    langs.add('Python');
  }
  if (isGoFile) {
    langs.add('Go');
  }
  if (isConfigFile && langs.size === 0) {
    langs.add('Architecture & Config');
  }

  if (EMBEDDED_SQL_REGEX.test(body)) {
    langs.add('SQL & Database');
  }

  if (!isReactFile && isJsTsFile && REACT_SIGNAL_REGEX.test(body)) {
    langs.add('React & Frontend UI');
  }

  if (langs.size === 0) {
    langs.add('JavaScript / TypeScript');
  }

  return Array.from(langs);
}

function proficiencyTierForScore(
  score: number,
): 'Expert' | 'Proficient' | 'Developing' | 'Focus Area' {
  if (score >= 88) return 'Expert';
  if (score >= 75) return 'Proficient';
  if (score >= 60) return 'Developing';
  return 'Focus Area';
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizeIdentity(val: string): string {
  return (val || '').trim().toLowerCase().replace(/^@/, '');
}

function initialsFromName(name: string): string {
  const parts = (name || 'Dev').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return (name || 'DV').slice(0, 2).toUpperCase();
}

function defaultImprovementForLanguage(
  language: CanonicalCodeLanguage,
  idx: number,
): DeveloperTechImprovement {
  if (language === 'SQL & Database') {
    return {
      id: `imp-sql-${idx}`,
      technology: 'SQL & Database',
      priority: 'high',
      title: 'Enforce Parameterized Queries & Targeted Column Projections',
      observedPattern:
        'Queries risk string interpolation or broad SELECT * scans without explicit index alignment.',
      whyImprove:
        'Parameterized bindings eliminate SQL injection risk and let the database reuse compiled execution plans with lower CPU and I/O overhead.',
      recommendedPractice:
        'Bind all user/tenant parameters via `@param` or `$1` placeholders, select only needed columns, and back frequent filters with composite indexes.',
      currentPatternExample:
        'const rows = await db.query(`SELECT * FROM orders WHERE tenant_id = \'${tenantId}\'`);',
      recommendedPatternExample:
        'const rows = await db.query("SELECT id, status, total FROM orders WHERE tenant_id = $1 LIMIT 100", [tenantId]);',
      actionItems: [
        'Audit dynamic SQL builders and replace string interpolation with parameter bindings.',
        'Replace SELECT * with explicit column lists and bounded LIMIT/OFFSET or keyset pagination.',
        'Verify composite indexes exist for multi-column WHERE + ORDER BY clauses.',
      ],
    };
  }

  if (language === 'React & Frontend UI') {
    return {
      id: `imp-react-${idx}`,
      technology: 'React & Frontend UI',
      priority: 'medium',
      title: 'Eliminate O(n²) Render Lookups & Guard Async Effect Cleanup',
      observedPattern:
        'Repeated array lookups inside render loops or uncancelled async effects can cause jank and stale state updates.',
      whyImprove:
        'Pre-indexing lookup maps and aborting stale fetches keep frames responsive under large datasets and prevent race conditions.',
      recommendedPractice:
        'Memoize `Map` indexes with `useMemo` and pass an `AbortController` signal to data-fetching effects.',
      currentPatternExample:
        'orders.map(o => ({ ...o, customer: customers.find(c => c.id === o.customerId) }))',
      recommendedPatternExample:
        'const byId = useMemo(() => new Map(customers.map(c => [c.id, c])), [customers]); orders.map(o => ({ ...o, customer: byId.get(o.customerId) }))',
      actionItems: [
        'Replace nested `.find()` calls inside `.map()` render paths with `useMemo` Map lookups.',
        'Add `AbortController` cleanup to async `useEffect` hooks.',
      ],
    };
  }

  return {
    id: `imp-jsts-${idx}`,
    technology: language,
    priority: 'medium',
    title: 'Harden Async Boundaries, Timeouts & Input Validation',
    observedPattern:
      'Service handlers can improve resilience against hung downstream requests and malformed payloads.',
    whyImprove:
      'Explicit timeout budgets and schema validation prevent thread/socket exhaustion and fail fast with clear diagnostics.',
    recommendedPractice:
      'Validate inbound payloads with strict schemas (Zod) and bound every outbound call with `AbortSignal.timeout(5000)`.',
    currentPatternExample:
      'const res = await fetch(endpoint, { method: "POST", body: JSON.stringify(req.body) });',
    recommendedPatternExample:
      'const payload = OrderSchema.parse(req.body);\nconst res = await fetch(endpoint, { method: "POST", body: JSON.stringify(payload), signal: AbortSignal.timeout(5000) });',
    actionItems: [
      'Validate request inputs at controller boundaries before passing them to services.',
      'Attach explicit timeout signals and structured error context to every external network call.',
    ],
  };
}

export function buildDeveloperProfiles(params: {
  teamMembers: TeamMember[];
  pullRequests: PullRequest[];
  findings: ReviewFinding[];
}): DeveloperProfile[] {
  const { teamMembers, pullRequests, findings } = params;

  const findingsByPr = new Map<string, ReviewFinding[]>();
  for (const f of findings) {
    const list = findingsByPr.get(f.prId) ?? [];
    list.push(f);
    findingsByPr.set(f.prId, list);
  }

  // Group candidate developers starting from teamMembers + any PR authors not in teamMembers
  interface DevSeed {
    id: string;
    name: string;
    email: string;
    initials: string;
    role: TeamMember['role'];
    avatarTone: TeamMember['avatarTone'];
    member?: TeamMember;
    prs: PullRequest[];
  }

  const devSeeds: DevSeed[] = teamMembers.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    initials: m.initials || initialsFromName(m.name),
    role: m.role,
    avatarTone: m.avatarTone,
    member: m,
    prs: [],
  }));

  const findSeedForPr = (pr: PullRequest): DevSeed | undefined => {
    const authorNorm = normalizeIdentity(pr.authorName);
    if (!authorNorm) return undefined;
    return devSeeds.find((s) => {
      const nameNorm = normalizeIdentity(s.name);
      const emailPrefix = normalizeIdentity(s.email.split('@')[0] || '');
      const handleNorm = normalizeIdentity(s.member?.handle || '');
      return (
        nameNorm === authorNorm ||
        (handleNorm && handleNorm === authorNorm) ||
        (emailPrefix && emailPrefix === authorNorm)
      );
    });
  };

  for (const pr of pullRequests) {
    const existing = findSeedForPr(pr);
    if (existing) {
      existing.prs.push(pr);
    } else if (pr.authorName?.trim()) {
      const slug = normalizeIdentity(pr.authorName).replace(/[^a-z0-9]+/g, '-');
      const prTone = (pr as PullRequest & { authorAvatarTone?: TeamMember['avatarTone'] })
        .authorAvatarTone;
      devSeeds.push({
        id: `dev-${slug || pr.id}`,
        name: pr.authorName.trim(),
        email: `${slug || 'developer'}@workspace.local`,
        initials: pr.authorInitials || initialsFromName(pr.authorName),
        role: 'Developer',
        avatarTone: prTone || 'blue',
        prs: [pr],
      });
    }
  }

  // First pass: build raw profiles so we can compute the team benchmark average
  const rawProfiles = devSeeds.map((seed) => {
    // Sort PRs chronologically ascending to calculate per-PR deltas, then reverse for newest-first
    const chronoPrs = [...seed.prs].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );

    const devFindings: ReviewFinding[] = [];
    for (const pr of chronoPrs) {
      const prFindings = findingsByPr.get(pr.id) ?? [];
      devFindings.push(...prFindings);
    }

    const prWorkItemsAsc: DeveloperPrWorkItem[] = chronoPrs.map((pr, idx) => {
      const prFindings = findingsByPr.get(pr.id) ?? [];
      const openFindings = prFindings.filter((f) => f.status === 'open');
      const openCritHigh = openFindings.filter(
        (f) => f.severity === 'critical' || f.severity === 'high',
      );

      const fileDiffs: DeveloperPrFileDiff[] = (pr.files || []).map((file) => {
        const fileFindings = prFindings.filter(
          (f) =>
            f.filePath === file.path ||
            file.path.endsWith(`/${f.filePath}`) ||
            f.filePath.endsWith(`/${file.path}`),
        );
        const langTitle = fileFindings.map((f) => f.title).join(' ');
        const languages = detectCodeLanguages({
          filePath: file.path,
          codeOrPatch: file.patch || '',
          findingTitle: langTitle,
        });
        return {
          path: file.path,
          additions: file.additions,
          deletions: file.deletions,
          languages,
          patch: file.patch || '',
        };
      });

      const langsSet = new Set<CanonicalCodeLanguage>();
      for (const fd of fileDiffs) {
        fd.languages.forEach((l) => langsSet.add(l));
      }
      for (const f of prFindings) {
        detectCodeLanguages({
          filePath: f.filePath,
          codeOrPatch: `${f.suggestedFixBefore || ''}\n${f.suggestedFixAfter || ''}`,
          findingTitle: `${f.title} ${f.description}`,
        }).forEach((l) => langsSet.add(l));
      }
      if (langsSet.size === 0) {
        langsSet.add('JavaScript / TypeScript');
      }

      const prevScore = idx > 0 ? chronoPrs[idx - 1].qualityScore : null;
      return {
        prId: pr.id,
        prNumber: pr.prNumber,
        title: pr.title,
        repoName: pr.repoName,
        repoFullName: pr.repoFullName || pr.repoName,
        sourceBranch: pr.sourceBranch,
        targetBranch: pr.targetBranch,
        createdAt: pr.createdAt,
        qualityScore: pr.qualityScore,
        scoreDeltaFromPrevPr: prevScore !== null ? pr.qualityScore - prevScore : null,
        reviewStatus: pr.reviewStatus,
        outcome: pr.outcome,
        filesChanged: pr.filesChanged || fileDiffs.length,
        additions: pr.additions,
        deletions: pr.deletions,
        linesChanged: pr.additions + pr.deletions,
        languagesTouched: Array.from(langsSet),
        findingsCount: prFindings.length,
        openFindingsCount: openFindings.length,
        openCriticalHighCount: openCritHigh.length,
        summary: pr.summary,
        fileDiffs,
        findings: prFindings,
      };
    });

    const prWorkItems = [...prWorkItemsAsc].reverse();

    const totalPrs = chronoPrs.length;
    const totalFilesChanged = chronoPrs.reduce(
      (sum, p) => sum + (p.filesChanged || p.files?.length || 0),
      0,
    );
    const totalAdditions = chronoPrs.reduce((sum, p) => sum + (p.additions || 0), 0);
    const totalDeletions = chronoPrs.reduce((sum, p) => sum + (p.deletions || 0), 0);
    const totalLinesChanged = totalAdditions + totalDeletions;

    const avgQualityScore =
      totalPrs > 0
        ? Math.round(chronoPrs.reduce((sum, p) => sum + p.qualityScore, 0) / totalPrs)
        : seed.member?.avgScore || 0;

    const scoreTrendDelta =
      totalPrs >= 2
        ? chronoPrs[totalPrs - 1].qualityScore - chronoPrs[0].qualityScore
        : 0;

    const cleanPasses = chronoPrs.filter(
      (p) => p.outcome === 'approved' || p.qualityScore >= 85,
    ).length;
    const cleanPassRatePct = totalPrs > 0 ? Math.round((cleanPasses / totalPrs) * 100) : 0;

    const nonFalsePositiveFindings = devFindings.filter((f) => f.status !== 'false_positive');
    const totalFindingsCount = nonFalsePositiveFindings.length;
    const openFindingsCount = nonFalsePositiveFindings.filter((f) => f.status === 'open').length;
    const resolvedFindingsCount = nonFalsePositiveFindings.filter(
      (f) => f.status === 'resolved',
    ).length;
    const criticalOrHighOpenCount = nonFalsePositiveFindings.filter(
      (f) => f.status === 'open' && (f.severity === 'critical' || f.severity === 'high'),
    ).length;

    const resolutionRatePct =
      totalFindingsCount > 0
        ? Math.round((resolvedFindingsCount / totalFindingsCount) * 100)
        : 100;

    const defectDensityPer100Lines =
      totalLinesChanged > 0
        ? Number(((totalFindingsCount / totalLinesChanged) * 100).toFixed(2))
        : 0;

    // Overall efficiency blends PR quality (60%), clean pass rate (20%), resolution discipline (20%)
    const rawEfficiency =
      totalPrs > 0
        ? avgQualityScore * 0.62 +
          cleanPassRatePct * 0.18 +
          resolutionRatePct * 0.2 -
          criticalOrHighOpenCount * 4
        : seed.member?.avgScore || 0;
    const overallEfficiencyScore = clampScore(rawEfficiency);

    // Language breakdown
    const langAcc = new Map<
      CanonicalCodeLanguage,
      {
        prIds: Set<string>;
        prScoreSum: number;
        prScoreCount: number;
        filesTouched: number;
        additions: number;
        deletions: number;
        findings: ReviewFinding[];
      }
    >();

    const ensureLang = (lang: CanonicalCodeLanguage) => {
      let bucket = langAcc.get(lang);
      if (!bucket) {
        bucket = {
          prIds: new Set<string>(),
          prScoreSum: 0,
          prScoreCount: 0,
          filesTouched: 0,
          additions: 0,
          deletions: 0,
          findings: [],
        };
        langAcc.set(lang, bucket);
      }
      return bucket;
    };

    for (const item of prWorkItemsAsc) {
      for (const lang of item.languagesTouched) {
        const b = ensureLang(lang);
        if (!b.prIds.has(item.prId)) {
          b.prIds.add(item.prId);
          b.prScoreSum += item.qualityScore;
          b.prScoreCount += 1;
        }
      }
      for (const fd of item.fileDiffs) {
        for (const lang of fd.languages) {
          const b = ensureLang(lang);
          b.filesTouched += 1;
          b.additions += fd.additions;
          b.deletions += fd.deletions;
        }
      }
      for (const f of item.findings) {
        if (f.status === 'false_positive') continue;
        const langs = detectCodeLanguages({
          filePath: f.filePath,
          codeOrPatch: `${f.suggestedFixBefore || ''}\n${f.suggestedFixAfter || ''}`,
          findingTitle: `${f.title} ${f.description}`,
        });
        for (const lang of langs) {
          ensureLang(lang).findings.push(f);
        }
      }
    }

    const languageProfiles: DeveloperLanguageProfile[] = Array.from(langAcc.entries())
      .map(([language, b]) => {
        const linesChanged = b.additions + b.deletions;
        const openCount = b.findings.filter((f) => f.status === 'open').length;
        const critHighCount = b.findings.filter(
          (f) => f.severity === 'critical' || f.severity === 'high',
        ).length;
        const baseScore = b.prScoreCount > 0 ? b.prScoreSum / b.prScoreCount : avgQualityScore || 80;
        const penalty = openCount * 5 + critHighCount * 3;
        const resolvedBonus = b.findings.some((f) => f.status === 'resolved') ? 4 : 0;
        const efficiencyScore = clampScore(baseScore - penalty + resolvedBonus);

        const watchAreas = Array.from(
          new Set(
            b.findings
              .filter((f) => f.status === 'open' || f.severity === 'critical' || f.severity === 'high')
              .map((f) => f.title),
          ),
        ).slice(0, 3);

        const strengths: string[] = [];
        if (efficiencyScore >= 85) {
          strengths.push(`Consistent high-quality delivery (${efficiencyScore}/100) in ${language}`);
        }
        if (openCount === 0 && b.prIds.size > 0) {
          strengths.push(`Zero unresolved ${SHORT_LABELS[language]} findings across ${b.prIds.size} PR(s)`);
        }
        if (b.findings.some((f) => f.status === 'resolved')) {
          strengths.push(`Fast turnaround resolving ${SHORT_LABELS[language]} review feedback`);
        }
        if (strengths.length === 0) {
          strengths.push(`Active contributor across ${b.prIds.size} ${SHORT_LABELS[language]} PR(s)`);
        }

        return {
          language,
          shortLabel: SHORT_LABELS[language],
          efficiencyScore,
          proficiencyTier: proficiencyTierForScore(efficiencyScore),
          prsTouched: b.prIds.size,
          filesTouched: Math.max(b.filesTouched, b.prIds.size),
          additions: b.additions,
          deletions: b.deletions,
          linesChanged,
          findingsCount: b.findings.length,
          openFindingsCount: openCount,
          criticalHighCount: critHighCount,
          defectDensityPer100Lines:
            linesChanged > 0 ? Number(((b.findings.length / linesChanged) * 100).toFixed(2)) : 0,
          strengths,
          watchAreas,
        };
      })
      .sort((a, b) => b.prsTouched - a.prsTouched || b.efficiencyScore - a.efficiencyScore);

    // 6-Axis Skill Matrix
    type PrWithBreakdown = PullRequest & {
      scoreBreakdown?: {
        security?: number;
        performance?: number;
        maintainability?: number;
        reliability?: number;
        bestPractices?: number;
      };
    };
    const avgAxis = (
      selector: (p: PrWithBreakdown) => number | undefined,
      fallback: number,
    ): number => {
      const vals = (chronoPrs as PrWithBreakdown[])
        .map(selector)
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      if (vals.length === 0) return clampScore(fallback);
      return clampScore(vals.reduce((s, v) => s + v, 0) / vals.length);
    };

    const fallbackBase = avgQualityScore || 80;
    const skillAxes: DeveloperSkillAxis[] = [
      {
        key: 'security',
        label: 'Security & Safety',
        score: avgAxis((p) => p.scoreBreakdown?.security, fallbackBase),
        benchmarkScore: 84,
      },
      {
        key: 'performance',
        label: 'Performance & SQL',
        score: avgAxis((p) => p.scoreBreakdown?.performance, fallbackBase),
        benchmarkScore: 82,
      },
      {
        key: 'reliability',
        label: 'Reliability & Resilience',
        score: avgAxis((p) => p.scoreBreakdown?.reliability, fallbackBase),
        benchmarkScore: 83,
      },
      {
        key: 'maintainability',
        label: 'Maintainability',
        score: avgAxis((p) => p.scoreBreakdown?.maintainability, fallbackBase),
        benchmarkScore: 84,
      },
      {
        key: 'bestPractices',
        label: 'Architecture & Standards',
        score: avgAxis((p) => p.scoreBreakdown?.bestPractices, fallbackBase),
        benchmarkScore: 82,
      },
      {
        key: 'delivery',
        label: 'Clean PR Delivery',
        score: clampScore(totalPrs > 0 ? cleanPassRatePct * 0.6 + resolutionRatePct * 0.4 : fallbackBase),
        benchmarkScore: 85,
      },
    ];

    // Personalized Tech Improvements grounded in real findings + language fallbacks
    const techImprovements: DeveloperTechImprovement[] = [];
    const seenTitles = new Set<string>();
    const prioritizedFindings = [...nonFalsePositiveFindings].sort((a, b) => {
      const sevRank = { critical: 5, high: 4, medium: 3, low: 2, informational: 1 };
      return (sevRank[b.severity] || 0) - (sevRank[a.severity] || 0);
    });

    for (const f of prioritizedFindings) {
      if (techImprovements.length >= 4) break;
      const key = f.title.trim().toLowerCase();
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);

      const detected = detectCodeLanguages({
        filePath: f.filePath,
        codeOrPatch: `${f.suggestedFixBefore || ''}\n${f.suggestedFixAfter || ''}`,
        findingTitle: `${f.title} ${f.description}`,
      });
      const primaryTech = detected.includes('SQL & Database')
        ? 'SQL & Database'
        : detected[0] || 'JavaScript / TypeScript';

      const fallbackImp = defaultImprovementForLanguage(primaryTech, techImprovements.length + 1);
      techImprovements.push({
        id: `imp-${f.id}`,
        technology: primaryTech,
        priority:
          f.severity === 'critical' || f.severity === 'high'
            ? 'high'
            : f.severity === 'medium'
              ? 'medium'
              : 'growth',
        title: f.title,
        observedPattern: f.description || fallbackImp.observedPattern,
        whyImprove: f.whyItMatters || fallbackImp.whyImprove,
        recommendedPractice:
          f.codeComparison?.newCodeScenario || fallbackImp.recommendedPractice,
        currentPatternExample:
          (f.suggestedFixBefore && f.suggestedFixBefore.trim().length > 10
            ? f.suggestedFixBefore.trim()
            : fallbackImp.currentPatternExample),
        recommendedPatternExample:
          (f.suggestedFixAfter && f.suggestedFixAfter.trim().length > 10
            ? f.suggestedFixAfter.trim()
            : fallbackImp.recommendedPatternExample),
        actionItems: [
          `Review ${f.filePath} and enforce this pattern on upcoming ${SHORT_LABELS[primaryTech]} pull requests.`,
          ...fallbackImp.actionItems.slice(0, 2),
        ],
      });
    }

    if (techImprovements.length === 0) {
      const targetLang = languageProfiles[0]?.language || 'JavaScript / TypeScript';
      techImprovements.push(defaultImprovementForLanguage(targetLang, 1));
    }

    const lastActiveAt =
      prWorkItems[0]?.createdAt || seed.member?.lastActivity || new Date().toISOString();

    return {
      id: seed.id,
      name: seed.name,
      email: seed.email,
      initials: seed.initials,
      role: seed.role,
      avatarTone: seed.avatarTone,
      overallEfficiencyScore,
      avgQualityScore,
      scoreTrendDelta,
      vsTeamBenchmarkDelta: 0,
      cleanPassRatePct,
      resolutionRatePct,
      totalPrs,
      totalFilesChanged,
      totalAdditions,
      totalDeletions,
      totalLinesChanged,
      defectDensityPer100Lines,
      totalFindingsCount,
      openFindingsCount,
      resolvedFindingsCount,
      criticalOrHighOpenCount,
      primaryLanguages: languageProfiles.slice(0, 3).map((l) => l.language),
      languageProfiles,
      skillAxes,
      prWorkItems,
      techImprovements,
      lastActiveAt,
    };
  });

  // Compute team benchmark delta across active developers
  const activeScores = rawProfiles
    .filter((p) => p.overallEfficiencyScore > 0)
    .map((p) => p.overallEfficiencyScore);
  const teamAvg =
    activeScores.length > 0
      ? Math.round(activeScores.reduce((s, v) => s + v, 0) / activeScores.length)
      : 80;

  return rawProfiles
    .map((p) => ({
      ...p,
      vsTeamBenchmarkDelta: p.overallEfficiencyScore > 0 ? p.overallEfficiencyScore - teamAvg : 0,
    }))
    .sort((a, b) => b.totalPrs - a.totalPrs || b.overallEfficiencyScore - a.overallEfficiencyScore);
}

export function buildDeterministicCoachingPlan(
  dev: DeveloperProfile,
): DeveloperCoachingPlan {
  const focusLanguages =
    dev.languageProfiles.length > 0
      ? dev.languageProfiles
      : [
          {
            language: 'JavaScript / TypeScript' as CanonicalCodeLanguage,
            shortLabel: 'JS / TS',
            efficiencyScore: dev.overallEfficiencyScore || 80,
            proficiencyTier: proficiencyTierForScore(dev.overallEfficiencyScore || 80),
            prsTouched: dev.totalPrs,
            filesTouched: dev.totalFilesChanged,
            additions: dev.totalAdditions,
            deletions: dev.totalDeletions,
            linesChanged: dev.totalLinesChanged,
            findingsCount: dev.totalFindingsCount,
            openFindingsCount: dev.openFindingsCount,
            criticalHighCount: dev.criticalOrHighOpenCount,
            defectDensityPer100Lines: dev.defectDensityPer100Lines,
            strengths: ['Steady PR contribution cadence'],
            watchAreas: [],
          },
          {
            language: 'SQL & Database' as CanonicalCodeLanguage,
            shortLabel: 'SQL / DB',
            efficiencyScore: dev.overallEfficiencyScore || 80,
            proficiencyTier: proficiencyTierForScore(dev.overallEfficiencyScore || 80),
            prsTouched: 0,
            filesTouched: 0,
            additions: 0,
            deletions: 0,
            linesChanged: 0,
            findingsCount: 0,
            openFindingsCount: 0,
            criticalHighCount: 0,
            defectDensityPer100Lines: 0,
            strengths: ['Ready for indexed query review coverage'],
            watchAreas: [],
          },
        ];

  const topStrengths: string[] = [
    `Overall engineering efficiency of ${dev.overallEfficiencyScore}/100 with ${dev.avgQualityScore}/100 average PR quality across ${dev.totalPrs} PR(s).`,
    ...focusLanguages
      .slice(0, 2)
      .map(
        (l) =>
          `${l.language}: ${l.efficiencyScore}/100 (${l.proficiencyTier}) across ${l.prsTouched} PR(s) and ${l.linesChanged} changed lines.`,
      ),
  ];

  if (dev.scoreTrendDelta > 0) {
    topStrengths.push(
      `Strong upward quality trajectory (+${dev.scoreTrendDelta} pts from earliest to latest PR).`,
    );
  }

  const languageFocusAreas = focusLanguages.slice(0, 4).map((l) => ({
    language: l.language,
    currentAssessment: `${l.efficiencyScore}/100 (${l.proficiencyTier}) · ${l.openFindingsCount} open finding(s) across ${l.prsTouched} PR(s).`,
    nextMilestone:
      l.watchAreas.length > 0
        ? `Eliminate recurring "${l.watchAreas[0]}" patterns to reach sustained Expert (88+) mastery.`
        : `Deepen advanced resilience, indexing, and automated edge-case test coverage in ${l.language}.`,
  }));

  const weeklyPracticeGoals: string[] = [
    ...dev.techImprovements.slice(0, 2).map((imp) => `${imp.technology}: ${imp.recommendedPractice}`),
    'Run a quick pre-PR self-checklist covering input validation, SQL parameterization, and bounded async timeouts.',
    'Pair every bug fix or performance optimization with a targeted regression unit test.',
  ].slice(0, 4);

  const watchLangList = focusLanguages
    .filter((l) => l.openFindingsCount > 0 || l.watchAreas.length > 0)
    .map((l) => l.language);

  return {
    developerName: dev.name,
    executiveSummary: `${dev.name} maintains an overall engineering efficiency score of ${dev.overallEfficiencyScore}/100 across ${dev.totalPrs} reviewed PR(s) (${dev.cleanPassRatePct}% clean-pass rate, ${dev.resolutionRatePct}% finding resolution rate). ${
      watchLangList.length > 0
        ? `Focusing on ${watchLangList.join(' and ')} patterns will further strengthen first-pass review quality.`
        : 'Quality trends are strong; next growth levers are architectural scalability and proactive edge-case testing.'
    }`,
    topStrengths,
    languageFocusAreas,
    weeklyPracticeGoals,
    generatedByModel: 'staff-engineering-analyzer',
    generatedAt: new Date().toISOString(),
  };
}

export function buildDeveloperMarkdownReport(
  dev: DeveloperProfile,
  coaching?: DeveloperCoachingPlan | null,
): string {
  const plan = coaching || buildDeterministicCoachingPlan(dev);
  const lines: string[] = [
    `# Developer Engineering Performance & Technology Growth Report — ${dev.name}`,
    '',
    `- **Role:** ${dev.role}`,
    `- **Overall Efficiency Score:** ${dev.overallEfficiencyScore}/100 (${dev.vsTeamBenchmarkDelta >= 0 ? '+' : ''}${dev.vsTeamBenchmarkDelta} vs team benchmark)`,
    `- **Average PR Quality:** ${dev.avgQualityScore}/100 (Trend: ${dev.scoreTrendDelta >= 0 ? '+' : ''}${dev.scoreTrendDelta} pts)`,
    `- **Clean Pass Rate:** ${dev.cleanPassRatePct}% | **Resolution Rate:** ${dev.resolutionRatePct}%`,
    `- **PRs Analyzed:** ${dev.totalPrs} | **Lines Changed:** +${dev.totalAdditions} / -${dev.totalDeletions} | **Defect Density:** ${dev.defectDensityPer100Lines}/100 lines`,
    '',
    '## Executive Summary',
    plan.executiveSummary,
    '',
    '## Language & Stack Proficiency',
    ...dev.languageProfiles.map(
      (l) =>
        `- **${l.language}** — ${l.efficiencyScore}/100 (${l.proficiencyTier}) · ${l.prsTouched} PR(s), ${l.filesTouched} file(s), ${l.openFindingsCount} open finding(s)`,
    ),
    '',
    '## 6-Axis Engineering Skill Matrix',
    ...dev.skillAxes.map(
      (axis) => `- **${axis.label}:** ${axis.score}/100 (Team Benchmark: ${axis.benchmarkScore}/100)`,
    ),
    '',
    '## Recommended Technical Improvements',
    ...dev.techImprovements.flatMap((imp, idx) => [
      `### ${idx + 1}. [${imp.technology}] ${imp.title} (${imp.priority.toUpperCase()})`,
      `- **Observed Pattern:** ${imp.observedPattern}`,
      `- **Why Improve:** ${imp.whyImprove}`,
      `- **Recommended Practice:** ${imp.recommendedPractice}`,
      '```',
      `// Before:\n${imp.currentPatternExample}`,
      `// After:\n${imp.recommendedPatternExample}`,
      '```',
      '',
    ]),
    '## Weekly Practice Goals',
    ...plan.weeklyPracticeGoals.map((g, idx) => `${idx + 1}. ${g}`),
    '',
  ];

  return lines.join('\n');
}
