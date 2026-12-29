import { parse as babelParse } from '@babel/parser';

const JS_TS_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;

function walkNode(node, visitor) {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
  visitor(node);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'tokens' || key === 'comments') {
      continue;
    }
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object' && typeof (item).type === 'string') {
          walkNode(item, visitor);
        }
      }
    } else if (val && typeof val === 'object' && typeof (val).type === 'string') {
      walkNode(val, visitor);
    }
  }
}

/**
 * Extracts exported/declared function, class, and top-level const symbol names
 * touched in a diff or source file, plus symbols imported from sibling modules.
 */
export function extractModifiedAndImportedSymbols(
  files,
) {
  const modified = new Set();
  const imported = new Set();

  for (const f of files) {
    const raw = f.content || f.patch || '';
    if (!raw) continue;

    // Strip diff prefixes so AST parser cleanly reads added/context declarations
    const cleaned = raw
      .split('\n')
      .filter((l) => !/^(diff --git |index |--- |\+\+\+ |@@ )/.test(l))
      .map((l) => (l.startsWith('+') || l.startsWith('-') || l.startsWith(' ') ? l.slice(1) : l))
      .join('\n');

    if (JS_TS_RE.test(f.path)) {
      try {
        const isTs = /\.(ts|tsx)$/i.test(f.path);
        const isJsx = /\.(tsx|jsx)$/i.test(f.path);
        const ast = babelParse(cleaned, {
          sourceType: 'unambiguous',
          errorRecovery: true,
          allowReturnOutsideFunction: true,
          allowAwaitOutsideFunction: true,
          allowImportExportEverywhere: true,
          plugins: [
            ...(isTs ? (['typescript']) : []),
            ...(isJsx ? (['jsx']) : []),
            'decorators-legacy',
          ],
        });

        walkNode(ast, (node) => {
          if (
            (node.type === 'FunctionDeclaration' ||
              node.type === 'ClassDeclaration' ||
              node.type === 'TSInterfaceDeclaration' ||
              node.type === 'TSTypeAliasDeclaration') &&
            typeof (node.id)?.name === 'string'
          ) {
            modified.add((node.id).name);
          } else if (node.type === 'ExportNamedDeclaration' && node.declaration) {
            const decl = node.declaration;
            if (decl.type === 'VariableDeclaration' && Array.isArray(decl.declarations)) {
              for (const d of decl.declarations) {
                const id = d.id;
                if (id?.type === 'Identifier' && typeof id.name === 'string') {
                  modified.add(id.name);
                }
              }
            }
          } else if (node.type === 'ImportDeclaration' && Array.isArray(node.specifiers)) {
            for (const spec of node.specifiers) {
              const local = spec.local;
              if (local?.type === 'Identifier' && typeof local.name === 'string') {
                imported.add(local.name);
              }
            }
          }
        });
      } catch {
        // Fallback regex extraction if snippet cannot be parsed
        for (const m of cleaned.matchAll(
          /\b(?:export\s+)?(?:async\s+)?(?:function|class|interface|type)\s+([A-Za-z_]\w{2,})\b/g,
        )) {
          if (m[1]) modified.add(m[1]);
        }
      }
    } else {
      for (const match of cleaned.matchAll(
        /\b(?:def|func|class|public\s+\w+)\s+([A-Za-z_]\w{2,})\b/g,
      )) {
        if (match[1]) modified.add(match[1]);
      }
    }
  }

  const isMeaningful = (name) =>
    name.length >= 4 &&
    !/^(init|main|test|data|item|list|props|state|index|value|result)$/i.test(name);

  return {
    modifiedSymbols: Array.from(modified).filter(isMeaningful).slice(0, 18),
    importedSymbols: Array.from(imported).filter(isMeaningful).slice(0, 18),
  };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Scans repository context files for cross-file callers of modified symbols
 * and definitions of imported callee symbols, formatting a compact token-budgeted
 * "blast radius" block for the AI review prompt.
 */
export function buildCrossFileSymbolContext(params) {
  const maxChars = params.maxChars ?? 4200;
  const maxReferences = params.maxReferences ?? 10;
  const changedPaths = new Set(params.changedFiles.map((f) => f.path.toLowerCase()));

  const { modifiedSymbols, importedSymbols } = extractModifiedAndImportedSymbols(
    params.changedFiles,
  );

  const references = [];
  const seenKeys = new Set();

  // 1. Find cross-file callers of modified symbols
  for (const sym of modifiedSymbols) {
    if (references.length >= maxReferences) break;
    const callRe = new RegExp(`\\b${escapeRegExp(sym)}\\s*\\(`);

    for (const ctxFile of params.repoContextFiles) {
      if (references.length >= maxReferences) break;
      if (changedPaths.has(ctxFile.path.toLowerCase())) continue;
      if (!ctxFile.content.includes(sym)) continue;

      const lines = ctxFile.content.split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        if (!callRe.test(lines[i])) continue;
        const key = `caller:${sym}:${ctxFile.path}:${i + 1}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const snippet = lines
          .slice(Math.max(0, i - 1), Math.min(lines.length, i + 3))
          .join('\n')
          .trim()
          .slice(0, 260);
        references.push({
          symbolName: sym,
          filePath: ctxFile.path,
          lineNumber: i + 1,
          snippet,
          kind: 'caller',
        });
        break;
      }
    }
  }

  // 2. Find definitions of imported callees in sibling context files
  for (const sym of importedSymbols) {
    if (references.length >= maxReferences) break;
    const defRe = new RegExp(
      `\\b(?:export\\s+)?(?:async\\s+)?(?:function|class|const|interface|type)\\s+${escapeRegExp(sym)}\\b`,
    );

    for (const ctxFile of params.repoContextFiles) {
      if (references.length >= maxReferences) break;
      if (changedPaths.has(ctxFile.path.toLowerCase())) continue;
      if (!ctxFile.content.includes(sym)) continue;

      const lines = ctxFile.content.split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        if (!defRe.test(lines[i])) continue;
        const key = `callee:${sym}:${ctxFile.path}:${i + 1}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const snippet = lines
          .slice(i, Math.min(lines.length, i + 5))
          .join('\n')
          .trim()
          .slice(0, 300);
        references.push({
          symbolName: sym,
          filePath: ctxFile.path,
          lineNumber: i + 1,
          snippet,
          kind: 'callee_definition',
        });
        break;
      }
    }
  }

  if (references.length === 0) {
    return {
      modifiedSymbols,
      importedSymbols,
      references: [],
      promptBlock: '',
    };
  }

  const lines = [
    'CROSS-FILE CALLER & CALLEE BLAST RADIUS (check for breaking contract or signature mismatches):',
  ];
  let used = lines[0].length;

  for (const ref of references) {
    const tag = ref.kind === 'caller' ? 'CALLER' : 'CALLEE DEF';
    const entry = `- [${tag}] \`${ref.symbolName}\` in \`${ref.filePath}:${ref.lineNumber}\`:\n\`\`\`\n${ref.snippet}\n\`\`\``;
    if (used + entry.length + 1 > maxChars) break;
    lines.push(entry);
    used += entry.length + 1;
  }

  return {
    modifiedSymbols,
    importedSymbols,
    references,
    promptBlock: lines.join('\n'),
  };
}
