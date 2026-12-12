import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getGitHubSession, syncGitHubRateLimit } from '../integrations/github/githubOAuthService.ts';
import { reviewQueue } from '../jobs/reviewQueue.ts';
import { geminiQuotaGovernor, githubQuotaGovernor } from '../services/quotaGovernor.ts';

function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch(next);
  };
}

/**
 * Modular Express sub-router for review queue inspection, SSE live streaming, and job cancellation.
 */
export function createJobRouter(resolveGitHubSessionId: (req: Request) => string | undefined) {
  const router = express.Router();

  /**
   * GET /api/v1/jobs
   * Lists live queue metrics, fair-share telemetry, GitHub quota, Gemini pacer stats, and recent jobs.
   */
  router.get(
    '/jobs',
    asyncRoute(async (req: Request, res: Response) => {
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 25)));
      const session = getGitHubSession(resolveGitHubSessionId(req));
      await syncGitHubRateLimit(session?.accessToken, req.query.sync === 'true');
      return res.json({
        ok: true,
        data: {
          metrics: reviewQueue.getMetrics(),
          githubQuota: githubQuotaGovernor.getSnapshot(session?.accessToken),
          geminiPacer: geminiQuotaGovernor.getSnapshot(),
          jobs: reviewQueue.listJobs(limit),
        },
      });
    }),
  );

  /**
   * GET /api/v1/jobs/:jobId
   * Returns current job status, stage progress, preview findings, and final result once completed.
   */
  router.get('/jobs/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '').trim();
    if (!jobId || jobId.length > 80) {
      return res.status(400).json({ ok: false, error: 'Invalid job ID' });
    }
    const job = reviewQueue.getJob(jobId, true);
    if (!job) {
      return res.status(404).json({ ok: false, error: 'Review job not found' });
    }
    return res.json({ ok: true, data: job });
  });

  /**
   * GET /api/v1/jobs/:jobId/stream
   * Server-Sent Events (SSE) progressive stream for a queued/processing review job.
   */
  router.get('/jobs/:jobId/stream', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '').trim();
    const initial = reviewQueue.getJob(jobId, true);
    if (!initial) {
      return res.status(404).json({ ok: false, error: 'Review job not found' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const isTerminal = (st: string) =>
      st === 'completed' || st === 'failed' || st === 'superseded' || st === 'cancelled';

    const sendEvent = (jobPayload: unknown) => {
      res.write(`event: job\ndata: ${JSON.stringify(jobPayload)}\n\n`);
    };

    sendEvent(initial);
    if (isTerminal(initial.status)) {
      res.end();
      return;
    }

    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 15_000);

    const unsubscribe = reviewQueue.subscribeJob(jobId, (updated) => {
      sendEvent(updated);
      if (isTerminal(updated.status)) {
        clearInterval(heartbeat);
        unsubscribe();
        res.end();
      }
    });

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  /**
   * DELETE /api/v1/jobs/:jobId
   * Cancels a queued or actively running job.
   */
  router.delete('/jobs/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId || '').trim();
    const cancelled = reviewQueue.cancelJob(jobId);
    if (!cancelled) {
      return res.status(409).json({
        ok: false,
        error: 'Job not found or already completed.',
      });
    }
    return res.json({ ok: true, data: { jobId, status: 'cancelled' } });
  });

  return router;
}
