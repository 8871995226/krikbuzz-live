import type { BallRecord } from '../../shared/types.ts';

interface BallFeedProps {
  balls: BallRecord[];
  aiConfigured: boolean;
}

function getOutcomeBadge(ball: BallRecord): { label: string; className: string } {
  switch (ball.eventType) {
    case 'WICKET':
      return { label: 'W', className: 'bg-[var(--color-crimson)] text-white' };
    case 'SIX':
      return { label: '6', className: 'bg-[var(--color-turf)] text-white' };
    case 'FOUR':
      return { label: '4', className: 'bg-[var(--color-boundary)] text-white' };
    case 'WIDE':
      return {
        label: ball.totalBallRuns > 1 ? `${ball.totalBallRuns}WD` : 'WD',
        className: 'bg-[#f4ece0] text-[#7a4b07] border border-[#e5d2b3]',
      };
    case 'NO_BALL':
      return {
        label: ball.runsOffBat > 0 ? `${ball.totalBallRuns}NB` : 'NB',
        className: 'bg-[#f4ece0] text-[#7a4b07] border border-[#e5d2b3]',
      };
    case 'DOT':
      return {
        label: '0',
        className: 'bg-[var(--color-canvas)] text-[var(--color-muted)] border border-[var(--color-hairline)]',
      };
    default:
      return {
        label: String(ball.totalBallRuns),
        className: 'bg-[#eef3f0] text-[var(--color-ink)] border border-[#d6e0db]',
      };
  }
}

function fallbackDescription(ball: BallRecord): string {
  switch (ball.eventType) {
    case 'WICKET':
      return `Wicket! ${ball.bowler} removes ${ball.batter}. Score moves to ${ball.scoreRuns}/${ball.scoreWickets}.`;
    case 'SIX':
      return `Six runs off the bat by ${ball.batter} against ${ball.bowler}.`;
    case 'FOUR':
      return `Four runs struck by ${ball.batter} off ${ball.bowler}.`;
    case 'WIDE':
      return `Wide ball from ${ball.bowler} to ${ball.batter} (+${ball.extraRuns} extra).`;
    case 'NO_BALL':
      return `No-ball bowled by ${ball.bowler} to ${ball.batter} (+${ball.totalBallRuns} total).`;
    case 'DOT':
      return `Dot ball bowled by ${ball.bowler} to ${ball.batter}.`;
    default:
      return `${ball.runsOffBat} ${ball.runsOffBat === 1 ? 'run' : 'runs'} taken by ${ball.batter} off ${ball.bowler}.`;
  }
}

export function BallFeed({ balls, aiConfigured }: BallFeedProps) {
  const ordered = [...balls].reverse();

  return (
    <section
      aria-label="Ball-by-ball commentary"
      className="bg-white rounded-2xl border border-[var(--color-hairline)] overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[var(--color-hairline)] flex items-baseline justify-between gap-4">
        <h2 className="font-display text-2xl font-bold text-[var(--color-ink)]">
          Ball-by-Ball Commentary
        </h2>
        <span className="text-xs text-[var(--color-muted)] font-mono-tabular whitespace-nowrap shrink-0">
          {balls.length} deliveries
        </span>
      </div>

      {ordered.length === 0 ? (
        <div className="p-8 text-center">
          <p className="text-sm font-medium text-[var(--color-ink)]">
            No deliveries recorded yet
          </p>
          <p className="text-xs text-[var(--color-muted)] mt-1">
            Deliveries will appear here live as soon as the over begins.
          </p>
        </div>
      ) : (
        <ol className="divide-y divide-[var(--color-hairline)] max-h-[540px] overflow-y-auto">
          {ordered.map((ball, index) => {
            const badge = getOutcomeBadge(ball);
            return (
              <li
                key={ball.seq}
                className={`px-5 py-4 flex items-start gap-3.5 ${index === 0 ? 'animate-ball-in bg-[#fbfdfc]' : ''}`}
              >
                <div className="w-12 shrink-0 flex flex-col items-center pt-0.5">
                  <span
                    className={`min-w-[40px] h-9 px-1.5 rounded-lg font-mono-tabular text-xs font-semibold flex items-center justify-center ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  <span className="font-mono-tabular text-[11px] text-[var(--color-muted)] mt-1.5">
                    {ball.overLabel}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-[var(--color-muted)] mb-1">
                    <span className="font-medium text-[var(--color-ink)]">
                      {ball.bowler} to {ball.batter}
                    </span>
                    <span className="font-mono-tabular shrink-0">
                      {ball.scoreRuns}/{ball.scoreWickets} · #{ball.seq}
                    </span>
                  </div>

                  {ball.commentaryStatus === 'ready' && ball.commentary ? (
                    <p className="text-sm text-[var(--color-ink)] leading-relaxed">
                      {ball.commentary}
                    </p>
                  ) : (
                    <p className="text-sm text-[var(--color-muted)] leading-relaxed">
                      {fallbackDescription(ball)}
                      {ball.commentaryStatus === 'pending' && aiConfigured ? (
                        <span className="text-xs text-[var(--color-turf)] ml-1.5">
                          Refining commentary…
                        </span>
                      ) : null}
                    </p>
                  )}

                  {!ball.isLegal && (
                    <p className="text-[11px] text-[#7a4b07] mt-1">
                      Illegal delivery · not counted toward overs
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
