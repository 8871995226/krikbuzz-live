# Krikbuzz Live — System Architecture

## 1. High-Level Data Flow

```text
Browser / Mobile Web Client (React 19 + TypeScript)
   ├── REST API (Bearer JWT in memory) ──▶ Express Server (server/app.ts)
   └── WebSocket (/ws?matchId&since)   ──▶ MatchWsHub (server/wsHub.ts)
                                              │
          ┌───────────────────────────────────┴───────────────────────────────────┐
          ▼                                   ▼                                   ▼
MatchSimulator (server/simulator.ts)   KrikbuzzDb (server/db.ts)        AiService (server/ai.ts)
  • Auto-loop every 2.5s for "demo"      • SQLite WAL (node:sqlite)       • Gemini (@google/genai)
  • Manual admin trigger                 • Users, Matches, Balls,         • Non-blocking commentary
  • Loops innings indefinitely             Predictions, Chat              • Chat moderation (422)
    with monotonic ball seq              • Parameterized SQL              • Grounded Ask the Match
```

### Delivery Pipeline (Non-Blocking AI)

1. `MatchSimulator.simulateDelivery()` generates or accepts a delivery outcome.
2. `KrikbuzzDb.recordDelivery()` runs inside `BEGIN IMMEDIATE ... COMMIT`:
   - Reads the current innings state and calculates legal balls, overs, run rate, and score.
   - Assigns strictly increasing `seq = MAX(seq) + 1`.
   - If the 6th legal ball finishes the over, sums all runs in that over (bat + extras) and scores pending predictions (`10` pts exact, `3` pts adjacent, `0` pts otherwise).
   - Handles innings transitions and indefinite match cycles without resetting `seq`.
3. `MatchWsHub.broadcastBall()` serializes the JSON payload **once** and fans it out to every connected WebSocket client in that match room within milliseconds.
4. Only *after* the ball is saved and broadcast does the server fire an asynchronous Gemini call to write a 1-line commentary for that ball and emit `{ type: "commentary", seq, commentary }`.

If Gemini is slow, rate-limited, or unavailable, the live scoreboard and ball-by-ball feed **never** wait or stall.

---

## 2. Database Model (`server/db.ts`)

- `users`: `id`, `email` (unique), `name`, `password_hash` (`scrypt` + per-user random salt), `role` (`'fan' | 'admin'`), `created_at`
- `matches`: `id` (`'demo'`, `'eng-sa-t20'`), team metadata, `cycle`, `current_innings`, innings 1 snapshot, `is_auto_simulating`, `status_text`
- `balls`: `seq` (unique per `match_id`), `cycle`, `innings`, `over_num`, `ball_in_over`, `over_label`, `is_legal` (`0/1`), `event_type`, `runs_off_bat`, `extra_runs`, `total_ball_runs`, `score_runs`, `score_wickets`, `legal_balls_total`, `batter`, `bowler`, `commentary`, `commentary_status`, `created_at`
  - Indexed on `(match_id, seq)` for fast replay and `(match_id, cycle, innings)` for scoreboard rebuilds.
- `predictions`: `id`, `match_id`, `cycle`, `user_id`, `user_name`, `innings`, `over_num`, `bucket` (`'0-5' | '6-10' | '11+'`), `actual_runs`, `actual_bucket`, `points`, `status`
  - Unique constraint on `(match_id, cycle, user_id, innings, over_num)` prevents duplicate predictions even under concurrent requests.
- `chat_messages`: `id`, `match_id`, `user_id`, `user_name`, `user_role`, `text`, `created_at`

---

## 3. Atomic WebSocket Reconnection & Ordering Logic

When a client connects or reconnects to `WS /ws?matchId=<id>&since=<seq>`:

1. The server parses `since` (default `0`) and initializes `client.lastSentSeq = since`.
2. It sends a `match_state` snapshot.
3. It runs a **synchronous** SQLite query (`SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC`), sending every missed ball in order and advancing `client.lastSentSeq` on each ball.
4. Immediately after the loop completes (within the same synchronous Node.js event-loop tick), the client is added to the match room's broadcast `Set`.
5. Every subsequent live broadcast checks `if (ball.seq <= client.lastSentSeq) continue;` before sending.

Because Node.js is single-threaded and `DatabaseSync` queries are synchronous, no live ball can sneak in between step 3 and step 4. This guarantees **zero missing balls** and **zero duplicate balls** on the wire. On the React client, `useMatchSocket` also deduplicates by `seq` for idempotency.

---

## 4. Security & AI Guardrails

- **Passwords & Tokens**: Passwords hashed with `crypto.scryptSync` and unique 16-byte salts; verified with `crypto.timingSafeEqual`. Bearer tokens signed with HMAC-SHA256. Tokens are stored only in React memory.
- **Role Enforcement**: Signup always assigns `fan` regardless of request payload. `POST /api/matches/:id/simulate` and simulator controls enforce `requireAdmin` on the server (`401` unauthenticated, `403` non-admin).
- **Server-Only Gemini Key**: `@google/genai` runs exclusively inside `server/ai.ts`.
- **Single-Ball Commentary**: Receives only the single delivery JSON and is instructed to write one sentence with no invented history or stats.
- **Chat Moderation**: Every message passes rate limiting (`5 messages / 10 seconds` → `429`) and Gemini structured JSON moderation (`{ blocked, reason }`). Blocked messages return `HTTP 422` and are never stored or broadcast.
- **Ask the Match**: Receives exact aggregates computed from SQLite (`balls` table) and is explicitly forbidden from inventing stats, weather, toss results, or future outcomes. Upstream AI failures return a clear `503` message.

---

## 5. What Breaks First at 100,000 Concurrent Fans?

At 100,000 concurrent fans, a single Node.js + SQLite process will hit bottlenecks in this exact order:

1. **Single-Process WebSocket Fan-Out & Event Loop Blocking**: Sending 100,000 JSON frames sequentially on one Node thread takes seconds (exceeding the `< 1s` target) and consumes significant RAM (~100k TLS sockets + buffers).
   - *Fix*: Run multiple stateless WebSocket gateway instances behind a Layer-4/7 load balancer and fan out ball/chat events through **Redis Pub/Sub** (or Kafka/NATS).
2. **SQLite Write Lock & File Storage**: SQLite allows only one writer at a time (`BEGIN IMMEDIATE`), and single-disk files don't share state across horizontally scaled containers.
   - *Fix*: Move to **PostgreSQL** with connection pooling (PgBouncer) and read replicas for `/balls?since=...` catch-up queries and leaderboards.
3. **Thundering Herd Reconnect Storm**: If a gateway restarts, 50,000 clients reconnecting simultaneously and querying `/balls?since=...` will saturate database connections.
   - *Fix*: Client jittered exponential backoff + serve hot recent balls (last ~200 deliveries) directly from an in-memory/Redis ring buffer instead of hitting SQL for every reconnect.
4. **In-Memory Rate Limiter & Chat Moderation Cost**: `ChatRateLimiter` lives in one process's memory, and calling an LLM synchronously on every chat message creates latency/quota bottlenecks under heavy chat spikes.
   - *Fix*: Move sliding-window rate limiting to **Redis**, apply a fast local toxicity pre-filter/classifier in front of Gemini, and batch/debounce leaderboard recalculations.
