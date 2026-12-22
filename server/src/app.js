import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { getPool } from './config/db.js';
import { isGeminiConfigured } from './config/gemini.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createMatchRouter } from './modules/matches/match.routes.js';
import { createPredictionRouter } from './modules/predictions/prediction.routes.js';
import { createChatRouter } from './modules/chat/chat.routes.js';
import { createAskRouter } from './modules/ask/ask.routes.js';
import { createLeaderboardRouter } from './modules/leaderboard/leaderboard.routes.js';

export function createApp({
  getPoolFn = getPool,
  onStepBall = null,
  onMatchStatusChanged = null,
  getSimulatorStatus = null,
  emitChatFn = null,
  chatModerateFn = null,
  chatRateLimiter = null,
  askGenerateTextFn = null,
  askIsConfiguredFn = null,
} = {}) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (
          env.allowedOrigins.includes('*') ||
          env.allowedOrigins.includes(origin)
        ) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked for origin: ${origin}`));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '256kb' }));

  app.get('/', (_req, res) => {
    res.json({
      service: 'krikbuzz-live-server',
      status: 'running',
      message: 'Krikbuzz Live API is running. Open the frontend app to view the match centre.',
      frontendUrl: env.allowedOrigins[0] || 'http://localhost:5173',
      endpoints: {
        health: '/api/health',
        matches: '/api/matches',
        demoMatch: '/api/matches/demo',
        ask: 'POST /api/matches/demo/ask',
        leaderboard: '/api/leaderboard',
      },
    });
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await getPoolFn().query('SELECT 1');
      res.json({
        status: 'ok',
        service: 'krikbuzz-live-server',
        database: 'connected',
        aiConfigured: isGeminiConfigured(),
        simulator: getSimulatorStatus ? getSimulatorStatus() : null,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        status: 'degraded',
        service: 'krikbuzz-live-server',
        database: 'disconnected',
        error: err.message,
      });
    }
  });

  app.use('/api/auth', createAuthRouter({ getPoolFn }));
  app.use(
    '/api/matches',
    createMatchRouter({
      getPoolFn,
      onStepBall,
      onMatchStatusChanged,
      getSimulatorStatus,
    })
  );
  app.use('/api/matches/:matchId/predictions', createPredictionRouter({ getPoolFn }));
  app.use(
    '/api/matches/:matchId/chat',
    createChatRouter({
      getPoolFn,
      emitChatFn,
      moderateFn: chatModerateFn,
      rateLimiter: chatRateLimiter,
    })
  );
  app.use(
    '/api/matches/:matchId/ask',
    createAskRouter({
      getPoolFn,
      generateTextFn: askGenerateTextFn,
      isConfiguredFn: askIsConfiguredFn,
    })
  );
  app.use('/api/leaderboard', createLeaderboardRouter({ getPoolFn }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
