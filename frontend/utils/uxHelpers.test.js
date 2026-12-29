import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  describeScanRoutingBadge,
  encodeRouteHash,
  findBestMatchingDiffFile,
  formatGitHubFindingComment,
  formatUnifiedPatchForFinding,
  parseRouteHash,
} from './uxHelpers.js';

const sampleFinding = {
  id: 'f-101',
  prId: 'pr-142',
  prNumber: 142,
  repoId: 'repo-1',
  repoName: 'acme/api',
  severity: 'high',
  category: 'reliability',
  title: 'Missing AbortSignal timeout on fetch call',
  description: 'Outbound fetch lacks a timeout and can hang worker threads indefinitely.',
  whyItMatters: 'Slow downstream responses can exhaust Node.js sockets.',
  filePath: 'src/api/orders.ts',
  lineNumber: 42,
  source: 'gemini',
  confidence: 0.92,
  status: 'open',
  suggestedFixBefore: 'const res = await fetch(orderUrl);',
  suggestedFixAfter: 'const res = await fetch(orderUrl, { signal: AbortSignal.timeout(5000) });',
  isActionable: true,
  detectedAt: '2026-12-10T00:00:00.000Z',
};

describe('UX Helpers (Deep-Linking, GitHub Comment/Patch Formatting, Diff Matching)', () => {
  it('round-trips PR detail, PR tab, developer profile, and top-level hash routes', () => {
    const prHash = encodeRouteHash({ page: 'pr-detail', prId: 'pr-142', prTab: 'files' });
    assert.equal(prHash, '#/pr/pr-142?tab=files');
    assert.deepEqual(parseRouteHash(prHash), {
      page: 'pr-detail',
      prId: 'pr-142',
      prTab: 'files',
    });

    const devHash = encodeRouteHash({ page: 'developers', developerId: 'tm-vishal' });
    assert.equal(devHash, '#/developers/tm-vishal');
    assert.deepEqual(parseRouteHash(devHash), {
      page: 'developers',
      developerId: 'tm-vishal',
    });

    assert.deepEqual(parseRouteHash('#/issues'), { page: 'issues' });
    assert.equal(encodeRouteHash({ page: 'brain' }), '#/brain');
    assert.deepEqual(parseRouteHash('#/brain'), { page: 'brain' });
    assert.equal(encodeRouteHash({ page: 'docs' }), '#/docs');
    assert.deepEqual(parseRouteHash('#/docs'), { page: 'docs' });
    assert.equal(parseRouteHash('#/code-studio'), null);
    assert.equal(parseRouteHash('#/unknown-route-xyz'), null);
    assert.equal(parseRouteHash(''), null);
  });

  it('formats a finding into a GitHub PR comment with native ```suggestion block', () => {
    const md = formatGitHubFindingComment(sampleFinding);
    assert.match(md, /\*\*\[HIGH\] Missing AbortSignal timeout on fetch call\*\*/);
    assert.match(md, /`src\/api\/orders\.ts:42`/);
    assert.match(md, /```suggestion\nconst res = await fetch\(orderUrl, \{ signal: AbortSignal\.timeout\(5000\) \}\);\n```/);
  });

  it('formats a finding into a valid unified diff patch', () => {
    const patch = formatUnifiedPatchForFinding(sampleFinding);
    assert.match(patch, /^--- a\/src\/api\/orders\.ts/m);
    assert.match(patch, /^\+\+\+ b\/src\/api\/orders\.ts/m);
    assert.match(patch, /^@@ -42,1 \+42,1 @@/m);
    assert.match(patch, /^-const res = await fetch\(orderUrl\);/m);
    assert.match(patch, /^\+const res = await fetch\(orderUrl, \{ signal: AbortSignal\.timeout\(5000\) \}\);/m);
  });

  it('matches exact, suffix, and basename diff file paths accurately', () => {
    const files = [
      { path: 'src/api/orders.ts', status: 'modified', additions: 4, deletions: 1, patch: '' },
      { path: 'src/workers/queue.ts', status: 'modified', additions: 2, deletions: 0, patch: '' },
    ];
    assert.equal(findBestMatchingDiffFile(files, 'src/api/orders.ts')?.path, 'src/api/orders.ts');
    assert.equal(findBestMatchingDiffFile(files, './src/api/orders.ts')?.path, 'src/api/orders.ts');
    assert.equal(findBestMatchingDiffFile(files, 'queue.ts')?.path, 'src/workers/queue.ts');
  });

  it('derives accurate scan routing badges for Tier 0, Lite, and Principal modes', () => {
    assert.equal(
      describeScanRoutingBadge({ scanMode: 'smart_delta', savingsPct: 100 }).tone,
      'emerald',
    );
    assert.equal(
      describeScanRoutingBadge({ scanMode: 'smart_delta', servedByModel: 'gemini-3.5-flash-lite' })
        .tone,
      'blue',
    );
    assert.equal(
      describeScanRoutingBadge({ scanMode: 'hard', servedByModel: 'gemini-4-hydrogen' }).tone,
      'amber',
    );
    const proSmartDelta = describeScanRoutingBadge({
      scanMode: 'smart_delta',
      servedByModel: 'gemini-2.5-pro',
    });
    assert.equal(proSmartDelta.tone, 'slate');
    assert.match(proSmartDelta.label, /Tier 2/);
  });
});
