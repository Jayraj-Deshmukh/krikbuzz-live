import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, validateQuery } from '../../middleware/validate.js';
import { getLeaderboard } from './leaderboard.service.js';

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export function createLeaderboardRouter({ getPoolFn } = {}) {
  const router = Router();

  router.get(
    '/',
    validateQuery(querySchema),
    asyncHandler(async (req, res) => {
      const entries = await getLeaderboard(
        { limit: req.query.limit },
        getPoolFn?.()
      );
      res.json({ leaderboard: entries });
    })
  );

  return router;
}
