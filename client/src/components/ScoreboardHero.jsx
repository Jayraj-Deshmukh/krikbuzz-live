import React from 'react';
import { FastForward, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';

function ballBadgeClass(ball) {
  if (ball.isWicket) return 'bg-rose-500 text-white ring-rose-400';
  if (ball.runsOffBat === 6) return 'bg-sky-500 text-slate-950 ring-sky-300';
  if (ball.runsOffBat === 4) return 'bg-emerald-500 text-slate-950 ring-emerald-300';
  if (ball.extraType === 'wide' || ball.extraType === 'noball') {
    return 'bg-amber-500/20 text-amber-300 ring-amber-500/40';
  }
  if (ball.totalRuns === 0) return 'bg-slate-800 text-slate-400 ring-slate-700';
  return 'bg-slate-700 text-slate-100 ring-slate-600';
}

export function ScoreboardHero({ state, isAdmin, onAdminControl, adminBusy }) {
  if (!state) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="h-6 w-48 animate-pulse rounded bg-slate-800" />
        <div className="mt-4 h-12 w-36 animate-pulse rounded bg-slate-800" />
      </section>
    );
  }

  const { match, score, crease, currentOver, inningsSummary } = state;
  const statusStyles = {
    live: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40',
    paused: 'bg-amber-500/15 text-amber-300 ring-amber-500/40',
    innings_break: 'bg-sky-500/15 text-sky-300 ring-sky-500/40',
    completed: 'bg-slate-700/60 text-slate-200 ring-slate-500/40',
  };

  return (
    <section
      aria-label="Live Match Scoreboard"
      className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-[#0f172a] to-emerald-950/30 p-4 shadow-xl sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ring-1 ${
              statusStyles[match.status] || statusStyles.live
            }`}
          >
            {match.status === 'live' && (
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
            )}
            {match.status.replace('_', ' ')}
          </span>
          <span className="text-xs font-medium text-slate-400">
            Match ID: <code className="font-mono-num text-slate-300">{match.id}</code>
          </span>
          <span className="hidden text-xs text-slate-500 sm:inline">•</span>
          <span className="hidden text-xs text-slate-400 sm:inline">{match.venue}</span>
        </div>

        <span className="rounded-md bg-slate-800/80 px-2 py-0.5 text-[11px] font-mono-num text-slate-300 ring-1 ring-slate-700">
          seq #{match.lastSeq}
        </span>
      </div>

      <h1 className="mt-2 text-sm font-semibold text-slate-300 sm:text-base">{match.title}</h1>

      <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-lg font-bold text-white sm:text-xl">{score.battingTeam}</span>
            <span className="text-xs font-medium text-slate-400">
              Innings {score.innings} / 2
            </span>
          </div>

          <div className="mt-1 flex items-baseline gap-3" aria-live="polite" aria-atomic="true">
            <span className="font-mono-num text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              {score.runs}/{score.wickets}
            </span>
            <span className="font-mono-num text-lg font-semibold text-slate-300 sm:text-xl">
              ({score.overs} ov)
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 sm:text-sm">
            <span>
              CRR:{' '}
              <strong className="font-mono-num text-emerald-300">{score.runRate.toFixed(2)}</strong>
            </span>
            {score.targetRuns != null && (
              <>
                <span>
                  Target:{' '}
                  <strong className="font-mono-num text-white">{score.targetRuns}</strong>
                </span>
                {score.inningsCompleted ? (
                  <span>
                    RRR:{' '}
                    <strong className="text-slate-300">
                      {score.requiredRunRateLabel || 'Not applicable'}
                    </strong>
                  </span>
                ) : (
                  <>
                    <span>
                      Need{' '}
                      <strong className="font-mono-num text-amber-300">
                        {score.runsNeeded}
                      </strong>{' '}
                      off{' '}
                      <strong className="font-mono-num text-white">
                        {score.ballsRemaining}
                      </strong>{' '}
                      ball{score.ballsRemaining === 1 ? '' : 's'}
                    </span>
                    <span>
                      RRR:{' '}
                      <strong className="font-mono-num text-sky-300">
                        {score.requiredRunRate != null
                          ? score.requiredRunRate.toFixed(2)
                          : score.requiredRunRateLabel || 'Not applicable'}
                      </strong>
                    </span>
                  </>
                )}
              </>
            )}
            <span className="text-slate-400">
              Extras: <strong className="font-mono-num text-slate-200">{score.extras.total}</strong>
            </span>
          </div>

          {match.currentInnings === 2 && (
            <p className="mt-1.5 text-xs text-slate-400">
              1st Innings: {inningsSummary.first.battingTeam}{' '}
              <span className="font-mono-num text-slate-200">
                {inningsSummary.first.runs}/{inningsSummary.first.wickets} ({inningsSummary.first.overs})
              </span>
            </p>
          )}

          {match.resultSummary && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/30">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {match.resultSummary}
            </p>
          )}
        </div>

        {/* Crease & Current Bowler Mini Cards */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:min-w-[440px]">
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-2.5">
            <div className="flex items-center justify-between text-[11px] text-emerald-400">
              <span className="font-semibold uppercase tracking-wide">On Strike</span>
              <span>*</span>
            </div>
            <div className="mt-1 truncate text-sm font-semibold text-white">
              {crease.striker?.name || '—'}
            </div>
            <div className="font-mono-num text-xs text-slate-300">
              {crease.striker ? `${crease.striker.runs} (${crease.striker.balls}) • SR ${crease.striker.strikeRate}` : 'Waiting'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Non-Striker
            </div>
            <div className="mt-1 truncate text-sm font-semibold text-white">
              {crease.nonStriker?.name || '—'}
            </div>
            <div className="font-mono-num text-xs text-slate-300">
              {crease.nonStriker ? `${crease.nonStriker.runs} (${crease.nonStriker.balls}) • SR ${crease.nonStriker.strikeRate}` : 'Waiting'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-400">
              Bowler
            </div>
            <div className="mt-1 truncate text-sm font-semibold text-white">
              {crease.bowler?.name || '—'}
            </div>
            <div className="font-mono-num text-xs text-slate-300">
              {crease.bowler
                ? `${crease.bowler.wickets}/${crease.bowler.runsConceded} (${crease.bowler.overs}) • Eco ${crease.bowler.economy}`
                : 'Waiting'}
            </div>
          </div>
        </div>
      </div>

      {/* Current Over Strip + Admin Controls */}
      <div className="mt-5 flex flex-col gap-3 border-t border-slate-800/80 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            This Over ({currentOver?.overNo ?? 1}):
          </span>
          {currentOver?.balls?.length ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {currentOver.balls.map((b) => (
                <span
                  key={b.seq}
                  className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 font-mono-num text-xs font-bold ring-1 ${ballBadgeClass(b)}`}
                  title={b.commentary}
                >
                  {b.shortLabel}
                </span>
              ))}
            </div>
          ) : (
            <span className="text-xs text-slate-500">Waiting for first delivery…</span>
          )}
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Admin Match Controls">
            {match.status === 'live' || match.status === 'innings_break' ? (
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => onAdminControl('pause')}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/30 transition hover:bg-amber-500/25 disabled:opacity-50"
              >
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                Pause
              </button>
            ) : match.status === 'paused' ? (
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => onAdminControl('resume')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/30 transition hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Resume
              </button>
            ) : null}

            <button
              type="button"
              disabled={adminBusy || match.status === 'completed'}
              onClick={() => onAdminControl('step')}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-300 ring-1 ring-sky-500/30 transition hover:bg-sky-500/25 disabled:opacity-50"
            >
              <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
              Bowl Ball
            </button>

            <button
              type="button"
              disabled={adminBusy}
              onClick={() => {
                if (window.confirm('Reset the demo match, balls, and predictions?')) {
                  onAdminControl('reset');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30 transition hover:bg-rose-500/25 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
