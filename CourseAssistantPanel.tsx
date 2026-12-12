import React, { useState } from 'react';
import { BookOpen, HelpCircle, Send } from 'lucide-react';
import type { Lecture, SlideDeck } from '../../types';
import { parseJsonSafe } from '../../utils/http';

interface CourseAssistantPanelProps {
  activeDeck: SlideDeck | null;
  lectures: Lecture[];
  aiEnabled: boolean;
  onNotify: (msg: string) => void;
}

interface QaItem {
  question: string;
  answer: string;
  studyPoints: string[];
  courseCode: string;
}

export const CourseAssistantPanel: React.FC<CourseAssistantPanelProps> = ({
  activeDeck,
  lectures,
  aiEnabled,
  onNotify,
}) => {
  const [question, setQuestion] = useState('');
  const [selectedCourseCode, setSelectedCourseCode] = useState(
    activeDeck?.courseCode || lectures[0]?.courseCode || 'GENERAL'
  );
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<QaItem[]>([]);

  const effectiveCourseCode = activeDeck?.courseCode || selectedCourseCode;
  const linkedLecture =
    lectures.find((l) => l.id === activeDeck?.lectureId) ||
    lectures.find((l) => l.courseCode === effectiveCourseCode);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!aiEnabled) {
      setError('Enable "Allow AI Slide-to-Quiz Extraction" in Settings → Privacy Options to ask course questions.');
      return;
    }
    if (question.trim().length < 3) {
      setError('Enter a question about your lecture or slide topic.');
      return;
    }

    setIsAsking(true);
    try {
      const res = await fetch('/api/learning/course-question', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: question.trim(),
          courseCode: effectiveCourseCode,
          lectureTitle: linkedLecture?.title,
          deckTitle: activeDeck?.title,
          deckSummary: activeDeck?.summary,
        }),
      });

      const data = await parseJsonSafe<{
        answer?: string;
        studyPoints?: string[];
        error?: string;
      }>(res);

      if (!res.ok || !data.answer) {
        throw new Error(data.error || 'Could not answer course question.');
      }

      setHistory((prev) => [
        {
          question: question.trim(),
          answer: data.answer!,
          studyPoints: data.studyPoints || [],
          courseCode: effectiveCourseCode,
        },
        ...prev,
      ]);
      setQuestion('');
      onNotify('Course Q&A answer ready');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to ask course question.');
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-sky-500" aria-hidden="true" />
            <span>Ask Course Q&amp;A</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Clarify concepts from {activeDeck ? activeDeck.title : 'your courses'} with focused study takeaways.
          </p>
        </div>

        {!activeDeck && lectures.length > 0 && (
          <select
            aria-label="Select course for Q&A"
            value={selectedCourseCode}
            onChange={(e) => setSelectedCourseCode(e.target.value)}
            className="px-3 py-1.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
          >
            {lectures.map((lec) => (
              <option key={lec.id} value={lec.courseCode}>
                {lec.courseCode} · {lec.title}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
          {error}
        </div>
      )}

      <form onSubmit={handleAsk} className="flex flex-col sm:flex-row gap-2.5">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question about these slides or lecture concept..."
          className="flex-1 px-3.5 py-2.5 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
        />
        <button
          type="submit"
          disabled={isAsking}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{isAsking ? 'Thinking...' : 'Ask Tutor'}</span>
        </button>
      </form>

      {history.length > 0 && (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 pt-2">
          {history.map((item, idx) => (
            <div key={idx} className="py-4 first:pt-2 last:pb-0 space-y-2">
              <div className="flex items-center gap-2 text-xs font-mono text-sky-600 dark:text-sky-400">
                <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{item.courseCode}</span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-900 dark:text-slate-100 font-sans font-semibold">
                  {item.question}
                </span>
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {item.answer}
              </p>
              {item.studyPoints.length > 0 && (
                <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc list-inside">
                  {item.studyPoints.map((pt, pIdx) => (
                    <li key={pIdx}>{pt}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
