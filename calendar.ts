import type { CalendarProvider, CustomEvent, DayOfWeek, Lecture, SlideDeck } from '../types';

const DAY_INDEX: Record<DayOfWeek, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const ICS_DAY_CODE: Record<DayOfWeek, string> = {
  Sun: 'SU',
  Mon: 'MO',
  Tue: 'TU',
  Wed: 'WE',
  Thu: 'TH',
  Fri: 'FR',
  Sat: 'SA',
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIcsDateTimeLocal(date: Date): string {
  return (
    date.getFullYear().toString() +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    pad(date.getMinutes()) +
    pad(date.getSeconds())
  );
}

function formatIcsDateTimeUtc(date: Date): string {
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    'T' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z'
  );
}

function escapeIcsText(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function getNextOccurrenceForDay(day: DayOfWeek, timeHHmm: string, fromDate = new Date()): Date {
  const [hh, mm] = timeHHmm.split(':').map((v) => parseInt(v, 10) || 0);
  const targetDay = DAY_INDEX[day];
  const candidate = new Date(fromDate);
  candidate.setHours(hh, mm, 0, 0);

  const currentDay = candidate.getDay();
  let delta = (targetDay - currentDay + 7) % 7;
  if (delta === 0 && candidate.getTime() <= fromDate.getTime()) {
    delta = 7;
  }
  candidate.setDate(candidate.getDate() + delta);
  return candidate;
}

export function getLectureDurationMinutes(lecture: Lecture): number {
  const [sh, sm] = lecture.startTime.split(':').map(Number);
  const [eh, em] = lecture.endTime.split(':').map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : 60;
}

export interface CalendarExportPayload {
  uid: string;
  title: string;
  description: string;
  location: string;
  start: Date;
  end: Date;
  reminderMinutes: number;
  rruleDays?: DayOfWeek[];
}

export function buildIcsCalendar(items: CalendarExportPayload[]): string {
  const nowStamp = formatIcsDateTimeUtc(new Date());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Lectura Academic Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const item of items) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${item.uid}@lectura.local`);
    lines.push(`DTSTAMP:${nowStamp}`);
    lines.push(`DTSTART:${formatIcsDateTimeLocal(item.start)}`);
    lines.push(`DTEND:${formatIcsDateTimeLocal(item.end)}`);
    lines.push(`SUMMARY:${escapeIcsText(item.title)}`);
    if (item.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(item.description)}`);
    }
    if (item.location) {
      lines.push(`LOCATION:${escapeIcsText(item.location)}`);
    }
    if (item.rruleDays && item.rruleDays.length > 0) {
      const byDay = item.rruleDays.map((d) => ICS_DAY_CODE[d]).join(',');
      lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${byDay};COUNT=16`);
    }
    if (item.reminderMinutes > 0) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(`Reminder: ${item.title}`)}`);
      lines.push(`TRIGGER:-PT${item.reminderMinutes}M`);
      lines.push('END:VALARM');
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcsFile(filename: string, icsContent: string): void {
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.ics') ? filename : `${filename}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildCalendarDeepLink(provider: Exclude<CalendarProvider, 'ics'>, payload: CalendarExportPayload): string {
  const startIso = payload.start.toISOString();
  const endIso = payload.end.toISOString();

  if (provider === 'outlook_live' || provider === 'outlook_365') {
    const base =
      provider === 'outlook_365'
        ? 'https://outlook.office.com/calendar/0/deeplink/compose'
        : 'https://outlook.live.com/calendar/0/deeplink/compose';
    const params = new URLSearchParams({
      path: '/calendar/action/compose',
      rru: 'addevent',
      subject: payload.title,
      startdt: startIso,
      enddt: endIso,
      body: payload.description,
      location: payload.location,
    });
    return `${base}?${params.toString()}`;
  }

  // Google Calendar
  const gStart = formatIcsDateTimeUtc(payload.start);
  const gEnd = formatIcsDateTimeUtc(payload.end);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: payload.title,
    dates: `${gStart}/${gEnd}`,
    details: payload.description,
    location: payload.location,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function lectureToCalendarPayload(lecture: Lecture, maskTitles: boolean): CalendarExportPayload {
  const firstDay = lecture.days[0] ?? 'Mon';
  const start = getNextOccurrenceForDay(firstDay, lecture.startTime);
  const duration = getLectureDurationMinutes(lecture);
  const end = new Date(start.getTime() + duration * 60_000);
  const title = maskTitles ? `Scheduled Lecture (${lecture.courseCode})` : `${lecture.courseCode}: ${lecture.title}`;
  const description = maskTitles
    ? 'Scheduled academic session via Lectura'
    : `Lecturer: ${lecture.lecturer}${lecture.notes ? `\nNotes: ${lecture.notes}` : ''}`;

  return {
    uid: `lecture-${lecture.id}`,
    title,
    description,
    location: maskTitles ? 'Campus / Online' : lecture.location,
    start,
    end,
    reminderMinutes: lecture.reminderEnabled ? lecture.reminderMinutes : 0,
    rruleDays: lecture.days,
  };
}

export function eventToCalendarPayload(ev: CustomEvent, maskTitles: boolean): CalendarExportPayload {
  const [y, m, d] = ev.date.split('-').map(Number);
  const [hh, mm] = ev.startTime.split(':').map(Number);
  const start = new Date(y, (m || 1) - 1, d || 1, hh || 9, mm || 0, 0, 0);
  const end = new Date(start.getTime() + (ev.durationMinutes || 60) * 60_000);

  return {
    uid: `event-${ev.id}`,
    title: maskTitles ? `Scheduled ${ev.category} Block` : `${ev.title} (${ev.category})`,
    description: maskTitles ? 'Academic reminder via Lectura' : ev.notes || `${ev.category} scheduled in Lectura`,
    location: maskTitles ? 'Private Location' : ev.location,
    start,
    end,
    reminderMinutes: ev.reminderEnabled ? ev.reminderMinutes : 0,
  };
}

export function quizDeadlineToCalendarPayload(deck: SlideDeck, maskTitles: boolean): CalendarExportPayload | null {
  if (!deck.deadline) return null;
  const start = new Date(deck.deadline);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + 45 * 60_000);

  return {
    uid: `quiz-${deck.id}`,
    title: maskTitles ? `Quiz Review Deadline (${deck.courseCode})` : `Quiz Deadline: ${deck.title}`,
    description: maskTitles
      ? 'Scheduled quiz review block via Lectura'
      : `Complete slide quiz review for ${deck.courseCode} (${deck.cards.length} short cards).`,
    location: 'Lectura Slide Quizzes',
    start,
    end,
    reminderMinutes: deck.reminderEnabled ? deck.reminderMinutes : 0,
  };
}
