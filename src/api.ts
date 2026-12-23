import type {
  BallEventType,
  BallRecord,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionRecord,
  PublicUser,
  Scoreboard,
} from '../shared/types.ts';

export class ApiError extends Error {
  public readonly status: number;
  public readonly reason?: string;
  public readonly retryAfterMs?: number;

  constructor(
    message: string,
    status: number,
    extra?: { reason?: string; retryAfterMs?: number }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.reason = extra?.reason;
    this.retryAfterMs = extra?.retryAfterMs;
  }
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string'
        ? data.error
        : `Request failed with status ${res.status}`,
      res.status,
      {
        reason: typeof data.reason === 'string' ? data.reason : undefined,
        retryAfterMs:
          typeof data.retryAfterMs === 'number' ? data.retryAfterMs : undefined,
      }
    );
  }

  return data as T;
}

export interface MatchDetailResponse {
  match: MatchSummary & { connectedFans?: number };
  scoreboard: Scoreboard;
  recentBalls: BallRecord[];
  leaderboard: LeaderboardEntry[];
  chat: ChatMessage[];
  connectedFans: number;
  aiConfigured: boolean;
}

export const api = {
  health: () => apiFetch<{ status: string }>('/api/health'),

  signup: (email: string, password: string, name: string) =>
    apiFetch<{ token: string; user: PublicUser }>('/api/auth/signup', {
      method: 'POST',
      body: { email, password, name },
    }),

  login: (email: string, password: string) =>
    apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    }),

  adminStatus: () =>
    apiFetch<{ canClaimInitialAdmin: boolean; adminConfigured: boolean }>(
      '/api/auth/admin-status'
    ),

  claimAdmin: (email: string, password: string, name: string) =>
    apiFetch<{ token: string; user: PublicUser }>('/api/auth/claim-admin', {
      method: 'POST',
      body: { email, password, name },
    }),

  listMatches: () =>
    apiFetch<{ matches: Array<MatchSummary & { connectedFans?: number }> }>(
      '/api/matches'
    ),

  getMatchDetail: (matchId: string) =>
    apiFetch<MatchDetailResponse>(`/api/matches/${encodeURIComponent(matchId)}`),

  getBallsSince: (matchId: string, since: number) =>
    apiFetch<{ balls: BallRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
    ),

  getLeaderboard: (matchId: string) =>
    apiFetch<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),

  getMyPredictions: (matchId: string, token: string) =>
    apiFetch<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { token }
    ),

  submitPrediction: (
    matchId: string,
    token: string,
    payload: { innings: 1 | 2; over: number; bucket: PredictionBucket }
  ) =>
    apiFetch<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { method: 'POST', token, body: payload }
    ),

  sendChat: (matchId: string, token: string, text: string) =>
    apiFetch<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { method: 'POST', token, body: { text } }
    ),

  askMatch: (matchId: string, question: string) =>
    apiFetch<{ answer: string }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      { method: 'POST', body: { question } }
    ),

  simulateBall: (
    matchId: string,
    token: string,
    payload?: { eventType?: BallEventType; runs?: number }
  ) =>
    apiFetch<{ ball: BallRecord; scoreboard: Scoreboard }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: 'POST', token, body: payload ?? {} }
    ),

  controlSimulator: (
    matchId: string,
    token: string,
    action: 'pause' | 'resume' | 'reset_cycle'
  ) =>
    apiFetch<{ match: MatchSummary }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulator/control`,
      { method: 'POST', token, body: { action } }
    ),
};
