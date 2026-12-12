export type TabId = 'timetable' | 'quizzes' | 'reminders' | 'settings';
export type SettingsSectionId = 'preferences' | 'privacy' | 'feedback';

export type DayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export type CalendarProvider = 'ics' | 'outlook_live' | 'outlook_365' | 'google';

export interface Lecture {
  id: string;
  courseCode: string;
  title: string;
  lecturer: string;
  location: string;
  days: DayOfWeek[];
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  accentColor: string; // hex e.g. #38BDF8
  reminderMinutes: number; // custom reminder lead time (0 = off)
  reminderEnabled: boolean;
  notes?: string;
}

export interface QuizCard {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  hint: string;
  explanation: string;
  topic: string;
  mastered: boolean;
}

export interface QuizAttempt {
  id: string;
  deckId: string;
  completedAt: string; // ISO string
  score: number;
  total: number;
  percentage: number;
  durationSeconds: number;
}

export interface SlideDeck {
  id: string;
  title: string;
  courseCode: string;
  lectureId?: string;
  sourceFileName: string;
  summary: string;
  createdAt: string;
  deadline?: string; // ISO date-time string for quiz review deadline
  reminderEnabled: boolean;
  reminderMinutes: number;
  cards: QuizCard[];
  attempts: QuizAttempt[];
}

export type EventCategory = 'Exam' | 'Assignment' | 'Study Group' | 'Office Hours' | 'Personal';

export interface CustomEvent {
  id: string;
  title: string;
  category: EventCategory;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  durationMinutes: number;
  location: string;
  notes: string;
  reminderEnabled: boolean;
  reminderMinutes: number;
  lectureId?: string;
}

export interface NotificationPreferences {
  browserNotifications: boolean;
  soundEnabled: boolean;
  soundTone: 'chime' | 'bell' | 'soft';
  defaultLeadMinutes: number;
  quietHoursEnabled: boolean;
  quietStart: string; // HH:mm
  quietEnd: string; // HH:mm
}

export interface PrivacySettings {
  localOnlyMode: boolean;
  autoPurgeRawSlides: boolean;
  aiProcessingConsent: boolean;
  maskCalendarTitles: boolean;
  anonymousFeedback: boolean;
}

export interface AppSettings {
  theme: 'dark' | 'light' | 'high-contrast';
  fontScale: 'compact' | 'standard' | 'comfortable';
  reduceMotion: boolean;
  defaultCalendarProvider: CalendarProvider;
  showWeekends: boolean;
  adminContactEmail: string;
  adminContactPhone: string;
  notifications: NotificationPreferences;
  privacy: PrivacySettings;
}

export type FeedbackCategory = 'Bug Report' | 'Feature Request' | 'Calendar Sync' | 'Privacy Inquiry' | 'Accessibility';
export type FeedbackPriority = 'Low' | 'Normal' | 'Urgent';

export interface FeedbackTicket {
  id: string;
  category: FeedbackCategory;
  priority: FeedbackPriority;
  subject: string;
  message: string;
  contactEmail?: string;
  anonymous: boolean;
  diagnostics?: string;
  createdAt: string;
  status: 'Logged for Review' | 'Acknowledged';
}

export interface WorkspaceState {
  lectures: Lecture[];
  decks: SlideDeck[];
  events: CustomEvent[];
  settings: AppSettings;
  feedback: FeedbackTicket[];
}

export interface UnifiedReminder {
  id: string;
  sourceType: 'lecture' | 'event' | 'quiz';
  sourceId: string;
  title: string;
  subtitle: string;
  targetDate: Date;
  triggerAt: Date;
  leadMinutes: number;
  location: string;
  courseCode?: string;
  durationMinutes: number;
  recurringDays?: DayOfWeek[];
}
