# Krikbuzz Live — Live Cricket Match Centre with AI

**Krikbuzz Live** is a mobile-first live cricket match centre that delivers ball-by-ball updates in real time over WebSockets, lets fans predict over run buckets for a live leaderboard, runs AI-moderated fan chat, and answers questions strictly from stored match data using Gemini. It is built with React, TypeScript, Tailwind CSS, Node.js/Express, `ws`, SQLite (`node:sqlite`), and the `@google/genai` SDK on the server. Next, I would add Redis pub/sub for multi-instance WebSocket scaling, push notifications on wickets, and offline PWA caching.

---

## Tech Stack (and Why)

| Layer | Choice | Why |
| :--- | :--- | :--- |
| Frontend | React 19 + TypeScript + Vite + Tailwind CSS v4 | Fast, mobile-first UI that expands cleanly to desktop. |
| Backend | Node.js + Express (`server.ts`) | Beginner-friendly single-language JS/TS stack. |
| Real-time | `ws` (native WebSockets on `/ws`) | Lightweight, low-overhead, handles 50+ clients easily on the same port. |
| Database | SQLite via built-in `node:sqlite` (`DatabaseSync`) | Zero external setup, real persistent SQL file with parameterized queries, transactions, and unique constraints; easy to swap to PostgreSQL later using the exact same SQL schema. |
| AI | Gemini (`@google/genai` Interactions API, `gemini-helium`) | Free-tier friendly, kept strictly server-side for commentary, moderation, and grounded match Q&A. |

---

## Quick Start

### 1. Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Variables:

- `GEMINI_API_KEY` — Required for live AI commentary, chat moderation, and "Ask the match". Never exposed to the browser.
- `AUTH_SECRET` — Optional secret used to sign Bearer tokens (an ephemeral random secret is generated in memory if omitted).
- `ADMIN_EMAIL` / `ADMIN_PASSCODE` — Optional server-managed admin credentials. If omitted, you can create the first admin account once through the **Setup Admin** tab in the app (it locks automatically once claimed).
- `DB_PATH` — Optional SQLite path (defaults to `./data/krikbuzz.db`).
- `SIMULATION_INTERVAL_MS` — Optional auto-simulation interval in ms for the `demo` match (default `2500`, capped below `3000ms`).

### 2. Install & Run Locally

Requires Node.js **22.5+** (for built-in `node:sqlite`).

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The `demo` match automatically emits a new delivery every ~2.5 seconds and loops indefinitely while keeping sequence numbers (`seq`) strictly increasing.

### 3. Production Build & Run

```bash
npm run build
NODE_ENV=production npm start
```

---

## Automated Tests & 50-Client Load Test

Run unit tests (cricket math, legal balls, prediction scoring, rate limits) and full API + WebSocket contract tests:

```bash
npm test
```

With the server running on port 3000, test **50 concurrent WebSocket clients** and verify every ball reaches all clients within 1 second:

```bash
npm run loadtest
```

---

## Required API & WebSocket Contract

| Method / Route | Purpose |
| :--- | :--- |
| `GET /api/health` | Returns `{ "status": "ok" }` |
| `POST /api/auth/signup` | Body: `{ email, password, name }` → always assigns `fan` role server-side |
| `POST /api/auth/login` | Body: `{ email, password }` → `{ token, user }` |
| `GET /api/matches` | Lists matches including `demo` with live scoreboard snapshot |
| `GET /api/matches/:id/balls?since=<seq>` | Returns `{ balls }` with every delivery after `seq`, ordered ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Replays missed balls in order, then streams `{ type: "ball", seq, ... }` |
| `POST /api/matches/:id/predictions` | Auth required. Body: `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/leaderboard` | Live leaderboard sorted by total points |
| `POST /api/matches/:id/chat` | Auth required. Body: `{ text }`. 5 msgs / 10s limit; HTTP 422 if abusive |
| `POST /api/matches/:id/ask` | Body: `{ question }` → `{ answer }` strictly grounded in stored data |
| `POST /api/matches/:id/simulate` | Admin only (401 unauthenticated, 403 fan). Records manual/random ball |

### Assumptions Flagged

- `over` numbers in predictions are **1-indexed** (`over: 1` corresponds to legal deliveries `0.1` through `0.6`).
- An over locks as soon as **any** delivery (including a wide or no-ball) is recorded for that over.
- When `demo` completes 2 innings, it starts a new `cycle` (fresh scoreboard `0/0 (0.0)`) while keeping ball `seq` strictly increasing forever so WebSocket replay never resets or duplicates sequences.

---

## Deployment

Deploy as a single Node.js web service (Cloud Run, Render, Railway, or Fly.io) with:

- Build command: `npm run build`
- Start command: `npm start`
- Environment variables: `NODE_ENV=production`, `GEMINI_API_KEY`, `AUTH_SECRET`, and optionally `ADMIN_EMAIL` / `ADMIN_PASSCODE`.
- For persistent storage across restarts in production, mount a persistent disk for `DB_PATH` (or swap `server/db.ts` to PostgreSQL using the same table schema).
