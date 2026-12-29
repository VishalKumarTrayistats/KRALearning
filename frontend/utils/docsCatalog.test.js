import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { countMatchingSections, DOC_CHAPTERS, filterDocChapters } from './docsCatalog.js';

const EXPECTED_SIDEBAR_MENUS = [
  'dashboard',
  'pull-requests',
  'issues',
  'repositories',
  'brain',
  'analytics',
  'developers',
  'settings',
];

describe('Docs Catalog & Search Helpers', () => {
  it('covers Git integration, every workspace menu, Brain, PR review features, and scoring/security', () => {
    assert.ok(DOC_CHAPTERS.length >= 6);

    const menusChapter = DOC_CHAPTERS.find((c) => c.id === 'menus-reference');
    assert.ok(menusChapter, 'menus-reference chapter must exist');

    const menuRows = menusChapter.sections.flatMap((s) => s.menuRows ?? []);
    const documentedPages = new Set(menuRows.map((r) => r.targetPage));

    for (const expectedPage of EXPECTED_SIDEBAR_MENUS) {
      assert.ok(
        documentedPages.has(expectedPage),
        `Expected menu "${expectedPage}" to be documented in menu reference`,
      );
    }

    const gitChapter = DOC_CHAPTERS.find((c) => c.id === 'git-integration');
    assert.ok(gitChapter && gitChapter.sections.length >= 4);
  });

  it('filters documentation accurately by category and search keyword', () => {
    const allChapters = filterDocChapters(DOC_CHAPTERS, 'all', '');
    assert.equal(allChapters.length, DOC_CHAPTERS.length);
    assert.ok(countMatchingSections(allChapters) >= 18);

    const webhookMatches = filterDocChapters(DOC_CHAPTERS, 'all', 'GITHUB_WEBHOOK_SECRET');
    assert.ok(webhookMatches.length >= 1);
    assert.ok(
      webhookMatches.some((ch) => ch.sections.some((s) => s.id === 'github-webhooks' || s.id === 'github-oauth-private')),
    );

    const brainOnly = filterDocChapters(DOC_CHAPTERS, 'brain-and-rules', 'auto-routing');
    assert.equal(brainOnly.length, 1);
    assert.equal(brainOnly[0].id, 'brain-and-rules');

    const emptySearch = filterDocChapters(DOC_CHAPTERS, 'all', 'nonexistent_xyz_token_999');
    assert.equal(emptySearch.length, 0);
    assert.equal(countMatchingSections(emptySearch), 0);
  });
});
