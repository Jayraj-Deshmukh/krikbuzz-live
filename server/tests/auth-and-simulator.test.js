import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { signToken, verifyToken } from '../src/modules/auth/auth.service.js';
import { createApp } from '../src/app.js';
import { createBallSimulator } from '../src/modules/simulator/simulator.service.js';

test('JWT signToken and verifyToken round-trip user claims', () => {
  const token = signToken({ id: 7, username: 'rohit_fan', role: 'fan' });
  const payload = verifyToken(token);
  assert.equal(payload.sub, '7');
  assert.equal(payload.username, 'rohit_fan');
  assert.equal(payload.role, 'fan');
});

test('auth middleware rejects missing token and enforces admin RBAC', async () => {
  const app = createApp({
    getPoolFn: () => ({ query: async () => [[], []] }),
  });

  const noAuthRes = await request(app)
    .post('/api/matches/demo/admin/control')
    .send({ action: 'pause' });
  assert.equal(noAuthRes.status, 401);

  const fanToken = signToken({ id: 2, username: 'fan1', role: 'fan' });
  const fanRes = await request(app)
    .post('/api/matches/demo/admin/control')
    .set('Authorization', `Bearer ${fanToken}`)
    .send({ action: 'pause' });
  assert.equal(fanRes.status, 403);

  // Validation rejects bad signup payload before hitting DB
  const badSignup = await request(app)
    .post('/api/auth/signup')
    .send({ username: 'a', email: 'not-an-email', password: '123' });
  assert.equal(badSignup.status, 400);
  assert.equal(badSignup.body.error.code, 'VALIDATION_ERROR');
});

test('ball simulator rejects intervals > 3000ms and prevents overlapping ticks', async () => {
  assert.throws(
    () => createBallSimulator({ matchId: 'demo', intervalMs: 3500, tickFn: async () => {} }),
    /<= 3000ms/
  );

  let ticks = 0;
  let concurrent = 0;
  let maxConcurrent = 0;

  const sim = createBallSimulator({
    matchId: 'demo',
    intervalMs: 250,
    tickFn: async () => {
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      await new Promise((r) => setTimeout(r, 80));
      ticks += 1;
      concurrent -= 1;
      return { skipped: false };
    },
  });

  await Promise.all([sim.runSingleTick(), sim.runSingleTick(), sim.runSingleTick()]);
  assert.equal(ticks, 1);
  assert.equal(maxConcurrent, 1);
  assert.equal(sim.getStatus().totalProduced, 1);
});

test('API health endpoint reports connected when DB responds', async () => {
  const app = createApp({
    getPoolFn: () => ({ query: async () => [[{ 1: 1 }]] }),
  });

  const res = await request(app).get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'ok');
  assert.equal(res.body.database, 'connected');
});
