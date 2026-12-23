import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { MatchSummary } from '../../shared/types.ts';
import { api } from '../api.ts';

interface MatchesViewProps {
  selectedMatchId: string;
  onSelectMatch: (matchId: string) => void;
}

const PITCH_IMAGE = '/src/assets/images/cricket_pitch_closeup_1798026594694.jpg';

export function MatchesView({ selectedMatchId, onSelectMatch }: MatchesViewProps) {
  const [matches, setMatches] = useState<Array<MatchSummary & { connectedFans?: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .listMatches()
      .then((res) => {
        if (!active) return;
        setMatches(res.matches);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load matches.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl bg-[var(--color-pitch)] text-white">
        <img
          src={PITCH_IMAGE}
          alt="Red leather cricket ball resting beside wooden stumps on sunlit green turf"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#0b1913]/95 via-[#0d1f18]/80 to-[#0d1f18]/45"
        />
        <div className="relative p-6 sm:p-10 max-w-2xl">
          <h1 className="font-display text-4xl sm:text-5xl font-bold leading-tight text-balance">
            Live Match Centre
          </h1>
          <p className="text-sm sm:text-base text-white/80 mt-2 leading-relaxed">
            Follow ball-by-ball updates delivered in real time, make over predictions, and query verified match statistics.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="p-8 bg-white rounded-2xl border border-[var(--color-hairline)] text-sm text-[var(--color-muted)]">
          Loading matches…
        </div>
      ) : error ? (
        <div
          role="alert"
          className="p-6 bg-white rounded-2xl border border-[#f2cfd3] text-sm text-[var(--color-crimson)]"
        >
          {error}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {matches.map((m) => {
            const isSelected = m.id === selectedMatchId;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatch(m.id)}
                className={`text-left bg-white rounded-2xl border p-6 transition-colors cursor-pointer flex flex-col justify-between ${
                  isSelected
                    ? 'border-[var(--color-turf)]'
                    : 'border-[var(--color-hairline)] hover:border-[var(--color-turf)]/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--color-muted)] mb-2">
                    <span>
                      {m.format} · {m.isAutoSimulating ? 'Auto-live' : 'Manual control'}
                    </span>
                    <span className="font-mono-tabular">ID: {m.id}</span>
                  </div>
                  <h2 className="font-display text-3xl font-bold text-[var(--color-ink)]">
                    {m.title}
                  </h2>
                  <p className="text-xs text-[var(--color-muted)] mt-1">{m.venue}</p>
                </div>

                <div className="mt-6 pt-4 border-t border-[var(--color-hairline)] flex items-center justify-between gap-4">
                  <div>
                    <p className="font-mono-tabular text-2xl font-semibold text-[var(--color-ink)]">
                      {m.scoreboard.runs}/{m.scoreboard.wickets}{' '}
                      <span className="text-sm font-normal text-[var(--color-muted)]">
                        ({m.scoreboard.overs} ov)
                      </span>
                    </p>
                    <p className="text-xs text-[var(--color-muted)] mt-0.5">
                      {m.scoreboard.battingTeam} · CRR {m.scoreboard.runRate.toFixed(2)}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-sm font-medium text-[var(--color-turf)] shrink-0">
                    Open Match
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
