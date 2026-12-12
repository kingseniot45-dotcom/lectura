import type { Express, Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import type { WorkspaceState } from '../../src/types.ts';
import type {
  ActivityActionType,
  ActivityEntry,
  AdminStatsSummary,
  ServerPublicConfig,
  WrongAnswerReport,
} from '../../src/added-parts/types.ts';
import { createUniqueId } from '../../src/utils/ids.ts';

interface AddedRoutesDeps {
  readStore: () => WorkspaceState;
  writeStore: (state: WorkspaceState) => void;
  getGeminiClient: () => GoogleGenAI;
  stripJsonCodeFence: (raw: string) => string;
}

const VALID_ACTIVITY_TYPES = new Set<ActivityActionType>([
  'timetable_import',
  'quiz_generated',
  'quiz_completed',
  'ai_explain',
  'course_qa',
  'wrong_answer_reported',
  'event_import',
  'feedback_submitted',
]);

function appendActivity(
  store: WorkspaceState,
  type: ActivityActionType,
  summary: string,
  courseCode?: string
): ActivityEntry {
  const entry: ActivityEntry = {
    id: createUniqueId('act'),
    type,
    summary: summary.trim().slice(0, 240),
    courseCode: courseCode?.trim().slice(0, 32) || undefined,
    createdAt: new Date().toISOString(),
  };
  const current = Array.isArray(store.activityLog) ? store.activityLog : [];
  store.activityLog = [entry, ...current].slice(0, 200);
  return entry;
}

export function registerAddedRoutes(app: Express, deps: AddedRoutesDeps): void {
  const { readStore, writeStore, getGeminiClient, stripJsonCodeFence } = deps;

  // 1. Public workspace configuration & feature availability (no secrets exposed)
  app.get('/api/config', (_req: Request, res: Response) => {
    try {
      const store = readStore();
      const config: ServerPublicConfig = {
        appName: 'Lectura Academic Workspace',
        aiConfigured: Boolean(process.env.GEMINI_API_KEY),
        pwaEnabled: true,
        adminContactEmail: store.settings?.adminContactEmail || 'kingseniot45@gmail.com',
        adminContactPhone: store.settings?.adminContactPhone || '+233539544764',
        features: {
          explainApi: true,
          courseQaApi: true,
          wrongAnswerReports: true,
          activityLog: true,
          adminStats: true,
        },
      };
      res.json(config);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load server config.',
      });
    }
  });

  // 2. AI Concept & Quiz Answer Explainer
  app.post('/api/learning/explain', async (req: Request, res: Response) => {
    try {
      const { question, options, correctIndex, selectedIndex, courseCode, topic } = req.body as {
        question?: string;
        options?: string[];
        correctIndex?: number;
        selectedIndex?: number | null;
        courseCode?: string;
        topic?: string;
      };

      if (!question || typeof question !== 'string' || question.trim().length < 4) {
        res.status(400).json({ error: 'A valid quiz question is required.' });
        return;
      }

      const safeOptions = Array.isArray(options) ? options.slice(0, 6).map(String) : [];
      const safeCorrectIdx =
        typeof correctIndex === 'number' && correctIndex >= 0 && correctIndex < safeOptions.length
          ? correctIndex
          : 0;
      const correctOptionText = safeOptions[safeCorrectIdx] || '';
      const selectedOptionText =
        typeof selectedIndex === 'number' && selectedIndex >= 0 && selectedIndex < safeOptions.length
          ? safeOptions[selectedIndex]
          : null;

      const ai = getGeminiClient();
      const promptLines = [
        courseCode ? `Course: ${courseCode.slice(0, 40)}` : '',
        topic ? `Topic: ${topic.slice(0, 80)}` : '',
        `Question: ${question.trim().slice(0, 500)}`,
        safeOptions.length > 0
          ? `Options:\n${safeOptions.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n')}`
          : '',
        correctOptionText ? `Marked Correct Answer: ${correctOptionText}` : '',
        selectedOptionText && selectedOptionText !== correctOptionText
          ? `Student Selected: ${selectedOptionText}`
          : '',
        'Provide a concise, student-friendly explanation with: (1) why the correct answer works, (2) why the distractor(s) do not fit, and (3) one short memory takeaway.',
      ].filter(Boolean);

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptLines.join('\n\n'),
        config: {
          systemInstruction:
            'You are a concise, accurate university study tutor. Return structured JSON with plain text (no markdown headers).',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              explanation: { type: Type.STRING },
              whyOthersDiffer: { type: Type.STRING },
              keyTakeaway: { type: Type.STRING },
            },
            required: ['explanation', 'whyOthersDiffer', 'keyTakeaway'],
          },
        },
      });

      const parsed = JSON.parse(stripJsonCodeFence(response.text ?? '{}')) as {
        explanation?: string;
        whyOthersDiffer?: string;
        keyTakeaway?: string;
      };

      const store = readStore();
      appendActivity(
        store,
        'ai_explain',
        `Explained quiz card: ${question.trim().slice(0, 80)}`,
        courseCode
      );
      writeStore(store);

      res.json({
        explanation: parsed.explanation || 'Explanation generated.',
        whyOthersDiffer: parsed.whyOthersDiffer || '',
        keyTakeaway: parsed.keyTakeaway || '',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not generate explanation.',
      });
    }
  });

  // 3. AI Course Q&A grounded in the user's lecture & slide deck context
  app.post('/api/learning/course-question', async (req: Request, res: Response) => {
    try {
      const { question, courseCode, deckTitle, deckSummary, lectureTitle } = req.body as {
        question?: string;
        courseCode?: string;
        deckTitle?: string;
        deckSummary?: string;
        lectureTitle?: string;
      };

      if (!question || typeof question !== 'string' || question.trim().length < 3) {
        res.status(400).json({ error: 'Please enter a course question.' });
        return;
      }

      const ai = getGeminiClient();
      const contextLines = [
        courseCode ? `Course Code: ${courseCode.slice(0, 40)}` : '',
        lectureTitle ? `Lecture: ${lectureTitle.slice(0, 120)}` : '',
        deckTitle ? `Active Slide Deck: ${deckTitle.slice(0, 160)}` : '',
        deckSummary ? `Deck Summary: ${deckSummary.slice(0, 1500)}` : '',
        `Student Question: ${question.trim().slice(0, 1000)}`,
      ].filter(Boolean);

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contextLines.join('\n\n'),
        config: {
          systemInstruction:
            'You are a clear university teaching assistant helping a student review lecture slides. Give a direct answer plus 2–3 concise follow-up study points in structured JSON.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              answer: { type: Type.STRING },
              studyPoints: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['answer', 'studyPoints'],
          },
        },
      });

      const parsed = JSON.parse(stripJsonCodeFence(response.text ?? '{}')) as {
        answer?: string;
        studyPoints?: string[];
      };

      const store = readStore();
      appendActivity(
        store,
        'course_qa',
        `Course Q&A: ${question.trim().slice(0, 80)}`,
        courseCode
      );
      writeStore(store);

      res.json({
        answer: parsed.answer || '',
        studyPoints: Array.isArray(parsed.studyPoints) ? parsed.studyPoints.slice(0, 4) : [],
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Course Q&A request failed.',
      });
    }
  });

  // 4. Wrong Answer Reports (submit, list, resolve)
  app.get('/api/wrong-answer-reports', (_req: Request, res: Response) => {
    try {
      const store = readStore();
      res.json({ reports: store.wrongAnswerReports ?? [] });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load wrong-answer reports.' });
    }
  });

  app.post('/api/wrong-answer-reports', (req: Request, res: Response) => {
    try {
      const {
        deckId,
        deckTitle,
        courseCode,
        cardId,
        question,
        markedAnswer,
        suggestedAnswer,
        reason,
      } = req.body as Partial<WrongAnswerReport>;

      if (!deckId || !cardId || !question?.trim() || !reason?.trim()) {
        res.status(400).json({
          error: 'Question, card ID, deck ID, and a brief reason are required.',
        });
        return;
      }

      const report: WrongAnswerReport = {
        id: createUniqueId('war'),
        deckId: String(deckId),
        deckTitle: (deckTitle || 'Slide Deck').trim().slice(0, 160),
        courseCode: (courseCode || 'GENERAL').trim().slice(0, 32),
        cardId: String(cardId),
        question: question.trim().slice(0, 500),
        markedAnswer: (markedAnswer || '').trim().slice(0, 240),
        suggestedAnswer: (suggestedAnswer || '').trim().slice(0, 240),
        reason: reason.trim().slice(0, 800),
        createdAt: new Date().toISOString(),
        status: 'Open',
      };

      const store = readStore();
      const current = Array.isArray(store.wrongAnswerReports) ? store.wrongAnswerReports : [];
      store.wrongAnswerReports = [report, ...current];
      appendActivity(
        store,
        'wrong_answer_reported',
        `Reported card in ${report.deckTitle}: ${report.question.slice(0, 60)}`,
        report.courseCode
      );
      writeStore(store);

      res.status(201).json({ report });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save wrong-answer report.',
      });
    }
  });

  app.patch('/api/wrong-answer-reports/:id', (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { status } = req.body as { status?: WrongAnswerReport['status'] };
      if (status !== 'Open' && status !== 'Reviewed') {
        res.status(400).json({ error: 'Invalid status value.' });
        return;
      }
      const store = readStore();
      const current = Array.isArray(store.wrongAnswerReports) ? store.wrongAnswerReports : [];
      const idx = current.findIndex((r) => r.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      current[idx] = { ...current[idx], status };
      store.wrongAnswerReports = current;
      writeStore(store);
      res.json({ report: current[idx] });
    } catch (err) {
      res.status(500).json({ error: 'Failed to update report status.' });
    }
  });

  // 5. Activity Log (read & record)
  app.get('/api/activity', (_req: Request, res: Response) => {
    try {
      const store = readStore();
      res.json({ activity: store.activityLog ?? [] });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load activity log.' });
    }
  });

  app.post('/api/activity', (req: Request, res: Response) => {
    try {
      const { type, summary, courseCode } = req.body as {
        type?: ActivityActionType;
        summary?: string;
        courseCode?: string;
      };
      if (!type || !VALID_ACTIVITY_TYPES.has(type) || !summary?.trim()) {
        res.status(400).json({ error: 'Valid activity type and summary are required.' });
        return;
      }
      const store = readStore();
      const entry = appendActivity(store, type, summary, courseCode);
      writeStore(store);
      res.status(201).json({ entry });
    } catch (err) {
      res.status(500).json({ error: 'Failed to record activity.' });
    }
  });

  // 6. Real-time Admin Stats derived from workspace store
  app.get('/api/admin/stats', (_req: Request, res: Response) => {
    try {
      const store = readStore();
      const allCards = (store.decks ?? []).flatMap((d) => d.cards ?? []);
      const allAttempts = (store.decks ?? []).flatMap((d) => d.attempts ?? []);
      const avgScore =
        allAttempts.length > 0
          ? Math.round(
              allAttempts.reduce((sum, a) => sum + (Number(a.percentage) || 0), 0) /
                allAttempts.length
            )
          : null;
      const reports = Array.isArray(store.wrongAnswerReports) ? store.wrongAnswerReports : [];
      const activity = Array.isArray(store.activityLog) ? store.activityLog : [];

      const stats: AdminStatsSummary = {
        totalLectures: (store.lectures ?? []).length,
        totalDecks: (store.decks ?? []).length,
        totalCards: allCards.length,
        masteredCards: allCards.filter((c) => c.mastered).length,
        totalQuizAttempts: allAttempts.length,
        averageQuizScore: avgScore,
        totalEvents: (store.events ?? []).length,
        totalFeedbackTickets: (store.feedback ?? []).length,
        openWrongAnswerReports: reports.filter((r) => r.status === 'Open').length,
        totalWrongAnswerReports: reports.length,
        recentActivityCount: activity.length,
      };

      res.json({
        stats,
        recentActivity: activity.slice(0, 20),
        wrongAnswerReports: reports.slice(0, 20),
      });
    } catch (err) {
      res.status(500).json({ error: 'Failed to compute admin stats.' });
    }
  });
}
