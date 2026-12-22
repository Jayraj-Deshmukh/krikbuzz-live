import React, { useState } from 'react';

export function ScorecardPanel({ state }) {
  const [selectedInnings, setSelectedInnings] = useState(1);

  if (!state) return null;
  const first = state.inningsSummary.first;
  const second = state.inningsSummary.second;
  const active = selectedInnings === 2 && second ? second : first;

  return (
    <div className="space-y-4">
      {second && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSelectedInnings(1)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 transition ${
              active.innings === 1
                ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40'
                : 'bg-slate-900 text-slate-300 ring-slate-700 hover:bg-slate-800'
            }`}
          >
            1st: {first.battingTeam} ({first.runs}/{first.wickets})
          </button>
          <button
            type="button"
            onClick={() => setSelectedInnings(2)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 transition ${
              active.innings === 2
                ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40'
                : 'bg-slate-900 text-slate-300 ring-slate-700 hover:bg-slate-800'
            }`}
          >
            2nd: {second.battingTeam} ({second.runs}/{second.wickets})
          </button>
        </div>
      )}

      {/* Batting Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
          <h2 id="batting-table-heading" className="text-sm font-bold text-white">
            {active.battingTeam} — Batting
          </h2>
          <span className="font-mono-num text-xs text-slate-300">
            {active.runs}/{active.wickets} ({active.overs} ov)
          </span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="batting-table-heading"
          className="overflow-x-auto custom-scroll"
        >
          <table className="w-full min-w-[460px] border-separate border-spacing-0 text-left text-xs">
            <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="sticky left-0 z-10 bg-slate-950 px-4 py-2.5 font-semibold">Batter</th>
                <th className="px-3 py-2.5 text-right font-semibold">R</th>
                <th className="px-3 py-2.5 text-right font-semibold">B</th>
                <th className="px-3 py-2.5 text-right font-semibold">4s</th>
                <th className="px-3 py-2.5 text-right font-semibold">6s</th>
                <th className="px-4 py-2.5 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {active.batters.map((b) => (
                <tr key={b.playerId} className="hover:bg-slate-800/40">
                  <th
                    scope="row"
                    className="sticky left-0 bg-slate-900 px-4 py-2.5 font-medium text-white"
                  >
                    <div>
                      <span>{b.name}</span>
                      {b.onStrike && <span className="ml-1 text-emerald-400">*</span>}
                    </div>
                    <div className="text-[11px] font-normal text-slate-400">{b.dismissal}</div>
                  </th>
                  <td className="px-3 py-2.5 text-right font-mono-num font-bold text-white">{b.runs}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">{b.balls}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">{b.fours}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">{b.sixes}</td>
                  <td className="px-4 py-2.5 text-right font-mono-num text-slate-300">{b.strikeRate.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-800 px-4 py-2 text-[11px] text-slate-400">
          Extras: <strong className="font-mono-num text-slate-200">{active.extras.total}</strong> (w {active.extras.wides}, nb {active.extras.noballs}, b {active.extras.byes}, lb {active.extras.legbyes})
        </div>
      </div>

      {/* Bowling Table */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70">
        <div className="border-b border-slate-800 px-4 py-2.5">
          <h2 id="bowling-table-heading" className="text-sm font-bold text-white">
            {active.bowlingTeam} — Bowling
          </h2>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="bowling-table-heading"
          className="overflow-x-auto custom-scroll"
        >
          <table className="w-full min-w-[420px] border-separate border-spacing-0 text-left text-xs">
            <thead className="bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="sticky left-0 z-10 bg-slate-950 px-4 py-2.5 font-semibold">Bowler</th>
                <th className="px-3 py-2.5 text-right font-semibold">O</th>
                <th className="px-3 py-2.5 text-right font-semibold">M</th>
                <th className="px-3 py-2.5 text-right font-semibold">R</th>
                <th className="px-3 py-2.5 text-right font-semibold">W</th>
                <th className="px-4 py-2.5 text-right font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {active.bowlers.length ? (
                active.bowlers.map((bw) => (
                  <tr key={bw.playerId} className="hover:bg-slate-800/40">
                    <th
                      scope="row"
                      className="sticky left-0 bg-slate-900 px-4 py-2.5 font-medium text-white"
                    >
                      {bw.name}
                    </th>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">{bw.overs}</td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">{bw.maidens}</td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-slate-300">{bw.runsConceded}</td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-bold text-emerald-300">{bw.wickets}</td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-slate-300">{bw.economy.toFixed(2)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    No overs bowled yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
