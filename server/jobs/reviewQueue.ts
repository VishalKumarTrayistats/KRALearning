import crypto from 'crypto';
import { EventEmitter } from 'events';
import type { ReviewFinding } from '../../shared/types.ts';

export type ReviewJobPriority = 'high' | 'normal' | 'low';

export type ReviewJobStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'superseded'
  | 'cancelled';

export type ReviewJobStage =
  | 'queued'
  | 'fetching_github'
  | 'static_scan'
  | 'ai_review'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'superseded'
  | 'cancelled';

export interface ReviewJob<TResult = unknown> {
  id: string;
  deliveryId: string;
  repository: string;
  prNumber: number;
  prTitle: string;
  priority: ReviewJobPriority;
  coalesceKey?: string;
  status: ReviewJobStatus;
  stage: ReviewJobStage;
  stageMessage?: string;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  cacheHit?: boolean;
  queuePosition?: number;
  estimatedWaitMs?: number;
  previewFindings?: ReviewFinding[];
  error?: string;
  result?: TResult;
}

export interface ReviewQueueMetrics {
  queuedCount: number;
  activeWorkers: number;
  maxConcurrency: number;
  maxConcurrentPerRepo: number;
  maxQueueDepth: number;
  processedCount: number;
  failedCount: number;
  supersededCount: number;
  cancelledCount: number;
  rejectedBackpressureCount: number;
  fairShareDeferrals: number;
  avgProcessingMs: number;
  byPriority: Record<ReviewJobPriority, number>;
  activeByRepo: Record<string, number>;
}

export class QueueFullError extends Error {
  readonly statusCode = 429;
  readonly retryAfterSec: number;

  constructor(maxDepth: number, retryAfterSec = 10) {
    super(`Review queue is at capacity (${maxDepth} pending jobs). Retry shortly.`);
    this.name = 'QueueFullError';
    this.retryAfterSec = retryAfterSec;
  }
}

export interface JobExecutionContext {
  jobId: string;
  attempt: number;
  signal: AbortSignal;
  setStage: (stage: ReviewJobStage, message?: string) => void;
  setPreviewFindings: (findings: ReviewFinding[]) => void;
}

interface InternalQueuedTask<TResult = unknown> {
  job: ReviewJob<TResult>;
  handler?: (ctx: JobExecutionContext) => Promise<{ data: TResult; cacheHit?: boolean }>;
  enqueuedAtMs: number;
  abortController: AbortController;
}

const PRIORITY_WEIGHT: Record<ReviewJobPriority, number> = {
  high: 3,
  normal: 2,
  low: 1,
};

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('temporarily unavailable')
  );
}

const DEFAULT_MAX_CONCURRENCY = Math.min(
  2,
  Math.max(1, Number(process.env.REVIEW_QUEUE_CONCURRENCY || 2)),
);
const DEFAULT_MAX_QUEUE_DEPTH = Math.max(20, Number(process.env.REVIEW_QUEUE_MAX_DEPTH || 500));
const DEFAULT_HISTORY_LIMIT = 200;

/**
 * Bounded Priority Async Review Queue with:
 * - Strict concurrency cap (prevents CPU/RAM overload under 100 req/sec bursts)
 * - Priority lanes (high = interactive UI, normal = PR webhook, low = scheduled scan)
 * - PR job coalescing (cancels older still-queued job for the same repo#PR when new commit arrives)
 * - Exponential backoff retries for transient upstream 429/5xx errors
 * - Real-time EventEmitter pub/sub for SSE progress streaming
 */
export class AsyncReviewQueue {
  private pending: InternalQueuedTask[] = [];
  private activeTasks = new Map<string, InternalQueuedTask>();
  private retryingTasks = new Map<string, { task: InternalQueuedTask; timer: ReturnType<typeof setTimeout> }>();
  private cancelRequestedIds = new Set<string>();
  private jobsById = new Map<string, ReviewJob>();
  private recentIds: string[] = [];
  private activeCount = 0;
  private emitter = new EventEmitter();

  private processedCount = 0;
  private failedCount = 0;
  private supersededCount = 0;
  private cancelledCount = 0;
  private rejectedBackpressureCount = 0;
  private fairShareDeferrals = 0;
  private activeByRepo = new Map<string, number>();
  private totalDurationMs = 0;
  private completedSamples = 0;

  private readonly maxConcurrency: number;
  private readonly maxConcurrentPerRepo: number;
  private readonly maxQueueDepth: number;
  private readonly baseRetryDelayMs: number;

  constructor(
    maxConcurrency = DEFAULT_MAX_CONCURRENCY,
    maxQueueDepth = DEFAULT_MAX_QUEUE_DEPTH,
    baseRetryDelayMs = 800,
    maxConcurrentPerRepo = Math.max(1, Number(process.env.REVIEW_QUEUE_MAX_PER_REPO || 1)),
  ) {
    this.maxConcurrency = maxConcurrency;
    this.maxConcurrentPerRepo = Math.min(maxConcurrency, Math.max(1, maxConcurrentPerRepo));
    this.maxQueueDepth = maxQueueDepth;
    this.baseRetryDelayMs = baseRetryDelayMs;
    this.emitter.setMaxListeners(200);
  }

  private emitUpdate(job: ReviewJob): void {
    const publicCopy = this.toPublicJob(job);
    this.emitter.emit(`job:${job.id}`, publicCopy);
    this.emitter.emit('job:any', publicCopy);
  }

  private toPublicJob<T>(job: ReviewJob<T>, includeResult = true): ReviewJob<T> {
    const copy: ReviewJob<T> = includeResult
      ? { ...job }
      : (({ result: _omit, previewFindings: _omitPreview, ...rest }) => rest as ReviewJob<T>)(job);
    if (!includeResult && job.status === 'processing' && job.previewFindings?.length) {
      copy.previewFindings = job.previewFindings;
    }
    if (copy.status === 'queued') {
      const idx = this.pending.findIndex((p) => p.job.id === copy.id);
      if (idx !== -1) {
        copy.queuePosition = idx + 1;
        copy.estimatedWaitMs = Math.round(((idx + 1) / this.maxConcurrency) * this.getAvgProcessingMs());
      }
    }
    return copy;
  }

  private recordJob(job: ReviewJob): void {
    this.jobsById.set(job.id, job);
    this.recentIds.unshift(job.id);
    if (this.recentIds.length > DEFAULT_HISTORY_LIMIT) {
      const evictedId = this.recentIds.pop();
      if (evictedId) {
        const evicted = this.jobsById.get(evictedId);
        // Never evict actively queued/processing jobs from lookup map
        if (evicted && evicted.status !== 'queued' && evicted.status !== 'processing') {
          this.jobsById.delete(evictedId);
        }
      }
    }
  }

  private insertByPriority(item: InternalQueuedTask): void {
    const w = PRIORITY_WEIGHT[item.job.priority];
    let idx = this.pending.length;
    for (let i = 0; i < this.pending.length; i += 1) {
      if (PRIORITY_WEIGHT[this.pending[i].job.priority] < w) {
        idx = i;
        break;
      }
    }
    this.pending.splice(idx, 0, item);
  }

  private supersedeMatchingQueuedJobs(coalesceKey: string, replacedById: string): number {
    let count = 0;
    const remaining: InternalQueuedTask[] = [];
    for (const item of this.pending) {
      if (item.job.coalesceKey === coalesceKey && item.job.status === 'queued') {
        item.job.status = 'superseded';
        item.job.stage = 'superseded';
        item.job.stageMessage = `Superseded by newer job ${replacedById}`;
        item.job.completedAt = new Date().toISOString();
        item.abortController.abort(new Error(`Superseded by newer job ${replacedById}`));
        this.supersededCount += 1;
        this.emitUpdate(item.job);
        count += 1;
      } else {
        remaining.push(item);
      }
    }
    this.pending = remaining;

    // Supersede retry-waiting jobs (in backoff timer) for the same PR/branch
    for (const [retryJobId, entry] of this.retryingTasks.entries()) {
      if (entry.task.job.coalesceKey === coalesceKey) {
        clearTimeout(entry.timer);
        this.retryingTasks.delete(retryJobId);
        entry.task.job.status = 'superseded';
        entry.task.job.stage = 'superseded';
        entry.task.job.stageMessage = `Superseded during retry backoff by newer job ${replacedById}`;
        entry.task.job.completedAt = new Date().toISOString();
        entry.task.abortController.abort(new Error(`Superseded by newer job ${replacedById}`));
        this.supersededCount += 1;
        this.emitUpdate(entry.task.job);
        count += 1;
      }
    }

    // Also signal any actively processing job for the same PR/branch so stale commits stop early
    for (const activeTask of this.activeTasks.values()) {
      if (
        activeTask.job.coalesceKey === coalesceKey &&
        activeTask.job.status === 'processing' &&
        !activeTask.abortController.signal.aborted
      ) {
        activeTask.abortController.abort(new Error(`Superseded by newer job ${replacedById}`));
        activeTask.job.stageMessage = `Aborting stale commit review (superseded by ${replacedById})`;
        this.supersededCount += 1;
        this.emitUpdate(activeTask.job);
        count += 1;
      }
    }
    return count;
  }

  /**
   * Enqueue an executable async PR review task with priority, coalescing, and backpressure.
   */
  enqueueTask<TResult = unknown>(input: {
    deliveryId?: string;
    repository: string;
    prNumber: number;
    prTitle: string;
    priority?: ReviewJobPriority;
    coalesceKey?: string;
    maxAttempts?: number;
    handler?: (ctx: JobExecutionContext) => Promise<{ data: TResult; cacheHit?: boolean }>;
  }): { job: ReviewJob<TResult>; position: number; supersededCount: number; estimatedWaitMs: number } {
    const coalesceKey = input.coalesceKey?.trim() || undefined;
    const jobId = `job_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    // Supersede older queued or active job for the same PR before checking capacity
    const superseded = coalesceKey ? this.supersedeMatchingQueuedJobs(coalesceKey, jobId) : 0;

    if (this.pending.length >= this.maxQueueDepth) {
      this.rejectedBackpressureCount += 1;
      const avgMs = this.getAvgProcessingMs();
      const retrySec = Math.max(5, Math.min(60, Math.ceil((avgMs * 4) / 1000)));
      throw new QueueFullError(this.maxQueueDepth, retrySec);
    }

    const job: ReviewJob<TResult> = {
      id: jobId,
      deliveryId: input.deliveryId || `manual-${jobId}`,
      repository: input.repository,
      prNumber: input.prNumber,
      prTitle: input.prTitle,
      priority: input.priority || 'normal',
      coalesceKey,
      status: 'queued',
      stage: 'queued',
      stageMessage: 'Queued for paced execution within GitHub & Gemini limits',
      attempts: 0,
      maxAttempts: Math.max(1, Math.min(5, input.maxAttempts ?? 3)),
      createdAt: new Date().toISOString(),
    };

    const task: InternalQueuedTask<TResult> = {
      job,
      handler: input.handler,
      enqueuedAtMs: Date.now(),
      abortController: new AbortController(),
    };

    this.recordJob(job as ReviewJob);
    this.insertByPriority(task as InternalQueuedTask);
    const position = this.pending.findIndex((p) => p.job.id === job.id) + 1;
    const avgMs = this.getAvgProcessingMs();
    const estimatedWaitMs = Math.round((position / this.maxConcurrency) * avgMs);

    this.emitUpdate(job as ReviewJob);
    // Schedule drain on next microtask/timer so HTTP 202 returns immediately
    setImmediate(() => this.drain());

    return {
      job: this.toPublicJob(job, false),
      position,
      supersededCount: superseded,
      estimatedWaitMs,
    };
  }

  /**
   * Backwards-compatible webhook enqueue helper.
   */
  enqueue(input: {
    deliveryId: string;
    repository: string;
    prNumber: number;
    prTitle: string;
    priority?: ReviewJobPriority;
    handler?: (ctx: JobExecutionContext) => Promise<{ data: unknown; cacheHit?: boolean }>;
  }): ReviewJob {
    const { job } = this.enqueueTask({
      deliveryId: input.deliveryId,
      repository: input.repository,
      prNumber: input.prNumber,
      prTitle: input.prTitle,
      priority: input.priority || 'normal',
      coalesceKey: `${input.repository.toLowerCase()}#${input.prNumber}`,
      handler: input.handler,
    });
    return job;
  }

  private pickNextFairShareTask(): InternalQueuedTask | undefined {
    if (this.pending.length === 0) return undefined;

    // Work-conserving per-repo fair-share: prefer the highest-priority task whose repo
    // currently uses fewer than maxConcurrentPerRepo worker slots so a burst from one repo
    // cannot starve other repositories.
    const fairIdx = this.pending.findIndex((item) => {
      if (item.job.status !== 'queued') return true;
      const repoKey = item.job.repository.trim().toLowerCase();
      return (this.activeByRepo.get(repoKey) || 0) < this.maxConcurrentPerRepo;
    });

    if (fairIdx > 0) {
      this.fairShareDeferrals += 1;
      return this.pending.splice(fairIdx, 1)[0];
    }
    if (fairIdx === 0) {
      return this.pending.shift();
    }

    // All pending tasks belong to already-active repos: stay work-conserving and fill idle slot
    return this.pending.shift();
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const next = this.pickNextFairShareTask();
      if (!next) break;
      if (next.job.status !== 'queued') continue;
      void this.executeTask(next);
    }
  }

  private async executeTask(task: InternalQueuedTask): Promise<void> {
    const { job, handler, abortController } = task;
    if (abortController.signal.aborted) {
      job.status = 'superseded';
      job.stage = 'superseded';
      job.completedAt = new Date().toISOString();
      this.emitUpdate(job);
      return;
    }

    const repoKey = job.repository.trim().toLowerCase();
    this.activeCount += 1;
    this.activeByRepo.set(repoKey, (this.activeByRepo.get(repoKey) || 0) + 1);
    this.activeTasks.set(job.id, task);
    job.status = 'processing';
    job.attempts += 1;
    job.startedAt = job.startedAt || new Date().toISOString();
    const startedMs = Date.now();
    job.stage = 'static_scan';
    job.stageMessage = `Processing attempt ${job.attempts}/${job.maxAttempts}`;
    this.emitUpdate(job);

    const ctx: JobExecutionContext = {
      jobId: job.id,
      attempt: job.attempts,
      signal: abortController.signal,
      setStage: (stage, message) => {
        if (abortController.signal.aborted) return;
        job.stage = stage;
        if (message !== undefined) job.stageMessage = message;
        this.emitUpdate(job);
      },
      setPreviewFindings: (findings) => {
        if (abortController.signal.aborted) return;
        job.previewFindings = findings.slice(0, 12);
        this.emitUpdate(job);
      },
    };

    try {
      let output: { data: unknown; cacheHit?: boolean };
      if (handler) {
        output = await handler(ctx);
      } else {
        // Lightweight default handler for webhook audit pings without code handler
        await new Promise((r) => setTimeout(r, 40));
        output = {
          data: {
            repository: job.repository,
            prNumber: job.prNumber,
            prTitle: job.prTitle,
            acknowledged: true,
          },
        };
      }

      const elapsed = Math.max(1, Date.now() - startedMs);
      if (abortController.signal.aborted) {
        const wasCancelled = this.cancelRequestedIds.delete(job.id);
        job.status = wasCancelled ? 'cancelled' : 'superseded';
        job.stage = wasCancelled ? 'cancelled' : 'superseded';
        job.stageMessage = wasCancelled
          ? 'Cancelled during execution'
          : 'Superseded by newer commit during execution';
        job.completedAt = new Date().toISOString();
        job.durationMs = elapsed;
        this.emitUpdate(job);
        return;
      }

      job.status = 'completed';
      job.stage = 'completed';
      job.stageMessage = output.cacheHit ? 'Completed from review cache' : 'Completed';
      job.completedAt = new Date().toISOString();
      job.durationMs = elapsed;
      job.cacheHit = Boolean(output.cacheHit);
      job.result = output.data;

      this.processedCount += 1;
      this.totalDurationMs += elapsed;
      this.completedSamples += 1;
      this.emitUpdate(job);
    } catch (err) {
      if (abortController.signal.aborted) {
        const elapsed = Math.max(1, Date.now() - startedMs);
        const wasCancelled = this.cancelRequestedIds.delete(job.id);
        job.status = wasCancelled ? 'cancelled' : 'superseded';
        job.stage = wasCancelled ? 'cancelled' : 'superseded';
        job.stageMessage = wasCancelled
          ? 'Cancelled during execution'
          : 'Aborted stale commit review (superseded by newer commit)';
        job.completedAt = new Date().toISOString();
        job.durationMs = elapsed;
        this.emitUpdate(job);
        return;
      }

      const errMsg = err instanceof Error ? err.message : 'Review job execution failed';
      if (job.attempts < job.maxAttempts && isTransientError(err)) {
        const delayMs = Math.round(
          this.baseRetryDelayMs * Math.pow(2, job.attempts - 1) + Math.random() * 250,
        );
        job.status = 'queued';
        job.stage = 'queued';
        job.error = errMsg;
        job.stageMessage = `Transient error, retrying in ${Math.round(delayMs / 1000)}s (attempt ${job.attempts + 1}/${job.maxAttempts})`;
        this.emitUpdate(job);
        const timer = setTimeout(() => {
          this.retryingTasks.delete(job.id);
          if (job.status === 'queued' && !abortController.signal.aborted) {
            this.insertByPriority(task);
            this.drain();
          }
        }, delayMs);
        timer.unref?.();
        this.retryingTasks.set(job.id, { task, timer });
      } else {
        const elapsed = Math.max(1, Date.now() - startedMs);
        job.status = 'failed';
        job.stage = 'failed';
        job.error = errMsg;
        job.stageMessage = errMsg;
        job.completedAt = new Date().toISOString();
        job.durationMs = elapsed;
        this.failedCount += 1;
        this.emitUpdate(job);
      }
    } finally {
      this.activeTasks.delete(job.id);
      this.activeCount = Math.max(0, this.activeCount - 1);
      const prevRepoActive = this.activeByRepo.get(repoKey) || 0;
      if (prevRepoActive <= 1) {
        this.activeByRepo.delete(repoKey);
      } else {
        this.activeByRepo.set(repoKey, prevRepoActive - 1);
      }
      setImmediate(() => this.drain());
    }
  }

  cancelJob(jobId: string): boolean {
    const idx = this.pending.findIndex((p) => p.job.id === jobId);
    if (idx !== -1) {
      const [removed] = this.pending.splice(idx, 1);
      removed.job.status = 'cancelled';
      removed.job.stage = 'cancelled';
      removed.job.stageMessage = 'Cancelled before execution';
      removed.job.completedAt = new Date().toISOString();
      removed.abortController.abort(new Error('Cancelled by user'));
      this.cancelledCount += 1;
      this.emitUpdate(removed.job);
      return true;
    }

    const retrying = this.retryingTasks.get(jobId);
    if (retrying) {
      clearTimeout(retrying.timer);
      this.retryingTasks.delete(jobId);
      retrying.task.job.status = 'cancelled';
      retrying.task.job.stage = 'cancelled';
      retrying.task.job.stageMessage = 'Cancelled during retry backoff';
      retrying.task.job.completedAt = new Date().toISOString();
      retrying.task.abortController.abort(new Error('Cancelled by user'));
      this.cancelledCount += 1;
      this.emitUpdate(retrying.task.job);
      return true;
    }

    const active = this.activeTasks.get(jobId);
    if (active && !active.abortController.signal.aborted) {
      this.cancelRequestedIds.add(jobId);
      active.abortController.abort(new Error('Cancelled by user'));
      active.job.stageMessage = 'Cancelling active review job...';
      this.cancelledCount += 1;
      this.emitUpdate(active.job);
      return true;
    }

    return false;
  }

  getJob(jobId: string, includeResult = true): ReviewJob | null {
    const found = this.jobsById.get(jobId);
    if (!found) return null;
    return this.toPublicJob(found, includeResult);
  }

  subscribeJob(jobId: string, listener: (job: ReviewJob) => void): () => void {
    const channel = `job:${jobId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }

  getDepth(): number {
    return this.pending.length + this.activeCount;
  }

  getProcessedCount(): number {
    return this.processedCount;
  }

  getAvgProcessingMs(): number {
    return this.completedSamples > 0 ? Math.round(this.totalDurationMs / this.completedSamples) : 1500;
  }

  getMetrics(): ReviewQueueMetrics {
    const byPriority: Record<ReviewJobPriority, number> = { high: 0, normal: 0, low: 0 };
    for (const item of this.pending) {
      byPriority[item.job.priority] += 1;
    }
    return {
      queuedCount: this.pending.length,
      activeWorkers: this.activeCount,
      maxConcurrency: this.maxConcurrency,
      maxConcurrentPerRepo: this.maxConcurrentPerRepo,
      maxQueueDepth: this.maxQueueDepth,
      processedCount: this.processedCount,
      failedCount: this.failedCount,
      supersededCount: this.supersededCount,
      cancelledCount: this.cancelledCount,
      rejectedBackpressureCount: this.rejectedBackpressureCount,
      fairShareDeferrals: this.fairShareDeferrals,
      avgProcessingMs: this.getAvgProcessingMs(),
      byPriority,
      activeByRepo: Object.fromEntries(this.activeByRepo.entries()),
    };
  }

  listJobs(limit = 20): ReviewJob[] {
    const out: ReviewJob[] = [];
    const seen = new Set<string>();

    // 1. Currently processing worker slots first (max 2 active)
    for (const id of this.recentIds) {
      const j = this.jobsById.get(id);
      if (j && j.status === 'processing') {
        out.push(this.toPublicJob(j, false));
        seen.add(id);
        if (out.length >= limit) return out;
      }
    }

    // 2. Queued jobs in exact priority execution order
    for (const item of this.pending) {
      if (!seen.has(item.job.id)) {
        out.push(this.toPublicJob(item.job, false));
        seen.add(item.job.id);
        if (out.length >= limit) return out;
      }
    }

    // 3. Most recent completed/failed/superseded/cancelled jobs
    for (const id of this.recentIds) {
      if (seen.has(id)) continue;
      const j = this.jobsById.get(id);
      if (j) {
        out.push(this.toPublicJob(j, false));
        seen.add(id);
        if (out.length >= limit) break;
      }
    }

    return out;
  }
}

export const reviewQueue = new AsyncReviewQueue();
