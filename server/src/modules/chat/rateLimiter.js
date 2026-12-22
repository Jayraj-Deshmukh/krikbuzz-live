/**
 * Sliding-window per-user rate limiter (default: 5 messages per 10 seconds).
 */
export function createSlidingWindowRateLimiter({
  maxEvents = 5,
  windowMs = 10_000,
  nowFn = () => Date.now(),
} = {}) {
  const buckets = new Map();

  function prune(userId, now) {
    const timestamps = buckets.get(userId);
    if (!timestamps) return [];
    const cutoff = now - windowMs;
    const valid = timestamps.filter((t) => t > cutoff);
    if (valid.length === 0) {
      buckets.delete(userId);
    } else {
      buckets.set(userId, valid);
    }
    return valid;
  }

  function checkAndConsume(userId) {
    const key = String(userId);
    const now = nowFn();
    const recent = prune(key, now);

    if (recent.length >= maxEvents) {
      const oldestInWindow = recent[0];
      const retryAfterMs = Math.max(1, oldestInWindow + windowMs - now);
      return {
        allowed: false,
        remaining: 0,
        limit: maxEvents,
        windowMs,
        retryAfterMs,
      };
    }

    recent.push(now);
    buckets.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, maxEvents - recent.length),
      limit: maxEvents,
      windowMs,
      retryAfterMs: 0,
    };
  }

  function reset(userId) {
    if (userId === undefined) buckets.clear();
    else buckets.delete(String(userId));
  }

  return { checkAndConsume, reset, maxEvents, windowMs };
}
