import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  highlightCodeLine,
  highlightCodeLines,
  resolvePrismLanguage,
  splitHighlightedHtmlByLine,
} from './prismHighlight.ts';

test('resolvePrismLanguage loads TSX, TypeScript, JSON, Dockerfile, and YAML grammars without crashing', () => {
  for (const filePath of [
    'src/App.tsx',
    'server/index.ts',
    'package.json',
    'Dockerfile',
    '.github/workflows/ci.yml',
  ]) {
    const resolved = resolvePrismLanguage(filePath);
    assert.notEqual(resolved.lang, 'plain', `Expected grammar for ${filePath}`);
    assert.ok(resolved.grammar, `Expected Prism grammar instance for ${filePath}`);
  }
});

test('highlightCodeLines produces token spans for TSX and preserves multi-line comment spans across newlines', () => {
  const sample = [
    '/* Multi-line',
    ' * comment block',
    ' */',
    'export function Greeting({ name }: { name: string }) {',
    '  return <div className="hello">{name}</div>;',
    '}',
  ].join('\n');

  const result = highlightCodeLines(sample, 'src/Greeting.tsx');
  assert.equal(result.lang, 'tsx');
  assert.equal(result.highlightedLines.length, 6);
  // Multi-line comment tokens stay colored on line 2 and line 3
  assert.match(result.highlightedLines[0], /token comment/);
  assert.match(result.highlightedLines[1], /token comment/);
  assert.match(result.highlightedLines[2], /token comment/);
  // JSX / TS syntax tokens appear on later lines
  assert.match(result.highlightedLines[3], /token keyword/);
  assert.match(result.highlightedLines[4], /token tag/);
});

test('plain text and fallback highlighting safely escape HTML entities', () => {
  assert.equal(
    escapeHtml('<script>alert("xss")</script>'),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;',
  );
  const plainLine = highlightCodeLine('<img onerror="bad()">', 'notes.txt');
  assert.equal(plainLine, '&lt;img onerror=&quot;bad()&quot;&gt;');
});

test('splitHighlightedHtmlByLine balances nested spans cleanly', () => {
  const html = '<span class="token tag"><span class="token punctuation">&lt;</span>div\nclassName="x"</span>';
  const lines = splitHighlightedHtmlByLine(html);
  assert.equal(lines.length, 2);
  assert.equal(
    lines[0],
    '<span class="token tag"><span class="token punctuation">&lt;</span>div</span>',
  );
  assert.equal(
    lines[1],
    '<span class="token tag">className="x"</span>',
  );
});
