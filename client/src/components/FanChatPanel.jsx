import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';

export function FanChatPanel({
  messages,
  user,
  connected,
  chatFeedback,
  onSendMessage,
  onOpenAuth,
}) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (!user) {
      onOpenAuth('login');
      return;
    }
    setSending(true);
    try {
      const ok = await onSendMessage(trimmed);
      if (ok) setDraft('');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-[500px] flex-col rounded-xl border border-slate-800 bg-slate-900/70">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-white">
          <MessageSquare className="h-4 w-4 text-sky-400" aria-hidden="true" />
          Fan Chat
        </h2>
        <span className="text-[11px] text-slate-400">AI-moderated • 5 msg / 10s</span>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-3 custom-scroll">
        {!messages.length ? (
          <p className="py-10 text-center text-xs text-slate-500">
            No messages yet. Start the banter!
          </p>
        ) : (
          messages.map((m) => {
            const isMine = user && Number(m.userId) === Number(user.id);
            return (
              <div
                key={m.id}
                className={`rounded-lg px-3 py-2 text-xs ${
                  isMine
                    ? 'ml-6 bg-emerald-500/15 ring-1 ring-emerald-500/25'
                    : 'mr-6 bg-slate-950/60 ring-1 ring-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-bold ${isMine ? 'text-emerald-300' : 'text-sky-300'}`}>
                    {m.username}
                  </span>
                  {m.moderationStatus === 'flagged' && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      flagged
                    </span>
                  )}
                </div>
                <p className="mt-0.5 break-words text-slate-100">{m.body}</p>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {chatFeedback && (
        <div
          role="alert"
          className="mx-3 mb-2 flex items-start gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300 ring-1 ring-rose-500/30"
        >
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{chatFeedback}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-t border-slate-800 p-3">
        {user ? (
          <div className="flex gap-2">
            <input
              type="text"
              maxLength={500}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={connected ? 'Cheer for your team…' : 'Connecting…'}
              aria-label="Chat message"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="w-full rounded-lg bg-slate-800 py-2 text-xs font-semibold text-slate-200 ring-1 ring-slate-700 transition hover:bg-slate-700"
          >
            Log in to join the live fan chat
          </button>
        )}
      </form>
    </div>
  );
}
