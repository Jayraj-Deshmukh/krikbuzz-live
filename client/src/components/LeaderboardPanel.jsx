import React from 'react';
import { Trophy } from 'lucide-react';

export function LeaderboardPanel({ entries, currentUserId }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/70">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <h2 id="leaderboard-heading" className="flex items-center gap-2 text-sm font-bold text-white">
          <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          Leaderboard
        </h2>
        <span className="text-[11px] text-slate-400">Auto-scored</span>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby="leaderboard-heading"
        className="overflow-x-auto custom-scroll"
      >
        <table className="w-full min-w-[360px] border-separate border-spacing-0 text-left text-xs">
          <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-3 py-2.5 font-semibold">#</th>
              <th className="px-3 py-2.5 font-semibold">Fan</th>
              <th className="px-3 py-2.5 text-right font-semibold">W/T</th>
              <th className="px-3 py-2.5 text-right font-semibold">Acc</th>
              <th className="px-4 py-2.5 text-right font-semibold">Pts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {!entries.length ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No users ranked yet.
                </td>
              </tr>
            ) : (
              entries.map((entry) => {
                const isMe = currentUserId && Number(entry.userId) === Number(currentUserId);
                return (
                  <tr
                    key={entry.userId}
                    className={isMe ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'}
                  >
                    <td className="px-3 py-2.5 font-mono-num font-bold text-slate-300">
                      {entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : entry.rank}
                    </td>
                    <th scope="row" className="px-3 py-2.5 font-semibold text-white">
                      {entry.username}
                      {isMe && (
                        <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.5 text-[10px] text-emerald-300">
                          you
                        </span>
                      )}
                    </th>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">
                      {entry.wonPredictions}/{entry.wonPredictions + entry.lostPredictions}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-400">
                      {entry.accuracyPct != null ? `${entry.accuracyPct}%` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold text-emerald-300">
                      {entry.points}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
