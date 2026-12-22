import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMatchScoreboard,
  computeRunRate,
  formatOvers,
} from '../src/modules/matches/scoreboard.js';
import {
  answerFromVerifiedFacts,
  buildVerifiedFactSheet,
} from '../src/modules/ask/ask.service.js';
import { DEMO_MATCH, DEMO_PLAYERS } from '../src/db/seedData.js';

const players = DEMO_PLAYERS.map((p, idx) => ({ id: idx + 1, match_id: 'demo', ...p }));
const teamABatters = players.filter((p) => p.team_name === DEMO_MATCH.team_a);
const teamBBowlers = players
  .filter((p) => p.team_name === DEMO_MATCH.team_b && p.bowling_order > 0)
  .sort((a, b) => a.bowling_order - b.bowling_order);

const baseMatch = {
  ...DEMO_MATCH,
  status: 'live',
  current_innings: 1,
  batting_team: DEMO_MATCH.team_a,
  bowling_team: DEMO_MATCH.team_b,
  target_runs: null,
  last_seq: 0,
  winner: null,
  result_summary: null,
  updated_at: '2026-12-21T00:00:00Z',
};

function makeBall(overrides) {
  return {
    id: overrides.seq,
    match_id: 'demo',
    innings: 1,
    over_no: 1,
    ball_in_over: overrides.seq,
    legal_ball_no: overrides.seq,
    is_legal: 1,
    batter_id: teamABatters[0].id,
    non_striker_id: teamABatters[1].id,
    bowler_id: teamBBowlers[0].id,
    runs_off_bat: 0,
    extras: 0,
    extra_type: 'none',
    total_runs: 0,
    is_wicket: 0,
    wicket_type: null,
    dismissed_player_id: null,
    score_runs: 0,
    score_wickets: 0,
    legal_balls_in_innings: 0,
    commentary: 'test ball',
    ai_commentary: null,
    ai_status: 'skipped',
    created_at: '2026-12-21T00:00:00Z',
    ...overrides,
  };
}

test('formatOvers and computeRunRate handle edge cases', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(1), '0.1');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(11), '1.5');
  assert.equal(formatOvers(120), '20.0');
  assert.equal(computeRunRate(0, 0), 0);
  assert.equal(computeRunRate(12, 6), 12);
  assert.equal(computeRunRate(10, 8), 7.5);
});

test('scoreboard accurately computes extras (wide, noball, legbye), wicket, and rotation', () => {
  const balls = [
    // Ball 1: FOUR by opener 1
    makeBall({
      seq: 1,
      ball_in_over: 1,
      legal_ball_no: 1,
      runs_off_bat: 4,
      total_runs: 4,
      score_runs: 4,
      legal_balls_in_innings: 1,
    }),
    // Ball 2: Wide (illegal! legal_ball_no stays 1)
    makeBall({
      seq: 2,
      ball_in_over: 2,
      legal_ball_no: 1,
      is_legal: 0,
      extras: 1,
      extra_type: 'wide',
      total_runs: 1,
      score_runs: 5,
      legal_balls_in_innings: 1,
    }),
    // Ball 3: No-ball with 1 run off bat (illegal!)
    makeBall({
      seq: 3,
      ball_in_over: 3,
      legal_ball_no: 1,
      is_legal: 0,
      runs_off_bat: 1,
      extras: 1,
      extra_type: 'noball',
      total_runs: 2,
      score_runs: 7,
      legal_balls_in_innings: 1,
    }),
    // Ball 4: Leg-bye 1 run (legal, does NOT charge bowler, swaps strike)
    makeBall({
      seq: 4,
      ball_in_over: 4,
      legal_ball_no: 2,
      batter_id: teamABatters[1].id,
      non_striker_id: teamABatters[0].id,
      extras: 1,
      extra_type: 'legbye',
      total_runs: 1,
      score_runs: 8,
      legal_balls_in_innings: 2,
    }),
    // Ball 5: Wicket caught on opener 1
    makeBall({
      seq: 5,
      ball_in_over: 5,
      legal_ball_no: 3,
      batter_id: teamABatters[0].id,
      non_striker_id: teamABatters[1].id,
      is_wicket: 1,
      wicket_type: 'caught',
      dismissed_player_id: teamABatters[0].id,
      score_runs: 8,
      score_wickets: 1,
      legal_balls_in_innings: 3,
    }),
  ];

  const board = buildMatchScoreboard({ ...baseMatch, last_seq: 5 }, players, balls);

  assert.equal(board.score.runs, 8);
  assert.equal(board.score.wickets, 1);
  assert.equal(board.score.overs, '0.3');
  assert.equal(board.score.legalBalls, 3);
  assert.equal(board.score.extras.total, 3);
  assert.equal(board.score.extras.wides, 1);
  assert.equal(board.score.extras.noballs, 1);
  assert.equal(board.score.extras.legbyes, 1);

  // Opener 1: 4 + 1 = 5 runs, 3 balls faced (four + noball + wicket; wide does NOT count)
  const op1 = board.inningsSummary.first.batters.find((b) => b.playerId === teamABatters[0].id);
  assert.equal(op1.runs, 5);
  assert.equal(op1.balls, 3);
  assert.equal(op1.fours, 1);
  assert.equal(op1.isOut, true);

  // Bowler: charged 4 + 1(wide) + 2(noball) = 7 (legbye NOT charged!), 1 wicket, 0.3 overs
  const bowler = board.inningsSummary.first.bowlers[0];
  assert.equal(bowler.runsConceded, 7);
  assert.equal(bowler.wickets, 1);
  assert.equal(bowler.legalBalls, 3);
  assert.equal(bowler.wides, 1);
  assert.equal(bowler.noBalls, 1);

  // Incoming #3 batter replaces dismissed opener
  assert.equal(board.crease.striker.playerId, teamABatters[2].id);

  // Over 1 is locked because balls were bowled in it
  assert.equal(board.predictionWindow.maxStartedOver, 1);
  assert.equal(board.predictionWindow.nextOpenOver, 2);
});

test('scoreboard computes second innings chase target and RRR', () => {
  const firstInningsBall = makeBall({
    seq: 1,
    innings: 1,
    over_no: 1,
    runs_off_bat: 6,
    total_runs: 6,
    score_runs: 6,
    legal_balls_in_innings: 1,
  });

  const chaseBall = makeBall({
    seq: 2,
    innings: 2,
    over_no: 1,
    ball_in_over: 1,
    legal_ball_no: 1,
    batter_id: players.find((p) => p.team_name === DEMO_MATCH.team_b).id,
    non_striker_id: players.filter((p) => p.team_name === DEMO_MATCH.team_b)[1].id,
    bowler_id: teamABatters[8].id,
    runs_off_bat: 2,
    total_runs: 2,
    score_runs: 2,
    legal_balls_in_innings: 1,
  });

  const board = buildMatchScoreboard(
    {
      ...baseMatch,
      overs_limit: 2,
      current_innings: 2,
      batting_team: DEMO_MATCH.team_b,
      bowling_team: DEMO_MATCH.team_a,
      target_runs: 7,
      last_seq: 2,
    },
    players,
    [firstInningsBall, chaseBall]
  );

  assert.equal(board.score.targetRuns, 7);
  assert.equal(board.score.runs, 2);
  assert.equal(board.score.runsNeeded, 5);
  assert.equal(board.score.ballsRemaining, 11);
  assert.equal(board.score.inningsCompleted, false);
  assert.ok(board.score.requiredRunRate > 0);
  assert.equal(board.score.requiredRunRateLabel, board.score.requiredRunRate.toFixed(2));
});

function buildSequenceOfBalls({ innings, count, runsPerBall = 0, wicketsAt = new Set(), teamPlayers, bowlers, startSeq = 1 }) {
  const out = [];
  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  for (let i = 0; i < count; i += 1) {
    legalBalls += 1;
    const isWicket = wicketsAt.has(i + 1) ? 1 : 0;
    const runs = isWicket ? 0 : typeof runsPerBall === 'function' ? runsPerBall(i) : runsPerBall;
    totalRuns += runs;
    totalWickets += isWicket;
    const overNo = Math.floor((legalBalls - 1) / 6) + 1;
    const legalBallNo = ((legalBalls - 1) % 6) + 1;
    out.push(
      makeBall({
        seq: startSeq + i,
        innings,
        over_no: overNo,
        ball_in_over: legalBallNo,
        legal_ball_no: legalBallNo,
        is_legal: 1,
        batter_id: teamPlayers[Math.min(totalWickets, teamPlayers.length - 1)].id,
        non_striker_id: teamPlayers[Math.min(totalWickets + 1, teamPlayers.length - 1)].id,
        bowler_id: bowlers[(overNo - 1) % bowlers.length].id,
        runs_off_bat: runs,
        total_runs: runs,
        is_wicket: isWicket,
        wicket_type: isWicket ? 'bowled' : null,
        dismissed_player_id: isWicket ? teamPlayers[Math.min(totalWickets - 1, teamPlayers.length - 1)].id : null,
        score_runs: totalRuns,
        score_wickets: totalWickets,
        legal_balls_in_innings: legalBalls,
      })
    );
  }
  return out;
}

test('completed T20 innings falling short reports runs short and RRR Not applicable (never 0)', () => {
  const teamBPlayers = players.filter((p) => p.team_name === DEMO_MATCH.team_b);
  const teamABowlers = players
    .filter((p) => p.team_name === DEMO_MATCH.team_a && p.bowling_order > 0)
    .sort((a, b) => a.bowling_order - b.bowling_order);

  // 1st innings: 236 runs (target 237)
  const inn1 = buildSequenceOfBalls({
    innings: 1,
    count: 120,
    runsPerBall: (i) => (i < 116 ? 2 : 1), // 232 + 4 = 236
    teamPlayers: teamABatters,
    bowlers: teamBBowlers,
    startSeq: 1,
  });
  // 2nd innings: 189/3 in 20.0 overs (47 runs short of 236; target 237)
  const inn2 = buildSequenceOfBalls({
    innings: 2,
    count: 120,
    runsPerBall: (i) => {
      if ([10, 25, 50].includes(i + 1)) return 0; // wickets
      return i < 72 ? 2 : 1; // 70*2 + 47*1? wait let's compute exact 189:
    },
    wicketsAt: new Set([10, 25, 50]),
    teamPlayers: teamBPlayers,
    bowlers: teamABowlers,
    startSeq: 121,
  });
  // Adjust last ball so total is EXACTLY 189
  const currentSum = inn2.reduce((s, b) => s + b.total_runs, 0);
  const diff = 189 - currentSum;
  inn2[inn2.length - 1].runs_off_bat += diff;
  inn2[inn2.length - 1].total_runs += diff;
  inn2[inn2.length - 1].score_runs = 189;

  const board = buildMatchScoreboard(
    {
      ...baseMatch,
      overs_limit: 20,
      status: 'completed',
      current_innings: 2,
      batting_team: DEMO_MATCH.team_b,
      bowling_team: DEMO_MATCH.team_a,
      target_runs: 237,
      last_seq: 240,
      winner: DEMO_MATCH.team_a,
      result_summary: 'Mumbai Mavericks won by 47 runs',
    },
    players,
    [...inn1, ...inn2]
  );

  assert.equal(board.score.runs, 189);
  assert.equal(board.score.wickets, 3);
  assert.equal(board.score.overs, '20.0');
  assert.equal(board.score.runRate, 9.45);
  assert.equal(board.score.ballsRemaining, 0);
  assert.equal(board.score.inningsCompleted, true);
  assert.equal(board.score.isOversComplete, true);
  assert.equal(board.score.targetAchieved, false);
  assert.equal(board.score.runsShort, 47);
  assert.equal(board.score.runsNeeded, null);
  assert.equal(board.score.requiredRunRate, null);
  assert.equal(board.score.requiredRunRateLabel, 'Not applicable');
  assert.equal(board.match.status, 'completed');
  assert.equal(board.inningsSummary.second.inningsCompleted, true);

  const facts = buildVerifiedFactSheet(board, []);
  const rrrAnswer = answerFromVerifiedFacts('What is the required run rate?', facts);
  assert.match(rrrAnswer, /9\.45/);
  assert.match(rrrAnswer, /47 runs short/i);
  assert.match(rrrAnswer, /Not applicable/i);
  assert.doesNotMatch(rrrAnswer, /RRR 0\b/i);
  assert.doesNotMatch(rrrAnswer, /need 48 off 0 balls/i);

  const scoreAnswer = answerFromVerifiedFacts('What is the score?', facts);
  assert.match(scoreAnswer, /189\/3/);
  assert.match(scoreAnswer, /Not applicable/i);
  assert.doesNotMatch(scoreAnswer, /0 balls/i);
});

test('successful chase marks innings completed with remaining balls and RRR Not applicable', () => {
  const teamBPlayers = players.filter((p) => p.team_name === DEMO_MATCH.team_b);
  const teamABowlers = players
    .filter((p) => p.team_name === DEMO_MATCH.team_a && p.bowling_order > 0)
    .sort((a, b) => a.bowling_order - b.bowling_order);

  const inn1 = buildSequenceOfBalls({
    innings: 1,
    count: 12,
    runsPerBall: 1, // 12 runs -> target 13
    teamPlayers: teamABatters,
    bowlers: teamBBowlers,
    startSeq: 1,
  });
  const inn2 = buildSequenceOfBalls({
    innings: 2,
    count: 5,
    runsPerBall: 3, // 15 runs off 5 balls -> chased target 13 with 7 balls left
    teamPlayers: teamBPlayers,
    bowlers: teamABowlers,
    startSeq: 13,
  });

  const board = buildMatchScoreboard(
    {
      ...baseMatch,
      overs_limit: 2,
      status: 'live',
      current_innings: 2,
      batting_team: DEMO_MATCH.team_b,
      bowling_team: DEMO_MATCH.team_a,
      target_runs: 13,
      last_seq: 17,
    },
    players,
    [...inn1, ...inn2]
  );

  assert.equal(board.score.inningsCompleted, true);
  assert.equal(board.score.targetAchieved, true);
  assert.equal(board.score.completionReason, 'target_achieved');
  assert.equal(board.score.runsNeeded, 0);
  assert.equal(board.score.runsShort, 0);
  assert.equal(board.score.ballsRemaining, 7);
  assert.equal(board.score.requiredRunRate, null);
  assert.equal(board.score.requiredRunRateLabel, 'Not applicable');
  assert.equal(board.match.status, 'completed');
  assert.equal(board.match.winner, DEMO_MATCH.team_b);

  const facts = buildVerifiedFactSheet(board, []);
  const ans = answerFromVerifiedFacts('What is the required run rate?', facts);
  assert.match(ans, /Target 13 achieved/i);
  assert.match(ans, /7 balls remaining/i);
  assert.match(ans, /Not applicable/i);
});

test('all-out chase before overs limit marks innings completed, computes runs short, and sets RRR Not applicable', () => {
  const teamBPlayers = players.filter((p) => p.team_name === DEMO_MATCH.team_b);
  const teamABowlers = players
    .filter((p) => p.team_name === DEMO_MATCH.team_a && p.bowling_order > 0)
    .sort((a, b) => a.bowling_order - b.bowling_order);

  const inn1 = buildSequenceOfBalls({
    innings: 1,
    count: 24,
    runsPerBall: 2, // 48 runs -> target 49
    teamPlayers: teamABatters,
    bowlers: teamBBowlers,
    startSeq: 1,
  });
  const inn2 = buildSequenceOfBalls({
    innings: 2,
    count: 15,
    runsPerBall: 2,
    wicketsAt: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), // 10 wickets all out, 5*2 = 10 runs
    teamPlayers: teamBPlayers,
    bowlers: teamABowlers,
    startSeq: 25,
  });

  const board = buildMatchScoreboard(
    {
      ...baseMatch,
      overs_limit: 4,
      status: 'live',
      current_innings: 2,
      batting_team: DEMO_MATCH.team_b,
      bowling_team: DEMO_MATCH.team_a,
      target_runs: 49,
      last_seq: 39,
    },
    players,
    [...inn1, ...inn2]
  );

  assert.equal(board.score.isAllOut, true);
  assert.equal(board.score.inningsCompleted, true);
  assert.equal(board.score.completionReason, 'all_out');
  assert.equal(board.score.runs, 10);
  assert.equal(board.score.wickets, 10);
  assert.equal(board.score.ballsRemaining, 9);
  assert.equal(board.score.runsShort, 38); // 48 - 10 = 38 runs short
  assert.equal(board.score.runsNeeded, null);
  assert.equal(board.score.requiredRunRate, null);
  assert.equal(board.score.requiredRunRateLabel, 'Not applicable');
  assert.equal(board.match.status, 'completed');

  const facts = buildVerifiedFactSheet(board, []);
  const ans = answerFromVerifiedFacts('What is the required run rate?', facts);
  assert.match(ans, /all out/i);
  assert.match(ans, /38 runs short/i);
  assert.match(ans, /Not applicable/i);
});

test('tied match at overs limit reports tie and RRR Not applicable', () => {
  const teamBPlayers = players.filter((p) => p.team_name === DEMO_MATCH.team_b);
  const teamABowlers = players
    .filter((p) => p.team_name === DEMO_MATCH.team_a && p.bowling_order > 0)
    .sort((a, b) => a.bowling_order - b.bowling_order);

  const inn1 = buildSequenceOfBalls({
    innings: 1,
    count: 6,
    runsPerBall: 2, // 12 runs -> target 13
    teamPlayers: teamABatters,
    bowlers: teamBBowlers,
    startSeq: 1,
  });
  const inn2 = buildSequenceOfBalls({
    innings: 2,
    count: 6,
    runsPerBall: 2, // 12 runs -> tied
    teamPlayers: teamBPlayers,
    bowlers: teamABowlers,
    startSeq: 7,
  });

  const board = buildMatchScoreboard(
    {
      ...baseMatch,
      overs_limit: 1,
      status: 'completed',
      current_innings: 2,
      batting_team: DEMO_MATCH.team_b,
      bowling_team: DEMO_MATCH.team_a,
      target_runs: 13,
      last_seq: 12,
    },
    players,
    [...inn1, ...inn2]
  );

  assert.equal(board.score.isTie, true);
  assert.equal(board.score.runsShort, 0);
  assert.equal(board.score.inningsCompleted, true);
  assert.equal(board.score.requiredRunRate, null);
  assert.equal(board.score.requiredRunRateLabel, 'Not applicable');
});
