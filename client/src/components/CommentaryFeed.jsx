import React from 'react';
import { Sparkles } from 'lucide-react';

function badgeColors(ball) {
  if (ball.isWicket) return 'bg-rose-500 text-white';
  if (ball.runsOffBat === 6) return 'bg-sky-500 text-slate-950';
  if (ball.runsOffBat === 4) return 'bg-emerald-500 text-slate-950';
  if (ball.extraType === 'wide' || ball.extraType === 'noball') {
    return 'bg-amber-500 text-slate-950';
  }
  return 'bg-slate-800 text-slate-200';
}

export function CommentaryFeed({ balls }) {
  return (
    <div className="space-y-2.5">
      {!balls.length ? (
        <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
          No deliveries yet. The simulator bowls automatically every few seconds once live.
        </div>
      ) : (
        balls.map((ball) => (
          <article
            key={`${ball.matchId}-${ball.seq}`}
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 transition hover:border-slate-700"
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 pt-0.5">
                <span
                  className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 font-mono-num text-xs font-extrabold ${badgeColors(ball)}`}
                >
                  {ball.shortLabel}
                </span>
                <span className="font-mono-num text-[11px] font-semibold text-slate-400">
                  {ball.overLabel}
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <p className="text-xs font-semibold text-slate-300">
                    {ball.bowlerName} <span className="text-slate-500">to</span> {ball.batterName}
                  </p>
                  <span className="font-mono-num text-[11px] text-slate-500">
                    #{ball.seq} • {ball.scoreRuns}/{ball.scoreWickets}
                  </span>
                </div>

                <p className="mt-1 text-sm leading-relaxed text-slate-100">{ball.commentary}</p>

                {ball.aiCommentary ? (
                  <div className="mt-2 flex items-start gap-2 rounded-lg bg-sky-500/10 px-3 py-2 text-xs leading-relaxed text-sky-200 ring-1 ring-sky-500/25">
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
                    <span>
                      <strong className="mr-1 font-semibold text-sky-300">AI Insight:</strong>
                      {ball.aiCommentary}
                    </span>
                  </div>
                ) : ball.aiStatus === 'pending' ? (
                  <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-sky-400/80">
                    <Sparkles className="h-3 w-3 animate-pulse" aria-hidden="true" />
                    Generating AI commentary… (score already live)
                  </p>
                ) : null}
              </div>
            </div>
          </article>
        ))
      )}
    </div>
  );
}
