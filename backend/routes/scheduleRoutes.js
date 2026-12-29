import express from 'express';
import {
  deleteSchedule,
  listSchedules,
  sendAlert,
  upsertSchedule,
} from '../controllers/scheduleController.js';

/**
 * ============================================================================
 * MVC LAYER: ROUTES (`backend/routes/scheduleRoutes.js`)
 * ============================================================================
 * Thin Express route table — maps URL paths to `controllers/scheduleController.js`.
 */
export function createScheduleAndAlertRouter() {
  const router = express.Router();

  router.get('/schedules', listSchedules);
  router.post('/schedules', upsertSchedule);
  router.delete('/schedules/:id', deleteSchedule);
  router.post('/alerts/send', sendAlert);

  return router;
}
