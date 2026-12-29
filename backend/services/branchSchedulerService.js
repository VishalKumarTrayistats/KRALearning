import { computeNextScheduledRun } from '../shared/reviewAccuracy.js';
import { durableMemoryStore } from './durableMemoryStore.js';

export class BranchSchedulerStore {
  schedules = new Map();
  durableStore;

  constructor(durableStore = durableMemoryStore) {
    this.durableStore = durableStore;
    this.schedules = this.durableStore.getSchedulesMap();
  }

  buildKey(repoFullName, branch) {
    return `${repoFullName.trim().toLowerCase()}::${branch.trim().toLowerCase()}`;
  }

  persist() {
    this.durableStore.replaceSchedules(this.schedules);
  }

  list() {
    return Array.from(this.schedules.values()).sort((a, b) =>
      a.repoFullName.localeCompare(b.repoFullName),
    );
  }

  upsert(params) {
    const key = this.buildKey(params.repoFullName, params.branch);
    const existing = this.schedules.get(key);
    const nowMs = params.nowMs ?? Date.now();
    const enabled = params.cadence !== 'off';
    const nextRunAt = enabled ? computeNextScheduledRun(params.cadence, nowMs) : null;

    const record = {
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

  removeById(id) {
    for (const [k, v] of this.schedules.entries()) {
      if (v.id === id) {
        this.schedules.delete(k);
        this.persist();
        return true;
      }
    }
    return false;
  }

  markExecuted(repoFullName, branch, nowMs = Date.now()) {
    const key = this.buildKey(repoFullName, branch);
    const existing = this.schedules.get(key);
    if (!existing) return null;
    const updated = {
      ...existing,
      lastRunAt: new Date(nowMs).toISOString(),
      nextRunAt: computeNextScheduledRun(existing.cadence, nowMs),
    };
    this.schedules.set(key, updated);
    this.persist();
    return updated;
  }

  getDueSchedules(nowMs = Date.now()) {
    return this.list().filter(
      (s) => s.enabled && s.nextRunAt !== null && new Date(s.nextRunAt).getTime() <= nowMs,
    );
  }
}

export const branchSchedulerStore = new BranchSchedulerStore();
