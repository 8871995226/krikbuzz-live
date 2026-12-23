import { useState, type FormEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { api, ApiError } from '../api.ts';

interface AskMatchPanelProps {
  matchId: string;
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
  isError?: boolean;
}

const SAMPLE_QUESTIONS = [
  'Who has scored the most runs so far?',
  'How many extras have been bowled?',
  'Summarize the current run rate and score.',
];

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<QaItem[]>([]);

  const submitQuestion = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q || loading) return;
    setLoading(true);
    setQuestion('');
    try {
      const res = await api.askMatch(matchId, q);
      setHistory((prev) => [
        { id: `${Date.now()}`, question: q, answer: res.answer },
        ...prev.slice(0, 5),
      ]);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Unable to contact the match analyst service.';
      setHistory((prev) => [
        { id: `${Date.now()}`, question: q, answer: message, isError: true },
        ...prev.slice(0, 5),
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  return (
    <section
      aria-label="Ask the match"
      className="bg-white rounded-2xl border border-[var(--color-hairline)] p-5"
    >
      <div className="mb-3.5">
        <h2 className="font-display text-2xl font-bold text-[var(--color-ink)]">
          Ask the Match
        </h2>
        <p className="text-xs text-[var(--color-muted)] mt-1">
          Answers use only stored deliveries for this match. Unsupported questions are declined instead of guessing.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-3.5">
        {SAMPLE_QUESTIONS.map((sample) => (
          <button
            key={sample}
            type="button"
            disabled={loading}
            onClick={() => void submitQuestion(sample)}
            className="text-left text-xs px-2.5 py-1.5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] hover:border-[var(--color-turf)] text-[var(--color-ink)] transition-colors cursor-pointer"
          >
            {sample}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2 mb-4">
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about stored match statistics
        </label>
        <input
          id="ask-match-input"
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about scores, wickets, overs, or players…"
          className="flex-1 min-h-[44px] px-3.5 rounded-lg border border-[var(--color-hairline)] bg-white text-sm text-[var(--color-ink)] placeholder:text-[var(--color-muted)]/70"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          className="min-h-[44px] px-4 rounded-lg bg-[var(--color-turf)] hover:bg-[var(--color-turf-hover)] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          {loading ? 'Checking…' : 'Ask'}
          {!loading && <ArrowUpRight className="w-4 h-4" aria-hidden="true" />}
        </button>
      </form>

      {history.length === 0 ? (
        <p className="text-xs text-[var(--color-muted)]">
          Try asking who scored the most runs, how many boundaries were hit, or about pitch weather (to verify it refuses to invent facts).
        </p>
      ) : (
        <ul className="space-y-3 divide-y divide-[var(--color-hairline)]/70">
          {history.map((item) => (
            <li key={item.id} className="pt-3 first:pt-0">
              <p className="text-xs font-semibold text-[var(--color-muted)]">
                {item.question}
              </p>
              <p
                className={`text-sm mt-1 leading-relaxed ${
                  item.isError
                    ? 'text-[var(--color-crimson)]'
                    : 'text-[var(--color-ink)]'
                }`}
              >
                {item.answer}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
