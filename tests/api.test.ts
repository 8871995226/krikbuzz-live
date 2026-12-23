import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocket } from 'ws';
import { createApiApp } from '../server/app.ts';
import { KrikbuzzDb } from '../server/db.ts';
import { MatchSimulator } from '../server/simulator.ts';
import { MatchWsHub } from '../server/wsHub.ts';
import type { AiService } from '../server/ai.ts';

function createTestAiService(): AiService {
  return {
    isConfigured: () => true,
    async generateBallCommentary(ball) {
      return `Ball ${ball.overLabel}: ${ball.eventType} for ${ball.totalBallRuns} run(s).`;
    },
    async moderateChatMessage(text) {
      const lower = text.toLowerCase();
      const abusive = lower.includes('idiot') || lower.includes('stupid') || lower.includes('abuse');
      return {
        blocked: abusive,
        reason: abusive ? 'Abusive language detected.' : 'Accepted',
      };
    },
    async answerMatchQuestion(question, groundTruth) {
      const score = groundTruth.currentScoreboard as { runs: number; wickets: number; overs: string };
      return `Based on stored match data for "${question}": ${score.runs}/${score.wickets} in ${score.overs} overs.`;
    },
  };
}

function waitForWsMessages(ws: WebSocket, predicate: (msgs: Array<Record<string, unknown>>) => boolean, timeoutMs = 3000) {
  return new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
    const received: Array<Record<string, unknown>> = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for WS messages. Got ${received.length} messages.`));
    }, timeoutMs);

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
      received.push(parsed);
      if (predicate(received)) {
        clearTimeout(timer);
        resolve(received);
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

describe('Krikbuzz Live API & WebSocket contract', () => {
  let db: KrikbuzzDb;
  let httpServer: http.Server;
  let wsHub: MatchWsHub;
  let simulator: MatchSimulator;
  let baseUrl: string;
  let wsBaseUrl: string;

  let fanToken: string;
  let fan2Token: string;
  let adminToken: string;

  before(async () => {
    db = new KrikbuzzDb(':memory:');
    httpServer = http.createServer();
    wsHub = new MatchWsHub(httpServer, db);
    const ai = createTestAiService();
    simulator = new MatchSimulator({
      db,
      wsHub,
      ai,
      enableCommentary: false,
    });
    const app = createApiApp({ db, wsHub, simulator, ai });
    httpServer.on('request', app);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    simulator.stop();
    wsHub.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    db.close();
  });

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('signup always enforces fan role server-side and login returns Bearer token', async () => {
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'fan1@test.com',
        password: 'password123',
        name: 'Fan One',
        role: 'admin', // Attempted privilege escalation must be ignored
      }),
    });
    assert.equal(signupRes.status, 201);
    const signupData = (await signupRes.json()) as { token: string; user: { role: string } };
    assert.equal(signupData.user.role, 'fan');
    assert.ok(signupData.token);

    const signup2Res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'fan2@test.com',
        password: 'password123',
        name: 'Fan Two',
      }),
    });
    assert.equal(signup2Res.status, 201);
    fan2Token = ((await signup2Res.json()) as { token: string }).token;

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'fan1@test.com', password: 'password123' }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = (await loginRes.json()) as { token: string; user: { role: string } };
    fanToken = loginData.token;
    assert.equal(loginData.user.role, 'fan');
  });

  it('enforces admin-only role on POST /api/matches/demo/simulate', async () => {
    // Unauthenticated -> 401
    const r1 = await fetch(`${baseUrl}/api/matches/demo/simulate`, { method: 'POST' });
    assert.equal(r1.status, 401);

    // Fan -> 403
    const r2 = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(r2.status, 403);

    // Claim initial admin once
    const claim = await fetch(`${baseUrl}/api/auth/claim-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@test.com',
        password: 'strongpassword123',
        name: 'Match Admin',
      }),
    });
    assert.equal(claim.status, 201);
    adminToken = ((await claim.json()) as { token: string }).token;

    // Second admin claim must be rejected (409)
    const claimAgain = await fetch(`${baseUrl}/api/auth/claim-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'attacker@test.com',
        password: 'strongpassword123',
        name: 'Attacker',
      }),
    });
    assert.equal(claimAgain.status, 409);
  });

  it('handles predictions, duplicate rejection, locking, legal balls, scoring, and leaderboard', async () => {
    // Predict Over 1 BEFORE any ball is bowled: Fan 1 -> 6-10 (exact target), Fan 2 -> 0-5 (adjacent)
    const p1 = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(p1.status, 201);

    // Duplicate prediction by same fan for same over -> 409
    const p1Dup = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    assert.equal(p1Dup.status, 409);

    // Fan 2 predicts 0-5 for Over 1
    const p2 = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan2Token}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
    });
    assert.equal(p2.status, 201);

    // Admin bowls a WIDE (+1 extra, NOT legal): must lock Over 1 and keep overs at 0.0
    const wideRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ eventType: 'WIDE', runs: 1 }),
    });
    assert.equal(wideRes.status, 201);
    const wideData = (await wideRes.json()) as { scoreboard: { runs: number; overs: string } };
    assert.equal(wideData.scoreboard.runs, 1);
    assert.equal(wideData.scoreboard.overs, '0.0');

    // Late prediction for Over 1 must be rejected (locked -> 409)
    const latePred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(latePred.status, 409);

    // Complete Over 1 with 6 legal deliveries totalling 7 more runs (total over runs = 1 + 7 = 8 -> bucket '6-10')
    const deliveries = [
      { eventType: 'FOUR' }, // +4 (legal 1)
      { eventType: 'DOT' },  // +0 (legal 2)
      { eventType: 'RUN', runs: 1 }, // +1 (legal 3)
      { eventType: 'WICKET' }, // +0 (legal 4)
      { eventType: 'RUN', runs: 2 }, // +2 (legal 5)
      { eventType: 'DOT' },  // +0 (legal 6 -> completes over!)
    ];
    for (const d of deliveries) {
      const r = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(d),
      });
      assert.equal(r.status, 201);
    }

    // Verify scoreboard after Over 1: 8/1 in 1.0 overs
    const detail = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
    const ballsJson = (await detail.json()) as { balls: Array<{ seq: number; scoreRuns: number; scoreWickets: number }> };
    assert.equal(ballsJson.balls.length, 7); // 1 wide + 6 legal
    assert.equal(ballsJson.balls[6].scoreRuns, 8);
    assert.equal(ballsJson.balls[6].scoreWickets, 1);

    // Verify leaderboard: Fan 1 exact match (10 pts), Fan 2 adjacent bucket (3 pts)
    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    const lb = (await lbRes.json()) as {
      leaderboard: Array<{ userName: string; totalPoints: number }>;
    };
    assert.equal(lb.leaderboard[0].userName, 'Fan One');
    assert.equal(lb.leaderboard[0].totalPoints, 10);
    assert.equal(lb.leaderboard[1].userName, 'Fan Two');
    assert.equal(lb.leaderboard[1].totalPoints, 3);
  });

  it('replays missed balls in order without duplicates on WebSocket reconnect', async () => {
    // Client reconnects saying last received seq was 2 (should get balls 3,4,5,6,7 first!)
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=2`);
    const messagesPromise = waitForWsMessages(
      ws,
      (msgs) => msgs.filter((m) => m.type === 'ball').length >= 6
    );

    ws.on('open', () => {
      // Trigger one new live ball (seq 8) right after connection opens
      void fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ eventType: 'SIX' }),
      });
    });

    const msgs = await messagesPromise;
    ws.close();
    const ballSeqs = msgs
      .filter((m) => m.type === 'ball')
      .map((m) => m.seq as number);

    assert.deepEqual(ballSeqs, [3, 4, 5, 6, 7, 8]);
  });

  it('moderates abusive chat with HTTP 422 and enforces 5 messages / 10s rate limit', async () => {
    // Abusive message -> 422 (using fan2Token so fanToken has full 5-message quota)
    const badChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan2Token}`,
      },
      body: JSON.stringify({ text: 'You are such an idiot!' }),
    });
    assert.equal(badChat.status, 422);

    // 5 clean messages succeed (201)
    for (let i = 1; i <= 5; i++) {
      const ok = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ text: `Great shot number ${i}!` }),
      });
      assert.equal(ok.status, 201);
    }

    // 6th message within 10s -> 429
    const rateLimited = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: 'One more message!' }),
    });
    assert.equal(rateLimited.status, 429);

    // Blocked message must NOT appear in stored chat history
    const chatRes = await fetch(`${baseUrl}/api/matches/demo/chat`);
    const chatData = (await chatRes.json()) as { messages: Array<{ text: string }> };
    assert.equal(chatData.messages.length, 5);
    assert.ok(chatData.messages.every((m) => !m.text.includes('idiot')));
  });

  it('POST /api/matches/demo/ask returns { answer }', async () => {
    const res = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as { answer: string };
    assert.ok(data.answer.includes('14/1'));
  });
});
