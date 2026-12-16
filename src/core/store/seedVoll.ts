// The test profile „voll“ (r14-gf12, Auftrag runde14-1.0.1 Paket GF12 requirement 1; N218,
// N222): `?seed=voll` loads a stock that fills every field to its limit, so
// the picture sheet, the guards and the native view test see what a full day of a real user shows – not the demo data, which
// are pretty, not full (Systemanalyse methodik M6). Test material only: it loads only through `?seed=voll` (seedSwitch.ts) or
// loadSeed({ profile: 'voll' }); the demo data (public/werbung/daten.json) stay untouched.
//
// What it holds (ids fixed, deterministic, no random numbers):
// - 8 columns with names of 36 to 40 characters (the column head's field takes 40), one of them with two stages;
// - 12 categories with names up to 24 characters (LABEL_NAME_MAX_CHARS) on the first column (LABELS_PER_COLUMN_MAX) and one on
//   the routine's column (FULL_ROUTINE_COLUMN, R14-GF12-B5: a category applies only in its own column);
// - 7 time ranges with names up to 40 characters (the range editor takes 40), apart from each other;
// - titles of 120 characters (TITLE_MAX_CHARS) with a URL, and a word of 78 characters without a space;
// - FULL_ITEM_ID: an appointment with every field – note with a line break, category, day and time, two documents; FULL_TASK_ID:
//   a task with time range, duration, category, note and a document; FULL_SERIES_ID: a weekly routine (Mo, Mi, Fr) with note,
//   category, time, goal and checked days („Wiederholen“);
// - in the current week a cell with 8 elements (FULL_CELLS.eight) and one with 30 (FULL_CELLS.thirty), every day from Monday to
//   Sunday with appointments, ranges and overlapping blocks;
// - the weeks around the year's turn: the last two ISO weeks of the current week's year (KW 52 and 53 in a year with 53 weeks)
//   and KW 1 of the next year (fullSeedWeeks); the year's last week only with three short elements, so its row stays low and
//   its range over two years has to fit the KW cell;
// - the pinboard with long notes, documents and element cards; the library with documents of long titles.

import { generateNKeysBetween } from 'fractional-indexing';

import { defaultCanvas } from '../canvas/cardRules';
import { addWeeks, isoWeeksInYear, weekDays, weekParts } from '../domain/isoWeek';
import { type CanvasCardKind, CATEGORY_COLOR_KEYS, type Column, type Document, type Id, type IsoDate, type IsoWeek, type Item, type ItemDocument, LABEL_ICONS, type Label, type Recurrence, type RecurrenceDay, type TimeRange } from '../domain/types';
import { buildSeed, cardsAt, libraryDocuments, type SeedBundle, type SeedParams } from './seed';
import { buildRobinSeed } from './seedRobin';

/** The item with every field (an appointment). */
export const FULL_ITEM_ID = 'voll-alles';
/** The task with every field a task can carry (time range, duration). */
export const FULL_TASK_ID = 'voll-aufgabe';
/** The weekly routine with every field („Wiederholen“). */
export const FULL_SERIES_ID = 'voll-reihe';
/** The column of the categories and of the cell with 8 elements, the column of the cell with 30. */
export const FULL_CELLS = { eight: 'col-1', thirty: 'col-2' } as const;
/** The column with stages. */
export const FULL_STAGE_COLUMN = 'col-3';
/** The routine's column (the last one) and its category. */
export const FULL_ROUTINE_COLUMN = 'col-8';
export const FULL_ROUTINE_LABEL_ID = 'voll-kat-reihe';

/** A word of 78 characters without a space (requirement 1). */
export const FULL_LONG_WORD = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtenkassenwart';

/** Titles of 120 characters, each with a URL (TITLE_MAX_CHARS). */
export const FULL_LONG_TITLES: readonly string[] = [
  'Angebot für die Küchenrenovierung prüfen und mit dem Tischler abstimmen, Unterlagen auf https://example.org/kueche/2026',
  'Reiseunterlagen für den Sommerurlaub zusammenstellen, Buchungen und Tickets auf https://example.org/reise/sommer ablegen',
  'Präsentation für das Quartalsgespräch überarbeiten, Folien kürzen und Beispiele aus https://example.org/folien/ einbauen',
  'Steuererklärung vorbereiten: Belege sammeln, Spendenquittungen suchen und alles auf https://example.org/steuer hochladen',
];
/** The routine's title (120 characters with a URL). */
export const FULL_SERIES_TITLE = 'Morgenroutine: Dehnen, Wasser trinken, Tagesplan lesen und offene Punkte aus https://example.org/routine/morgens abhaken';

/** A short note of two lines (the card shows one line of each). */
export const FULL_NOTE = 'Unterlagen mitnehmen: Mietvertrag, Abrechnung, Fotos vom Zähler und das Formular vom letzten Mal\nZweiter Termin, falls es heute nicht klappt – sonst nächste Woche zur gleichen Zeit';

const COLUMN_NAMES = [
  'Interessen, Projekte und Weiterbildung',
  'Gesundheit, Vorsorge und die Arztbesuche',
  'Sport, Bewegung und Training im Freien',
  'Freunde, Familie und alle Unternehmungen',
  'Haushalt, Einkauf und Reparaturen daheim',
  'Finanzen, Versicherungen und die Steuern',
  'Lernen, Sprachkurse und Weiterbildung',
  'Ehrenamt, Verein und Nachbarschaftshilfe',
];

const LABEL_NAMES = [
  'Dringend, heute angehen',
  'Wartet auf Rückmeldung',
  'Später, wenn Zeit bleibt',
  'Besprechung mit dem Team',
  'Unterwegs mit dem Auto',
  'Telefonat oder Rückruf',
  'Einkaufen am Heimweg',
  'Lesen und Recherchieren',
  'Gemeinsam mit Familie',
  'Kleinigkeit unter 15 min',
  'Braucht gutes Wetter',
  'Ohne Bildschirm machen',
];

/** Two stages (STAGES_MIN): every stage draws its frame in every week, more would raise the low rows of the year's turn. */
const STAGE_NAMES = ['Ideen und erste Entwürfe', 'In Arbeit, bitte prüfen'];

/** Seven ranges, apart from each other (validateTimeRanges), names up to 40 characters. */
const RANGES: readonly [string, string, string][] = [
  ['Früher Morgen vor der Arbeit und Sport', '05:00', '06:45'],
  ['Vormittag konzentriert, ohne Besprechung', '07:00', '11:45'],
  ['Mittagspause mit Spaziergang und Essen', '12:00', '13:15'],
  ['Nachmittagsschicht mit Kundenterminen', '13:30', '16:45'],
  ['Feierabend und Zeit mit der Familie', '17:00', '18:45'],
  ['Abendaktivität, Verein und Freunde', '19:00', '21:45'],
  ['Spätabends lesen und ruhig ausklingen', '22:00', '23:30'],
];

/** Ordinary titles of the full cells (short and middle ones between the long ones). */
const TITLES = ['Zahnarzt', 'Einkaufen', 'Laufen 5 km', 'Oma anrufen', 'Rechnungen zahlen', 'Vokabeln', 'Keller aufräumen', 'Kino mit Tim', 'Physio', 'Wäsche', 'Budget für den Herbst planen', 'Konzertkarten besorgen'];

/**
 * The weeks the profile fills: the current one with its neighbours, the last two ISO weeks of its year (KW 52 and 53 in a year
 * with 53 weeks) and KW 1 of the next year – once each, in order.
 */
export function fullSeedWeeks(currentWeek: IsoWeek): IsoWeek[] {
  const { year } = weekParts(currentWeek);
  const last = isoWeeksInYear(year);
  const pad = (n: number) => String(n).padStart(2, '0');
  const turn = [`${year}-W${pad(last - 1)}`, `${year}-W${pad(last)}`, `${year + 1}-W01`] as IsoWeek[];
  const all = [addWeeks(currentWeek, -1), currentWeek, addWeeks(currentWeek, 1), ...turn];
  return [...new Set(all)].sort();
}

/** The profile's bundle (deterministic for `currentWeek` and `now`). */
export function buildFullSeed(params: Pick<SeedParams, 'currentWeek' | 'now' | 'today'>): SeedBundle {
  const { currentWeek, now } = params;
  const columns: Column[] = COLUMN_NAMES.map((name, i) => ({
    id: `col-${i + 1}`,
    name,
    colorKey: CATEGORY_COLOR_KEYS[i % CATEGORY_COLOR_KEYS.length],
    order: i,
    ...(`col-${i + 1}` === FULL_STAGE_COLUMN ? { slotMode: 'stages' as const, slots: STAGE_NAMES.map((label, k) => ({ id: `voll-stufe-${k + 1}`, label })) } : null),
    createdAt: now,
    updatedAt: now,
  }));
  const timeRanges: TimeRange[] = RANGES.map(([name, from, to], i) => ({ id: `voll-bereich-${i + 1}`, name, from, to, order: i }));
  const labels: Label[] = LABEL_NAMES.map((name, i) => ({
    id: `voll-kat-${i + 1}`,
    name,
    icon: LABEL_ICONS[i % LABEL_ICONS.length],
    columnId: FULL_CELLS.eight,
    order: i,
    shade: 1 + (i % 10),
    createdAt: now,
    updatedAt: now,
  }));
  const items: Item[] = [];
  const documents: Document[] = [];
  const itemDocuments: ItemDocument[] = [];
  // the routine's category on its own column, a name of 24 characters as well
  const routineLabel: Label = { id: FULL_ROUTINE_LABEL_ID, name: 'Gewohnheit, jeden Morgen', icon: 'dumbbell', columnId: FULL_ROUTINE_COLUMN, order: 0, shade: 3, createdAt: now, updatedAt: now };
  const label = (n: number) => labels[n % labels.length].id;
  const range = (n: number) => timeRanges[n % timeRanges.length].id;

  /** One cell: `make(i, days)` gives each element's fields; ids `voll-<week>-<column>-<i>` unless `make` names one. */
  const cell = (week: IsoWeek, columnId: Id, count: number, make: (i: number, days: IsoDate[]) => Partial<Item> & { title: string }) => {
    const days = weekDays(week);
    const keys = generateNKeysBetween(null, null, count);
    for (let i = 0; i < count; i++) {
      // a field the maker leaves undefined is no field (no stored key without a value)
      const fields = Object.fromEntries(Object.entries(make(i, days)).filter(([, v]) => v !== undefined)) as Partial<Item> & { title: string };
      items.push({ id: `voll-${week}-${columnId}-${i}`, columnId, week, sortKey: keys[i], createdAt: now, updatedAt: now, ...fields });
    }
  };
  const doc = (id: Id, title: string, itemId?: Id) => {
    documents.push({ id, title, markdown: `# ${title}\n\n${FULL_NOTE}\n\nSiehe https://example.org/dokumente/${id} und ${FULL_LONG_WORD}.\n\n- [ ] Vorbereitung\n- [x] Termin eingetragen\n`, kind: 'document', createdAt: now, updatedAt: now });
    if (itemId) itemDocuments.push({ itemId, documentId: id, sort: itemDocuments.filter((l) => l.itemId === itemId).length });
  };
  const time = (startMin: number, dur: number) => {
    const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    return { start: hhmm(startMin), end: hhmm(Math.min(23 * 60 + 59, startMin + dur)) };
  };

  const yearEnd = fullSeedWeeks(currentWeek).filter((w) => w.startsWith(weekParts(currentWeek).year.toString())).pop();
  for (const week of fullSeedWeeks(currentWeek)) {
    if (week === yearEnd && week !== currentWeek) {
      // the year's last week holds only short elements in three columns: its row stays low, and the week's range of two years
      // („28. Dez 2026 – 3. Jän 2027“) must still fit in the KW cell (Robin's pictures 4 and 9: it ran into KW 1)
      for (const [n, title] of [[1, 'Silvester'], [2, 'Ausschlafen'], [4, 'Neujahrskonzert']] as const) {
        cell(week, `col-${n}`, 1, (_, days) => ({ title, kind: 'event', date: days[2 + n], ...time(18 * 60, 120) }));
      }
      continue;
    }
    if (week !== currentWeek) {
      // the neighbours and the year's turn: two elements per column – an appointment with a day and a time, a task in the week
      for (const col of columns) {
        const n = Number(col.id.slice(4));
        cell(week, col.id, 2, (i, days) =>
          i === 0
            ? { title: n % 2 ? FULL_LONG_TITLES[n % FULL_LONG_TITLES.length] : `${TITLES[n % TITLES.length]} vor dem Jahreswechsel`, kind: 'event', date: days[(n + 2) % 7], ...time(8 * 60 + 45 * n, 60) }
            : { title: n % 3 ? TITLES[(n + 5) % TITLES.length] : FULL_LONG_WORD, ...(col.id === FULL_CELLS.eight ? { labelId: label(n) } : null), ...(col.id === FULL_STAGE_COLUMN ? { slotId: 'voll-stufe-2' } : null) },
        );
      }
      continue;
    }
    // the cell with 8 elements: the full appointment, the full task and six more of every kind, all with a category
    cell(week, FULL_CELLS.eight, 8, (i, days) => {
      if (i === 0) return { id: FULL_ITEM_ID, title: FULL_LONG_TITLES[0], note: FULL_NOTE, kind: 'event', date: days[1], ...time(9 * 60, 90), labelId: label(0) };
      if (i === 1) return { id: FULL_TASK_ID, title: `${FULL_LONG_WORD} prüfen`, note: FULL_NOTE, date: days[2], timeRangeId: range(1), durationMin: 45, labelId: label(1) };
      if (i % 3 === 0) return { title: FULL_LONG_TITLES[i % FULL_LONG_TITLES.length], kind: 'event', date: days[i % 7], ...time(7 * 60 + 30 * i, 45), labelId: label(i) };
      if (i % 3 === 1) return { title: TITLES[i], note: i === 4 ? FULL_NOTE : undefined, date: days[(i + 3) % 7], timeRangeId: range(i), labelId: label(i), ...(i === 7 ? { doneAt: now } : null) };
      return { title: i === 5 ? FULL_LONG_WORD : TITLES[i], labelId: label(i), durationMin: 30 };
    });
    // the cell with 30 elements: appointments on every day (several at the same time), tasks with a day or a range, tasks in the week
    cell(week, FULL_CELLS.thirty, 30, (i, days) => {
      const title = i % 5 === 0 ? FULL_LONG_TITLES[(i / 5) % FULL_LONG_TITLES.length] : i % 7 === 3 ? FULL_LONG_WORD : `${TITLES[i % TITLES.length]} ${i + 1}`;
      const note = i % 6 === 2 ? FULL_NOTE : undefined;
      if (i % 3 === 0) return { title, note, kind: 'event', date: days[i % 7], ...time(8 * 60 + 15 * (i % 4) * 4, 60 + 15 * (i % 3)) };
      if (i % 3 === 1) return { title, note, date: days[i % 7], ...(i % 2 ? { timeRangeId: range(i) } : null), ...(i % 4 === 1 ? { doneAt: now } : null) };
      return { title, note, ...(i % 4 === 2 ? { doneAt: now } : null) };
    });
    // the stages: elements in every stage
    cell(week, FULL_STAGE_COLUMN, 6, (i, days) => ({ title: i % 2 ? FULL_LONG_TITLES[(i + 1) % FULL_LONG_TITLES.length] : `${TITLES[(i + 2) % TITLES.length]} in Stufe ${(i % 2) + 1}`, slotId: `voll-stufe-${(i % 2) + 1}`, ...(i === 1 ? { date: days[5], timeRangeId: range(5) } : null) }));
    // the other columns: a 120-character title with a URL, the long word, a short one with a note – on Saturday and Sunday too
    for (const col of columns.slice(3)) {
      const n = Number(col.id.slice(4));
      cell(week, col.id, 3, (i, days) => {
        if (i === 0) return { title: FULL_LONG_TITLES[n % FULL_LONG_TITLES.length], kind: 'event', date: days[n % 7], ...time(10 * 60 + 30 * (n % 3), 90) };
        if (i === 1) return { title: FULL_LONG_WORD, date: days[(n + 3) % 7], timeRangeId: range(n) };
        return { title: TITLES[n % TITLES.length], note: FULL_NOTE };
      });
    }
  }

  doc('voll-dok-1', `Unterlagen ${FULL_LONG_WORD}`, FULL_ITEM_ID);
  doc('voll-dok-2', FULL_LONG_TITLES[1], FULL_ITEM_ID);
  doc('voll-dok-3', 'Checkliste für die Aufgabe mit allen Feldern', FULL_TASK_ID);
  doc('voll-dok-4', FULL_LONG_TITLES[3]);
  documents.push(...libraryDocuments(now));
  // two notes for the pinboard: the long word with a URL, and many lines
  documents.push(
    { id: 'voll-notiz-wort', title: '', markdown: `${FULL_LONG_WORD} https://example.org/notizen/ein-sehr-langer-pfad-ohne-leerzeichen`, kind: 'note', colorKey: 'violet', createdAt: now, updatedAt: now },
    { id: 'voll-notiz-lang', title: '', markdown: `${FULL_NOTE}\n\n- [ ] ${FULL_LONG_TITLES[2]}\n- [x] ${TITLES[3]}`, kind: 'note', colorKey: 'green', createdAt: now, updatedAt: now },
  );

  // the routine: weekly on Monday, Wednesday and Friday with every field (an end two weeks after the current one, so its long
  // title stays out of the low rows of the year's turn), its days of the two weeks before checked
  const days = weekDays(addWeeks(currentWeek, -2));
  const series: Recurrence = {
    id: FULL_SERIES_ID,
    seriesId: FULL_SERIES_ID,
    title: FULL_SERIES_TITLE,
    note: FULL_NOTE,
    columnId: FULL_ROUTINE_COLUMN,
    labelId: FULL_ROUTINE_LABEL_ID,
    counts: true,
    unit: 'week',
    every: 1,
    weekdays: [1, 3, 5],
    from: days[0],
    until: weekDays(addWeeks(currentWeek, 2))[6],
    start: '06:15',
    end: '06:45',
    goal: { target: 30, since: days[0], atGoal: 'continue' },
    createdAt: now,
    updatedAt: now,
  };
  const recurrenceDays: RecurrenceDay[] = [0, 2, 4, 7, 9].map((d) => {
    const key = weekDays(addWeeks(currentWeek, d < 7 ? -2 : -1))[d % 7];
    return { id: `${FULL_SERIES_ID}~${key}`, seriesId: FULL_SERIES_ID, key, doneAt: now, updatedAt: now };
  });

  // the pinboard: long notes, a document and element cards, in rows on the 8-px grid like the default seed's
  const spots: { kind: CanvasCardKind; refId: Id; x: number; y: number }[] = [
    { kind: 'note', refId: 'voll-notiz-wort', x: 48, y: 48 },
    { kind: 'note', refId: 'voll-notiz-lang', x: 312, y: 48 },
    { kind: 'note', refId: 'note-01', x: 576, y: 48 },
    { kind: 'document', refId: 'voll-dok-1', x: 48, y: 328 },
    { kind: 'document', refId: 'voll-dok-4', x: 432, y: 328 },
    { kind: 'item', refId: FULL_ITEM_ID, x: 840, y: 48 },
    { kind: 'item', refId: FULL_TASK_ID, x: 840, y: 240 },
    { kind: 'item', refId: `voll-${currentWeek}-${FULL_CELLS.thirty}-3`, x: 840, y: 432 },
  ];
  return {
    columns,
    timeRanges,
    items,
    documents,
    itemDocuments,
    canvases: [defaultCanvas()],
    canvasCards: cardsAt(spots, now),
    assets: [],
    labels: [...labels, routineLabel],
    recurrences: [series],
    recurrenceDays,
    canvasEdges: [],
  };
}

/**
 * The bundle of a seed or a profile (loadSeed): `profile: 'voll'` builds the full profile, `profile: 'robin'` Robin's form
 * (seedRobin.ts), anything else the random seed.
 */
export function buildSeedBundle(params: SeedParams): SeedBundle {
  if (params.profile === 'voll') return buildFullSeed(params);
  if (params.profile === 'robin') return buildRobinSeed(params);
  return buildSeed(params);
}
