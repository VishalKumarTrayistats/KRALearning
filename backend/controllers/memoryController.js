import { normalizeRepoKey } from '../shared/reviewMemory.js';
import {
  clearWorkspaceState,
  getWorkspaceState,
  saveWorkspaceState,
} from '../models/workspaceModel.js';
import { blobFindingCache } from '../services/blobCacheService.js';
import { durableMemoryStore } from '../services/durableMemoryStore.js';
import { computeRepoPrecisionProfile } from '../services/precisionCalibrationService.js';
import { vectorRagStore } from '../services/vectorRagService.js';
import {
  SyncRecommendationDecisionsSchema,
  UpdateRecommendationDecisionStatusSchema,
} from '../validators/schemas.js';

/**
 * ============================================================================
 * MVC LAYER: CONTROLLER (`backend/controllers/memoryController.js`)
 * ============================================================================
 * Handles HTTP validation and response formatting for Decision Memory,
 * Precision Calibration, Blob Cache Telemetry, Hybrid Vector RAG, and
 * Supabase Workspace State. Delegates SQL to `models/workspaceModel.js`
 * and business logic to `services/`.
 */

export function listDecisions(req, res) {
  const rawRepo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
  if (rawRepo) {
    return res.json({
      ok: true,
      data: { decisions: durableMemoryStore.getDecisions(normalizeRepoKey(rawRepo)) },
    });
  }
  return res.json({
    ok: true,
    data: { decisions: durableMemoryStore.listAllDecisions() },
  });
}

export function createSyncDecisionsHandler(mergeDecisionLedgers) {
  return (req, res) => {
    const parsed = SyncRecommendationDecisionsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        ok: false,
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
    }

    const byRepo = new Map();
    for (const decision of parsed.data.decisions) {
      const rKey = normalizeRepoKey(decision.repoFullName);
      const list = byRepo.get(rKey) || [];
      list.push(decision);
      byRepo.set(rKey, list);
    }

    if (parsed.data.repoFullName && !byRepo.has(normalizeRepoKey(parsed.data.repoFullName))) {
      byRepo.set(normalizeRepoKey(parsed.data.repoFullName), []);
    }

    for (const [rKey, list] of byRepo.entries()) {
      durableMemoryStore.setDecisions(
        rKey,
        mergeDecisionLedgers(durableMemoryStore.getDecisions(rKey), list),
      );
    }

    const responseDecisions = parsed.data.repoFullName
      ? durableMemoryStore.getDecisions(normalizeRepoKey(parsed.data.repoFullName))
      : durableMemoryStore.listAllDecisions();

    return res.json({ ok: true, data: { decisions: responseDecisions } });
  };
}

export function updateDecisionStatus(req, res) {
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
      updated = { ...next[idx], status: parsed.data.status, updatedAt: nowIso };
      next[idx] = updated;
      durableMemoryStore.setDecisions(rKey, next);
      break;
    }
  }
  return res.json({ ok: true, data: { updated } });
}

export function deleteDecision(req, res) {
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  let removed = false;
  for (const [rKey, list] of durableMemoryStore.listDecisionRepos()) {
    const filtered = list.filter((d) => d.id !== id);
    if (filtered.length !== list.length) {
      durableMemoryStore.setDecisions(rKey, filtered);
      removed = true;
    }
  }
  return res.json({ ok: true, data: { removed } });
}

export function getPrecisionProfiles(req, res) {
  const rawRepo = typeof req.query.repo === 'string' ? req.query.repo.trim() : '';
  if (rawRepo) {
    const profile = computeRepoPrecisionProfile({
      repoFullName: rawRepo,
      decisions: durableMemoryStore.getDecisions(normalizeRepoKey(rawRepo)),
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
}

export function getBlobCacheTelemetry(_req, res) {
  return res.json({
    ok: true,
    data: {
      blobCache: blobFindingCache.getTelemetry(),
      storage: durableMemoryStore.getTelemetry(),
    },
  });
}

export async function indexRagDocument(req, res, next) {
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
}

export async function searchRagDocuments(req, res, next) {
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
}

export async function getRagStats(_req, res, next) {
  try {
    return res.json({ ok: true, data: await vectorRagStore.getStats() });
  } catch (err) {
    return next(err);
  }
}

export async function fetchWorkspaceState(_req, res, next) {
  try {
    return res.json({ ok: true, data: await getWorkspaceState() });
  } catch (err) {
    return next(err);
  }
}

export async function upsertWorkspaceState(req, res, next) {
  try {
    const payload = req.body && typeof req.body === 'object' ? req.body : null;
    if (!payload) {
      return res.status(400).json({ ok: false, error: 'JSON object body required' });
    }
    return res.json({ ok: true, data: await saveWorkspaceState(payload) });
  } catch (err) {
    return next(err);
  }
}

export async function deleteWorkspaceState(_req, res, next) {
  try {
    return res.json({ ok: true, data: await clearWorkspaceState() });
  } catch (err) {
    return next(err);
  }
}
