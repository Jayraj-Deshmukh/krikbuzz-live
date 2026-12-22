import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { asyncHandler, validateBody, validateQuery } from '../../middleware/validate.js';
import { createError } from '../../utils/errors.js';
import { getRecentChatMessages, postChatMessage } from './chat.service.js';

const getChatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const postChatBodySchema = z.object({
  body: z.string().trim().min(1, 'Message cannot be empty').max(500),
});

export function createChatRouter({ getPoolFn, emitChatFn, moderateFn, rateLimiter } = {}) {
  const router = Router({ mergeParams: true });

  router.get(
    '/',
    validateQuery(getChatQuerySchema),
    asyncHandler(async (req, res) => {
      const messages = await getRecentChatMessages(
        req.params.matchId,
        req.query.limit,
        getPoolFn?.()
      );
      res.json({ messages });
    })
  );

  router.post(
    '/',
    authenticate,
    validateBody(postChatBodySchema),
    asyncHandler(async (req, res) => {
      const outcome = await postChatMessage(
        {
          matchId: req.params.matchId,
          user: req.user,
          body: req.body.body,
        },
        {
          pool: getPoolFn?.(),
          ...(moderateFn ? { moderateFn } : {}),
          ...(rateLimiter ? { rateLimiter } : {}),
        }
      );

      if (outcome.outcome === 'rate_limited') {
        throw createError.tooManyRequests(
          'Rate limit exceeded: max 5 messages per 10 seconds.',
          { retryAfterMs: outcome.retryAfterMs }
        );
      }

      if (outcome.outcome === 'blocked') {
        return res.status(403).json({
          error: {
            code: 'MESSAGE_MODERATION_BLOCKED',
            message: outcome.reason,
          },
          moderationStatus: 'blocked',
        });
      }

      if (typeof emitChatFn === 'function') {
        emitChatFn(req.params.matchId, outcome.message);
      }

      return res.status(201).json({
        message: outcome.message,
        remainingInWindow: outcome.remainingInWindow,
      });
    })
  );

  return router;
}
