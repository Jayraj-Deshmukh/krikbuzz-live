# Krikbuzz Live — Architecture & API Reference

## System Architecture

```mermaid
flowchart LR
  subgraph Client["React + Vite + Tailwind (Vercel)"]
    UI["Match Centre UI"]
    SC["Socket.IO Client (lastSeq tracker)"]
  end

  subgraph Server["Node.js + Express + Socket.IO (Render)"]
    API["REST API"]
    SIM["Ball Simulator (<= 3s)"]
    WS["Socket.IO Server"]
    MOD["Chat Moderation & 5/10s Limiter"]
    AI["Non-Blocking AI Commentary Worker"]
    ASK["Ask the Match (Grounded RAG)"]
  end

  DB[("MySQL 8 (InnoDB)")]
  GEMINI["Google Gemini API"]

  UI -->|HTTPS + JWT| API
  SC <-->|WebSocket| WS
  SIM -->|Transaction FOR UPDATE| DB
  SIM -->|Immediate ball:new| WS
  SIM -.->|Fire-and-forget| AI
  AI -.-> GEMINI
  AI -.->|ball:ai_commentary| WS
  WS <--> MOD
  MOD -.-> GEMINI
  API <--> DB
  ASK -->|Verified facts JSON| DB
  ASK -.-> GEMINI
```

## Key Design Decisions

### 1. Single Source of Truth for Match Stats
Scoreboard totals, batter/bowler scorecards, run rates, extras, and over summaries are computed deterministically from persisted `balls` rows inside [`scoreboard.js`](./server/src/modules/matches/scoreboard.js). Nothing is cached inconsistently or fabricated.

### 2. Concurrency-Safe Ball Sequences
Every delivery in [`match.service.js`](./server/src/modules/matches/match.service.js) runs inside a MySQL transaction:
1. Locks the match row (`SELECT * FROM matches WHERE id = ? FOR UPDATE`).
2. Allocates `seq = match.last_seq + 1`.
3. Inserts into `balls` protected by `UNIQUE KEY uq_balls_match_seq (match_id, seq)`.
4. Updates `matches.last_seq`, status (`innings_break` / `completed`), and target/result.
5. Settles any pending predictions for a completed over inside the **same transaction**.

### 3. Non-Blocking AI Commentary
- `ball:new` is broadcast **immediately after `COMMIT`** with fast rule-based commentary.
- Gemini enrichment runs asynchronously in [`commentary.service.js`](./server/src/modules/commentary/commentary.service.js) with bounded concurrency (`2`) and a hard timeout (`GEMINI_TIMEOUT_MS`).
- When Gemini finishes, `ball:ai_commentary` patches the matching `seq` in place on connected clients. If Gemini fails or times out, the live match feed is unaffected.

### 4. Over-Locked Idempotent Predictions
- Predictions are rejected with `409 OVER_LOCKED` if `overNo <= maxStartedOver` in that innings.
- Duplicate picks are blocked by `UNIQUE KEY uq_pred_unique (match_id, user_id, innings, over_no, prediction_type)`.
- Scoring uses `point_ledger` with `UNIQUE KEY uq_ledger_prediction (prediction_id)` so points can never be double-counted.

### 5. Grounded "Ask the Match"
- `POST /api/matches/:matchId/ask` compiles a verified JSON fact sheet directly from MySQL (`score`, `crease`, `topBatters`, `topBowlers`, `recentWickets`, `lastFiveBalls`, `topLeaderboard`).
- Gemini is strictly instructed to answer **only** from that JSON and return an explicit refusal when data is missing.
- When `GEMINI_API_KEY` is absent or unreachable, a deterministic SQL responder answers safely using the exact same fact sheet.

### 6. Secret Isolation
- `GEMINI_API_KEY`, `JWT_SECRET`, and DB credentials exist strictly in `server/.env`.
- `client/` only reads `VITE_API_URL` and `VITE_SOCKET_URL`.

## REST API Reference

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server & MySQL connectivity health check |
| `POST` | `/api/auth/signup` | Public | Create `fan` account (`bcrypt` + JWT) |
| `POST` | `/api/auth/login` | Public | Authenticate and receive JWT |
| `GET` | `/api/auth/me` | Bearer | Current authenticated user profile |
| `GET` | `/api/matches` | Public | List matches & simulator status |
| `GET` | `/api/matches/:matchId` | Public | Full scoreboard, crease, current over & recent balls |
| `GET` | `/api/matches/:matchId/balls?afterSeq=&limit=` | Public | Ordered ball replay (`seq ASC`) |
| `GET` | `/api/matches/:matchId/stats` | Public | Innings batting, bowling & over summaries |
| `POST` | `/api/matches/:matchId/admin/control` | Admin | `{ action: "pause" \| "resume" \| "step" \| "reset" }` |
| `GET` | `/api/matches/:matchId/predictions/meta` | Public | Valid prediction types, bands & point values |
| `GET` | `/api/matches/:matchId/predictions/me` | Bearer | Current user's predictions for the match |
| `POST` | `/api/matches/:matchId/predictions` | Bearer | Place prediction (`over_runs_band` or `over_wicket`) |
| `GET` | `/api/matches/:matchId/chat?limit=` | Public | Recent approved/flagged chat messages |
| `POST` | `/api/matches/:matchId/chat` | Bearer | Send moderated chat message (5 msgs / 10s limit) |
| `POST` | `/api/matches/:matchId/ask` | Public | Grounded Q&A over verified MySQL match data |
| `GET` | `/api/leaderboard?limit=` | Public | Ranked fan leaderboard |

## Socket.IO Contract

### Client → Server
- `match:join` `{ matchId, lastSeq? }` — Joins `match:<matchId>`, emits `replay:batch` for any missed balls (`seq > lastSeq`) strictly ordered by `seq ASC`, then emits `match:state`.
- `match:leave` `{ matchId }`
- `chat:send` `{ matchId, body }` — JWT required; enforces 5 msgs/10s rate limit and AI moderation.

### Server → Client
- `match:state` — Full scoreboard snapshot.
- `replay:batch` — `{ matchId, fromSeq, toSeq, balls[] }` strictly ordered by `seq ASC`.
- `ball:new` — Emitted immediately after DB commit (`{ matchId, seq, ball, scoreboard, overCompleted }`).
- `ball:ai_commentary` — Async AI patch (`{ matchId, seq, ballId, aiCommentary, aiStatus }`).
- `prediction:settled` — Settled predictions for a completed over.
- `leaderboard:updated` — Updated leaderboard snapshot.
- `match:status` — Admin match control updates (`pause`, `resume`, `reset`).
- `chat:message` — Broadcast approved/flagged message.
- `chat:blocked` — Sender-only moderation block notice.
- `chat:rate_limited` — Sender-only rate-limit notice with `retryAfterMs`.
