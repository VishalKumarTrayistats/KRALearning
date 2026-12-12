import crypto from 'crypto';
import type { ReviewFinding } from '../../shared/types.ts';

export interface BlobCacheEntry {
  key: string;
  filePath: string;
  blobFingerprint: string;
  rulesetSignature: string;
  modelUsed: string;
  findings: ReviewFinding[];
  cachedAt: string;
  hits: number;
}

export interface BlobCacheTelemetry {
  entriesCount: number;
  maxEntries: number;
  totalHits: number;
  totalMisses: number;
  hitRatePct: number;
  estimatedTokensSaved: number;
  evictions: number;
}

export interface BlobPartitionResult {
  cachedFiles: Array<{
    path: string;
    key: string;
    findings: ReviewFinding[];
    modelUsed: string;
    estimatedCharsSaved: number;
  }>;
  uncachedFiles: Array<{
    path: string;
    content: string;
    blobSha?: string;
    key: string;
  }>;
  replayedFindings: ReviewFinding[];
  estimatedTokensSaved: number;
}

const DEFAULT_MAX_BLOB_ENTRIES = Math.max(
  200,
  Number(process.env.BLOB_CACHE_MAX_ENTRIES || 4000),
);

/**
 * Computes a deterministic per-file content+ruleset cache key.
 * Works across branches, rebases, and cherry-picks because identical file blobs
 * produce the exact same fingerprint regardless of PR number or commit SHA.
 */
export function computeFileBlobKey(params: {
  filePath: string;
  blobSha?: string;
  contentOrPatch: string;
  rulesetSignature: string;
}): { key: string; blobFingerprint: string } {
  const normPath = params.filePath.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
  const blobFingerprint = params.blobSha?.trim()
    ? params.blobSha.trim()
    : crypto.createHash('sha256').update(params.contentOrPatch).digest('hex').slice(0, 32);
  const key = crypto
    .createHash('sha256')
    .update(`${normPath}|${blobFingerprint}|${params.rulesetSignature}`)
    .digest('hex')
    .slice(0, 32);
  return { key, blobFingerprint };
}

/**
 * Bounded LRU per-file Git Blob-SHA finding cache.
 * Skips re-running LLM review on files whose exact blob/content + ruleset signature
 * was already verified cleanly, saving LLM tokens across PRs, rebases, and branches.
 */
export class BlobFindingCache {
  private entries = new Map<string, BlobCacheEntry>();
  private readonly maxEntries: number;
  private totalHits = 0;
  private totalMisses = 0;
  private estimatedTokensSaved = 0;
  private evictions = 0;

  constructor(maxEntries = DEFAULT_MAX_BLOB_ENTRIES) {
    this.maxEntries = Math.max(10, maxEntries);
  }

  private touchLru(key: string, entry: BlobCacheEntry): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    this.entries.set(key, entry);
    if (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
        this.evictions += 1;
      }
    }
  }

  get(key: string): BlobCacheEntry | null {
    const found = this.entries.get(key);
    if (!found) {
      this.totalMisses += 1;
      return null;
    }
    found.hits += 1;
    this.totalHits += 1;
    this.touchLru(key, found);
    return found;
  }

  set(params: {
    filePath: string;
    blobSha?: string;
    contentOrPatch: string;
    rulesetSignature: string;
    modelUsed: string;
    findings: ReviewFinding[];
  }): BlobCacheEntry {
    const { key, blobFingerprint } = computeFileBlobKey({
      filePath: params.filePath,
      blobSha: params.blobSha,
      contentOrPatch: params.contentOrPatch,
      rulesetSignature: params.rulesetSignature,
    });
    const entry: BlobCacheEntry = {
      key,
      filePath: params.filePath,
      blobFingerprint,
      rulesetSignature: params.rulesetSignature,
      modelUsed: params.modelUsed,
      findings: params.findings.map((f) => ({ ...f })),
      cachedAt: new Date().toISOString(),
      hits: 0,
    };
    this.touchLru(key, entry);
    return entry;
  }

  /**
   * Partitions a PR's changed files into cached (replayed at 0 LLM tokens)
   * and uncached (sent to Gemini).
   */
  partitionFilesByBlobCache(params: {
    files: Array<{ path: string; content: string; blobSha?: string }>;
    rulesetSignature: string;
    prId: string;
    prNumber: number;
    repoId: string;
    repoName: string;
  }): BlobPartitionResult {
    const cachedFiles: BlobPartitionResult['cachedFiles'] = [];
    const uncachedFiles: BlobPartitionResult['uncachedFiles'] = [];
    const replayedFindings: ReviewFinding[] = [];
    let charsSaved = 0;

    for (const file of params.files) {
      const { key } = computeFileBlobKey({
        filePath: file.path,
        blobSha: file.blobSha,
        contentOrPatch: file.content,
        rulesetSignature: params.rulesetSignature,
      });
      const hit = this.get(key);
      if (hit) {
        const reboundFindings = hit.findings.map((f, idx) => ({
          ...f,
          id: `blob-${params.prNumber}-${idx}-${f.id.slice(-10)}`,
          prId: params.prId,
          prNumber: params.prNumber,
          repoId: params.repoId,
          repoName: params.repoName,
          filePath: file.path,
        }));
        cachedFiles.push({
          path: file.path,
          key,
          findings: reboundFindings,
          modelUsed: hit.modelUsed,
          estimatedCharsSaved: file.content.length,
        });
        replayedFindings.push(...reboundFindings);
        charsSaved += file.content.length;
      } else {
        uncachedFiles.push({
          path: file.path,
          content: file.content,
          blobSha: file.blobSha,
          key,
        });
      }
    }

    const tokensSaved = Math.round(charsSaved / 4);
    this.estimatedTokensSaved += tokensSaved;

    return {
      cachedFiles,
      uncachedFiles,
      replayedFindings,
      estimatedTokensSaved: tokensSaved,
    };
  }

  exportSnapshot(limit = 500): BlobCacheEntry[] {
    const all = Array.from(this.entries.values());
    return all.slice(-Math.min(limit, this.maxEntries));
  }

  hydrateSnapshot(entries: BlobCacheEntry[]): number {
    if (!Array.isArray(entries)) return 0;
    let loaded = 0;
    for (const e of entries.slice(-this.maxEntries)) {
      if (e && typeof e.key === 'string' && typeof e.filePath === 'string' && Array.isArray(e.findings)) {
        this.touchLru(e.key, { ...e });
        loaded += 1;
      }
    }
    return loaded;
  }

  getTelemetry(): BlobCacheTelemetry {
    const totalLookups = this.totalHits + this.totalMisses;
    return {
      entriesCount: this.entries.size,
      maxEntries: this.maxEntries,
      totalHits: this.totalHits,
      totalMisses: this.totalMisses,
      hitRatePct: totalLookups > 0 ? Math.round((this.totalHits / totalLookups) * 100) : 0,
      estimatedTokensSaved: this.estimatedTokensSaved,
      evictions: this.evictions,
    };
  }

  clear(): void {
    this.entries.clear();
    this.totalHits = 0;
    this.totalMisses = 0;
    this.estimatedTokensSaved = 0;
    this.evictions = 0;
  }
}

export const blobFindingCache = new BlobFindingCache();
