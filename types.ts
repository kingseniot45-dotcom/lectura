export interface WrongAnswerReport {
  id: string;
  deckId: string;
  deckTitle: string;
  courseCode: string;
  cardId: string;
  question: string;
  markedAnswer: string;
  suggestedAnswer: string;
  reason: string;
  createdAt: string;
  status: 'Open' | 'Reviewed';
}

export type ActivityActionType =
  | 'timetable_import'
  | 'quiz_generated'
  | 'quiz_completed'
  | 'ai_explain'
  | 'course_qa'
  | 'wrong_answer_reported'
  | 'event_import'
  | 'feedback_submitted';

export interface ActivityEntry {
  id: string;
  type: ActivityActionType;
  summary: string;
  courseCode?: string;
  createdAt: string;
}

export interface ServerPublicConfig {
  appName: string;
  aiConfigured: boolean;
  pwaEnabled: boolean;
  adminContactEmail: string;
  adminContactPhone: string;
  features: {
    explainApi: boolean;
    courseQaApi: boolean;
    wrongAnswerReports: boolean;
    activityLog: boolean;
    adminStats: boolean;
  };
}

export interface AdminStatsSummary {
  totalLectures: number;
  totalDecks: number;
  totalCards: number;
  masteredCards: number;
  totalQuizAttempts: number;
  averageQuizScore: number | null;
  totalEvents: number;
  totalFeedbackTickets: number;
  openWrongAnswerReports: number;
  totalWrongAnswerReports: number;
  recentActivityCount: number;
}
