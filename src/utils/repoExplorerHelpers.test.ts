import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRepoFileTree,
  detectCodeLanguage,
  filterRepoTreeFiles,
  formatFileByteSize,
  getAncestorFolders,
  parseLineRangeSelection,
  pickDefaultRepoFile,
  type RepoTreeEntry,
} from './repoExplorerHelpers.ts';
import { isValidRepoFilePath } from '../../server/integrations/github/githubOAuthService.ts';

test('buildRepoFileTree nests directories cleanly and sorts folders before files', () => {
  const entries: RepoTreeEntry[] = [
    { path: 'src/utils/helpers.ts', type: 'blob', size: 1200 },
    { path: 'README.md', type: 'blob', size: 500 },
    { path: 'src/App.tsx', type: 'blob', size: 2200 },
    { path: 'src', type: 'tree' },
    { path: 'package.json', type: 'blob', size: 900 },
    { path: 'server/index.ts', type: 'blob', size: 1800 },
  ];

  const tree = buildRepoFileTree(entries);
  assert.equal(tree[0].name, 'server');
  assert.equal(tree[0].type, 'tree');
  assert.equal(tree[1].name, 'src');
  assert.equal(tree[1].type, 'tree');
  // Folders first (server, src), then alphabetical root files (package.json, README.md)
  assert.equal(tree[2].name, 'package.json');
  assert.equal(tree[3].name, 'README.md');

  const srcNode = tree[1];
  assert.equal(srcNode.children[0].name, 'utils');
  assert.equal(srcNode.children[0].type, 'tree');
  assert.equal(srcNode.children[1].name, 'App.tsx');
  assert.equal(srcNode.children[1].type, 'blob');
});

test('filterRepoTreeFiles ranks exact/prefix basename matches first and supports multi-token queries', () => {
  const entries: RepoTreeEntry[] = [
    { path: 'server/routes/apiRouter.ts', type: 'blob' },
    { path: 'src/components/RepoCodeExplorerDrawer.tsx', type: 'blob' },
    { path: 'src/utils/repoExplorerHelpers.ts', type: 'blob' },
    { path: 'src/pages/RepositoriesPage.tsx', type: 'blob' },
    { path: 'src/components', type: 'tree' },
  ];

  const results = filterRepoTreeFiles(entries, 'repo drawer');
  assert.equal(results.length, 1);
  assert.equal(results[0].path, 'src/components/RepoCodeExplorerDrawer.tsx');

  const apiResults = filterRepoTreeFiles(entries, 'apiRouter');
  assert.equal(apiResults[0].path, 'server/routes/apiRouter.ts');
});

test('pickDefaultRepoFile prioritizes README, then package.json, then source code', () => {
  assert.equal(
    pickDefaultRepoFile([
      { path: 'src/index.ts', type: 'blob' },
      { path: 'package.json', type: 'blob' },
      { path: 'README.md', type: 'blob' },
    ]),
    'README.md',
  );
  assert.equal(
    pickDefaultRepoFile([
      { path: 'src/index.ts', type: 'blob' },
      { path: 'package.json', type: 'blob' },
    ]),
    'package.json',
  );
  assert.equal(
    pickDefaultRepoFile([
      { path: 'assets/logo.svg', type: 'blob' },
      { path: 'src/main.ts', type: 'blob' },
    ]),
    'src/main.ts',
  );
});

test('getAncestorFolders, detectCodeLanguage, formatFileByteSize, and parseLineRangeSelection work accurately', () => {
  assert.deepEqual(getAncestorFolders('src/routes/v1/auth.ts'), [
    'src',
    'src/routes',
    'src/routes/v1',
  ]);
  assert.deepEqual(getAncestorFolders('README.md'), []);

  assert.equal(detectCodeLanguage('server/routes/apiRouter.ts'), 'TypeScript');
  assert.equal(detectCodeLanguage('Dockerfile'), 'Dockerfile');
  assert.equal(detectCodeLanguage('queries/report.sql'), 'SQL');
  assert.equal(formatFileByteSize(512), '512 B');
  assert.equal(formatFileByteSize(2048), '2.0 KB');

  assert.deepEqual(parseLineRangeSelection('L42-L58'), { startLine: 42, endLine: 58 });
  assert.deepEqual(parseLineRangeSelection('19'), { startLine: 19, endLine: 19 });
  assert.equal(parseLineRangeSelection('invalid'), null);
});

test('isValidRepoFilePath blocks directory traversal and accepts nested valid source paths', () => {
  assert.equal(isValidRepoFilePath('src/routes/apiRouter.ts'), true);
  assert.equal(isValidRepoFilePath('.github/workflows/ci.yml'), true);
  assert.equal(isValidRepoFilePath('../etc/passwd'), false);
  assert.equal(isValidRepoFilePath('src/../../secret.txt'), false);
  assert.equal(isValidRepoFilePath('src\\windows\\path.ts'), false);
  assert.equal(isValidRepoFilePath(''), false);
});
