import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  CustomEvent,
  DayOfWeek,
  EventCategory,
  FeedbackTicket,
  Lecture,
  QuizCard,
  WorkspaceState,
} from './src/types.ts';
import { createSeedWorkspace } from './src/data/seed.ts';
import { createUniqueId, dedupeWorkspace } from './src/utils/ids.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');
const FEEDBACK_LOG_PATH = path.join(DATA_DIR, 'admin-feedback.log');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readStore(): WorkspaceState {
  ensureDataDir();
  if (!fs.existsSync(STORE_PATH)) {
    const seed = createSeedWorkspace();
    fs.writeFileSync(STORE_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as WorkspaceState;
    return dedupeWorkspace(parsed);
  } catch {
    const seed = createSeedWorkspace();
    fs.writeFileSync(STORE_PATH, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

function writeStore(state: WorkspaceState): void {
  ensureDataDir();
  fs.writeFileSync(STORE_PATH, JSON.stringify(state, null, 2), 'utf-8');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stripXmlToLines(xml: string): string {
  const withBreaks = xml
    .replace(/<\/a:p>/g, '\n')
    .replace(/<\/a:tr>/g, '\n')
    .replace(/<a:br\s*\/>/g, '\n');
  const stripped = withBreaks.replace(/<[^>]+>/g, ' ');
  return decodeXmlEntities(stripped)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

async function extractPptxText(base64Data: string): Promise<string> {
  const buffer = Buffer.from(base64Data, 'base64');
  const zip = await JSZip.loadAsync(buffer);

  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)?.[0] || '0', 10);
      const nb = parseInt(b.match(/\d+/)?.[0] || '0', 10);
      return na - nb;
    });

  const sections: string[] = [];
  for (let i = 0; i < slideFiles.length; i++) {
    const slideName = slideFiles[i];
    const slideXml = await zip.files[slideName].async('text');
    const slideText = stripXmlToLines(slideXml);

    const slideNum = slideName.match(/\d+/)?.[0] || String(i + 1);
    const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    let notesText = '';
    if (zip.files[notesPath]) {
      const notesXml = await zip.files[notesPath].async('text');
      notesText = stripXmlToLines(notesXml);
    }

    if (slideText || notesText) {
      sections.push(
        `Slide ${slideNum}:\n${slideText}${notesText ? `\nSpeaker Notes: ${notesText}` : ''}`
      );
    }
  }

  return sections.join('\n\n');
}

function stripJsonCodeFence(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function normalizeTimeHHmm(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/\./g, ':').toUpperCase();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/);
  if (!match) return fallback;
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  const meridiem = match[3];
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute < 0 || minute > 59) {
    return fallback;
  }
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  if (hour < 0 || hour > 23) return fallback;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function addMinutesHHmm(hhmm: string, minsToAdd: number): string {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10) || 0);
  const total = Math.min(23 * 60 + 59, h * 60 + m + minsToAdd);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function isPptxUpload(fileName?: string, mimeType?: string): boolean {
  const lower = (fileName || '').toLowerCase();
  return (
    lower.endsWith('.pptx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  );
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '40mb' }));

  // Load workspace state
  app.get('/api/workspace', (_req, res) => {
    try {
      const store = readStore();
      res.json(store);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load workspace.',
      });
    }
  });

  // Save workspace state
  app.put('/api/workspace', (req, res) => {
    try {
      const incoming = req.body as WorkspaceState;
      if (!incoming || !Array.isArray(incoming.lectures) || !Array.isArray(incoming.decks)) {
        res.status(400).json({ error: 'Invalid workspace payload.' });
        return;
      }
      writeStore(incoming);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save workspace.',
      });
    }
  });

  // Erase server-side stored workspace data (privacy erasure)
  app.delete('/api/workspace', (_req, res) => {
    try {
      const fresh = createSeedWorkspace();
      fresh.lectures = [];
      fresh.decks = [];
      fresh.events = [];
      fresh.feedback = [];
      writeStore(fresh);
      res.json(fresh);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to clear workspace.',
      });
    }
  });

  // Import lecture timetable from picture, PDF, or text
  app.post('/api/timetable/import', async (req, res) => {
    try {
      const { fileName, mimeType, base64Data, textContent } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        textContent?: string;
      };

      if (!base64Data && (!textContent || textContent.trim().length < 8)) {
        res.status(400).json({
          error: 'Please upload a timetable picture (PNG/JPG/WEBP), PDF, or paste schedule text.',
        });
        return;
      }

      const ai = getGeminiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (base64Data && mimeType) {
        if (isPptxUpload(fileName, mimeType)) {
          const pptxText = await extractPptxText(base64Data);
          parts.push({ text: `Timetable Document Content:\n\n${pptxText.slice(0, 60000)}` });
        } else {
          parts.push({ inlineData: { mimeType, data: base64Data } });
        }
      }

      if (textContent && textContent.trim().length > 0) {
        parts.push({ text: `Timetable Text:\n\n${textContent.slice(0, 60000)}` });
      }

      parts.push({
        text: [
          'Extract every lecture or class session from this timetable.',
          'Return structured JSON with an array of lectures.',
          'Use 3-letter day abbreviations strictly from: Mon, Tue, Wed, Thu, Fri, Sat, Sun.',
          'Use 24-hour HH:mm format for startTime and endTime (e.g. "09:30", "11:00"). If duration is unclear, default endTime to 60 minutes after startTime.',
          'Provide courseCode (short code like "COMP 301" or inferred abbreviation), title, lecturer (or "TBA"), location (or "Campus Hall"), and optional notes.',
        ].join('\n'),
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'You extract structured weekly university lecture schedules accurately from timetable screenshots, photos, PDFs, and text.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              lectures: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    courseCode: { type: Type.STRING },
                    title: { type: Type.STRING },
                    lecturer: { type: Type.STRING },
                    location: { type: Type.STRING },
                    days: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'Array of 3-letter days: Mon, Tue, Wed, Thu, Fri, Sat, Sun',
                    },
                    startTime: { type: Type.STRING, description: '24-hour HH:mm format' },
                    endTime: { type: Type.STRING, description: '24-hour HH:mm format' },
                    notes: { type: Type.STRING },
                  },
                  required: ['courseCode', 'title', 'days', 'startTime', 'endTime'],
                },
              },
            },
            required: ['lectures'],
          },
        },
      });

      const validDays = new Set<DayOfWeek>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
      const palette = ['#38BDF8', '#10B981', '#F59E0B', '#A78BFA', '#FB7185', '#2DD4BF'];

      const parsed = JSON.parse(stripJsonCodeFence(response.text ?? '{}')) as {
        lectures?: Array<{
          courseCode?: string;
          title?: string;
          lecturer?: string;
          location?: string;
          days?: string[];
          startTime?: string;
          endTime?: string;
          notes?: string;
        }>;
      };

      const normalized: Array<Omit<Lecture, 'id'>> = (parsed.lectures ?? [])
        .filter((l) => l.title || l.courseCode)
        .map((l, idx) => {
          const cleanDays = Array.from(
            new Set(
              (l.days ?? [])
                .map((d) => d.trim().slice(0, 3))
                .map((d) => d.charAt(0).toUpperCase() + d.slice(1).toLowerCase())
                .filter((d): d is DayOfWeek => validDays.has(d as DayOfWeek))
            )
          );

          const safeStart = normalizeTimeHHmm(l.startTime, '09:00');
          const rawEnd = normalizeTimeHHmm(l.endTime, addMinutesHHmm(safeStart, 60));
          const [sh, sm] = safeStart.split(':').map(Number);
          const [eh, em] = rawEnd.split(':').map(Number);
          const safeEnd = eh * 60 + em > sh * 60 + sm ? rawEnd : addMinutesHHmm(safeStart, 60);

          return {
            courseCode: (l.courseCode || `COURSE ${idx + 1}`).trim().toUpperCase(),
            title: (l.title || l.courseCode || 'Lecture').trim(),
            lecturer: (l.lecturer || 'TBA').trim(),
            location: (l.location || 'Campus Hall').trim(),
            days: cleanDays.length > 0 ? cleanDays : ['Mon'],
            startTime: safeStart,
            endTime: safeEnd,
            accentColor: palette[idx % palette.length],
            reminderMinutes: 15,
            reminderEnabled: true,
            notes: l.notes?.trim() || '',
          };
        });

      if (normalized.length === 0) {
        res.status(422).json({
          error: 'Could not detect any lecture entries from that timetable file. Try a clearer picture or PDF.',
        });
        return;
      }

      res.json({ lectures: normalized });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Timetable import failed.',
      });
    }
  });

  // Generate short quiz cards from uploaded slides, pictures, video, PowerPoint (.pptx), PDF, or text
  app.post('/api/slides/generate-quiz', async (req, res) => {
    try {
      const {
        fileName,
        mimeType,
        base64Data,
        textContent,
        courseCode,
        deckTitleHint,
        cardCount = 6,
      } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        textContent?: string;
        courseCode?: string;
        deckTitleHint?: string;
        cardCount?: number;
      };

      if (!base64Data && (!textContent || textContent.trim().length < 20)) {
        res.status(400).json({
          error:
            'Please upload slides (PDF, PowerPoint .pptx), pictures, a lecture video, text file, or paste at least 20 characters of notes.',
        });
        return;
      }

      if (fileName && fileName.toLowerCase().endsWith('.ppt')) {
        res.status(400).json({
          error: 'Legacy .ppt binary files are not supported—please save as .pptx or export as PDF.',
        });
        return;
      }

      const ai = getGeminiClient();
      const targetCards = Math.min(Math.max(Number(cardCount) || 6, 3), 10);

      const promptText = [
        `Analyze the provided lecture material (slides, picture, video, PowerPoint text, or notes)${
          courseCode ? ` for course ${courseCode}` : ''
        }.`,
        deckTitleHint ? `Suggested title context: "${deckTitleHint}".` : '',
        `Create a concise deck title, a 2-sentence academic summary, and exactly ${targetCards} short quiz flashcards.`,
        'Each quiz card must test a distinct core concept from the material with 4 plausible options, exactly 1 correct option index (0-3), a brief hint, a 1-2 sentence explanation, and a short 1-3 word topic label.',
        'Keep questions crisp and readable in dark-mode short cards.',
      ]
        .filter(Boolean)
        .join('\n');

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (base64Data && mimeType) {
        if (isPptxUpload(fileName, mimeType)) {
          const pptxText = await extractPptxText(base64Data);
          if (!pptxText || pptxText.trim().length < 15) {
            res.status(422).json({
              error:
                'No readable slide text was found in this .pptx file (it may contain only flattened images). Try exporting it as PDF.',
            });
            return;
          }
          parts.push({
            text: `PowerPoint Presentation Slides:\n\n${pptxText.slice(0, 60000)}`,
          });
        } else {
          parts.push({
            inlineData: {
              mimeType,
              data: base64Data,
            },
          });
        }
      }

      if (textContent && textContent.trim().length > 0) {
        parts.push({
          text: `Lecture Slide Content:\n\n${textContent.slice(0, 60000)}`,
        });
      }

      parts.push({ text: promptText });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'You are an academic study assistant generating accurate, concise multiple-choice short quiz cards strictly grounded in the uploaded lecture slides, pictures, videos, or PowerPoint decks.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Concise title for this slide quiz deck' },
              summary: { type: Type.STRING, description: 'Two-sentence overview of the lecture material' },
              cards: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    topic: { type: Type.STRING, description: 'Short 1-3 word topic label' },
                    question: { type: Type.STRING, description: 'Clear quiz question' },
                    options: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'Exactly 4 answer choices',
                    },
                    correctIndex: {
                      type: Type.INTEGER,
                      description: 'Zero-based index (0 to 3) of the correct option',
                    },
                    hint: { type: Type.STRING, description: 'Short recall hint' },
                    explanation: { type: Type.STRING, description: 'Brief explanation of the right answer' },
                  },
                  required: ['topic', 'question', 'options', 'correctIndex', 'hint', 'explanation'],
                },
              },
            },
            required: ['title', 'summary', 'cards'],
          },
        },
      });

      const rawText = stripJsonCodeFence(response.text ?? '{}');
      const parsed = JSON.parse(rawText) as {
        title?: string;
        summary?: string;
        cards?: Array<{
          topic?: string;
          question?: string;
          options?: string[];
          correctIndex?: number;
          hint?: string;
          explanation?: string;
        }>;
      };

      const normalizedCards: QuizCard[] = (parsed.cards ?? [])
        .filter((c) => c.question && Array.isArray(c.options) && c.options.length >= 2)
        .map((c, idx) => {
          const opts = (c.options ?? []).slice(0, 4);
          while (opts.length < 4) {
            opts.push('None of the above');
          }
          const safeIndex =
            typeof c.correctIndex === 'number' && c.correctIndex >= 0 && c.correctIndex < opts.length
              ? c.correctIndex
              : 0;
          return {
            id: createUniqueId('card'),
            topic: c.topic || 'Concept',
            question: c.question || 'Review Question',
            options: opts,
            correctIndex: safeIndex,
            hint: c.hint || 'Review the main slide definition.',
            explanation: c.explanation || 'Grounded in the uploaded lecture material.',
            mastered: false,
          };
        });

      if (normalizedCards.length === 0) {
        res.status(422).json({
          error:
            'Could not extract readable concepts from this file. Try a clearer PDF, PowerPoint, video, image, or pasted notes.',
        });
        return;
      }

      res.json({
        title: parsed.title || deckTitleHint || fileName || 'Uploaded Slide Quiz',
        summary: parsed.summary || 'Short quiz cards generated from your uploaded lecture material.',
        cards: normalizedCards,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Slide quiz generation failed.';
      res.status(500).json({ error: message });
    }
  });

  // Import custom events from text, picture, PDF, or PowerPoint (.pptx)
  app.post('/api/events/import', async (req, res) => {
    try {
      const { fileName, mimeType, base64Data, textContent, referenceDate } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        textContent?: string;
        referenceDate?: string;
      };

      if (!base64Data && (!textContent || textContent.trim().length < 8)) {
        res.status(400).json({
          error: 'Please upload a picture, PDF, PowerPoint (.pptx), or paste event text to import.',
        });
        return;
      }

      if (fileName && fileName.toLowerCase().endsWith('.ppt')) {
        res.status(400).json({
          error: 'Legacy .ppt binary files are not supported—please save as .pptx or export as PDF.',
        });
        return;
      }

      const ai = getGeminiClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (base64Data && mimeType) {
        if (isPptxUpload(fileName, mimeType)) {
          const pptxText = await extractPptxText(base64Data);
          if (!pptxText || pptxText.trim().length < 10) {
            res.status(422).json({
              error: 'No readable text found in this PowerPoint file. Try exporting as PDF or pasting the text.',
            });
            return;
          }
          parts.push({ text: `PowerPoint Event Content:\n\n${pptxText.slice(0, 60000)}` });
        } else {
          parts.push({ inlineData: { mimeType, data: base64Data } });
        }
      }

      if (textContent && textContent.trim().length > 0) {
        parts.push({ text: `Event Text Input:\n\n${textContent.slice(0, 60000)}` });
      }

      const todayIso = referenceDate || new Date().toISOString().slice(0, 10);
      parts.push({
        text: [
          `Today's reference date is ${todayIso}.`,
          'Extract all exams, assignment deadlines, study sessions, office hours, meetings, or custom events from the provided input.',
          'Return structured JSON with an array of events.',
          'category must be strictly one of: Exam, Assignment, Study Group, Office Hours, Personal.',
          'date must be YYYY-MM-DD (resolve relative dates like "next Monday" using the reference date).',
          'startTime must be 24-hour HH:mm (default "09:00" if unspecified).',
          'durationMinutes must be an integer (default 60 if unspecified).',
        ].join('\n'),
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction:
            'You extract structured academic and personal calendar events accurately from text, images, PDFs, and PowerPoint decks.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              events: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    category: { type: Type.STRING },
                    date: { type: Type.STRING, description: 'YYYY-MM-DD' },
                    startTime: { type: Type.STRING, description: '24-hour HH:mm' },
                    durationMinutes: { type: Type.INTEGER },
                    location: { type: Type.STRING },
                    notes: { type: Type.STRING },
                  },
                  required: ['title', 'category', 'date', 'startTime'],
                },
              },
            },
            required: ['events'],
          },
        },
      });

      const validCategories = new Set<EventCategory>([
        'Exam',
        'Assignment',
        'Study Group',
        'Office Hours',
        'Personal',
      ]);

      const parsed = JSON.parse(stripJsonCodeFence(response.text ?? '{}')) as {
        events?: Array<{
          title?: string;
          category?: string;
          date?: string;
          startTime?: string;
          durationMinutes?: number;
          location?: string;
          notes?: string;
        }>;
      };

      const normalized: Array<Omit<CustomEvent, 'id'>> = (parsed.events ?? [])
        .filter((e) => e.title && e.title.trim().length > 0)
        .map((e) => {
          const cat = validCategories.has(e.category as EventCategory)
            ? (e.category as EventCategory)
            : 'Personal';
          const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(e.date || '') ? e.date! : todayIso;
          const safeTime = normalizeTimeHHmm(e.startTime, '09:00');
          return {
            title: e.title!.trim(),
            category: cat,
            date: safeDate,
            startTime: safeTime,
            durationMinutes: Math.max(10, Math.min(Number(e.durationMinutes) || 60, 480)),
            location: (e.location || 'Campus / Online').trim(),
            notes: (e.notes || '').trim(),
            reminderEnabled: true,
            reminderMinutes: 15,
          };
        });

      if (normalized.length === 0) {
        res.status(422).json({
          error: 'Could not detect any custom events from that input. Try a clearer image, PDF, PowerPoint, or text.',
        });
        return;
      }

      res.json({ events: normalized });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Event import failed.',
      });
    }
  });

  // Submit feedback / bug report to system administrators
  app.post('/api/feedback', (req, res) => {
    try {
      const { category, priority, subject, message, contactEmail, anonymous, diagnostics } = req.body as {
        category?: FeedbackTicket['category'];
        priority?: FeedbackTicket['priority'];
        subject?: string;
        message?: string;
        contactEmail?: string;
        anonymous?: boolean;
        diagnostics?: string;
      };

      if (!subject?.trim() || !message?.trim()) {
        res.status(400).json({ error: 'Both a subject and message are required.' });
        return;
      }

      const ticket: FeedbackTicket = {
        id: `FB-${Date.now().toString().slice(-4)}${Math.floor(10 + Math.random() * 89)}`,
        category: category || 'Bug Report',
        priority: priority || 'Normal',
        subject: subject.trim(),
        message: message.trim(),
        contactEmail: anonymous ? undefined : contactEmail?.trim() || undefined,
        anonymous: Boolean(anonymous),
        diagnostics: diagnostics?.trim() || undefined,
        createdAt: new Date().toISOString(),
        status: 'Logged for Review',
      };

      const store = readStore();
      store.feedback = [ticket, ...(store.feedback || [])];
      writeStore(store);

      // Append structured entry to admin review log
      ensureDataDir();
      const logLine = `[${ticket.createdAt}] ${ticket.id} | ${ticket.priority.toUpperCase()} | ${ticket.category} | ${
        ticket.anonymous ? 'ANONYMOUS' : ticket.contactEmail || 'No email'
      } | ${ticket.subject} :: ${ticket.message.replace(/\s+/g, ' ')}\n`;
      fs.appendFileSync(FEEDBACK_LOG_PATH, logLine, 'utf-8');

      res.status(201).json({ ticket });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to log feedback.',
      });
    }
  });

  app.get('/api/feedback', (_req, res) => {
    try {
      const store = readStore();
      res.json({ feedback: store.feedback ?? [] });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load feedback tickets.' });
    }
  });

  // Download full project source code as a ZIP archive
  app.get('/api/download-source', async (_req, res) => {
    try {
      const zip = new JSZip();
      const skipDirs = new Set(['node_modules', 'dist', '.git']);
      const skipRelDirs = new Set(['data']);
      const skipFiles = new Set(['.env', '.DS_Store']);

      const addDirToZip = (dirPath: string, relBase: string) => {
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith('.env') && entry.name !== '.env.example') continue;
          if (skipFiles.has(entry.name)) continue;
          const fullPath = path.join(dirPath, entry.name);
          const relPath = relBase ? `${relBase}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            if (skipDirs.has(entry.name) || skipRelDirs.has(relPath)) continue;
            addDirToZip(fullPath, relPath);
          } else if (entry.isFile()) {
            zip.file(relPath, fs.readFileSync(fullPath));
          }
        }
      };

      addDirToZip(__dirname, '');
      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="lectura-source-code.zip"');
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to bundle source code.',
      });
    }
  });

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Lectura server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Lectura server:', err);
  process.exit(1);
});
