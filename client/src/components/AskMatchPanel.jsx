import React, { useState } from 'react';
import { Bot, Database, Send, Sparkles } from 'lucide-react';
import { apiRequest } from '../api/client.js';

const SUGGESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'Who is the leading bowler?',
  'What happened on the last ball?',
  'How many extras have been conceded?',
];

export function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState(null);

  async function ask(qText) {
    const clean = qText.trim();
    if (clean.length < 3) return;
    setLoading(true);
    setError(null);
    try {
      // Send last 5 turns oldest-first so follow-up questions & pronouns resolve cleanly
      const conversationHistory = history
        .slice(0, 5)
        .reverse()
        .map((item) => ({
          question: item.question,
          answer: item.answer,
        }));

      const data = await apiRequest(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: { question: clean, history: conversationHistory },
      });
      setHistory((prev) => [data, ...prev].slice(0, 8));
      setQuestion('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <Bot className="h-4 w-4 text-sky-400" aria-hidden="true" />
          Ask the Match
        </h2>
        <div className="flex items-center gap-2">
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => setHistory([])}
              className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300 transition hover:bg-slate-700 hover:text-white"
            >
              Clear
            </button>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/25">
            <Database className="h-3 w-3" aria-hidden="true" />
            Verified MySQL Only
          </span>
        </div>
      </div>

      <p className="text-xs text-slate-400">
        Answers are strictly grounded in live MySQL match records — no fabricated stats.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={loading}
            onClick={() => ask(s)}
            className="rounded-full bg-slate-800/80 px-2.5 py-1 text-[11px] text-slate-300 ring-1 ring-slate-700 transition hover:bg-slate-700 hover:text-white disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, run rate, wickets…"
          aria-label="Ask a question about the match"
          maxLength={300}
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-500"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 3}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          {loading ? '…' : 'Ask'}
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      <div className="space-y-2.5 max-h-72 overflow-y-auto custom-scroll">
        {history.map((item, i) => (
          <div
            key={`${item.dataAsOfSeq}-${i}`}
            className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
          >
            <p className="font-semibold text-slate-300">Q: {item.question}</p>
            <p className="mt-1.5 leading-relaxed text-slate-100">{item.answer}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1 text-sky-300">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {item.source === 'gemini_grounded' ? 'Gemini Grounded' : 'SQL Verified'}
              </span>
              <span className="font-mono-num">as of seq #{item.dataAsOfSeq}</span>
              <span className="font-mono-num">{item.verifiedFacts?.score}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
