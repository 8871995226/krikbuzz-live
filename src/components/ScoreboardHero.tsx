import type { MatchSummary, Scoreboard } from '../../shared/types.ts';
import type { WsConnectionStatus } from '../hooks/useMatchSocket.ts';
import { RefreshCw, Radio } from 'lucide-react';

interface ScoreboardHeroProps {
  match: MatchSummary;
  scoreboard: Scoreboard;
  connectedFans: number;
  lastSeq: number;
  wsStatus: WsConnectionStatus;
  onRefresh: () => void;
}

const STADIUM_IMAGE = '/src/assets/images/cricket_stadium_dusk_1798026590684.jpg';

function badgeClass(label: string): string {
  if (label === 'W') return 'bg-[#c22735] text-white';
  if (label === '4') return 'bg-[#b9730c] text-white';
  if (label === '6') return 'bg-[#0e6f4e] text-white';
  if (label.includes('WD') || label.includes('NB') || label.includes('wd') || label.includes('nb')) {
    return 'bg-white/20 text-[#f5e7cb]';
  }
  if (label === '0') return 'bg-white/10 text-white/75';
  return 'bg-white/18 text-white';
}

export function ScoreboardHero({
  match,
  scoreboard,
  connectedFans,
  lastSeq,
  wsStatus,
  onRefresh,
}: ScoreboardHeroProps) {
  const connectionText =
    wsStatus === 'live'
      ? 'Live'
      : wsStatus === 'reconnecting'
        ? 'Reconnecting'
        : wsStatus === 'connecting'
          ? 'Connecting'
          : 'Offline';

  return (
    <section
      aria-label="Live match scoreboard"
      className="relative overflow-hidden rounded-2xl bg-[var(--color-pitch)] text-white"
    >
      {/* Stadium dusk editorial backdrop with resilient dark fallback */}
      <img
        src={STADIUM_IMAGE}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = 'none';
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#0b1913] via-[#0d1f18]/85 to-[#0d1f18]/60"
      />

      <div className="relative p-5 sm:p-7">
        {/* Quiet unboxed metadata line */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-white/80 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-white">
              <Radio
                className={`w-3.5 h-3.5 ${wsStatus === 'live' ? 'text-[#5cd6a8]' : 'text-[#f2c46d]'}`}
                aria-hidden="true"
              />
              {connectionText}
            </span>
            <span aria-hidden="true" className="text-white/40">·</span>
            <span>{match.format}</span>
            <span aria-hidden="true" className="text-white/40">·</span>
            <span className="truncate max-w-[220px] sm:max-w-none">{match.venue}</span>
          </div>

          <div className="flex items-center gap-3 font-mono-tabular text-white/75">
            <span>{connectedFans} watching</span>
            <span aria-hidden="true" className="text-white/35">·</span>
            <span>Ball #{lastSeq}</span>
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh match state"
              className="min-h-[32px] min-w-[32px] rounded-md flex items-center justify-center hover:bg-white/15 text-white/85 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Main Score Row */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div>
            <p className="text-sm font-medium text-white/80 mb-1">
              {scoreboard.battingTeam} vs {scoreboard.bowlingTeam}
            </p>
            <div className="flex items-baseline gap-4 flex-wrap">
              <div className="font-display text-6xl sm:text-7xl font-bold tracking-tight leading-none tabular-nums">
                {scoreboard.runs}/{scoreboard.wickets}
              </div>
              <div className="flex items-baseline gap-3 font-mono-tabular">
                <span className="text-xl sm:text-2xl font-medium text-white/95">
                  ({scoreboard.overs} ov)
                </span>
                <span className="text-sm text-[#a6e6cc]">
                  CRR {scoreboard.runRate.toFixed(2)}
                </span>
              </div>
            </div>
            <p className="text-sm text-white/80 mt-2.5">
              {scoreboard.statusText}
              {scoreboard.innings1Summary ? ` · ${scoreboard.innings1Summary}` : ''}
            </p>
          </div>

          {/* Current crease & over summary */}
          <div className="sm:text-right shrink-0">
            <div className="text-xs text-white/65 mb-2">
              This innings: {scoreboard.currentBatter} batting · {scoreboard.currentBowler} bowling · Extras {scoreboard.extras}
            </div>
            <div className="flex items-center sm:justify-end gap-1.5" aria-label="Last six deliveries">
              <span className="text-xs text-white/65 mr-1">Recent:</span>
              {scoreboard.lastSix.length === 0 ? (
                <span className="text-xs text-white/60">Waiting for first ball</span>
              ) : (
                scoreboard.lastSix.map((lbl, idx) => (
                  <span
                    key={`${idx}-${lbl}`}
                    className={`min-w-[30px] h-7 px-1.5 rounded-md font-mono-tabular text-xs font-semibold flex items-center justify-center ${badgeClass(lbl)}`}
                  >
                    {lbl}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
