// Deterministische Testdaten (Plan §9): mulberry32, Seed 42, 26 Wochen × 4 Spalten × ~10 Kasterl (Standard seit dem
// Eigentümer-Entscheid 2026-10-10); die Perf-Last von Plan §0 C (26 × 5 × 10 ≈ 1300) liefert cols: 5.

import { generateNKeysBetween } from 'fractional-indexing';

import { CARD_SIZES } from '../canvas/autoSize';
import { canvasCardId, canvasEdgeId, DEFAULT_CANVAS_ID, defaultCanvas } from '../canvas/cardRules';
import { addDays, addWeeks, dateToDays, hhmmOf, weekDays } from '../domain/isoWeek';
import { type Asset, type Canvas, type CanvasCard, type CanvasCardKind, type CanvasEdge, CATEGORY_COLOR_KEYS, type Column, type Document, type IsoDate, type IsoWeek, type Item, type ItemDocument, type Label, type Recurrence, type RecurrenceDay, type TimeRange } from '../domain/types';

export interface SeedParams {
  seed: number;
  weeks: number; // Anzahl Wochen insgesamt
  startOffset: number; // erste Woche relativ zur aktuellen (−4)
  cols: number;
  perCell: number; // Mittelwert
  currentWeek: IsoWeek;
  now: number;
  /** Extra library documents in realistic size (r12c/p15b requirement 7, `?seed=…&docs=2000`); absent = none. */
  docs?: number;
  /** Cards on the default pinboard (r12c/p17a requirement 5, `?canvas=500`, 1–1000); absent = the default seed's 12. */
  canvas?: number;
  /**
   * Daily routines with a history (r13-w2 requirement 9, `?routines=20`, 1–50): the rules and the checks of the past days; the
   * week items come from the store's ensureRecurringWeeks after loading, like for any routine. Absent = none.
   */
  routines?: number;
  /**
   * Connections between neighbouring cards of the default pinboard (r13-z0 requirement 10, `?links=200`, 0–1000), and a knot card
   * with 8 connections besides; absent or 0 = none.
   */
  links?: number;
  /**
   * Share of the board's items with a short note, in percent (r13-g32 requirement 1, `?notes=33`, 1–100): the measuring load of
   * „Kurznotizen im Kasterl“. Spread evenly over the items without drawing a random number – every other value of the seed stays
   * as without it. Absent = none (the seed has no notes).
   */
  notes?: number;
  /** Today (the routines' history ends the day before); absent = the Friday of `currentWeek`. */
  today?: IsoDate;
  /**
   * r14-gf12: a test profile instead of the random seed – 'voll' (`?seed=voll`, seedVoll.ts) fills every field to its limit,
   * 'robin' (`?seed=robin`, seedRobin.ts) is Robin's form: 4 columns, few elements, an empty week; the profile fixes its own
   * weeks, columns and cells, so weeks, cols, perCell and the extras are passed over. Absent = the seed.
   */
  profile?: SeedProfile;
}

/** The test profiles of `?seed=<name>` (r14-gf12; 'robin': Robin's form of data, seedRobin.ts, Vorbereitung Lauf r27). */
export const SEED_PROFILES = ['voll', 'robin'] as const;
export type SeedProfile = (typeof SEED_PROFILES)[number];

export const DEFAULT_SEED: Omit<SeedParams, 'currentWeek' | 'now' | 'today'> = {
  seed: 42,
  weeks: 26,
  startOffset: -4,
  cols: 4, // Eigentümer-Entscheid 2026-10-10: vier Standardspalten; die Perf-Last (Plan §0 C) bleibt mit cols: 5 erreichbar
  perCell: 10,
};

export interface SeedBundle {
  columns: Column[];
  timeRanges: TimeRange[];
  items: Item[];
  documents: Document[];
  itemDocuments: ItemDocument[];
  /** r12c/p17a: the default pinboard and its cards. */
  canvases: Canvas[];
  canvasCards: CanvasCard[];
  /** r13-s6: the seed has no media. */
  assets: Asset[];
  /** r13-u5w1: the seed has no labels, series or connections (their packages add some where they measure). */
  labels: Label[];
  recurrences: Recurrence[];
  recurrenceDays: RecurrenceDay[];
  canvasEdges: CanvasEdge[];
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The seed's columns in order (the first four are the default, Eigentümer-Entscheid 2026-10-10; the profile „robin“ takes them too). */
export const COLUMN_DEFS: readonly { name: string; colorKey: Column['colorKey'] }[] = [
  { name: 'Interessen/Projekte', colorKey: 'blue' },
  { name: 'Medizin', colorKey: 'red' },
  { name: 'Sport', colorKey: 'green' },
  { name: 'Freunde und Unternehmungen', colorKey: 'violet' },
  { name: 'Haushalt', colorKey: 'olive' },
  { name: 'Finanzen', colorKey: 'petrol' },
  { name: 'Familie', colorKey: 'pink' },
  { name: 'Lernen', colorKey: 'indigo' },
];

const TITLES: Record<string, string[]> = {
  'Interessen/Projekte': ['App-Konzept', 'Buch Kapitel 3', 'Prototyp Physik', 'Blog-Artikel', 'Podcast-Folge', 'Fotos sortieren', 'Werkbank bauen', 'Vortrag vorbereiten'],
  Medizin: ['Zahnarzt', 'Blutabnahme', 'Physio', 'Rezept abholen', 'Augenarzt', 'Impfpass', 'Hautcheck', 'Apotheke'],
  Sport: ['Laufen 5 km', 'Krafttraining', 'Yoga', 'Radtour', 'Schwimmen', 'Klettern', 'Dehnen', 'Intervalle'],
  'Freunde und Unternehmungen': ['Kino', 'Konzert', 'Wandern', 'Brettspielabend', 'Museum', 'Kochen mit Anna', 'Ausflug Donau', 'Lesen am See', 'Treffen mit Lukas', 'Grillabend'],
  Haushalt: ['Einkaufen', 'Wäsche', 'Fenster putzen', 'Keller aufräumen', 'Müll', 'Pflanzen gießen', 'Reparatur Lampe', 'Bügeln'],
  Finanzen: ['Steuer', 'Rechnungen', 'Budget', 'Versicherung', 'Konto prüfen'],
  Familie: ['Oma anrufen', 'Geburtstag', 'Abendessen', 'Kinderbetreuung'],
  Lernen: ['Vokabeln', 'Kurs Lektion 4', 'Übungen', 'Zusammenfassung'],
};

const LONG_SUFFIX = [
  'mit allen offenen Punkten aus der letzten Woche durchgehen',
  'und danach die Notizen in das Dokument übertragen',
  'vorher Material bestellen und Zeit einplanen',
  'inklusive Nachbereitung und kurzer Rückschau',
  'zweiter Anlauf nach der Absage von letzter Woche',
];

/** Short notes of the measuring load (r13-g32): short and long ones, one with a line break (the card shows one line of each). */
const SHORT_NOTE_TEXTS = [
  'Vorher anrufen',
  'Unterlagen mitnehmen: Mietvertrag, Abrechnung und Fotos vom Zähler',
  'Treffpunkt beim Eingang Nord, Parkplatz ist meistens voll',
  'Zweiter Termin falls es heute nicht klappt\nSonst nächste Woche',
  'Liste im Dokument ergänzen',
  'Nicht vergessen: Ausweis, Karte und das Formular vom letzten Mal, alles in die blaue Mappe',
];

/** Does item number `index` (0-based, in the seed's order) carry a note at `percent` %? Evenly spread: ⌊(i+1)·p/100⌋ > ⌊i·p/100⌋. */
export function seedNoteAt(index: number, percent: number): boolean {
  return Math.floor(((index + 1) * percent) / 100) > Math.floor((index * percent) / 100);
}

const DOC_MD = (title: string) =>
  `# ${title}\n\nKurze Beschreibung der Aufgabe.\n\n## Checkliste\n\n- [ ] Vorbereitung\n- [x] Termin eingetragen\n- [ ] Nachbereitung\n\n## Notizen\n\n| Was | Wann |\n| --- | --- |\n| Start | Montag |\n| Ende | Freitag |\n\n\`\`\`ts\nconst done = false;\n\`\`\`\n`;

/** The seed's three time ranges (the profile „robin“ takes them too). */
export const SEED_TIME_RANGES: readonly TimeRange[] = [
  { id: 'tr-vormittag', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
  { id: 'tr-nachmittag', name: 'Nachmittagsschicht', from: '13:00', to: '17:00', order: 1 },
  { id: 'tr-abend', name: 'Abendaktivität', from: '18:00', to: '22:00', order: 2 },
];

export function buildSeed(params: SeedParams): SeedBundle {
  const rnd = mulberry32(params.seed);
  const columns: Column[] = COLUMN_DEFS.slice(0, Math.max(1, Math.min(8, params.cols))).map((c, i) => ({
    id: `col-${i + 1}`,
    name: c.name,
    colorKey: c.colorKey,
    order: i,
    createdAt: params.now,
    updatedAt: params.now,
  }));
  const timeRanges: TimeRange[] = SEED_TIME_RANGES.map((r) => ({ ...r }));
  const items: Item[] = [];
  const documents: Document[] = [];
  const itemDocuments: ItemDocument[] = [];
  const durations = [30, 60, 90, 120];

  for (let w = 0; w < params.weeks; w++) {
    const offset = params.startOffset + w;
    const week = addWeeks(params.currentWeek, offset);
    const days = weekDays(week);
    const isPast = offset < 0;
    for (const col of columns) {
      const spread = Math.round((rnd() - 0.5) * 12);
      const count = Math.max(4, Math.min(16, params.perCell + spread));
      const keys = generateNKeysBetween(null, null, count);
      const pool = TITLES[col.name] ?? TITLES['Interessen/Projekte'];
      for (let i = 0; i < count; i++) {
        const base = pool[Math.floor(rnd() * pool.length)];
        const long = rnd() < 0.35;
        const title = long ? `${base} ${LONG_SUFFIX[Math.floor(rnd() * LONG_SUFFIX.length)]}` : base;
        const id = `it-${w}-${col.id}-${i}`;
        const item: Item = {
          id,
          title,
          columnId: col.id,
          week,
          sortKey: keys[i],
          createdAt: params.now - 86400000 * (26 - w),
          updatedAt: params.now,
        };
        const r = rnd();
        if (r >= 0.55) {
          const date = days[Math.floor(rnd() * 7)];
          item.date = date;
          if (r < 0.75) {
            // nur Tag
          } else if (r < 0.87) {
            item.timeRangeId = timeRanges[Math.floor(rnd() * timeRanges.length)].id;
          } else {
            const startMin = (7 + Math.floor(rnd() * 13)) * 60 + 15 * Math.floor(rnd() * 4);
            const dur = durations[Math.floor(rnd() * durations.length)];
            item.start = hhmmOf(startMin);
            item.end = hhmmOf(Math.min(23 * 60 + 59, startMin + dur));
          }
        }
        const doneChance = isPast ? 0.6 : 0.2;
        if (rnd() < doneChance) item.doneAt = params.now - Math.floor(rnd() * 7) * 86400000;
        if (rnd() < 0.1) {
          const doc: Document = {
            id: `doc-${id}`,
            title: base,
            markdown: DOC_MD(base),
            kind: 'document',
            createdAt: item.createdAt,
            updatedAt: item.createdAt,
          };
          documents.push(doc);
          itemDocuments.push({ itemId: id, documentId: doc.id, sort: 0 });
        }
        items.push(item);
      }
    }
  }
  // r13-g32: short notes on a share of the items, after the loop – no random number drawn, the rest of the seed stays the same
  if (params.notes) {
    let k = 0;
    for (let i = 0; i < items.length; i++) if (seedNoteAt(i, params.notes)) items[i].note = SHORT_NOTE_TEXTS[k++ % SHORT_NOTE_TEXTS.length];
  }
  documents.push(...libraryDocuments(params.now));
  if (params.docs) documents.push(...documentLoad(params.docs, { seed: params.seed, now: params.now }));
  const board = params.canvas ? canvasLoad(params.canvas, { seed: params.seed, now: params.now, items }) : defaultCanvasCards(params.now, items, params.currentWeek);
  documents.push(...board.documents);
  const routines = params.routines ? routineLoad(params.routines, { seed: params.seed, now: params.now, columns, currentWeek: params.currentWeek, today: params.today }) : { recurrences: [], recurrenceDays: [] };
  const canvasEdges = params.links ? edgeLoad(params.links, { seed: params.seed, now: params.now, cards: board.cards }) : [];
  return { columns, timeRanges, items, documents, itemDocuments, canvases: [defaultCanvas()], canvasCards: board.cards, assets: [], labels: [], ...routines, canvasEdges };
}

const ROUTINE_TITLES = ['Meditieren', 'Zahnseide', 'Vokabeln 10 Minuten', 'Liegestütze', 'Wasser trinken', 'Tagebuch schreiben', 'Spazieren gehen', 'Dehnen am Abend', 'Lesen vor dem Schlafen', 'Gitarre üben'];

/** Weeks of history of the seed's routines: they start on the Monday this many weeks before the current one. */
export const ROUTINE_SEED_WEEKS_BACK = 3;

/**
 * The measuring load of r13-w2 (requirement 9, `?routines=20`): `count` daily routines with „Als Routine zählen“, spread over
 * the columns, each started on the Monday ROUTINE_SEED_WEEKS_BACK weeks before the current week; every third with a goal of 30.
 * The past days are checked with a chance of 3 in 4 (their own random stream – the item stream stays as it was), today is open.
 * Ids `rt-<n>` (the series id; its week items become `rt-<n>~<IsoWeek>`), day entries `rt-<n>~<IsoDate>`. Deterministic.
 */
export function routineLoad(count: number, opts: { seed: number; now: number; columns: readonly Column[]; currentWeek: IsoWeek; today?: IsoDate }): { recurrences: Recurrence[]; recurrenceDays: RecurrenceDay[] } {
  const rnd = mulberry32((opts.seed ^ 0x5eed) >>> 0);
  const monday = weekDays(addWeeks(opts.currentWeek, -ROUTINE_SEED_WEEKS_BACK))[0];
  const today = opts.today ?? weekDays(opts.currentWeek)[4];
  const recurrences: Recurrence[] = [];
  const recurrenceDays: RecurrenceDay[] = [];
  const n = Math.max(0, Math.min(50, Math.round(count)));
  for (let k = 1; k <= n; k++) {
    const id = `rt-${k}`;
    const column = opts.columns[(k - 1) % opts.columns.length];
    const rule: Recurrence = {
      id,
      seriesId: id,
      title: ROUTINE_TITLES[(k - 1) % ROUTINE_TITLES.length],
      columnId: column.id,
      counts: true,
      unit: 'day',
      every: 1,
      from: monday,
      createdAt: opts.now,
      updatedAt: opts.now,
    };
    if (k % 3 === 0) rule.goal = { target: 30, since: monday, atGoal: 'continue' };
    recurrences.push(rule);
    for (let date = monday; date < today; date = addDays(date, 1)) {
      if (rnd() >= 0.75) continue;
      const at = opts.now - (dateToDays(today) - dateToDays(date)) * 86_400_000;
      recurrenceDays.push({ id: `${id}~${date}`, seriesId: id, key: date, doneAt: at, updatedAt: at });
    }
  }
  return { recurrences, recurrenceDays };
}

/**
 * The default seed's pinboard (r12c/p17a requirement 5: 12 cards): six notes, three library documents and three items of the
 * current week, laid out in order (r12fs/fs10 requirement 4, analysis vorschau-pinnwand.md (c)): the notes in one row aligned at
 * the top, the documents below, the items at the side, all on the 8-px grid. Across, 24 between neighbours (notes 240 wide every
 * 264, documents 360 every 384, the items 24 right of the last document); down, the rows stand apart at y 48 (notes) and y 192
 * (documents and items, every 88) – short notes end at 96–120, so the gap below them is larger than 24 (FS10-PINNWAND-B5).
 * Deterministic, no random numbers (the item stream stays as it was).
 */
export function defaultCanvasCards(now: number, items: readonly Item[], currentWeek: IsoWeek): { cards: CanvasCard[]; documents: Document[] } {
  const thisWeek = items.filter((i) => i.week === currentWeek);
  const itemIds = (thisWeek.length >= 3 ? thisWeek : items).slice(0, 3).map((i) => i.id);
  const spots: { kind: CanvasCardKind; refId: string; x: number; y: number }[] = [
    ...['note-01', 'note-02', 'note-03', 'note-04', 'note-05', 'note-06'].map((refId, i) => ({ kind: 'note' as const, refId, x: 48 + i * 264, y: 48 })),
    ...['lib-1', 'lib-2', 'lib-3'].map((refId, i) => ({ kind: 'document' as const, refId, x: 48 + i * 384, y: 192 })),
    ...itemIds.map((refId, i) => ({ kind: 'item' as const, refId, x: 1200, y: 192 + i * 88 })),
  ];
  return { cards: cardsAt(spots, now), documents: [] };
}

/** Cards of the given targets at the given places on the default pinboard, stacked in that order. */
export function cardsAt(spots: readonly { kind: CanvasCardKind; refId: string; x: number; y: number }[], now: number): CanvasCard[] {
  const keys = generateNKeysBetween(null, null, spots.length);
  return spots.map((s, i) => ({
    id: canvasCardId(DEFAULT_CANVAS_ID, s.kind, s.refId),
    canvasId: DEFAULT_CANVAS_ID,
    kind: s.kind,
    refId: s.refId,
    x: s.x,
    y: s.y,
    width: CARD_SIZES[s.kind].width,
    z: keys[i],
    collapsed: false,
    createdAt: now,
    updatedAt: now,
  }));
}

/** Columns of the load grid and the size of one cell (cards of every kind fit: widest 360, plus room around). */
const LOAD_GRID = { columns: 20, cellWidth: 416, cellHeight: 320 } as const;

/**
 * The measuring load of the pinboard (r12c/p17a requirement 5, `?canvas=500`): `count` cards on the default pinboard in a grid of
 * 20 columns with some jitter – every second one a new note, every fourth a new document of 1–3 kB, every fourth an item of the
 * seed (a note instead when the seed has too few items). Deterministic from its own random stream, so the items stay exactly as
 * without it.
 */
export function canvasLoad(count: number, opts: { seed: number; now: number; items: readonly Item[] }): { cards: CanvasCard[]; documents: Document[] } {
  const rnd = mulberry32((opts.seed ^ 0x17a) >>> 0);
  const documents: Document[] = [];
  const spots: { kind: CanvasCardKind; refId: string; x: number; y: number }[] = [];
  // items spread over the whole seed, each at most once (one card per target): the picks below rise strictly
  const itemSlots = Math.min(opts.items.length, Math.ceil(count / 4));
  let item = 0;
  for (let i = 0; i < count; i++) {
    const col = i % LOAD_GRID.columns;
    const row = Math.floor(i / LOAD_GRID.columns);
    const x = col * LOAD_GRID.cellWidth + 8 * Math.floor(rnd() * 6);
    const y = row * LOAD_GRID.cellHeight + 8 * Math.floor(rnd() * 6);
    const n = String(i + 1).padStart(4, '0');
    let kind: CanvasCardKind = i % 4 === 1 ? 'document' : i % 4 === 3 ? 'item' : 'note';
    if (kind === 'item' && item >= itemSlots) kind = 'note';
    if (kind === 'item') {
      spots.push({ kind, refId: opts.items[Math.floor((item * opts.items.length) / itemSlots)].id, x, y });
      item += 1;
      continue;
    }
    const id = kind === 'note' ? `cnote-${n}` : `cdoc-${n}`;
    const markdown = kind === 'note' ? NOTE_TEXTS[i % NOTE_TEXTS.length] : loadDocumentText(i, rnd);
    const doc: Document = { id, title: '', markdown, kind, createdAt: opts.now, updatedAt: opts.now };
    if (kind === 'note') doc.colorKey = CATEGORY_COLOR_KEYS[i % CATEGORY_COLOR_KEYS.length];
    documents.push(doc);
    spots.push({ kind, refId: id, x, y });
  }
  return { cards: cardsAt(spots, opts.now), documents };
}

/** Short labels of the seed's connections (Z-E2: one line, at most 80 characters). */
const EDGE_LABELS = ['hängt ab von', 'danach', 'siehe auch', 'Quelle', 'blockiert', 'Idee dazu'];
/** Each card of the connection load considers this many nearest cards its neighbours. */
const EDGE_NEIGHBOURS = 4;
/** The knot card's connections (requirement 10: „eine Knotenkarte mit 8 Verbindungen“). */
export const EDGE_KNOT_DEGREE = 8;

/**
 * The connection load of the pinboard (r13-z0 requirement 10, `?links=200`): a knot card – the card nearest to the middle of all
 * cards – connected with its 8 nearest cards, then `count` connections between neighbouring cards (each card's 4 nearest; the
 * pairs in an order of their own random stream, a pair at most once – one connection per pair, canvasEdgeId). Every fifth carries
 * a colour, every seventh a label, every ninth arrows at both ends, every eleventh none. Deterministic; fewer when the cards have
 * fewer neighbour pairs.
 */
export function edgeLoad(count: number, opts: { seed: number; now: number; cards: readonly CanvasCard[] }): CanvasEdge[] {
  const cards = [...opts.cards].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (cards.length < 2) return [];
  const centre = (c: CanvasCard) => ({ x: c.x + c.width / 2, y: c.y + 40 });
  const dist = (a: CanvasCard, b: CanvasCard) => {
    const p = centre(a);
    const q = centre(b);
    return (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
  };
  const nearest = (c: CanvasCard, k: number) =>
    cards
      .filter((o) => o !== c)
      .map((o) => ({ o, d: dist(c, o) }))
      .sort((a, b) => a.d - b.d || (a.o.id < b.o.id ? -1 : 1))
      .slice(0, k)
      .map((x) => x.o);
  const mid = cards.reduce((m, c) => ({ x: m.x + centre(c).x / cards.length, y: m.y + centre(c).y / cards.length }), { x: 0, y: 0 });
  const knot = cards.reduce((best, c) => {
    const d = (centre(c).x - mid.x) ** 2 + (centre(c).y - mid.y) ** 2;
    const b = (centre(best).x - mid.x) ** 2 + (centre(best).y - mid.y) ** 2;
    return d < b || (d === b && c.id < best.id) ? c : best;
  });
  const out: CanvasEdge[] = [];
  const used = new Set<string>();
  const add = (from: CanvasCard, to: CanvasCard) => {
    const id = canvasEdgeId(from.canvasId, from.id, to.id);
    if (used.has(id)) return false;
    used.add(id);
    const n = out.length + 1;
    const edge: CanvasEdge = { id, canvasId: from.canvasId, fromCardId: from.id, toCardId: to.id, ends: n % 11 === 0 ? 'none' : n % 9 === 0 ? 'both' : 'end', createdAt: opts.now, updatedAt: opts.now };
    if (n % 5 === 0) edge.colorKey = CATEGORY_COLOR_KEYS[(n / 5) % CATEGORY_COLOR_KEYS.length];
    if (n % 7 === 0) edge.label = EDGE_LABELS[(n / 7) % EDGE_LABELS.length];
    out.push(edge);
    return true;
  };
  for (const o of nearest(knot, EDGE_KNOT_DEGREE)) add(knot, o);
  const pairs: [CanvasCard, CanvasCard][] = [];
  for (const c of cards) for (const o of nearest(c, EDGE_NEIGHBOURS)) pairs.push([c, o]);
  // the pairs in a random order of their own stream (Fisher–Yates), so the connections spread over the whole pinboard
  const rnd = mulberry32((opts.seed ^ 0x2e0) >>> 0);
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  let added = 0;
  for (const [a, b] of pairs) {
    if (added >= count) break;
    if (add(a, b)) added += 1;
  }
  return out;
}

/** A document of 1–3 kB for the pinboard load: a heading, paragraphs and a checklist. */
function loadDocumentText(i: number, rnd: () => number): string {
  const word = () => LOAD_WORDS[Math.floor(rnd() * LOAD_WORDS.length)];
  const target = 1000 + Math.floor(rnd() * 2000);
  const parts: string[] = [`# ${word()} ${i + 1}`];
  let size = parts[0].length;
  while (size < target) {
    const line = rnd() < 0.3 ? `- [${rnd() < 0.5 ? 'x' : ' '}] ${word()} ${word()}` : Array.from({ length: 8 + Math.floor(rnd() * 10) }, word).join(' ') + '.';
    parts.push(line);
    size += line.length + 1;
  }
  return parts.join('\n');
}

/** Notes for the pinboard (C-E5 b: a note is a document of kind 'note'), one line each – own text, no own title. */
const NOTE_TEXTS = [
  'Milch, Brot, Kaffee',
  'Idee: Wochenrückblick am Sonntag',
  'Anna fragen wegen Samstag',
  '- [ ] Fahrrad zur Werkstatt\n- [ ] Reifen prüfen',
  'Zitat: „Weniger, aber besser.“',
  'Passwort-Manager aufräumen',
  'Geschenkidee Oma: Fotobuch',
  'Laufschuhe ab Kilometer 600 tauschen',
  '**Wichtig:** Steuerfrist 31. Juli',
  'Buchtipp von Lukas notieren',
  'Pflanzen: Basilikum braucht mehr Licht',
  '- [x] Termin Zahnarzt\n- [ ] Rezept abholen',
  'Urlaub: Unterkunft vergleichen',
  'Podcast-Folge 12 nachhören',
  'Werkbank: Maße 180 × 60 cm',
  'Rezept: Linsencurry mit Kokosmilch',
  'Vortrag: Folien kürzen, Beispiel am Anfang',
  'Fenster vor dem Winter abdichten',
  'Kurs Lektion 4: Übungen 3 bis 7',
  'Montags früher anfangen',
];

/** Documents without a task (the library's „Ohne Aufgabe“). */
const LIBRARY_DOCS: { title: string; markdown: string }[] = [
  { title: 'Jahresziele', markdown: '# Jahresziele\n\n- [ ] Zehn Kilometer unter einer Stunde\n- [x] Steuer bis Juli\n- [ ] Zwei Bücher je Monat\n\n## Warum\n\nEin Ziel je Bereich, nicht mehr.' },
  { title: 'Leseliste', markdown: '# Leseliste\n\n| Titel | Stand |\n| --- | --- |\n| Der Zauberberg | begonnen |\n| Stoner | offen |\n| Middlemarch | offen |' },
  { title: '', markdown: 'Gedanken zur Wochenplanung\n\nWas am Montag feststeht, hält. Was am Freitag noch offen ist, wandert – oder fällt weg.' },
  { title: 'Packliste Wandern', markdown: '# Packliste Wandern\n\n- [ ] Regenjacke\n- [ ] Erste Hilfe\n- [ ] Wasser 1,5 l\n- [ ] Karte offline\n- [ ] Stirnlampe' },
  { title: 'Rezepte', markdown: '# Rezepte\n\n## Linsencurry\n\n200 g rote Linsen, eine Dose Kokosmilch, Currypaste.\n\n## Ofengemüse\n\nKürbis, Zwiebel, Rosmarin – 35 Minuten bei 200 °C.' },
];

/**
 * Library and pinboard material of the seed (r12c/p15b requirement 7): 20 notes in alternating colours and 5 documents without a
 * task, deterministic and without the item stream's random numbers (the items stay exactly as before).
 */
export function libraryDocuments(now: number): Document[] {
  const hour = 3_600_000;
  const notes: Document[] = NOTE_TEXTS.map((markdown, i) => ({
    id: `note-${String(i + 1).padStart(2, '0')}`,
    title: '',
    markdown,
    kind: 'note',
    colorKey: CATEGORY_COLOR_KEYS[i % CATEGORY_COLOR_KEYS.length],
    createdAt: now - (i + 1) * hour,
    updatedAt: now - (i + 1) * hour,
  }));
  const library: Document[] = LIBRARY_DOCS.map((d, i) => ({ id: `lib-${i + 1}`, title: d.title, markdown: d.markdown, kind: 'document', createdAt: now - (30 + i) * hour, updatedAt: now - (30 + i) * hour }));
  return [...notes, ...library];
}

const LOAD_WORDS = ['Planung', 'Woche', 'Übung', 'Termin', 'Notiz', 'Ergebnis', 'prüfen', 'Größe', 'morgen', 'Ablauf', 'Liste', 'fertig', 'offen', 'Idee', 'Kapitel', 'Entwurf'];

/**
 * Documents in realistic size for load tests (r12c/p15b acceptance „Aufwand statt Zeit“; the seed parameter `docs` of
 * requirement 7 builds on it): deterministic, without links; texts of headings, paragraphs and checklists with umlauts, size
 * uniform between 1 and 7 kB (median ≈ 4 kB), and the first `large` documents with 50 kB.
 */
export function documentLoad(count: number, opts: { seed?: number; now?: number; large?: number } = {}): Document[] {
  const rnd = mulberry32(opts.seed ?? 7);
  const now = opts.now ?? 0;
  const large = opts.large ?? 20;
  const word = () => LOAD_WORDS[Math.floor(rnd() * LOAD_WORDS.length)];
  const out: Document[] = [];
  for (let i = 0; i < count; i++) {
    const target = i < large ? 50_000 : 1000 + Math.floor(rnd() * 6000);
    const parts: string[] = [`# ${word()} ${i}`];
    let size = parts[0].length;
    while (size < target) {
      const kind = rnd();
      const line = kind < 0.2 ? `## ${word()} ${word()}` : kind < 0.45 ? `- [${rnd() < 0.5 ? 'x' : ' '}] ${word()} ${word()}` : Array.from({ length: 8 + Math.floor(rnd() * 12) }, word).join(' ') + '.';
      parts.push(line);
      size += line.length + 1;
    }
    out.push({ id: `load-${String(i).padStart(5, '0')}`, title: i % 3 === 0 ? '' : `${word()} ${i}`, markdown: parts.join('\n'), kind: 'document', createdAt: now, updatedAt: now + i });
  }
  return out;
}
