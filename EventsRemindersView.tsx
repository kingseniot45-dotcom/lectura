import React, { useMemo, useState } from 'react';
import {
  Bell,
  CalendarPlus,
  ExternalLink,
  FileUp,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CustomEvent,
  EventCategory,
  Lecture,
  SlideDeck,
  UnifiedReminder,
} from '../types';
import {
  buildCalendarDeepLink,
  buildIcsCalendar,
  downloadIcsFile,
  eventToCalendarPayload,
  getLectureDurationMinutes,
  getNextOccurrenceForDay,
  lectureToCalendarPayload,
  quizDeadlineToCalendarPayload,
  type CalendarExportPayload,
} from '../utils/calendar';
import { playReminderTone } from '../utils/sound';
import { readUploadedFile } from '../utils/fileReader';
import { parseJsonSafe } from '../utils/http';

interface EventsRemindersViewProps {
  lectures: Lecture[];
  events: CustomEvent[];
  decks: SlideDeck[];
  settings: AppSettings;
  onAddEvent: (ev: Omit<CustomEvent, 'id'>) => void;
  onAddEvents?: (evs: Array<Omit<CustomEvent, 'id'>>) => void;
  onUpdateEvent: (ev: CustomEvent) => void;
  onDeleteEvent: (id: string) => void;
  onUpdateLecture: (lec: Lecture) => void;
  onUpdateDeck: (deck: SlideDeck) => void;
  onTriggerTestReminder: () => void;
  onNotify: (msg: string) => void;
}

const CATEGORIES: EventCategory[] = ['Exam', 'Assignment', 'Study Group', 'Office Hours', 'Personal'];

function formatCountdown(target: Date): string {
  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) return 'Due now';
  const mins = Math.round(diffMs / 60_000);
  if (mins < 60) return `In ${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `In ${hours}h`;
  const days = Math.round(hours / 24);
  return `In ${days}d`;
}

export const EventsRemindersView: React.FC<EventsRemindersViewProps> = ({
  lectures,
  events,
  decks,
  settings,
  onAddEvent,
  onAddEvents,
  onUpdateEvent,
  onDeleteEvent,
  onUpdateLecture,
  onUpdateDeck,
  onTriggerTestReminder,
  onNotify,
}) => {
  const [filter, setFilter] = useState<'all' | 'lecture' | 'event' | 'quiz'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CustomEvent | null>(null);

  // Event form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<EventCategory>('Assignment');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState('14:00');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderMinutes, setReminderMinutes] = useState(settings.notifications.defaultLeadMinutes);
  const [lectureId, setLectureId] = useState('');

  // Import Events (Text / Picture / PDF / PowerPoint) state
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'file' | 'text'>('file');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importText, setImportText] = useState('');
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [importError, setImportError] = useState('');
  const [importedEvents, setImportedEvents] = useState<Array<Omit<CustomEvent, 'id'> & { selected: boolean }>>([]);

  const unifiedReminders = useMemo<Array<UnifiedReminder & { payload: CalendarExportPayload; enabled: boolean }>>(() => {
    const items: Array<UnifiedReminder & { payload: CalendarExportPayload; enabled: boolean }> = [];

    for (const lec of lectures) {
      const nextDates = lec.days.map((d) => getNextOccurrenceForDay(d, lec.startTime));
      nextDates.sort((a, b) => a.getTime() - b.getTime());
      const nextTarget = nextDates[0] || new Date();
      const triggerAt = new Date(nextTarget.getTime() - lec.reminderMinutes * 60_000);
      items.push({
        id: `rem-lec-${lec.id}`,
        sourceType: 'lecture',
        sourceId: lec.id,
        title: `${lec.courseCode}: ${lec.title}`,
        subtitle: `Lecture · ${lec.days.join(', ')}`,
        targetDate: nextTarget,
        triggerAt,
        leadMinutes: lec.reminderMinutes,
        location: lec.location,
        courseCode: lec.courseCode,
        durationMinutes: getLectureDurationMinutes(lec),
        recurringDays: lec.days,
        enabled: lec.reminderEnabled,
        payload: lectureToCalendarPayload(lec, settings.privacy.maskCalendarTitles),
      });
    }

    for (const ev of events) {
      const [y, m, d] = ev.date.split('-').map(Number);
      const [hh, mm] = ev.startTime.split(':').map(Number);
      const targetDate = new Date(y, (m || 1) - 1, d || 1, hh || 9, mm || 0, 0, 0);
      const triggerAt = new Date(targetDate.getTime() - ev.reminderMinutes * 60_000);
      items.push({
        id: `rem-evt-${ev.id}`,
        sourceType: 'event',
        sourceId: ev.id,
        title: ev.title,
        subtitle: ev.category,
        targetDate,
        triggerAt,
        leadMinutes: ev.reminderMinutes,
        location: ev.location || 'Scheduled Event',
        durationMinutes: ev.durationMinutes,
        enabled: ev.reminderEnabled,
        payload: eventToCalendarPayload(ev, settings.privacy.maskCalendarTitles),
      });
    }

    for (const deck of decks) {
      const payload = quizDeadlineToCalendarPayload(deck, settings.privacy.maskCalendarTitles);
      if (!payload || !deck.deadline) continue;
      const targetDate = new Date(deck.deadline);
      const triggerAt = new Date(targetDate.getTime() - deck.reminderMinutes * 60_000);
      items.push({
        id: `rem-quiz-${deck.id}`,
        sourceType: 'quiz',
        sourceId: deck.id,
        title: `Quiz Deadline: ${deck.title}`,
        subtitle: `Slide Quiz · ${deck.courseCode}`,
        targetDate,
        triggerAt,
        leadMinutes: deck.reminderMinutes,
        location: 'Lectura Slide Quizzes',
        courseCode: deck.courseCode,
        durationMinutes: 45,
        enabled: deck.reminderEnabled,
        payload,
      });
    }

    return items.sort((a, b) => a.targetDate.getTime() - b.targetDate.getTime());
  }, [lectures, events, decks, settings.privacy.maskCalendarTitles]);

  const filteredItems = useMemo(() => {
    if (filter === 'all') return unifiedReminders;
    return unifiedReminders.filter((item) => item.sourceType === filter);
  }, [unifiedReminders, filter]);

  const openCreateModal = () => {
    setEditingEvent(null);
    setTitle('');
    setCategory('Assignment');
    setDate(new Date().toISOString().slice(0, 10));
    setStartTime('14:00');
    setDurationMinutes(60);
    setLocation('');
    setNotes('');
    setReminderEnabled(true);
    setReminderMinutes(settings.notifications.defaultLeadMinutes);
    setLectureId('');
    setIsModalOpen(true);
  };

  const openEditModal = (ev: CustomEvent) => {
    setEditingEvent(ev);
    setTitle(ev.title);
    setCategory(ev.category);
    setDate(ev.date);
    setStartTime(ev.startTime);
    setDurationMinutes(ev.durationMinutes);
    setLocation(ev.location);
    setNotes(ev.notes);
    setReminderEnabled(ev.reminderEnabled);
    setReminderMinutes(ev.reminderMinutes);
    setLectureId(ev.lectureId || '');
    setIsModalOpen(true);
  };

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const payload: Omit<CustomEvent, 'id'> = {
      title: title.trim(),
      category,
      date,
      startTime,
      durationMinutes: Number(durationMinutes) || 60,
      location: location.trim() || 'Campus / Remote',
      notes: notes.trim(),
      reminderEnabled,
      reminderMinutes,
      lectureId: lectureId || undefined,
    };

    if (editingEvent) {
      onUpdateEvent({ ...payload, id: editingEvent.id });
      onNotify(`Updated event "${payload.title}"`);
    } else {
      onAddEvent(payload);
      onNotify(`Added custom event "${payload.title}"`);
    }
    setIsModalOpen(false);
  };

  const handleReminderLeadChange = (
    sourceType: UnifiedReminder['sourceType'],
    sourceId: string,
    newMinutes: number
  ) => {
    const enabled = newMinutes > 0;
    if (sourceType === 'lecture') {
      const target = lectures.find((l) => l.id === sourceId);
      if (target) {
        onUpdateLecture({
          ...target,
          reminderEnabled: enabled,
          reminderMinutes: enabled ? newMinutes : target.reminderMinutes,
        });
      }
    } else if (sourceType === 'event') {
      const target = events.find((ev) => ev.id === sourceId);
      if (target) {
        onUpdateEvent({
          ...target,
          reminderEnabled: enabled,
          reminderMinutes: enabled ? newMinutes : target.reminderMinutes,
        });
      }
    } else if (sourceType === 'quiz') {
      const target = decks.find((d) => d.id === sourceId);
      if (target) {
        onUpdateDeck({
          ...target,
          reminderEnabled: enabled,
          reminderMinutes: enabled ? newMinutes : target.reminderMinutes,
        });
      }
    }
    onNotify(enabled ? `Reminder updated to ${newMinutes} min prior` : 'Reminder muted for this item');
  };

  const handleExportAllIcs = () => {
    const payloads = filteredItems.map((i) => i.payload);
    if (payloads.length === 0) {
      onNotify('No items to export.');
      return;
    }
    const ics = buildIcsCalendar(payloads);
    downloadIcsFile('lectura-reminders.ics', ics);
    onNotify(`Exported ${payloads.length} calendar events with reminder alarms (.ics)`);
  };

  const openImportModal = () => {
    setImportFile(null);
    setImportText('');
    setImportError('');
    setImportedEvents([]);
    setIsImportOpen(true);
  };

  const handleParseEvents = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError('');

    if (!settings.privacy.aiProcessingConsent) {
      setImportError('Enable "Allow AI Slide-to-Quiz Extraction" in Settings -> Privacy Options to parse files or text.');
      return;
    }

    if (importMode === 'file' && !importFile) {
      setImportError('Select a picture, PDF, PowerPoint (.pptx), or text file.');
      return;
    }
    if (importMode === 'text' && importText.trim().length < 8) {
      setImportError('Paste event details (dates, times, or deadlines) to import.');
      return;
    }

    setIsParsingImport(true);
    try {
      const payload =
        importMode === 'file' && importFile
          ? await readUploadedFile(importFile)
          : { fileName: 'pasted-events.txt', mimeType: 'text/plain', textContent: importText.trim() };

      const res = await fetch('/api/events/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          referenceDate: new Date().toISOString().slice(0, 10),
        }),
      });

      const data = await parseJsonSafe<{ events?: Array<Omit<CustomEvent, 'id'>>; error?: string }>(res);
      if (!res.ok || !data.events) {
        throw new Error(data.error || 'Could not extract events from the provided input.');
      }

      setImportedEvents(
        data.events.map((ev) => ({
          ...ev,
          reminderMinutes: settings.notifications.defaultLeadMinutes,
          selected: true,
        }))
      );
      setImportFile(null);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Event import failed.');
    } finally {
      setIsParsingImport(false);
    }
  };

  const handleConfirmImportedEvents = () => {
    const chosen = importedEvents.filter((e) => e.selected);
    if (chosen.length === 0) {
      setImportError('Select at least one extracted event to import.');
      return;
    }
    const items = chosen.map(({ selected: _selected, ...eventData }) => eventData);
    if (onAddEvents) {
      onAddEvents(items);
    } else {
      for (const eventData of items) {
        onAddEvent(eventData);
      }
    }
    onNotify(`Imported ${chosen.length} custom ${chosen.length === 1 ? 'event' : 'events'}`);
    setIsImportOpen(false);
  };

  return (
    <section aria-labelledby="reminders-heading" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div className="space-y-1.5">
          <h1 id="reminders-heading" className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Events & Calendar Reminders
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            <span>{unifiedReminders.filter((i) => i.enabled).length} Active Reminders</span>
            <span aria-hidden="true">·</span>
            <span>{events.length} Custom Events</span>
            <span aria-hidden="true">·</span>
            <span>
              Sound: {settings.notifications.soundEnabled ? settings.notifications.soundTone : 'Muted'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (settings.notifications.soundEnabled) {
                playReminderTone(settings.notifications.soundTone);
              }
              onTriggerTestReminder();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#192231] transition-colors whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Test Alert</span>
          </button>

          <button
            type="button"
            onClick={handleExportAllIcs}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#192231] transition-colors whitespace-nowrap"
          >
            <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sync All (.ics)</span>
          </button>

          <button
            type="button"
            onClick={openImportModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#192231] transition-colors whitespace-nowrap"
          >
            <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import Events</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Custom Event</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter reminders by category"
          className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#131924] border border-slate-200 dark:border-slate-800"
        >
          {(
            [
              { id: 'all', label: 'All Schedule' },
              { id: 'lecture', label: 'Lectures' },
              { id: 'event', label: 'Custom Events' },
              { id: 'quiz', label: 'Quiz Deadlines' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {settings.privacy.maskCalendarTitles && (
          <span className="text-xs text-amber-600 dark:text-amber-400">
            Privacy active: Titles are masked when exporting to Outlook or .ics
          </span>
        )}
      </div>

      {/* Unified Schedule & Reminder List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-12 text-center space-y-3">
          <Bell className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            No reminders in this view
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Add custom events, schedule lectures, or attach deadlines to slide quizzes to sync reminders with Outlook or your device calendar.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] divide-y divide-slate-200 dark:divide-slate-800">
          {filteredItems.map((item) => {
            const customEvent =
              item.sourceType === 'event' ? events.find((e) => e.id === item.sourceId) : null;

            return (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/50 dark:hover:bg-[#171F2E] transition-colors"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                    <span className="font-medium text-sky-600 dark:text-sky-400">
                      {item.subtitle}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {item.targetDate.toLocaleDateString(undefined, {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      })}{' '}
                      at{' '}
                      {item.targetDate.toLocaleTimeString(undefined, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-slate-700 dark:text-slate-300">
                      {formatCountdown(item.targetDate)}
                    </span>
                  </div>

                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h3>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      {item.location}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{item.durationMinutes} min</span>
                  </div>
                </div>

                {/* Inline Reminder Lead Time & Calendar Sync Controls */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    aria-label={`Reminder lead time for ${item.title}`}
                    value={item.enabled ? item.leadMinutes : 0}
                    onChange={(e) =>
                      handleReminderLeadChange(item.sourceType, item.sourceId, Number(e.target.value))
                    }
                    className="px-2.5 py-1.5 rounded-lg text-xs font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    <option value={0}>Reminder Off</option>
                    <option value={5}>5m before</option>
                    <option value={10}>10m before</option>
                    <option value={15}>15m before</option>
                    <option value={30}>30m before</option>
                    <option value={60}>1h before</option>
                    <option value={1440}>1d before</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      const ics = buildIcsCalendar([item.payload]);
                      downloadIcsFile(`${item.sourceId}.ics`, ics);
                      onNotify(`Downloaded .ics reminder for "${item.title}"`);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>.ics</span>
                  </button>

                  <a
                    href={buildCalendarDeepLink('outlook_live', item.payload)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Outlook</span>
                  </a>

                  <a
                    href={buildCalendarDeepLink('google', item.payload)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Google</span>
                  </a>

                  {customEvent && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(customEvent)}
                        aria-label={`Edit ${customEvent.title}`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteEvent(customEvent.id);
                          onNotify(`Deleted event "${customEvent.title}"`);
                        }}
                        aria-label={`Delete ${customEvent.title}`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Custom Event Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="event-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveEvent}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 id="event-modal-title" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {editingEvent ? 'Edit Custom Event' : 'Add Custom Event'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close event modal"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Event Title
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Algorithms Problem Set Due"
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as EventCategory)}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Date
                </label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Start Time
                </label>
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Duration (min)
                </label>
                <input
                  type="number"
                  min={10}
                  max={480}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Location / Link
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Science Library Room 3C"
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Related Course (Optional)
                </label>
                <select
                  value={lectureId}
                  onChange={(e) => setLectureId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="">None</option>
                  {lectures.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.courseCode} · {l.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                  className="rounded border-slate-400 text-sky-600 focus:ring-sky-500"
                />
                <span>Enable Event Reminder</span>
              </label>
              <select
                disabled={!reminderEnabled}
                value={reminderMinutes}
                onChange={(e) => setReminderMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
              >
                <option value={5}>5 minutes before</option>
                <option value={15}>15 minutes before</option>
                <option value={30}>30 minutes before</option>
                <option value={60}>1 hour before</option>
                <option value={1440}>1 day before</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Preparation checklist or submission details..."
                className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white"
              >
                {editingEvent ? 'Save Event' : 'Create Event'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Import Custom Events (Text, Picture, PDF, PowerPoint) Modal */}
      {isImportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-events-title"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="import-events-title" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Import Custom Events
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Extract exams, deadlines, or study sessions from text, pictures, PDFs, or PowerPoint (.pptx).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsImportOpen(false)}
                aria-label="Close import events modal"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {importError && (
              <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
                {importError}
              </div>
            )}

            {importedEvents.length === 0 ? (
              <form onSubmit={handleParseEvents} className="space-y-4">
                <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setImportMode('file')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      importMode === 'file'
                        ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Picture, PDF, or PowerPoint
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('text')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      importMode === 'text'
                        ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Paste Text
                  </button>
                </div>

                {importMode === 'file' ? (
                  <label className="block rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#0B0F17]/70 p-8 text-center cursor-pointer hover:border-sky-500/70 transition-colors">
                    <input
                      type="file"
                      accept=".pdf,.pptx,.png,.jpg,.jpeg,.webp,.txt,.md"
                      className="sr-only"
                      onChange={(e) => {
                        setImportFile(e.target.files?.[0] || null);
                        e.target.value = '';
                      }}
                    />
                    <FileUp className="w-7 h-7 mx-auto text-sky-500 mb-2" aria-hidden="true" />
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {importFile ? importFile.name : 'Choose a file to extract events'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      PNG/JPG/WEBP picture, PDF syllabus, PowerPoint (.pptx), or TXT/MD up to 20 MB
                    </div>
                  </label>
                ) : (
                  <textarea
                    rows={5}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="e.g. Midterm Exam on 2026-11-26 at 10:00 in Main Hall B (90 mins); Study Group Friday 15:00 in Library 3C"
                    className="w-full px-3 py-2.5 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsImportOpen(false)}
                    className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isParsingImport}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white"
                  >
                    {isParsingImport ? 'Extracting Events...' : 'Extract Events'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Review extracted events ({importedEvents.filter((e) => e.selected).length} selected):
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 max-h-72 overflow-y-auto">
                  {importedEvents.map((ev, idx) => (
                    <label
                      key={idx}
                      className="p-3.5 flex items-start gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#171F2E]"
                    >
                      <input
                        type="checkbox"
                        checked={ev.selected}
                        onChange={(e) =>
                          setImportedEvents((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, selected: e.target.checked } : item))
                          )
                        }
                        className="mt-1 rounded border-slate-400 text-sky-600"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-mono text-sky-600 dark:text-sky-400">
                          {ev.category} · {ev.date} at {ev.startTime} ({ev.durationMinutes}m)
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {ev.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {ev.location}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setImportedEvents([])}
                    className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Try Another File / Text
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsImportOpen(false)}
                      className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmImportedEvents}
                      className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white"
                    >
                      Import Selected Events
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
