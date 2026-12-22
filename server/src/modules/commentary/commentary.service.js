import { generateGeminiText, isGeminiConfigured } from '../../config/gemini.js';
import { getPool } from '../../config/db.js';

export function buildRuleCommentary({
  batterName,
  bowlerName,
  runsOffBat,
  extras,
  extraType,
  isWicket,
  wicketType,
  overLabel,
  scoreRuns,
  scoreWickets,
}) {
  const scoreTag = `(${scoreRuns}/${scoreWickets})`;

  if (isWicket) {
    const how =
      wicketType === 'bowled'
        ? 'cleans them up! Timber!'
        : wicketType === 'caught'
          ? 'in the air and taken safely!'
          : wicketType === 'lbw'
            ? 'trapped plumb in front! Finger goes up.'
            : wicketType === 'stumped'
              ? 'beats the bat and whipped off in a flash!'
              : 'huge mix-up and run out!';
    return `${overLabel} — WICKET! ${bowlerName} strikes, ${batterName} is out (${wicketType}): ${how} ${scoreTag}`;
  }

  if (extraType === 'wide') {
    return `${overLabel} — Wide ball from ${bowlerName}. Drifts down leg for ${extras} extra${extras > 1 ? 's' : ''}. ${scoreTag}`;
  }

  if (extraType === 'noball') {
    return `${overLabel} — NO BALL! ${bowlerName} oversteps. ${runsOffBat > 0 ? `${batterName} still puts it away for ${runsOffBat}!` : 'Free hit coming up.'} ${scoreTag}`;
  }

  if (extraType === 'bye' || extraType === 'legbye') {
    const label = extraType === 'bye' ? 'Bye' : 'Leg bye';
    return `${overLabel} — ${label}: ${extras} run${extras > 1 ? 's' : ''} sneaked past the keeper by ${batterName}. ${scoreTag}`;
  }

  if (runsOffBat === 6) {
    return `${overLabel} — SIX! ${batterName} launches ${bowlerName} high over the boundary rope! ${scoreTag}`;
  }
  if (runsOffBat === 4) {
    return `${overLabel} — FOUR! Crisp timing from ${batterName}, racing away off ${bowlerName}. ${scoreTag}`;
  }
  if (runsOffBat === 0) {
    return `${overLabel} — Dot ball. Tight line from ${bowlerName} to ${batterName}. ${scoreTag}`;
  }
  return `${overLabel} — ${batterName} works ${bowlerName} for ${runsOffBat} run${runsOffBat > 1 ? 's' : ''}. ${scoreTag}`;
}

export function createCommentaryEnhancer({
  pool = getPool(),
  emitFn = () => {},
  generateTextFn = generateGeminiText,
  isConfiguredFn = isGeminiConfigured,
} = {}) {
  let activeCount = 0;
  const maxConcurrency = 2;

  function enqueue(ballEvent) {
    // Strictly non-blocking: return immediately so ball:new is NEVER delayed
    if (!isConfiguredFn()) {
      return Promise.resolve({ status: 'skipped' });
    }
    if (activeCount >= maxConcurrency) {
      // Drop enrichment gracefully when under load to protect server & latency
      pool
        .query(`UPDATE balls SET ai_status = 'skipped' WHERE id = ?`, [ballEvent.id])
        .catch(() => {});
      return Promise.resolve({ status: 'skipped' });
    }

    activeCount += 1;
    const task = (async () => {
      try {
        const prompt = [
          `Write ONE vivid, TV-broadcast style cricket commentary sentence (max 28 words) for this EXACT verified delivery.`,
          `Do NOT invent players, scores, venues, or events not listed here.`,
          `Delivery data: ${JSON.stringify({
            overLabel: ballEvent.overLabel,
            batter: ballEvent.batterName,
            bowler: ballEvent.bowlerName,
            runsOffBat: ballEvent.runsOffBat,
            extras: ballEvent.extras,
            extraType: ballEvent.extraType,
            isWicket: ballEvent.isWicket,
            wicketType: ballEvent.wicketType,
            score: `${ballEvent.scoreRuns}/${ballEvent.scoreWickets}`,
            battingTeam: ballEvent.battingTeam,
          })}`,
        ].join('\n');

        const aiText = await generateTextFn({
          prompt,
          systemInstruction:
            'You are a concise, energetic cricket commentator. Output plain text only, 1 sentence max, strictly grounded in the provided JSON facts.',
          temperature: 0.7,
          maxOutputTokens: 90,
        });

        if (!aiText) {
          await pool.query(`UPDATE balls SET ai_status = 'failed' WHERE id = ?`, [
            ballEvent.id,
          ]);
          return { status: 'failed' };
        }

        await pool.query(
          `UPDATE balls SET ai_commentary = ?, ai_status = 'ready' WHERE id = ?`,
          [aiText, ballEvent.id]
        );

        emitFn('ball:ai_commentary', {
          matchId: ballEvent.matchId,
          seq: ballEvent.seq,
          ballId: ballEvent.id,
          aiCommentary: aiText,
          aiStatus: 'ready',
        });

        return { status: 'ready', aiCommentary: aiText };
      } catch {
        await pool
          .query(`UPDATE balls SET ai_status = 'failed' WHERE id = ?`, [ballEvent.id])
          .catch(() => {});
        return { status: 'failed' };
      } finally {
        activeCount = Math.max(0, activeCount - 1);
      }
    })();

    return task;
  }

  return { enqueue, getActiveCount: () => activeCount };
}
