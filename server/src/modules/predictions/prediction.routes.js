import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { asyncHandler, validateBody } from '../../middleware/validate.js';
import {
  PREDICTION_POINTS,
  RUNS_BANDS,
  WICKET_VALUES,
  createPrediction,
  getUserPredictions,
} from './prediction.service.js';

const createPredictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2).optional(),
  overNo: z.coerce.number().int().min(1).max(50),
  predictionType: z.enum(['over_runs_band', 'over_wicket']),
  predictedValue: z.string().trim().min(1).max(32),
});

export function createPredictionRouter({ getPoolFn } = {}) {
  const router = Router({ mergeParams: true });

  router.get('/meta', (_req, res) => {
    res.json({
      runsBands: RUNS_BANDS,
      wicketValues: WICKET_VALUES,
      points: PREDICTION_POINTS,
    });
  });

  router.get(
    '/me',
    authenticate,
    asyncHandler(async (req, res) => {
      const predictions = await getUserPredictions(
        req.params.matchId,
        req.user.id,
        getPoolFn?.()
      );
      res.json({ predictions });
    })
  );

  router.post(
    '/',
    authenticate,
    validateBody(createPredictionSchema),
    asyncHandler(async (req, res) => {
      const prediction = await createPrediction(
        {
          matchId: req.params.matchId,
          userId: req.user.id,
          ...req.body,
        },
        getPoolFn?.()
      );
      res.status(201).json({ prediction });
    })
  );

  return router;
}
