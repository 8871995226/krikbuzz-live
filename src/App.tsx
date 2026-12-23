import { useState } from 'react';
import { Activity, MessageSquare, HelpCircle, Target, Trophy, List, Shield } from 'lucide-react';
import type { PublicUser } from '../shared/types.ts';
import { TopBar, type AppView } from './components/TopBar.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { ScoreboardHero } from './components/ScoreboardHero.tsx';
import { BallFeed } from './components/BallFeed.tsx';
import { PredictionsPanel } from './components/PredictionsPanel.tsx';
import { LeaderboardPanel } from './components/LeaderboardPanel.tsx';
import { ChatPanel } from './components/ChatPanel.tsx';
import { AskMatchPanel } from './components/AskMatchPanel.tsx';
import { MatchesView } from './components/MatchesView.tsx';
import { AdminPanel } from './components/AdminPanel.tsx';
import { useMatchSocket } from './hooks/useMatchSocket.ts';

type MobileLiveTab = 'feed' | 'predict' | 'chat' | 'ask';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('live');
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [mobileTab, setMobileTab] = useState<MobileLiveTab>('feed');

  // Bearer token held strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup' | 'claim-admin'>('login');

  const {
    match,
    setMatch,
    scoreboard,
    balls,
    leaderboard,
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
  } = useMatchSocket(selectedMatchId);

  const openAuth = (mode: 'login' | 'signup' | 'claim-admin' = 'login') => {
    setAuthInitialMode(mode);
    setAuthModalOpen(true);
  };

  const handleAuthSuccess = (nextToken: string, nextUser: PublicUser) => {
    setToken(nextToken);
    setUser(nextUser);
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
  };

  const handleSelectMatch = (matchId: string) => {
    setSelectedMatchId(matchId);
    setActiveView('live');
    setMobileTab('feed');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-[var(--color-turf)] focus:text-white focus:rounded-lg"
      >
        Skip to match content
      </a>

      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        user={user}
        onOpenAuth={() => openAuth('login')}
        onLogout={handleLogout}
      />

      {/* Mobile secondary view strip (Matches / Leaderboard / Admin) inside flow so it never bloats sticky height */}
      <div className="md:hidden px-4 pt-3 flex items-center gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveView('matches')}
          className={`min-h-[38px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${
            activeView === 'matches'
              ? 'bg-white border-[var(--color-turf)] text-[var(--color-turf)]'
              : 'bg-white border-[var(--color-hairline)] text-[var(--color-muted)]'
          }`}
        >
          <List className="w-3.5 h-3.5" aria-hidden="true" />
          Matches
        </button>
        <button
          type="button"
          onClick={() => setActiveView('live')}
          className={`min-h-[38px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${
            activeView === 'live'
              ? 'bg-white border-[var(--color-turf)] text-[var(--color-turf)]'
              : 'bg-white border-[var(--color-hairline)] text-[var(--color-muted)]'
          }`}
        >
          <Activity className="w-3.5 h-3.5" aria-hidden="true" />
          Live Centre
        </button>
        <button
          type="button"
          onClick={() => setActiveView('leaderboard')}
          className={`min-h-[38px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${
            activeView === 'leaderboard'
              ? 'bg-white border-[var(--color-turf)] text-[var(--color-turf)]'
              : 'bg-white border-[var(--color-hairline)] text-[var(--color-muted)]'
          }`}
        >
          <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
          Leaderboard
        </button>
        <button
          type="button"
          onClick={() => setActiveView('admin')}
          className={`min-h-[38px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${
            activeView === 'admin'
              ? 'bg-white border-[var(--color-turf)] text-[var(--color-turf)]'
              : 'bg-white border-[var(--color-hairline)] text-[var(--color-muted)]'
          }`}
        >
          <Shield className="w-3.5 h-3.5" aria-hidden="true" />
          Admin
        </button>
      </div>

      <main
        id="main-content"
        className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-10"
      >
        {activeView === 'matches' ? (
          <MatchesView
            selectedMatchId={selectedMatchId}
            onSelectMatch={handleSelectMatch}
          />
        ) : loading ? (
          <div className="space-y-5">
            <div className="h-44 rounded-2xl bg-[#e3eae7] animate-pulse" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 h-96 rounded-2xl bg-white border border-[var(--color-hairline)] animate-pulse" />
              <div className="lg:col-span-5 h-96 rounded-2xl bg-white border border-[var(--color-hairline)] animate-pulse" />
            </div>
          </div>
        ) : error || !match || !scoreboard ? (
          <div
            role="alert"
            className="bg-white rounded-2xl border border-[#f2cfd3] p-8 text-center max-w-lg mx-auto"
          >
            <h1 className="font-display text-3xl font-bold text-[var(--color-ink)]">
              Could not load match
            </h1>
            <p className="text-sm text-[var(--color-crimson)] mt-2">
              {error ?? 'Match data is currently unavailable.'}
            </p>
            <button
              type="button"
              onClick={() => void refreshDetail()}
              className="mt-5 min-h-[44px] px-5 rounded-lg bg-[var(--color-turf)] text-white text-sm font-medium cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : activeView === 'leaderboard' ? (
          <div className="max-w-3xl mx-auto space-y-5">
            <ScoreboardHero
              match={match}
              scoreboard={scoreboard}
              connectedFans={connectedFans}
              lastSeq={lastSeq}
              wsStatus={wsStatus}
              onRefresh={() => void refreshDetail()}
            />
            <LeaderboardPanel
              entries={leaderboard}
              currentUser={user}
              expanded
            />
          </div>
        ) : activeView === 'admin' ? (
          <div className="space-y-5">
            <ScoreboardHero
              match={match}
              scoreboard={scoreboard}
              connectedFans={connectedFans}
              lastSeq={lastSeq}
              wsStatus={wsStatus}
              onRefresh={() => void refreshDetail()}
            />
            <AdminPanel
              match={match}
              user={user}
              token={token}
              onOpenAuth={(mode) => openAuth(mode ?? 'login')}
              onMatchUpdated={(updated) => setMatch(updated)}
            />
          </div>
        ) : (
          /* Live Centre: dominant scoreboard + 2-column desktop workspace, tabbed thumb-zone mobile view */
          <div className="space-y-5">
            <ScoreboardHero
              match={match}
              scoreboard={scoreboard}
              connectedFans={connectedFans}
              lastSeq={lastSeq}
              wsStatus={wsStatus}
              onRefresh={() => void refreshDetail()}
            />

            {/* Desktop layout: full 12-column broadcast grid */}
            <div className="hidden md:grid md:grid-cols-12 gap-5 items-start">
              <div className="md:col-span-7 space-y-5">
                <BallFeed balls={balls} aiConfigured={aiConfigured} />
                <AskMatchPanel matchId={match.id} />
              </div>

              <div className="md:col-span-5 space-y-5">
                <PredictionsPanel
                  matchId={match.id}
                  scoreboard={scoreboard}
                  user={user}
                  token={token}
                  scoredNotice={scoredNotice}
                  onOpenAuth={() => openAuth('login')}
                />
                <LeaderboardPanel entries={leaderboard} currentUser={user} />
                <ChatPanel
                  matchId={match.id}
                  messages={chat}
                  user={user}
                  token={token}
                  onMessageAccepted={mergeChatIdempotent}
                  onOpenAuth={() => openAuth('login')}
                />
              </div>
            </div>

            {/* Mobile layout: single active panel matching bottom thumb bar */}
            <div className="md:hidden space-y-5">
              {mobileTab === 'feed' && (
                <BallFeed balls={balls} aiConfigured={aiConfigured} />
              )}
              {mobileTab === 'predict' && (
                <>
                  <PredictionsPanel
                    matchId={match.id}
                    scoreboard={scoreboard}
                    user={user}
                    token={token}
                    scoredNotice={scoredNotice}
                    onOpenAuth={() => openAuth('login')}
                  />
                  <LeaderboardPanel entries={leaderboard} currentUser={user} />
                </>
              )}
              {mobileTab === 'chat' && (
                <ChatPanel
                  matchId={match.id}
                  messages={chat}
                  user={user}
                  token={token}
                  onMessageAccepted={mergeChatIdempotent}
                  onOpenAuth={() => openAuth('login')}
                />
              )}
              {mobileTab === 'ask' && <AskMatchPanel matchId={match.id} />}
            </div>
          </div>
        )}
      </main>

      {/* Mobile thumb-zone bottom tab bar (56px height; combined sticky height 112px <= 15% of mobile viewport) */}
      <nav
        aria-label="Live match sections"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-[var(--color-hairline)] grid grid-cols-4 items-center"
      >
        {(
          [
            { id: 'feed', label: 'Live', icon: Activity },
            { id: 'predict', label: 'Predict', icon: Target },
            { id: 'chat', label: 'Chat', icon: MessageSquare },
            { id: 'ask', label: 'Ask', icon: HelpCircle },
          ] as Array<{ id: MobileLiveTab; label: string; icon: typeof Activity }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeView === 'live' && mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveView('live');
                setMobileTab(tab.id);
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer transition-colors ${
                active ? 'text-[var(--color-turf)]' : 'text-[var(--color-muted)]'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <AuthModal
        open={authModalOpen}
        initialMode={authInitialMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
