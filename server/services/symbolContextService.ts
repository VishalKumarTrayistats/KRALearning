import { parse as babelParse } from '@babel/parser';

export interface SymbolReferenceSite {
  symbolName: string;
  filePath: string;
  lineNumber: number;
  snippet: string;
  kind: 'caller' | 'callee_definition';
}

export interface SymbolBlastRadiusResult {
  modifiedSymbols: string[];
  importedSymbols: string[];
  references: SymbolReferenceSite[];
  promptBlock: string;
}

interface AstNode {
  type: string;
  [key: string]: unknown;
}

const JS_TS_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;

function walkNode(node: AstNode | null | undefined, visitor: (n: AstNode) => void): void {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
  visitor(node);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end' || key === 'extra' || key === 'tokens' || key === 'comments') {
      continue;
    }
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object' && typeof (item as AstNode).type === 'string') {
          walkNode(item as AstNode, visitor);
        }
      }
    } else if (val && typeof val === 'object' && typeof (val as AstNode).type === 'string') {
      walkNode(val as AstNode, visitor);
    }
  }
}

/**
 * Extracts exported/declared function, class, and top-level const symbol names
 * touched in a diff or source file, plus symbols imported from sibling modules.
 */
export function extractModifiedAndImportedSymbols(
  files: Array<{ path: string; patch?: string; content?: string }>,
): { modifiedSymbols: string[]; importedSymbols: string[] } {
  const modified = new Set<string>();
  const imported = new Set<string>();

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
            ...(isTs ? (['typescript'] as const) : []),
            ...(isJsx ? (['jsx'] as const) : []),
            'decorators-legacy',
          ],
        }) as unknown as AstNode;

        walkNode(ast, (node) => {
          if (
            (node.type === 'FunctionDeclaration' ||
              node.type === 'ClassDeclaration' ||
              node.type === 'TSInterfaceDeclaration' ||
              node.type === 'TSTypeAliasDeclaration') &&
            typeof (node.id as AstNode | undefined)?.name === 'string'
          ) {
            modified.add((node.id as { name: string }).name);
          } else if (node.type === 'ExportNamedDeclaration' && node.declaration) {
            const decl = node.declaration as AstNode;
            if (decl.type === 'VariableDeclaration' && Array.isArray(decl.declarations)) {
              for (const d of decl.declarations as AstNode[]) {
                const id = d.id as AstNode | undefined;
                if (id?.type === 'Identifier' && typeof id.name === 'string') {
                  modified.add(id.name);
                }
              }
            }
          } else if (node.type === 'ImportDeclaration' && Array.isArray(node.specifiers)) {
            for (const spec of node.specifiers as AstNode[]) {
              const local = spec.local as AstNode | undefined;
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

  const isMeaningful = (name: string) =>
    name.length >= 4 &&
    !/^(init|main|test|data|item|list|props|state|index|value|result)$/i.test(name);

  return {
    modifiedSymbols: Array.from(modified).filter(isMeaningful).slice(0, 18),
    importedSymbols: Array.from(imported).filter(isMeaningful).slice(0, 18),
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Scans repository context files for cross-file callers of modified symbols
 * and definitions of imported callee symbols, formatting a compact token-budgeted
 * "blast radius" block for the AI review prompt.
 */
export function buildCrossFileSymbolContext(params: {
  changedFiles: Array<{ path: string; patch?: string; content?: string }>;
  repoContextFiles: Array<{ path: string; content: string }>;
  maxChars?: number;
  maxReferences?: number;
}): SymbolBlastRadiusResult {
  const maxChars = params.maxChars ?? 4200;
  const maxReferences = params.maxReferences ?? 10;
  const changedPaths = new Set(params.changedFiles.map((f) => f.path.toLowerCase()));

  const { modifiedSymbols, importedSymbols } = extractModifiedAndImportedSymbols(
    params.changedFiles,
  );

  const references: SymbolReferenceSite[] = [];
  const seenKeys = new Set<string>();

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

  const lines: string[] = [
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
