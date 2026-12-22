import React, { useEffect, useState } from 'react';
import { CheckCircle2, Lock, Target, XCircle } from 'lucide-react';
import { apiRequest } from '../api/client.js';

const RUNS_BANDS = [
  { value: '0-5', label: '0–5 runs', pts: '+30 pts' },
  { value: '6-10', label: '6–10 runs', pts: '+30 pts' },
  { value: '11-15', label: '11–15 runs', pts: '+30 pts' },
  { value: '16+', label: '16+ runs', pts: '+30 pts' },
];

const WICKET_OPTIONS = [
  { value: 'yes', label: 'Yes — Wicket falls', pts: '+35 pts' },
  { value: 'no', label: 'No — Safe over', pts: '+15 pts' },
];

export function PredictionsPanel({ matchId, state, user, onOpenAuth, refreshSignal }) {
  const openOvers = state?.predictionWindow?.openOvers || [];
  const nextOpenOver = state?.predictionWindow?.nextOpenOver || null;
  const currentInnings = state?.predictionWindow?.innings || 1;

  const [selectedOver, setSelectedOver] = useState(nextOpenOver || 1);
  const [runsBand, setRunsBand] = useState('6-10');
  const [wicketPick, setWicketPick] = useState('no');
  const [myPredictions, setMyPredictions] = useState([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (nextOpenOver && (!selectedOver || selectedOver < nextOpenOver)) {
      setSelectedOver(nextOpenOver);
    }
  }, [nextOpenOver, selectedOver]);

  useEffect(() => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    apiRequest(`/api/matches/${matchId}/predictions/me`)
      .then((res) => setMyPredictions(res.predictions || []))
      .catch(() => {});
  }, [matchId, user, refreshSignal]);

  async function submitPrediction(predictionType, predictedValue) {
    if (!user) {
      onOpenAuth('login');
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const data = await apiRequest(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        body: {
          innings: currentInnings,
          overNo: Number(selectedOver),
          predictionType,
          predictedValue,
        },
      });
      setMyPredictions((prev) => [data.prediction, ...prev]);
      setFeedback({
        type: 'success',
        text: `Locked in for Over ${selectedOver} (Innings ${currentInnings})!`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <Target className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            Over Predictions
          </h2>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
            <Lock className="h-3 w-3 text-amber-400" aria-hidden="true" />
            Locks on ball 1 of over
          </span>
        </div>

        {!openOvers.length ? (
          <p className="mt-3 text-xs text-slate-400">
            All overs in this match are locked or the match has completed.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            <div>
              <label htmlFor="pred-over-select" className="block text-xs font-medium text-slate-400">
                Target Over (Innings {currentInnings})
              </label>
              <select
                id="pred-over-select"
                value={selectedOver}
                onChange={(e) => setSelectedOver(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-emerald-500"
              >
                {openOvers.map((ov) => (
                  <option key={ov} value={ov}>
                    Over {ov} (open)
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Total Runs in Over</span>
                <span className="text-[11px] text-emerald-400">+30 pts</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {RUNS_BANDS.map((band) => (
                  <button
                    key={band.value}
                    type="button"
                    onClick={() => setRunsBand(band.value)}
                    className={`rounded-lg px-2 py-2 text-xs font-semibold ring-1 transition ${
                      runsBand === band.value
                        ? 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/50'
                        : 'bg-slate-900 text-slate-300 ring-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    {band.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => submitPrediction('over_runs_band', runsBand)}
                className="mt-2.5 w-full rounded-lg bg-emerald-500 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {user ? `Predict ${runsBand} runs` : 'Log in to predict'}
              </button>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">Wicket in Over?</span>
                <span className="text-[11px] text-sky-400">+35 / +15 pts</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                {WICKET_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setWicketPick(opt.value)}
                    className={`rounded-lg px-2 py-2 text-xs font-semibold ring-1 transition ${
                      wicketPick === opt.value
                        ? 'bg-sky-500/20 text-sky-300 ring-sky-500/50'
                        : 'bg-slate-900 text-slate-300 ring-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    <div>{opt.value === 'yes' ? 'Yes' : 'No'}</div>
                    <div className="text-[10px] font-normal opacity-80">{opt.pts}</div>
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => submitPrediction('over_wicket', wicketPick)}
                className="mt-2.5 w-full rounded-lg bg-sky-500 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
              >
                {user ? `Predict Wicket: ${wicketPick.toUpperCase()}` : 'Log in to predict'}
              </button>
            </div>
          </div>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-3 rounded-lg px-3 py-2 text-xs font-medium ring-1 ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30'
                : 'bg-rose-500/10 text-rose-300 ring-rose-500/30'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {user && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Your Predictions ({myPredictions.length})
          </h3>
          <div className="mt-2.5 space-y-2 max-h-60 overflow-y-auto custom-scroll">
            {!myPredictions.length ? (
              <p className="text-xs text-slate-500">No predictions placed yet for this match.</p>
            ) : (
              myPredictions.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-white">
                      Inn {p.innings} • Ov {p.overNo}
                    </span>
                    <span className="ml-2 text-slate-400">
                      {p.predictionType === 'over_runs_band' ? 'Runs' : 'Wicket'}:{' '}
                      <strong className="text-slate-200">{p.predictedValue}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1 font-mono-num">
                    {p.status === 'won' && (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />+{p.pointsAwarded}
                      </span>
                    )}
                    {p.status === 'lost' && (
                      <span className="inline-flex items-center gap-1 text-rose-400">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />0
                      </span>
                    )}
                    {p.status === 'pending' && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        PENDING
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
