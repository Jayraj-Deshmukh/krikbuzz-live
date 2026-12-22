import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlidingWindowRateLimiter } from '../src/modules/chat/rateLimiter.js';
import {
  moderateChatMessage,
  runLocalModeration,
} from '../src/modules/chat/moderation.service.js';

test('rate limiter allows exactly 5 messages in 10 seconds and resets after window', () => {
  let fakeNow = 1_000_000;
  const limiter = createSlidingWindowRateLimiter({
    maxEvents: 5,
    windowMs: 10_000,
    nowFn: () => fakeNow,
  });

  for (let i = 1; i <= 5; i += 1) {
    const res = limiter.checkAndConsume('user-1');
    assert.equal(res.allowed, true, `Message ${i} should be allowed`);
    assert.equal(res.remaining, 5 - i);
    fakeNow += 500;
  }

  // 6th message within 10s must be blocked
  const blocked = limiter.checkAndConsume('user-1');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);

  // Different user has independent bucket
  const otherUser = limiter.checkAndConsume('user-2');
  assert.equal(otherUser.allowed, true);

  // Advance past the first message's 10s window
  fakeNow = 1_010_001;
  const allowedAgain = limiter.checkAndConsume('user-1');
  assert.equal(allowedAgain.allowed, true);
});

test('local moderation approves cricket banter, flags mild insults, blocks abuse/spam', () => {
  assert.equal(runLocalModeration('What a massive six by Aarav!').status, 'approved');
  assert.equal(runLocalModeration('Come on Royals, need a wicket here').status, 'approved');
  assert.equal(runLocalModeration('That umpire call was trash').status, 'flagged');
  assert.equal(runLocalModeration('You are a fucking asshole').status, 'blocked');
  assert.equal(
    runLocalModeration('https://a.com https://b.com https://c.com').status,
    'blocked'
  );
  assert.equal(runLocalModeration('aaaaaaaaaaaaaaaaaaaa').status, 'blocked');
});

test('AI moderation uses Gemini JSON decision and falls back safely on error', async () => {
  const geminiBlocked = await moderateChatMessage('subtle harassment message', {
    isConfiguredFn: () => true,
    generateTextFn: async () =>
      '```json\n{"status":"blocked","reason":"Targeted harassment"}\n```',
  });
  assert.equal(geminiBlocked.status, 'blocked');
  assert.equal(geminiBlocked.source, 'gemini');
  assert.equal(geminiBlocked.reason, 'Targeted harassment');

  // Safe fallback if Gemini throws
  const fallback = await moderateChatMessage('Nice cover drive!', {
    isConfiguredFn: () => true,
    generateTextFn: async () => {
      throw new Error('Gemini unavailable');
    },
  });
  assert.equal(fallback.status, 'approved');
  assert.equal(fallback.source, 'local');
});
