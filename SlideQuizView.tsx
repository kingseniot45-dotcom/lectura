import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  Clock,
  ExternalLink,
  Eye,
  FileUp,
  Flag,
  Layers,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { AppSettings, Lecture, QuizAttempt, QuizCard, SlideDeck } from '../types';
import {
  buildCalendarDeepLink,
  buildIcsCalendar,
  downloadIcsFile,
  quizDeadlineToCalendarPayload,
} from '../utils/calendar';
import { readUploadedFile } from '../utils/fileReader';
import { createUniqueId } from '../utils/ids';
import { parseJsonSafe } from '../utils/http';
import { CourseAssistantPanel } from '../added-parts/learning/CourseAssistantPanel';
import { ExplainCardPanel } from '../added-parts/learning/ExplainCardPanel';
import { WrongAnswerModal } from '../added-parts/reports/WrongAnswerModal';

interface SlideQuizViewProps {
  decks: SlideDeck[];
  lectures: Lecture[];
  settings: AppSettings;
  focusedDeckId: string | null;
  onClearFocusedDeck: () => void;
  onAddDeck: (deck: SlideDeck) => void;
  onUpdateDeck: (deck: SlideDeck) => void;
  onDeleteDeck: (deckId: string) => void;
  onRecordAttempt: (deckId: string, attempt: QuizAttempt) => void;
  onToggleCardMastered: (deckId: string, cardId: string) => void;
  onNotify: (msg: string) => void;
}

export const SlideQuizView: React.FC<SlideQuizViewProps> = ({
  decks,
  lectures,
  settings,
  focusedDeckId,
  onClearFocusedDeck,
  onAddDeck,
  onUpdateDeck,
  onDeleteDeck,
  onRecordAttempt,
  onToggleCardMastered,
  onNotify,
}) => {
  const [activeDeckId, setActiveDeckId] = useState<string | null>(focusedDeckId || decks[0]?.id || null);
  const [showUploadPanel, setShowUploadPanel] = useState(decks.length === 0);

  // Upload / Create Deck State
  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedNotes, setPastedNotes] = useState('');
  const [deckTitleHint, setDeckTitleHint] = useState('');
  const [linkedLectureId, setLinkedLectureId] = useState(lectures[0]?.id || '');
  const [cardCount, setCardCount] = useState(6);
  const [deadlineInput, setDeadlineInput] = useState('');
  const [deadlineReminderMinutes, setDeadlineReminderMinutes] = useState(settings.notifications.defaultLeadMinutes);
  const [isGenerating, setIsGenerating] = useState(false);
  const [uploadError, setUploadError] = useState('');

  // Quiz Player State
  const [studyMode, setStudyMode] = useState<'quiz' | 'flip'>('quiz');
  const [quizActive, setQuizActive] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [flipRevealed, setFlipRevealed] = useState(false);
  const [answersLog, setAnswersLog] = useState<Array<{ cardId: string; chosen: number; correct: boolean }>>([]);
  const [quizStartedAt, setQuizStartedAt] = useState<number>(Date.now());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [completedSummary, setCompletedSummary] = useState<QuizAttempt | null>(null);

  // Manual Card Modal
  const [showAddCard, setShowAddCard] = useState(false);
  const [newTopic, setNewTopic] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [newOpts, setNewOpts] = useState(['', '', '', '']);
  const [newCorrectIdx, setNewCorrectIdx] = useState(0);
  const [newExplanation, setNewExplanation] = useState('');
  const [reportingCard, setReportingCard] = useState<QuizCard | null>(null);

  useEffect(() => {
    if (focusedDeckId) {
      setActiveDeckId(focusedDeckId);
      setShowUploadPanel(false);
      onClearFocusedDeck();
    }
  }, [focusedDeckId, onClearFocusedDeck]);

  useEffect(() => {
    if (decks.length === 0) {
      if (activeDeckId !== null) setActiveDeckId(null);
    } else if (!activeDeckId || !decks.some((d) => d.id === activeDeckId)) {
      setActiveDeckId(decks[0].id);
      setQuizActive(false);
      setCompletedSummary(null);
    }
  }, [activeDeckId, decks]);

  useEffect(() => {
    if (linkedLectureId && !lectures.some((l) => l.id === linkedLectureId)) {
      setLinkedLectureId(lectures[0]?.id || '');
    } else if (!linkedLectureId && lectures.length > 0 && showUploadPanel) {
      setLinkedLectureId(lectures[0].id);
    }
  }, [lectures, linkedLectureId, showUploadPanel]);

  useEffect(() => {
    if (!quizActive || completedSummary) return;
    const interval = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - quizStartedAt) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [quizActive, completedSummary, quizStartedAt]);

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === activeDeckId) || null,
    [decks, activeDeckId]
  );

  // Overall and per-lecture score summary
  const scoreOverview = useMemo(() => {
    const totalDecks = decks.length;
    const totalCards = decks.reduce((s, d) => s + d.cards.length, 0);
    const masteredCards = decks.reduce((s, d) => s + d.cards.filter((c) => c.mastered).length, 0);
    const allAttempts = decks.flatMap((d) => d.attempts);
    const avgScore =
      allAttempts.length > 0
        ? Math.round(allAttempts.reduce((s, a) => s + a.percentage, 0) / allAttempts.length)
        : null;
    const bestScore =
      allAttempts.length > 0 ? Math.max(...allAttempts.map((a) => a.percentage)) : null;

    const byLecture = lectures.map((lec) => {
      const lecDecks = decks.filter((d) => d.lectureId === lec.id);
      const lecAttempts = lecDecks.flatMap((d) => d.attempts);
      const avg =
        lecAttempts.length > 0
          ? Math.round(lecAttempts.reduce((s, a) => s + a.percentage, 0) / lecAttempts.length)
          : null;
      const best = lecAttempts.length > 0 ? Math.max(...lecAttempts.map((a) => a.percentage)) : null;
      return {
        lecture: lec,
        deckCount: lecDecks.length,
        attemptCount: lecAttempts.length,
        avg,
        best,
      };
    });

    return { totalDecks, totalCards, masteredCards, totalAttempts: allAttempts.length, avgScore, bestScore, byLecture };
  }, [decks, lectures]);

  const resetQuizRunner = (mode: 'quiz' | 'flip' = studyMode) => {
    setStudyMode(mode);
    setQuizActive(true);
    setCardIndex(0);
    setSelectedOption(null);
    setShowHint(false);
    setFlipRevealed(false);
    setAnswersLog([]);
    setQuizStartedAt(Date.now());
    setElapsedSeconds(0);
    setCompletedSummary(null);
  };

  const handleSelectOption = (optionIdx: number) => {
    if (!activeDeck || selectedOption !== null) return;
    const card = activeDeck.cards[cardIndex];
    if (!card) return;
    const isCorrect = optionIdx === card.correctIndex;
    setSelectedOption(optionIdx);
    setAnswersLog((prev) => [...prev, { cardId: card.id, chosen: optionIdx, correct: isCorrect }]);
  };

  const handleNextCard = () => {
    if (!activeDeck) return;
    if (cardIndex + 1 < activeDeck.cards.length) {
      setCardIndex((i) => i + 1);
      setSelectedOption(null);
      setShowHint(false);
      setFlipRevealed(false);
    } else if (studyMode === 'quiz') {
      const score = answersLog.filter((a) => a.correct).length;
      const total = activeDeck.cards.length;
      const percentage = total > 0 ? Math.round((score / total) * 100) : 0;
      const durationSeconds = Math.max(1, Math.floor((Date.now() - quizStartedAt) / 1000));
      const attempt: QuizAttempt = {
        id: createUniqueId('att'),
        deckId: activeDeck.id,
        completedAt: new Date().toISOString(),
        score,
        total,
        percentage,
        durationSeconds,
      };
      onRecordAttempt(activeDeck.id, attempt);
      setCompletedSummary(attempt);
      onNotify(`Quiz completed: ${score}/${total} (${percentage}%)`);
    } else {
      setQuizActive(false);
      onNotify('Finished flashcard review session');
    }
  };

  const handleGenerateDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError('');

    const linkedLecture = lectures.find((l) => l.id === linkedLectureId);
    const courseCode = linkedLecture?.courseCode || 'GENERAL';

    // Respect AI Processing Privacy Setting
    if (!settings.privacy.aiProcessingConsent) {
      const manualDeck: SlideDeck = {
        id: createUniqueId('deck'),
        title: deckTitleHint.trim() || selectedFile?.name || 'Manual Study Deck',
        courseCode,
        lectureId: linkedLecture?.id,
        sourceFileName: selectedFile?.name || 'Manual Notes',
        summary: 'Created locally with AI slide processing disabled by your privacy preferences. Add short quiz cards below.',
        createdAt: new Date().toISOString(),
        deadline: deadlineInput || undefined,
        reminderEnabled: Boolean(deadlineInput),
        reminderMinutes: deadlineReminderMinutes,
        cards: [
          {
            id: createUniqueId('card'),
            topic: 'Key Concept',
            question: pastedNotes.trim()
              ? `Review prompt from notes: ${pastedNotes.trim().slice(0, 100)}`
              : 'Sample manual question — edit or add your own short cards',
            options: ['Primary Concept', 'Secondary Detail', 'Supporting Example', 'Exception Case'],
            correctIndex: 0,
            hint: 'Add your own hint when creating cards.',
            explanation: 'Created locally without cloud AI processing.',
            mastered: false,
          },
        ],
        attempts: [],
      };
      onAddDeck(manualDeck);
      setActiveDeckId(manualDeck.id);
      setShowUploadPanel(false);
      setSelectedFile(null);
      setPastedNotes('');
      setDeckTitleHint('');
      onNotify('Created manual deck locally (AI processing disabled)');
      return;
    }

    if (inputMode === 'file' && !selectedFile) {
      setUploadError('Select slides (PDF, PowerPoint .pptx), a picture, lecture video, or switch to Paste Notes.');
      return;
    }
    if (inputMode === 'paste' && pastedNotes.trim().length < 20) {
      setUploadError('Paste at least 20 characters of lecture slide notes.');
      return;
    }

    setIsGenerating(true);
    try {
      let filePayload: { base64Data?: string; mimeType?: string; textContent?: string } = {};
      if (inputMode === 'file' && selectedFile) {
        filePayload = await readUploadedFile(selectedFile);
      } else {
        filePayload = { textContent: pastedNotes.trim() };
      }

      const res = await fetch('/api/slides/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: selectedFile?.name,
          mimeType: filePayload.mimeType,
          base64Data: filePayload.base64Data,
          textContent: filePayload.textContent,
          courseCode,
          deckTitleHint: deckTitleHint.trim(),
          cardCount,
        }),
      });

      const data = await parseJsonSafe<{
        error?: string;
        title?: string;
        summary?: string;
        cards?: QuizCard[];
      }>(res);

      if (!res.ok || !data.cards) {
        throw new Error(data.error || 'Could not generate short quiz cards from slides.');
      }

      const newDeck: SlideDeck = {
        id: createUniqueId('deck'),
        title: data.title || deckTitleHint.trim() || selectedFile?.name || 'Slide Quiz Deck',
        courseCode,
        lectureId: linkedLecture?.id,
        sourceFileName: settings.privacy.autoPurgeRawSlides
          ? `${selectedFile?.name || 'Pasted Notes'} (source purged)`
          : selectedFile?.name || 'Pasted Slide Notes',
        summary: data.summary || '',
        createdAt: new Date().toISOString(),
        deadline: deadlineInput || undefined,
        reminderEnabled: Boolean(deadlineInput),
        reminderMinutes: deadlineReminderMinutes,
        cards: data.cards,
        attempts: [],
      };

      // Immediately purge raw file references in memory
      filePayload = {};
      setSelectedFile(null);
      setPastedNotes('');
      setDeckTitleHint('');
      setDeadlineInput('');

      onAddDeck(newDeck);
      setActiveDeckId(newDeck.id);
      setShowUploadPanel(false);
      setQuizActive(false);
      onNotify(
        `Generated ${newDeck.cards.length} short quiz cards${
          settings.privacy.autoPurgeRawSlides ? ' · raw slide file purged' : ''
        }`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Quiz generation failed.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAddManualCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDeck || !newQuestion.trim()) return;
    const filledOpts = newOpts.map((o, idx) => o.trim() || `Option ${idx + 1}`);
    const card: QuizCard = {
      id: createUniqueId('card'),
      topic: newTopic.trim() || 'Custom Card',
      question: newQuestion.trim(),
      options: filledOpts,
      correctIndex: newCorrectIdx,
      hint: 'Custom study card',
      explanation: newExplanation.trim() || `Correct answer: ${filledOpts[newCorrectIdx]}`,
      mastered: false,
    };
    onUpdateDeck({
      ...activeDeck,
      cards: [...activeDeck.cards, card],
    });
    setNewTopic('');
    setNewQuestion('');
    setNewOpts(['', '', '', '']);
    setNewCorrectIdx(0);
    setNewExplanation('');
    setShowAddCard(false);
    onNotify('Added custom short card to deck');
  };

  const handleUpdateDeckDeadline = (deadlineValue: string, reminderMins: number) => {
    if (!activeDeck) return;
    onUpdateDeck({
      ...activeDeck,
      deadline: deadlineValue || undefined,
      reminderEnabled: Boolean(deadlineValue),
      reminderMinutes: reminderMins,
    });
    onNotify(deadlineValue ? 'Quiz deadline & reminder saved' : 'Quiz deadline cleared');
  };

  const handleExportDeckDeadlineIcs = (deck: SlideDeck) => {
    const payload = quizDeadlineToCalendarPayload(deck, settings.privacy.maskCalendarTitles);
    if (!payload) {
      onNotify('Set a quiz review deadline first to export a calendar reminder.');
      return;
    }
    const ics = buildIcsCalendar([payload]);
    downloadIcsFile(`quiz-deadline-${deck.courseCode.toLowerCase().replace(/\s+/g, '-')}.ics`, ics);
    onNotify('Downloaded quiz deadline reminder (.ics)');
  };

  return (
    <section aria-labelledby="quizzes-heading" className="space-y-8">
      {/* Page Header & Score Summary */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div className="space-y-1.5">
          <h1 id="quizzes-heading" className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Slide Quizzes & Score Progress
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            <span>{scoreOverview.totalDecks} Slide Decks</span>
            <span aria-hidden="true">·</span>
            <span>
              {scoreOverview.masteredCards}/{scoreOverview.totalCards} Cards Mastered
            </span>
            <span aria-hidden="true">·</span>
            <span>{scoreOverview.totalAttempts} Quiz Attempts</span>
            {scoreOverview.avgScore !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{scoreOverview.avgScore}% Avg Score</span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowUploadPanel((v) => !v);
            setQuizActive(false);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors whitespace-nowrap self-start lg:self-auto"
        >
          <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{showUploadPanel ? 'Back to Decks' : 'Upload Lecture Slides'}</span>
        </button>
      </div>

      {/* Upload Slides Panel */}
      {showUploadPanel && (
        <form
          onSubmit={handleGenerateDeck}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Upload Lecture Material for Short Quiz Cards
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Supports PDF slides, PowerPoint (.pptx), pictures (PNG/JPG/WEBP), lecture videos (MP4/WebM/MOV), Markdown, or pasted notes.
              </p>
            </div>
            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 self-start">
              <button
                type="button"
                onClick={() => setInputMode('file')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  inputMode === 'file'
                    ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Upload File
              </button>
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  inputMode === 'paste'
                    ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Paste Slide Notes
              </button>
            </div>
          </div>

          {!settings.privacy.aiProcessingConsent && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                AI slide processing is currently disabled in Privacy Options. Submitting will create a local manual deck where you can write your own short cards.
              </span>
            </div>
          )}

          {uploadError && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
              {uploadError}
            </div>
          )}

          {inputMode === 'file' ? (
            <label className="block rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B0F17]/70 p-8 text-center cursor-pointer hover:border-sky-500/70 transition-colors">
              <input
                type="file"
                accept=".pdf,.pptx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.mp4,.webm,.mov"
                className="sr-only"
                onChange={(e) => {
                  setSelectedFile(e.target.files?.[0] || null);
                  e.target.value = '';
                }}
              />
              <FileUp className="w-7 h-7 mx-auto text-sky-500 mb-2.5" aria-hidden="true" />
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {selectedFile ? selectedFile.name : 'Choose slides, picture, video, or PowerPoint'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {selectedFile
                  ? `${Math.round(selectedFile.size / 1024)} KB · Ready to extract short quiz cards`
                  : 'PDF, PowerPoint (.pptx), PNG/JPG/WEBP, MP4/WebM/MOV video, TXT/MD up to 20 MB'}
              </div>
            </label>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Lecture Slide Text or Key Bullets
              </label>
              <textarea
                rows={5}
                value={pastedNotes}
                onChange={(e) => setPastedNotes(e.target.value)}
                placeholder="Paste slide bullet points, definitions, or lecture summary..."
                className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Linked Lecture
              </label>
              <select
                value={linkedLectureId}
                onChange={(e) => setLinkedLectureId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="">General / Unlinked</option>
                {lectures.map((lec) => (
                  <option key={lec.id} value={lec.id}>
                    {lec.courseCode} · {lec.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Deck Title (Optional)
              </label>
              <input
                type="text"
                value={deckTitleHint}
                onChange={(e) => setDeckTitleHint(e.target.value)}
                placeholder="Week 5 Consensus Slides"
                className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Short Cards Count
              </label>
              <select
                value={cardCount}
                onChange={(e) => setCardCount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value={4}>4 short cards</option>
                <option value={6}>6 short cards</option>
                <option value={8}>8 short cards</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Quiz Review Deadline (Optional)
              </label>
              <input
                type="datetime-local"
                value={deadlineInput}
                onChange={(e) => setDeadlineInput(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {deadlineInput && (
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <span>Deadline reminder trigger:</span>
              <select
                value={deadlineReminderMinutes}
                onChange={(e) => setDeadlineReminderMinutes(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value={15}>15 minutes before</option>
                <option value={30}>30 minutes before</option>
                <option value={60}>1 hour before</option>
                <option value={1440}>1 day before</option>
              </select>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {settings.privacy.autoPurgeRawSlides
                ? 'Privacy active: Raw slide files are automatically purged after generating cards.'
                : 'Slide filenames are saved with your study deck.'}
            </span>
            <button
              type="submit"
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
            >
              {isGenerating ? 'Generating Quiz Cards...' : 'Generate Short Quiz Deck'}
            </button>
          </div>
        </form>
      )}

      {/* Main Two-Column Deck & Study Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Rail: Slide Decks + Lecture Score Summary */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] divide-y divide-slate-200 dark:divide-slate-800">
            <div className="px-4 py-3 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Slide Decks
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {decks.length} total
              </span>
            </div>

            {decks.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No slide decks yet. Upload lecture slides above to create your first short-card quiz.
              </div>
            ) : (
              decks.map((deck) => {
                const selected = deck.id === activeDeckId;
                const latest = deck.attempts[deck.attempts.length - 1];
                const best =
                  deck.attempts.length > 0
                    ? Math.max(...deck.attempts.map((a) => a.percentage))
                    : null;
                const mastered = deck.cards.filter((c) => c.mastered).length;

                return (
                  <button
                    key={deck.id}
                    type="button"
                    onClick={() => {
                      setActiveDeckId(deck.id);
                      setQuizActive(false);
                      setCompletedSummary(null);
                      setShowAddCard(false);
                      setSelectedOption(null);
                      setShowHint(false);
                      setFlipRevealed(false);
                    }}
                    className={`w-full text-left p-4 transition-colors space-y-1.5 ${
                      selected
                        ? 'bg-sky-500/10 dark:bg-sky-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-[#171F2E]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                      <span>{deck.courseCode}</span>
                      <span className="tabular-nums">
                        {best !== null ? `Best ${best}%` : `${deck.cards.length} cards`}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                      {deck.title}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>
                        {mastered}/{deck.cards.length} mastered
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {latest ? `Last ${latest.percentage}%` : 'No attempts yet'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Per-Lecture Score Summary Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Score Summary by Lecture
              </h2>
            </div>
            {scoreOverview.byLecture.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                Add lectures in the Timetable to track per-course quiz performance.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {scoreOverview.byLecture.map(({ lecture, deckCount, attemptCount, avg, best }) => (
                  <div key={lecture.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {lecture.courseCode}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {deckCount} {deckCount === 1 ? 'deck' : 'decks'} · {attemptCount} attempts
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {avg !== null ? `${avg}%` : '—'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {best !== null ? `Best ${best}%` : 'Unscored'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Right Main Stage: Deck Details, Short-Card Quiz Player, & Score History */}
        <div className="lg:col-span-8 space-y-6">
          {!activeDeck ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-12 text-center space-y-3">
              <Layers className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Select or Upload a Slide Deck
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Upload lecture slides to generate short quiz cards, practice with flip cards, and track quiz scores over time.
              </p>
            </div>
          ) : quizActive ? (
            /* Active Short-Card Quiz Player */
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 sm:p-8 space-y-6">
              {completedSummary ? (
                /* Completed Quiz Score Report */
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="text-xs font-mono text-sky-600 dark:text-sky-400">
                        Quiz Completed · {activeDeck.courseCode}
                      </div>
                      <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
                        Score: {completedSummary.score} / {completedSummary.total} ({completedSummary.percentage}%)
                      </h2>
                    </div>
                    <div className="font-mono tabular-nums text-right">
                      <div className="text-xs text-slate-500 dark:text-slate-400">Completion Time</div>
                      <div className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {completedSummary.durationSeconds}s
                      </div>
                    </div>
                  </div>

                  {/* Per-Card Answer Breakdown */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Card Review Breakdown
                    </h3>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                      {activeDeck.cards.map((card, i) => {
                        const entry = answersLog.find((a) => a.cardId === card.id);
                        const correct = entry?.correct ?? false;
                        return (
                          <div key={card.id} className="p-3.5 flex items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                Card {i + 1} · {card.topic}
                              </div>
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {card.question}
                              </div>
                              <div className="text-xs text-slate-600 dark:text-slate-400">
                                Answer: {card.options[card.correctIndex]}
                              </div>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${
                                correct
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {correct ? (
                                <>
                                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                                  <span>Correct</span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="w-4 h-4" aria-hidden="true" />
                                  <span>Review</span>
                                </>
                              )}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setQuizActive(false);
                        setCompletedSummary(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Return to Deck Summary</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => resetQuizRunner('quiz')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retake Quiz</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Active Short Card */
                (() => {
                  const currentCard = activeDeck.cards[cardIndex];
                  if (!currentCard) return null;
                  const progressPct = Math.round(((cardIndex + 1) / activeDeck.cards.length) * 100);

                  return (
                    <div className="space-y-6">
                      {/* Player Top Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setQuizActive(false)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                        >
                          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                          <span>Exit Session</span>
                        </button>
                        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          <span>
                            Card {cardIndex + 1} / {activeDeck.cards.length}
                          </span>
                          {studyMode === 'quiz' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                {elapsedSeconds}s
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Progress Bar */}
                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-sky-500 transition-all duration-200"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      {/* Card Topic & Mastery Toggle */}
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-mono text-sky-600 dark:text-sky-400">
                          {currentCard.topic}
                        </span>
                        <button
                          type="button"
                          onClick={() => onToggleCardMastered(activeDeck.id, currentCard.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                            currentCard.mastered
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{currentCard.mastered ? 'Mastered' : 'Mark Mastered'}</span>
                        </button>
                      </div>

                      {/* Question */}
                      <h2 className="font-display text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {currentCard.question}
                      </h2>

                      {studyMode === 'quiz' ? (
                        <div className="space-y-2.5">
                          {currentCard.options.map((opt, idx) => {
                            const isPicked = selectedOption === idx;
                            const isCorrect = idx === currentCard.correctIndex;
                            const revealed = selectedOption !== null;

                            let styleClass =
                              'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] hover:border-sky-500/60 text-slate-800 dark:text-slate-200';
                            if (revealed) {
                              if (isCorrect) {
                                styleClass =
                                  'border-emerald-500/70 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
                              } else if (isPicked) {
                                styleClass =
                                  'border-rose-500/70 bg-rose-500/10 text-rose-700 dark:text-rose-300';
                              } else {
                                styleClass =
                                  'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-[#0B0F17]/50 text-slate-400 dark:text-slate-500';
                              }
                            }

                            return (
                              <button
                                key={idx}
                                type="button"
                                disabled={revealed}
                                onClick={() => handleSelectOption(idx)}
                                className={`w-full text-left px-4 py-3.5 rounded-xl border text-sm font-medium transition-colors flex items-center justify-between gap-3 ${styleClass}`}
                              >
                                <span>
                                  <span className="font-mono text-xs opacity-70 mr-2.5">
                                    {String.fromCharCode(65 + idx)}.
                                  </span>
                                  {opt}
                                </span>
                                {revealed && isCorrect && (
                                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" aria-hidden="true" />
                                )}
                                {revealed && isPicked && !isCorrect && (
                                  <XCircle className="w-4 h-4 shrink-0 text-rose-500" aria-hidden="true" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        /* Flip Recall Card Mode */
                        <div className="space-y-4">
                          {flipRevealed ? (
                            <div className="p-5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2">
                              <div className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                                Answer
                              </div>
                              <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
                                {currentCard.options[currentCard.correctIndex]}
                              </div>
                              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                {currentCard.explanation}
                              </p>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setFlipRevealed(true)}
                              className="w-full py-10 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-sky-500 text-sm font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors"
                            >
                              <Eye className="w-4 h-4" aria-hidden="true" />
                              <span>Reveal Short Answer</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Hint / Explanation Footer */}
                      <div className="pt-3 space-y-3 border-t border-slate-200 dark:border-slate-800">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="text-xs text-slate-600 dark:text-slate-400 max-w-lg">
                            {selectedOption !== null ? (
                              <span className="text-slate-700 dark:text-slate-300">
                                {currentCard.explanation}
                              </span>
                            ) : showHint ? (
                              <span>Hint: {currentCard.hint}</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setShowHint(true)}
                                className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                              >
                                Show recall hint
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-auto">
                            <button
                              type="button"
                              onClick={() => setReportingCard(currentCard)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 transition-colors whitespace-nowrap"
                            >
                              <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Report Wrong Answer</span>
                            </button>

                            {(selectedOption !== null || (studyMode === 'flip' && flipRevealed)) && (
                              <button
                                type="button"
                                onClick={handleNextCard}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white transition-colors"
                              >
                                <span>
                                  {cardIndex + 1 === activeDeck.cards.length
                                    ? studyMode === 'quiz'
                                      ? 'Finish & View Score'
                                      : 'Complete Review'
                                    : 'Next Card'}
                                </span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {(selectedOption !== null || (studyMode === 'flip' && flipRevealed)) && (
                          <ExplainCardPanel
                            card={currentCard}
                            courseCode={activeDeck.courseCode}
                            selectedOption={selectedOption}
                            aiEnabled={settings.privacy.aiProcessingConsent}
                          />
                        )}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          ) : (
            /* Deck Overview, Score Progress Over Time, Deadline Reminder & Short Cards */
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                      <span>{activeDeck.courseCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeDeck.sourceFileName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeDeck.cards.length} Short Cards</span>
                    </div>
                    <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                      {activeDeck.title}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onDeleteDeck(activeDeck.id);
                      setActiveDeckId(decks.find((d) => d.id !== activeDeck.id)?.id || null);
                      onNotify(`Deleted deck "${activeDeck.title}"`);
                    }}
                    aria-label="Delete slide deck"
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors self-start"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {activeDeck.summary && (
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {activeDeck.summary}
                  </p>
                )}

                {/* Launch Quiz / Flip Cards */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={activeDeck.cards.length === 0}
                    onClick={() => resetQuizRunner('quiz')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white transition-colors"
                  >
                    <span>Start Scored Quiz ({activeDeck.cards.length} Cards)</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={activeDeck.cards.length === 0}
                    onClick={() => resetQuizRunner('flip')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Quick Flip Cards</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddCard((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Short Card</span>
                  </button>
                </div>

                {/* Add Manual Short Card Inline Form */}
                {showAddCard && (
                  <form
                    onSubmit={handleAddManualCard}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Add Custom Short Quiz Card
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAddCard(false)}
                        aria-label="Close card creator"
                        className="text-slate-400 hover:text-slate-200"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={newTopic}
                        onChange={(e) => setNewTopic(e.target.value)}
                        placeholder="Topic (e.g. Quorum)"
                        className="px-3 py-2 rounded-lg text-xs bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        required
                        value={newQuestion}
                        onChange={(e) => setNewQuestion(e.target.value)}
                        placeholder="Question prompt..."
                        className="sm:col-span-2 px-3 py-2 rounded-lg text-xs bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {newOpts.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="correctOpt"
                            checked={newCorrectIdx === idx}
                            onChange={() => setNewCorrectIdx(idx)}
                            aria-label={`Mark option ${idx + 1} correct`}
                          />
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) =>
                              setNewOpts((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                            }
                            placeholder={`Choice ${String.fromCharCode(65 + idx)}`}
                            className="w-full px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={newExplanation}
                        onChange={(e) => setNewExplanation(e.target.value)}
                        placeholder="Short explanation shown after answering..."
                        className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white"
                      >
                        Save Card
                      </button>
                    </div>
                  </form>
                )}

                {/* Quiz Deadline & Outlook/Calendar Sync */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <Bell className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Quiz Deadline:
                    </span>
                    <input
                      type="datetime-local"
                      value={activeDeck.deadline || ''}
                      onChange={(e) =>
                        handleUpdateDeckDeadline(e.target.value, activeDeck.reminderMinutes)
                      }
                      className="px-2.5 py-1 rounded-md font-mono text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    />
                    {activeDeck.deadline && (
                      <select
                        value={activeDeck.reminderMinutes}
                        onChange={(e) =>
                          handleUpdateDeckDeadline(activeDeck.deadline || '', Number(e.target.value))
                        }
                        className="px-2.5 py-1 rounded-md text-xs bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                      >
                        <option value={15}>15m prior</option>
                        <option value={30}>30m prior</option>
                        <option value={60}>1h prior</option>
                        <option value={1440}>1d prior</option>
                      </select>
                    )}
                  </div>

                  {activeDeck.deadline && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleExportDeckDeadlineIcs(activeDeck)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>.ics</span>
                      </button>
                      {(() => {
                        const payload = quizDeadlineToCalendarPayload(
                          activeDeck,
                          settings.privacy.maskCalendarTitles
                        );
                        if (!payload) return null;
                        return (
                          <a
                            href={buildCalendarDeepLink('outlook_live', payload)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Outlook</span>
                          </a>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>

              {/* Saved Quiz Score History Over Time */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    Quiz Score Progress Over Time
                  </h3>
                  {activeDeck.attempts.length > 0 && (
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {activeDeck.attempts.length} recorded{' '}
                      {activeDeck.attempts.length === 1 ? 'attempt' : 'attempts'}
                    </span>
                  )}
                </div>

                {activeDeck.attempts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Complete a scored quiz session above to save your first score and track progress over time.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {activeDeck.attempts.map((att, idx) => (
                      <div key={att.id} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                          <span className="text-slate-600 dark:text-slate-300">
                            Attempt {idx + 1} · {new Date(att.completedAt).toLocaleDateString()}
                          </span>
                          <span className="text-slate-900 dark:text-slate-100 font-semibold">
                            {att.score}/{att.total} ({att.percentage}%) · {att.durationSeconds}s
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-[#0B0F17] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              att.percentage >= 80
                                ? 'bg-emerald-500'
                                : att.percentage >= 60
                                ? 'bg-sky-500'
                                : 'bg-amber-500'
                            }`}
                            style={{ width: `${att.percentage}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Short Cards Preview Grid */}
              <div className="space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Short Cards in This Deck ({activeDeck.cards.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activeDeck.cards.map((card, i) => (
                    <div
                      key={card.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-mono">
                        <span className="text-slate-500 dark:text-slate-400">
                          {String(i + 1).padStart(2, '0')} · {card.topic}
                        </span>
                        <button
                          type="button"
                          onClick={() => onToggleCardMastered(activeDeck.id, card.id)}
                          className={`text-xs font-medium ${
                            card.mastered
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {card.mastered ? 'Mastered' : 'In Review'}
                        </button>
                      </div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 line-clamp-2">
                        {card.question}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* AI Course Q&A Tutor */}
              <CourseAssistantPanel
                activeDeck={activeDeck}
                lectures={lectures}
                aiEnabled={settings.privacy.aiProcessingConsent}
                onNotify={onNotify}
              />
            </div>
          )}
        </div>
      </div>

      {activeDeck && reportingCard && (
        <WrongAnswerModal
          isOpen={Boolean(reportingCard)}
          deck={activeDeck}
          card={reportingCard}
          onClose={() => setReportingCard(null)}
          onNotify={onNotify}
        />
      )}
    </section>
  );
};
