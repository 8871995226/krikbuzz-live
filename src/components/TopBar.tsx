import type { PublicUser } from '../../shared/types.ts';
import { LogOut } from 'lucide-react';

export type AppView = 'matches' | 'live' | 'leaderboard' | 'admin';

interface TopBarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  user: PublicUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'matches', label: 'Matches' },
  { id: 'live', label: 'Live Centre' },
  { id: 'leaderboard', label: 'Leaderboard' },
  { id: 'admin', label: 'Admin' },
];

export function TopBar({
  activeView,
  onSelectView,
  user,
  onOpenAuth,
  onLogout,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-14 w-full bg-white/95 backdrop-blur-md border-b border-[var(--color-hairline)]">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectView('live')}
          className="font-display text-2xl font-bold tracking-tight text-[var(--color-ink)] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Krikbuzz Live
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  isActive
                    ? 'text-[var(--color-turf)] border-[var(--color-turf)]'
                    : 'text-[var(--color-muted)] border-transparent hover:text-[var(--color-ink)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action / signed-in trigger */}
        <div className="flex items-center shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onLogout}
              title={`Signed in as ${user.name} (${user.role}). Click to sign out.`}
              className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] hover:bg-[#e8eeeb] text-xs font-medium text-[var(--color-ink)] flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <span className="max-w-[110px] truncate">{user.name}</span>
              <span className="text-[var(--color-muted)]" aria-hidden="true">·</span>
              <span className="capitalize text-[var(--color-turf)]">{user.role}</span>
              <LogOut className="w-3.5 h-3.5 text-[var(--color-muted)]" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[var(--color-turf)] hover:bg-[var(--color-turf-hover)] text-white text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
