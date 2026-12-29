import { getGitHubSession, syncGitHubRateLimit } from '../integrations/github/githubOAuthService.js';
import { reviewQueue } from '../jobs/reviewQueue.js';
import { geminiQuotaGovernor, githubQuotaGovernor } from '../services/quotaGovernor.js';

/**
 * ============================================================================
 * MVC LAYER: CONTROLLER (`backend/controllers/jobController.js`)
 * ============================================================================
 * Handles HTTP requests for async review queue metrics, job inspection,
 * Server-Sent Events (SSE) progress streaming, and job cancellation.
 */

export function createListJobsHandler(resolveGitHubSessionId) {
  return async (req, res, next) => {
    try {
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
    } catch (err) {
      return next(err);
    }
  };
}

export function getJobById(req, res) {
  const jobId = String(req.params.jobId || '').trim();
  if (!jobId || jobId.length > 80) {
    return res.status(400).json({ ok: false, error: 'Invalid job ID' });
  }
  const job = reviewQueue.getJob(jobId, true);
  if (!job) {
    return res.status(404).json({ ok: false, error: 'Review job not found' });
  }
  return res.json({ ok: true, data: job });
}

export function streamJobEvents(req, res) {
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

  const isTerminal = (st) =>
    st === 'completed' || st === 'failed' || st === 'superseded' || st === 'cancelled';

  const sendEvent = (jobPayload) => {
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
}

export function cancelJob(req, res) {
  const jobId = String(req.params.jobId || '').trim();
  const cancelled = reviewQueue.cancelJob(jobId);
  if (!cancelled) {
    return res.status(404).json({ ok: false, error: 'Active or queued job not found' });
  }
  return res.json({ ok: true, data: { cancelled: true, jobId } });
}
