import type { LeaderboardEntry, PublicUser } from '../../shared/types.ts';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  currentUser: PublicUser | null;
  expanded?: boolean;
}

export function LeaderboardPanel({
  entries,
  currentUser,
  expanded = false,
}: LeaderboardPanelProps) {
  return (
    <section
      aria-label="Prediction leaderboard"
      className="bg-white rounded-2xl border border-[var(--color-hairline)] overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[var(--color-hairline)] flex items-baseline justify-between gap-4">
        <h2 className="font-display text-2xl font-bold text-[var(--color-ink)]">
          Leaderboard
        </h2>
        <span className="text-xs text-[var(--color-muted)] whitespace-nowrap shrink-0">
          Updates after every over
        </span>
      </div>

      {entries.length === 0 ? (
        <div className="p-6 text-center">
          <p className="text-sm font-medium text-[var(--color-ink)]">
            No scores on the board yet
          </p>
          <p className="text-xs text-[var(--color-muted)] mt-1">
            Submit an over prediction before the next over starts to earn points.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--color-hairline)] text-xs text-[var(--color-muted)]">
                <th className="py-2.5 pl-5 pr-2 font-medium w-12">#</th>
                <th className="py-2.5 px-2 font-medium">Fan</th>
                {expanded && (
                  <>
                    <th className="py-2.5 px-2 font-medium text-right">Exact</th>
                    <th className="py-2.5 px-2 font-medium text-right">Close</th>
                    <th className="py-2.5 px-2 font-medium text-right">Picks</th>
                  </>
                )}
                <th className="py-2.5 pl-2 pr-5 font-medium text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-hairline)]/70 text-sm">
              {entries.slice(0, expanded ? 50 : 8).map((entry) => {
                const isMe = currentUser?.id === entry.userId;
                return (
                  <tr
                    key={entry.userId}
                    className={isMe ? 'bg-[var(--color-turf-soft)]/50' : ''}
                  >
                    <td className="py-3 pl-5 pr-2 font-mono-tabular text-xs text-[var(--color-muted)]">
                      {entry.rank}
                    </td>
                    <td className="py-3 px-2 font-medium text-[var(--color-ink)] max-w-[160px] truncate">
                      {entry.userName}
                      {isMe && (
                        <span className="text-xs text-[var(--color-turf)] ml-1.5 font-normal">
                          (you)
                        </span>
                      )}
                    </td>
                    {expanded && (
                      <>
                        <td className="py-3 px-2 font-mono-tabular text-xs text-right text-[var(--color-turf)]">
                          {entry.exactHits}
                        </td>
                        <td className="py-3 px-2 font-mono-tabular text-xs text-right text-[var(--color-boundary)]">
                          {entry.closeHits}
                        </td>
                        <td className="py-3 px-2 font-mono-tabular text-xs text-right text-[var(--color-muted)]">
                          {entry.predictionsCount}
                        </td>
                      </>
                    )}
                    <td className="py-3 pl-2 pr-5 font-mono-tabular font-semibold text-right text-[var(--color-ink)]">
                      {entry.totalPoints}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
