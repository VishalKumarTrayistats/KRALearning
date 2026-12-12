import express from 'express';
import type { Request, Response } from 'express';
import { normalizeRepoKey } from '../../shared/reviewMemory.ts';
import type {
  RecommendationDecision,
  RecommendationDecisionStatus,
} from '../../shared/types.ts';
import { blobFindingCache } from '../services/blobCacheService.ts';
import { durableMemoryStore } from '../services/durableMemoryStore.ts';
import { computeRepoPrecisionProfile } from '../services/precisionCalibrationService.ts';
import {
  SyncRecommendationDecisionsSchema,
  UpdateRecommendationDecisionStatusSchema,
} from '../validators/schemas.ts';

/**
 * Modular Express sub-router for Decision Memory Ledger, Auto-Calibrated Repo Precision,
 * and Per-File Git Blob-SHA Cache telemetry.
 */
export function createMemoryRouter(
  mergeDecisionLedgers: (
    serverDecisions: RecommendationDecision[],
    clientDecisions?: RecommendationDecision[],
  ) => RecommendationDecision[],
) {
  const router = express.Router();

  router.get('/memory/decisions', (req: Request, res: Response) => {
    const rawRepo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
    if (rawRepo) {
      const repoKey = normalizeRepoKey(rawRepo);
      return res.json({
        ok: true,
        data: { decisions: durableMemoryStore.getDecisions(repoKey) },
      });
    }
    return res.json({
      ok: true,
      data: { decisions: durableMemoryStore.listAllDecisions() },
    });
  });

  router.post('/memory/decisions/sync', (req: Request, res: Response) => {
    const parsed = SyncRecommendationDecisionsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
    }

    const incoming = parsed.data.decisions as RecommendationDecision[];
    const byRepo = new Map<string, RecommendationDecision[]>();
    for (const decision of incoming) {
      const rKey = normalizeRepoKey(decision.repoFullName);
      const list = byRepo.get(rKey) || [];
      list.push(decision);
      byRepo.set(rKey, list);
    }

    if (parsed.data.repoFullName && !byRepo.has(normalizeRepoKey(parsed.data.repoFullName))) {
      byRepo.set(normalizeRepoKey(parsed.data.repoFullName), []);
    }

    for (const [rKey, list] of byRepo.entries()) {
      const merged = mergeDecisionLedgers(durableMemoryStore.getDecisions(rKey), list);
      durableMemoryStore.setDecisions(rKey, merged);
    }

    const responseDecisions = parsed.data.repoFullName
      ? durableMemoryStore.getDecisions(normalizeRepoKey(parsed.data.repoFullName))
      : durableMemoryStore.listAllDecisions();

    return res.json({
      ok: true,
      data: { decisions: responseDecisions },
    });
  });

  router.patch('/memory/decisions/:id', (req: Request, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const parsed = UpdateRecommendationDecisionStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
    }

    let updated: RecommendationDecision | null = null;
    const nowIso = new Date().toISOString();
    for (const [rKey, list] of durableMemoryStore.listDecisionRepos()) {
      const idx = list.findIndex((d) => d.id === id);
      if (idx >= 0) {
        const next = [...list];
        updated = {
          ...next[idx],
          status: parsed.data.status as RecommendationDecisionStatus,
          updatedAt: nowIso,
        };
        next[idx] = updated;
        durableMemoryStore.setDecisions(rKey, next);
        break;
      }
    }

    return res.json({
      ok: true,
      data: { updated },
    });
  });

  router.delete('/memory/decisions/:id', (req: Request, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    let removed = false;
    for (const [rKey, list] of durableMemoryStore.listDecisionRepos()) {
      const filtered = list.filter((d) => d.id !== id);
      if (filtered.length !== list.length) {
        durableMemoryStore.setDecisions(rKey, filtered);
        removed = true;
      }
    }
    return res.json({
      ok: true,
      data: { removed },
    });
  });

  /**
   * GET /api/v1/memory/precision?repo=owner/name
   * Returns auto-calibrated per-repo, per-category precision profiles computed from developer decisions.
   */
  router.get('/memory/precision', (req: Request, res: Response) => {
    const rawRepo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
    if (rawRepo) {
      const repoKey = normalizeRepoKey(rawRepo);
      const profile = computeRepoPrecisionProfile({
        repoFullName: rawRepo,
        decisions: durableMemoryStore.getDecisions(repoKey),
      });
      return res.json({ ok: true, data: { profile } });
    }

    const profiles = durableMemoryStore.listDecisionRepos().map(([repoKey, decisions]) =>
      computeRepoPrecisionProfile({
        repoFullName: decisions[0]?.repoFullName || repoKey,
        decisions,
      }),
    );
    return res.json({
      ok: true,
      data: { profiles, totalReposCalibrated: profiles.length },
    });
  });

  /**
   * GET /api/v1/system/blob-cache
   * Returns per-file Git Blob-SHA finding cache telemetry.
   */
  router.get('/system/blob-cache', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      data: {
        blobCache: blobFindingCache.getTelemetry(),
        storage: durableMemoryStore.getTelemetry(),
      },
    });
  });

  return router;
}
