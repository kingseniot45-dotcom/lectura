import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  Clock,
  Download,
  ExternalLink,
  FileUp,
  Layers,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  User,
  X,
  Bell,
} from 'lucide-react';
import type { AppSettings, DayOfWeek, Lecture, SlideDeck } from '../types';
import {
  buildCalendarDeepLink,
  buildIcsCalendar,
  downloadIcsFile,
  lectureToCalendarPayload,
} from '../utils/calendar';
import { readUploadedFile } from '../utils/fileReader';
import { parseJsonSafe } from '../utils/http';

interface TimetableViewProps {
  lectures: Lecture[];
  decks: SlideDeck[];
  settings: AppSettings;
  onAddLecture: (lecture: Omit<Lecture, 'id'>) => void;
  onAddLectures?: (lectures: Array<Omit<Lecture, 'id'>>) => void;
  onUpdateLecture: (lecture: Lecture) => void;
  onDeleteLecture: (id: string) => void;
  onOpenDeck: (deckId: string) => void;
  onNotify: (msg: string) => void;
}

const WEEKDAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const ALL_DAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COLOR_OPTIONS = ['#38BDF8', '#10B981', '#F59E0B', '#A78BFA', '#FB7185', '#2DD4BF'];

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

interface PositionedLecture {
  lec: Lecture;
  lane: number;
  laneCount: number;
}

function layoutDayLectures(dayLectures: Lecture[]): PositionedLecture[] {
  const sorted = [...dayLectures].sort(
    (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
  );
  const clusters: Lecture[][] = [];
  let currentCluster: Lecture[] = [];
  let clusterMaxEnd = -1;

  for (const lec of sorted) {
    const start = timeToMinutes(lec.startTime);
    const end = Math.max(start + 30, timeToMinutes(lec.endTime));
    if (currentCluster.length === 0 || start < clusterMaxEnd) {
      currentCluster.push(lec);
      clusterMaxEnd = Math.max(clusterMaxEnd, end);
    } else {
      clusters.push(currentCluster);
      currentCluster = [lec];
      clusterMaxEnd = end;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const result: PositionedLecture[] = [];
  for (const cluster of clusters) {
    const laneEnds: number[] = [];
    const assigned: Array<{ lec: Lecture; lane: number }> = [];
    for (const lec of cluster) {
      const start = timeToMinutes(lec.startTime);
      const end = Math.max(start + 30, timeToMinutes(lec.endTime));
      let lane = laneEnds.findIndex((endM) => endM <= start);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(end);
      } else {
        laneEnds[lane] = end;
      }
      assigned.push({ lec, lane });
    }
    const laneCount = Math.max(1, laneEnds.length);
    for (const item of assigned) {
      result.push({ lec: item.lec, lane: item.lane, laneCount });
    }
  }
  return result;
}

export const TimetableView: React.FC<TimetableViewProps> = ({
  lectures,
  decks,
  settings,
  onAddLecture,
  onAddLectures,
  onUpdateLecture,
  onDeleteLecture,
  onOpenDeck,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedLecture, setSelectedLecture] = useState<Lecture | null>(null);
  const [editingLecture, setEditingLecture] = useState<Lecture | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Form state
  const [courseCode, setCourseCode] = useState('');
  const [title, setTitle] = useState('');
  const [lecturer, setLecturer] = useState('');
  const [location, setLocation] = useState('');
  const [days, setDays] = useState<DayOfWeek[]>(['Mon']);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:30');
  const [accentColor, setAccentColor] = useState('#38BDF8');
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderMinutes, setReminderMinutes] = useState(settings.notifications.defaultLeadMinutes);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  // Timetable Import (Picture / PDF) state
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'file' | 'text'>('file');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importText, setImportText] = useState('');
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [importError, setImportError] = useState('');
  const [importedLectures, setImportedLectures] = useState<Array<Omit<Lecture, 'id'> & { selected: boolean }>>([]);

  const visibleDays = settings.showWeekends ? ALL_DAYS : WEEKDAYS;

  const stats = useMemo(() => {
    const totalSessions = lectures.reduce((acc, l) => acc + l.days.length, 0);
    const allAttempts = decks.flatMap((d) => d.attempts);
    const avgScore =
      allAttempts.length > 0
        ? Math.round(allAttempts.reduce((s, a) => s + a.percentage, 0) / allAttempts.length)
        : null;
    return { totalCourses: lectures.length, totalSessions, avgScore };
  }, [lectures, decks]);

  const openCreateForm = () => {
    setEditingLecture(null);
    setCourseCode('');
    setTitle('');
    setLecturer('');
    setLocation('');
    setDays(['Mon']);
    setStartTime('09:00');
    setEndTime('10:30');
    setAccentColor('#38BDF8');
    setReminderEnabled(true);
    setReminderMinutes(settings.notifications.defaultLeadMinutes);
    setNotes('');
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditForm = (lec: Lecture) => {
    setEditingLecture(lec);
    setCourseCode(lec.courseCode);
    setTitle(lec.title);
    setLecturer(lec.lecturer);
    setLocation(lec.location);
    setDays(lec.days);
    setStartTime(lec.startTime);
    setEndTime(lec.endTime);
    setAccentColor(lec.accentColor);
    setReminderEnabled(lec.reminderEnabled);
    setReminderMinutes(lec.reminderMinutes);
    setNotes(lec.notes || '');
    setFormError('');
    setSelectedLecture(null);
    setIsFormOpen(true);
  };

  const toggleDay = (day: DayOfWeek) => {
    setDays((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseCode.trim() || !title.trim()) {
      setFormError('Course code and lecture title are required.');
      return;
    }
    if (days.length === 0) {
      setFormError('Select at least one day of the week.');
      return;
    }
    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      setFormError('End time must be after start time.');
      return;
    }

    const payload: Omit<Lecture, 'id'> = {
      courseCode: courseCode.trim().toUpperCase(),
      title: title.trim(),
      lecturer: lecturer.trim() || 'TBA',
      location: location.trim() || 'Campus Hall',
      days: Array.from(new Set(days)),
      startTime,
      endTime,
      accentColor,
      reminderEnabled,
      reminderMinutes,
      notes: notes.trim(),
    };

    if (editingLecture) {
      onUpdateLecture({ ...payload, id: editingLecture.id });
      onNotify(`Updated ${payload.courseCode} lecture`);
    } else {
      onAddLecture(payload);
      onNotify(`Added ${payload.courseCode} to timetable`);
    }
    setIsFormOpen(false);
  };

  const handleExportAllIcs = () => {
    if (lectures.length === 0) {
      onNotify('Add at least one lecture before exporting.');
      return;
    }
    const payloads = lectures.map((lec) => lectureToCalendarPayload(lec, settings.privacy.maskCalendarTitles));
    const ics = buildIcsCalendar(payloads);
    downloadIcsFile('lectura-timetable.ics', ics);
    onNotify('Downloaded full weekly timetable (.ics with reminders)');
  };

  const handleExportSingleIcs = (lec: Lecture) => {
    const payload = lectureToCalendarPayload(lec, settings.privacy.maskCalendarTitles);
    const ics = buildIcsCalendar([payload]);
    downloadIcsFile(`${lec.courseCode.replace(/\s+/g, '-').toLowerCase()}.ics`, ics);
    onNotify(`Downloaded ${lec.courseCode} calendar file (.ics)`);
  };

  const openImportModal = () => {
    setImportFile(null);
    setImportText('');
    setImportError('');
    setImportedLectures([]);
    setIsImportOpen(true);
  };

  const handleParseTimetable = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError('');

    if (!settings.privacy.aiProcessingConsent) {
      setImportError('Enable "Allow AI Slide-to-Quiz Extraction" in Settings -> Privacy Options to parse pictures or PDFs.');
      return;
    }

    if (importMode === 'file' && !importFile) {
      setImportError('Choose a timetable picture (PNG/JPG/WEBP) or PDF file.');
      return;
    }
    if (importMode === 'text' && importText.trim().length < 8) {
      setImportError('Paste at least one lecture schedule line to import.');
      return;
    }

    setIsParsingImport(true);
    try {
      const payload =
        importMode === 'file' && importFile
          ? await readUploadedFile(importFile)
          : { fileName: 'pasted-timetable.txt', mimeType: 'text/plain', textContent: importText.trim() };

      const res = await fetch('/api/timetable/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonSafe<{ lectures?: Array<Omit<Lecture, 'id'>>; error?: string }>(res);
      if (!res.ok || !data.lectures) {
        throw new Error(data.error || 'Could not extract lectures from this timetable.');
      }

      setImportedLectures(
        data.lectures.map((lec) => ({
          ...lec,
          reminderMinutes: settings.notifications.defaultLeadMinutes,
          selected: true,
        }))
      );
      setImportFile(null);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Timetable import failed.');
    } finally {
      setIsParsingImport(false);
    }
  };

  const handleConfirmImportedLectures = () => {
    const chosen = importedLectures.filter((l) => l.selected);
    if (chosen.length === 0) {
      setImportError('Select at least one extracted lecture to import.');
      return;
    }
    const items = chosen.map(({ selected: _selected, ...lecData }) => ({
      ...lecData,
      days: Array.from(new Set(lecData.days)),
    }));
    if (onAddLectures) {
      onAddLectures(items);
    } else {
      for (const lecData of items) {
        onAddLecture(lecData);
      }
    }
    onNotify(`Imported ${chosen.length} ${chosen.length === 1 ? 'lecture' : 'lectures'} into timetable`);
    setIsImportOpen(false);
  };

  const getLectureStats = (lectureId: string) => {
    const linkedDecks = decks.filter((d) => d.lectureId === lectureId);
    const attempts = linkedDecks.flatMap((d) => d.attempts);
    const avg =
      attempts.length > 0
        ? Math.round(attempts.reduce((s, a) => s + a.percentage, 0) / attempts.length)
        : null;
    return { linkedDecks, attemptsCount: attempts.length, avg };
  };

  const { gridStartHour, hours } = useMemo(() => {
    let minH = 8;
    let maxH = 20;
    for (const lec of lectures) {
      const sH = Math.floor(timeToMinutes(lec.startTime) / 60);
      const eH = Math.ceil(timeToMinutes(lec.endTime) / 60);
      if (sH < minH) minH = Math.max(6, sH);
      if (eH > maxH) maxH = Math.min(23, eH);
    }
    const count = Math.max(12, maxH - minH);
    return {
      gridStartHour: minH,
      hours: Array.from({ length: count }, (_, idx) => idx + minH),
    };
  }, [lectures]);

  return (
    <section aria-labelledby="timetable-heading" className="space-y-6">
      {/* Header & Unboxed Metadata */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div className="space-y-1.5">
          <h1 id="timetable-heading" className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Lecture Timetable
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            <span>{stats.totalCourses} Courses</span>
            <span aria-hidden="true">·</span>
            <span>{stats.totalSessions} Weekly Sessions</span>
            {stats.avgScore !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{stats.avgScore}% Avg Quiz Mastery</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Segmented control */}
          <div
            role="group"
            aria-label="Timetable layout"
            className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#131924] border border-slate-200 dark:border-slate-800"
          >
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Weekly Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-[#1E2636] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Schedule List
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportAllIcs}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#192231] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export (.ics)</span>
          </button>

          <button
            type="button"
            onClick={openImportModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#192231] transition-colors whitespace-nowrap"
          >
            <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import Picture / PDF</span>
          </button>

          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Lecture</span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {lectures.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-12 text-center space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            No lectures scheduled yet
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Add your weekly courses to track lecture rooms, link slide quiz decks, and export recurring reminders to Outlook or your device calendar.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add First Lecture</span>
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        /* Weekly Grid View */
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] overflow-x-auto">
          <div className="min-w-[820px]">
            {/* Day Header Row */}
            <div
              className="grid border-b border-slate-200 dark:border-slate-800"
              style={{ gridTemplateColumns: `76px repeat(${visibleDays.length}, minmax(0, 1fr))` }}
            >
              <div className="py-3 px-3 text-xs font-mono text-slate-500 dark:text-slate-400">
                Time
              </div>
              {visibleDays.map((day) => (
                <div
                  key={day}
                  className="py-3 px-4 text-xs font-semibold tracking-wide text-slate-700 dark:text-slate-300 border-l border-slate-200 dark:border-slate-800/80"
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Grid Body */}
            <div
              className="relative grid"
              style={{
                gridTemplateColumns: `76px repeat(${visibleDays.length}, minmax(0, 1fr))`,
                height: `${hours.length * 64}px`,
              }}
            >
              {/* Time Gutter */}
              <div className="relative">
                {hours.map((h, i) => (
                  <div
                    key={h}
                    className="absolute inset-x-0 px-3 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-500"
                    style={{ top: `${i * 64 + 6}px` }}
                  >
                    {String(h).padStart(2, '0')}:00
                  </div>
                ))}
              </div>

              {/* Day Columns */}
              {visibleDays.map((day) => {
                const dayLectures = lectures.filter((l) => l.days.includes(day));
                return (
                  <div
                    key={day}
                    className="relative border-l border-slate-200 dark:border-slate-800/80"
                  >
                    {/* Hourly horizontal hairlines */}
                    {hours.map((h, i) => (
                      <div
                        key={h}
                        className="absolute inset-x-0 border-b border-slate-100 dark:border-slate-800/50"
                        style={{ top: `${i * 64}px`, height: '64px' }}
                      />
                    ))}

                    {/* Positioned Lecture Blocks */}
                    {layoutDayLectures(dayLectures).map(({ lec, lane, laneCount }) => {
                      const minGridMins = gridStartHour * 60;
                      const maxGridMins = (gridStartHour + hours.length) * 60;
                      const startMins = Math.max(minGridMins, timeToMinutes(lec.startTime));
                      const endMins = Math.min(maxGridMins, Math.max(startMins + 30, timeToMinutes(lec.endTime)));
                      const topPx = ((startMins - minGridMins) / 60) * 64 + 2;
                      const heightPx = Math.max(44, ((endMins - startMins) / 60) * 64 - 4);
                      const qStats = getLectureStats(lec.id);
                      const widthPct = 100 / laneCount;
                      const leftStyle =
                        laneCount === 1
                          ? '6px'
                          : `calc(${lane * widthPct}% + 4px)`;
                      const widthStyle =
                        laneCount === 1
                          ? 'calc(100% - 12px)'
                          : `calc(${widthPct}% - 8px)`;

                      return (
                        <button
                          key={`${lec.id}-${day}`}
                          type="button"
                          onClick={() => setSelectedLecture(lec)}
                          style={{
                            top: `${topPx}px`,
                            height: `${heightPx}px`,
                            left: leftStyle,
                            width: widthStyle,
                          }}
                          className="absolute rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/95 dark:bg-[#182030] hover:bg-slate-100 dark:hover:bg-[#1E293B] p-2.5 text-left transition-colors overflow-hidden flex flex-col justify-between focus-visible:outline-2 focus-visible:outline-sky-500"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-medium text-slate-700 dark:text-slate-300 truncate">
                                <span
                                  aria-hidden="true"
                                  className="w-2 h-2 rounded-xs shrink-0"
                                  style={{ backgroundColor: lec.accentColor }}
                                />
                                {lec.courseCode}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                                {lec.startTime}
                              </span>
                            </div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {lec.title}
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            <span className="truncate">{lec.location}</span>
                            {qStats.avg !== null && (
                              <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400 shrink-0">
                                {qStats.avg}%
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Schedule List View */
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] divide-y divide-slate-200 dark:divide-slate-800">
          {lectures.map((lec) => {
            const qStats = getLectureStats(lec.id);
            return (
              <div
                key={lec.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/60 dark:hover:bg-[#171F2E] transition-colors"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-xs"
                        style={{ backgroundColor: lec.accentColor }}
                      />
                      {lec.courseCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{lec.days.join(', ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {lec.startTime}–{lec.endTime}
                    </span>
                    {lec.reminderEnabled && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Reminder {lec.reminderMinutes}m prior</span>
                      </>
                    )}
                  </div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {lec.title}
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
                    <span>{lec.lecturer}</span>
                    <span aria-hidden="true">·</span>
                    <span>{lec.location}</span>
                    {qStats.avg !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                          Quiz Average {qStats.avg}% ({qStats.attemptsCount} attempts)
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedLecture(lec)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    Details & Sync
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(lec)}
                    aria-label={`Edit ${lec.courseCode}`}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lecture Detail Modal */}
      {selectedLecture && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="lecture-detail-title"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-xs"
                    style={{ backgroundColor: selectedLecture.accentColor }}
                  />
                  <span>{selectedLecture.courseCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedLecture.days.join(', ')}</span>
                </div>
                <h2
                  id="lecture-detail-title"
                  className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100"
                >
                  {selectedLecture.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLecture(null)}
                aria-label="Close lecture details"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-600 dark:text-slate-300">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="font-mono tabular-nums">
                  {selectedLecture.startTime} – {selectedLecture.endTime}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>{selectedLecture.location}</span>
              </div>
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>{selectedLecture.lecturer}</span>
              </div>
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  {selectedLecture.reminderEnabled
                    ? `${selectedLecture.reminderMinutes} min before lecture`
                    : 'Reminder paused'}
                </span>
              </div>
            </div>

            {selectedLecture.notes && (
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed pt-2 border-t border-slate-200 dark:border-slate-800">
                {selectedLecture.notes}
              </p>
            )}

            {/* Linked Slide Quizzes & Score Summary */}
            {(() => {
              const qStats = getLectureStats(selectedLecture.id);
              return (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span>Linked Slide Quiz Decks</span>
                    {qStats.avg !== null && (
                      <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                        Average Score: {qStats.avg}%
                      </span>
                    )}
                  </div>
                  {qStats.linkedDecks.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No slide decks linked to {selectedLecture.courseCode} yet. Upload slides in Slide Quizzes to generate short cards.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {qStats.linkedDecks.map((deck) => {
                        const latest = deck.attempts[deck.attempts.length - 1];
                        return (
                          <button
                            key={deck.id}
                            type="button"
                            onClick={() => {
                              setSelectedLecture(null);
                              onOpenDeck(deck.id);
                            }}
                            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-[#192231] text-left transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Layers className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
                              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {deck.title}
                              </span>
                            </div>
                            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                              {latest ? `Last: ${latest.percentage}%` : `${deck.cards.length} cards`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Calendar / Outlook Reminder Sync */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Sync Recurring Reminder to Calendar or Outlook
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleExportSingleIcs(selectedLecture)}
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Native .ics File</span>
                </button>
                <a
                  href={buildCalendarDeepLink(
                    'outlook_live',
                    lectureToCalendarPayload(selectedLecture, settings.privacy.maskCalendarTitles)
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Outlook Web</span>
                </a>
                <a
                  href={buildCalendarDeepLink(
                    'outlook_365',
                    lectureToCalendarPayload(selectedLecture, settings.privacy.maskCalendarTitles)
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Outlook 365</span>
                </a>
                <a
                  href={buildCalendarDeepLink(
                    'google',
                    lectureToCalendarPayload(selectedLecture, settings.privacy.maskCalendarTitles)
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Google Calendar</span>
                </a>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  onDeleteLecture(selectedLecture.id);
                  onNotify(`Removed ${selectedLecture.courseCode}`);
                  setSelectedLecture(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Delete Lecture</span>
              </button>
              <button
                type="button"
                onClick={() => openEditForm(selectedLecture)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Edit Lecture</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Lecture Modal */}
      {isFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="lecture-form-title"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 id="lecture-form-title" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                {editingLecture ? 'Edit Lecture' : 'Add Lecture to Timetable'}
              </h2>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Course Code
                </label>
                <input
                  type="text"
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value)}
                  placeholder="COMP 301"
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Lecture Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Distributed Systems"
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Lecturer
                </label>
                <input
                  type="text"
                  value={lecturer}
                  onChange={(e) => setLecturer(e.target.value)}
                  placeholder="Dr. Elena Vance"
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Room or Meeting Link
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Turing Hall 204"
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Days of Week
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ALL_DAYS.map((day) => {
                  const selected = days.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDay(day)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        selected
                          ? 'bg-sky-600 border-sky-500 text-white'
                          : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Start Time
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  End Time
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  <input
                    type="checkbox"
                    checked={reminderEnabled}
                    onChange={(e) => setReminderEnabled(e.target.checked)}
                    className="rounded border-slate-400 text-sky-600 focus:ring-sky-500"
                  />
                  <span>Enable Pre-Lecture Reminder</span>
                </label>
                <select
                  disabled={!reminderEnabled}
                  value={reminderMinutes}
                  onChange={(e) => setReminderMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-50"
                >
                  <option value={5}>5 minutes before</option>
                  <option value={10}>10 minutes before</option>
                  <option value={15}>15 minutes before</option>
                  <option value={30}>30 minutes before</option>
                  <option value={60}>1 hour before</option>
                </select>
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Course Swatch
                </span>
                <div className="flex items-center gap-2 py-1">
                  {COLOR_OPTIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Select color ${c}`}
                      onClick={() => setAccentColor(c)}
                      className={`w-6 h-6 rounded-md transition-transform ${
                        accentColor === c ? 'ring-2 ring-offset-2 ring-sky-500 dark:ring-offset-[#131924] scale-110' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Syllabus / Reading Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Key readings or topics for this weekly lecture..."
                className="w-full px-3 py-2 rounded-lg text-sm bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white transition-colors"
              >
                {editingLecture ? 'Save Changes' : 'Add Lecture'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Import Timetable from Picture or PDF Modal */}
      {isImportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-timetable-title"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131924] p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="import-timetable-title" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Import Lecture Timetable
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Upload a screenshot/photo of your timetable, a PDF schedule, or paste schedule text.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsImportOpen(false)}
                aria-label="Close import modal"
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

            {importedLectures.length === 0 ? (
              <form onSubmit={handleParseTimetable} className="space-y-4">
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
                    Picture or PDF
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
                      accept=".pdf,.pptx,.png,.jpg,.jpeg,.webp,.txt,.csv"
                      className="sr-only"
                      onChange={(e) => {
                        setImportFile(e.target.files?.[0] || null);
                        e.target.value = '';
                      }}
                    />
                    <FileUp className="w-7 h-7 mx-auto text-sky-500 mb-2" aria-hidden="true" />
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {importFile ? importFile.name : 'Select timetable picture, PDF, or PowerPoint'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      PNG, JPG, WEBP screenshot, PDF, PPTX, or TXT/CSV up to 20 MB
                    </div>
                  </label>
                ) : (
                  <textarea
                    rows={5}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="e.g. COMP 301 Distributed Systems - Mon/Wed 09:30-11:00 - Turing Hall 204 - Dr. Vance"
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
                    {isParsingImport ? 'Extracting Lectures...' : 'Extract Timetable'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Review extracted lectures ({importedLectures.filter((l) => l.selected).length} selected):
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 max-h-72 overflow-y-auto">
                  {importedLectures.map((lec, idx) => (
                    <label
                      key={idx}
                      className="p-3.5 flex items-start gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#171F2E]"
                    >
                      <input
                        type="checkbox"
                        checked={lec.selected}
                        onChange={(e) =>
                          setImportedLectures((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, selected: e.target.checked } : item))
                          )
                        }
                        className="mt-1 rounded border-slate-400 text-sky-600"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-mono text-sky-600 dark:text-sky-400">
                          {lec.courseCode} · {lec.days.join(', ')} · {lec.startTime}–{lec.endTime}
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {lec.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {lec.lecturer} · {lec.location}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setImportedLectures([])}
                    className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Upload Different File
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
                      onClick={handleConfirmImportedLectures}
                      className="px-4 py-2 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white"
                    >
                      Import Selected Lectures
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
