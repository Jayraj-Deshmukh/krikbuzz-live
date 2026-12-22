import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRuleCommentary,
  createCommentaryEnhancer,
} from '../src/modules/commentary/commentary.service.js';
import {
  answerFromVerifiedFacts,
  buildVerifiedFactSheet,
} from '../src/modules/ask/ask.service.js';

test('buildRuleCommentary produces accurate instant descriptions', () => {
  const six = buildRuleCommentary({
    batterName: 'Aarav',
    bowlerName: 'Zayd',
    runsOffBat: 6,
    extras: 0,
    extraType: 'none',
    isWicket: false,
    wicketType: null,
    overLabel: '0.1',
    scoreRuns: 6,
    scoreWickets: 0,
  });
  assert.match(six, /SIX/);
  assert.match(six, /Aarav/);
  assert.match(six, /6\/0/);

  const wicket = buildRuleCommentary({
    batterName: 'Aarav',
    bowlerName: 'Zayd',
    runsOffBat: 0,
    extras: 0,
    extraType: 'none',
    isWicket: true,
    wicketType: 'bowled',
    overLabel: '0.2',
    scoreRuns: 6,
    scoreWickets: 1,
  });
  assert.match(wicket, /WICKET/);
  assert.match(wicket, /bowled/);
});

test('commentary enhancer never blocks caller even when Gemini is slow', async () => {
  const updates = [];
  const emitted = [];
  const mockPool = {
    query: async (sql, params) => {
      updates.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  };

  const enhancer = createCommentaryEnhancer({
    pool: mockPool,
    isConfiguredFn: () => true,
    emitFn: (event, payload) => emitted.push({ event, payload }),
    generateTextFn: async () => {
      await new Promise((r) => setTimeout(r, 120));
      return 'Towering hit straight over long-on!';
    },
  });

  const startedAt = Date.now();
  const promise = enhancer.enqueue({
    id: 42,
    matchId: 'demo',
    seq: 1,
    overLabel: '0.1',
    batterName: 'Aarav',
    bowlerName: 'Zayd',
    runsOffBat: 6,
    extras: 0,
    extraType: 'none',
    isWicket: false,
    wicketType: null,
    scoreRuns: 6,
    scoreWickets: 0,
    battingTeam: 'Mumbai Mavericks',
  });
  const enqueueLatencyMs = Date.now() - startedAt;

  // Enqueue must return immediately without awaiting 120ms Gemini call
  assert.ok(enqueueLatencyMs < 40, `Expected non-blocking enqueue, took ${enqueueLatencyMs}ms`);

  const done = await promise;
  assert.equal(done.status, 'ready');
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].event, 'ball:ai_commentary');
  assert.equal(emitted[0].payload.seq, 1);
});

test('ask-the-match grounded fallback uses verified stats and rejects out-of-scope questions', () => {
  const fakeState = {
    match: {
      id: 'demo',
      title: 'MM vs BR',
      venue: 'Krikbuzz Arena',
      status: 'live',
      oversLimit: 20,
      currentInnings: 1,
      lastSeq: 6,
      winner: null,
      resultSummary: null,
    },
    score: {
      battingTeam: 'Mumbai Mavericks',
      bowlingTeam: 'Bengaluru Royals',
      runs: 14,
      wickets: 1,
      overs: '1.0',
      legalBalls: 6,
      runRate: 14,
      targetRuns: null,
      runsNeeded: null,
      ballsRemaining: 114,
      requiredRunRate: null,
      extras: { total: 1, wides: 1, noballs: 0, byes: 0, legbyes: 0 },
    },
    crease: {
      striker: { name: 'Rohan Kulkarni', runs: 4, balls: 2, strikeRate: 200 },
      nonStriker: { name: 'Ishaan Verma', runs: 2, balls: 2, strikeRate: 100 },
      bowler: { name: 'Mohammed Zayd', overs: '1.0', runsConceded: 14, wickets: 1, economy: 14 },
    },
    recentBalls: [
      {
        seq: 6,
        overLabel: '0.6',
        shortLabel: '4',
        isWicket: false,
        commentary: '0.6 — FOUR! Rohan Kulkarni drives through cover. (14/1)',
      },
    ],
    inningsSummary: {
      first: {
        battingTeam: 'Mumbai Mavericks',
        runs: 14,
        wickets: 1,
        overs: '1.0',
        batters: [
          { name: 'Aarav Sharma', runs: 7, balls: 2, fours: 0, sixes: 1, strikeRate: 350, dismissal: 'caught b Mohammed Zayd' },
          { name: 'Rohan Kulkarni', runs: 4, balls: 2, fours: 1, sixes: 0, strikeRate: 200, dismissal: 'not out' },
        ],
        bowlers: [
          { name: 'Mohammed Zayd', overs: '1.0', maidens: 0, runsConceded: 14, wickets: 1, economy: 14 },
        ],
        overSummaries: [{ innings: 1, overNo: 1, runs: 14, wickets: 1, legalBalls: 6, completed: true }],
      },
      second: null,
    },
  };

  const facts = buildVerifiedFactSheet(fakeState, [
    { rank: 1, username: 'alice', points: 65 },
  ]);

  const scoreAnswer = answerFromVerifiedFacts('What is the current score?', facts);
  assert.match(scoreAnswer, /14\/1/);
  assert.match(scoreAnswer, /1\.0/);

  const topBatter = answerFromVerifiedFacts('Who is the top scorer?', facts);
  assert.match(topBatter, /Aarav Sharma/);
  assert.match(topBatter, /7 runs/);

  const lb = answerFromVerifiedFacts('Who leads the leaderboard?', facts);
  assert.match(lb, /alice/);
  assert.match(lb, /65 pts/);

  // Must refuse to fabricate external/weather/historical facts
  const ungrounded = answerFromVerifiedFacts('What is the weather forecast tomorrow?', facts);
  assert.match(ungrounded, /not available in the verified MySQL match data/i);
});

test('ask-the-match answers player-specific questions across both innings', () => {
  const secondInningsState = {
    match: {
      id: 'demo',
      title: 'MM vs BR',
      venue: 'Krikbuzz Arena',
      status: 'live',
      oversLimit: 20,
      currentInnings: 2,
      lastSeq: 151,
      winner: null,
      resultSummary: null,
    },
    score: {
      battingTeam: 'Bengaluru Royals',
      bowlingTeam: 'Mumbai Mavericks',
      runs: 44,
      wickets: 1,
      overs: '5.1',
      legalBalls: 31,
      runRate: 8.52,
      targetRuns: 172,
      runsNeeded: 128,
      ballsRemaining: 89,
      requiredRunRate: 8.63,
      extras: { total: 2, wides: 2, noballs: 0, byes: 0, legbyes: 0 },
    },
    crease: {
      striker: { name: 'Dhruv Gowda', runs: 22, balls: 15, strikeRate: 146.7 },
      nonStriker: { name: 'Tanmay Bhat', runs: 10, balls: 8, strikeRate: 125.0 },
      bowler: { name: 'Karan Joshi', overs: '2.1', runsConceded: 18, wickets: 1, economy: 8.31 },
    },
    recentBalls: [],
    inningsSummary: {
      first: {
        innings: 1,
        battingTeam: 'Mumbai Mavericks',
        bowlingTeam: 'Bengaluru Royals',
        runs: 171,
        wickets: 6,
        overs: '20.0',
        batters: [
          {
            name: 'Aarav Sharma',
            runs: 38,
            balls: 27,
            fours: 4,
            sixes: 1,
            strikeRate: 140.7,
            isOut: true,
            dismissal: 'caught b Mohammed Zayd',
            onStrike: false,
          },
        ],
        bowlers: [
          {
            name: 'Mohammed Zayd',
            overs: '4.0',
            maidens: 0,
            runsConceded: 31,
            wickets: 2,
            economy: 7.75,
          },
        ],
        overSummaries: [],
      },
      second: {
        innings: 2,
        battingTeam: 'Bengaluru Royals',
        bowlingTeam: 'Mumbai Mavericks',
        runs: 44,
        wickets: 1,
        overs: '5.1',
        batters: [
          {
            name: 'Dhruv Gowda',
            runs: 22,
            balls: 15,
            fours: 3,
            sixes: 0,
            strikeRate: 146.7,
            isOut: false,
            dismissal: 'not out',
            onStrike: true,
          },
        ],
        bowlers: [
          {
            name: 'Karan Joshi',
            overs: '2.1',
            maidens: 0,
            runsConceded: 18,
            wickets: 1,
            economy: 8.31,
          },
        ],
        overSummaries: [],
      },
    },
  };

  const facts = buildVerifiedFactSheet(secondInningsState, []);

  // Exact repro from user: 1st-innings batter asked while 2nd innings is live
  const aaravAnswer = answerFromVerifiedFacts('Aarav Sharma score', facts);
  assert.match(aaravAnswer, /Aarav Sharma/);
  assert.match(aaravAnswer, /38 off 27 balls/);
  assert.match(aaravAnswer, /Mumbai Mavericks/);
  assert.doesNotMatch(aaravAnswer, /44\/1/);

  // Partial unambiguous first-name lookup also works
  const aaravFirstName = answerFromVerifiedFacts('How many runs did Aarav score?', facts);
  assert.match(aaravFirstName, /38 off 27 balls/);

  // Bowler-specific query across innings
  const zaydBowling = answerFromVerifiedFacts('Mohammed Zayd bowling figures', facts);
  assert.match(zaydBowling, /Mohammed Zayd/);
  assert.match(zaydBowling, /2\/31/);
  assert.match(zaydBowling, /4\.0 overs/);

  // Follow-up pronoun & implicit stat resolution from history
  const singlePlayerHistory = [
    { question: 'Aarav Sharma score', answer: aaravAnswer },
  ];
  const followUpBalls = answerFromVerifiedFacts(
    'How many balls has he faced?',
    facts,
    singlePlayerHistory
  );
  assert.match(followUpBalls, /Aarav Sharma/);
  assert.match(followUpBalls, /27 ball\(s\)/);

  const followUpBoundaries = answerFromVerifiedFacts(
    'How many fours and sixes?',
    facts,
    singlePlayerHistory
  );
  assert.match(followUpBoundaries, /Aarav Sharma/);
  assert.match(followUpBoundaries, /4 four\(s\)/);
  assert.match(followUpBoundaries, /1 six\(es\)/);
});
