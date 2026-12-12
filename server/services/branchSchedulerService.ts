import { computeNextScheduledRun } from '../../shared/reviewAccuracy.ts';
import type { ScanCadence, ScheduledBranchScan } from '../../shared/types.ts';
import { durableMemoryStore, type DurableMemoryStore } from './durableMemoryStore.ts';

export class BranchSchedulerStore {
  private schedules = new Map<string, ScheduledBranchScan>();
  private readonly durableStore: DurableMemoryStore;

  constructor(durableStore: DurableMemoryStore = durableMemoryStore) {
    this.durableStore = durableStore;
    this.schedules = this.durableStore.getSchedulesMap();
  }

  private buildKey(repoFullName: string, branch: string): string {
    return `${repoFullName.trim().toLowerCase()}::${branch.trim().toLowerCase()}`;
  }

  private persist(): void {
    this.durableStore.replaceSchedules(this.schedules);
  }

  list(): ScheduledBranchScan[] {
    return Array.from(this.schedules.values()).sort((a, b) =>
      a.repoFullName.localeCompare(b.repoFullName),
    );
  }

  upsert(params: {
    repoFullName: string;
    branch: string;
    cadence: ScanCadence;
    nowMs?: number;
  }): ScheduledBranchScan {
    const key = this.buildKey(params.repoFullName, params.branch);
    const existing = this.schedules.get(key);
    const nowMs = params.nowMs ?? Date.now();
    const enabled = params.cadence !== 'off';
    const nextRunAt = enabled ? computeNextScheduledRun(params.cadence, nowMs) : null;

    const record: ScheduledBranchScan = {
      id: existing?.id || `sched-${Buffer.from(key).toString('hex').slice(0, 14)}`,
      repoFullName: params.repoFullName.trim(),
      branch: params.branch.trim(),
      cadence: params.cadence,
      enabled,
      lastRunAt: existing?.lastRunAt ?? null,
      nextRunAt,
    };

    if (!enabled) {
      this.schedules.delete(key);
      this.persist();
      return record;
    }

    this.schedules.set(key, record);
    this.persist();
    return record;
  }

  removeById(id: string): boolean {
    for (const [k, v] of this.schedules.entries()) {
      if (v.id === id) {
        this.schedules.delete(k);
        this.persist();
        return true;
      }
    }
    return false;
  }

  markExecuted(repoFullName: string, branch: string, nowMs: number = Date.now()): ScheduledBranchScan | null {
    const key = this.buildKey(repoFullName, branch);
    const existing = this.schedules.get(key);
    if (!existing) return null;
    const updated: ScheduledBranchScan = {
      ...existing,
      lastRunAt: new Date(nowMs).toISOString(),
      nextRunAt: computeNextScheduledRun(existing.cadence, nowMs),
    };
    this.schedules.set(key, updated);
    this.persist();
    return updated;
  }

  getDueSchedules(nowMs: number = Date.now()): ScheduledBranchScan[] {
    return this.list().filter(
      (s) => s.enabled && s.nextRunAt !== null && new Date(s.nextRunAt).getTime() <= nowMs,
    );
  }
}

export const branchSchedulerStore = new BranchSchedulerStore();
