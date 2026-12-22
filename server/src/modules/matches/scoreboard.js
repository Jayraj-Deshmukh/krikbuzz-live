export function formatOvers(legalBalls) {
  const safe = Math.max(0, Number(legalBalls) || 0);
  const completed = Math.floor(safe / 6);
  const rem = safe % 6;
  return `${completed}.${rem}`;
}

export function round2(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function computeRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return round2((runs * 6) / legalBalls);
}

export function getShortBallLabel(ball) {
  if (ball.is_wicket) return 'W';
  if (ball.extra_type === 'wide') {
    return ball.extras > 1 ? `${ball.extras}Wd` : 'Wd';
  }
  if (ball.extra_type === 'noball') {
    return ball.runs_off_bat > 0 ? `${ball.runs_off_bat}Nb` : 'Nb';
  }
  if (ball.extra_type === 'bye') return `${ball.extras}B`;
  if (ball.extra_type === 'legbye') return `${ball.extras}Lb`;
  return String(ball.runs_off_bat ?? 0);
}

export function serializeBall(row, playerMap = new Map()) {
  const batter = playerMap.get(row.batter_id);
  const nonStriker = row.non_striker_id ? playerMap.get(row.non_striker_id) : null;
  const bowler = playerMap.get(row.bowler_id);
  const dismissed = row.dismissed_player_id ? playerMap.get(row.dismissed_player_id) : null;

  return {
    id: Number(row.id),
    matchId: row.match_id,
    seq: Number(row.seq),
    innings: Number(row.innings),
    overNo: Number(row.over_no),
    ballInOver: Number(row.ball_in_over),
    legalBallNo: Number(row.legal_ball_no),
    overLabel: `${row.over_no - 1}.${row.legal_ball_no}`,
    isLegal: Boolean(row.is_legal),
    batterId: Number(row.batter_id),
    batterName: row.batter_name || batter?.name || `Player #${row.batter_id}`,
    nonStrikerId: row.non_striker_id ? Number(row.non_striker_id) : null,
    nonStrikerName: row.non_striker_name || nonStriker?.name || null,
    bowlerId: Number(row.bowler_id),
    bowlerName: row.bowler_name || bowler?.name || `Bowler #${row.bowler_id}`,
    runsOffBat: Number(row.runs_off_bat),
    extras: Number(row.extras),
    extraType: row.extra_type,
    totalRuns: Number(row.total_runs),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type || null,
    dismissedPlayerId: row.dismissed_player_id ? Number(row.dismissed_player_id) : null,
    dismissedPlayerName: row.dismissed_player_name || dismissed?.name || null,
    scoreRuns: Number(row.score_runs),
    scoreWickets: Number(row.score_wickets),
    legalBallsInInnings: Number(row.legal_balls_in_innings),
    shortLabel: getShortBallLabel(row),
    commentary: row.commentary,
    aiCommentary: row.ai_commentary || null,
    aiStatus: row.ai_status || 'skipped',
    createdAt: row.created_at,
  };
}

export function getTeamOrder(players, teamName) {
  const battingOrder = players
    .filter((p) => p.team_name === teamName)
    .sort((a, b) => a.batting_order - b.batting_order);

  const bowlers = players
    .filter((p) => p.team_name === teamName && Number(p.bowling_order) > 0)
    .sort((a, b) => a.bowling_order - b.bowling_order);

  return {
    battingOrder,
    bowlers: bowlers.length > 0 ? bowlers : battingOrder.slice().reverse(),
  };
}

export function computeInningsState({
  innings,
  battingTeam,
  bowlingTeam,
  oversLimit,
  players,
  balls,
}) {
  const playerMap = new Map(players.map((p) => [Number(p.id), p]));
  const { battingOrder } = getTeamOrder(players, battingTeam);
  const { bowlers } = getTeamOrder(players, bowlingTeam);

  const inningsBalls = balls
    .filter((b) => Number(b.innings) === Number(innings))
    .sort((a, b) => Number(a.seq) - Number(b.seq));

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 };

  const batterStats = new Map();
  const bowlerStats = new Map();
  const overMap = new Map();
  const dismissedIds = new Set();

  const ensureBatter = (playerId) => {
    const pid = Number(playerId);
    if (!batterStats.has(pid)) {
      const p = playerMap.get(pid);
      batterStats.set(pid, {
        playerId: pid,
        name: p?.name || `Player #${pid}`,
        battingOrder: p?.batting_order ?? 99,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissal: 'not out',
      });
    }
    return batterStats.get(pid);
  };

  const ensureBowler = (playerId) => {
    const pid = Number(playerId);
    if (!bowlerStats.has(pid)) {
      const p = playerMap.get(pid);
      bowlerStats.set(pid, {
        playerId: pid,
        name: p?.name || `Bowler #${pid}`,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        maidens: 0,
        _runsByOver: new Map(),
      });
    }
    return bowlerStats.get(pid);
  };

  // Track active crease state deterministically from history
  let strikerId = battingOrder[0]?.id ?? null;
  let nonStrikerId = battingOrder[1]?.id ?? null;
  let nextBatterIndex = 2;
  let lastBowlerId = null;

  for (const ball of inningsBalls) {
    const bRuns = Number(ball.runs_off_bat);
    const bExtras = Number(ball.extras);
    const bTotal = Number(ball.total_runs);
    const isLegal = Boolean(ball.is_legal);
    const isWicket = Boolean(ball.is_wicket);
    const overNo = Number(ball.over_no);

    runs += bTotal;
    if (isLegal) legalBalls += 1;
    if (isWicket) wickets += 1;

    extras.total += bExtras;
    if (ball.extra_type === 'wide') extras.wides += bExtras;
    if (ball.extra_type === 'noball') extras.noballs += bExtras;
    if (ball.extra_type === 'bye') extras.byes += bExtras;
    if (ball.extra_type === 'legbye') extras.legbyes += bExtras;

    // Batter stats
    const bat = ensureBatter(ball.batter_id);
    if (ball.non_striker_id) ensureBatter(ball.non_striker_id);

    if (ball.extra_type !== 'wide') {
      bat.balls += 1;
    }
    if (ball.extra_type === 'none' || ball.extra_type === 'noball') {
      bat.runs += bRuns;
      if (bRuns === 4) bat.fours += 1;
      if (bRuns === 6) bat.sixes += 1;
    }

    // Bowler stats
    const bowl = ensureBowler(ball.bowler_id);
    lastBowlerId = Number(ball.bowler_id);
    if (isLegal) bowl.legalBalls += 1;
    if (ball.extra_type === 'wide') bowl.wides += bExtras;
    if (ball.extra_type === 'noball') bowl.noBalls += bExtras;

    const bowlerCharged =
      ball.extra_type === 'bye' || ball.extra_type === 'legbye' ? 0 : bTotal;
    bowl.runsConceded += bowlerCharged;
    bowl._runsByOver.set(overNo, (bowl._runsByOver.get(overNo) || 0) + bowlerCharged);

    if (isWicket && ball.wicket_type !== 'run_out') {
      bowl.wickets += 1;
    }

    // Over summary
    if (!overMap.has(overNo)) {
      overMap.set(overNo, {
        innings: Number(innings),
        overNo,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        balls: [],
      });
    }
    const overEntry = overMap.get(overNo);
    overEntry.runs += bTotal;
    if (isWicket) overEntry.wickets += 1;
    if (isLegal) overEntry.legalBalls += 1;
    overEntry.completed = overEntry.legalBalls >= 6;
    overEntry.balls.push(serializeBall(ball, playerMap));

    // Sync crease state from persisted delivery
    strikerId = Number(ball.batter_id);
    if (ball.non_striker_id) nonStrikerId = Number(ball.non_striker_id);

    // Handle wicket replacement
    if (isWicket) {
      const dismissedId = Number(ball.dismissed_player_id || ball.batter_id);
      const dismissedStat = ensureBatter(dismissedId);
      dismissedStat.isOut = true;
      dismissedStat.dismissal =
        ball.wicket_type === 'run_out'
          ? 'run out'
          : `${ball.wicket_type || 'out'} b ${bowl.name}`;
      dismissedIds.add(dismissedId);

      while (
        nextBatterIndex < battingOrder.length &&
        (dismissedIds.has(Number(battingOrder[nextBatterIndex].id)) ||
          Number(battingOrder[nextBatterIndex].id) === strikerId ||
          Number(battingOrder[nextBatterIndex].id) === nonStrikerId)
      ) {
        nextBatterIndex += 1;
      }

      const incoming = battingOrder[nextBatterIndex]?.id ?? null;
      if (incoming !== null) {
        nextBatterIndex += 1;
        if (dismissedId === strikerId) {
          strikerId = Number(incoming);
        } else if (dismissedId === nonStrikerId) {
          nonStrikerId = Number(incoming);
        }
        ensureBatter(incoming);
      }
    }

    // Strike rotation on odd running runs
    const runningRuns =
      ball.extra_type === 'bye' || ball.extra_type === 'legbye'
        ? bExtras
        : ball.extra_type === 'wide'
          ? Math.max(0, bExtras - 1)
          : bRuns;

    if (runningRuns % 2 === 1 && nonStrikerId) {
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
    }

    // End of over strike swap
    if (isLegal && Number(ball.legal_ball_no) === 6 && nonStrikerId) {
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
    }
  }

  // Ensure opening batters appear even at 0/0
  if (strikerId) ensureBatter(strikerId);
  if (nonStrikerId) ensureBatter(nonStrikerId);

  const completedOvers = Math.floor(legalBalls / 6);
  const currentOverNo = completedOvers + 1;
  const maxStartedOver = inningsBalls.length
    ? Math.max(...inningsBalls.map((b) => Number(b.over_no)))
    : 0;
  const currentOverBallsCount = inningsBalls.filter(
    (b) => Number(b.over_no) === currentOverNo
  ).length;

  // Choose current bowler deterministically
  let currentBowlerId = null;
  if (currentOverBallsCount > 0 && lastBowlerId) {
    currentBowlerId = lastBowlerId;
  } else if (bowlers.length > 0) {
    const idx = completedOvers % bowlers.length;
    currentBowlerId = Number(bowlers[idx].id);
    if (
      bowlers.length > 1 &&
      lastBowlerId &&
      currentBowlerId === lastBowlerId
    ) {
      currentBowlerId = Number(bowlers[(idx + 1) % bowlers.length].id);
    }
  }

  // Format batters & bowlers arrays
  const battersList = Array.from(batterStats.values())
    .sort((a, b) => a.battingOrder - b.battingOrder)
    .map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? round2((b.runs * 100) / b.balls) : 0,
      onStrike: !b.isOut && b.playerId === strikerId,
      atCrease: !b.isOut && (b.playerId === strikerId || b.playerId === nonStrikerId),
    }));

  const bowlersList = Array.from(bowlerStats.values()).map((bw) => {
    let maidens = 0;
    for (const [ovNo, ovRuns] of bw._runsByOver.entries()) {
      const ov = overMap.get(ovNo);
      if (ov?.completed && ovRuns === 0) maidens += 1;
    }
    return {
      playerId: bw.playerId,
      name: bw.name,
      legalBalls: bw.legalBalls,
      overs: formatOvers(bw.legalBalls),
      maidens,
      runsConceded: bw.runsConceded,
      wickets: bw.wickets,
      wides: bw.wides,
      noBalls: bw.noBalls,
      economy: computeRunRate(bw.runsConceded, bw.legalBalls),
    };
  });

  const overs = Array.from(overMap.values()).sort((a, b) => a.overNo - b.overNo);
  const maxLegalBalls = oversLimit * 6;
  const isAllOut = wickets >= Math.max(1, battingOrder.length - 1);
  const isOversComplete = legalBalls >= maxLegalBalls;
  const isCompleted = isAllOut || isOversComplete;

  return {
    innings: Number(innings),
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: computeRunRate(runs, legalBalls),
    extras,
    completedOvers,
    currentOverNo,
    maxStartedOver,
    currentOverBallsCount,
    isAllOut,
    isOversComplete,
    isCompleted,
    strikerId,
    nonStrikerId,
    currentBowlerId,
    batters: battersList,
    bowlers: bowlersList,
    overSummaries: overs,
    serializedBalls: inningsBalls.map((b) => serializeBall(b, playerMap)),
  };
}

export function buildMatchScoreboard(match, players, balls) {
  const firstBattingTeam = match.team_a;
  const firstBowlingTeam = match.team_b;

  const firstInnings = computeInningsState({
    innings: 1,
    battingTeam: firstBattingTeam,
    bowlingTeam: firstBowlingTeam,
    oversLimit: Number(match.overs_limit),
    players,
    balls,
  });

  const hasSecondInnings =
    Number(match.current_innings) >= 2 ||
    balls.some((b) => Number(b.innings) === 2);

  const secondInnings = hasSecondInnings
    ? computeInningsState({
        innings: 2,
        battingTeam: firstBowlingTeam,
        bowlingTeam: firstBattingTeam,
        oversLimit: Number(match.overs_limit),
        players,
        balls,
      })
    : null;

  const activeInnings =
    Number(match.current_innings) === 2 && secondInnings
      ? secondInnings
      : firstInnings;

  const maxBalls = Number(match.overs_limit) * 6;
  const ballsRemaining = Math.max(0, maxBalls - activeInnings.legalBalls);
  const targetRuns =
    match.target_runs != null
      ? Number(match.target_runs)
      : Number(match.current_innings) === 2
        ? firstInnings.runs + 1
        : null;

  const isSecondInnings = Number(activeInnings.innings) === 2 && targetRuns != null;
  const targetAchieved = isSecondInnings && activeInnings.runs >= targetRuns;
  const inningsCompleted = Boolean(
    activeInnings.isOversComplete ||
      activeInnings.isAllOut ||
      targetAchieved ||
      match.status === 'completed' ||
      (Number(activeInnings.innings) === 1 && match.status === 'innings_break')
  );
  const isTie = isSecondInnings && inningsCompleted && !targetAchieved && activeInnings.runs === targetRuns - 1;
  const runsShort =
    isSecondInnings && inningsCompleted && !targetAchieved && activeInnings.runs < targetRuns - 1
      ? targetRuns - 1 - activeInnings.runs
      : 0;
  const runsNeeded =
    isSecondInnings && !inningsCompleted
      ? Math.max(0, targetRuns - activeInnings.runs)
      : targetAchieved
        ? 0
        : null;
  const requiredRunRate =
    isSecondInnings && !inningsCompleted && ballsRemaining > 0 && runsNeeded != null
      ? round2((runsNeeded * 6) / ballsRemaining)
      : null;
  const requiredRunRateLabel =
    requiredRunRate != null ? requiredRunRate.toFixed(2) : 'Not applicable';
  const completionReason = activeInnings.isAllOut
    ? 'all_out'
    : activeInnings.isOversComplete
      ? 'overs_complete'
      : targetAchieved
        ? 'target_achieved'
        : inningsCompleted
          ? 'completed'
          : null;

  let effectiveStatus = match.status;
  let effectiveWinner = match.winner || null;
  let effectiveResultSummary = match.result_summary || null;

  if (isSecondInnings && inningsCompleted) {
    effectiveStatus = 'completed';
    if (!effectiveResultSummary) {
      if (targetAchieved) {
        const battingSquadCount = players.filter((p) => p.team_name === activeInnings.battingTeam).length;
        const wicketsLeft = Math.max(1, battingSquadCount - 1 - activeInnings.wickets);
        effectiveWinner = activeInnings.battingTeam;
        effectiveResultSummary = `${activeInnings.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft > 1 ? 's' : ''}`;
      } else if (isTie) {
        effectiveWinner = 'Tie';
        effectiveResultSummary = 'Match tied!';
      } else if (runsShort > 0) {
        effectiveWinner = activeInnings.bowlingTeam;
        effectiveResultSummary = `${activeInnings.bowlingTeam} won by ${runsShort} run${runsShort > 1 ? 's' : ''}`;
      }
    }
  } else if (Number(activeInnings.innings) === 1 && inningsCompleted && !hasSecondInnings) {
    effectiveStatus = 'innings_break';
  }

  const playerMap = new Map(players.map((p) => [Number(p.id), p]));
  const currentStriker =
    activeInnings.batters.find((b) => b.playerId === activeInnings.strikerId) || null;
  const currentNonStriker =
    activeInnings.batters.find((b) => b.playerId === activeInnings.nonStrikerId) || null;
  const currentBowler =
    activeInnings.bowlers.find((b) => b.playerId === activeInnings.currentBowlerId) ||
    (activeInnings.currentBowlerId
      ? {
          playerId: activeInnings.currentBowlerId,
          name:
            playerMap.get(activeInnings.currentBowlerId)?.name ||
            `Bowler #${activeInnings.currentBowlerId}`,
          legalBalls: 0,
          overs: '0.0',
          maidens: 0,
          runsConceded: 0,
          wickets: 0,
          wides: 0,
          noBalls: 0,
          economy: 0,
        }
      : null);

  const currentOverSummary = activeInnings.overSummaries.find(
    (o) => o.overNo === activeInnings.currentOverNo
  ) || {
    innings: activeInnings.innings,
    overNo: activeInnings.currentOverNo,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    completed: false,
    balls: [],
  };

  const allRecentBalls = balls
    .slice()
    .sort((a, b) => Number(b.seq) - Number(a.seq))
    .slice(0, 24)
    .map((b) => serializeBall(b, playerMap));

  // Prediction locking: an over in the current innings is locked as soon as any ball is bowled in it
  const nextPredictableOver = activeInnings.maxStartedOver + 1;

  return {
    match: {
      id: match.id,
      title: match.title,
      venue: match.venue,
      teamA: match.team_a,
      teamAShort: match.team_a_short,
      teamB: match.team_b,
      teamBShort: match.team_b_short,
      oversLimit: Number(match.overs_limit),
      status: effectiveStatus,
      currentInnings: Number(match.current_innings),
      battingTeam: match.batting_team,
      bowlingTeam: match.bowling_team,
      targetRuns,
      lastSeq: Number(match.last_seq),
      winner: effectiveWinner,
      resultSummary: effectiveResultSummary,
      updatedAt: match.updated_at,
    },
    score: {
      innings: activeInnings.innings,
      battingTeam: activeInnings.battingTeam,
      bowlingTeam: activeInnings.bowlingTeam,
      runs: activeInnings.runs,
      wickets: activeInnings.wickets,
      overs: activeInnings.overs,
      legalBalls: activeInnings.legalBalls,
      runRate: activeInnings.runRate,
      targetRuns,
      runsNeeded,
      runsShort,
      ballsRemaining,
      requiredRunRate,
      requiredRunRateLabel,
      inningsCompleted,
      completionReason,
      isAllOut: activeInnings.isAllOut,
      isOversComplete: activeInnings.isOversComplete,
      targetAchieved,
      isTie,
      extras: activeInnings.extras,
    },
    crease: {
      striker: currentStriker,
      nonStriker: currentNonStriker,
      bowler: currentBowler,
    },
    currentOver: currentOverSummary,
    recentBalls: allRecentBalls,
    predictionWindow: {
      innings: activeInnings.innings,
      maxStartedOver: activeInnings.maxStartedOver,
      nextOpenOver:
        nextPredictableOver <= Number(match.overs_limit) ? nextPredictableOver : null,
      oversLimit: Number(match.overs_limit),
      openOvers:
        match.status === 'live' || match.status === 'paused'
          ? Array.from(
              { length: Math.max(0, Number(match.overs_limit) - activeInnings.maxStartedOver) },
              (_, i) => activeInnings.maxStartedOver + 1 + i
            )
          : [],
    },
    inningsSummary: {
      first: {
        innings: 1,
        battingTeam: firstInnings.battingTeam,
        bowlingTeam: firstInnings.bowlingTeam,
        runs: firstInnings.runs,
        wickets: firstInnings.wickets,
        overs: firstInnings.overs,
        legalBalls: firstInnings.legalBalls,
        runRate: firstInnings.runRate,
        isAllOut: firstInnings.isAllOut,
        isOversComplete: firstInnings.isOversComplete,
        inningsCompleted: firstInnings.isCompleted,
        extras: firstInnings.extras,
        batters: firstInnings.batters,
        bowlers: firstInnings.bowlers,
        overSummaries: firstInnings.overSummaries.map(({ balls: _b, ...rest }) => rest),
      },
      second: secondInnings
        ? {
            innings: 2,
            battingTeam: secondInnings.battingTeam,
            bowlingTeam: secondInnings.bowlingTeam,
            runs: secondInnings.runs,
            wickets: secondInnings.wickets,
            overs: secondInnings.overs,
            legalBalls: secondInnings.legalBalls,
            runRate: secondInnings.runRate,
            isAllOut: secondInnings.isAllOut,
            isOversComplete: secondInnings.isOversComplete,
            inningsCompleted: Boolean(
              secondInnings.isCompleted ||
                (targetRuns != null && secondInnings.runs >= targetRuns) ||
                effectiveStatus === 'completed'
            ),
            extras: secondInnings.extras,
            batters: secondInnings.batters,
            bowlers: secondInnings.bowlers,
            overSummaries: secondInnings.overSummaries.map(({ balls: _b, ...rest }) => rest),
          }
        : null,
    },
  };
}
