import { WebSocket } from 'ws';

const BASE_WS = process.env.LOADTEST_WS_URL ?? 'ws://127.0.0.1:3000/ws?matchId=demo';
const CLIENT_COUNT = Number(process.env.LOADTEST_CLIENTS) || 50;
const WAIT_BALLS = Number(process.env.LOADTEST_BALLS) || 3;

interface ClientMetric {
  id: number;
  received: Map<number, number>;
  errors: number;
}

async function runLoadTest() {
  console.log(`Starting Krikbuzz Live WebSocket load test`);
  console.log(`Target: ${BASE_WS} | Clients: ${CLIENT_COUNT} | Balls to observe: ${WAIT_BALLS}`);

  const baseHttp = BASE_WS.replace(/^ws/, 'http').split('/ws')[0];
  const latestRes = await fetch(`${baseHttp}/api/matches/demo`);
  if (!latestRes.ok) {
    throw new Error(`Server not reachable at ${baseHttp} (status ${latestRes.status})`);
  }
  const latestJson = (await latestRes.json()) as { match: { latestSeq: number } };
  const startSince = latestJson.match.latestSeq;

  const sockets: WebSocket[] = [];
  const metrics: ClientMetric[] = [];
  const firstSeenBySeq = new Map<number, number>();
  const targetSeqs = new Set<number>();

  await new Promise<void>((resolve, reject) => {
    let opened = 0;
    for (let i = 0; i < CLIENT_COUNT; i++) {
      const m: ClientMetric = { id: i + 1, received: new Map(), errors: 0 };
      metrics.push(m);
      const ws = new WebSocket(`${BASE_WS}&since=${startSince}`);
      sockets.push(ws);

      ws.on('open', () => {
        opened += 1;
        if (opened === CLIENT_COUNT) resolve();
      });

      ws.on('message', (data) => {
        const now = Date.now();
        try {
          const msg = JSON.parse(data.toString()) as { type: string; seq?: number };
          if (msg.type === 'ball' && typeof msg.seq === 'number' && msg.seq > startSince) {
            if (!firstSeenBySeq.has(msg.seq)) {
              firstSeenBySeq.set(msg.seq, now);
              targetSeqs.add(msg.seq);
            }
            if (!m.received.has(msg.seq)) {
              m.received.set(msg.seq, now);
            }
          }
        } catch {
          m.errors += 1;
        }
      });

      ws.on('error', () => {
        m.errors += 1;
      });
    }

    setTimeout(() => {
      if (opened < CLIENT_COUNT) {
        reject(new Error(`Only ${opened}/${CLIENT_COUNT} sockets opened within 10s.`));
      }
    }, 10_000);
  });

  console.log(`All ${CLIENT_COUNT} WebSocket clients connected! Waiting for ${WAIT_BALLS} live balls...`);

  await new Promise<void>((resolve) => {
    const deadline = Date.now() + WAIT_BALLS * 5000 + 8000;
    const poll = setInterval(() => {
      const completeSeqs = Array.from(targetSeqs).filter((seq) =>
        metrics.every((m) => m.received.has(seq))
      );
      if (completeSeqs.length >= WAIT_BALLS || Date.now() >= deadline) {
        clearInterval(poll);
        resolve();
      }
    }, 200);
  });

  const observedSeqs = Array.from(targetSeqs).sort((a, b) => a - b).slice(0, WAIT_BALLS);
  let maxSpreadMs = 0;
  let allDelivered = true;

  for (const seq of observedSeqs) {
    const arrivalTimes = metrics
      .map((m) => m.received.get(seq))
      .filter((t): t is number => t !== undefined);
    const missing = CLIENT_COUNT - arrivalTimes.length;
    const minT = Math.min(...arrivalTimes);
    const maxT = Math.max(...arrivalTimes);
    const spreadMs = maxT - minT;
    maxSpreadMs = Math.max(maxSpreadMs, spreadMs);
    if (missing > 0 || spreadMs > 1000) allDelivered = false;
    console.log(
      `Ball #${seq}: ${arrivalTimes.length}/${CLIENT_COUNT} clients received | fan-out spread: ${spreadMs}ms`
    );
  }

  for (const ws of sockets) ws.close();

  const totalErrors = metrics.reduce((sum, m) => sum + m.errors, 0);
  console.log(`Errors: ${totalErrors} | Max fan-out spread: ${maxSpreadMs}ms`);

  if (observedSeqs.length < WAIT_BALLS || !allDelivered || totalErrors > 0) {
    process.exitCode = 1;
    console.log('FAIL: Did not deliver all balls to all clients within 1000ms.');
  } else {
    console.log('PASS: All 50 clients received every live ball within 1 second.');
  }
}

runLoadTest().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
