import crypto from 'crypto';

export interface GitHubQuotaSnapshot {
  synced: boolean;
  source: 'github_rate_limit_api' | 'github_response_headers' | 'unsynced';
  syncedAt: string | null;
  limit: number | null;
  remaining: number | null;
  used: number | null;
  resetAt: string | null;
  activeRequests: number;
  maxConcurrent: number;
  pointsUsedLastMinute: number;
  maxPointsPerMinute: number;
  etagHits304: number;
  cacheHits: number;
  singleFlightCoalesced: number;
  throttledCount: number;
}

export interface GeminiPacerSnapshot {
  source: 'live_runtime_telemetry';
  upstreamQuotaApiSupported: false;
  activeRequests: number;
  maxConcurrent: number;
  requestsLastMinute: number;
  actualTokensLastMinute: number;
  totalRequestsObserved: number;
  totalPromptTokensObserved: number;
  totalOutputTokensObserved: number;
  lastResponseAt: string | null;
  rateLimited: boolean;
  cooldownUntil: string | null;
  lastRateLimitError: string | null;
  localPacerConfigured: boolean;
  remainingRpm: number;
  maxRpm: number;
  estimatedTokensLastMinute: number;
  remainingTpm: number;
  maxTpm: number;
  throttledWaitCount: number;
  reviewCacheSize: number;
  reviewCacheHits: number;
  reviewCacheMisses: number;
  reviewCacheHitRatePct: number;
}

interface ScopedGitHubRateState {
  synced: boolean;
  source: 'github_rate_limit_api' | 'github_response_headers' | 'unsynced';
  syncedAt: string | null;
  limit: number | null;
  remaining: number | null;
  used: number | null;
  resetEpochSec: number | null;
}

interface EtagCacheEntry {
  etag?: string;
  status: number;
  bodyText: string;
  contentType: string;
  storedAt: number;
  expiresAt: number;
}

interface ReviewCacheEntry<T = unknown> {
  value: T;
  storedAt: number;
  expiresAt: number;
}

const GITHUB_SAFETY_RESERVE = 75;
const GITHUB_MAX_CONCURRENT = Math.max(2, Number(process.env.GITHUB_MAX_CONCURRENT || 10));
const GITHUB_MAX_POINTS_PER_MIN = Math.max(100, Number(process.env.GITHUB_MAX_POINTS_PER_MIN || 800));
const GITHUB_CACHE_MAX_ENTRIES = 300;
const GITHUB_MAX_SCOPED_LIMITS = Math.max(50, Number(process.env.GITHUB_MAX_SCOPED_LIMITS || 500));
const GITHUB_WAIT_QUEUE_MAX = 200;
const GITHUB_DEFAULT_TTL_MS = 90_000;

const GEMINI_MAX_CONCURRENT = Math.max(1, Number(process.env.GEMINI_MAX_CONCURRENT || 2));
const GEMINI_MAX_RPM = Math.max(5, Number(process.env.GEMINI_MAX_RPM || 60));
const GEMINI_MAX_TPM = Math.max(50_000, Number(process.env.GEMINI_MAX_TPM || 1_000_000));
const GEMINI_WAIT_QUEUE_MAX = 200;
const REVIEW_CACHE_MAX_ENTRIES = 250;
const REVIEW_CACHE_TTL_MS = 15 * 60 * 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalStringify(item))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`).join(',')}}`;
}

export function deriveGitHubScopeKey(tokenOrAuthHeader?: string): string {
  const cleaned = (tokenOrAuthHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!cleaned) return 'anonymous';
  return crypto.createHash('sha256').update(cleaned).digest('hex').slice(0, 12);
}

function buildCacheKey(url: string, authScope?: string): string {
  return `${deriveGitHubScopeKey(authScope)}:${url}`;
}

function emptyScopedRateState(): ScopedGitHubRateState {
  return {
    synced: false,
    source: 'unsynced',
    syncedAt: null,
    limit: null,
    remaining: null,
    used: null,
    resetEpochSec: null,
  };
}

/**
 * Real-Time GitHub Quota Governor + ETag 304 Conditional Cache + Single-Flight Coalescer.
 * Never fabricates static 5,000/5,000 values — all rate-limit numbers come directly from
 * live GitHub HTTP response headers (`X-RateLimit-*`) or GitHub's zero-quota `GET /rate_limit`.
 */
export class GitHubQuotaGovernor {
  private scopedLimits = new Map<string, ScopedGitHubRateState>();
  private lastUpdatedScope = 'anonymous';
  private activeRequests = 0;
  private waitQueue: Array<() => void> = [];
  private minutePoints: Array<{ ts: number; pts: number }> = [];
  private etagCache = new Map<string, EtagCacheEntry>();
  private inFlightGets = new Map<string, Promise<{ status: number; bodyText: string; contentType: string }>>();

  private etagHits304 = 0;
  private cacheHits = 0;
  private singleFlightCoalesced = 0;
  private throttledCount = 0;

  private readonly maxConcurrent: number;
  private readonly maxPointsPerMin: number;
  private readonly maxScopedLimits: number;

  constructor(
    maxConcurrent = GITHUB_MAX_CONCURRENT,
    maxPointsPerMin = GITHUB_MAX_POINTS_PER_MIN,
    maxScopedLimits = GITHUB_MAX_SCOPED_LIMITS,
  ) {
    this.maxConcurrent = maxConcurrent;
    this.maxPointsPerMin = maxPointsPerMin;
    this.maxScopedLimits = Math.max(2, maxScopedLimits);
  }

  private getOrCreateScopeState(scopeKey: string): ScopedGitHubRateState {
    let state = this.scopedLimits.get(scopeKey);
    if (state) {
      // Refresh LRU position on active token usage
      this.scopedLimits.delete(scopeKey);
      this.scopedLimits.set(scopeKey, state);
      return state;
    }
    state = emptyScopedRateState();
    this.scopedLimits.set(scopeKey, state);
    if (this.scopedLimits.size > this.maxScopedLimits) {
      const oldestKey = this.scopedLimits.keys().next().value;
      if (oldestKey !== undefined) {
        this.scopedLimits.delete(oldestKey);
      }
    }
    return state;
  }

  private pruneMinutePoints(now = Date.now()): number {
    const cutoff = now - 60_000;
    while (this.minutePoints.length > 0 && this.minutePoints[0].ts < cutoff) {
      this.minutePoints.shift();
    }
    return this.minutePoints.reduce((acc, item) => acc + item.pts, 0);
  }

  private async acquireSlot(points: number, scopeKey: string): Promise<void> {
    // 1. Bounded Concurrency Semaphore with timeout guard
    if (this.activeRequests >= this.maxConcurrent) {
      if (this.waitQueue.length >= GITHUB_WAIT_QUEUE_MAX) {
        throw new Error('GitHub quota governor wait queue saturated. Retry shortly.');
      }
      this.throttledCount += 1;
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const wake = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          const idx = this.waitQueue.indexOf(wake);
          if (idx >= 0) this.waitQueue.splice(idx, 1);
          reject(new Error('GitHub quota governor slot wait timed out.'));
        }, 15_000);
        timer.unref?.();
        this.waitQueue.push(wake);
      });
    }
    this.activeRequests += 1;

    // 2. Respect live primary quota if GitHub reported near-zero remaining and reset is imminent (< 10s)
    const state = this.scopedLimits.get(scopeKey);
    if (state?.synced && state.remaining !== null && state.remaining <= 2 && state.resetEpochSec) {
      const waitMs = state.resetEpochSec * 1000 - Date.now();
      if (waitMs > 0 && waitMs <= 10_000) {
        this.throttledCount += 1;
        await sleep(waitMs + 100);
      }
    }

    // 3. Respect secondary per-minute point budget (<800/min, under GitHub's 900/min wall)
    let usedPts = this.pruneMinutePoints();
    let safetyLoops = 0;
    while (usedPts + points > this.maxPointsPerMin && safetyLoops < 10) {
      this.throttledCount += 1;
      const oldest = this.minutePoints[0];
      const waitMs = oldest ? Math.min(2500, Math.max(150, oldest.ts + 60_000 - Date.now())) : 500;
      await sleep(waitMs);
      usedPts = this.pruneMinutePoints();
      safetyLoops += 1;
    }

    this.minutePoints.push({ ts: Date.now(), pts: points });
  }

  private releaseSlot(): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }

  recordHeaders(
    headers: Headers | Record<string, string | null | undefined>,
    authScope?: string,
  ): void {
    const read = (name: string): string | null => {
      if (headers instanceof Headers) return headers.get(name);
      const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
      return key ? (headers[key] ?? null) : null;
    };

    const limRaw = read('x-ratelimit-limit');
    const remRaw = read('x-ratelimit-remaining');
    const usedRaw = read('x-ratelimit-used');
    const resetRaw = read('x-ratelimit-reset');

    const lim = limRaw !== null ? Number(limRaw) : NaN;
    const rem = remRaw !== null ? Number(remRaw) : NaN;
    const used = usedRaw !== null ? Number(usedRaw) : NaN;
    const reset = resetRaw !== null ? Number(resetRaw) : NaN;

    if (!Number.isFinite(lim) && !Number.isFinite(rem)) {
      return;
    }

    const scopeKey = deriveGitHubScopeKey(authScope);
    const state = this.getOrCreateScopeState(scopeKey);
    if (Number.isFinite(lim) && lim > 0) state.limit = lim;
    if (Number.isFinite(rem) && rem >= 0) state.remaining = rem;
    if (Number.isFinite(used) && used >= 0) {
      state.used = used;
    } else if (state.limit !== null && state.remaining !== null) {
      state.used = Math.max(0, state.limit - state.remaining);
    }
    if (Number.isFinite(reset) && reset > 0) state.resetEpochSec = reset;
    state.synced = state.limit !== null && state.remaining !== null;
    state.source = 'github_response_headers';
    state.syncedAt = new Date().toISOString();
    this.lastUpdatedScope = scopeKey;
  }

  syncRateLimitCore(
    core: { limit: number; remaining: number; used: number; reset: number },
    authScope?: string,
  ): void {
    const scopeKey = deriveGitHubScopeKey(authScope);
    const state = this.getOrCreateScopeState(scopeKey);
    if (Number.isFinite(core.limit) && core.limit > 0) state.limit = core.limit;
    if (Number.isFinite(core.remaining) && core.remaining >= 0) state.remaining = core.remaining;
    if (Number.isFinite(core.used) && core.used >= 0) {
      state.used = core.used;
    } else if (state.limit !== null && state.remaining !== null) {
      state.used = Math.max(0, state.limit - state.remaining);
    }
    if (Number.isFinite(core.reset) && core.reset > 0) state.resetEpochSec = core.reset;
    state.synced = state.limit !== null && state.remaining !== null;
    state.source = 'github_rate_limit_api';
    state.syncedAt = new Date().toISOString();
    this.lastUpdatedScope = scopeKey;
  }

  isNearExhaustion(authScope?: string): boolean {
    const scopeKey = authScope !== undefined ? deriveGitHubScopeKey(authScope) : this.lastUpdatedScope;
    const state = this.scopedLimits.get(scopeKey);
    if (!state?.synced || state.remaining === null) return false;
    return state.remaining <= GITHUB_SAFETY_RESERVE;
  }

  private setCacheEntry(key: string, entry: EtagCacheEntry): void {
    if (this.etagCache.has(key)) {
      this.etagCache.delete(key);
    }
    this.etagCache.set(key, entry);
    if (this.etagCache.size > GITHUB_CACHE_MAX_ENTRIES) {
      const oldestKey = this.etagCache.keys().next().value;
      if (oldestKey) this.etagCache.delete(oldestKey);
    }
  }

  /**
   * Drop-in read-only replacement for `fetch()` on GitHub REST API endpoints.
   * - Enforces strict read-only policy: blocks POST/PUT/PATCH/DELETE so this app can never merge, commit, or mutate GitHub PRs.
   * - GET requests benefit from TTL caching, ETag 304 zero-quota revalidation, and single-flight coalescing.
   */
  async fetch(
    url: string,
    init: RequestInit = {},
    options: { ttlMs?: number; bypassCache?: boolean; fetchImpl?: typeof globalThis.fetch } = {},
  ): Promise<Response> {
    const method = (init.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      throw new Error(
        `Read-only GitHub policy: ${method} requests are disabled. This platform only analyzes pull requests and provides suggestions.`,
      );
    }
    const isGet = method === 'GET';
    const points = 1;
    const ttlMs = options.ttlMs ?? GITHUB_DEFAULT_TTL_MS;
    const fetchFn = options.fetchImpl ?? globalThis.fetch;

    const headerObj = new Headers(init.headers);
    const authHeader = headerObj.get('authorization') || undefined;
    const scopeKey = deriveGitHubScopeKey(authHeader);
    const cacheKey = isGet ? buildCacheKey(url, authHeader) : '';

    // 1. Fresh TTL cache hit -> 0 GitHub calls
    if (isGet && !options.bypassCache) {
      const cached = this.etagCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        // Refresh LRU order on hot ETag hit
        this.etagCache.delete(cacheKey);
        this.etagCache.set(cacheKey, cached);
        this.cacheHits += 1;
        return new Response(cached.bodyText, {
          status: cached.status,
          headers: { 'content-type': cached.contentType, 'x-cache': 'HIT' },
        });
      }

      // 2. In-flight single-flight deduplication
      const pending = this.inFlightGets.get(cacheKey);
      if (pending) {
        this.singleFlightCoalesced += 1;
        const shared = await pending;
        return new Response(shared.bodyText, {
          status: shared.status,
          headers: { 'content-type': shared.contentType, 'x-cache': 'COALESCED' },
        });
      }
    }

    const executeRequest = async (): Promise<{ status: number; bodyText: string; contentType: string }> => {
      await this.acquireSlot(points, scopeKey);
      try {
        const reqHeaders = new Headers(init.headers);
        const staleCached = isGet ? this.etagCache.get(cacheKey) : undefined;
        if (isGet && staleCached?.etag && !options.bypassCache) {
          reqHeaders.set('If-None-Match', staleCached.etag);
        }

        const res = await fetchFn(url, {
          ...init,
          headers: reqHeaders,
          signal: init.signal ?? AbortSignal.timeout(12_000),
        });
        this.recordHeaders(res.headers, authHeader);

        // 304 Not Modified does NOT count against GitHub's primary rate limit!
        if (res.status === 304 && staleCached) {
          this.etagHits304 += 1;
          const refreshed: EtagCacheEntry = {
            ...staleCached,
            storedAt: Date.now(),
            expiresAt: Date.now() + ttlMs,
          };
          this.setCacheEntry(cacheKey, refreshed);
          return {
            status: staleCached.status,
            bodyText: staleCached.bodyText,
            contentType: staleCached.contentType,
          };
        }

        const bodyText = await res.text();
        const contentType = res.headers.get('content-type') || 'application/json';

        if (isGet && res.ok) {
          const etag = res.headers.get('etag') || undefined;
          this.setCacheEntry(cacheKey, {
            etag,
            status: res.status,
            bodyText,
            contentType,
            storedAt: Date.now(),
            expiresAt: Date.now() + ttlMs,
          });
        }

        return { status: res.status, bodyText, contentType };
      } finally {
        this.releaseSlot();
      }
    };

    if (isGet && !options.bypassCache) {
      const promise = executeRequest();
      this.inFlightGets.set(cacheKey, promise);
      try {
        const result = await promise;
        return new Response(result.bodyText, {
          status: result.status,
          headers: { 'content-type': result.contentType, 'x-cache': 'MISS' },
        });
      } finally {
        this.inFlightGets.delete(cacheKey);
      }
    }

    const result = await executeRequest();
    return new Response(result.bodyText, {
      status: result.status,
      headers: { 'content-type': result.contentType },
    });
  }

  getSnapshot(authScope?: string): GitHubQuotaSnapshot {
    const scopeKey = authScope !== undefined ? deriveGitHubScopeKey(authScope) : this.lastUpdatedScope;
    const state = this.scopedLimits.get(scopeKey) ?? emptyScopedRateState();
    return {
      synced: state.synced,
      source: state.source,
      syncedAt: state.syncedAt,
      limit: state.limit,
      remaining: state.remaining,
      used: state.used,
      resetAt: state.resetEpochSec ? new Date(state.resetEpochSec * 1000).toISOString() : null,
      activeRequests: this.activeRequests,
      maxConcurrent: this.maxConcurrent,
      pointsUsedLastMinute: this.pruneMinutePoints(),
      maxPointsPerMinute: this.maxPointsPerMin,
      etagHits304: this.etagHits304,
      cacheHits: this.cacheHits,
      singleFlightCoalesced: this.singleFlightCoalesced,
      throttledCount: this.throttledCount,
    };
  }

  getScaleBounds(): {
    scopedLimitsCount: number;
    maxScopedLimitsCap: number;
    etagCacheCount: number;
    etagCacheMaxCap: number;
    waitQueueDepth: number;
    waitQueueCap: number;
  } {
    return {
      scopedLimitsCount: this.scopedLimits.size,
      maxScopedLimitsCap: this.maxScopedLimits,
      etagCacheCount: this.etagCache.size,
      etagCacheMaxCap: GITHUB_CACHE_MAX_ENTRIES,
      waitQueueDepth: this.waitQueue.length,
      waitQueueCap: GITHUB_WAIT_QUEUE_MAX,
    };
  }

  resetForTesting(): void {
    this.scopedLimits.clear();
    this.lastUpdatedScope = 'anonymous';
    this.minutePoints = [];
    this.etagCache.clear();
    this.inFlightGets.clear();
    this.etagHits304 = 0;
    this.cacheHits = 0;
    this.singleFlightCoalesced = 0;
    this.throttledCount = 0;
  }
}

/**
 * Gemini Real-Time Runtime Telemetry + Local Queue Pacer + Content-Hash Review Result Cache.
 *
 * IMPORTANT: Google's Gemini REST API (`generativelanguage.googleapis.com`) does not return
 * `X-RateLimit-Remaining` headers or expose a remaining-quota endpoint. Therefore this tracker
 * records 100% real-time observed requests, actual `usageMetadata` tokens returned by Gemini,
 * and live `429 RESOURCE_EXHAUSTED` cooldowns, while keeping local pacer ceilings explicitly
 * labeled as local queue pacing config rather than Google's account quota.
 */
export class GeminiQuotaGovernor {
  private activeRequests = 0;
  private waitQueue: Array<() => void> = [];
  private minuteCalls: Array<{ ts: number; tokens: number }> = [];
  private actualMinuteUsage: Array<{ ts: number; promptTokens: number; outputTokens: number }> = [];
  private totalRequestsObserved = 0;
  private totalPromptTokensObserved = 0;
  private totalOutputTokensObserved = 0;
  private lastResponseAt: string | null = null;
  private cooldownUntilMs: number | null = null;
  private lastRateLimitError: string | null = null;
  private throttledWaitCount = 0;

  private reviewCache = new Map<string, ReviewCacheEntry>();
  private inFlightReviews = new Map<string, Promise<unknown>>();
  private cacheHits = 0;
  private cacheMisses = 0;

  private readonly maxConcurrent: number;
  private readonly maxRpm: number;
  private readonly maxTpm: number;
  private readonly maxReviewCacheEntries: number;

  constructor(
    maxConcurrent = GEMINI_MAX_CONCURRENT,
    maxRpm = GEMINI_MAX_RPM,
    maxTpm = GEMINI_MAX_TPM,
    maxReviewCacheEntries = REVIEW_CACHE_MAX_ENTRIES,
  ) {
    this.maxConcurrent = maxConcurrent;
    this.maxRpm = maxRpm;
    this.maxTpm = maxTpm;
    this.maxReviewCacheEntries = Math.max(2, maxReviewCacheEntries);
  }

  private pruneWindow(now = Date.now()): { calls: number; tokens: number } {
    const cutoff = now - 60_000;
    while (this.minuteCalls.length > 0 && this.minuteCalls[0].ts < cutoff) {
      this.minuteCalls.shift();
    }
    let tokens = 0;
    for (const c of this.minuteCalls) tokens += c.tokens;
    return { calls: this.minuteCalls.length, tokens };
  }

  private pruneActualUsage(now = Date.now()): { calls: number; tokens: number } {
    const cutoff = now - 60_000;
    while (this.actualMinuteUsage.length > 0 && this.actualMinuteUsage[0].ts < cutoff) {
      this.actualMinuteUsage.shift();
    }
    let tokens = 0;
    for (const u of this.actualMinuteUsage) tokens += u.promptTokens + u.outputTokens;
    return { calls: this.actualMinuteUsage.length, tokens };
  }

  /**
   * Records real token counts returned directly by Gemini's `response.usageMetadata`.
   */
  recordActualUsage(promptTokens: number, outputTokens: number): void {
    const safePrompt = Math.max(0, Math.round(promptTokens || 0));
    const safeOutput = Math.max(0, Math.round(outputTokens || 0));
    const now = Date.now();
    this.actualMinuteUsage.push({ ts: now, promptTokens: safePrompt, outputTokens: safeOutput });
    this.totalRequestsObserved += 1;
    this.totalPromptTokensObserved += safePrompt;
    this.totalOutputTokensObserved += safeOutput;
    this.lastResponseAt = new Date(now).toISOString();
    if (this.cooldownUntilMs && this.cooldownUntilMs <= now) {
      this.cooldownUntilMs = null;
    }
  }

  /**
   * Records a real HTTP 429 / RESOURCE_EXHAUSTED response returned by Gemini.
   */
  recordRateLimitError(message: string, cooldownMs = 60_000): void {
    const now = Date.now();
    this.cooldownUntilMs = now + Math.max(5_000, cooldownMs);
    this.lastRateLimitError = message.slice(0, 300);
  }

  async schedule<T>(estimatedTokens: number, task: () => Promise<T>): Promise<T> {
    const safeEstTokens = Math.max(250, Math.min(250_000, Math.round(estimatedTokens)));

    if (this.activeRequests >= this.maxConcurrent) {
      if (this.waitQueue.length >= GEMINI_WAIT_QUEUE_MAX) {
        throw new Error('AI review pacer wait queue saturated. Retry shortly.');
      }
      this.throttledWaitCount += 1;
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const wake = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          const idx = this.waitQueue.indexOf(wake);
          if (idx >= 0) this.waitQueue.splice(idx, 1);
          reject(new Error('AI review pacer slot wait timed out.'));
        }, 20_000);
        timer.unref?.();
        this.waitQueue.push(wake);
      });
    }
    this.activeRequests += 1;

    try {
      let stats = this.pruneWindow();
      let guard = 0;
      while ((stats.calls >= this.maxRpm || stats.tokens + safeEstTokens > this.maxTpm) && guard < 12) {
        this.throttledWaitCount += 1;
        const oldest = this.minuteCalls[0];
        const waitMs = oldest ? Math.min(3000, Math.max(200, oldest.ts + 60_000 - Date.now())) : 500;
        await sleep(waitMs);
        stats = this.pruneWindow();
        guard += 1;
      }

      this.minuteCalls.push({ ts: Date.now(), tokens: safeEstTokens });
      return await task();
    } finally {
      this.activeRequests = Math.max(0, this.activeRequests - 1);
      const next = this.waitQueue.shift();
      if (next) next();
    }
  }

  computeReviewCacheKey(parts: Record<string, unknown>): string {
    const stable = canonicalStringify(parts);
    return crypto.createHash('sha256').update(stable).digest('hex');
  }

  getCachedReview<T>(key: string): T | null {
    const entry = this.reviewCache.get(key);
    if (!entry) {
      this.cacheMisses += 1;
      return null;
    }
    if (entry.expiresAt <= Date.now()) {
      this.reviewCache.delete(key);
      this.cacheMisses += 1;
      return null;
    }
    // Refresh LRU order on cache hit
    this.reviewCache.delete(key);
    this.reviewCache.set(key, entry);
    this.cacheHits += 1;
    return entry.value as T;
  }

  setCachedReview<T>(key: string, value: T, ttlMs = REVIEW_CACHE_TTL_MS): void {
    if (this.reviewCache.has(key)) {
      this.reviewCache.delete(key);
    }
    this.reviewCache.set(key, {
      value,
      storedAt: Date.now(),
      expiresAt: Date.now() + ttlMs,
    });
    if (this.reviewCache.size > this.maxReviewCacheEntries) {
      const oldestKey = this.reviewCache.keys().next().value;
      if (oldestKey) this.reviewCache.delete(oldestKey);
    }
  }

  getScaleBounds(): {
    reviewCacheCount: number;
    reviewCacheMaxCap: number;
    waitQueueDepth: number;
    waitQueueCap: number;
  } {
    return {
      reviewCacheCount: this.reviewCache.size,
      reviewCacheMaxCap: this.maxReviewCacheEntries,
      waitQueueDepth: this.waitQueue.length,
      waitQueueCap: GEMINI_WAIT_QUEUE_MAX,
    };
  }

  /**
   * Single-flight wrapper for full review execution:
   * - Returns cached result immediately on SHA hit (0 GitHub + 0 Gemini calls).
   * - Shares one in-flight execution if duplicate requests arrive simultaneously.
   */
  async runWithCache<T>(
    key: string,
    executor: () => Promise<T>,
    options: { ttlMs?: number; skipCache?: boolean; shouldCache?: (result: T) => boolean } = {},
  ): Promise<{ result: T; cacheHit: boolean }> {
    if (!options.skipCache) {
      const cached = this.getCachedReview<T>(key);
      if (cached !== null) {
        return { result: cached, cacheHit: true };
      }
      const pending = this.inFlightReviews.get(key);
      if (pending) {
        this.cacheHits += 1;
        return { result: (await pending) as T, cacheHit: true };
      }
    }

    const promise = executor();
    if (!options.skipCache) {
      this.inFlightReviews.set(key, promise);
    }
    try {
      const result = await promise;
      const allowCache = options.shouldCache ? options.shouldCache(result) : true;
      if (!options.skipCache && allowCache) {
        this.setCachedReview(key, result, options.ttlMs);
      }
      return { result, cacheHit: false };
    } finally {
      if (!options.skipCache) {
        this.inFlightReviews.delete(key);
      }
    }
  }

  getSnapshot(): GeminiPacerSnapshot {
    const now = Date.now();
    const win = this.pruneWindow(now);
    const actual = this.pruneActualUsage(now);
    const totalLookups = this.cacheHits + this.cacheMisses;
    const rateLimited = Boolean(this.cooldownUntilMs && this.cooldownUntilMs > now);
    const requestsLastMinute = Math.max(win.calls, actual.calls);

    return {
      source: 'live_runtime_telemetry',
      upstreamQuotaApiSupported: false,
      activeRequests: this.activeRequests,
      maxConcurrent: this.maxConcurrent,
      requestsLastMinute,
      actualTokensLastMinute: actual.tokens,
      totalRequestsObserved: this.totalRequestsObserved,
      totalPromptTokensObserved: this.totalPromptTokensObserved,
      totalOutputTokensObserved: this.totalOutputTokensObserved,
      lastResponseAt: this.lastResponseAt,
      rateLimited,
      cooldownUntil: rateLimited && this.cooldownUntilMs ? new Date(this.cooldownUntilMs).toISOString() : null,
      lastRateLimitError: this.lastRateLimitError,
      localPacerConfigured: Boolean(process.env.GEMINI_MAX_RPM || process.env.GEMINI_MAX_TPM),
      remainingRpm: Math.max(0, this.maxRpm - requestsLastMinute),
      maxRpm: this.maxRpm,
      estimatedTokensLastMinute: actual.tokens > 0 ? actual.tokens : win.tokens,
      remainingTpm: Math.max(0, this.maxTpm - (actual.tokens > 0 ? actual.tokens : win.tokens)),
      maxTpm: this.maxTpm,
      throttledWaitCount: this.throttledWaitCount,
      reviewCacheSize: this.reviewCache.size,
      reviewCacheHits: this.cacheHits,
      reviewCacheMisses: this.cacheMisses,
      reviewCacheHitRatePct: totalLookups > 0 ? Math.round((this.cacheHits / totalLookups) * 100) : 0,
    };
  }

  resetForTesting(): void {
    this.minuteCalls = [];
    this.actualMinuteUsage = [];
    this.totalRequestsObserved = 0;
    this.totalPromptTokensObserved = 0;
    this.totalOutputTokensObserved = 0;
    this.lastResponseAt = null;
    this.cooldownUntilMs = null;
    this.lastRateLimitError = null;
    this.throttledWaitCount = 0;
    this.reviewCache.clear();
    this.inFlightReviews.clear();
    this.cacheHits = 0;
    this.cacheMisses = 0;
  }
}

export const githubQuotaGovernor = new GitHubQuotaGovernor();
export const geminiQuotaGovernor = new GeminiQuotaGovernor();
