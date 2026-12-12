import React, { useState } from 'react';
import { Flag, X } from 'lucide-react';
import type { QuizCard, SlideDeck } from '../../types';
import { parseJsonSafe } from '../../utils/http';

interface WrongAnswerModalProps {
  isOpen: boolean;
  deck: SlideDeck;
  card: QuizCard;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const WrongAnswerModal: React.FC<WrongAnswerModalProps> = ({
  isOpen,
  deck,
  card,
  onClose,
  onNotify,
}) => {
  const [suggestedAnswer, setSuggestedAnswer] = useState('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const markedAnswer = card.options[card.correctIndex] || '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!reason.trim()) {
      setError('Please describe why the marked answer appears incorrect.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/wrong-answer-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deckId: deck.id,
          deckTitle: deck.title,
          courseCode: deck.courseCode,
          cardId: card.id,
          question: card.question,
          markedAnswer,
          suggestedAnswer: suggestedAnswer.trim(),
          reason: reason.trim(),
        }),
      });

      const data = await parseJsonSafe<{ error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not submit wrong-answer report.');
      }

      setSuggestedAnswer('');
      setReason('');
      onNotify('Wrong-answer report submitted for review');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wrong-answer-title"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2
              id="wrong-answer-title"
              className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <Flag className="w-4 h-4 text-amber-500" aria-hidden="true" />
              <span>Report Wrong Quiz Answer</span>
            </h2>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {deck.courseCode} · {card.topic}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wrong answer report modal"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
            {card.question}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Currently marked answer: <span className="font-medium text-slate-700 dark:text-slate-200">{markedAnswer}</span>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Suggested Correct Option (Optional)
          </label>
          <select
            value={suggestedAnswer}
            onChange={(e) => setSuggestedAnswer(e.target.value)}
            className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
          >
            <option value="">Select or describe below</option>
            {card.options.map((opt, idx) => (
              <option key={idx} value={opt}>
                {String.fromCharCode(65 + idx)}. {opt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            What is wrong with this card?
          </label>
          <textarea
            rows={3}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Explain why the marked answer is inaccurate or what the lecture slide states..."
            className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
          />
        </div>

        <div className="pt-2 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white"
          >
            {isSubmitting ? 'Submitting...' : 'Submit Report'}
          </button>
        </div>
      </form>
    </div>
  );
};
