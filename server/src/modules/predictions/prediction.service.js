import { getPool, withTransaction } from '../../config/db.js';
import { createError } from '../../utils/errors.js';

export const RUNS_BANDS = ['0-5', '6-10', '11-15', '16+'];
export const WICKET_VALUES = ['yes', 'no'];

export const PREDICTION_POINTS = Object.freeze({
  over_runs_band: 30,
  over_wicket_yes: 35,
  over_wicket_no: 15,
});

export function getRunsBand(overRuns) {
  if (overRuns <= 5) return '0-5';
  if (overRuns <= 10) return '6-10';
  if (overRuns <= 15) return '11-15';
  return '16+';
}

export function evaluatePrediction(prediction, { overRuns, overWickets }) {
  if (prediction.prediction_type === 'over_runs_band') {
    const actualBand = getRunsBand(overRuns);
    const won = prediction.predicted_value === actualBand;
    return {
      won,
      points: won ? PREDICTION_POINTS.over_runs_band : 0,
      reason: `Over ${prediction.over_no} (Inn ${prediction.innings}) scored ${overRuns} runs (band ${actualBand})`,
    };
  }

  if (prediction.prediction_type === 'over_wicket') {
    const actualWicket = overWickets > 0 ? 'yes' : 'no';
    const won = prediction.predicted_value === actualWicket;
    const reward =
      prediction.predicted_value === 'yes'
        ? PREDICTION_POINTS.over_wicket_yes
        : PREDICTION_POINTS.over_wicket_no;
    return {
      won,
      points: won ? reward : 0,
      reason: `Over ${prediction.over_no} (Inn ${prediction.innings}) had ${overWickets} wicket(s)`,
    };
  }

  return { won: false, points: 0, reason: 'Unsupported prediction type' };
}

export function serializePrediction(row) {
  return {
    id: Number(row.id),
    matchId: row.match_id,
    userId: Number(row.user_id),
    innings: Number(row.innings),
    overNo: Number(row.over_no),
    predictionType: row.prediction_type,
    predictedValue: row.predicted_value,
    status: row.status,
    pointsAwarded: Number(row.points_awarded),
    createdAt: row.created_at,
    settledAt: row.settled_at,
  };
}

export async function createPrediction(
  { matchId, userId, innings, overNo, predictionType, predictedValue },
  pool = getPool()
) {
  if (predictionType === 'over_runs_band' && !RUNS_BANDS.includes(predictedValue)) {
    throw createError.badRequest(
      `Invalid runs band. Allowed: ${RUNS_BANDS.join(', ')}`,
      'INVALID_PREDICTION_VALUE'
    );
  }
  if (predictionType === 'over_wicket' && !WICKET_VALUES.includes(predictedValue)) {
    throw createError.badRequest(
      `Invalid wicket prediction. Allowed: ${WICKET_VALUES.join(', ')}`,
      'INVALID_PREDICTION_VALUE'
    );
  }

  return withTransaction(async (conn) => {
    const [matchRows] = await conn.query(
      `SELECT id, status, current_innings, overs_limit FROM matches WHERE id = ? FOR UPDATE`,
      [matchId]
    );
    if (!matchRows.length) {
      throw createError.notFound(`Match "${matchId}" not found`, 'MATCH_NOT_FOUND');
    }

    const match = matchRows[0];
    if (match.status === 'completed') {
      throw createError.badRequest(
        'Cannot place predictions on a completed match.',
        'MATCH_COMPLETED'
      );
    }

    const targetInnings = innings ?? Number(match.current_innings);
    if (targetInnings < Number(match.current_innings)) {
      throw createError.badRequest(
        `Innings ${targetInnings} is already closed for predictions.`,
        'OVER_LOCKED'
      );
    }
    if (targetInnings > 2) {
      throw createError.badRequest('Innings must be 1 or 2.', 'INVALID_INNINGS');
    }

    if (overNo < 1 || overNo > Number(match.overs_limit)) {
      throw createError.badRequest(
        `Over number must be between 1 and ${match.overs_limit}.`,
        'INVALID_OVER'
      );
    }

    // Over lock check: once ANY ball is recorded in (innings, over_no) or a later over, it is locked!
    const [startedRows] = await conn.query(
      `SELECT COALESCE(MAX(over_no), 0) AS max_started_over
       FROM balls
       WHERE match_id = ? AND innings = ?`,
      [matchId, targetInnings]
    );
    const maxStartedOver = Number(startedRows[0]?.max_started_over || 0);

    if (overNo <= maxStartedOver) {
      throw createError.conflict(
        `Over ${overNo} (Innings ${targetInnings}) is locked because bowling has already started.`,
        'OVER_LOCKED'
      );
    }

    try {
      const [res] = await conn.query(
        `INSERT INTO predictions (match_id, user_id, innings, over_no, prediction_type, predicted_value, status, points_awarded)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', 0)`,
        [matchId, userId, targetInnings, overNo, predictionType, predictedValue]
      );

      const [rows] = await conn.query(`SELECT * FROM predictions WHERE id = ?`, [
        res.insertId,
      ]);
      return serializePrediction(rows[0]);
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') {
        throw createError.conflict(
          `You already submitted a ${predictionType} prediction for Over ${overNo} (Innings ${targetInnings}).`,
          'DUPLICATE_PREDICTION'
        );
      }
      throw err;
    }
  }, pool);
}

/**
 * Settles pending predictions for a completed over inside an active DB transaction.
 * Uses point_ledger's UNIQUE(prediction_id) to guarantee idempotent scoring.
 */
export async function settleOverPredictionsTx(
  conn,
  { matchId, innings, overNo, overRuns, overWickets }
) {
  const [pending] = await conn.query(
    `SELECT * FROM predictions
     WHERE match_id = ? AND innings = ? AND over_no = ? AND status = 'pending'
     FOR UPDATE`,
    [matchId, innings, overNo]
  );

  const settled = [];
  for (const pred of pending) {
    const { won, points, reason } = evaluatePrediction(pred, {
      overRuns,
      overWickets,
    });
    const nextStatus = won ? 'won' : 'lost';

    const [updRes] = await conn.query(
      `UPDATE predictions
       SET status = ?, points_awarded = ?, settled_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'pending'`,
      [nextStatus, points, pred.id]
    );
    if (!updRes.affectedRows) continue;

    if (points > 0) {
      const [ledgerRes] = await conn.query(
        `INSERT IGNORE INTO point_ledger (user_id, prediction_id, delta, reason)
         VALUES (?, ?, ?, ?)`,
        [pred.user_id, pred.id, points, reason]
      );
      if (ledgerRes.affectedRows > 0) {
        await conn.query(`UPDATE users SET points = points + ? WHERE id = ?`, [
          points,
          pred.user_id,
        ]);
      }
    }

    settled.push({
      id: Number(pred.id),
      matchId,
      userId: Number(pred.user_id),
      innings,
      overNo,
      predictionType: pred.prediction_type,
      predictedValue: pred.predicted_value,
      status: nextStatus,
      pointsAwarded: points,
      reason,
    });
  }

  return settled;
}

export async function getUserPredictions(matchId, userId, pool = getPool()) {
  const [rows] = await pool.query(
    `SELECT * FROM predictions
     WHERE match_id = ? AND user_id = ?
     ORDER BY innings DESC, over_no DESC, created_at DESC
     LIMIT 100`,
    [matchId, userId]
  );
  return rows.map(serializePrediction);
}
