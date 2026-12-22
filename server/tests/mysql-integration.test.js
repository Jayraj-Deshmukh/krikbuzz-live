import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import { runMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';
import { createDbPool } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { attachSocketServer } from '../src/realtime/socket.js';
import { recordNextBall } from '../src/modules/matches/match.service.js';
import { settleOverPredictionsTx } from '../src/modules/predictions/prediction.service.js';
import { createSlidingWindowRateLimiter } from '../src/modules/chat/rateLimiter.js';

const SHOULD_RUN = process.env.RUN_DB_TESTS === 'true';
const TEST_DB = process.env.TEST_DB_NAME || 'krikbuzz_live_test';

test(
  'Full MySQL + REST + Socket.IO integration flow',
  { skip: !SHOULD_RUN && 'Set RUN_DB_TESTS=true with valid MySQL credentials in server/.env' },
  async () => {
    await runMigrations({ dbName: TEST_DB });
    const pool = createDbPool({ database: TEST_DB });

    // Clean slate for deterministic test run
    await pool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of ['point_ledger', 'predictions', 'chat_messages', 'balls', 'players', 'matches', 'users']) {
      await pool.query(`TRUNCATE TABLE ${table}`);
    }
    await pool.query('SET FOREIGN_KEY_CHECKS = 1');

    await seedDatabase(pool);

    const rateLimiter = createSlidingWindowRateLimiter({ maxEvents: 5, windowMs: 10_000 });
    let emitToMatch = () => {};

    const app = createApp({
      getPoolFn: () => pool,
      emitChatFn: (matchId, msg) => emitToMatch(matchId, 'chat:message', msg),
      chatRateLimiter: rateLimiter,
      chatModerateFn: async (body) =>
        body.toLowerCase().includes('badword')
          ? { status: 'blocked', reason: 'Test moderation block', source: 'local' }
          : { status: 'approved', reason: null, source: 'local' },
    });

    const httpServer = http.createServer(app);
    const socketBundle = attachSocketServer(httpServer, {
      getPoolFn: () => pool,
      rateLimiter,
      moderateFn: async (body) =>
        body.toLowerCase().includes('badword')
          ? { status: 'blocked', reason: 'Test moderation block', source: 'local' }
          : { status: 'approved', reason: null, source: 'local' },
    });
    emitToMatch = socketBundle.emitToMatch;

    await new Promise((resolve) => httpServer.listen(0, resolve));
    const port = httpServer.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Signup & Login
      const signupRes = await request(app).post('/api/auth/signup').send({
        username: 'testfan1',
        email: 'testfan1@example.com',
        password: 'Password123!',
      });
      assert.equal(signupRes.status, 201);
      assert.equal(signupRes.body.user.role, 'fan');
      const fanToken = signupRes.body.token;

      // 2. Place prediction for Over 1 before any ball is bowled
      const predRes = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({
          innings: 1,
          overNo: 1,
          predictionType: 'over_runs_band',
          predictedValue: '6-10',
        });
      assert.equal(predRes.status, 201);

      // Duplicate prediction must be rejected
      const dupRes = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({
          innings: 1,
          overNo: 1,
          predictionType: 'over_runs_band',
          predictedValue: '0-5',
        });
      assert.equal(dupRes.status, 409);

      // 3. Record 6 legal balls totaling 8 runs (concurrent stress check on balls 1 & 2)
      const [c1, c2] = await Promise.all([
        recordNextBall('demo', { runsOffBat: 2, extras: 0, extraType: 'none', isLegal: true, isWicket: false }, { pool, onOverCompleted: settleOverPredictionsTx }),
        recordNextBall('demo', { runsOffBat: 1, extras: 0, extraType: 'none', isLegal: true, isWicket: false }, { pool, onOverCompleted: settleOverPredictionsTx }),
      ]);
      const seqs = [c1.ball.seq, c2.ball.seq].sort((a, b) => a - b);
      assert.deepEqual(seqs, [1, 2]);

      // Over 1 is now locked!
      const lockedRes = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({
          innings: 1,
          overNo: 1,
          predictionType: 'over_wicket',
          predictedValue: 'no',
        });
      assert.equal(lockedRes.status, 409);
      assert.equal(lockedRes.body.error.code, 'OVER_LOCKED');

      // Complete remaining 4 balls of over 1 (total = 2+1+1+1+1+2 = 8 runs -> band '6-10')
      for (const runs of [1, 1, 1, 2]) {
        await recordNextBall(
          'demo',
          { runsOffBat: runs, extras: 0, extraType: 'none', isLegal: true, isWicket: false },
          { pool, onOverCompleted: settleOverPredictionsTx }
        );
      }

      // 4. Verify automatic settlement & leaderboard
      const lbRes = await request(app).get('/api/leaderboard');
      assert.equal(lbRes.status, 200);
      const fanEntry = lbRes.body.leaderboard.find((e) => e.username === 'testfan1');
      assert.equal(fanEntry.points, 30);

      // 5. Socket.IO ordered reconnect replay from lastSeq=2 should replay seq 3,4,5,6
      const socket = ioClient(baseUrl, { auth: { token: fanToken }, transports: ['websocket'] });
      const replayBatch = await new Promise((resolve, reject) => {
        socket.on('connect', () => {
          socket.emit('match:join', { matchId: 'demo', lastSeq: 2 });
        });
        socket.on('replay:batch', resolve);
        socket.on('connect_error', reject);
      });
      assert.deepEqual(
        replayBatch.balls.map((b) => b.seq),
        [3, 4, 5, 6]
      );
      socket.disconnect();

      // 6. Verify chat moderation & 5/10s rate limit via REST
      for (let i = 1; i <= 5; i += 1) {
        const res = await request(app)
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ body: `Go team message ${i}` });
        assert.equal(res.status, 201);
      }
      const rateLimitedRes = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ body: 'Message 6 too fast' });
      assert.equal(rateLimitedRes.status, 429);

      // 7. Ask the Match returns grounded score 8/0
      const askRes = await request(app)
        .post('/api/matches/demo/ask')
        .send({ question: 'What is the current score?' });
      assert.equal(askRes.status, 200);
      assert.equal(askRes.body.grounded, true);
      assert.match(askRes.body.answer, /8\/0/);
    } finally {
      socketBundle.io.close();
      httpServer.close();
      await pool.end();
    }
  }
);
