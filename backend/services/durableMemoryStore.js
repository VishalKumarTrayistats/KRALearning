import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { blobFindingCache } from './blobCacheService.js';

const DEFAULT_MEMORY_FILE = path.join(process.cwd(), '.runtime-memory', 'ai-memory-store.json');
const DEFAULT_MAX_REPOS = Math.max(50, Number(process.env.MEMORY_MAX_REPOS || 500));
const DEFAULT_MAX_DECISIONS_PER_REPO = Math.max(20, Number(process.env.MEMORY_MAX_DECISIONS_PER_REPO || 120));

/**
 * ============================================================================
 * CONCEPT: Durable Cross-Model Memory & Anti-Contradiction Decision Ledger
 * ============================================================================
 * Atomic local JSON file adapter (write-temp + renameSync) so restarts/crashes never corrupt state.
 * Persists Cross-Model Memory Capsules, developer accept/dismiss decisions, and API key cooldowns.
 */
export class AtomicFileStorageAdapter  {
  backendName = 'atomic_json_file';
  locationLabel;
  filePath;

  constructor(filePath = DEFAULT_MEMORY_FILE) {
    this.filePath = filePath;
    this.locationLabel = filePath;
  }

  readSync() {
    if (!fs.existsSync(this.filePath)) return null;
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  }

  writeSync(snapshot) {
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

  resetSync(removeBackingStore = false) {
    if (removeBackingStore && fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
  }
}

/**
 * Pure in-memory adapter for unit tests or ephemeral stateless containers.
 */
export class InMemoryStorageAdapter  {
  backendName = 'memory_only';
  locationLabel = 'in-memory';
  snapshot = null;

  readSync() {
    return this.snapshot ? JSON.parse(JSON.stringify(this.snapshot)) : null;
  }

  writeSync(snapshot) {
    this.snapshot = JSON.parse(JSON.stringify(snapshot));
  }

  resetSync() {
    this.snapshot = null;
  }
}

function isAllowedExternalStoreUrl(rawUrl) {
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
export class ExternalHttpKvStorageAdapter  {
  backendName = 'external_http_kv';
  locationLabel;
  endpointUrl;
  bearerToken;
  shadowAdapter;

  constructor(params) {
    if (!isAllowedExternalStoreUrl(params.endpointUrl)) {
      throw new Error('MEMORY_STORE_URL must use https:// (or http://localhost for local dev).');
    }
    this.endpointUrl = params.endpointUrl;
    this.bearerToken = (params.bearerToken || '').trim();
    this.locationLabel = new URL(params.endpointUrl).origin;
    this.shadowAdapter = new AtomicFileStorageAdapter(params.shadowFilePath || DEFAULT_MEMORY_FILE);
  }

  readSync() {
    return this.shadowAdapter.readSync();
  }

  writeSync(snapshot) {
    this.shadowAdapter.writeSync(snapshot);
    const headers = {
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

  resetSync(removeBackingStore = false) {
    this.shadowAdapter.resetSync(removeBackingStore);
  }
}

/**
 * Supabase PostgreSQL storage adapter (`app_kv_snapshots` in `001_supabase_schema.sql`).
 * Keeps a fast local atomic shadow copy for synchronous startup reads and mirrors
 * writes asynchronously to Supabase PostgreSQL.
 */
export class SupabasePgStorageAdapter {
  backendName = 'supabase_postgres';
  locationLabel = 'supabase:app_kv_snapshots';
  storeKey;
  pool;
  shadowAdapter;

  constructor(params) {
    this.storeKey = params.storeKey || 'ai_memory_store';
    this.shadowAdapter = new AtomicFileStorageAdapter(params.shadowFilePath || DEFAULT_MEMORY_FILE);
    this.pool = new Pool({
      connectionString: params.connectionString,
      max: 3,
      idleTimeoutMillis: 15_000,
      connectionTimeoutMillis: 10_000,
    });
  }

  readSync() {
    return this.shadowAdapter.readSync();
  }

  async hydrateFromSupabase() {
    try {
      const res = await this.pool.query(
        'SELECT payload FROM app_kv_snapshots WHERE store_key = $1 LIMIT 1',
        [this.storeKey],
      );
      if (res.rows[0]?.payload && typeof res.rows[0].payload === 'object') {
        this.shadowAdapter.writeSync(res.rows[0].payload);
        return res.rows[0].payload;
      }
    } catch {
      // Non-fatal: local shadow copy remains available
    }
    return null;
  }

  writeSync(snapshot) {
    this.shadowAdapter.writeSync(snapshot);
    void this.pool
      .query(
        `INSERT INTO app_kv_snapshots (store_key, payload, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (store_key) DO UPDATE SET
           payload = EXCLUDED.payload,
           updated_at = NOW()`,
        [this.storeKey, JSON.stringify(snapshot)],
      )
      .catch(() => {
        // Shadow copy already persisted atomically; never crash request path
      });
  }

  resetSync(removeBackingStore = false) {
    this.shadowAdapter.resetSync(removeBackingStore);
  }
}

export function createDefaultStorageAdapter(options) {
  if (options.storageAdapter) return options.storageAdapter;
  if (options.enableDiskPersistence === false) return new InMemoryStorageAdapter();

  const supabaseUrl = (
    process.env.SUPABASE_DB_URL ||
    process.env.PGVECTOR_URL ||
    process.env.DATABASE_URL ||
    ''
  ).trim();
  if (supabaseUrl && /^postgres(ql)?:\/\//i.test(supabaseUrl)) {
    return new SupabasePgStorageAdapter({
      connectionString: supabaseUrl,
      shadowFilePath: options.filePath || DEFAULT_MEMORY_FILE,
    });
  }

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
  filePath;
  maxRepos;
  maxDecisionsPerRepo;
  adapter;

  capsulesByRepo = new Map();
  decisionsByRepo = new Map();
  schedules = new Map();
  keyCooldowns = new Map();
  blobCacheEntries = [];

  evictedRepoCount = 0;
  flushCount = 0;
  lastFlushedAt = null;

  constructor(options = {}) {
    this.filePath = options.filePath || DEFAULT_MEMORY_FILE;
    this.maxRepos = Math.max(2, options.maxRepos ?? DEFAULT_MAX_REPOS);
    this.maxDecisionsPerRepo = Math.max(5, options.maxDecisionsPerRepo ?? DEFAULT_MAX_DECISIONS_PER_REPO);
    this.adapter = createDefaultStorageAdapter(options);
    this.loadFromAdapter();
  }

  /**
   * Hydrates in-memory state from Supabase PostgreSQL on startup so the server
   * always serves the latest persisted DB state rather than stale local files.
   */
  async hydrate() {
    if (typeof this.adapter?.hydrateFromSupabase === 'function') {
      const remote = await this.adapter.hydrateFromSupabase();
      if (remote) {
        this.capsulesByRepo.clear();
        this.decisionsByRepo.clear();
        this.schedules.clear();
        this.keyCooldowns.clear();
        this.blobCacheEntries = [];
        this.loadFromAdapter();
      }
    }
  }

  touchLru(map, key, value, enforceCap = true) {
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

  loadFromAdapter() {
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
          const activeModelCooldowns = {};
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

  flushSync() {
    const nowIso = new Date().toISOString();
    const payload = {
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

  getCapsule(repoKey) {
    const existing = this.capsulesByRepo.get(repoKey);
    if (!existing) return null;
    this.touchLru(this.capsulesByRepo, repoKey, existing, false);
    return existing;
  }

  setCapsule(repoKey, capsule) {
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

  getDecisions(repoKey) {
    const existing = this.decisionsByRepo.get(repoKey);
    if (!existing) return [];
    this.touchLru(this.decisionsByRepo, repoKey, existing, false);
    return existing;
  }

  setDecisions(repoKey, decisions) {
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

  listAllDecisions() {
    return Array.from(this.decisionsByRepo.values())
      .flat()
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  listDecisionRepos() {
    return Array.from(this.decisionsByRepo.entries());
  }

  getSchedulesMap() {
    return new Map(this.schedules.entries());
  }

  replaceSchedules(schedulesMap) {
    const prevSerialized = JSON.stringify(Array.from(this.schedules.entries()));
    this.schedules = new Map(schedulesMap.entries());
    const nextSerialized = JSON.stringify(Array.from(this.schedules.entries()));
    if (prevSerialized !== nextSerialized) {
      this.flushSync();
    }
  }

  persistBlobCacheSnapshot(entries) {
    const bounded = entries.slice(-500);
    if (JSON.stringify(this.blobCacheEntries) === JSON.stringify(bounded)) return;
    this.blobCacheEntries = bounded;
    this.flushSync();
  }

  getBlobCacheEntries() {
    return [...this.blobCacheEntries];
  }

  getKeyCooldowns() {
    const now = Date.now();
    const out = {};
    for (const [keyId, state] of this.keyCooldowns.entries()) {
      const activeModels = {};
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
    entries,
  ) {
    const now = Date.now();
    let changed = false;
    for (const entry of entries) {
      const activeModels = {};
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

      const nextState = {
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

  getTelemetry() {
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

  resetForTesting(removeFile = false) {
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
