import Prism from './prismGlobal';

// Base grammars MUST be imported before derived grammars (ESM evaluates imports in source order).
import 'prismjs/components/prism-markup';
import 'prismjs/components/prism-clike';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-javascript';

// Derived grammars: jsx requires markup + javascript; typescript requires javascript; tsx requires jsx + typescript.
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-markdown';
import 'prismjs/components/prism-go';

// Standalone grammars
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-docker';
import 'prismjs/components/prism-rust';

import { getCodeTokenKind } from './repoExplorerHelpers';

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface OpenHtmlTag {
  name: string;
  openTag: string;
}

/**
 * Splits multi-line Prism-highlighted HTML on newlines while preserving balanced open tags across line boundaries.
 */
export function splitHighlightedHtmlByLine(html: string): string[] {
  const lines: string[] = [];
  const openTags: OpenHtmlTag[] = [];
  const tokenPattern = /(<\/?[a-zA-Z0-9]+\b[^>]*>|\r?\n)/g;

  let current = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenPattern.exec(html)) !== null) {
    if (match.index > lastIndex) {
      current += html.slice(lastIndex, match.index);
    }

    const token = match[0];
    if (token === '\n' || token === '\r\n') {
      for (let i = openTags.length - 1; i >= 0; i -= 1) {
        current += `</${openTags[i].name}>`;
      }
      lines.push(current || ' ');
      current = openTags.map((t) => t.openTag).join('');
    } else if (token.startsWith('</')) {
      const closeName = token.slice(2, -1).trim().toLowerCase();
      for (let i = openTags.length - 1; i >= 0; i -= 1) {
        if (openTags[i].name === closeName) {
          openTags.splice(i, 1);
          break;
        }
      }
      current += token;
    } else {
      const isSelfClosing = token.endsWith('/>');
      if (!isSelfClosing) {
        const nameMatch = token.match(/^<([a-zA-Z0-9]+)/);
        if (nameMatch) {
          openTags.push({
            name: nameMatch[1].toLowerCase(),
            openTag: token,
          });
        }
      }
      current += token;
    }

    lastIndex = tokenPattern.lastIndex;
  }

  if (lastIndex < html.length) {
    current += html.slice(lastIndex);
  }
  for (let i = openTags.length - 1; i >= 0; i -= 1) {
    current += `</${openTags[i].name}>`;
  }
  lines.push(current || ' ');

  return lines;
}

export function resolvePrismLanguage(filePath: string): {
  lang: string;
  grammar: Prism.Grammar | null;
} {
  const tokenKind = getCodeTokenKind(filePath);
  if (tokenKind === 'plain') {
    return { lang: 'plain', grammar: null };
  }
  const grammar = Prism.languages[tokenKind] || null;
  if (!grammar) {
    return { lang: 'plain', grammar: null };
  }
  return { lang: tokenKind, grammar };
}

export function highlightCodeLines(content: string, filePath: string): {
  lang: string;
  highlightedLines: string[];
} {
  const normalized = (content || '').replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n');
  const { lang, grammar } = resolvePrismLanguage(filePath);

  if (!grammar) {
    return {
      lang: 'plain',
      highlightedLines: rawLines.map((line) => (line ? escapeHtml(line) : ' ')),
    };
  }

  try {
    const highlightedHtml = Prism.highlight(normalized, grammar, lang);
    const split = splitHighlightedHtmlByLine(highlightedHtml);
    // Keep line count strictly aligned with rawLines
    if (split.length === rawLines.length) {
      return { lang, highlightedLines: split };
    }
    return {
      lang,
      highlightedLines: rawLines.map((line) => highlightCodeLine(line, filePath)),
    };
  } catch {
    return {
      lang: 'plain',
      highlightedLines: rawLines.map((line) => (line ? escapeHtml(line) : ' ')),
    };
  }
}

export function highlightCodeLine(lineText: string, filePath: string): string {
  if (!lineText) return ' ';
  const { lang, grammar } = resolvePrismLanguage(filePath);
  if (!grammar) return escapeHtml(lineText);
  try {
    return Prism.highlight(lineText, grammar, lang);
  } catch {
    return escapeHtml(lineText);
  }
}
