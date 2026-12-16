// The test profile „robin“ (Vorbereitung Lauf r27, Auftrag runde14-1.1-grundlagen „Vor dem Start“ 9; GEMEINSAM „Gebrauch“,
// „Profile“): `?seed=robin` loads a stock shaped like Robin's own
// use of the app, so the picture sheet and the use probe see what he sees – not the demo data (many elements in every cell) and
// not the profile „voll“ (every field at its limit). Test material only: it loads only through `?seed=robin` (seedSwitch.ts) or
// loadSeed({ profile: 'robin' }).
//
// What it holds (ids fixed, deterministic, no random numbers):
// - the seed's four standard columns and its three time ranges (seed.ts COLUMN_DEFS, SEED_TIME_RANGES);
// - the weeks from six before the current one to three after it (ROBIN_WEEKS): 0 to 3 elements per cell, irregular, never the
//   same number in every cell of a week (N165); the week two before the current one stays entirely empty (ROBIN_EMPTY_WEEK);
//   the current week and the next two hold elements, five weeks in the past too;
// - short titles, appointments with a day and a time, tasks with a day, a range or only the week; past tasks mostly done;
// - today: the appointment ROBIN_ITEM_ID (10:00–11:00) and the task ROBIN_TASK_ID, so the day plan shows them;
// - the pinboard: three short notes, one document and the appointment as a card.

import { generateNKeysBetween } from 'fractional-indexing';

import { defaultCanvas } from '../canvas/cardRules';
import { addWeeks, weekDays } from '../domain/isoWeek';
import { type CanvasCardKind, CATEGORY_COLOR_KEYS, type Column, type Document, type Id, type IsoDate, type IsoWeek, type Item } from '../domain/types';
import { cardsAt, COLUMN_DEFS, type SeedBundle, type SeedParams, SEED_TIME_RANGES } from './seed';

/** Today's appointment in the first column (the picture sheet's row „R“ chooses it). */
export const ROBIN_ITEM_ID = 'robin-termin';
/** Today's task in the third column. */
export const ROBIN_TASK_ID = 'robin-aufgabe';
/** The week offset (from the current week) that stays entirely empty. */
export const ROBIN_EMPTY_WEEK = -2;

/**
 * Elements per cell, per week offset from the current week: one number per column (4 columns). Irregular on purpose – the counts
 * of a week are never all the same (N165), and the week ROBIN_EMPTY_WEEK holds none.
 */
export const ROBIN_WEEKS: readonly (readonly [offset: number, counts: readonly [number, number, number, number]])[] = [
  [-6, [1, 0, 2, 0]],
  [-5, [0, 1, 0, 0]],
  [-4, [2, 1, 0, 3]],
  [-3, [0, 0, 1, 2]],
  [ROBIN_EMPTY_WEEK, [0, 0, 0, 0]],
  [-1, [3, 0, 1, 1]],
  [0, [2, 1, 3, 0]],
  [1, [0, 2, 1, 1]],
  [2, [1, 0, 0, 2]],
  [3, [0, 1, 0, 0]],
];

/** Short titles per column (Interessen/Projekte, Medizin, Sport, Freunde und Unternehmungen), taken in turn. */
const TITLES: readonly (readonly string[])[] = [
  ['Fotobuch Italien fertig machen', 'Bewerbung überarbeiten', 'Artikel über Zeitplanung lesen', 'Website-Entwurf ansehen', 'Steuerunterlagen sortieren', 'Vortrag vorbereiten', 'Ideen für das Wochenende sammeln'],
  ['Zahnarzt', 'Physio', 'Rezept abholen', 'Blutabnahme', 'Augenarzt anrufen'],
  ['Laufen 5 km', 'Klettern', 'Schwimmen', 'Radtour', 'Yoga', 'Fitnessstudio', 'Laufen 8 km'],
  ['Kino mit Tim', 'Geburtstag Lisa', 'Essen bei den Eltern', 'Spieleabend', 'Anna anrufen', 'Konzert am Freitag'],
];

/** A short note on some elements (every fifth one). */
const NOTE = 'Unterlagen mitnehmen';

const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** The profile's bundle (deterministic for `currentWeek`, `today` and `now`; `today` absent = the Friday of `currentWeek`). */
export function buildRobinSeed(params: Pick<SeedParams, 'currentWeek' | 'now' | 'today'>): SeedBundle {
  const { currentWeek, now } = params;
  const current = weekDays(currentWeek);
  const today: IsoDate = params.today && current.includes(params.today) ? params.today : current[4];
  const columns: Column[] = COLUMN_DEFS.slice(0, 4).map((c, i) => ({ id: `col-${i + 1}`, name: c.name, colorKey: c.colorKey, order: i, createdAt: now, updatedAt: now }));
  const timeRanges = SEED_TIME_RANGES.map((r) => ({ ...r }));
  const items: Item[] = [];
  const next = [0, 0, 0, 0];
  let n = 0;
  for (const [offset, counts] of ROBIN_WEEKS) {
    const week: IsoWeek = addWeeks(currentWeek, offset);
    const days = weekDays(week);
    counts.forEach((count, c) => {
      const columnId = `col-${c + 1}`;
      const keys = count ? generateNKeysBetween(null, null, count) : [];
      for (let i = 0; i < count; i++, n++) {
        const title = TITLES[c][next[c]++ % TITLES[c].length];
        const base = { columnId, week, sortKey: keys[i], title, createdAt: now, updatedAt: now };
        // today's two fixed elements: the appointment opens the first cell of the current week, the task the third one
        if (offset === 0 && i === 0 && c === 0) {
          items.push({ ...base, id: ROBIN_ITEM_ID, title: 'Zahnarzt Kontrolle', kind: 'event', date: today, start: '10:00', end: '11:00' });
          continue;
        }
        if (offset === 0 && i === 0 && c === 2) {
          items.push({ ...base, id: ROBIN_TASK_ID, title: 'Laufen 5 km', date: today, timeRangeId: timeRanges[2].id });
          continue;
        }
        const id: Id = `robin-${week}-${columnId}-${i}`;
        const withNote = n % 5 === 3 ? { note: NOTE } : null;
        const day = days[(n * 3 + c) % 7];
        // in turn: an appointment with a day and a time, a task with a day, a task in a range, a task in the week only
        const shape: Partial<Item> =
          n % 4 === 0
            ? { kind: 'event', date: day, start: hhmm(8 * 60 + 90 * (n % 7)), end: hhmm(9 * 60 + 90 * (n % 7)) }
            : n % 4 === 1
              ? { date: day }
              : n % 4 === 2
                ? { date: day, timeRangeId: timeRanges[n % 3].id }
                : {};
        // the past's tasks are mostly done (every third one stays open)
        const done = offset < 0 && shape.kind !== 'event' && n % 3 !== 0 ? { doneAt: now } : null;
        items.push({ ...base, id, ...shape, ...withNote, ...done });
      }
    });
  }

  const hour = 3_600_000;
  const note = (id: Id, markdown: string, i: number): Document => ({ id, title: '', markdown, kind: 'note', colorKey: CATEGORY_COLOR_KEYS[i % CATEGORY_COLOR_KEYS.length], createdAt: now - (i + 1) * hour, updatedAt: now - (i + 1) * hour });
  const documents: Document[] = [
    note('robin-notiz-1', 'Geschenk für Lisa: Buch oder Konzertkarten?', 0),
    note('robin-notiz-2', '- [ ] Fahrrad zum Service\n- [x] Winterreifen', 1),
    note('robin-notiz-3', 'Urlaub im Juni planen', 2),
    { id: 'robin-dok-1', title: 'Ideen für den Sommer', markdown: '# Ideen für den Sommer\n\n- Radtour an der Donau\n- Klettersteig\n- Fotobuch vom Urlaub\n', kind: 'document', createdAt: now - 30 * hour, updatedAt: now - 30 * hour },
  ];
  const spots: { kind: CanvasCardKind; refId: Id; x: number; y: number }[] = [
    { kind: 'note', refId: 'robin-notiz-1', x: 48, y: 48 },
    { kind: 'note', refId: 'robin-notiz-2', x: 312, y: 48 },
    { kind: 'note', refId: 'robin-notiz-3', x: 576, y: 48 },
    { kind: 'document', refId: 'robin-dok-1', x: 48, y: 232 },
    { kind: 'item', refId: ROBIN_ITEM_ID, x: 432, y: 232 },
  ];
  return {
    columns,
    timeRanges,
    items,
    documents,
    itemDocuments: [],
    canvases: [defaultCanvas()],
    canvasCards: cardsAt(spots, now),
    assets: [],
    labels: [],
    recurrences: [],
    recurrenceDays: [],
    canvasEdges: [],
  };
}
