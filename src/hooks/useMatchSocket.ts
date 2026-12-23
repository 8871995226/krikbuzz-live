import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BallRecord,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  Scoreboard,
  ServerWsMessage,
} from '../../shared/types.ts';
import { api } from '../api.ts';

export type WsConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface ScoredOverNotice {
  innings: 1 | 2;
  over: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
  scoredCount: number;
  timestamp: number;
}

export function useMatchSocket(matchId: string) {
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [connectedFans, setConnectedFans] = useState(0);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('connecting');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastSeq, setLastSeq] = useState(0);
  const [scoredNotice, setScoredNotice] = useState<ScoredOverNotice | null>(null);

  const lastSeqRef = useRef(0);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef(false);

  const mergeBallIdempotent = useCallback((incoming: BallRecord) => {
    setBalls((prev) => {
      if (prev.some((b) => b.seq === incoming.seq)) {
        return prev;
      }
      const next = [...prev, incoming].sort((a, b) => a.seq - b.seq);
      return next.slice(-80);
    });
    if (incoming.seq > lastSeqRef.current) {
      lastSeqRef.current = incoming.seq;
      setLastSeq(incoming.seq);
    }
  }, []);

  const mergeChatIdempotent = useCallback((incoming: ChatMessage) => {
    setChat((prev) => {
      if (prev.some((m) => m.id === incoming.id)) return prev;
      return [...prev, incoming].slice(-80);
    });
  }, []);

  const refreshDetail = useCallback(async () => {
    try {
      setError(null);
      const data = await api.getMatchDetail(matchId);
      if (unmountedRef.current) return;
      setMatch(data.match);
      setScoreboard(data.scoreboard);
      setBalls(data.recentBalls);
      const maxSeq =
        data.recentBalls.length > 0
          ? Math.max(...data.recentBalls.map((b) => b.seq))
          : data.match.latestSeq;
      lastSeqRef.current = maxSeq;
      setLastSeq(maxSeq);
      setLeaderboard(data.leaderboard);
      setChat(data.chat);
      setConnectedFans(data.connectedFans);
      setAiConfigured(data.aiConfigured);
      setLoading(false);
    } catch (err) {
      if (unmountedRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load match data.');
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    unmountedRef.current = false;
    setLoading(true);
    setBalls([]);
    setChat([]);
    setLeaderboard([]);
    setScoredNotice(null);
    lastSeqRef.current = 0;
    setLastSeq(0);

    let cancelled = false;

    const connectWs = () => {
      if (cancelled || unmountedRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const since = lastSeqRef.current;
      const wsUrl = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;

      setWsStatus(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');
      const ws = new WebSocket(wsUrl);
      socketRef.current = ws;

      ws.onopen = () => {
        if (cancelled) {
          ws.close();
          return;
        }
        reconnectAttemptRef.current = 0;
        setWsStatus('live');
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const msg = JSON.parse(event.data) as ServerWsMessage;
          if (msg.type === 'match_state') {
            setMatch(msg.match);
            setScoreboard(msg.scoreboard);
            setConnectedFans(msg.connectedFans);
          } else if (msg.type === 'ball') {
            mergeBallIdempotent(msg.ball);
            setScoreboard(msg.scoreboard);
            setMatch((prev) =>
              prev
                ? {
                    ...prev,
                    latestSeq: Math.max(prev.latestSeq, msg.seq),
                    scoreboard: msg.scoreboard,
                  }
                : prev
            );
          } else if (msg.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === msg.seq
                  ? {
                      ...b,
                      commentary: msg.commentary,
                      commentaryStatus: msg.commentaryStatus,
                    }
                  : b
              )
            );
          } else if (msg.type === 'chat') {
            mergeChatIdempotent(msg.message);
          } else if (msg.type === 'leaderboard') {
            setLeaderboard(msg.leaderboard);
            if (msg.scoredOver) {
              setScoredNotice({
                ...msg.scoredOver,
                timestamp: Date.now(),
              });
            }
          } else if (msg.type === 'presence') {
            setConnectedFans(msg.connectedFans);
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        if (cancelled || unmountedRef.current) return;
        setWsStatus('reconnecting');
        const delay = Math.min(8000, 600 * Math.pow(1.6, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    void refreshDetail().then(() => {
      if (!cancelled) {
        connectWs();
      }
    });

    return () => {
      cancelled = true;
      unmountedRef.current = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
    };
  }, [matchId, refreshDetail, mergeBallIdempotent, mergeChatIdempotent]);

  return {
    match,
    setMatch,
    scoreboard,
    setScoreboard,
    balls,
    leaderboard,
    setLeaderboard,
    chat,
    mergeChatIdempotent,
    connectedFans,
    aiConfigured,
    wsStatus,
    loading,
    error,
    lastSeq,
    scoredNotice,
    refreshDetail,
  };
}
