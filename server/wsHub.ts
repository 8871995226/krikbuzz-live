import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  BallRecord,
  ChatMessage,
  LeaderboardEntry,
  PredictionBucket,
  Scoreboard,
  ServerWsMessage,
} from '../shared/types.ts';
import type { KrikbuzzDb } from './db.ts';

interface ClientState {
  ws: WebSocket;
  matchId: string;
  lastSentSeq: number;
  isAlive: boolean;
}

export class MatchWsHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientState>>();
  private readonly heartbeatTimer: NodeJS.Timeout;
  private readonly db: KrikbuzzDb;

  constructor(httpServer: HttpServer, db: KrikbuzzDb) {
    this.db = db;
    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      try {
        const url = new URL(req.url ?? '/', 'http://localhost');
        if (url.pathname !== '/ws') {
          return;
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          this.handleConnection(ws, req, url);
        });
      } catch {
        socket.destroy();
      }
    });

    this.heartbeatTimer = setInterval(() => {
      for (const clients of this.rooms.values()) {
        for (const client of clients) {
          if (!client.isAlive) {
            clients.delete(client);
            client.ws.terminate();
            continue;
          }
          client.isAlive = false;
          if (client.ws.readyState === WebSocket.OPEN) {
            client.ws.ping();
          }
        }
      }
    }, 25_000);
    this.heartbeatTimer.unref?.();
  }

  private handleConnection(ws: WebSocket, _req: IncomingMessage, url: URL): void {
    const matchId = (url.searchParams.get('matchId') ?? 'demo').trim();
    const rawSince = url.searchParams.get('since');
    const parsedSince =
      rawSince !== null && /^\d+$/.test(rawSince) ? Number(rawSince) : 0;

    const match = this.db.buildMatchSummary(matchId);
    if (!match) {
      ws.close(4004, 'Match not found');
      return;
    }

    const client: ClientState = {
      ws,
      matchId,
      lastSentSeq: Math.max(0, parsedSince),
      isAlive: true,
    };

    // 1. Send current match snapshot first
    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set<ClientState>();
      this.rooms.set(matchId, room);
    }

    const connectedFans = room.size + 1;
    this.safeSend(
      ws,
      JSON.stringify({
        type: 'match_state',
        matchId,
        scoreboard: match.scoreboard,
        match,
        connectedFans,
      } satisfies ServerWsMessage)
    );

    // 2. Synchronous atomic replay of all missed balls strictly in order.
    // Because Node.js is single-threaded and DatabaseSync is synchronous,
    // registering the client in the room immediately after this loop
    // guarantees zero missed deliveries and zero duplicates.
    this.replayMissedBalls(client, match.scoreboard);

    // 3. Register for live broadcasts
    room.add(client);
    this.broadcastPresence(matchId);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString()) as { type?: string; since?: number };
        if (msg.type === 'sync' && typeof msg.since === 'number' && Number.isInteger(msg.since) && msg.since >= 0) {
          client.lastSentSeq = Math.max(client.lastSentSeq, msg.since);
          const current = this.db.buildMatchSummary(matchId);
          if (current) {
            this.replayMissedBalls(client, current.scoreboard);
          }
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      const r = this.rooms.get(matchId);
      if (r) {
        r.delete(client);
        if (r.size === 0) {
          this.rooms.delete(matchId);
        } else {
          this.broadcastPresence(matchId);
        }
      }
    });

    ws.on('error', () => {
      const r = this.rooms.get(matchId);
      if (r) {
        r.delete(client);
      }
    });
  }

  private replayMissedBalls(client: ClientState, latestScoreboard: Scoreboard): void {
    const missed = this.db.getBallsSince(client.matchId, client.lastSentSeq);
    for (const ball of missed) {
      if (ball.seq <= client.lastSentSeq) continue;
      const payload: ServerWsMessage = {
        type: 'ball',
        seq: ball.seq,
        matchId: client.matchId,
        ball,
        scoreboard: latestScoreboard,
        replayed: true,
      };
      this.safeSend(client.ws, JSON.stringify(payload));
      client.lastSentSeq = ball.seq;
    }
  }

  private safeSend(ws: WebSocket, serialized: string): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }

  getConnectedCount(matchId: string): number {
    return this.rooms.get(matchId)?.size ?? 0;
  }

  broadcastPresence(matchId: string): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    const serialized = JSON.stringify({
      type: 'presence',
      matchId,
      connectedFans: room.size,
    } satisfies ServerWsMessage);
    for (const client of room) {
      this.safeSend(client.ws, serialized);
    }
  }

  broadcastBall(matchId: string, ball: BallRecord, scoreboard: Scoreboard): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    // Serialize once for all connected clients (low overhead for 50+ fans)
    const serialized = JSON.stringify({
      type: 'ball',
      seq: ball.seq,
      matchId,
      ball,
      scoreboard,
    } satisfies ServerWsMessage);

    for (const client of room) {
      if (ball.seq <= client.lastSentSeq) continue;
      this.safeSend(client.ws, serialized);
      client.lastSentSeq = ball.seq;
    }
  }

  broadcastCommentary(
    matchId: string,
    seq: number,
    commentary: string | null,
    commentaryStatus: 'ready' | 'unavailable'
  ): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    const serialized = JSON.stringify({
      type: 'commentary',
      matchId,
      seq,
      commentary,
      commentaryStatus,
    } satisfies ServerWsMessage);
    for (const client of room) {
      this.safeSend(client.ws, serialized);
    }
  }

  broadcastChat(matchId: string, message: ChatMessage): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    const serialized = JSON.stringify({
      type: 'chat',
      matchId,
      message,
    } satisfies ServerWsMessage);
    for (const client of room) {
      this.safeSend(client.ws, serialized);
    }
  }

  broadcastLeaderboard(
    matchId: string,
    leaderboard: LeaderboardEntry[],
    scoredOver?: {
      innings: 1 | 2;
      over: number;
      actualRuns: number;
      actualBucket: PredictionBucket;
      scoredCount: number;
    }
  ): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;
    const serialized = JSON.stringify({
      type: 'leaderboard',
      matchId,
      leaderboard,
      scoredOver,
    } satisfies ServerWsMessage);
    for (const client of room) {
      this.safeSend(client.ws, serialized);
    }
  }

  close(): void {
    clearInterval(this.heartbeatTimer);
    for (const clients of this.rooms.values()) {
      for (const client of clients) {
        client.ws.terminate();
      }
    }
    this.rooms.clear();
    this.wss.close();
  }
}
