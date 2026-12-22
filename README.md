# Krikbuzz Live

AI-powered real-time cricket match centre built with **React + Vite + Tailwind CSS**, **Node.js + Express**, **MySQL**, **Socket.IO**, **JWT + bcrypt**, and **Google Gemini API**.

## Features Implemented
- **Authentication & RBAC:** Secure signup/login (`bcrypt` + `JWT`) with `fan` and `admin` roles. Public signup always assigns `fan`.
- **Live Demo Match (`demo`):** Seeded T20 matchup (`Mumbai Mavericks vs Bengaluru Royals`) with full squads and players.
- **Ball Simulator:** Produces 1 delivery every `<= 3000ms` (default `2500ms`), configurable via `SIMULATOR_INTERVAL_MS`, with admin pause/resume/step/reset controls.
- **Persistent Transactional Ball Storage:** MySQL `InnoDB` transactions with `SELECT ... FOR UPDATE` and `UNIQUE(match_id, seq)` prevent duplicate sequence numbers.
- **Accurate Scoreboard & Commentary:** Derived strictly from persisted `balls` (handles wides, no-balls, byes, leg-byes, wickets, strike rotation, CRR, RRR, batter/bowler scorecards).
- **Socket.IO Fan-Out & Ordered Replay:** Clients track `lastSeq` and receive strictly ordered `replay:batch` events (`seq > lastSeq`) on reconnect.
- **Over Predictions & Automatic Scoring:** Locks overs as soon as ball 1 of that over is bowled, prevents duplicates via DB unique constraint, and settles idempotently through `point_ledger`.
- **Realtime Fan Chat:** Sliding-window rate limit of **5 messages per 10 seconds** per user + AI moderation (with local safety fallback).
- **Non-Blocking AI Commentary:** Rule-based commentary ships immediately with `ball:new`; Gemini enriches commentary asynchronously via `ball:ai_commentary`.
- **Ask the Match:** Grounded exclusively in verified MySQL match facts (`dataAsOfSeq` included); refuses to fabricate external/historical statistics.
- **Leaderboard:** Live rankings calculated from settled predictions.
- **Mobile-First Responsive UI:** Dark sports-broadcast layout adapting cleanly from phones to wide desktop displays.

## Local Setup

### Prerequisites
- Node.js `>= 20`
- MySQL `8.0+` (running locally or managed cloud instance)

### 1. Configure & Start Backend (`server/`)
```bash
cd server
cp .env.example .env
# Edit server/.env with your MySQL credentials, strong JWT_SECRET, and optional GEMINI_API_KEY
npm install
npm run db:setup
npm run dev
```

### 2. Configure & Start Frontend (`client/`)
```bash
cd client
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`. The Vite dev server proxies `/api` and `/socket.io` to `http://localhost:4000`.

### Default Seeded Accounts (change passwords in `server/.env`!)
- Admin: `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (default `admin@krikbuzz.live`)
- Fan: `SEED_FAN_EMAIL` / `SEED_FAN_PASSWORD` (default `fan@krikbuzz.live`)

## Running Tests

### Unit & API Tests (no MySQL required)
```bash
cd server
npm test
```

### Full MySQL + REST + Socket.IO Integration Test
Ensure `server/.env` has valid MySQL credentials, then run:
```bash
cd server
# PowerShell:
$env:RUN_DB_TESTS="true"; npm test
# bash:
RUN_DB_TESTS=true npm test
```
The integration test uses an isolated database (`krikbuzz_live_test` by default) so your `demo` match data is untouched.

### Frontend Production Build
```bash
cd client
npm run build
```

## Deployment
- **Frontend (Vercel):** Deploy `client/` using `client/vercel.json`. Set `VITE_API_URL` and `VITE_SOCKET_URL` to your Render backend URL.
- **Backend (Render):** Deploy using `render.yaml` (`rootDir: server`). Set `CLIENT_ORIGIN` to your Vercel URL, MySQL connection variables (`DB_SSL=true` for managed DBs), and `GEMINI_API_KEY` (server-side only).

See [ARCHITECTURE.md](./ARCHITECTURE.md) for system design, schema details, and API/Socket.IO contracts.
