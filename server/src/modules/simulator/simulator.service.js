export function createBallSimulator({
  matchId,
  intervalMs = 2500,
  tickFn,
  onError = (err) => console.error('[simulator]', err.message),
}) {
  if (intervalMs > 3000) {
    throw new Error('SIMULATOR_INTERVAL_MS must be <= 3000ms to meet the 3-second requirement');
  }

  let timer = null;
  let running = false;
  let inFlight = false;
  let lastTickAt = null;
  let totalProduced = 0;

  async function runSingleTick() {
    if (inFlight) return null;
    inFlight = true;
    try {
      const result = await tickFn(matchId);
      if (result && !result.skipped) {
        totalProduced += 1;
        lastTickAt = new Date().toISOString();
      }
      return result;
    } catch (err) {
      onError(err);
      return null;
    } finally {
      inFlight = false;
    }
  }

  function start() {
    if (running) return;
    running = true;
    timer = setInterval(() => {
      runSingleTick();
    }, intervalMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  function stop() {
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function getStatus() {
    return {
      matchId,
      running,
      intervalMs,
      lastTickAt,
      totalProduced,
    };
  }

  return { start, stop, runSingleTick, getStatus };
}
