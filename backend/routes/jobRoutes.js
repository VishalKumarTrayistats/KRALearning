import express from 'express';
import {
  cancelJob,
  createListJobsHandler,
  getJobById,
  streamJobEvents,
} from '../controllers/jobController.js';

/**
 * ============================================================================
 * MVC LAYER: ROUTES (`backend/routes/jobRoutes.js`)
 * ============================================================================
 * Thin Express route table — maps URL paths to `controllers/jobController.js`.
 */
export function createJobRouter(resolveGitHubSessionId) {
  const router = express.Router();

  router.get('/jobs', createListJobsHandler(resolveGitHubSessionId));
  router.get('/jobs/:jobId', getJobById);
  router.get('/jobs/:jobId/stream', streamJobEvents);
  router.delete('/jobs/:jobId', cancelJob);

  return router;
}
