import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Bot,
  ClipboardList,
  MessageSquare,
  Radio,
  Target,
  Trophy,
} from 'lucide-react';
import { SOCKET_URL, apiRequest } from './api/client.js';
import { useAuth } from './context/AuthContext.jsx';
import { Navbar } from './components/Navbar.jsx';
import { ScoreboardHero } from './components/ScoreboardHero.jsx';
import { CommentaryFeed } from './components/CommentaryFeed.jsx';
import { ScorecardPanel } from './components/ScorecardPanel.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { FanChatPanel } from './components/FanChatPanel.jsx';
import { AskMatchPanel } from './components/AskMatchPanel.jsx';
import { LeaderboardPanel } from './components/LeaderboardPanel.jsx';
import { AuthModal } from './components/AuthModal.jsx';

const MATCH_ID = 'demo';

const MAIN_TABS = [
  { id: 'live', label: 'Commentary', icon: Radio },
  { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { id: 'ask', label: 'Ask AI', icon: Bot },
  { id: 'predict', label: 'Predict', icon: Target, mobileOnly: true },
  { id: 'chat', label: 'Chat', icon: MessageSquare, mobileOnly: true },
  { id: 'leaderboard', label: 'Rankings', icon: Trophy, mobileOnly: true },
];

function mergeBallsBySeq(existing, incoming) {
  const bySeq = new Map();
  for (const b of existing) bySeq.set(Number(b.seq), b);
  for (const b of incoming) {
    const prev = bySeq.get(Number(b.seq));
    bySeq.set(Number(b.seq), prev ? { ...prev, ...b } : b);
  }
  return Array.from(bySeq.values())
    .sort((a, b) => Number(b.seq) - Number(a.seq))
    .slice(0, 60);
}

export default function App() {
  const { user, token, logout, refreshMe } = useAuth();

  const [matchState, setMatchState] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [connected, setConnected] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [activeTab, setActiveTab] = useState('live');
  const [sideTab, setSideTab] = useState('predict');
  const [authModal, setAuthModal] = useState({ open: false, mode: 'login' });
  const [chatFeedback, setChatFeedback] = useState(null);
  const [predRefreshSignal, setPredRefreshSignal] = useState(0);
  const [adminBusy, setAdminBusy] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const lastSeqRef = useRef(0);
  const socketRef = useRef(null);
  const tabRefs = useRef({});

  // Initial REST hydration
  const hydrate = useCallback(async () => {
    try {
      setLoadError(null);
      const [mState, chatRes, lbRes] = await Promise.all([
        apiRequest(`/api/matches/${MATCH_ID}`),
        apiRequest(`/api/matches/${MATCH_ID}/chat?limit=50`),
        apiRequest('/api/leaderboard?limit=25'),
      ]);
      setMatchState(mState);
      setBalls(mState.recentBalls || []);
      lastSeqRef.current = Number(mState.match?.lastSeq || 0);
      setChatMessages(chatRes.messages || []);
      setLeaderboard(lbRes.leaderboard || []);
    } catch (err) {
      setLoadError(err.message);
    }
  }, []);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Realtime Socket.IO connection with ordered reconnect replay
  useEffect(() => {
    const socket = io(SOCKET_URL, {
      auth: token ? { token } : {},
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      setReplaying(lastSeqRef.current > 0);
      socket.emit(
        'match:join',
        { matchId: MATCH_ID, lastSeq: lastSeqRef.current },
        () => setReplaying(false)
      );
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('match:state', (state) => {
      setMatchState(state);
      setLoadError(null);
      if (state?.recentBalls?.length) {
        setBalls((prev) => mergeBallsBySeq(prev, state.recentBalls));
      }
      if (state?.match?.lastSeq !== undefined) {
        lastSeqRef.current = Math.max(lastSeqRef.current, Number(state.match.lastSeq));
      }
    });

    socket.on('replay:batch', ({ balls: replayed }) => {
      if (replayed?.length) {
        setBalls((prev) => mergeBallsBySeq(prev, replayed));
        const maxSeq = replayed[replayed.length - 1].seq;
        lastSeqRef.current = Math.max(lastSeqRef.current, Number(maxSeq));
      }
      setReplaying(false);
    });

    socket.on('ball:new', ({ ball, scoreboard }) => {
      if (ball) {
        setBalls((prev) => mergeBallsBySeq(prev, [ball]));
        lastSeqRef.current = Math.max(lastSeqRef.current, Number(ball.seq));
      }
      if (scoreboard) {
        setMatchState(scoreboard);
      }
    });

    socket.on('ball:ai_commentary', ({ seq, aiCommentary, aiStatus }) => {
      setBalls((prev) =>
        prev.map((b) =>
          Number(b.seq) === Number(seq)
            ? { ...b, aiCommentary, aiStatus }
            : b
        )
      );
    });

    socket.on('prediction:settled', () => {
      setPredRefreshSignal((n) => n + 1);
      if (token) refreshMe(token);
    });

    socket.on('leaderboard:updated', ({ leaderboard: nextLb }) => {
      if (Array.isArray(nextLb)) setLeaderboard(nextLb);
    });

    socket.on('match:status', ({ action, state }) => {
      if (state) {
        setMatchState(state);
        if (action === 'reset') {
          lastSeqRef.current = 0;
          setBalls([]);
          setPredRefreshSignal((n) => n + 1);
          apiRequest('/api/leaderboard?limit=25')
            .then((r) => setLeaderboard(r.leaderboard || []))
            .catch(() => {});
        }
      }
    });

    socket.on('chat:message', (msg) => {
      setChatMessages((prev) => {
        if (prev.some((x) => Number(x.id) === Number(msg.id))) return prev;
        return [...prev, msg].slice(-100);
      });
    });

    socket.on('chat:blocked', (payload) => {
      setChatFeedback(`Blocked by moderation: ${payload.reason}`);
      setTimeout(() => setChatFeedback(null), 5000);
    });

    socket.on('chat:rate_limited', (payload) => {
      const secs = Math.ceil((payload.retryAfterMs || 2000) / 1000);
      setChatFeedback(`Slow down! Rate limit 5 msgs/10s. Try again in ${secs}s.`);
      setTimeout(() => setChatFeedback(null), 4000);
    });

    return () => {
      socket.disconnect();
    };
  }, [token, refreshMe]);

  const handleSendChat = useCallback(async (body) => {
    setChatFeedback(null);
    const socket = socketRef.current;
    if (socket && socket.connected) {
      return new Promise((resolve) => {
        socket.emit('chat:send', { matchId: MATCH_ID, body }, (ack) => {
          resolve(Boolean(ack?.ok));
        });
      });
    }
    try {
      const res = await apiRequest(`/api/matches/${MATCH_ID}/chat`, {
        method: 'POST',
        body: { body },
      });
      setChatMessages((prev) => [...prev, res.message].slice(-100));
      return true;
    } catch (err) {
      setChatFeedback(err.message);
      return false;
    }
  }, []);

  const handleAdminControl = useCallback(async (action) => {
    setAdminBusy(true);
    try {
      await apiRequest(`/api/matches/${MATCH_ID}/admin/control`, {
        method: 'POST',
        body: { action },
      });
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setAdminBusy(false);
    }
  }, []);

  const selectMainTab = (id) => {
    setActiveTab(id);
    tabRefs.current[id]?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    });
  };

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100">
      <Navbar
        connected={connected}
        replaying={replaying}
        user={user}
        onOpenAuth={(mode) => setAuthModal({ open: true, mode })}
        onLogout={logout}
      />

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-4 sm:py-6">
        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
          >
            <span>
              Backend unavailable ({loadError}). Ensure MySQL is configured in{' '}
              <code className="font-mono-num">server/.env</code> and the server is running.
            </span>
            <button
              type="button"
              onClick={hydrate}
              className="rounded-lg bg-amber-500/20 px-3 py-1 font-semibold hover:bg-amber-500/30"
            >
              Retry
            </button>
          </div>
        )}

        <ScoreboardHero
          state={matchState}
          isAdmin={user?.role === 'admin'}
          onAdminControl={handleAdminControl}
          adminBusy={adminBusy}
        />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Primary Match Feed Column */}
          <div className="lg:col-span-7 xl:col-span-8">
            <div
              role="tablist"
              aria-label="Match centre sections"
              className="flex overflow-x-auto border-b border-slate-800 custom-scroll"
            >
              {MAIN_TABS.map((tab) => {
                const Icon = tab.icon;
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[tab.id] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${tab.id}`}
                    aria-selected={selected}
                    onClick={() => selectMainTab(tab.id)}
                    className={`relative flex flex-none items-center gap-1.5 whitespace-nowrap px-4 py-3 text-xs font-semibold transition sm:text-sm ${
                      tab.mobileOnly ? 'lg:hidden' : ''
                    } ${
                      selected
                        ? 'text-emerald-300 border-b-2 border-emerald-400'
                        : 'text-slate-400 hover:text-slate-200 border-b-2 border-transparent'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-4">
              <div role="tabpanel" aria-labelledby="tab-live" hidden={activeTab !== 'live'}>
                <CommentaryFeed balls={balls} />
              </div>

              <div role="tabpanel" aria-labelledby="tab-scorecard" hidden={activeTab !== 'scorecard'}>
                <ScorecardPanel state={matchState} />
              </div>

              <div role="tabpanel" aria-labelledby="tab-ask" hidden={activeTab !== 'ask'}>
                <AskMatchPanel matchId={MATCH_ID} />
              </div>

              <div
                role="tabpanel"
                aria-labelledby="tab-predict"
                hidden={activeTab !== 'predict'}
                className="lg:hidden"
              >
                <PredictionsPanel
                  matchId={MATCH_ID}
                  state={matchState}
                  user={user}
                  onOpenAuth={(mode) => setAuthModal({ open: true, mode })}
                  refreshSignal={predRefreshSignal}
                />
              </div>

              <div
                role="tabpanel"
                aria-labelledby="tab-chat"
                hidden={activeTab !== 'chat'}
                className="lg:hidden"
              >
                <FanChatPanel
                  messages={chatMessages}
                  user={user}
                  connected={connected}
                  chatFeedback={chatFeedback}
                  onSendMessage={handleSendChat}
                  onOpenAuth={(mode) => setAuthModal({ open: true, mode })}
                />
              </div>

              <div
                role="tabpanel"
                aria-labelledby="tab-leaderboard"
                hidden={activeTab !== 'leaderboard'}
                className="lg:hidden"
              >
                <LeaderboardPanel entries={leaderboard} currentUserId={user?.id} />
              </div>
            </div>
          </div>

          {/* Desktop Sidebar Engagement Column */}
          <aside className="hidden space-y-5 lg:col-span-5 lg:block xl:col-span-4">
            <div
              role="tablist"
              aria-label="Engagement panels"
              className="grid grid-cols-3 border-b border-slate-800"
            >
              {[
                { id: 'predict', label: 'Predict', icon: Target },
                { id: 'chat', label: 'Chat', icon: MessageSquare },
                { id: 'leaderboard', label: 'Rankings', icon: Trophy },
              ].map((t) => {
                const Icon = t.icon;
                const selected = sideTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setSideTab(t.id)}
                    className={`flex items-center justify-center gap-1.5 border-b-2 py-3 text-xs font-semibold transition ${
                      selected
                        ? 'border-sky-400 text-sky-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {sideTab === 'predict' && (
              <PredictionsPanel
                matchId={MATCH_ID}
                state={matchState}
                user={user}
                onOpenAuth={(mode) => setAuthModal({ open: true, mode })}
                refreshSignal={predRefreshSignal}
              />
            )}
            {sideTab === 'chat' && (
              <FanChatPanel
                messages={chatMessages}
                user={user}
                connected={connected}
                chatFeedback={chatFeedback}
                onSendMessage={handleSendChat}
                onOpenAuth={(mode) => setAuthModal({ open: true, mode })}
              />
            )}
            {sideTab === 'leaderboard' && (
              <LeaderboardPanel entries={leaderboard} currentUserId={user?.id} />
            )}
          </aside>
        </div>
      </main>

      <AuthModal
        open={authModal.open}
        initialMode={authModal.mode}
        onClose={() => setAuthModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
