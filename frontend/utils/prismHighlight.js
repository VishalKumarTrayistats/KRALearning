import Prism from './prismGlobal.js';

// Base grammars MUST be imported before derived grammars (ESM evaluates imports in source order).
import 'prismjs/components/prism-markup.js';
import 'prismjs/components/prism-clike.js';
import 'prismjs/components/prism-css.js';
import 'prismjs/components/prism-javascript.js';

// Derived grammars: jsx requires markup + javascript; typescript requires javascript; tsx requires jsx + typescript.
import 'prismjs/components/prism-jsx.js';
import 'prismjs/components/prism-typescript.js';
import 'prismjs/components/prism-tsx.js';
import 'prismjs/components/prism-markdown.js';
import 'prismjs/components/prism-go.js';

// Standalone grammars
import 'prismjs/components/prism-python.js';
import 'prismjs/components/prism-json.js';
import 'prismjs/components/prism-bash.js';
import 'prismjs/components/prism-sql.js';
import 'prismjs/components/prism-yaml.js';
import 'prismjs/components/prism-docker.js';
import 'prismjs/components/prism-rust.js';

import { getCodeTokenKind } from './repoExplorerHelpers.js';

export function escapeHtml(raw) {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Splits multi-line Prism-highlighted HTML on newlines while preserving balanced open tags across line boundaries.
 */
export function splitHighlightedHtmlByLine(html) {
  const lines = [];
  const openTags = [];
  const tokenPattern = /(<\/?[a-zA-Z0-9]+\b[^>]*>|\r?\n)/g;

  let current = '';
  let lastIndex = 0;
  let match;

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

export function resolvePrismLanguage(filePath) {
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

export function highlightCodeLines(content, filePath) {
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

export function highlightCodeLine(lineText, filePath) {
  if (!lineText) return ' ';
  const { lang, grammar } = resolvePrismLanguage(filePath);
  if (!grammar) return escapeHtml(lineText);
  try {
    return Prism.highlight(lineText, grammar, lang);
  } catch {
    return escapeHtml(lineText);
  }
}
