import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { QuizCard } from '../../types';
import { parseJsonSafe } from '../../utils/http';

interface ExplainCardPanelProps {
  card: QuizCard;
  courseCode: string;
  selectedOption: number | null;
  aiEnabled: boolean;
}

interface ExplainPayload {
  explanation: string;
  whyOthersDiffer: string;
  keyTakeaway: string;
}

export const ExplainCardPanel: React.FC<ExplainCardPanelProps> = ({
  card,
  courseCode,
  selectedOption,
  aiEnabled,
}) => {
  const [result, setResult] = useState<ExplainPayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setResult(null);
    setError('');
  }, [card.id]);

  const handleExplain = async () => {
    setError('');
    if (!aiEnabled) {
      setError('AI explanations are disabled in Settings → Privacy Options.');
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch('/api/learning/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: card.question,
          options: card.options,
          correctIndex: card.correctIndex,
          selectedIndex: selectedOption,
          courseCode,
          topic: card.topic,
        }),
      });
      const data = await parseJsonSafe<Partial<ExplainPayload> & { error?: string }>(res);
      if (!res.ok || !data.explanation) {
        throw new Error(data.error || 'Could not load AI explanation.');
      }
      setResult({
        explanation: data.explanation,
        whyOthersDiffer: data.whyOthersDiffer || '',
        keyTakeaway: data.keyTakeaway || '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Explanation request failed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={handleExplain}
        disabled={isLoading}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-sky-500/40 text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 disabled:opacity-60 transition-colors whitespace-nowrap"
      >
        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{isLoading ? 'Explaining...' : result ? 'Refresh AI Explanation' : 'Explain Deeper'}</span>
      </button>

      {error && (
        <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
          {error}
        </div>
      )}

      {result && (
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-2 text-xs leading-relaxed">
          <div className="text-slate-900 dark:text-slate-100 font-medium">
            {result.explanation}
          </div>
          {result.whyOthersDiffer && (
            <div className="text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-300">Why other options differ: </span>
              {result.whyOthersDiffer}
            </div>
          )}
          {result.keyTakeaway && (
            <div className="text-sky-700 dark:text-sky-300 font-medium">
              Takeaway: {result.keyTakeaway}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
