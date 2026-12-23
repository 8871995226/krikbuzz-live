import { useState } from 'react';
import { Play, Pause, RotateCcw, ShieldAlert } from 'lucide-react';
import type { BallEventType, MatchSummary, PublicUser } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';

interface AdminPanelProps {
  match: MatchSummary;
  user: PublicUser | null;
  token: string | null;
  onOpenAuth: (mode?: 'login' | 'claim-admin') => void;
  onMatchUpdated: (updated: MatchSummary) => void;
}

const DELIVERY_ACTIONS: Array<{
  label: string;
  eventType: BallEventType;
  runs?: number;
  tone?: 'neutral' | 'boundary' | 'wicket' | 'extra';
}> = [
  { label: 'Random Ball', eventType: 'RUN', runs: undefined, tone: 'neutral' },
  { label: 'Dot (0)', eventType: 'DOT', tone: 'neutral' },
  { label: '1 Run', eventType: 'RUN', runs: 1, tone: 'neutral' },
  { label: '2 Runs', eventType: 'RUN', runs: 2, tone: 'neutral' },
  { label: 'Four (4)', eventType: 'FOUR', tone: 'boundary' },
  { label: 'Six (6)', eventType: 'SIX', tone: 'boundary' },
  { label: 'Wicket (W)', eventType: 'WICKET', tone: 'wicket' },
  { label: 'Wide (+1)', eventType: 'WIDE', runs: 1, tone: 'extra' },
  { label: 'No-Ball (+1)', eventType: 'NO_BALL', runs: 0, tone: 'extra' },
];

export function AdminPanel({
  match,
  user,
  token,
  onOpenAuth,
  onMatchUpdated,
}: AdminPanelProps) {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!user || user.role !== 'admin' || !token) {
    return (
      <section className="bg-white rounded-2xl border border-[var(--color-hairline)] p-8 max-w-xl mx-auto text-center">
        <ShieldAlert className="w-8 h-8 text-[var(--color-muted)] mx-auto mb-3" aria-hidden="true" />
        <h2 className="font-display text-3xl font-bold text-[var(--color-ink)]">
          Admin Access Required
        </h2>
        <p className="text-sm text-[var(--color-muted)] mt-2 leading-relaxed">
          Manual ball simulation and auto-loop controls are restricted to admin accounts and verified on the server for every request.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="min-h-[44px] px-5 rounded-lg bg-[var(--color-turf)] hover:bg-[var(--color-turf-hover)] text-white text-sm font-medium cursor-pointer transition-colors"
          >
            Sign in as Admin
          </button>
          <button
            type="button"
            onClick={() => onOpenAuth('claim-admin')}
            className="min-h-[44px] px-5 rounded-lg border border-[var(--color-hairline)] bg-white hover:bg-[var(--color-canvas)] text-sm font-medium text-[var(--color-ink)] cursor-pointer transition-colors"
          >
            First-Run Admin Setup
          </button>
        </div>
      </section>
    );
  }

  const triggerBall = async (
    label: string,
    eventType: BallEventType,
    runs?: number
  ) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const payload = label === 'Random Ball' ? {} : { eventType, runs };
      const res = await api.simulateBall(match.id, token, payload);
      setStatusMsg({
        type: 'ok',
        text: `Recorded ball #${res.ball.seq} (${res.ball.eventType}) — Score ${res.scoreboard.runs}/${res.scoreboard.wickets} (${res.scoreboard.overs}).`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Simulation failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleControl = async (action: 'pause' | 'resume' | 'reset_cycle') => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.controlSimulator(match.id, token, action);
      onMatchUpdated(res.match);
      setStatusMsg({
        type: 'ok',
        text:
          action === 'pause'
            ? `Auto-simulation paused for ${match.id}.`
            : action === 'resume'
              ? `Auto-simulation resumed for ${match.id}.`
              : `Started fresh innings cycle ${res.match.scoreboard.cycle} (sequence numbers continue monotonically).`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Control request failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <section className="bg-white rounded-2xl border border-[var(--color-hairline)] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[var(--color-hairline)]">
          <div>
            <h1 className="font-display text-3xl font-bold text-[var(--color-ink)]">
              Match Controls · {match.shortTitle}
            </h1>
            <p className="text-xs text-[var(--color-muted)] mt-1">
              Match ID: <span className="font-mono-tabular">{match.id}</span> · Score{' '}
              <span className="font-mono-tabular">
                {match.scoreboard.runs}/{match.scoreboard.wickets} ({match.scoreboard.overs})
              </span>{' '}
              · Auto-loop: {match.isAutoSimulating ? 'Active (≤3s interval)' : 'Paused'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleControl(match.isAutoSimulating ? 'pause' : 'resume')
              }
              className="min-h-[42px] px-4 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] hover:bg-[#e6ece9] text-sm font-medium text-[var(--color-ink)] inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              {match.isAutoSimulating ? (
                <>
                  <Pause className="w-4 h-4" aria-hidden="true" />
                  Pause Loop
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  Resume Loop
                </>
              )}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleControl('reset_cycle')}
              className="min-h-[42px] px-4 rounded-lg border border-[var(--color-hairline)] bg-white hover:bg-[var(--color-canvas)] text-sm font-medium text-[var(--color-ink)] inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              New Cycle
            </button>
          </div>
        </div>

        <div className="pt-5">
          <h2 className="text-sm font-semibold text-[var(--color-ink)] mb-3">
            Trigger Manual Delivery
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {DELIVERY_ACTIONS.map((action) => {
              const colorClass =
                action.tone === 'wicket'
                  ? 'border-[#ecc8cc] bg-[#fdf4f5] text-[var(--color-crimson)] hover:bg-[#fae6e8]'
                  : action.tone === 'boundary'
                    ? 'border-[#cddfd7] bg-[var(--color-turf-soft)] text-[var(--color-turf)] hover:bg-[#d8eae2]'
                    : action.tone === 'extra'
                      ? 'border-[#eadcc2] bg-[#fcf7ee] text-[#7a4b07] hover:bg-[#f6ebd7]'
                      : 'border-[var(--color-hairline)] bg-white text-[var(--color-ink)] hover:bg-[var(--color-canvas)]';

              return (
                <button
                  key={action.label}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void triggerBall(action.label, action.eventType, action.runs)
                  }
                  className={`min-h-[48px] px-4 rounded-xl border text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 ${colorClass}`}
                >
                  {action.label}
                </button>
              );
            })}
          </div>
        </div>

        {statusMsg && (
          <p
            role="status"
            className={`mt-4 text-sm font-medium ${
              statusMsg.type === 'ok'
                ? 'text-[var(--color-turf)]'
                : 'text-[var(--color-crimson)]'
            }`}
          >
            {statusMsg.text}
          </p>
        )}
      </section>
    </div>
  );
}
