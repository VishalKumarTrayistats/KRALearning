import type { ReviewFinding, Severity } from '../../shared/types';

export interface RepoTreeEntry {
  path: string;
  type: 'blob' | 'tree';
  size?: number;
  sha?: string;
}

export interface RepoTreeNode {
  name: string;
  path: string;
  type: 'blob' | 'tree';
  size?: number;
  children: RepoTreeNode[];
}

export interface LineRangeSelection {
  startLine: number;
  endLine: number;
}

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TSX / React',
  js: 'JavaScript',
  jsx: 'JSX / React',
  mjs: 'JavaScript (ESM)',
  cjs: 'JavaScript (CJS)',
  py: 'Python',
  go: 'Go',
  rs: 'Rust',
  java: 'Java',
  kt: 'Kotlin',
  cs: 'C#',
  rb: 'Ruby',
  php: 'PHP',
  sql: 'SQL',
  json: 'JSON',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  md: 'Markdown',
  mdx: 'MDX',
  css: 'CSS',
  scss: 'SCSS',
  html: 'HTML',
  sh: 'Shell',
  bash: 'Bash',
  dockerfile: 'Dockerfile',
  xml: 'XML',
  prisma: 'Prisma',
  graphql: 'GraphQL',
  gql: 'GraphQL',
};

const CODE_HIGHLIGHT_TOKENS: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  sql: 'sql',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  md: 'markdown',
  mdx: 'markdown',
  css: 'css',
  scss: 'css',
  html: 'markup',
  xml: 'markup',
  svg: 'markup',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  dockerfile: 'docker',
  prisma: 'prisma',
  graphql: 'graphql',
  gql: 'graphql',
};

export function detectCodeLanguage(filePath: string): string {
  const clean = filePath.trim();
  const base = clean.split('/').pop()?.toLowerCase() || '';
  if (base === 'dockerfile') return 'Dockerfile';
  if (base === 'makefile') return 'Makefile';
  if (base.startsWith('.env')) return 'Environment Config';
  const ext = base.includes('.') ? base.split('.').pop() || '' : '';
  return LANGUAGE_BY_EXT[ext] || (ext ? ext.toUpperCase() : 'Plain Text');
}

export function getCodeTokenKind(filePath: string): string {
  const base = filePath.trim().split('/').pop()?.toLowerCase() || '';
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return 'docker';
  if (base.startsWith('.env')) return 'bash';
  const ext = base.includes('.') ? base.split('.').pop() || '' : '';
  return CODE_HIGHLIGHT_TOKENS[ext] || 'plain';
}

export function formatFileByteSize(bytes?: number): string {
  if (typeof bytes !== 'number' || Number.isNaN(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Builds a deterministic nested folder/file tree from GitHub's flat recursive tree list.
 * Directories always sort before files, each alphabetically (case-insensitive).
 */
export function buildRepoFileTree(entries: RepoTreeEntry[]): RepoTreeNode[] {
  const roots: RepoTreeNode[] = [];
  const dirIndex = new Map<string, RepoTreeNode>();

  const ensureFolder = (folderPath: string): RepoTreeNode => {
    const existing = dirIndex.get(folderPath);
    if (existing) return existing;

    const parts = folderPath.split('/');
    const name = parts[parts.length - 1];
    const node: RepoTreeNode = {
      name,
      path: folderPath,
      type: 'tree',
      children: [],
    };
    dirIndex.set(folderPath, node);

    if (parts.length === 1) {
      roots.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      if (!parent.children.some((c) => c.path === node.path)) {
        parent.children.push(node);
      }
    }
    return node;
  };

  for (const entry of entries) {
    const normalizedPath = entry.path.trim().replace(/^\/+|\/+$/g, '');
    if (!normalizedPath) continue;

    if (entry.type === 'tree') {
      ensureFolder(normalizedPath);
      continue;
    }

    const parts = normalizedPath.split('/');
    const fileName = parts[parts.length - 1];
    const fileNode: RepoTreeNode = {
      name: fileName,
      path: normalizedPath,
      type: 'blob',
      size: entry.size,
      children: [],
    };

    if (parts.length === 1) {
      if (!roots.some((c) => c.path === fileNode.path)) {
        roots.push(fileNode);
      }
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureFolder(parentPath);
      if (!parent.children.some((c) => c.path === fileNode.path)) {
        parent.children.push(fileNode);
      }
    }
  }

  const sortNodes = (nodes: RepoTreeNode[]): RepoTreeNode[] => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'tree' ? -1 : 1;
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    for (const n of nodes) {
      if (n.type === 'tree' && n.children.length > 0) {
        sortNodes(n.children);
      }
    }
    return nodes;
  };

  return sortNodes(roots);
}

/**
 * Collects all ancestor directory paths for a given file path so the folder tree can auto-expand to reveal it.
 */
export function getAncestorFolders(filePath: string): string[] {
  const clean = filePath.trim().replace(/^\/+|\/+$/g, '');
  if (!clean.includes('/')) return [];
  const parts = clean.split('/');
  const ancestors: string[] = [];
  for (let i = 1; i < parts.length; i += 1) {
    ancestors.push(parts.slice(0, i).join('/'));
  }
  return ancestors;
}

/**
 * Picks a sensible default file when opening a repository (README first, then package.json, then first source blob).
 */
export function pickDefaultRepoFile(entries: RepoTreeEntry[]): string | null {
  const blobs = entries.filter((e) => e.type === 'blob');
  if (blobs.length === 0) return null;

  const readme = blobs.find((b) => /^readme(\.(md|mdx|txt))?$/i.test(b.path));
  if (readme) return readme.path;

  const pkg = blobs.find((b) => b.path.toLowerCase() === 'package.json');
  if (pkg) return pkg.path;

  const tsOrJs = blobs.find((b) => /\.(ts|tsx|js|jsx|py|go|rs)$/i.test(b.path));
  return (tsOrJs || blobs[0]).path;
}

/**
 * Fast fuzzy/substring matcher for Cmd+P style repository file filtering.
 * Ranks exact filename matches and basename prefix matches highest.
 */
export function filterRepoTreeFiles(
  entries: RepoTreeEntry[],
  query: string,
  limit = 60,
): RepoTreeEntry[] {
  const q = query.trim().toLowerCase();
  const blobs = entries.filter((e) => e.type === 'blob');
  if (!q) return blobs.slice(0, limit);

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ entry: RepoTreeEntry; score: number }> = [];

  for (const entry of blobs) {
    const lowerPath = entry.path.toLowerCase();
    const baseName = lowerPath.split('/').pop() || lowerPath;
    if (!tokens.every((tok) => lowerPath.includes(tok))) continue;

    let score = 0;
    if (baseName === q) score += 100;
    else if (baseName.startsWith(q)) score += 60;
    else if (baseName.includes(q)) score += 35;
    else if (lowerPath.startsWith(q)) score += 20;
    score -= lowerPath.length * 0.05;

    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score || a.entry.path.localeCompare(b.entry.path));
  return scored.slice(0, limit).map((item) => item.entry);
}

/**
 * Parses a line number or range like "42" or "L12-L24" into an ordered range selection.
 */
export function parseLineRangeSelection(raw: string): LineRangeSelection | null {
  const cleaned = raw.trim().replace(/^#?L?/i, '');
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d+)(?:\s*-\s*L?(\d+))?$/i);
  if (!match) return null;
  const a = Number.parseInt(match[1], 10);
  const b = match[2] ? Number.parseInt(match[2], 10) : a;
  if (!Number.isFinite(a) || a < 1 || !Number.isFinite(b) || b < 1) return null;
  return {
    startLine: Math.min(a, b),
    endLine: Math.max(a, b),
  };
}

export function summarizeFileFindings(findings: ReviewFinding[]): {
  total: number;
  bySeverity: Record<Severity, number>;
} {
  const bySeverity: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    informational: 0,
  };
  for (const f of findings) {
    bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
  }
  return { total: findings.length, bySeverity };
}
