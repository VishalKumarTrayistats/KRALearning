import fs from 'fs';
import path from 'path';
import type {
  RecommendationDecision,
  ReviewMemoryCapsule,
  ScheduledBranchScan,
} from '../../shared/types.ts';
import { blobFindingCache, type BlobCacheEntry } from './blobCacheService.ts';

export interface PersistedKeyCooldownState {
  healthStatus: 'healthy' | 'rate_limited' | 'invalid';
  cooldownUntil: number | null;
  modelCooldowns?: Record<string, number>;
  lastError?: string | null;
  updatedAt: string;
}

export interface DurableMemorySnapshotFile {
  version: 1;
  updatedAt: string;
  capsulesByRepo: Record<string, ReviewMemoryCapsule>;
  decisionsByRepo: Record<string, RecommendationDecision[]>;
  schedules: ScheduledBranchScan[];
  keyCooldowns?: Record<string, PersistedKeyCooldownState>;
  blobCacheEntries?: BlobCacheEntry[];
}

export type MemoryStorageBackendKind =
  | 'atomic_json_file'
  | 'memory_only'
  | 'external_http_kv';

export interface MemoryStorageAdapter {
  readonly backendName: MemoryStorageBackendKind;
  readonly locationLabel: string;
  readSync(): Partial<DurableMemorySnapshotFile> | null;
  writeSync(snapshot: DurableMemorySnapshotFile): void;
  resetSync?(removeBackingStore?: boolean): void;
}

export interface DurableStoreTelemetry {
  storageBackend: MemoryStorageBackendKind;
  adapterLocation: string;
  mssqlMigrationReady: boolean;
  filePath: string;
  maxReposCap: number;
  maxDecisionsPerRepoCap: number;
  trackedCapsuleRepos: number;
  trackedLedgerRepos: number;
  totalDecisionsStored: number;
  scheduledScansCount: number;
  persistedKeyCooldownsCount: number;
  persistedBlobCacheEntriesCount: number;
  evictedRepoCount: number;
  flushCount: number;
  lastFlushedAt: string | null;
}

export interface DurableMemoryStoreOptions {
  filePath?: string;
  maxRepos?: number;
  maxDecisionsPerRepo?: number;
  enableDiskPersistence?: boolean;
  storageAdapter?: MemoryStorageAdapter;
}

const DEFAULT_MEMORY_FILE = path.join(process.cwd(), '.runtime-memory', 'ai-memory-store.json');
const DEFAULT_MAX_REPOS = Math.max(50, Number(process.env.MEMORY_MAX_REPOS || 500));
const DEFAULT_MAX_DECISIONS_PER_REPO = Math.max(20, Number(process.env.MEMORY_MAX_DECISIONS_PER_REPO || 120));

/**
 * Atomic local JSON file adapter (write-temp + renameSync) so restarts/crashes never corrupt state.
 */
export class AtomicFileStorageAdapter implements MemoryStorageAdapter {
  readonly backendName: MemoryStorageBackendKind = 'atomic_json_file';
  readonly locationLabel: string;
  private readonly filePath: string;

  constructor(filePath: string = DEFAULT_MEMORY_FILE) {
    this.filePath = filePath;
    this.locationLabel = filePath;
  }

  readSync(): Partial<DurableMemorySnapshotFile> | null {
    if (!fs.existsSync(this.filePath)) return null;
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw) as Partial<DurableMemorySnapshotFile>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  }

  writeSync(snapshot: DurableMemorySnapshotFile): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpPath, JSON.stringify(snapshot), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }
  }

  resetSync(removeBackingStore = false): void {
    if (removeBackingStore && fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
  }
}

/**
 * Pure in-memory adapter for unit tests or ephemeral stateless containers.
 */
export class InMemoryStorageAdapter implements MemoryStorageAdapter {
  readonly backendName: MemoryStorageBackendKind = 'memory_only';
  readonly locationLabel = 'in-memory';
  private snapshot: DurableMemorySnapshotFile | null = null;

  readSync(): Partial<DurableMemorySnapshotFile> | null {
    return this.snapshot ? JSON.parse(JSON.stringify(this.snapshot)) : null;
  }

  writeSync(snapshot: DurableMemorySnapshotFile): void {
    this.snapshot = JSON.parse(JSON.stringify(snapshot)) as DurableMemorySnapshotFile;
  }

  resetSync(): void {
    this.snapshot = null;
  }
}

function isAllowedExternalStoreUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * External HTTP KV / Redis-REST / SQL-proxy storage adapter driven by MEMORY_STORE_URL & MEMORY_STORE_TOKEN.
 * Keeps a fast local atomic shadow copy for synchronous startup reads and mirrors writes asynchronously
 * over authenticated HTTPS PUT requests with strict timeout bounds.
 */
export class ExternalHttpKvStorageAdapter implements MemoryStorageAdapter {
  readonly backendName: MemoryStorageBackendKind = 'external_http_kv';
  readonly locationLabel: string;
  private readonly endpointUrl: string;
  private readonly bearerToken: string;
  private readonly shadowAdapter: AtomicFileStorageAdapter;

  constructor(params: { endpointUrl: string; bearerToken?: string; shadowFilePath?: string }) {
    if (!isAllowedExternalStoreUrl(params.endpointUrl)) {
      throw new Error('MEMORY_STORE_URL must use https:// (or http://localhost for local dev).');
    }
    this.endpointUrl = params.endpointUrl;
    this.bearerToken = (params.bearerToken || '').trim();
    this.locationLabel = new URL(params.endpointUrl).origin;
    this.shadowAdapter = new AtomicFileStorageAdapter(params.shadowFilePath || DEFAULT_MEMORY_FILE);
  }

  readSync(): Partial<DurableMemorySnapshotFile> | null {
    return this.shadowAdapter.readSync();
  }

  writeSync(snapshot: DurableMemorySnapshotFile): void {
    this.shadowAdapter.writeSync(snapshot);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.bearerToken) {
      headers.Authorization = `Bearer ${this.bearerToken}`;
    }
    void fetch(this.endpointUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify(snapshot),
      signal: AbortSignal.timeout(4000),
    }).catch(() => {
      // Shadow copy already persisted atomically; never crash request path on transient remote KV blip
    });
  }

  resetSync(removeBackingStore = false): void {
    this.shadowAdapter.resetSync(removeBackingStore);
  }
}

export function createDefaultStorageAdapter(options: DurableMemoryStoreOptions): MemoryStorageAdapter {
  if (options.storageAdapter) return options.storageAdapter;
  if (options.enableDiskPersistence === false) return new InMemoryStorageAdapter();

  const remoteUrl = (process.env.MEMORY_STORE_URL || '').trim();
  if (remoteUrl && isAllowedExternalStoreUrl(remoteUrl)) {
    return new ExternalHttpKvStorageAdapter({
      endpointUrl: remoteUrl,
      bearerToken: process.env.MEMORY_STORE_TOKEN,
      shadowFilePath: options.filePath || DEFAULT_MEMORY_FILE,
    });
  }
  return new AtomicFileStorageAdapter(options.filePath || DEFAULT_MEMORY_FILE);
}

/**
 * Pluggable persistence engine for:
 * - Cross-model ReviewMemoryCapsules
 * - Anti-Contradiction Recommendation Decision Ledgers
 * - Scheduled Branch Health Scan configs
 * - AI provider key cooldown states across restarts
 * - Per-file Git Blob-SHA finding cache snapshots
 *
 * Enforces strict bounded LRU eviction (`maxRepos` cap), skips redundant no-op writes,
 * and supports Atomic File, In-Memory, and External HTTP KV/Redis-REST adapters.
 */
export class DurableMemoryStore {
  private readonly filePath: string;
  private readonly maxRepos: number;
  private readonly maxDecisionsPerRepo: number;
  private readonly adapter: MemoryStorageAdapter;

  private capsulesByRepo = new Map<string, ReviewMemoryCapsule>();
  private decisionsByRepo = new Map<string, RecommendationDecision[]>();
  private schedules = new Map<string, ScheduledBranchScan>();
  private keyCooldowns = new Map<string, PersistedKeyCooldownState>();
  private blobCacheEntries: BlobCacheEntry[] = [];

  private evictedRepoCount = 0;
  private flushCount = 0;
  private lastFlushedAt: string | null = null;

  constructor(options: DurableMemoryStoreOptions = {}) {
    this.filePath = options.filePath || DEFAULT_MEMORY_FILE;
    this.maxRepos = Math.max(2, options.maxRepos ?? DEFAULT_MAX_REPOS);
    this.maxDecisionsPerRepo = Math.max(5, options.maxDecisionsPerRepo ?? DEFAULT_MAX_DECISIONS_PER_REPO);
    this.adapter = createDefaultStorageAdapter(options);
    this.loadFromAdapter();
  }

  private touchLru<V>(map: Map<string, V>, key: string, value: V, enforceCap = true): void {
    if (map.has(key)) {
      map.delete(key);
    }
    map.set(key, value);
    if (enforceCap && map.size > this.maxRepos) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) {
        map.delete(oldestKey);
        this.evictedRepoCount += 1;
      }
    }
  }

  private loadFromAdapter(): void {
    try {
      const parsed = this.adapter.readSync();
      if (!parsed || typeof parsed !== 'object') return;

      if (parsed.capsulesByRepo && typeof parsed.capsulesByRepo === 'object') {
        const entries = Object.entries(parsed.capsulesByRepo).slice(-this.maxRepos);
        for (const [k, v] of entries) {
          if (v && typeof v === 'object' && typeof v.repoFullName === 'string') {
            this.touchLru(this.capsulesByRepo, k, v, false);
          }
        }
      }

      if (parsed.decisionsByRepo && typeof parsed.decisionsByRepo === 'object') {
        const entries = Object.entries(parsed.decisionsByRepo).slice(-this.maxRepos);
        for (const [k, list] of entries) {
          if (Array.isArray(list)) {
            this.touchLru(
              this.decisionsByRepo,
              k,
              list.slice(0, this.maxDecisionsPerRepo),
              false,
            );
          }
        }
      }

      if (Array.isArray(parsed.schedules)) {
        for (const s of parsed.schedules) {
          if (s && typeof s.repoFullName === 'string' && typeof s.branch === 'string') {
            const key = `${s.repoFullName.trim().toLowerCase()}::${s.branch.trim().toLowerCase()}`;
            this.schedules.set(key, s);
          }
        }
      }

      if (parsed.keyCooldowns && typeof parsed.keyCooldowns === 'object') {
        const now = Date.now();
        for (const [keyId, state] of Object.entries(parsed.keyCooldowns)) {
          if (!state || typeof state !== 'object') continue;
          const activeModelCooldowns: Record<string, number> = {};
          if (state.modelCooldowns && typeof state.modelCooldowns === 'object') {
            for (const [m, until] of Object.entries(state.modelCooldowns)) {
              if (typeof until === 'number' && until > now) {
                activeModelCooldowns[m] = until;
              }
            }
          }
          const isStillPenalized =
            state.healthStatus === 'invalid' ||
            (state.healthStatus === 'rate_limited' && typeof state.cooldownUntil === 'number' && state.cooldownUntil > now) ||
            Object.keys(activeModelCooldowns).length > 0;
          if (isStillPenalized) {
            this.keyCooldowns.set(keyId, {
              healthStatus: state.healthStatus,
              cooldownUntil:
                state.cooldownUntil && state.cooldownUntil > now ? state.cooldownUntil : null,
              modelCooldowns: activeModelCooldowns,
              lastError: state.lastError ?? null,
              updatedAt: state.updatedAt || new Date().toISOString(),
            });
          }
        }
      }

      if (Array.isArray(parsed.blobCacheEntries) && parsed.blobCacheEntries.length > 0) {
        this.blobCacheEntries = parsed.blobCacheEntries.slice(-500);
        blobFindingCache.hydrateSnapshot(this.blobCacheEntries);
      }
    } catch {
      // If snapshot is unreadable or corrupted externally, start clean rather than crashing boot
    }
  }

  flushSync(): void {
    const nowIso = new Date().toISOString();
    const payload: DurableMemorySnapshotFile = {
      version: 1,
      updatedAt: nowIso,
      capsulesByRepo: Object.fromEntries(this.capsulesByRepo.entries()),
      decisionsByRepo: Object.fromEntries(this.decisionsByRepo.entries()),
      schedules: Array.from(this.schedules.values()),
      keyCooldowns: Object.fromEntries(this.keyCooldowns.entries()),
      blobCacheEntries: this.blobCacheEntries.slice(-500),
    };

    this.adapter.writeSync(payload);
    this.flushCount += 1;
    this.lastFlushedAt = nowIso;
  }

  getCapsule(repoKey: string): ReviewMemoryCapsule | null {
    const existing = this.capsulesByRepo.get(repoKey);
    if (!existing) return null;
    this.touchLru(this.capsulesByRepo, repoKey, existing, false);
    return existing;
  }

  setCapsule(repoKey: string, capsule: ReviewMemoryCapsule): void {
    const existing = this.capsulesByRepo.get(repoKey);
    const unchanged =
      existing !== undefined &&
      existing.updatedAt === capsule.updatedAt &&
      JSON.stringify(existing) === JSON.stringify(capsule);
    this.touchLru(this.capsulesByRepo, repoKey, capsule, true);
    if (!unchanged) {
      this.flushSync();
    }
  }

  getDecisions(repoKey: string): RecommendationDecision[] {
    const existing = this.decisionsByRepo.get(repoKey);
    if (!existing) return [];
    this.touchLru(this.decisionsByRepo, repoKey, existing, false);
    return existing;
  }

  setDecisions(repoKey: string, decisions: RecommendationDecision[]): void {
    const bounded = [...decisions]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, this.maxDecisionsPerRepo);
    const existing = this.decisionsByRepo.get(repoKey);
    const unchanged = existing !== undefined && JSON.stringify(existing) === JSON.stringify(bounded);
    this.touchLru(this.decisionsByRepo, repoKey, bounded, true);
    if (!unchanged) {
      this.flushSync();
    }
  }

  listAllDecisions(): RecommendationDecision[] {
    return Array.from(this.decisionsByRepo.values())
      .flat()
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  listDecisionRepos(): Array<[string, RecommendationDecision[]]> {
    return Array.from(this.decisionsByRepo.entries());
  }

  getSchedulesMap(): Map<string, ScheduledBranchScan> {
    return new Map(this.schedules.entries());
  }

  replaceSchedules(schedulesMap: Map<string, ScheduledBranchScan>): void {
    const prevSerialized = JSON.stringify(Array.from(this.schedules.entries()));
    this.schedules = new Map(schedulesMap.entries());
    const nextSerialized = JSON.stringify(Array.from(this.schedules.entries()));
    if (prevSerialized !== nextSerialized) {
      this.flushSync();
    }
  }

  persistBlobCacheSnapshot(entries: BlobCacheEntry[]): void {
    const bounded = entries.slice(-500);
    if (JSON.stringify(this.blobCacheEntries) === JSON.stringify(bounded)) return;
    this.blobCacheEntries = bounded;
    this.flushSync();
  }

  getBlobCacheEntries(): BlobCacheEntry[] {
    return [...this.blobCacheEntries];
  }

  getKeyCooldowns(): Record<string, PersistedKeyCooldownState> {
    const now = Date.now();
    const out: Record<string, PersistedKeyCooldownState> = {};
    for (const [keyId, state] of this.keyCooldowns.entries()) {
      const activeModels: Record<string, number> = {};
      for (const [m, until] of Object.entries(state.modelCooldowns || {})) {
        if (until > now) activeModels[m] = until;
      }
      if (
        state.healthStatus === 'invalid' ||
        (state.healthStatus === 'rate_limited' && state.cooldownUntil && state.cooldownUntil > now) ||
        Object.keys(activeModels).length > 0
      ) {
        out[keyId] = {
          ...state,
          modelCooldowns: activeModels,
        };
      }
    }
    return out;
  }

  saveKeyCooldowns(
    entries: Array<{
      id: string;
      healthStatus: 'healthy' | 'rate_limited' | 'invalid';
      cooldownUntil: number | null;
      modelCooldowns?: Record<string, number>;
      lastError?: string | null;
    }>,
  ): void {
    const now = Date.now();
    let changed = false;
    for (const entry of entries) {
      const activeModels: Record<string, number> = {};
      for (const [m, until] of Object.entries(entry.modelCooldowns || {})) {
        if (until > now) activeModels[m] = until;
      }
      const isPenalized =
        entry.healthStatus === 'invalid' ||
        (entry.healthStatus === 'rate_limited' && entry.cooldownUntil && entry.cooldownUntil > now) ||
        Object.keys(activeModels).length > 0;

      if (!isPenalized) {
        if (this.keyCooldowns.delete(entry.id)) {
          changed = true;
        }
        continue;
      }

      const nextState: PersistedKeyCooldownState = {
        healthStatus: entry.healthStatus,
        cooldownUntil: entry.cooldownUntil && entry.cooldownUntil > now ? entry.cooldownUntil : null,
        modelCooldowns: activeModels,
        lastError: entry.lastError ?? null,
        updatedAt: new Date(now).toISOString(),
      };
      const prev = this.keyCooldowns.get(entry.id);
      if (
        !prev ||
        prev.healthStatus !== nextState.healthStatus ||
        prev.cooldownUntil !== nextState.cooldownUntil ||
        JSON.stringify(prev.modelCooldowns || {}) !== JSON.stringify(nextState.modelCooldowns || {})
      ) {
        this.keyCooldowns.set(entry.id, nextState);
        changed = true;
      }
    }
    if (changed) {
      this.flushSync();
    }
  }

  getTelemetry(): DurableStoreTelemetry {
    let totalDecisionsStored = 0;
    for (const list of this.decisionsByRepo.values()) {
      totalDecisionsStored += list.length;
    }
    return {
      storageBackend: this.adapter.backendName,
      adapterLocation: this.adapter.locationLabel,
      mssqlMigrationReady: true,
      filePath: this.filePath,
      maxReposCap: this.maxRepos,
      maxDecisionsPerRepoCap: this.maxDecisionsPerRepo,
      trackedCapsuleRepos: this.capsulesByRepo.size,
      trackedLedgerRepos: this.decisionsByRepo.size,
      totalDecisionsStored,
      scheduledScansCount: this.schedules.size,
      persistedKeyCooldownsCount: Object.keys(this.getKeyCooldowns()).length,
      persistedBlobCacheEntriesCount: this.blobCacheEntries.length,
      evictedRepoCount: this.evictedRepoCount,
      flushCount: this.flushCount,
      lastFlushedAt: this.lastFlushedAt,
    };
  }

  resetForTesting(removeFile = false): void {
    this.capsulesByRepo.clear();
    this.decisionsByRepo.clear();
    this.schedules.clear();
    this.keyCooldowns.clear();
    this.blobCacheEntries = [];
    this.evictedRepoCount = 0;
    this.flushCount = 0;
    this.lastFlushedAt = null;
    this.adapter.resetSync?.(removeFile);
  }
}

export const durableMemoryStore = new DurableMemoryStore();
