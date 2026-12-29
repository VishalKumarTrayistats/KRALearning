import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { safeReadJson } from '../services/http.js';
import { calculateQualityBreakdown } from '../shared/qualityScoreService.js';
import { deriveUserInitials, formatAuthError, resolveAuthIdentity } from './authHelpers.js';
import { buildMarkdownAuditReport } from './reportExport.js';

function makeFinding(overrides = {}) {
  return {
    id: 'f-1',
    prId: 'pr-142',
    prNumber: 142,
    repoId: 'repo-survey',
    repoName: 'survey-service',
    severity: 'medium',
    category: 'maintainability',
    title: 'Sample finding',
    description: 'Sample description for unit test.',
    whyItMatters: 'Sample impact explanation.',
    filePath: 'services/surveyService.js',
    lineNumber: 42,
    source: 'static_analysis',
    confidence: 0.9,
    status: 'open',
    isActionable: true,
    detectedAt: '2026-12-08T00:00:00.000Z',
    ...overrides,
  };
}

describe('Workspace Login Identity & Auth Error Hygiene', () => {
  it('resolves unauthenticated, Google-only, GitHub-only, and dual-provider sessions cleanly', () => {
    const loggedOut = resolveAuthIdentity({ firebaseUser: null, githubUser: null });
    assert.equal(loggedOut.isAuthenticated, false);
    assert.deepEqual(loggedOut.authProviders, []);

    const googleOnly = resolveAuthIdentity({
      firebaseUser: { displayName: 'Vishal Kumar', email: 'iamvishalumar30@gmail.com' },
      githubUser: null,
    });
    assert.equal(googleOnly.isAuthenticated, true);
    assert.equal(googleOnly.displayName, 'Vishal Kumar');
    assert.equal(googleOnly.initials, 'VK');
    assert.equal(googleOnly.subtitle, 'iamvishalumar30@gmail.com');
    assert.deepEqual(googleOnly.authProviders, ['google']);

    const githubOnly = resolveAuthIdentity({
      firebaseUser: null,
      githubUser: { login: 'octocat', name: 'The Octocat' },
    });
    assert.equal(githubOnly.isAuthenticated, true);
    assert.equal(githubOnly.displayName, 'The Octocat');
    assert.equal(githubOnly.initials, 'TO');
    assert.equal(githubOnly.subtitle, '@octocat · GitHub');
    assert.deepEqual(githubOnly.authProviders, ['github']);

    assert.equal(deriveUserInitials('vishal.kumar@acme.io'), 'VK');
  });

  it('maps raw Firebase and GitHub OAuth errors into safe, human-readable guidance', () => {
    assert.match(
      formatAuthError({ code: 'auth/popup-blocked' }, 'google'),
      /blocked the sign-in popup/i,
    );
    assert.match(
      formatAuthError({ code: 'auth/popup-closed-by-user' }, 'google'),
      /Google sign-in window was closed/i,
    );
    assert.match(
      formatAuthError('GitHub OAuth is not configured', 'github'),
      /not configured/i,
    );
    assert.ok(
      !formatAuthError(new Error('Internal stack trace xyz'), 'google').includes('Internal stack trace'),
    );
  });
});

describe('safeReadJson (HTML / gateway error resilience)', () => {
  it('parses valid JSON responses cleanly', async () => {
    const res = new Response(JSON.stringify({ ok: true, data: { reply: 'Looks good' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    const parsed = await safeReadJson(res);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.data?.reply, 'Looks good');
  });

  it('converts 504/502/413 HTML gateway responses into actionable errors instead of Unexpected token <', async () => {
    const res504 = new Response('<!doctype html><html><head><title>504 Gateway Timeout</title></head><body>Timeout</body></html>', {
      status: 504,
      statusText: 'Gateway Timeout',
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const out504 = await safeReadJson(res504);
    assert.equal(out504.ok, false);
    assert.match(String(out504.error), /504/);
    assert.match(String(out504.error), /timed out/i);

    const res413 = new Response('<!doctype html><html><title>413 Request Entity Too Large</title></html>', {
      status: 413,
      headers: { 'content-type': 'text/html' },
    });
    const out413 = await safeReadJson(res413);
    assert.equal(out413.ok, false);
    assert.match(String(out413.error), /too large/i);
  });

  it('flags HTTP 200 HTML SPA fallback cleanly without SyntaxError', async () => {
    const resHtml200 = new Response('<!doctype html><html><head><title>AI Code Reviewer</title></head><body></body></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
    const out = await safeReadJson(resHtml200);
    assert.equal(out.ok, false);
    assert.match(String(out.error), /HTML page instead of API JSON/i);
  });

  it('handles empty or plain-text error bodies safely', async () => {
    const emptyErr = new Response('', { status: 502, statusText: 'Bad Gateway' });
    const outEmpty = await safeReadJson(emptyErr);
    assert.equal(outEmpty.ok, false);
    assert.match(String(outEmpty.error), /502/);

    const plainErr = new Response('Upstream proxy disconnected', {
      status: 500,
      headers: { 'content-type': 'text/plain' },
    });
    const outPlain = await safeReadJson(plainErr);
    assert.equal(outPlain.ok, false);
    assert.match(String(outPlain.error), /Upstream proxy disconnected/);
  });
});

describe('Markdown Audit Report Export', () => {
  it('formats downloadable audit report with score and findings', () => {
    const f = makeFinding({
      severity: 'critical',
      category: 'security',
      title: 'SQL Injection in query builder',
      filePath: 'src/db.ts',
      lineNumber: 28,
    });
    const pr = {
      id: 'pr-142',
      prNumber: 142,
      title: 'Harden query layer',
      repoId: 'gh-org-app',
      repoName: 'app',
      repoFullName: 'org/app',
      authorName: 'octocat',
      authorInitials: 'OC',
      sourceBranch: 'fix/sql',
      targetBranch: 'main',
      filesChanged: 1,
      additions: 12,
      deletions: 4,
      commitsCount: 1,
      qualityScore: 78,
      reviewStatus: 'ai_reviewed',
      outcome: 'open',
      reviewDurationSec: 3,
      summary: 'Detected one critical SQL injection risk.',
      createdAt: '2026-12-08T00:00:00.000Z',
      updatedAt: '2026-12-08T00:00:00.000Z',
      githubUrl: 'https://github.com/org/app/pull/142',
      files: [],
      commits: [],
      checks: [],
    };
    const breakdown = calculateQualityBreakdown([f]);
    const reportMd = buildMarkdownAuditReport(pr, [f], breakdown);
    assert.ok(reportMd.includes('# Code Review Audit Report — org/app #142'));
    assert.ok(reportMd.includes('**78 / 100**'));
    assert.ok(reportMd.includes('SQL Injection in query builder'));
  });

  it('includes Old Code, Suggested New Code, Real-World Production Scenarios, and Benefits & Demerits in Markdown exports', () => {
    const finding = makeFinding({
      id: 'f-md-1',
      title: 'Missing timeout on fetch',
      suggestedFixBefore: 'const res = await fetch(url);',
      suggestedFixAfter: 'const res = await fetch(url, { signal: AbortSignal.timeout(5000) });',
      codeComparison: {
        oldCodeBenefits: ['Minimal 1-line call'],
        oldCodeDemerits: ['Can hang worker indefinitely'],
        newCodeBenefits: ['Bounds tail latency to 5s'],
        newCodeDemerits: ['Needs AbortError handling'],
        oldCodeScenario: 'Upstream partial outage hangs worker sockets indefinitely under traffic.',
        newCodeScenario: 'AbortSignal.timeout(5000) cancels stalled requests in 5s and frees sockets.',
      },
    });
    const md = buildMarkdownAuditReport(
      {
        id: 'pr-md-1',
        prNumber: 9,
        title: 'Add webhook client',
        repoId: 'r-1',
        repoName: 'webhook-client',
        repoFullName: 'acme/webhook-client',
        authorName: 'Engineer',
        authorInitials: 'EN',
        sourceBranch: 'feat/client',
        targetBranch: 'main',
        filesChanged: 1,
        additions: 10,
        deletions: 2,
        commitsCount: 1,
        qualityScore: 76,
        reviewStatus: 'ai_reviewed',
        outcome: 'changes_requested',
        reviewDurationSec: 4,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        summary: 'Found missing timeout',
        githubUrl: '',
        files: [],
        commits: [],
        checks: [],
      },
      [finding],
      [],
    );
    assert.match(md, /_Old Code:_/);
    assert.match(md, /_Suggested New Code:_/);
    assert.match(md, /\*\*Real-World Production Scenario:\*\*/);
    assert.match(md, /Old Code Problem in Production:\*\* Upstream partial outage hangs worker sockets/);
    assert.match(md, /How Suggested New Code Solves It:\*\* AbortSignal\.timeout\(5000\) cancels stalled requests/);
    assert.match(md, /\*\*Old Code Trade-Offs/);
    assert.match(md, /Benefit\): Minimal 1-line call/);
    assert.match(md, /Demerit: Can hang worker indefinitely/);
    assert.match(md, /\*\*Suggested New Code Trade-Offs/);
    assert.match(md, /Benefit\): Bounds tail latency to 5s/);
    assert.match(md, /Demerit: Needs AbortError handling/);
    assert.match(md, /\*\*Which Approach Is Best \(Comparative Verdict\):\*\*/);
    assert.match(md, /\*\*Engineering Concept to Learn:\*\*/);
    assert.match(md, /## Engineering Concepts to Learn \(Developer Curriculum\)/);
  });
});
