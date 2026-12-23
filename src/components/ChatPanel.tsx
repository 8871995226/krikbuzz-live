import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import type { ChatMessage, PublicUser } from '../../shared/types.ts';
import { api, ApiError } from '../api.ts';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: PublicUser | null;
  token: string | null;
  onMessageAccepted: (message: ChatMessage) => void;
  onOpenAuth: () => void;
}

export function ChatPanel({
  matchId,
  messages,
  user,
  token,
  onMessageAccepted,
  onOpenAuth,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{ status?: number; text: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) {
      onOpenAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      const res = await api.sendChat(matchId, token, trimmed);
      onMessageAccepted(res.message);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        const msg =
          err.status === 422
            ? `Blocked by moderation: ${err.reason ?? err.message}`
            : err.status === 429
              ? `${err.message} Retry in ~${Math.ceil((err.retryAfterMs ?? 2000) / 1000)}s.`
              : err.message;
        setError({ status: err.status, text: msg });
      } else {
        setError({ text: 'Could not send message. Please try again.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live fan chat"
      className="bg-white rounded-2xl border border-[var(--color-hairline)] flex flex-col overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[var(--color-hairline)] flex items-baseline justify-between gap-3">
        <h2 className="font-display text-2xl font-bold text-[var(--color-ink)]">
          Fan Chat
        </h2>
        <span className="text-xs text-[var(--color-muted)] whitespace-nowrap shrink-0">
          5 msgs / 10s · AI moderated
        </span>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 px-5 py-4 space-y-3 min-h-[240px] max-h-[340px] overflow-y-auto"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-[var(--color-ink)]">
              Quiet in the stands
            </p>
            <p className="text-xs text-[var(--color-muted)] mt-1">
              Share your take on the match once you sign in.
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="text-sm">
              <div className="flex items-baseline gap-2">
                <span className="font-semibold text-[var(--color-ink)] text-xs">
                  {m.userName}
                </span>
                {m.userRole === 'admin' && (
                  <span className="text-[11px] font-medium text-[var(--color-turf)]">
                    Admin
                  </span>
                )}
                <span className="text-[11px] text-[var(--color-muted)] font-mono-tabular">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="text-[var(--color-ink)] leading-snug mt-0.5 break-words">
                {m.text}
              </p>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={handleSend}
        className="p-3.5 border-t border-[var(--color-hairline)] bg-[var(--color-canvas)]/60 space-y-2"
      >
        {error && (
          <p
            role="alert"
            className="text-xs font-medium text-[var(--color-crimson)] px-1"
          >
            {error.text}
          </p>
        )}

        <div className="flex items-center gap-2">
          <label htmlFor="chat-message-input" className="sr-only">
            Send a message in fan chat
          </label>
          <input
            id="chat-message-input"
            type="text"
            maxLength={280}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              user ? 'React to the over…' : 'Sign in to join the conversation'
            }
            onFocus={() => {
              if (!user) onOpenAuth();
            }}
            className="flex-1 min-h-[44px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-white text-sm text-[var(--color-ink)] placeholder:text-[var(--color-muted)]/70"
          />
          <button
            type="submit"
            disabled={sending || (Boolean(user) && text.trim().length === 0)}
            aria-label="Send chat message"
            className="min-h-[44px] min-w-[44px] rounded-lg bg-[var(--color-turf)] hover:bg-[var(--color-turf-hover)] disabled:opacity-50 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
    </section>
  );
}
