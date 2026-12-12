import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import type {
  AppSettings,
  CustomEvent,
  FeedbackTicket,
  Lecture,
  QuizAttempt,
  SettingsSectionId,
  SlideDeck,
  TabId,
  WorkspaceState,
} from './types';
import {
  createSeedWorkspace,
  SEED_DECK_IDS,
  SEED_EVENT_IDS,
  SEED_LECTURE_IDS,
} from './data/seed';
import { TopBar } from './components/TopBar';
import { TimetableView } from './components/TimetableView';
import { SlideQuizView } from './components/SlideQuizView';
import { EventsRemindersView } from './components/EventsRemindersView';
import { SettingsView } from './components/SettingsView';
import { QuickAddModal } from './components/QuickAddModal';
import { getNextOccurrenceForDay } from './utils/calendar';
import { playReminderTone } from './utils/sound';
import { createUniqueId, dedupeWorkspace } from './utils/ids';
import { OfflineIndicator, PWAInstallButton } from './added-parts/pwa/PWAInstallBanner';

const LOCAL_STORAGE_KEY = 'lectura_workspace_v1';

interface ActiveAlert {
  id: string;
  title: string;
  subtitle: string;
}

function isWithinQuietHours(settings: AppSettings['notifications']): boolean {
  if (!settings.quietHoursEnabled) return false;
  const now = new Date();
  const currentMins = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = settings.quietStart.split(':').map(Number);
  const [eh, em] = settings.quietEnd.split(':').map(Number);
  const start = sh * 60 + sm;
  const end = eh * 60 + em;
  if (start <= end) {
    return currentMins >= start && currentMins <= end;
  }
  return currentMins >= start || currentMins <= end;
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => {
    try {
      const cached = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as WorkspaceState;
        return dedupeWorkspace(parsed);
      }
    } catch {
      // Ignore storage read errors
    }
    return createSeedWorkspace();
  });

  const [isLoaded, setIsLoaded] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>('timetable');
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('preferences');
  const [focusedDeckId, setFocusedDeckId] = useState<string | null>(null);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [activeAlert, setActiveAlert] = useState<ActiveAlert | null>(null);

  const triggeredIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const hasUserMutatedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  // Load persisted workspace from server unless local-only mode is active
  useEffect(() => {
    let cancelled = false;
    async function loadWorkspace() {
      try {
        const cachedRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as WorkspaceState;
          if (cached.settings?.privacy?.localOnlyMode) {
            const cleanCached = dedupeWorkspace(cached);
            if (!cancelled && !hasUserMutatedRef.current) {
              setWorkspace(cleanCached);
              setIsLoaded(true);
            }
            return;
          }
        }
        const res = await fetch('/api/workspace');
        if (res.ok) {
          const serverData = dedupeWorkspace((await res.json()) as WorkspaceState);
          if (!cancelled && !hasUserMutatedRef.current) {
            setWorkspace(serverData);
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(serverData));
          }
        }
      } catch {
        // Fallback to local state
      } finally {
        if (!cancelled) {
          setIsLoaded(true);
        }
      }
    }
    loadWorkspace();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist workspace to localStorage and server (respecting Local-Only Privacy Mode)
  useEffect(() => {
    if (!isLoaded && !hasUserMutatedRef.current) return;
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // Ignore quota errors
    }

    if (workspace.settings.privacy.localOnlyMode) return;

    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      fetch('/api/workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(workspace),
      }).catch(() => {});
    }, 300);

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [workspace, isLoaded]);

  // Apply Dark / Light / High-Contrast, font scale, and reduce motion classes to <html>
  useEffect(() => {
    const root = document.documentElement;
    const { theme, fontScale, reduceMotion } = workspace.settings;

    if (theme === 'light') {
      root.classList.remove('dark', 'high-contrast');
    } else if (theme === 'high-contrast') {
      root.classList.add('dark', 'high-contrast');
    } else {
      root.classList.add('dark');
      root.classList.remove('high-contrast');
    }

    if (reduceMotion) {
      root.classList.add('reduce-motion');
    } else {
      root.classList.remove('reduce-motion');
    }

    root.style.fontSize =
      fontScale === 'compact' ? '14px' : fontScale === 'comfortable' ? '17px' : '15px';
  }, [workspace.settings]);

  // Reminder Scheduler: checks lectures, custom events, and quiz deadlines every 30s
  const fireReminder = useCallback(
    (id: string, title: string, subtitle: string) => {
      setActiveAlert({ id, title, subtitle });

      const { notifications } = workspace.settings;
      if (notifications.soundEnabled && !isWithinQuietHours(notifications)) {
        playReminderTone(notifications.soundTone);
      }
      if (
        notifications.browserNotifications &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(title, { body: subtitle });
        } catch {
          // Ignore Notification errors in restricted frames
        }
      }
    },
    [workspace.settings]
  );

  useEffect(() => {
    const checkReminders = () => {
      const now = Date.now();

      for (const lec of workspace.lectures) {
        if (!lec.reminderEnabled || lec.reminderMinutes <= 0) continue;
        for (const day of lec.days) {
          const target = getNextOccurrenceForDay(day, lec.startTime);
          const triggerMs = target.getTime() - lec.reminderMinutes * 60_000;
          const key = `lec-${lec.id}-${target.toISOString().slice(0, 16)}`;
          if (now >= triggerMs && now <= target.getTime() && !triggeredIdsRef.current.has(key)) {
            triggeredIdsRef.current.add(key);
            fireReminder(
              key,
              `${lec.courseCode}: ${lec.title}`,
              `Lecture starts in ${lec.reminderMinutes} min · ${lec.location}`
            );
          }
        }
      }

      for (const ev of workspace.events) {
        if (!ev.reminderEnabled || ev.reminderMinutes <= 0) continue;
        const [y, m, d] = ev.date.split('-').map(Number);
        const [hh, mm] = ev.startTime.split(':').map(Number);
        const target = new Date(y, (m || 1) - 1, d || 1, hh || 9, mm || 0, 0, 0);
        const triggerMs = target.getTime() - ev.reminderMinutes * 60_000;
        const key = `evt-${ev.id}-${ev.date}-${ev.startTime}`;
        if (now >= triggerMs && now <= target.getTime() && !triggeredIdsRef.current.has(key)) {
          triggeredIdsRef.current.add(key);
          fireReminder(
            key,
            ev.title,
            `${ev.category} in ${ev.reminderMinutes} min · ${ev.location}`
          );
        }
      }

      for (const deck of workspace.decks) {
        if (!deck.deadline || !deck.reminderEnabled || deck.reminderMinutes <= 0) continue;
        const target = new Date(deck.deadline);
        if (Number.isNaN(target.getTime())) continue;
        const triggerMs = target.getTime() - deck.reminderMinutes * 60_000;
        const key = `quiz-${deck.id}-${deck.deadline}`;
        if (now >= triggerMs && now <= target.getTime() && !triggeredIdsRef.current.has(key)) {
          triggeredIdsRef.current.add(key);
          fireReminder(
            key,
            `Quiz Deadline: ${deck.title}`,
            `${deck.courseCode} · Due in ${deck.reminderMinutes} min`
          );
        }
      }
    };

    checkReminders();
    const interval = window.setInterval(checkReminders, 30_000);
    return () => window.clearInterval(interval);
  }, [workspace.lectures, workspace.events, workspace.decks, fireReminder]);

  // State Mutations
  const handleAddLecture = (lecture: Omit<Lecture, 'id'>) => {
    hasUserMutatedRef.current = true;
    const newLec: Lecture = {
      ...lecture,
      days: Array.from(new Set(lecture.days)),
      id: createUniqueId('lec'),
    };
    setWorkspace((prev) => ({
      ...prev,
      lectures: [...prev.lectures.filter((l) => !SEED_LECTURE_IDS.has(l.id)), newLec],
    }));
  };

  const handleAddLectures = (lecturesToAdd: Array<Omit<Lecture, 'id'>>) => {
    hasUserMutatedRef.current = true;
    const created: Lecture[] = lecturesToAdd.map((lecture) => ({
      ...lecture,
      days: Array.from(new Set(lecture.days)),
      id: createUniqueId('lec'),
    }));
    setWorkspace((prev) => ({
      ...prev,
      lectures: [...prev.lectures.filter((l) => !SEED_LECTURE_IDS.has(l.id)), ...created],
    }));
  };

  const handleUpdateLecture = (lecture: Lecture) => {
    hasUserMutatedRef.current = true;
    const normalized: Lecture = {
      ...lecture,
      days: Array.from(new Set(lecture.days)),
    };
    setWorkspace((prev) => ({
      ...prev,
      lectures: prev.lectures.map((l) => (l.id === normalized.id ? normalized : l)),
    }));
  };

  const handleDeleteLecture = (id: string) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({
      ...prev,
      lectures: prev.lectures.filter((l) => l.id !== id),
    }));
  };

  const handleAddDeck = (deck: SlideDeck) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({
      ...prev,
      decks: [deck, ...prev.decks.filter((d) => !SEED_DECK_IDS.has(d.id))],
    }));
  };

  const handleUpdateDeck = (deck: SlideDeck) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({
      ...prev,
      decks: prev.decks.map((d) => (d.id === deck.id ? deck : d)),
    }));
  };

  const handleDeleteDeck = (deckId: string) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({
      ...prev,
      decks: prev.decks.filter((d) => d.id !== deckId),
    }));
  };

  const handleRecordAttempt = (deckId: string, attempt: QuizAttempt) => {
    hasUserMutatedRef.current = true;
    const deck = workspace.decks.find((d) => d.id === deckId);
    setWorkspace((prev) => ({
      ...prev,
      decks: prev.decks.map((d) =>
        d.id === deckId ? { ...d, attempts: [...d.attempts, attempt] } : d
      ),
    }));
    if (!workspace.settings.privacy.localOnlyMode) {
      fetch('/api/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'quiz_completed',
          summary: `Completed "${deck?.title || 'Slide Quiz'}": ${attempt.score}/${attempt.total} (${attempt.percentage}%)`,
          courseCode: deck?.courseCode,
        }),
      }).catch(() => {});
    }
  };

  const handleToggleCardMastered = (deckId: string, cardId: string) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({
      ...prev,
      decks: prev.decks.map((d) =>
        d.id === deckId
          ? {
              ...d,
              cards: d.cards.map((c) => (c.id === cardId ? { ...c, mastered: !c.mastered } : c)),
            }
          : d
      ),
    }));
  };

  const handleAddEvent = (ev: Omit<CustomEvent, 'id'>) => {
    hasUserMutatedRef.current = true;
    const created: CustomEvent = { ...ev, id: createUniqueId('evt') };
    setWorkspace((prev) => ({
      ...prev,
      events: [...prev.events.filter((e) => !SEED_EVENT_IDS.has(e.id)), created],
    }));
  };

  const handleAddEvents = (eventsToAdd: Array<Omit<CustomEvent, 'id'>>) => {
    hasUserMutatedRef.current = true;
    const created: CustomEvent[] = eventsToAdd.map((ev) => ({
      ...ev,
      id: createUniqueId('evt'),
    }));
    setWorkspace((prev) => ({
      ...prev,
      events: [...prev.events.filter((e) => !SEED_EVENT_IDS.has(e.id)), ...created],
    }));
  };

  const handleUpdateEvent = (ev: CustomEvent) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({
      ...prev,
      events: prev.events.map((e) => (e.id === ev.id ? ev : e)),
    }));
  };

  const handleDeleteEvent = (id: string) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({
      ...prev,
      events: prev.events.filter((e) => e.id !== id),
    }));
  };

  const handleUpdateSettings = (nextSettings: AppSettings) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({ ...prev, settings: nextSettings }));
  };

  const handleSubmitFeedback = (ticket: FeedbackTicket) => {
    hasUserMutatedRef.current = true;
    setWorkspace((prev) => ({ ...prev, feedback: [ticket, ...prev.feedback] }));
  };

  const handleEraseAllData = async () => {
    hasUserMutatedRef.current = true;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    try {
      await fetch('/api/workspace', { method: 'DELETE' });
    } catch {
      // Continue local reset
    }
    const empty = createSeedWorkspace();
    empty.lectures = [];
    empty.decks = [];
    empty.events = [];
    empty.feedback = [];
    empty.wrongAnswerReports = [];
    empty.activityLog = [];
    localStorage.removeItem(LOCAL_STORAGE_KEY);
    setWorkspace(empty);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100 pb-16 md:pb-0">
      <TopBar
        activeTab={activeTab}
        onSelectTab={(tab) => setActiveTab(tab)}
        onQuickAdd={() => setIsQuickAddOpen(true)}
      />

      {/* Active Reminder Alert Banner */}
      {activeAlert && (
        <div
          role="alert"
          className="border-b border-sky-500/30 bg-sky-500/10 dark:bg-sky-950/50"
        >
          <div className="max-w-[1240px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <BellRing className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              <div className="text-xs sm:text-sm truncate">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {activeAlert.title}
                </span>
                <span className="mx-2 text-slate-400">·</span>
                <span className="text-slate-600 dark:text-slate-300">{activeAlert.subtitle}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const snoozed = activeAlert;
                  setActiveAlert(null);
                  notify('Reminder snoozed for 5 minutes');
                  window.setTimeout(() => {
                    fireReminder(`${snoozed.id}-snooze`, snoozed.title, snoozed.subtitle);
                  }, 5 * 60_000);
                }}
                className="px-2.5 py-1 rounded-md text-xs font-medium border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500/10"
              >
                Snooze 5m
              </button>
              <button
                type="button"
                onClick={() => setActiveAlert(null)}
                aria-label="Dismiss reminder"
                className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-[1240px] mx-auto px-4 sm:px-6 py-8">
        {activeTab === 'timetable' && (
          <TimetableView
            lectures={workspace.lectures}
            decks={workspace.decks}
            settings={workspace.settings}
            onAddLecture={handleAddLecture}
            onAddLectures={handleAddLectures}
            onUpdateLecture={handleUpdateLecture}
            onDeleteLecture={handleDeleteLecture}
            onOpenDeck={(deckId) => {
              setFocusedDeckId(deckId);
              setActiveTab('quizzes');
            }}
            onNotify={notify}
          />
        )}

        {activeTab === 'quizzes' && (
          <SlideQuizView
            decks={workspace.decks}
            lectures={workspace.lectures}
            settings={workspace.settings}
            focusedDeckId={focusedDeckId}
            onClearFocusedDeck={() => setFocusedDeckId(null)}
            onAddDeck={handleAddDeck}
            onUpdateDeck={handleUpdateDeck}
            onDeleteDeck={handleDeleteDeck}
            onRecordAttempt={handleRecordAttempt}
            onToggleCardMastered={handleToggleCardMastered}
            onNotify={notify}
          />
        )}

        {activeTab === 'reminders' && (
          <EventsRemindersView
            lectures={workspace.lectures}
            events={workspace.events}
            decks={workspace.decks}
            settings={workspace.settings}
            onAddEvent={handleAddEvent}
            onAddEvents={handleAddEvents}
            onUpdateEvent={handleUpdateEvent}
            onDeleteEvent={handleDeleteEvent}
            onUpdateLecture={handleUpdateLecture}
            onUpdateDeck={handleUpdateDeck}
            onTriggerTestReminder={() =>
              fireReminder(
                createUniqueId('test'),
                'Reminder Check: Upcoming Lecture',
                'Synced alert with sound & desktop notification preferences'
              )
            }
            onNotify={notify}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            workspace={workspace}
            activeSection={settingsSection}
            onChangeSection={setSettingsSection}
            onUpdateSettings={handleUpdateSettings}
            onSubmitFeedback={handleSubmitFeedback}
            onEraseAllData={handleEraseAllData}
            onNotify={notify}
          />
        )}
      </main>

      {/* Quiet Utility Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 py-5 mt-8">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>Lectura Academic Workspace</span>
          <div className="flex flex-wrap items-center gap-5">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => {
                setSettingsSection('insights');
                setActiveTab('settings');
              }}
              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              Activity &amp; Admin Stats
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsSection('privacy');
                setActiveTab('settings');
              }}
              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              Privacy Options
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsSection('feedback');
                setActiveTab('settings');
              }}
              className="hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
            >
              Feedback to Administrators
            </button>
          </div>
        </div>
      </footer>

      <QuickAddModal
        isOpen={isQuickAddOpen}
        onClose={() => setIsQuickAddOpen(false)}
        onNavigate={(tab) => setActiveTab(tab)}
      />

      <OfflineIndicator />

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 md:bottom-6 right-4 sm:right-6 z-40 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#182030] text-xs font-medium text-slate-900 dark:text-slate-100 shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
