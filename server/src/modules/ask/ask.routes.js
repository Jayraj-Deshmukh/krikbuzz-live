import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, validateBody } from '../../middleware/validate.js';
import { askTheMatch } from './ask.service.js';

const historyTurnSchema = z.object({
  question: z.string().trim().min(1).max(300),
  answer: z.string().trim().min(1).max(800),
});

const askSchema = z.object({
  question: z
    .string()
    .trim()
    .min(3, 'Please enter a question of at least 3 characters.')
    .max(300, 'Question must be 300 characters or fewer.'),
  history: z.array(historyTurnSchema).max(6).optional().default([]),
});

export function createAskRouter({ getPoolFn, generateTextFn, isConfiguredFn } = {}) {
  const router = Router({ mergeParams: true });

  router.post(
    '/',
    validateBody(askSchema),
    asyncHandler(async (req, res) => {
      const result = await askTheMatch(
        {
          matchId: req.params.matchId,
          question: req.body.question,
          history: req.body.history,
        },
        {
          pool: getPoolFn?.(),
          ...(generateTextFn ? { generateTextFn } : {}),
          ...(isConfiguredFn ? { isConfiguredFn } : {}),
        }
      );
      res.json(result);
    })
  );

  return router;
}
