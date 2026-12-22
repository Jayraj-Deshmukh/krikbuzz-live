import { generateGeminiText, isGeminiConfigured } from '../../config/gemini.js';
import { getPool } from '../../config/db.js';
import { getLeaderboard } from '../leaderboard/leaderboard.service.js';
import { getMatchState } from '../matches/match.service.js';

function formatBatterEntry(b) {
  return {
    name: b.name,
    runs: b.runs,
    balls: b.balls,
    fours: b.fours,
    sixes: b.sixes,
    strikeRate: b.strikeRate,
    isOut: Boolean(b.isOut),
    dismissal: b.dismissal,
    onStrike: Boolean(b.onStrike),
  };
}

function formatBowlerEntry(bw) {
  return {
    name: bw.name,
    overs: bw.overs,
    maidens: bw.maidens,
    runsConceded: bw.runsConceded,
    wickets: bw.wickets,
    economy: bw.economy,
  };
}

function buildInningsCard(summary) {
  if (!summary) return null;
  return {
    innings: summary.innings,
    battingTeam: summary.battingTeam,
    bowlingTeam: summary.bowlingTeam,
    runs: summary.runs,
    wickets: summary.wickets,
    overs: summary.overs,
    batters: (summary.batters || []).map(formatBatterEntry),
    bowlers: (summary.bowlers || []).map(formatBowlerEntry),
  };
}

export function buildVerifiedFactSheet(state, leaderboard = []) {
  const { match, score, crease, recentBalls, inningsSummary } = state;

  const firstCard = buildInningsCard(inningsSummary.first);
  const secondCard = buildInningsCard(inningsSummary.second);
  const activeInningsSummary =
    match.currentInnings === 2 && inningsSummary.second
      ? inningsSummary.second
      : inningsSummary.first;

  const topBatters = activeInningsSummary.batters
    .slice()
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls)
    .slice(0, 5)
    .map(formatBatterEntry);

  const topBowlers = activeInningsSummary.bowlers
    .slice()
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)
    .slice(0, 5)
    .map(formatBowlerEntry);

  const wicketsLog = recentBalls
    .filter((b) => b.isWicket)
    .map((b) => ({
      over: b.overLabel,
      dismissed: b.dismissedPlayerName || b.batterName,
      wicketType: b.wicketType,
      bowler: b.bowlerName,
      scoreAtFall: `${b.scoreRuns}/${b.scoreWickets}`,
    }));

  return {
    dataAsOfSeq: match.lastSeq,
    match: {
      id: match.id,
      title: match.title,
      venue: match.venue,
      status: match.status,
      oversLimit: match.oversLimit,
      currentInnings: match.currentInnings,
      battingTeam: score.battingTeam,
      bowlingTeam: score.bowlingTeam,
      winner: match.winner,
      resultSummary: match.resultSummary,
    },
    score: {
      runs: score.runs,
      wickets: score.wickets,
      overs: score.overs,
      legalBalls: score.legalBalls,
      runRate: score.runRate,
      targetRuns: score.targetRuns,
      runsNeeded: score.runsNeeded,
      runsShort: score.runsShort ?? 0,
      ballsRemaining: score.ballsRemaining,
      requiredRunRate: score.requiredRunRate,
      requiredRunRateLabel:
        score.requiredRunRateLabel ??
        (score.requiredRunRate != null ? String(score.requiredRunRate) : 'Not applicable'),
      inningsCompleted: Boolean(score.inningsCompleted),
      completionReason: score.completionReason || null,
      isAllOut: Boolean(score.isAllOut),
      isOversComplete: Boolean(score.isOversComplete),
      targetAchieved: Boolean(score.targetAchieved),
      isTie: Boolean(score.isTie),
      extras: score.extras,
    },
    crease: {
      striker: crease.striker
        ? {
            name: crease.striker.name,
            runs: crease.striker.runs,
            balls: crease.striker.balls,
            fours: crease.striker.fours ?? 0,
            sixes: crease.striker.sixes ?? 0,
            strikeRate: crease.striker.strikeRate,
          }
        : null,
      nonStriker: crease.nonStriker
        ? {
            name: crease.nonStriker.name,
            runs: crease.nonStriker.runs,
            balls: crease.nonStriker.balls,
            fours: crease.nonStriker.fours ?? 0,
            sixes: crease.nonStriker.sixes ?? 0,
            strikeRate: crease.nonStriker.strikeRate,
          }
        : null,
      bowler: crease.bowler
        ? {
            name: crease.bowler.name,
            overs: crease.bowler.overs,
            runsConceded: crease.bowler.runsConceded,
            wickets: crease.bowler.wickets,
            economy: crease.bowler.economy,
          }
        : null,
    },
    firstInningsTotal: {
      team: inningsSummary.first.battingTeam,
      runs: inningsSummary.first.runs,
      wickets: inningsSummary.first.wickets,
      overs: inningsSummary.first.overs,
    },
    inningsCards: {
      first: firstCard,
      second: secondCard,
    },
    topBatters,
    topBowlers,
    recentWickets: wicketsLog,
    lastFiveBalls: recentBalls.slice(0, 5).map((b) => ({
      seq: b.seq,
      over: b.overLabel,
      label: b.shortLabel,
      commentary: b.commentary,
    })),
    overTotals: activeInningsSummary.overSummaries.slice(-8),
    topLeaderboard: leaderboard.slice(0, 5).map((u) => ({
      rank: u.rank,
      username: u.username,
      points: u.points,
    })),
  };
}

function collectPlayerStatsFromFacts(facts) {
  const byName = new Map();

  const ensure = (name) => {
    const key = name.toLowerCase();
    if (!byName.has(key)) {
      byName.set(key, { name, batting: null, bowling: null });
    }
    return byName.get(key);
  };

  const cards = [facts.inningsCards?.first, facts.inningsCards?.second].filter(Boolean);
  for (const card of cards) {
    for (const b of card.batters || []) {
      const entry = ensure(b.name);
      entry.batting = {
        ...b,
        innings: card.innings,
        team: card.battingTeam,
      };
    }
    for (const bw of card.bowlers || []) {
      const entry = ensure(bw.name);
      entry.bowling = {
        ...bw,
        innings: card.innings,
        team: card.bowlingTeam,
      };
    }
  }

  return Array.from(byName.values());
}

function findMatchingPlayersInQuestion(question, facts) {
  const qNorm = String(question || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const qTokens = new Set(qNorm.split(' ').filter(Boolean));
  const players = collectPlayerStatsFromFacts(facts);

  // 1. Exact full-name match (strongest signal)
  const fullMatches = players.filter((p) => {
    const full = p.name.toLowerCase();
    return qNorm.includes(full);
  });
  if (fullMatches.length) return fullMatches;

  // 2. Unambiguous single name token match (min 4 chars so words like "rao" / "out" don't collide)
  const partialMatches = players.filter((p) => {
    const parts = p.name.toLowerCase().split(/\s+/);
    return parts.some((part) => part.length >= 4 && qTokens.has(part));
  });
  if (partialMatches.length === 1) return partialMatches;

  return [];
}

function formatPlayerAnswer(player, questionLower) {
  const asksBowlingOnly =
    /\b(bowl|bowling|bowled|wicket|wickets|econ|economy|figures|conceded)\b/.test(
      questionLower
    ) && !/\b(score|runs|bat|batting|strike rate|sr|four|six|dismiss|out)\b/.test(questionLower);

  const batText = player.batting
    ? `${player.name} (${player.batting.team}, Innings ${player.batting.innings}) scored ${player.batting.runs}${player.batting.isOut ? '' : '*'} off ${player.batting.balls} balls (${player.batting.fours}x4, ${player.batting.sixes}x6, SR ${player.batting.strikeRate}) — ${player.batting.dismissal}.`
    : null;

  const bowlText = player.bowling
    ? `${player.name} (${player.bowling.team}, Innings ${player.bowling.innings}) bowled ${player.bowling.overs} overs: ${player.bowling.wickets}/${player.bowling.runsConceded} (economy ${player.bowling.economy}${player.bowling.maidens ? `, ${player.bowling.maidens} maiden(s)` : ''}).`
    : null;

  if (asksBowlingOnly) {
    return bowlText || `${player.name} has not bowled yet in the recorded match data.`;
  }

  if (batText && bowlText) {
    return `${batText} Bowling: ${player.bowling.wickets}/${player.bowling.runsConceded} in ${player.bowling.overs} overs (economy ${player.bowling.economy}).`;
  }
  if (batText) return batText;
  if (bowlText) return bowlText;

  return `${player.name} has no batting or bowling stats recorded yet in this match.`;
}

function resolvePlayersFromHistory(history, facts) {
  if (!Array.isArray(history) || !history.length) return [];
  // Search newest turn backwards for any mentioned player(s)
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i];
    const combined = `${turn?.question || ''} ${turn?.answer || ''}`;
    const matched = findMatchingPlayersInQuestion(combined, facts);
    if (matched.length) return matched;
  }
  return [];
}

function isFollowUpStatQuestion(questionLower) {
  return (
    /\b(he|him|his|she|her|they|them|their|this batter|that batter|the batter|this player|that player)\b/.test(
      questionLower
    ) ||
    /^\s*(how many|what about|and)\s+(balls?|fours?|sixes?|runs?|boundaries|strike rate|sr|wickets?|overs?|economy)\b/.test(
      questionLower
    )
  );
}

function formatFocusedPlayerStat(player, questionLower) {
  if (/\b(fours?|sixes?|boundaries)\b/.test(questionLower) && player.batting) {
    return `${player.name} has hit ${player.batting.fours} four(s) and ${player.batting.sixes} six(es) (${player.batting.runs}${player.batting.isOut ? '' : '*'} off ${player.batting.balls} balls).`;
  }
  if (/\b(balls?|faced)\b/.test(questionLower) && player.batting) {
    return `${player.name} has faced ${player.batting.balls} ball(s) (${player.batting.runs}${player.batting.isOut ? '' : '*'} runs, SR ${player.batting.strikeRate}).`;
  }
  if (/\b(strike rate|sr)\b/.test(questionLower) && player.batting) {
    return `${player.name}'s strike rate is ${player.batting.strikeRate} (${player.batting.runs}${player.batting.isOut ? '' : '*'} off ${player.batting.balls} balls).`;
  }
  return formatPlayerAnswer(player, questionLower);
}

function formatChaseSummary(facts) {
  const s = facts.score;
  const m = facts.match;
  const rrrText =
    s.requiredRunRate != null && !s.inningsCompleted
      ? String(s.requiredRunRate)
      : 'Not applicable';

  if (s.targetRuns == null) {
    if (s.inningsCompleted) {
      const reason = s.isAllOut ? 'all out' : `${s.overs} overs completed`;
      return `Innings completed (${reason}). Required run rate: Not applicable.`;
    }
    return '';
  }

  if (s.inningsCompleted || s.ballsRemaining === 0 || s.targetAchieved) {
    if (s.targetAchieved) {
      return `Target ${s.targetRuns} achieved with ${s.ballsRemaining} ball${s.ballsRemaining === 1 ? '' : 's'} remaining. Required run rate: Not applicable.`;
    }
    if (s.isTie) {
      return `Innings completed; scores level at ${s.runs} (target ${s.targetRuns}). Match tied. Required run rate: Not applicable.`;
    }
    const reason = s.isAllOut ? 'all out' : `${s.overs} overs completed`;
    const shortVal =
      s.runsShort > 0 ? s.runsShort : Math.max(0, s.targetRuns - 1 - s.runs);
    return `Innings completed (${reason}). Target was ${s.targetRuns}; ${m.battingTeam} finished ${shortVal} run${shortVal === 1 ? '' : 's'} short of ${m.bowlingTeam}'s ${s.targetRuns - 1}. Required run rate: Not applicable.`;
  }

  return `Target is ${s.targetRuns}; need ${s.runsNeeded} off ${s.ballsRemaining} ball${s.ballsRemaining === 1 ? '' : 's'} (RRR ${rrrText}).`;
}

export function answerFromVerifiedFacts(question, facts, history = []) {
  const q = String(question || '').toLowerCase();

  // Explicit guard against off-match/historical/speculative questions
  const outOfScope =
    /\b(weather|temperature|rain forecast|world cup|ipl history|career|ranking|icc|salary|net worth|next match|tomorrow|who will win)\b/i;
  if (outOfScope.test(q)) {
    return 'That information is not available in the verified MySQL match data for this game.';
  }

  if (/\b(leaderboard|top fan|highest points|most points)\b/.test(q)) {
    if (!facts.topLeaderboard.length) {
      return 'No fan prediction scores are recorded in the database yet.';
    }
    const list = facts.topLeaderboard
      .map((u) => `#${u.rank} ${u.username} (${u.points} pts)`)
      .join(', ');
    return `Current verified leaderboard: ${list}.`;
  }

  // Player-specific lookup MUST run before generic "score"/"bowler"/"wicket" team rules
  let matchedPlayers = findMatchingPlayersInQuestion(question, facts);
  if (!matchedPlayers.length && isFollowUpStatQuestion(q)) {
    matchedPlayers = resolvePlayersFromHistory(history, facts);
    if (matchedPlayers.length) {
      return matchedPlayers.map((p) => formatFocusedPlayerStat(p, q)).join(' ');
    }
  }
  if (matchedPlayers.length === 1) {
    return formatFocusedPlayerStat(matchedPlayers[0], q);
  }
  if (matchedPlayers.length > 1) {
    return matchedPlayers.map((p) => formatFocusedPlayerStat(p, q)).join(' ');
  }

  if (/\b(top scorer|highest scorer|most runs|leading batter|best batter)\b/.test(q)) {
    const top = facts.topBatters[0];
    if (!top || facts.score.legalBalls === 0) {
      return 'No deliveries have been bowled yet, so there is no top scorer recorded.';
    }
    return `The current top scorer for ${facts.match.battingTeam} is ${top.name} with ${top.runs} runs off ${top.balls} balls (${top.fours}x4, ${top.sixes}x6, SR ${top.strikeRate}).`;
  }

  if (/\b(top bowler|most wickets|leading bowler|best bowler|wicket taker)\b/.test(q)) {
    const top = facts.topBowlers[0];
    if (!top) {
      return 'No bowling figures are recorded yet in this match.';
    }
    return `The leading bowler for ${facts.match.bowlingTeam} is ${top.name} with ${top.wickets} wicket(s) for ${top.runsConceded} runs in ${top.overs} overs (economy ${top.economy}).`;
  }

  if (/\b(last ball|latest ball|previous ball|just happened)\b/.test(q)) {
    const last = facts.lastFiveBalls[0];
    if (!last) {
      return 'No balls have been recorded yet in this match.';
    }
    return `Latest delivery (seq #${last.seq}, ${last.over}): ${last.commentary}`;
  }

  if (/\b(recent wickets|who got out|fall of wickets|wickets?)\b/.test(q)) {
    if (/\bwicket/.test(q) && !facts.recentWickets.length) {
      return `There are ${facts.score.wickets} wicket(s) recorded in the current innings (${facts.score.runs}/${facts.score.wickets} in ${facts.score.overs} overs).`;
    }
    if (facts.recentWickets.length) {
      const list = facts.recentWickets
        .slice(0, 4)
        .map((w) => `${w.dismissed} (${w.wicketType} b ${w.bowler} at ${w.scoreAtFall})`)
        .join('; ');
      return `Verified recent wickets: ${list}.`;
    }
  }

  if (/\b(run rate|crr|rrr|required)\b/.test(q)) {
    const chaseText = formatChaseSummary(facts);
    let msg = `${facts.match.battingTeam}'s current run rate is ${facts.score.runRate} (${facts.score.runs}/${facts.score.wickets} in ${facts.score.overs} overs).`;
    if (chaseText) {
      msg += ` ${chaseText}`;
    } else if (facts.score.targetRuns == null) {
      msg += ' Required run rate: Not applicable.';
    }
    return msg;
  }

  if (/\b(extra|wide|no ball|noball|bye|leg bye)\b/.test(q)) {
    const ex = facts.score.extras;
    return `Verified extras in the current innings: ${ex.total} total (wides: ${ex.wides}, no-balls: ${ex.noballs}, byes: ${ex.byes}, leg-byes: ${ex.legbyes}).`;
  }

  if (/\b(batting|striker|crease|bowler|bowling)\b/.test(q)) {
    const s = facts.crease.striker
      ? `${facts.crease.striker.name} (${facts.crease.striker.runs}* off ${facts.crease.striker.balls})`
      : 'not yet assigned';
    const ns = facts.crease.nonStriker
      ? `${facts.crease.nonStriker.name} (${facts.crease.nonStriker.runs}* off ${facts.crease.nonStriker.balls})`
      : 'none';
    const bw = facts.crease.bowler
      ? `${facts.crease.bowler.name} (${facts.crease.bowler.wickets}/${facts.crease.bowler.runsConceded} in ${facts.crease.bowler.overs})`
      : 'not yet assigned';
    return `At the crease: ${s} on strike, ${ns} at the non-striker end. Current bowler: ${bw}.`;
  }

  if (/\b(score|status|over|target|result|winner|who is winning)\b/.test(q)) {
    let base = `${facts.match.battingTeam} ${facts.score.inningsCompleted ? 'finished on' : 'are'} ${facts.score.runs}/${facts.score.wickets} in ${facts.score.overs} overs (CRR ${facts.score.runRate}) against ${facts.match.bowlingTeam}.`;
    const chaseText = formatChaseSummary(facts);
    if (chaseText) {
      base += ` ${chaseText}`;
    }
    if (facts.match.resultSummary) {
      base += ` Result: ${facts.match.resultSummary}.`;
    }
    return base;
  }

  return `Based on verified match data (seq #${facts.dataAsOfSeq}), ${facts.match.battingTeam} are ${facts.score.runs}/${facts.score.wickets} in ${facts.score.overs} overs (CRR ${facts.score.runRate}) vs ${facts.match.bowlingTeam}. I can answer questions about the live score, run rates, top batters/bowlers, wickets, extras, recent deliveries, or the prediction leaderboard.`;
}

export async function askTheMatch(
  { matchId, question, history = [] },
  {
    pool = getPool(),
    generateTextFn = generateGeminiText,
    isConfiguredFn = isGeminiConfigured,
  } = {}
) {
  const recentHistory = Array.isArray(history) ? history.slice(-6) : [];
  const [state, leaderboard] = await Promise.all([
    getMatchState(matchId, pool),
    getLeaderboard({ limit: 5 }, pool),
  ]);

  const facts = buildVerifiedFactSheet(state, leaderboard);
  let answer = null;
  let source = 'verified_sql_fallback';

  if (isConfiguredFn()) {
    try {
      const historyBlock = recentHistory.length
        ? [
            `RECENT_CONVERSATION_HISTORY (for resolving pronouns like "he"/"him"/"his" and follow-up questions ONLY; do NOT treat past answers as a source of stats — always verify numbers against VERIFIED_MYSQL_DATA):`,
            ...recentHistory.map((h, idx) => `Turn ${idx + 1} Q: ${h.question}\nTurn ${idx + 1} A: ${h.answer}`),
            ``,
          ].join('\n')
        : '';

      const prompt = [
        historyBlock,
        `Current Question: ${question}`,
        ``,
        `VERIFIED_MYSQL_DATA (single source of truth):`,
        JSON.stringify(facts, null, 2),
      ]
        .filter(Boolean)
        .join('\n');

      const aiAnswer = await generateTextFn({
        prompt,
        systemInstruction: [
          'You are "Krikbuzz Match Analyst", an assistant for a live cricket match.',
          'STRICT GROUNDING RULE: Answer ONLY using facts explicitly present inside VERIFIED_MYSQL_DATA.',
          'FOLLOW-UP CONTEXT: Use RECENT_CONVERSATION_HISTORY to resolve pronouns ("he", "him", "his", "that batter") and implicit follow-ups ("how many fours and sixes?"). If the previous answer mentioned two batters (e.g., striker and non-striker) and the follow-up could refer to either, report BOTH batters\' exact verified stats clearly instead of refusing.',
          'PLAYER QUESTIONS: When asked about a specific player (e.g., "Aarav Sharma score", "how many wickets did Zayd take"), search BOTH inningsCards.first and inningsCards.second (batters AND bowlers) and report that exact player\'s individual stats — NEVER substitute the team score.',
          'INNINGS COMPLETION & RRR RULE: When score.inningsCompleted is true or score.ballsRemaining is 0 or score.requiredRunRate is null, NEVER output "0" as the required run rate and NEVER say "need X off 0 balls". Always state "Required run rate: Not applicable" and report score.runsShort (or that the target was achieved / match tied) accurately.',
          'NEVER fabricate, extrapolate, or recall external cricket stats, player careers, weather, historical records, or future outcomes.',
          'If the question cannot be answered strictly from VERIFIED_MYSQL_DATA, reply: "That information is not available in the verified match data."',
          'Keep answers concise (1–3 sentences) and cite exact numbers from the data.',
        ].join(' '),
        temperature: 0.1,
        maxOutputTokens: 220,
      });

      if (aiAnswer) {
        answer = aiAnswer;
        source = 'gemini_grounded';
      }
    } catch {
      // Fall back to strictly grounded SQL answer
    }
  }

  if (!answer) {
    answer = answerFromVerifiedFacts(question, facts, recentHistory);
    source = 'verified_sql_fallback';
  }

  return {
    matchId,
    question,
    answer,
    source,
    grounded: true,
    dataAsOfSeq: facts.dataAsOfSeq,
    verifiedFacts: {
      score: `${facts.score.runs}/${facts.score.wickets} (${facts.score.overs})`,
      battingTeam: facts.match.battingTeam,
      bowlingTeam: facts.match.bowlingTeam,
      status: facts.match.status,
      dataAsOfSeq: facts.dataAsOfSeq,
    },
  };
}
