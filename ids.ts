import type { WorkspaceState } from '../types';
import { SEED_DECK_IDS, SEED_EVENT_IDS, SEED_LECTURE_IDS } from '../data/seed';

let idCounter = 0;

export function createUniqueId(prefix: string): string {
  idCounter = (idCounter + 1) % 1_000_000;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now()}-${idCounter}-${rand}`;
}

export function dedupeWorkspace(state: WorkspaceState): WorkspaceState {
  const seenLectureIds = new Set<string>();
  const rawLectures = (state.lectures ?? []).map((lec) => {
    const id = !lec.id || seenLectureIds.has(lec.id) ? createUniqueId('lec') : lec.id;
    seenLectureIds.add(id);
    const days = Array.from(new Set(lec.days ?? []));
    return {
      ...lec,
      id,
      days: days.length > 0 ? days : (['Mon'] as WorkspaceState['lectures'][number]['days']),
    };
  });
  const hasCustomLectures = rawLectures.some((l) => !SEED_LECTURE_IDS.has(l.id));
  const lectures = hasCustomLectures
    ? rawLectures.filter((l) => !SEED_LECTURE_IDS.has(l.id))
    : rawLectures;

  const seenEventIds = new Set<string>();
  const rawEvents = (state.events ?? []).map((ev) => {
    const id = !ev.id || seenEventIds.has(ev.id) ? createUniqueId('evt') : ev.id;
    seenEventIds.add(id);
    return { ...ev, id };
  });
  const hasCustomEvents = rawEvents.some((e) => !SEED_EVENT_IDS.has(e.id));
  const events = hasCustomEvents
    ? rawEvents.filter((e) => !SEED_EVENT_IDS.has(e.id))
    : rawEvents;

  const seenDeckIds = new Set<string>();
  const rawDecks = (state.decks ?? []).map((deck) => {
    const deckId = !deck.id || seenDeckIds.has(deck.id) ? createUniqueId('deck') : deck.id;
    seenDeckIds.add(deckId);

    const seenCardIds = new Set<string>();
    const cards = (deck.cards ?? []).map((card) => {
      const cardId = !card.id || seenCardIds.has(card.id) ? createUniqueId('card') : card.id;
      seenCardIds.add(cardId);
      return { ...card, id: cardId };
    });

    const seenAttemptIds = new Set<string>();
    const attempts = (deck.attempts ?? []).map((att) => {
      const attId = !att.id || seenAttemptIds.has(att.id) ? createUniqueId('att') : att.id;
      seenAttemptIds.add(attId);
      return { ...att, id: attId, deckId };
    });

    return { ...deck, id: deckId, cards, attempts };
  });
  const hasCustomDecks = rawDecks.some((d) => !SEED_DECK_IDS.has(d.id));
  const decks = hasCustomDecks
    ? rawDecks.filter((d) => !SEED_DECK_IDS.has(d.id))
    : rawDecks;

  const seenFeedbackIds = new Set<string>();
  const feedback = (state.feedback ?? []).map((ticket) => {
    const id = !ticket.id || seenFeedbackIds.has(ticket.id) ? createUniqueId('fb') : ticket.id;
    seenFeedbackIds.add(id);
    return { ...ticket, id };
  });

  const settings = state.settings
    ? {
        ...state.settings,
        adminContactEmail:
          !state.settings.adminContactEmail || state.settings.adminContactEmail === 'admin@lectura.edu'
            ? 'kingseniot45@gmail.com'
            : state.settings.adminContactEmail,
        adminContactPhone: state.settings.adminContactPhone || '+233539544764',
      }
    : state.settings;

  return {
    ...state,
    lectures,
    events,
    decks,
    feedback,
    wrongAnswerReports: Array.isArray(state.wrongAnswerReports) ? state.wrongAnswerReports : [],
    activityLog: Array.isArray(state.activityLog) ? state.activityLog : [],
    settings,
  };
}
