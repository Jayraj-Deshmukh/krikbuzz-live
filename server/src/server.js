import http from 'node:http';
import { env } from './config/env.js';
import { closePool, getPool } from './config/db.js';
import { isGeminiConfigured } from './config/gemini.js';
import { createApp } from './app.js';
import { attachSocketServer } from './realtime/socket.js';
import { recordNextBall } from './modules/matches/match.service.js';
import { createBallSimulator } from './modules/simulator/simulator.service.js';
import { settleOverPredictionsTx } from './modules/predictions/prediction.service.js';
import { createCommentaryEnhancer } from './modules/commentary/commentary.service.js';
import { getLeaderboard } from './modules/leaderboard/leaderboard.service.js';

let emitToMatchRef = () => {};

const commentaryEnhancer = createCommentaryEnhancer({
  emitFn: (event, payload) => {
    emitToMatchRef(payload.matchId, event, payload);
  },
});

async function produceBallAndFanOut(matchId) {
  const aiPending = isGeminiConfigured();

  const result = await recordNextBall(matchId, null, {
    pool: getPool(),
    aiPending,
    onOverCompleted: settleOverPredictionsTx,
  });

  if (!result || result.skipped) return result;

  // 1. Emit live ball & updated scoreboard IMMEDIATELY (never blocks on Gemini)
  emitToMatchRef(matchId, 'ball:new', {
    matchId,
    seq: result.ball.seq,
    ball: result.ball,
    scoreboard: result.scoreboard,
    overCompleted: result.overCompleted,
  });

  // 2. If predictions settled at end of over, push settlement + refreshed leaderboard
  if (result.settledPredictions?.length) {
    emitToMatchRef(matchId, 'prediction:settled', {
      matchId,
      settled: result.settledPredictions,
    });

    getLeaderboard({ limit: 25 }, getPool())
      .then((leaderboard) => {
        emitToMatchRef(matchId, 'leaderboard:updated', { leaderboard });
      })
      .catch(() => {});
  }

  // 3. Fire-and-forget AI commentary enrichment (strictly async & non-blocking)
  if (aiPending) {
    commentaryEnhancer.enqueue(result.ball);
  }

  return result;
}

const simulator = createBallSimulator({
  matchId: env.DEMO_MATCH_ID,
  intervalMs: env.SIMULATOR_INTERVAL_MS,
  tickFn: produceBallAndFanOut,
});

const app = createApp({
  getPoolFn: getPool,
  onStepBall: produceBallAndFanOut,
  onMatchStatusChanged: (matchId, action, state) => {
    emitToMatchRef(matchId, 'match:status', { matchId, action, state });
  },
  getSimulatorStatus: () => simulator.getStatus(),
  emitChatFn: (matchId, msg) => {
    emitToMatchRef(matchId, 'chat:message', msg);
  },
});

const httpServer = http.createServer(app);
const { io, emitToMatch } = attachSocketServer(httpServer, {
  allowedOrigins: env.allowedOrigins,
  getPoolFn: getPool,
});
emitToMatchRef = emitToMatch;

httpServer.listen(env.PORT, () => {
  console.log(`[server] Krikbuzz Live listening on http://localhost:${env.PORT}`);
  console.log(
    `[server] AI configured: ${isGeminiConfigured()} | Simulator: ${env.SIMULATOR_ENABLED ? `${env.SIMULATOR_INTERVAL_MS}ms` : 'disabled'}`
  );
  if (env.SIMULATOR_ENABLED) {
    simulator.start();
  }
});

async function shutdown(signal) {
  console.log(`[server] ${signal} received, shutting down gracefully...`);
  simulator.stop();
  io.close();
  httpServer.close(async () => {
    await closePool();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
