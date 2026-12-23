import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { PublicUser } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';

type AuthMode = 'login' | 'signup' | 'claim-admin';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthMode;
  onClose: () => void;
  onSuccess: (token: string, user: PublicUser) => void;
}

export function AuthModal({
  open,
  initialMode = 'login',
  onClose,
  onSuccess,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [canClaimAdmin, setCanClaimAdmin] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMode(initialMode);
    api
      .adminStatus()
      .then((res) => setCanClaimAdmin(res.canClaimInitialAdmin))
      .catch(() => setCanClaimAdmin(false));
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      let res: { token: string; user: PublicUser };
      if (mode === 'login') {
        res = await api.login(email, password);
      } else if (mode === 'signup') {
        res = await api.signup(email, password, name);
      } else {
        res = await api.claimAdmin(email, password, name);
      }
      onSuccess(res.token, res.user);
      setPassword('');
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0d1f18]/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-[var(--color-hairline)] shadow-xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2
              id="auth-modal-title"
              className="font-display text-3xl font-bold text-[var(--color-ink)] leading-tight"
            >
              {mode === 'login'
                ? 'Sign in to Krikbuzz Live'
                : mode === 'signup'
                  ? 'Create fan account'
                  : 'Set up first admin account'}
            </h2>
            <p className="text-sm text-[var(--color-muted)] mt-1">
              {mode === 'claim-admin'
                ? 'This one-time setup locks automatically once an admin account exists.'
                : 'Predict overs, climb the leaderboard, and join live match chat.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-[var(--color-muted)] hover:bg-[var(--color-canvas)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[var(--color-canvas)] rounded-lg mb-5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 min-h-[38px] text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
              mode === 'login'
                ? 'bg-white text-[var(--color-ink)] shadow-xs'
                : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 min-h-[38px] text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
              mode === 'signup'
                ? 'bg-white text-[var(--color-ink)] shadow-xs'
                : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            Sign Up
          </button>
          {canClaimAdmin && (
            <button
              type="button"
              onClick={() => {
                setMode('claim-admin');
                setError(null);
              }}
              className={`flex-1 min-h-[38px] text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'claim-admin'
                  ? 'bg-white text-[var(--color-ink)] shadow-xs'
                  : 'text-[var(--color-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              Setup Admin
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode !== 'login' && (
            <div>
              <label
                htmlFor="auth-name"
                className="block text-xs font-medium text-[var(--color-ink)] mb-1.5"
              >
                Full name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Mehta"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-white text-sm text-[var(--color-ink)] placeholder:text-[var(--color-muted)]/60"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-medium text-[var(--color-ink)] mb-1.5"
            >
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-white text-sm text-[var(--color-ink)] placeholder:text-[var(--color-muted)]/60"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-medium text-[var(--color-ink)] mb-1.5"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'claim-admin' ? 8 : 6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === 'claim-admin' ? 'At least 8 characters' : 'At least 6 characters'
              }
              className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-white text-sm text-[var(--color-ink)] placeholder:text-[var(--color-muted)]/60"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-lg bg-[#fdf2f3] border border-[#f2cfd3] text-sm text-[var(--color-crimson)]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] rounded-lg bg-[var(--color-turf)] hover:bg-[var(--color-turf-hover)] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {submitting
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'signup'
                  ? 'Create Account'
                  : 'Create Admin Account'}
          </button>

          <p className="text-xs text-[var(--color-muted)] text-center">
            Your session token stays strictly in memory for safety.
          </p>
        </form>
      </div>
    </div>
  );
}
