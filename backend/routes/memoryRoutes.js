import express from 'express';
import {
  createSyncDecisionsHandler,
  deleteDecision,
  deleteWorkspaceState,
  fetchWorkspaceState,
  getBlobCacheTelemetry,
  getPrecisionProfiles,
  getRagStats,
  indexRagDocument,
  listDecisions,
  searchRagDocuments,
  updateDecisionStatus,
  upsertWorkspaceState,
} from '../controllers/memoryController.js';

/**
 * ============================================================================
 * MVC LAYER: ROUTES (`backend/routes/memoryRoutes.js`)
 * ============================================================================
 * Thin Express route table — maps URL paths to `controllers/memoryController.js`.
 */
export function createMemoryRouter(mergeDecisionLedgers) {
  const router = express.Router();

  // Decision Memory Ledger & Precision Calibration
  router.get('/memory/decisions', listDecisions);
  router.post('/memory/decisions/sync', createSyncDecisionsHandler(mergeDecisionLedgers));
  router.patch('/memory/decisions/:id', updateDecisionStatus);
  router.delete('/memory/decisions/:id', deleteDecision);
  router.get('/memory/precision', getPrecisionProfiles);

  // Cache & Storage Telemetry
  router.get('/system/blob-cache', getBlobCacheTelemetry);

  // Hybrid Vector RAG (Supabase pgvector + BM25 RRF)
  router.post('/rag/index', indexRagDocument);
  router.get('/rag/search', searchRagDocuments);
  router.get('/rag/stats', getRagStats);

  // Supabase Workspace State (app_kv_snapshots + normalized repositories/pull_requests/review_findings)
  router.get('/workspace/state', fetchWorkspaceState);
  router.put('/workspace/state', upsertWorkspaceState);
  router.delete('/workspace/state', deleteWorkspaceState);

  return router;
}
