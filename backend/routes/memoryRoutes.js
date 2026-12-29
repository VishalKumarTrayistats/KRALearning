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
  router.post('/rag/index', async (req, res, next) => {
    try {
      const { docId, orgId, repoId, filePath, content, allowedRoles } = req.body || {};
      if (!repoId || !filePath || typeof content !== 'string') {
        return res.status(400).json({
          ok: false,
          error: 'repoId, filePath, and string content are required',
        });
      }
      const result = await vectorRagStore.upsertDocument({
        docId: docId || filePath,
        orgId: orgId || 'default-org',
        repoId: String(repoId),
        filePath: String(filePath),
        content,
        allowedRoles: Array.isArray(allowedRoles) ? allowedRoles : undefined,
      });
      return res.status(201).json({ ok: true, data: result });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/rag/search', async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!q) {
        return res.status(400).json({ ok: false, error: 'Query parameter q is required' });
      }
      const results = await vectorRagStore.hybridSearch({
        query: q,
        orgId: typeof req.query.orgId === 'string' ? req.query.orgId : 'default-org',
        repoId: typeof req.query.repoId === 'string' ? req.query.repoId : undefined,
        userRole: typeof req.query.role === 'string' ? req.query.role : 'Developer',
        topK: Math.min(20, Math.max(1, Number(req.query.topK || 5))),
      });
      return res.json({ ok: true, data: { results, count: results.length } });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/rag/stats', async (_req, res, next) => {
    try {
      const stats = await vectorRagStore.getStats();
      return res.json({ ok: true, data: stats });
    } catch (err) {
      return next(err);
    }
  });

  // In-memory fallback when SUPABASE_DB_URL is not configured
  let fallbackWorkspaceState = null;

  /**
   * TECHNOLOGY: Supabase PostgreSQL JSONB Persistence (`pg.Pool` + Parameterized SQL)
   * USE: Stores and retrieves the full workspace state (`repositories`, `pullRequests`,
   *      `findings`, `reviewHistory`, `settings`, Brain rules) in `app_kv_snapshots`
   *      using parameterized `$1`/`$2` queries (preventing SQL injection) — replacing
   *      Firebase Firestore so Supabase is the single source of truth.
   */
  router.get('/workspace/state', async (_req, res, next) => {
    try {
      if (vectorRagStore.pool) {
        const result = await vectorRagStore.pool.query(
          'SELECT payload, updated_at FROM app_kv_snapshots WHERE store_key = $1 LIMIT 1',
          ['workspace_state'],
        );
        return res.json({
          ok: true,
          data: {
            backend: 'supabase_postgres',
            state: result.rows[0]?.payload || null,
            updatedAt: result.rows[0]?.updated_at || null,
          },
        });
      }
      return res.json({
        ok: true,
        data: { backend: 'in_memory', state: fallbackWorkspaceState, updatedAt: null },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/workspace/state', async (req, res, next) => {
    try {
      const payload = req.body && typeof req.body === 'object' ? req.body : null;
      if (!payload) {
        return res.status(400).json({ ok: false, error: 'JSON object body required' });
      }
      if (vectorRagStore.pool) {
        await vectorRagStore.pool.query(
          `INSERT INTO app_kv_snapshots (store_key, payload, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (store_key) DO UPDATE SET
             payload = EXCLUDED.payload,
             updated_at = NOW()`,
          ['workspace_state', JSON.stringify(payload)],
        );
        return res.json({ ok: true, data: { backend: 'supabase_postgres', saved: true } });
      }
      fallbackWorkspaceState = payload;
      return res.json({ ok: true, data: { backend: 'in_memory', saved: true } });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/workspace/state', async (_req, res, next) => {
    try {
      if (vectorRagStore.pool) {
        await vectorRagStore.pool.query('DELETE FROM app_kv_snapshots WHERE store_key = $1', [
          'workspace_state',
        ]);
      }
      fallbackWorkspaceState = null;
      return res.json({ ok: true, data: { cleared: true } });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
