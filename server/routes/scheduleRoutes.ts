import express from 'express';
import type { Request, Response } from 'express';
import { isValidGitRef, parseGitHubRepoInput } from '../integrations/github/githubOAuthService.ts';
import { dispatchAlertWebhook } from '../services/alertService.ts';
import { branchSchedulerStore } from '../services/branchSchedulerService.ts';
import { SendAlertSchema, UpsertBranchScheduleSchema } from '../validators/schemas.ts';

/**
 * Modular Express sub-router for scheduled branch scans and outbound webhook alerts.
 */
export function createScheduleAndAlertRouter() {
  const router = express.Router();

  router.get('/schedules', (_req: Request, res: Response) => {
    return res.json({
      ok: true,
      data: {
        schedules: branchSchedulerStore.list(),
        dueCount: branchSchedulerStore.getDueSchedules().length,
      },
    });
  });

  router.post('/schedules', (req: Request, res: Response) => {
    const parsedBody = UpsertBranchScheduleSchema.safeParse(req.body);
    if (!parsedBody.success) {
      return res.status(400).json({
        ok: false,
        error: 'Validation failed',
        details: parsedBody.error.flatten(),
      });
    }

    const parsedRepo = parseGitHubRepoInput(parsedBody.data.repoFullName);
    if (!parsedRepo || !isValidGitRef(parsedBody.data.branch)) {
      return res.status(400).json({
        ok: false,
        error: 'Provide a valid GitHub repository (owner/repo) and branch name.',
      });
    }

    const schedule = branchSchedulerStore.upsert({
      repoFullName: `${parsedRepo.owner}/${parsedRepo.repo}`,
      branch: parsedBody.data.branch.trim(),
      cadence: parsedBody.data.cadence,
    });

    return res.json({
      ok: true,
      data: { schedule, schedules: branchSchedulerStore.list() },
    });
  });

  router.delete('/schedules/:id', (req: Request, res: Response) => {
    const id = typeof req.params.id === 'string' ? req.params.id : '';
    const removed = branchSchedulerStore.removeById(id);
    return res.json({
      ok: true,
      data: { removed, schedules: branchSchedulerStore.list() },
    });
  });

  router.post('/alerts/send', async (req: Request, res: Response) => {
    const parsedBody = SendAlertSchema.safeParse(req.body);
    if (!parsedBody.success) {
      return res.status(400).json({
        ok: false,
        error: 'Validation failed',
        details: parsedBody.error.flatten(),
      });
    }

    try {
      const result = await dispatchAlertWebhook(parsedBody.data);
      return res.status(result.ok ? 200 : 502).json({
        ok: result.ok,
        data: result,
        error: result.ok ? undefined : result.message,
      });
    } catch (err) {
      return res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to deliver webhook alert.',
      });
    }
  });

  return router;
}
