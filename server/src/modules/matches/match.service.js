import { getPool, withTransaction } from '../../config/db.js';
import { createError } from '../../utils/errors.js';
import { buildRuleCommentary } from '../commentary/commentary.service.js';
import {
  buildMatchScoreboard,
  computeInningsState,
  serializeBall,
} from './scoreboard.js';

export function generateRandomDelivery() {
  const roll = Math.random();

  // Weighted realistic T20 outcome distribution
  if (roll < 0.30) return { runsOffBat: 0, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.60) return { runsOffBat: 1, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.72) return { runsOffBat: 2, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.74) return { runsOffBat: 3, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.85) return { runsOffBat: 4, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.90) return { runsOffBat: 6, extras: 0, extraType: 'none', isLegal: true, isWicket: false, wicketType: null };
  if (roll < 0.93) return { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false, wicketType: null };
  if (roll < 0.945) {
    const offBat = Math.random() < 0.3 ? 4 : Math.random() < 0.5 ? 1 : 0;
    return { runsOffBat: offBat, extras: 1, extraType: 'noball', isLegal: false, isWicket: false, wicketType: null };
  }
  if (roll < 0.955) return { runsOffBat: 0, extras: 1, extraType: 'legbye', isLegal: true, isWicket: false, wicketType: null };

  const wicketTypes = ['caught', 'bowled', 'lbw', 'caught', 'run_out', 'stumped'];
  const wicketType = wicketTypes[Math.floor(Math.random() * wicketTypes.length)];
  return {
    runsOffBat: 0,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    isWicket: true,
    wicketType,
  };
}

export async function listMatches(pool = getPool()) {
  const [rows] = await pool.query(
    `SELECT id, title, venue, team_a, team_a_short, team_b, team_b_short,
            overs_limit, status, current_innings, batting_team, bowling_team,
            target_runs, last_seq, winner, result_summary, updated_at
     FROM matches
     ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, updated_at DESC`
  );
  return rows.map((m) => ({
    id: m.id,
    title: m.title,
    venue: m.venue,
    teamA: m.team_a,
    teamAShort: m.team_a_short,
    teamB: m.team_b,
    teamBShort: m.team_b_short,
    oversLimit: Number(m.overs_limit),
    status: m.status,
    currentInnings: Number(m.current_innings),
    battingTeam: m.batting_team,
    bowlingTeam: m.bowling_team,
    targetRuns: m.target_runs != null ? Number(m.target_runs) : null,
    lastSeq: Number(m.last_seq),
    winner: m.winner || null,
    resultSummary: m.result_summary || null,
    updatedAt: m.updated_at,
  }));
}

export async function getMatchState(matchId, pool = getPool()) {
  const [matchRows] = await pool.query(`SELECT * FROM matches WHERE id = ? LIMIT 1`, [
    matchId,
  ]);
  if (!matchRows.length) {
    throw createError.notFound(`Match "${matchId}" not found`, 'MATCH_NOT_FOUND');
  }

  const [players] = await pool.query(
    `SELECT * FROM players WHERE match_id = ? ORDER BY team_name, batting_order`,
    [matchId]
  );

  const [balls] = await pool.query(
    `SELECT b.*,
            bt.name AS batter_name,
            ns.name AS non_striker_name,
            bw.name AS bowler_name,
            dm.name AS dismissed_player_name
     FROM balls b
     JOIN players bt ON bt.id = b.batter_id
     LEFT JOIN players ns ON ns.id = b.non_striker_id
     JOIN players bw ON bw.id = b.bowler_id
     LEFT JOIN players dm ON dm.id = b.dismissed_player_id
     WHERE b.match_id = ?
     ORDER BY b.seq ASC`,
    [matchId]
  );

  return buildMatchScoreboard(matchRows[0], players, balls);
}

export async function getBallsAfterSeq(matchId, afterSeq = 0, limit = 100, pool = getPool()) {
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const safeAfterSeq = Math.max(0, Number(afterSeq) || 0);

  const [rows] = await pool.query(
    `SELECT b.*,
            bt.name AS batter_name,
            ns.name AS non_striker_name,
            bw.name AS bowler_name,
            dm.name AS dismissed_player_name
     FROM balls b
     JOIN players bt ON bt.id = b.batter_id
     LEFT JOIN players ns ON ns.id = b.non_striker_id
     JOIN players bw ON bw.id = b.bowler_id
     LEFT JOIN players dm ON dm.id = b.dismissed_player_id
     WHERE b.match_id = ? AND b.seq > ?
     ORDER BY b.seq ASC
     LIMIT ?`,
    [matchId, safeAfterSeq, safeLimit]
  );

  return rows.map((r) => serializeBall(r));
}

/**
 * Persists a single ball inside a MySQL transaction with row locking (FOR UPDATE),
 * monotonic sequence allocation, automatic innings/match completion, and optional
 * over prediction settlement callback (executed within the SAME transaction).
 */
export async function recordNextBall(
  matchId,
  deliveryInput = null,
  {
    pool = getPool(),
    aiPending = false,
    onOverCompleted = null,
  } = {}
) {
  return withTransaction(async (conn) => {
    const [matchRows] = await conn.query(
      `SELECT * FROM matches WHERE id = ? FOR UPDATE`,
      [matchId]
    );
    if (!matchRows.length) {
      throw createError.notFound(`Match "${matchId}" not found`, 'MATCH_NOT_FOUND');
    }

    const match = matchRows[0];
    if (match.status === 'completed') {
      return { skipped: true, reason: 'completed', match };
    }
    if (match.status === 'paused') {
      return { skipped: true, reason: 'paused', match };
    }

    // Auto-resume from innings break into 2nd innings
    if (match.status === 'innings_break') {
      const nextBatting = match.team_b;
      const nextBowling = match.team_a;
      await conn.query(
        `UPDATE matches
         SET status = 'live', current_innings = 2, batting_team = ?, bowling_team = ?
         WHERE id = ?`,
        [nextBatting, nextBowling, matchId]
      );
      match.status = 'live';
      match.current_innings = 2;
      match.batting_team = nextBatting;
      match.bowling_team = nextBowling;
    }

    const [players] = await conn.query(
      `SELECT * FROM players WHERE match_id = ? ORDER BY team_name, batting_order`,
      [matchId]
    );
    const playerMap = new Map(players.map((p) => [Number(p.id), p]));

    const [existingBalls] = await conn.query(
      `SELECT * FROM balls WHERE match_id = ? ORDER BY seq ASC`,
      [matchId]
    );

    const inningsState = computeInningsState({
      innings: match.current_innings,
      battingTeam: match.batting_team,
      bowlingTeam: match.bowling_team,
      oversLimit: Number(match.overs_limit),
      players,
      balls: existingBalls,
    });

    if (inningsState.isOversComplete || inningsState.isAllOut) {
      return { skipped: true, reason: 'innings_complete', match };
    }

    const delivery = deliveryInput || generateRandomDelivery();
    const runsOffBat = Number(delivery.runsOffBat ?? 0);
    const extras = Number(delivery.extras ?? 0);
    const extraType = delivery.extraType ?? 'none';
    const isLegal =
      delivery.isLegal !== undefined
        ? Boolean(delivery.isLegal)
        : extraType !== 'wide' && extraType !== 'noball';
    const isWicket = Boolean(delivery.isWicket);
    const wicketType = isWicket ? delivery.wicketType || 'caught' : null;
    const totalRuns = runsOffBat + extras;

    const seq = Number(match.last_seq) + 1;
    const overNo = Math.floor(inningsState.legalBalls / 6) + 1;
    const ballsInThisOver = existingBalls.filter(
      (b) =>
        Number(b.innings) === Number(match.current_innings) &&
        Number(b.over_no) === overNo
    ).length;
    const ballInOver = ballsInThisOver + 1;
    const legalBallNo = (inningsState.legalBalls % 6) + (isLegal ? 1 : 0);
    const legalBallsInInnings = inningsState.legalBalls + (isLegal ? 1 : 0);
    const scoreRuns = inningsState.runs + totalRuns;
    const scoreWickets = inningsState.wickets + (isWicket ? 1 : 0);

    const batterId = inningsState.strikerId;
    const nonStrikerId = inningsState.nonStrikerId;
    const bowlerId = inningsState.currentBowlerId;
    const dismissedPlayerId = isWicket ? batterId : null;

    const overLabel = `${overNo - 1}.${legalBallNo}`;
    const batterName = playerMap.get(Number(batterId))?.name || `Player #${batterId}`;
    const bowlerName = playerMap.get(Number(bowlerId))?.name || `Bowler #${bowlerId}`;

    const commentary = buildRuleCommentary({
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
    });

    const aiStatus = aiPending ? 'pending' : 'skipped';

    const [insertRes] = await conn.query(
      `INSERT INTO balls (
         match_id, seq, innings, over_no, ball_in_over, legal_ball_no, is_legal,
         batter_id, non_striker_id, bowler_id, runs_off_bat, extras, extra_type,
         total_runs, is_wicket, wicket_type, dismissed_player_id,
         score_runs, score_wickets, legal_balls_in_innings,
         commentary, ai_commentary, ai_status
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        matchId,
        seq,
        match.current_innings,
        overNo,
        ballInOver,
        legalBallNo,
        isLegal ? 1 : 0,
        batterId,
        nonStrikerId,
        bowlerId,
        runsOffBat,
        extras,
        extraType,
        totalRuns,
        isWicket ? 1 : 0,
        wicketType,
        dismissedPlayerId,
        scoreRuns,
        scoreWickets,
        legalBallsInInnings,
        commentary,
        aiStatus,
      ]
    );

    // Check innings / match completion transitions
    const maxLegalBalls = Number(match.overs_limit) * 6;
    const battingSquadCount = players.filter(
      (p) => p.team_name === match.batting_team
    ).length;
    const allOut = scoreWickets >= Math.max(1, battingSquadCount - 1);
    const oversFinished = legalBallsInInnings >= maxLegalBalls;

    let nextStatus = match.status;
    let nextTarget = match.target_runs;
    let winner = match.winner;
    let resultSummary = match.result_summary;

    if (Number(match.current_innings) === 1 && (allOut || oversFinished)) {
      nextStatus = 'innings_break';
      nextTarget = scoreRuns + 1;
    } else if (Number(match.current_innings) === 2) {
      const target = Number(match.target_runs);
      if (scoreRuns >= target) {
        nextStatus = 'completed';
        winner = match.batting_team;
        const wicketsLeft = Math.max(1, battingSquadCount - 1 - scoreWickets);
        resultSummary = `${match.batting_team} won by ${wicketsLeft} wicket${wicketsLeft > 1 ? 's' : ''}`;
      } else if (allOut || oversFinished) {
        nextStatus = 'completed';
        if (scoreRuns === target - 1) {
          winner = 'Tie';
          resultSummary = 'Match tied!';
        } else {
          winner = match.bowling_team;
          const runMargin = target - 1 - scoreRuns;
          resultSummary = `${match.bowling_team} won by ${runMargin} run${runMargin > 1 ? 's' : ''}`;
        }
      }
    }

    await conn.query(
      `UPDATE matches
       SET last_seq = ?, status = ?, target_runs = ?, winner = ?, result_summary = ?
       WHERE id = ?`,
      [seq, nextStatus, nextTarget, winner, resultSummary, matchId]
    );

    const newBallRow = {
      id: insertRes.insertId,
      match_id: matchId,
      seq,
      innings: match.current_innings,
      over_no: overNo,
      ball_in_over: ballInOver,
      legal_ball_no: legalBallNo,
      is_legal: isLegal,
      batter_id: batterId,
      batter_name: batterName,
      non_striker_id: nonStrikerId,
      non_striker_name: nonStrikerId ? playerMap.get(Number(nonStrikerId))?.name : null,
      bowler_id: bowlerId,
      bowler_name: bowlerName,
      runs_off_bat: runsOffBat,
      extras,
      extra_type: extraType,
      total_runs: totalRuns,
      is_wicket: isWicket,
      wicket_type: wicketType,
      dismissed_player_id: dismissedPlayerId,
      dismissed_player_name: dismissedPlayerId ? batterName : null,
      score_runs: scoreRuns,
      score_wickets: scoreWickets,
      legal_balls_in_innings: legalBallsInInnings,
      commentary,
      ai_commentary: null,
      ai_status: aiStatus,
      created_at: new Date().toISOString(),
    };

    const updatedBalls = [...existingBalls, newBallRow];
    const updatedMatch = {
      ...match,
      last_seq: seq,
      status: nextStatus,
      target_runs: nextTarget,
      winner,
      result_summary: resultSummary,
    };

    let settledPredictions = [];
    const overCompleted = isLegal && legalBallNo === 6;
    if ((overCompleted || allOut) && typeof onOverCompleted === 'function') {
      const overBalls = updatedBalls.filter(
        (b) =>
          Number(b.innings) === Number(match.current_innings) &&
          Number(b.over_no) === overNo
      );
      const overRuns = overBalls.reduce((sum, b) => sum + Number(b.total_runs), 0);
      const overWickets = overBalls.filter((b) => Boolean(b.is_wicket)).length;

      settledPredictions = await onOverCompleted(conn, {
        matchId,
        innings: Number(match.current_innings),
        overNo,
        overRuns,
        overWickets,
        completed: true,
      });
    }

    const scoreboard = buildMatchScoreboard(updatedMatch, players, updatedBalls);
    const ball = serializeBall(newBallRow, playerMap);

    return {
      skipped: false,
      ball: { ...ball, battingTeam: match.batting_team },
      scoreboard,
      overCompleted,
      settledPredictions,
    };
  }, pool);
}

export async function controlMatch(matchId, action, { pool = getPool(), onBallFn = null } = {}) {
  if (action === 'pause') {
    const [res] = await pool.query(
      `UPDATE matches SET status = 'paused' WHERE id = ? AND status IN ('live', 'innings_break')`,
      [matchId]
    );
    if (!res.affectedRows) {
      const [exists] = await pool.query(`SELECT status FROM matches WHERE id = ?`, [matchId]);
      if (!exists.length) throw createError.notFound(`Match "${matchId}" not found`);
    }
    return getMatchState(matchId, pool);
  }

  if (action === 'resume') {
    const [exists] = await pool.query(`SELECT status FROM matches WHERE id = ?`, [matchId]);
    if (!exists.length) throw createError.notFound(`Match "${matchId}" not found`);
    if (exists[0].status === 'completed') {
      throw createError.badRequest('Cannot resume a completed match. Reset it first.');
    }
    await pool.query(
      `UPDATE matches SET status = 'live' WHERE id = ? AND status IN ('paused', 'innings_break')`,
      [matchId]
    );
    return getMatchState(matchId, pool);
  }

  if (action === 'step') {
    if (!onBallFn) {
      throw createError.badRequest('Step action is not configured.');
    }
    return onBallFn(matchId);
  }

  if (action === 'reset') {
    await withTransaction(async (conn) => {
      const [rows] = await conn.query(
        `SELECT * FROM matches WHERE id = ? FOR UPDATE`,
        [matchId]
      );
      if (!rows.length) throw createError.notFound(`Match "${matchId}" not found`);
      const m = rows[0];

      // Delete settled prediction ledger & balls for this match cleanly
      await conn.query(
        `DELETE pl FROM point_ledger pl
         JOIN predictions p ON p.id = pl.prediction_id
         WHERE p.match_id = ?`,
        [matchId]
      );
      await conn.query(`DELETE FROM predictions WHERE match_id = ?`, [matchId]);
      await conn.query(`DELETE FROM balls WHERE match_id = ?`, [matchId]);

      // Recalculate user points from remaining point_ledger rows so totals stay truthful
      await conn.query(
        `UPDATE users u
         LEFT JOIN (
           SELECT user_id, COALESCE(SUM(delta), 0) AS total_pts
           FROM point_ledger
           GROUP BY user_id
         ) l ON l.user_id = u.id
         SET u.points = COALESCE(l.total_pts, 0)`
      );

      await conn.query(
        `UPDATE matches
         SET status = 'live', current_innings = 1, batting_team = ?, bowling_team = ?,
             target_runs = NULL, last_seq = 0, winner = NULL, result_summary = NULL
         WHERE id = ?`,
        [m.team_a, m.team_b, matchId]
      );
    }, pool);

    return getMatchState(matchId, pool);
  }

  throw createError.badRequest(`Unsupported control action: ${action}`);
}
