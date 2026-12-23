import type { BallEventType, BallRecord, MatchSummary } from '../shared/types.ts';
import type { AiService } from './ai.ts';
import {
  buildForcedDelivery,
  generateRandomDelivery,
} from './cricket.ts';
import type { KrikbuzzDb } from './db.ts';
import type { MatchWsHub } from './wsHub.ts';

export class MatchSimulator {
  private readonly db: KrikbuzzDb;
  private readonly wsHub: MatchWsHub;
  private readonly ai: AiService;
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private readonly enableCommentary: boolean;

  constructor(options: {
    db: KrikbuzzDb;
    wsHub: MatchWsHub;
    ai: AiService;
    intervalMs?: number;
    enableCommentary?: boolean;
  }) {
    this.db = options.db;
    this.wsHub = options.wsHub;
    this.ai = options.ai;
    // Always keep interval <= 3000ms for demo requirement (default 2500ms)
    const envInterval = Number(process.env.SIMULATION_INTERVAL_MS);
    const configured =
      options.intervalMs ??
      (Number.isFinite(envInterval) && envInterval >= 500 ? envInterval : 2500);
    this.intervalMs = Math.min(2800, Math.max(500, configured));
    this.enableCommentary = options.enableCommentary ?? true;
  }

  start(): void {
    if (this.timer) return;
    // Emit an initial delivery right away if the demo match has zero balls
    if (this.db.getLatestSeq('demo') === 0) {
      this.simulateDelivery('demo');
    }
    this.timer = setInterval(() => {
      const matches = this.db.listMatchRows();
      for (const match of matches) {
        if (match.is_auto_simulating === 1) {
          try {
            this.simulateDelivery(match.id);
          } catch (err) {
            console.error(`Auto-simulation failed for ${match.id}:`, err);
          }
        }
      }
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  simulateDelivery(
    matchId: string,
    forced?: { eventType?: BallEventType; runs?: number }
  ): { ball: BallRecord; match: MatchSummary } {
    const outcome = forced?.eventType
      ? buildForcedDelivery(forced.eventType, forced.runs)
      : generateRandomDelivery();

    // 1. Atomically persist ball & score completed over predictions in SQLite
    const { ball, match, scoredOver } = this.db.recordDelivery(matchId, outcome);

    // 2. Immediately push live ball to all connected WebSocket clients (zero AI blocking!)
    this.wsHub.broadcastBall(matchId, ball, match.scoreboard);

    // 3. Push live leaderboard update if an over just completed
    if (scoredOver) {
      const leaderboard = this.db.getLeaderboard(matchId);
      this.wsHub.broadcastLeaderboard(matchId, leaderboard, scoredOver);
    }

    // 4. Fire-and-forget Gemini commentary generation — never blocks the live feed
    if (this.enableCommentary) {
      void this.generateAndBroadcastCommentary(
        matchId,
        ball,
        match.scoreboard.battingTeam,
        match.scoreboard.bowlingTeam
      );
    }

    return { ball, match };
  }

  private async generateAndBroadcastCommentary(
    matchId: string,
    ball: BallRecord,
    battingTeam: string,
    bowlingTeam: string
  ): Promise<void> {
    if (!this.ai.isConfigured()) {
      this.db.updateBallCommentary(matchId, ball.seq, null, 'unavailable');
      this.wsHub.broadcastCommentary(matchId, ball.seq, null, 'unavailable');
      return;
    }

    try {
      const commentary = await this.ai.generateBallCommentary(
        ball,
        battingTeam,
        bowlingTeam
      );
      this.db.updateBallCommentary(matchId, ball.seq, commentary, 'ready');
      this.wsHub.broadcastCommentary(matchId, ball.seq, commentary, 'ready');
    } catch {
      this.db.updateBallCommentary(matchId, ball.seq, null, 'unavailable');
      this.wsHub.broadcastCommentary(matchId, ball.seq, null, 'unavailable');
    }
  }
}
