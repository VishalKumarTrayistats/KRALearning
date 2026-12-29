

const VALID_PAGES = new Set([
  'dashboard',
  'pull-requests',
  'pr-detail',
  'issues',
  'repositories',
  'brain',
  'review-history',
  'analytics',
  'developers',
  'team',
  'integrations',
  'settings',
  'docs',
]);

const VALID_PR_TABS = new Set([
  'ai_review',
  'architecture',
  'walkthrough',
  'files',
  'commits',
  'checks',
]);

/**
 * Encodes application navigation state into a shareable hash route, e.g.:
 * - `#/pr/pr-142?tab=files`
 * - `#/developers/tm-vishal`
 * - `#/issues`
 */
export function encodeRouteHash(route) {
  if (route.page === 'pr-detail' && route.prId) {
    const encodedId = encodeURIComponent(route.prId);
    const tabSuffix =
      route.prTab && route.prTab !== 'ai_review' && VALID_PR_TABS.has(route.prTab)
        ? `?tab=${encodeURIComponent(route.prTab)}`
        : '';
    return `#/pr/${encodedId}${tabSuffix}`;
  }
  if (route.page === 'developers' && route.developerId) {
    return `#/developers/${encodeURIComponent(route.developerId)}`;
  }
  if (route.page === 'dashboard') {
    return '#/dashboard';
  }
  return `#/${route.page}`;
}

/**
 * Parses a URL hash (e.g. `#/pr/pr-142?tab=files`) into validated app route state.
 * Returns null if the hash is empty or unrecognized.
 */
export function parseRouteHash(rawHash) {
  const cleaned = (rawHash || '').trim().replace(/^#\/?/, '');
  if (!cleaned) return null;

  const [pathPart, queryPart] = cleaned.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  const head = segments[0];
  const params = new URLSearchParams(queryPart || '');
  const rawTab = params.get('tab');
  const prTab = rawTab && VALID_PR_TABS.has(rawTab) ? rawTab : undefined;

  if (head === 'pr' || head === 'pr-detail') {
    const prId = segments[1] ? decodeURIComponent(segments[1]) : undefined;
    return {
      page: prId ? 'pr-detail' : 'pull-requests',
      prId,
      prTab,
    };
  }

  if (head === 'developers') {
    const developerId = segments[1] ? decodeURIComponent(segments[1]) : undefined;
    return {
      page: 'developers',
      developerId,
    };
  }

  if (VALID_PAGES.has(head)) {
    return { page: head };
  }

  return null;
}

/**
 * Formats a finding as a ready-to-paste GitHub PR review comment, using GitHub's native
 * ```suggestion fenced block when a clean replacement snippet is present.
 */
export function formatGitHubFindingComment(finding) {
  const severityTag = finding.severity.toUpperCase();
  const lines = [
    `**[${severityTag}] ${finding.title}** (\`${finding.filePath}:${finding.lineNumber}\`)`,
    '',
    finding.description,
  ];

  if (finding.whyItMatters) {
    lines.push('', `> **Why it matters:** ${finding.whyItMatters}`);
  }

  const afterCode = (finding.suggestedFixAfter || '').trim();
  if (afterCode) {
    lines.push('', '```suggestion', afterCode, '```');
  }

  return lines.join('\n');
}

/**
 * Formats a finding's before/after code snippets into a portable unified git diff patch.
 */
export function formatUnifiedPatchForFinding(finding) {
  const file = (finding.filePath || 'unknown').replace(/^\.\//, '');
  const line = Math.max(1, finding.lineNumber || 1);
  const beforeLines = (finding.suggestedFixBefore || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l, idx, arr) => !(arr.length === 1 && l === ''));
  const afterLines = (finding.suggestedFixAfter || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l, idx, arr) => !(arr.length === 1 && l === ''));

  const out = [
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -${line},${Math.max(1, beforeLines.length)} +${line},${Math.max(1, afterLines.length)} @@`,
  ];

  for (const l of beforeLines) {
    out.push(`-${l}`);
  }
  for (const l of afterLines) {
    out.push(`+${l}`);
  }

  return out.join('\n');
}

/**
 * Matches a finding's file path to the corresponding PullRequestFile entry in a PR diff,
 * handling relative prefix differences (`./src/a.ts` vs `src/a.ts`) and basename fallbacks.
 */
export function findBestMatchingDiffFile(
  files,
  targetFilePath,
) {
  if (!targetFilePath || files.length === 0) return null;
  const normalize = (p) => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const normTarget = normalize(targetFilePath);

  const exact = files.find((f) => normalize(f.path) === normTarget);
  if (exact) return exact;

  const suffix = files.find((f) => {
    const nf = normalize(f.path);
    return nf.endsWith(`/${normTarget}`) || normTarget.endsWith(`/${nf}`);
  });
  if (suffix) return suffix;

  const targetBase = normTarget.split('/').pop() || '';
  if (targetBase) {
    const byBase = files.find((f) => normalize(f.path).split('/').pop() === targetBase);
    if (byBase) return byBase;
  }

  return files[0] ?? null;
}

/**
 * Derives a clear human-readable routing tier badge label from PR memory telemetry & model used.
 */
export function describeScanRoutingBadge(params) {
  const model = (params.servedByModel || '').toLowerCase();
  if (model.includes('skip') || model.includes('tier-0') || params.savingsPct === 100) {
    return { label: 'Tier 0 · Instant Cache / Skip (0 LLM tokens)', tone: 'emerald' };
  }
  if (params.scanMode === 'hard') {
    return { label: 'Tier 2 · Principal Deep Audit', tone: 'amber' };
  }
  if (model.includes('lite') || /(^|[-_/])mini($|[-_/])/.test(model)) {
    return { label: 'Tier 1 · Fast Lite Model', tone: 'blue' };
  }
  return { label: 'Tier 2 · Principal Smart Delta', tone: 'slate' };
}
