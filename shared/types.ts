export type UserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export type BallEventType =
  | 'DOT'
  | 'RUN'
  | 'FOUR'
  | 'SIX'
  | 'WICKET'
  | 'WIDE'
  | 'NO_BALL';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface Scoreboard {
  innings: 1 | 2;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  innings1Summary: string | null;
  statusText: string;
  cycle: number;
  lastSix: string[];
  currentOverNumber: number;
  currentOverStarted: boolean;
  nextPredictableOver: number;
  currentBatter: string;
  currentBowler: string;
  extras: number;
  maxOvers: number;
}

export interface BallRecord {
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  overLabel: string;
  isLegal: boolean;
  eventType: BallEventType;
  runsOffBat: number;
  extraRuns: number;
  totalBallRuns: number;
  scoreRuns: number;
  scoreWickets: number;
  legalBallsTotal: number;
  batter: string;
  bowler: string;
  commentary: string | null;
  commentaryStatus: 'pending' | 'ready' | 'unavailable';
  createdAt: string;
}

export interface MatchSummary {
  id: string;
  title: string;
  shortTitle: string;
  format: string;
  venue: string;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  status: 'live' | 'upcoming' | 'completed';
  maxOvers: number;
  isAutoSimulating: boolean;
  latestSeq: number;
  scoreboard: Scoreboard;
  updatedAt: string;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  cycle: number;
  userId: string;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number | null;
  status: 'pending' | 'scored';
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  userName: string;
  totalPoints: number;
  predictionsCount: number;
  exactHits: number;
  closeHits: number;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
}

export type ServerWsMessage =
  | {
      type: 'match_state';
      matchId: string;
      scoreboard: Scoreboard;
      match: MatchSummary;
      connectedFans: number;
    }
  | {
      type: 'ball';
      seq: number;
      matchId: string;
      ball: BallRecord;
      scoreboard: Scoreboard;
      replayed?: boolean;
    }
  | {
      type: 'commentary';
      matchId: string;
      seq: number;
      commentary: string | null;
      commentaryStatus: 'ready' | 'unavailable';
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessage;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      leaderboard: LeaderboardEntry[];
      scoredOver?: {
        innings: 1 | 2;
        over: number;
        actualRuns: number;
        actualBucket: PredictionBucket;
        scoredCount: number;
      };
    }
  | {
      type: 'presence';
      matchId: string;
      connectedFans: number;
    };
