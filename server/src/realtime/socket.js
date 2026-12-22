import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { getPool } from '../config/db.js';
import { verifyToken } from '../modules/auth/auth.service.js';
import { getBallsAfterSeq, getMatchState } from '../modules/matches/match.service.js';
import { postChatMessage } from '../modules/chat/chat.service.js';

export function matchRoom(matchId) {
  return `match:${matchId}`;
}

export function attachSocketServer(
  httpServer,
  {
    allowedOrigins = env.allowedOrigins,
    getPoolFn = getPool,
    moderateFn,
    rateLimiter,
  } = {}
) {
  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Optional JWT handshake authentication (guests can watch live scores; auth required for chat)
  io.use((socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      (socket.handshake.headers?.authorization?.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7).trim()
        : null);

    if (token) {
      try {
        const payload = verifyToken(token);
        socket.data.user = {
          id: Number(payload.sub),
          username: payload.username,
          role: payload.role,
        };
      } catch {
        socket.data.user = null;
      }
    } else {
      socket.data.user = null;
    }
    return next();
  });

  io.on('connection', (socket) => {
    socket.on('match:join', async (payload = {}, ack) => {
      try {
        const matchId = String(payload.matchId || env.DEMO_MATCH_ID).trim();
        const hasLastSeq =
          payload.lastSeq !== undefined &&
          payload.lastSeq !== null &&
          Number.isFinite(Number(payload.lastSeq));
        const lastSeq = hasLastSeq ? Math.max(0, Number(payload.lastSeq)) : null;

        // Leave previous match rooms cleanly
        for (const room of socket.rooms) {
          if (room.startsWith('match:') && room !== matchRoom(matchId)) {
            socket.leave(room);
          }
        }
        await socket.join(matchRoom(matchId));

        const pool = getPoolFn();
        const state = await getMatchState(matchId, pool);
        let replayedBalls = [];

        if (lastSeq !== null && state.match.lastSeq > lastSeq) {
          replayedBalls = await getBallsAfterSeq(matchId, lastSeq, 200, pool);
          socket.emit('replay:batch', {
            matchId,
            fromSeq: lastSeq + 1,
            toSeq: replayedBalls.length
              ? replayedBalls[replayedBalls.length - 1].seq
              : lastSeq,
            balls: replayedBalls,
          });
        }

        socket.emit('match:state', state);

        if (typeof ack === 'function') {
          ack({
            ok: true,
            matchId,
            lastSeq: state.match.lastSeq,
            replayedCount: replayedBalls.length,
          });
        }
      } catch (err) {
        const errorPayload = { ok: false, error: err.message };
        socket.emit('match:error', errorPayload);
        if (typeof ack === 'function') ack(errorPayload);
      }
    });

    socket.on('match:leave', (payload = {}) => {
      const matchId = String(payload.matchId || '').trim();
      if (matchId) socket.leave(matchRoom(matchId));
    });

    socket.on('chat:send', async (payload = {}, ack) => {
      if (!socket.data.user) {
        const errPayload = {
          ok: false,
          code: 'UNAUTHORIZED',
          error: 'Please log in to send chat messages.',
        };
        socket.emit('chat:error', errPayload);
        if (typeof ack === 'function') ack(errPayload);
        return;
      }

      const matchId = String(payload.matchId || env.DEMO_MATCH_ID).trim();
      const body = String(payload.body || '');

      try {
        const outcome = await postChatMessage(
          { matchId, user: socket.data.user, body },
          {
            pool: getPoolFn(),
            ...(moderateFn ? { moderateFn } : {}),
            ...(rateLimiter ? { rateLimiter } : {}),
          }
        );

        if (outcome.outcome === 'rate_limited') {
          const rlPayload = {
            ok: false,
            code: 'RATE_LIMITED',
            error: 'Rate limit exceeded: max 5 messages per 10 seconds.',
            retryAfterMs: outcome.retryAfterMs,
          };
          socket.emit('chat:rate_limited', rlPayload);
          if (typeof ack === 'function') ack(rlPayload);
          return;
        }

        if (outcome.outcome === 'blocked') {
          const blockedPayload = {
            ok: false,
            code: 'MESSAGE_MODERATION_BLOCKED',
            reason: outcome.reason,
          };
          socket.emit('chat:blocked', blockedPayload);
          if (typeof ack === 'function') ack(blockedPayload);
          return;
        }

        io.to(matchRoom(matchId)).emit('chat:message', outcome.message);
        if (typeof ack === 'function') {
          ack({
            ok: true,
            message: outcome.message,
            remainingInWindow: outcome.remainingInWindow,
          });
        }
      } catch (err) {
        const errPayload = { ok: false, code: err.code || 'CHAT_ERROR', error: err.message };
        socket.emit('chat:error', errPayload);
        if (typeof ack === 'function') ack(errPayload);
      }
    });
  });

  function emitToMatch(matchId, event, data) {
    io.to(matchRoom(matchId)).emit(event, data);
  }

  return { io, emitToMatch };
}
