import { useCallback, useEffect, useState } from 'react';
import { Lock, CheckCircle2 } from 'lucide-react';
import type {
  PredictionBucket,
  PredictionRecord,
  PublicUser,
  Scoreboard,
} from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';
import type { ScoredOverNotice } from '../hooks/useMatchSocket.ts';

interface PredictionsPanelProps {
  matchId: string;
  scoreboard: Scoreboard;
  user: PublicUser | null;
  token: string | null;
  scoredNotice: ScoredOverNotice | null;
  onOpenAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0–5', hint: 'Tight over' },
  { value: '6-10', label: '6–10', hint: 'Par over' },
  { value: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionsPanel({
  matchId,
  scoreboard,
  user,
  token,
  scoredNotice,
  onOpenAuth,
}: PredictionsPanelProps) {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const targetInnings = scoreboard.innings;
  const targetOver = Math.min(scoreboard.maxOvers, scoreboard.nextPredictableOver);
  const overInProgress = scoreboard.currentOverStarted;

  const fetchMine = useCallback(async () => {
    if (!token) {
      setPredictions([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api.getMyPredictions(matchId, token);
      setPredictions(res.predictions);
    } catch {
      // Keep UI responsive
    } finally {
      setLoading(false);
    }
  }, [matchId, token]);

  useEffect(() => {
    void fetchMine();
  }, [fetchMine, scoredNotice]);

  const existingForTarget = predictions.find(
    (p) =>
      p.cycle === scoreboard.cycle &&
      p.innings === targetInnings &&
      p.over === targetOver
  );

  const handleSubmit = async () => {
    if (!token) {
      onOpenAuth();
      return;
    }
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await api.submitPrediction(matchId, token, {
        innings: targetInnings,
        over: targetOver,
        bucket: selectedBucket,
      });
      setPredictions((prev) => [res.prediction, ...prev]);
      setFeedback({
        type: 'ok',
        text: `Locked ${res.prediction.bucket} runs for Over ${targetOver}.`,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setFeedback({ type: 'err', text: err.message });
      } else {
        setFeedback({ type: 'err', text: 'Failed to submit prediction.' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Over predictions"
      className="bg-white rounded-2xl border border-[var(--color-hairline)] p-5"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[var(--color-ink)] leading-tight">
            Predict Over {targetOver}
          </h2>
          <p className="text-xs text-[var(--color-muted)] mt-1">
            Innings {targetInnings} · 10 pts exact · 3 pts adjacent bucket
          </p>
        </div>
        {overInProgress && (
          <span className="inline-flex items-center gap-1 text-xs text-[var(--color-muted)] whitespace-nowrap shrink-0 pt-1">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            Over {scoreboard.currentOverNumber} locked
          </span>
        )}
      </div>

      {scoredNotice && (
        <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[var(--color-turf-soft)] text-xs text-[var(--color-turf)] font-medium">
          Over {scoredNotice.over} complete: {scoredNotice.actualRuns} runs ({scoredNotice.actualBucket}). {scoredNotice.scoredCount} {scoredNotice.scoredCount === 1 ? 'prediction' : 'predictions'} scored.
        </div>
      )}

      {existingForTarget ? (
        <div className="p-4 rounded-xl bg-[var(--color-canvas)] border border-[var(--color-hairline)] flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-[var(--color-turf)] shrink-0" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-medium text-[var(--color-ink)]">
              Your pick for Over {targetOver}: <span className="font-mono-tabular">{existingForTarget.bucket}</span> runs
            </p>
            <p className="text-xs text-[var(--color-muted)] mt-0.5">
              One prediction per fan per over. Scores update automatically after ball {targetOver}.6.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div
            role="radiogroup"
            aria-label={`Predicted runs for over ${targetOver}`}
            className="grid grid-cols-3 gap-2.5 mb-4"
          >
            {BUCKETS.map((b) => {
              const active = selectedBucket === b.value;
              return (
                <button
                  key={b.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSelectedBucket(b.value)}
                  className={`min-h-[60px] px-2 py-2.5 rounded-xl border text-center transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--color-turf)] border-[var(--color-turf)] text-white'
                      : 'bg-white border-[var(--color-hairline)] text-[var(--color-ink)] hover:border-[var(--color-turf)]'
                  }`}
                >
                  <div className="font-mono-tabular text-base font-semibold leading-tight">
                    {b.label}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 ${active ? 'text-white/85' : 'text-[var(--color-muted)]'}`}
                  >
                    {b.hint}
                  </div>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="w-full min-h-[44px] rounded-lg bg-[var(--color-ink)] hover:bg-[#1e3128] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {user
              ? submitting
                ? 'Submitting…'
                : `Submit ${selectedBucket} for Over ${targetOver}`
              : 'Sign in to predict this over'}
          </button>
        </>
      )}

      {feedback && (
        <p
          role="status"
          className={`mt-3 text-xs font-medium ${feedback.type === 'ok' ? 'text-[var(--color-turf)]' : 'text-[var(--color-crimson)]'}`}
        >
          {feedback.text}
        </p>
      )}

      {user && (
        <div className="mt-5 pt-4 border-t border-[var(--color-hairline)]">
          <h3 className="text-xs font-semibold text-[var(--color-muted)] mb-2.5">
            Your Recent Predictions
          </h3>
          {loading && predictions.length === 0 ? (
            <p className="text-xs text-[var(--color-muted)]">Loading picks…</p>
          ) : predictions.length === 0 ? (
            <p className="text-xs text-[var(--color-muted)]">
              No predictions submitted for this match yet.
            </p>
          ) : (
            <ul className="space-y-2 max-h-[180px] overflow-y-auto">
              {predictions.slice(0, 6).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-[var(--color-hairline)]/60 last:border-b-0"
                >
                  <span className="text-[var(--color-ink)] font-medium">
                    Inn {p.innings} · Over {p.over}{' '}
                    <span className="text-[var(--color-muted)] font-mono-tabular font-normal">
                      ({p.bucket})
                    </span>
                  </span>
                  {p.status === 'scored' ? (
                    <span
                      className={`font-mono-tabular font-semibold ${
                        p.points === 10
                          ? 'text-[var(--color-turf)]'
                          : p.points === 3
                            ? 'text-[var(--color-boundary)]'
                            : 'text-[var(--color-muted)]'
                      }`}
                    >
                      {p.actualRuns} runs · +{p.points} pts
                    </span>
                  ) : (
                    <span className="text-[var(--color-muted)]">Pending</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
