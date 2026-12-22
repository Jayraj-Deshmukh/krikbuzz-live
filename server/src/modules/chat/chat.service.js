import { getPool } from '../../config/db.js';
import { createError } from '../../utils/errors.js';
import { moderateChatMessage } from './moderation.service.js';
import { createSlidingWindowRateLimiter } from './rateLimiter.js';

export const chatRateLimiter = createSlidingWindowRateLimiter({
  maxEvents: 5,
  windowMs: 10_000,
});

export function serializeChatMessage(row) {
  return {
    id: Number(row.id),
    matchId: row.match_id,
    userId: Number(row.user_id),
    username: row.username,
    body: row.body,
    moderationStatus: row.moderation_status,
    moderationReason: row.moderation_reason || null,
    createdAt: row.created_at,
  };
}

export async function getRecentChatMessages(
  matchId,
  limit = 50,
  pool = getPool()
) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const [rows] = await pool.query(
    `SELECT * FROM chat_messages
     WHERE match_id = ? AND moderation_status IN ('approved', 'flagged')
     ORDER BY id DESC
     LIMIT ?`,
    [matchId, safeLimit]
  );

  return rows.reverse().map(serializeChatMessage);
}

export async function postChatMessage(
  { matchId, user, body },
  {
    pool = getPool(),
    rateLimiter = chatRateLimiter,
    moderateFn = moderateChatMessage,
  } = {}
) {
  const trimmed = String(body || '').trim();
  if (!trimmed) {
    throw createError.badRequest('Chat message cannot be empty.', 'EMPTY_MESSAGE');
  }
  if (trimmed.length > 500) {
    throw createError.badRequest(
      'Chat message must be 500 characters or fewer.',
      'MESSAGE_TOO_LONG'
    );
  }

  // Enforce 5 messages per 10 seconds per user
  const rl = rateLimiter.checkAndConsume(user.id);
  if (!rl.allowed) {
    return {
      outcome: 'rate_limited',
      retryAfterMs: rl.retryAfterMs,
      limit: rl.limit,
      windowMs: rl.windowMs,
    };
  }

  const [matchRows] = await pool.query(
    `SELECT id FROM matches WHERE id = ? LIMIT 1`,
    [matchId]
  );
  if (!matchRows.length) {
    throw createError.notFound(`Match "${matchId}" not found`, 'MATCH_NOT_FOUND');
  }

  const moderation = await moderateFn(trimmed);

  const [res] = await pool.query(
    `INSERT INTO chat_messages (match_id, user_id, username, body, moderation_status, moderation_reason)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      matchId,
      user.id,
      user.username,
      trimmed,
      moderation.status,
      moderation.reason || null,
    ]
  );

  const message = {
    id: Number(res.insertId),
    matchId,
    userId: Number(user.id),
    username: user.username,
    body: trimmed,
    moderationStatus: moderation.status,
    moderationReason: moderation.reason || null,
    moderationSource: moderation.source,
    createdAt: new Date().toISOString(),
  };

  if (moderation.status === 'blocked') {
    return {
      outcome: 'blocked',
      message,
      reason: moderation.reason || 'Blocked by AI moderation',
    };
  }

  return {
    outcome: 'approved',
    message,
    remainingInWindow: rl.remaining,
  };
}
