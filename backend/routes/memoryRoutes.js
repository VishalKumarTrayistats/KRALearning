import express from 'express';
import { normalizeRepoKey } from '../shared/reviewMemory.js';
import { blobFindingCache } from '../services/blobCacheService.js';
import { durableMemoryStore } from '../services/durableMemoryStore.js';
import { computeRepoPrecisionProfile } from '../services/precisionCalibrationService.js';
import { vectorRagStore } from '../services/vectorRagService.js';
import {
  SyncRecommendationDecisionsSchema,
  UpdateRecommendationDecisionStatusSchema,
} from '../validators/schemas.js';

/**
 * Modular Express sub-router for Decision Memory Ledger, Auto-Calibrated Repo Precision,
 * and Per-File Git Blob-SHA Cache telemetry.
 */
export function createMemoryRouter(
  mergeDecisionLedgers,
) {
  const router = express.Router();

  router.get('/memory/decisions', (req, res) => {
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

  router.post('/memory/decisions/sync', (req, res) => {
    const parsed = SyncRecommendationDecisionsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
    }

    const incoming = parsed.data.decisions;
    const byRepo = new Map();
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

  router.patch('/memory/decisions/:id', (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const parsed = UpdateRecommendationDecisionStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
    }

    let updated = null;
    const nowIso = new Date().toISOString();
    for (const [rKey, list] of durableMemoryStore.listDecisionRepos()) {
      const idx = list.findIndex((d) => d.id === id);
      if (idx >= 0) {
        const next = [...list];
        updated = {
          ...next[idx],
          status: parsed.data.status,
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

  router.delete('/memory/decisions/:id', (req, res) => {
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
  router.get('/memory/precision', (req, res) => {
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
  router.get('/system/blob-cache', (_req, res) => {
    return res.json({
      ok: true,
      data: {
        blobCache: blobFindingCache.getTelemetry(),
        storage: durableMemoryStore.getTelemetry(),
      },
    });
  });

  /**
   * CONCEPT: Retrieval-Augmented Generation (RAG) & Hybrid Vector Search API
   * - POST /api/v1/rag/index: Chunks, redacts secrets/PII, embeds, and indexes a file/doc.
   * - GET  /api/v1/rag/search: Runs RBAC-prefiltered Hybrid Search (Vector Cosine + BM25 RRF).
   * - GET  /api/v1/rag/stats:  Returns vector store capacity and embedding dimensions.
   */
  router.post('/rag/index', (req, res) => {
    const { docId, orgId, repoId, filePath, content, allowedRoles } = req.body || {};
    if (!repoId || !filePath || typeof content !== 'string') {
      return res.status(400).json({
        ok: false,
        error: 'repoId, filePath, and string content are required',
      });
    }
    const result = vectorRagStore.upsertDocument({
      docId: docId || filePath,
      orgId: orgId || 'default-org',
      repoId: String(repoId),
      filePath: String(filePath),
      content,
      allowedRoles: Array.isArray(allowedRoles) ? allowedRoles : undefined,
    });
    return res.status(201).json({ ok: true, data: result });
  });

  router.get('/rag/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      return res.status(400).json({ ok: false, error: 'Query parameter q is required' });
    }
    const results = vectorRagStore.hybridSearch({
      query: q,
      orgId: typeof req.query.orgId === 'string' ? req.query.orgId : 'default-org',
      repoId: typeof req.query.repoId === 'string' ? req.query.repoId : undefined,
      userRole: typeof req.query.role === 'string' ? req.query.role : 'Developer',
      topK: Math.min(20, Math.max(1, Number(req.query.topK || 5))),
    });
    return res.json({ ok: true, data: { results, count: results.length } });
  });

  router.get('/rag/stats', (_req, res) => {
    return res.json({ ok: true, data: vectorRagStore.getStats() });
  });

  return router;
}
