import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { asyncHandler, validateBody, validateQuery } from '../../middleware/validate.js';
import {
  controlMatch,
  getBallsAfterSeq,
  getMatchState,
  listMatches,
} from './match.service.js';

const ballsQuerySchema = z.object({
  afterSeq: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

const controlSchema = z.object({
  action: z.enum(['pause', 'resume', 'reset', 'step']),
});

export function createMatchRouter({
  getPoolFn,
  onStepBall,
  onMatchStatusChanged,
  getSimulatorStatus,
} = {}) {
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const matches = await listMatches(getPoolFn?.());
      res.json({
        matches,
        simulator: getSimulatorStatus ? getSimulatorStatus() : null,
      });
    })
  );

  router.get(
    '/:matchId',
    asyncHandler(async (req, res) => {
      const state = await getMatchState(req.params.matchId, getPoolFn?.());
      res.json({
        ...state,
        simulator: getSimulatorStatus ? getSimulatorStatus() : null,
      });
    })
  );

  router.get(
    '/:matchId/balls',
    validateQuery(ballsQuerySchema),
    asyncHandler(async (req, res) => {
      const balls = await getBallsAfterSeq(
        req.params.matchId,
        req.query.afterSeq,
        req.query.limit,
        getPoolFn?.()
      );
      res.json({
        matchId: req.params.matchId,
        afterSeq: req.query.afterSeq,
        count: balls.length,
        balls,
      });
    })
  );

  router.get(
    '/:matchId/stats',
    asyncHandler(async (req, res) => {
      const state = await getMatchState(req.params.matchId, getPoolFn?.());
      res.json({
        matchId: state.match.id,
        status: state.match.status,
        dataAsOfSeq: state.match.lastSeq,
        score: state.score,
        inningsSummary: state.inningsSummary,
      });
    })
  );

  router.post(
    '/:matchId/admin/control',
    authenticate,
    requireRole('admin'),
    validateBody(controlSchema),
    asyncHandler(async (req, res) => {
      const { action } = req.body;
      const result = await controlMatch(req.params.matchId, action, {
        pool: getPoolFn?.(),
        onBallFn: onStepBall,
      });

      if (action !== 'step' && typeof onMatchStatusChanged === 'function') {
        onMatchStatusChanged(req.params.matchId, action, result);
      }

      res.json({ action, result });
    })
  );

  return router;
}
