import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  BallEventType,
  BallRecord,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionRecord,
  PublicUser,
  UserRole,
} from '../shared/types.ts';
import {
  computeScoreboardFromBalls,
  formatOvers,
  pickPlayers,
  scorePrediction,
  type ComputedBallOutcome,
} from './cricket.ts';

export interface DbUserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
}

interface MatchRow {
  id: string;
  title: string;
  short_title: string;
  format: string;
  venue: string;
  team_a: string;
  team_a_short: string;
  team_b: string;
  team_b_short: string;
  status: 'live' | 'upcoming' | 'completed';
  max_overs: number;
  is_auto_simulating: number;
  cycle: number;
  current_innings: 1 | 2;
  innings1_runs: number | null;
  innings1_wickets: number | null;
  innings1_legal_balls: number | null;
  status_text: string;
  updated_at: string;
}

interface BallRow {
  seq: number;
  match_id: string;
  cycle: number;
  innings: 1 | 2;
  over_num: number;
  ball_in_over: number;
  over_label: string;
  is_legal: number;
  event_type: BallEventType;
  runs_off_bat: number;
  extra_runs: number;
  total_ball_runs: number;
  score_runs: number;
  score_wickets: number;
  legal_balls_total: number;
  batter: string;
  bowler: string;
  commentary: string | null;
  commentary_status: 'pending' | 'ready' | 'unavailable';
  created_at: string;
}

interface PredictionRow {
  id: string;
  match_id: string;
  cycle: number;
  user_id: string;
  user_name: string;
  innings: 1 | 2;
  over_num: number;
  bucket: PredictionBucket;
  actual_runs: number | null;
  actual_bucket: PredictionBucket | null;
  points: number | null;
  status: 'pending' | 'scored';
  created_at: string;
}

interface ChatRow {
  id: string;
  match_id: string;
  user_id: string;
  user_name: string;
  user_role: UserRole;
  text: string;
  created_at: string;
}

function rowToBall(row: BallRow): BallRecord {
  return {
    seq: row.seq,
    matchId: row.match_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    overLabel: row.over_label,
    isLegal: row.is_legal === 1,
    eventType: row.event_type,
    runsOffBat: row.runs_off_bat,
    extraRuns: row.extra_runs,
    totalBallRuns: row.total_ball_runs,
    scoreRuns: row.score_runs,
    scoreWickets: row.score_wickets,
    legalBallsTotal: row.legal_balls_total,
    batter: row.batter,
    bowler: row.bowler,
    commentary: row.commentary,
    commentaryStatus: row.commentary_status,
    createdAt: row.created_at,
  };
}

function rowToPrediction(row: PredictionRow): PredictionRecord {
  return {
    id: row.id,
    matchId: row.match_id,
    cycle: row.cycle,
    userId: row.user_id,
    userName: row.user_name,
    innings: row.innings,
    over: row.over_num,
    bucket: row.bucket,
    actualRuns: row.actual_runs,
    actualBucket: row.actual_bucket,
    points: row.points,
    status: row.status,
    createdAt: row.created_at,
  };
}

function rowToChat(row: ChatRow): ChatMessage {
  return {
    id: row.id,
    matchId: row.match_id,
    userId: row.user_id,
    userName: row.user_name,
    userRole: row.user_role,
    text: row.text,
    createdAt: row.created_at,
  };
}

export class KrikbuzzDb {
  public readonly sqlite: DatabaseSync;

  constructor(dbPath?: string) {
    const resolvedPath =
      dbPath ??
      process.env.DB_PATH ??
      path.resolve(process.cwd(), 'data', 'krikbuzz.db');

    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }

    this.sqlite = new DatabaseSync(resolvedPath);
    this.initSchema();
    this.seedMatches();
  }

  private initSchema(): void {
    this.sqlite.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('fan', 'admin')) DEFAULT 'fan',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        short_title TEXT NOT NULL,
        format TEXT NOT NULL,
        venue TEXT NOT NULL,
        team_a TEXT NOT NULL,
        team_a_short TEXT NOT NULL,
        team_b TEXT NOT NULL,
        team_b_short TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('live', 'upcoming', 'completed')) DEFAULT 'live',
        max_overs INTEGER NOT NULL DEFAULT 20,
        is_auto_simulating INTEGER NOT NULL DEFAULT 0,
        cycle INTEGER NOT NULL DEFAULT 1,
        current_innings INTEGER NOT NULL DEFAULT 1 CHECK(current_innings IN (1, 2)),
        innings1_runs INTEGER,
        innings1_wickets INTEGER,
        innings1_legal_balls INTEGER,
        status_text TEXT NOT NULL DEFAULT '1st Innings Live',
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS balls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seq INTEGER NOT NULL,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
        over_num INTEGER NOT NULL,
        ball_in_over INTEGER NOT NULL,
        over_label TEXT NOT NULL,
        is_legal INTEGER NOT NULL CHECK(is_legal IN (0, 1)),
        event_type TEXT NOT NULL,
        runs_off_bat INTEGER NOT NULL,
        extra_runs INTEGER NOT NULL,
        total_ball_runs INTEGER NOT NULL,
        score_runs INTEGER NOT NULL,
        score_wickets INTEGER NOT NULL,
        legal_balls_total INTEGER NOT NULL,
        batter TEXT NOT NULL,
        bowler TEXT NOT NULL,
        commentary TEXT,
        commentary_status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        UNIQUE(match_id, seq),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
      CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, innings);

      CREATE TABLE IF NOT EXISTS predictions (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        cycle INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        innings INTEGER NOT NULL CHECK(innings IN (1, 2)),
        over_num INTEGER NOT NULL,
        bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
        actual_runs INTEGER,
        actual_bucket TEXT,
        points INTEGER,
        status TEXT NOT NULL CHECK(status IN ('pending', 'scored')) DEFAULT 'pending',
        created_at TEXT NOT NULL,
        UNIQUE(match_id, cycle, user_id, innings, over_num),
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_predictions_match_over ON predictions(match_id, cycle, innings, over_num);

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, created_at);
    `);
  }

  private seedMatches(): void {
    const now = new Date().toISOString();
    const insertMatch = this.sqlite.prepare(`
      INSERT OR IGNORE INTO matches (
        id, title, short_title, format, venue,
        team_a, team_a_short, team_b, team_b_short,
        status, max_overs, is_auto_simulating, cycle, current_innings,
        status_text, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertMatch.run(
      'demo',
      'India XI vs Australia XI',
      'IND vs AUS',
      'T20 Demo',
      'M. Chinnaswamy Stadium, Bengaluru',
      'India XI',
      'IND',
      'Australia XI',
      'AUS',
      'live',
      20,
      1,
      1,
      1,
      '1st Innings · Auto-simulating live',
      now
    );

    insertMatch.run(
      'eng-sa-t20',
      'England XI vs South Africa XI',
      'ENG vs SA',
      'T20 Series',
      'Lord’s Cricket Ground, London',
      'England XI',
      'ENG',
      'South Africa XI',
      'SA',
      'live',
      20,
      0,
      1,
      1,
      'Ready · Manual admin simulation',
      now
    );
  }

  // ---- Users ----

  createUser(params: {
    email: string;
    name: string;
    passwordHash: string;
    role: UserRole;
  }): PublicUser {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const normalizedEmail = params.email.trim().toLowerCase();

    this.sqlite
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, normalizedEmail, params.name.trim(), params.passwordHash, params.role, createdAt);

    return {
      id,
      email: normalizedEmail,
      name: params.name.trim(),
      role: params.role,
      createdAt,
    };
  }

  findUserByEmail(email: string): DbUserRow | undefined {
    const normalized = email.trim().toLowerCase();
    return this.sqlite
      .prepare(`SELECT * FROM users WHERE email = ?`)
      .get(normalized) as DbUserRow | undefined;
  }

  findUserById(id: string): PublicUser | undefined {
    const row = this.sqlite
      .prepare(`SELECT id, email, name, role, created_at FROM users WHERE id = ?`)
      .get(id) as Omit<DbUserRow, 'password_hash'> | undefined;
    if (!row) return undefined;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      createdAt: row.created_at,
    };
  }

  countAdmins(): number {
    const row = this.sqlite
      .prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'`)
      .get() as { cnt: number };
    return row.cnt;
  }

  promoteUserToAdmin(userId: string): PublicUser | undefined {
    this.sqlite
      .prepare(`UPDATE users SET role = 'admin' WHERE id = ?`)
      .run(userId);
    return this.findUserById(userId);
  }

  // ---- Matches & Balls ----

  getMatchRow(matchId: string): MatchRow | undefined {
    return this.sqlite
      .prepare(`SELECT * FROM matches WHERE id = ?`)
      .get(matchId) as MatchRow | undefined;
  }

  listMatchRows(): MatchRow[] {
    return this.sqlite
      .prepare(`SELECT * FROM matches ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, id ASC`)
      .all() as unknown as MatchRow[];
  }

  getLatestSeq(matchId: string): number {
    const row = this.sqlite
      .prepare(`SELECT COALESCE(MAX(seq), 0) as max_seq FROM balls WHERE match_id = ?`)
      .get(matchId) as { max_seq: number };
    return row.max_seq;
  }

  getBallsSince(matchId: string, sinceSeq: number): BallRecord[] {
    const rows = this.sqlite
      .prepare(
        `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC`
      )
      .all(matchId, sinceSeq) as unknown as BallRow[];
    return rows.map(rowToBall);
  }

  getCycleBalls(matchId: string, cycle: number): BallRecord[] {
    const rows = this.sqlite
      .prepare(
        `SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC`
      )
      .all(matchId, cycle) as unknown as BallRow[];
    return rows.map(rowToBall);
  }

  getRecentBalls(matchId: string, limit = 25): BallRecord[] {
    const rows = this.sqlite
      .prepare(
        `SELECT * FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT ?`
      )
      .all(matchId, limit) as unknown as BallRow[];
    return rows.reverse().map(rowToBall);
  }

  buildMatchSummary(matchId: string): MatchSummary | undefined {
    const row = this.getMatchRow(matchId);
    if (!row) return undefined;
    const cycleBalls = this.getCycleBalls(row.id, row.cycle);
    const latestSeq = this.getLatestSeq(row.id);

    const scoreboard = computeScoreboardFromBalls({
      matchId: row.id,
      teamA: row.team_a,
      teamB: row.team_b,
      maxOvers: row.max_overs,
      cycle: row.cycle,
      currentInnings: row.current_innings,
      innings1Runs: row.innings1_runs,
      innings1Wickets: row.innings1_wickets,
      innings1LegalBalls: row.innings1_legal_balls,
      cycleBalls,
      lastStatusText: row.status_text,
    });

    return {
      id: row.id,
      title: row.title,
      shortTitle: row.short_title,
      format: row.format,
      venue: row.venue,
      teamA: row.team_a,
      teamAShort: row.team_a_short,
      teamB: row.team_b,
      teamBShort: row.team_b_short,
      status: row.status,
      maxOvers: row.max_overs,
      isAutoSimulating: row.is_auto_simulating === 1,
      latestSeq,
      scoreboard,
      updatedAt: row.updated_at,
    };
  }

  listMatches(): MatchSummary[] {
    return this.listMatchRows()
      .map((r) => this.buildMatchSummary(r.id))
      .filter((m): m is MatchSummary => Boolean(m));
  }

  setAutoSimulating(matchId: string, enabled: boolean): MatchSummary | undefined {
    this.sqlite
      .prepare(`UPDATE matches SET is_auto_simulating = ?, updated_at = ? WHERE id = ?`)
      .run(enabled ? 1 : 0, new Date().toISOString(), matchId);
    return this.buildMatchSummary(matchId);
  }

  recordDelivery(
    matchId: string,
    outcome: ComputedBallOutcome
  ): {
    ball: BallRecord;
    match: MatchSummary;
    scoredOver?: {
      innings: 1 | 2;
      over: number;
      actualRuns: number;
      actualBucket: PredictionBucket;
      scoredCount: number;
    };
  } {
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const row = this.getMatchRow(matchId);
      if (!row) {
        throw new Error(`Match not found: ${matchId}`);
      }

      const cycleBalls = this.getCycleBalls(matchId, row.cycle);
      const currentInnings = row.current_innings;
      const battingTeam = currentInnings === 1 ? row.team_a : row.team_b;
      const bowlingTeam = currentInnings === 1 ? row.team_b : row.team_a;

      const inningsBalls = cycleBalls.filter((b) => b.innings === currentInnings);
      let currentRuns = 0;
      let currentWickets = 0;
      let currentLegalBalls = 0;

      for (const b of inningsBalls) {
        currentRuns += b.totalBallRuns;
        if (b.eventType === 'WICKET') currentWickets += 1;
        if (b.isLegal) currentLegalBalls += 1;
      }

      const overNum = Math.floor(currentLegalBalls / 6) + 1;
      const { batter, bowler } = pickPlayers(
        battingTeam,
        bowlingTeam,
        currentWickets,
        overNum
      );

      const newRuns = currentRuns + outcome.totalBallRuns;
      const newWickets = currentWickets + (outcome.isWicket ? 1 : 0);
      const newLegalBalls = currentLegalBalls + (outcome.isLegal ? 1 : 0);
      const ballInOver = outcome.isLegal
        ? ((newLegalBalls - 1) % 6) + 1
        : (currentLegalBalls % 6);
      const overLabel = outcome.isLegal
        ? formatOvers(newLegalBalls)
        : `${Math.floor(currentLegalBalls / 6)}.${(currentLegalBalls % 6) || 0}+`;

      const nextSeq = this.getLatestSeq(matchId) + 1;
      const now = new Date().toISOString();

      this.sqlite
        .prepare(
          `INSERT INTO balls (
            seq, match_id, cycle, innings, over_num, ball_in_over, over_label,
            is_legal, event_type, runs_off_bat, extra_runs, total_ball_runs,
            score_runs, score_wickets, legal_balls_total, batter, bowler,
            commentary, commentary_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          nextSeq,
          matchId,
          row.cycle,
          currentInnings,
          overNum,
          ballInOver,
          overLabel,
          outcome.isLegal ? 1 : 0,
          outcome.eventType,
          outcome.runsOffBat,
          outcome.extraRuns,
          outcome.totalBallRuns,
          newRuns,
          newWickets,
          newLegalBalls,
          batter,
          bowler,
          null,
          'pending',
          now
        );

      // Score predictions if this legal ball completed the over
      let scoredOver:
        | {
            innings: 1 | 2;
            over: number;
            actualRuns: number;
            actualBucket: PredictionBucket;
            scoredCount: number;
          }
        | undefined;

      const overJustCompleted = outcome.isLegal && newLegalBalls % 6 === 0;
      if (overJustCompleted) {
        const overRunsRow = this.sqlite
          .prepare(
            `SELECT COALESCE(SUM(total_ball_runs), 0) as total
             FROM balls
             WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?`
          )
          .get(matchId, row.cycle, currentInnings, overNum) as { total: number };
        const actualRuns = overRunsRow.total;

        const pendingPreds = this.sqlite
          .prepare(
            `SELECT * FROM predictions
             WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND status = 'pending'`
          )
          .all(matchId, row.cycle, currentInnings, overNum) as unknown as PredictionRow[];

        const updatePred = this.sqlite.prepare(
          `UPDATE predictions
           SET actual_runs = ?, actual_bucket = ?, points = ?, status = 'scored'
           WHERE id = ?`
        );

        let actualBucket: PredictionBucket =
          actualRuns <= 5 ? '0-5' : actualRuns <= 10 ? '6-10' : '11+';

        for (const p of pendingPreds) {
          const scored = scorePrediction(p.bucket, actualRuns);
          actualBucket = scored.actualBucket;
          updatePred.run(actualRuns, scored.actualBucket, scored.points, p.id);
        }

        scoredOver = {
          innings: currentInnings,
          over: overNum,
          actualRuns,
          actualBucket,
          scoredCount: pendingPreds.length,
        };
      }

      // Check innings/match transitions to keep the demo match running indefinitely
      const maxLegalBalls = row.max_overs * 6;
      const inningsFinished = newWickets >= 10 || newLegalBalls >= maxLegalBalls;

      let nextCycle = row.cycle;
      let nextInnings: 1 | 2 = currentInnings;
      let nextInn1Runs = row.innings1_runs;
      let nextInn1Wkts = row.innings1_wickets;
      let nextInn1Legal = row.innings1_legal_balls;
      let nextStatusText =
        currentInnings === 1
          ? `1st Innings · Over ${Math.floor(newLegalBalls / 6) + 1}`
          : row.innings1_runs !== null
            ? `${row.team_b_short} need ${Math.max(0, row.innings1_runs + 1 - newRuns)} runs from ${Math.max(0, maxLegalBalls - newLegalBalls)} balls`
            : '2nd Innings Live';

      if (currentInnings === 1 && inningsFinished) {
        nextInnings = 2;
        nextInn1Runs = newRuns;
        nextInn1Wkts = newWickets;
        nextInn1Legal = newLegalBalls;
        nextStatusText = `Innings break complete · Target ${newRuns + 1}`;
      } else if (
        currentInnings === 2 &&
        (inningsFinished ||
          (row.innings1_runs !== null && newRuns >= row.innings1_runs + 1))
      ) {
        const winner =
          row.innings1_runs !== null && newRuns >= row.innings1_runs + 1
            ? `${row.team_b_short} won by ${10 - newWickets} wkts`
            : row.innings1_runs !== null && newRuns === row.innings1_runs
              ? 'Match tied'
              : `${row.team_a_short} won by ${(row.innings1_runs ?? 0) - newRuns} runs`;
        nextCycle = row.cycle + 1;
        nextInnings = 1;
        nextInn1Runs = null;
        nextInn1Wkts = null;
        nextInn1Legal = null;
        nextStatusText = `Previous: ${winner} · Cycle ${nextCycle} live`;
      }

      this.sqlite
        .prepare(
          `UPDATE matches
           SET cycle = ?, current_innings = ?,
               innings1_runs = ?, innings1_wickets = ?, innings1_legal_balls = ?,
               status_text = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          nextCycle,
          nextInnings,
          nextInn1Runs,
          nextInn1Wkts,
          nextInn1Legal,
          nextStatusText,
          now,
          matchId
        );

      const insertedRow = this.sqlite
        .prepare(`SELECT * FROM balls WHERE match_id = ? AND seq = ?`)
        .get(matchId, nextSeq) as unknown as BallRow;

      this.sqlite.exec('COMMIT');

      const updatedMatch = this.buildMatchSummary(matchId)!;
      return {
        ball: rowToBall(insertedRow),
        match: updatedMatch,
        scoredOver,
      };
    } catch (err) {
      this.sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  updateBallCommentary(
    matchId: string,
    seq: number,
    commentary: string | null,
    status: 'ready' | 'unavailable'
  ): void {
    this.sqlite
      .prepare(
        `UPDATE balls SET commentary = ?, commentary_status = ? WHERE match_id = ? AND seq = ?`
      )
      .run(commentary, status, matchId, seq);
  }

  resetMatchCycle(matchId: string): MatchSummary | undefined {
    const row = this.getMatchRow(matchId);
    if (!row) return undefined;
    const nextCycle = row.cycle + 1;
    this.sqlite
      .prepare(
        `UPDATE matches
         SET cycle = ?, current_innings = 1,
             innings1_runs = NULL, innings1_wickets = NULL, innings1_legal_balls = NULL,
             status_text = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextCycle, `Fresh cycle ${nextCycle} · 1st Innings`, new Date().toISOString(), matchId);
    return this.buildMatchSummary(matchId);
  }

  // ---- Predictions & Leaderboard ----

  createPrediction(params: {
    matchId: string;
    cycle: number;
    userId: string;
    userName: string;
    innings: 1 | 2;
    over: number;
    bucket: PredictionBucket;
  }): PredictionRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.sqlite
      .prepare(
        `INSERT INTO predictions (
          id, match_id, cycle, user_id, user_name, innings, over_num, bucket,
          status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(
        id,
        params.matchId,
        params.cycle,
        params.userId,
        params.userName,
        params.innings,
        params.over,
        params.bucket,
        now
      );

    return {
      id,
      matchId: params.matchId,
      cycle: params.cycle,
      userId: params.userId,
      userName: params.userName,
      innings: params.innings,
      over: params.over,
      bucket: params.bucket,
      actualRuns: null,
      actualBucket: null,
      points: null,
      status: 'pending',
      createdAt: now,
    };
  }

  getUserPredictions(matchId: string, userId: string): PredictionRecord[] {
    const rows = this.sqlite
      .prepare(
        `SELECT * FROM predictions
         WHERE match_id = ? AND user_id = ?
         ORDER BY created_at DESC LIMIT 30`
      )
      .all(matchId, userId) as unknown as PredictionRow[];
    return rows.map(rowToPrediction);
  }

  getLeaderboard(matchId: string): LeaderboardEntry[] {
    const rows = this.sqlite
      .prepare(
        `SELECT
           user_id,
           user_name,
           COALESCE(SUM(COALESCE(points, 0)), 0) as total_points,
           COUNT(*) as predictions_count,
           SUM(CASE WHEN points = 10 THEN 1 ELSE 0 END) as exact_hits,
           SUM(CASE WHEN points = 3 THEN 1 ELSE 0 END) as close_hits
         FROM predictions
         WHERE match_id = ?
         GROUP BY user_id, user_name
         ORDER BY total_points DESC, exact_hits DESC, predictions_count ASC, user_name ASC`
      )
      .all(matchId) as unknown as Array<{
      user_id: string;
      user_name: string;
      total_points: number;
      predictions_count: number;
      exact_hits: number;
      close_hits: number;
    }>;

    return rows.map((r, index) => ({
      rank: index + 1,
      userId: r.user_id,
      userName: r.user_name,
      totalPoints: r.total_points,
      predictionsCount: r.predictions_count,
      exactHits: r.exact_hits,
      closeHits: r.close_hits,
    }));
  }

  // ---- Chat ----

  createChatMessage(params: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: UserRole;
    text: string;
  }): ChatMessage {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    this.sqlite
      .prepare(
        `INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.matchId,
        params.userId,
        params.userName,
        params.userRole,
        params.text,
        createdAt
      );

    return {
      id,
      matchId: params.matchId,
      userId: params.userId,
      userName: params.userName,
      userRole: params.userRole,
      text: params.text,
      createdAt,
    };
  }

  getChatMessages(matchId: string, limit = 50): ChatMessage[] {
    const rows = this.sqlite
      .prepare(
        `SELECT * FROM chat_messages
         WHERE match_id = ?
         ORDER BY created_at DESC LIMIT ?`
      )
      .all(matchId, limit) as unknown as ChatRow[];
    return rows.reverse().map(rowToChat);
  }

  close(): void {
    this.sqlite.close();
  }
}
