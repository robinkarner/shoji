// Domain-Typen — der eine Elementtyp und seine Nachbarn (Plan §5.1, Konzept §3).
// Reines TypeScript: kein React, kein React Native, kein Expo.

export type IsoWeek = string; // "2026-W41"   ISO 8601, Mo–So
export type IsoDate = string; // "2026-10-07" lokaler Kalendertag
export type HHMM = string; // "14:00"      lokale Uhrzeit, 24 h
export type Id = string; // UUID
export type Millis = number; // Date.now(), nur für Zeitstempel

export type CategoryColorKey =
  | 'blue'
  | 'red'
  | 'violet'
  | 'green'
  | 'petrol'
  | 'pink'
  | 'indigo'
  | 'olive';

export const CATEGORY_COLOR_KEYS: readonly CategoryColorKey[] = [
  'blue',
  'red',
  'violet',
  'green',
  'petrol',
  'pink',
  'indigo',
  'olive',
];

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * Compartment („Fach“, r12s/p13, Robin N038 point 6) of a column: a frame in every cell of the column, in every week. A label
 * that names a weekday binds it to that day (`weekday`, derived from the label when it is set – src/core/domain/slots.ts).
 */
export interface ColumnSlot {
  id: Id;
  label: string;
  weekday?: Weekday;
}

/**
 * Kind of a column's compartments (r13-u5w1, U5 requirement 1; FT §2): 'weekdays' = every compartment carries a distinct
 * weekday; 'stages' = the compartments are the stages of a project (2 to 6, the last one = done, without weekdays). Absent =
 * „Eigene“ as before (slotModeOf in slots.ts reads a column whose compartments all hang on days as 'weekdays'). Stored values –
 * never rename one.
 * r13-g17 (G17-E2, sync schema 6): 'today' = exactly one compartment „Heute“ without a weekday; which items stand in it is derived
 * from the date (G18), never stored. An app before G17 reads such a column as „Eigene“ with one compartment (slotModeOf).
 */
export const COLUMN_SLOT_MODES = ['weekdays', 'stages', 'today'] as const;
export type ColumnSlotMode = (typeof COLUMN_SLOT_MODES)[number];

/** Spalte = Kategorie. Ausblenden liegt in Settings.hiddenColumnIds (gerätelokal). */
export interface Column {
  id: Id;
  name: string;
  colorKey: CategoryColorKey;
  order: number;
  /** Compartments in display order (r12s/p13); absent or empty = none. */
  slots?: ColumnSlot[];
  /** Kind of the compartments (r13-u5w1); absent = „Eigene“. One group with `slots` in the sync. */
  slotMode?: ColumnSlotMode;
  createdAt: Millis;
  updatedAt: Millis;
}

/** Zeitbereich, global je Nutzer: nur von–bis, paarweise überschneidungsfrei. */
export interface TimeRange {
  id: Id;
  name: string;
  from: HHMM;
  to: HHMM;
  order: number;
  colorKey?: CategoryColorKey;
}

/** Element / Kasterl — Todo, Aufgabe und Termin sind derselbe Typ. */
export interface Item {
  id: Id;
  title: string;
  note?: string;
  columnId: Id;
  week: IsoWeek; // Pflicht: die Woche ist die Einheit
  date?: IsoDate;
  timeRangeId?: Id;
  start?: HHMM;
  end?: HHMM;
  sortKey: string; // fractional-indexing innerhalb der Zelle
  /**
   * Compartment of the item's column chosen explicitly (r12s/p13). Only stored where the date does not already say it: a
   * dated item stands in the first compartment of its weekday by itself (effectiveSlotId, src/core/domain/slots.ts). A
   * compartment the column no longer has means „none“ (a sync can leave such a reference; undoing the removal brings it back).
   */
  slotId?: Id;
  doneAt?: Millis;
  /** r13-u5w1 (U-E10): absent = a task with a check; 'event' = an appointment – never `doneAt` (one group in the sync). */
  kind?: ItemKind;
  /** r13-u5w1 (U-E11): one label per item; an unknown label or one of another column means „none“ and stays stored. */
  labelId?: Id;
  /** r13-u5w1 (W-E1): the series id of a week item; absent = an ordinary item (isRecurring, src/core/recurrence/ids.ts). */
  recurrenceId?: Id;
  /**
   * r13-g17 (G17-E4): the estimated duration in minutes of an item WITHOUT a clock time, a whole number ITEM_DURATION (5–1439);
   * absent = none. Next to a clock time it stays stored and is passed over when read (the clock time says the duration). Not the
   * same as durationMin(item) in placement.ts, which is end minus start of a clock time. One group with the placement in the sync.
   */
  durationMin?: number;
  createdAt: Millis;
  updatedAt: Millis;
}

/** Kind of an item (r13-u5w1, U-E10): absent = a task with a check; 'event' = an appointment, never done. Stored values – never rename one. */
export const ITEM_KINDS = ['event'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/**
 * The 16 symbols a label can carry (r13-u5w1, U5 requirement 1; U11: „Symbol aus einer festen Auswahl von 16 Lucide-Symbolen“):
 * Lucide names. Stored values – never rename one; U11 maps them to the components.
 */
export const LABEL_ICONS = [
  'star',
  'flag',
  'heart',
  'bookmark',
  'zap',
  'briefcase',
  'house',
  'user',
  'users',
  'phone',
  'mail',
  'shopping-cart',
  'book-open',
  'dumbbell',
  'graduation-cap',
  'lightbulb',
] as const;
export type LabelIcon = (typeof LABEL_ICONS)[number];

/**
 * A label („Kategorie“ on the surface since r13-g3, „Etikett“ before; r13-u5w1, U-E11; Robin N072 question 12 „Etiketten je
 * Spalte“): stored app-wide as a kind of its own and bound to a column (`columnId`; absent = valid everywhere, without a
 * surface today), so a later „überall gleich“ needs no rebuild. An item carries at most one (`Item.labelId`).
 */
export interface Label {
  id: Id;
  name: string;
  icon: LabelIcon;
  columnId?: Id;
  order: number;
  /** r13-g17 (G17-E1): the shade of the label, a whole number LABEL_SHADE (1–10); absent = the default of G19. */
  shade?: number;
  createdAt: Millis;
  updatedAt: Millis;
}

/**
 * Kind of a document (r12c/p15b, decision C-E5 b of Auftrag runde12-los-c): a note (pinboard card, coloured) or a document. Stored
 * values – never rename one.
 */
export const DOCUMENT_KINDS = ['note', 'document'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** A document is an object of its own (Konzept §15): linked to any number of items, without a link it stays in the library. */
export interface Document {
  id: Id;
  /** Own title; '' = the display title comes from the first line of the text (displayTitle, src/core/domain/documents.ts). */
  title: string;
  markdown: string;
  /** Optional only for old exports and sync records: the import and the v3 upgrade set 'document' (r12c/p15b). */
  kind?: DocumentKind;
  /** Colour of a note (cap in the library, card on the pinboard). */
  colorKey?: CategoryColorKey;
  createdAt: Millis;
  updatedAt: Millis;
}

/**
 * What lists, chips and the search need of a document without its text (r12c/p15b requirement 2): one row of the derived table
 * `document_meta`, written in the same transaction as the document (metaOf). Never synced, never exported.
 */
export interface DocumentMeta {
  id: Id;
  /** Display title (displayTitle): own title, else the first line of the text, else „Ohne Titel“. */
  title: string;
  /** The stored title ('' = derived) – a text save rebuilds the row from here without reading the document. */
  ownTitle: string;
  kind: DocumentKind;
  colorKey?: CategoryColorKey;
  createdAt: Millis;
  /** Revision of the document: every write sets a new one. */
  updatedAt: Millis;
  /** Size of the text in UTF-8 bytes. */
  size: number;
  /**
   * The first rows of the text with their marks, as one string (markdownPreview.ts `encodePreview`, META_FORMAT 2 since
   * r12fs/fs10; format 1 was the first characters of the plain text on one line).
   */
  preview: string;
}

/**
 * A document as an undo section row carries it (C-E12 (1), r12c/p15b): the whole row when the action created or removed the
 * document; for an edit of some fields only those that matter – without `markdown` when the text is not part of the edit (a
 * rename never carries the text twice). Undo and redo set only the fields that differ between before and after
 * (documentEditResult in src/core/domain/documents.ts).
 */
export type DocumentSnapshot = Omit<Document, 'markdown'> & { markdown?: string };

/** n:m (r12c/p15b): any number of documents per item, in `sort` order; a document may hang on several items. */
export interface ItemDocument {
  itemId: Id;
  documentId: Id;
  sort: number;
}

/**
 * A pinboard („Pinnwand“, r12c/p17a, KONZEPT-LEINWAND §2): any number of them; the default one „Allgemein“ has the fixed id
 * DEFAULT_CANVAS_ID (src/core/canvas/cardRules.ts), so two devices create the same record. `columnId` = pinboard of a category.
 */
export interface Canvas {
  id: Id;
  title: string;
  order: number;
  columnId?: Id;
  createdAt: Millis;
  updatedAt: Millis;
}

/**
 * Kind of a card (r12c/p17a): a note and a document both point at a Document (`refId`), an item card at an Item; since r13-s6 an
 * image card at a medium (Asset, `refId` = its id). Stored values – never rename one.
 */
export const CANVAS_CARD_KINDS = ['note', 'document', 'item', 'image'] as const;
export type CanvasCardKind = (typeof CANVAS_CARD_KINDS)[number];

/**
 * A placement of a document, note or item on a pinboard (r12c/p17a requirement 1). The id is deterministic
 * (canvasCardId: `${canvasId}~${target}~${refId}`), so the same target on the same pinboard is one record on every device.
 * World coordinates are whole numbers on the 8-px grid; `height` absent = the height comes from the content; `z` is a
 * fractional-indexing key like Item.sortKey.
 */
export interface CanvasCard {
  id: Id;
  canvasId: Id;
  kind: CanvasCardKind;
  refId: Id;
  x: number;
  y: number;
  width: number;
  height?: number;
  z: string;
  collapsed: boolean;
  /** Shape of a note (r13-u5w1, Z-E9): absent = as today (a rectangle); unused until Z2; another kind ignores it. */
  shape?: CanvasCardShape;
  createdAt: Millis;
  updatedAt: Millis;
}

/** Shapes of a note (Z-E9; Robin N061 „klassich paar formen“). Stored values – never rename one. */
export const CANVAS_CARD_SHAPES = ['rect', 'rounded', 'ellipse', 'diamond'] as const;
export type CanvasCardShape = (typeof CANVAS_CARD_SHAPES)[number];

/** Ends of a connection (Z0 data part 1): an arrow at the end (default), at both ends or none. Stored values – never rename one. */
export const CANVAS_EDGE_ENDS = ['end', 'both', 'none'] as const;
export type CanvasEdgeEnds = (typeof CANVAS_EDGE_ENDS)[number];

/**
 * A connection between two cards of one pinboard (r13-u5w1, Z0 „Datenanteil“; Robin N069). The id is deterministic from the
 * pinboard and the unordered pair of cards (canvasEdgeId, src/core/canvas/cardRules.ts): at most one connection per pair and
 * pinboard, and two devices that connect the same pair make the same record. `fromCardId` and `toCardId` travel as one group
 * (reversing swaps both). A card that is missing is not drawn – the connection is never removed silently (EDGE_CARD_MISSING).
 */
export interface CanvasEdge {
  id: Id;
  canvasId: Id;
  fromCardId: Id;
  toCardId: Id;
  ends: CanvasEdgeEnds;
  /** One line, at most CANVAS_EDGE_LABEL_MAX characters. */
  label?: string;
  /** Colour like a note's (absent = muted). */
  colorKey?: CategoryColorKey;
  createdAt: Millis;
  updatedAt: Millis;
}

/** Kind of a medium (r13-s6, ADR 0016). Stored values – never rename one. Only 'image' is created today. */
export const ASSET_KINDS = ['image', 'sketch', 'file'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

/** Where a medium came from when it was added (r13-s6). Stored values – never rename one. */
export const ASSET_SOURCES = ['paste', 'picker', 'camera', 'drop', 'import'] as const;
export type AssetSource = (typeof ASSET_SOURCES)[number];

/** The preview of a medium (r13-s6): a file of its own, long edge IMAGE_PREVIEW_EDGE_PX (limits.ts). */
export interface AssetPreview {
  mime: string;
  bytes: number;
  width: number;
  height: number;
}

/** How a medium was added: source, file name and the original before it was made smaller. */
export interface AssetOrigin {
  source: AssetSource;
  name?: string;
  originalBytes?: number;
  originalMime?: string;
}

/**
 * A medium („Asset“, r13-s6, ADR 0016): an object of its own like a document, but its bytes never lie in this record, in the
 * main database, in the sync log, in an export's daten.json or in a backup – they live in their own store (web: IndexedDB
 * of its own, ASSET_DB_NAME; native: files) and travel as files of their own. The id is the content hash of the STORED bytes
 * (`sha256-<hex>`, after making it smaller): the same picture twice takes its place once, and two devices that add the same
 * bytes make the same record. A record is never changed except its `alt` (and `updatedAt`).
 */
export interface Asset {
  id: Id;
  kind: AssetKind;
  mime: string;
  /** Size of the stored bytes. */
  bytes: number;
  width?: number;
  height?: number;
  /** Absent: the stored image is no larger than a preview (it is its own preview). */
  preview?: AssetPreview;
  origin: AssetOrigin;
  /** Default text alternative (WCAG 1.1.1); a Markdown link carries its own. */
  alt?: string;
  createdAt: Millis;
  updatedAt: Millis;
}

/** Owners that point at a medium (r13-s6): a document by a Markdown link, a pinboard card of kind 'image' (later). */
export const ASSET_OWNER_KINDS = ['document', 'canvasCard'] as const;
export type AssetOwnerKind = (typeof ASSET_OWNER_KINDS)[number];

/**
 * One reference to a medium (r13-s6): a row of the derived table `asset_refs`, written in the same transaction as its owner
 * (like document_meta). Never synced, never exported, not in a backup – rebuilt from the owners.
 */
export interface AssetRef {
  ownerKind: AssetOwnerKind;
  ownerId: Id;
  assetId: Id;
}

/** Unit of a recurrence pattern (W1 G1, RFC 5545 FREQ subset). Stored values – never rename one. */
export const RECURRENCE_UNITS = ['day', 'week', 'month', 'year'] as const;
export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number];

/**
 * Monthly by (W1 G1, from the start date): 'day' = the same day of the month („am 28.“, a month without it is left out like
 * RFC 5545), 'weekday' = the n-th weekday of the start („am 4. Mittwoch“, n = 1–5, a month without a 5th is left out),
 * 'lastWeekday' = the last such weekday („am letzten Mittwoch“; only when the start is the last one of its month). Stored values.
 */
export const RECURRENCE_MONTH_BY = ['day', 'weekday', 'lastWeekday'] as const;
export type RecurrenceMonthBy = (typeof RECURRENCE_MONTH_BY)[number];

/** What a routine does once its goal is reached (W-E5): run on (default) or end on that day. Stored values. */
export const RECURRENCE_GOAL_AT = ['continue', 'end'] as const;
export type RecurrenceGoalAt = (typeof RECURRENCE_GOAL_AT)[number];

/** Goal of a routine (W-E5, Robin N070 question 7): `target` done occurrences from `since`, optionally by `by`. */
export interface RecurrenceGoal {
  target: number;
  since: IsoDate;
  by?: IsoDate;
  atGoal: RecurrenceGoalAt;
}

/**
 * A pause after a section (W-E8): the section ends at `until` (the day before the pause). The end the series had before the
 * pause travels here, so „Fortsetzen“ hands it to the follow-up section (resumeSeries); with „bis <Datum>“ the follow-up exists
 * at once and both stay empty. One value of the end group (until, count, pause) – never a list.
 */
export interface RecurrencePause {
  restUntil?: IsoDate;
  restCount?: number;
}

/**
 * One section of a recurrence series (W-E1, W1 requirement 1): the rule (pattern, start, end) and the template of its week items.
 * A series is every section with the same `seriesId` (= id of its first section); „Ab hier“ ends one section and starts the next
 * (splitSeries), a pause is the gap between two sections (W-E8). Where sections overlap after a sync, the one that starts later
 * governs from its start (spansOf, src/core/recurrence/pattern.ts). Streak, record, rate, goal state and the points are computed,
 * never stored (G2 no. 3).
 */
export interface Recurrence {
  id: Id;
  seriesId: Id;
  /** Template of the week items. */
  title: string;
  columnId: Id;
  slotId?: Id;
  kind?: ItemKind;
  labelId?: Id;
  /** „Als Routine zählen“ (W-E13): streak, rate and goal are shown. */
  counts?: boolean;
  /** Pattern (G1; one group in the sync). */
  unit: RecurrenceUnit;
  every: number;
  /** ISO weekdays, ascending and distinct – the set of the pattern, replaced as a whole (never grown by two devices). */
  weekdays?: Weekday[];
  timesPerWeek?: number;
  monthBy?: RecurrenceMonthBy;
  /** Start; the first occurrence when it matches the pattern (RFC 5545 DTSTART). */
  from: IsoDate;
  /** End (one group in the sync with `pause`): the last day (inclusive) or the number of occurrences – never both. */
  until?: IsoDate;
  count?: number;
  pause?: RecurrencePause;
  /** Time of the occurrences (only for patterns with a date or points): a time range or a clock time, never both. */
  timeRangeId?: Id;
  start?: HHMM;
  end?: HHMM;
  goal?: RecurrenceGoal;
  /**
   * r13-g17 (G17-E3): the note of the whole series, written only on its first section (`id === seriesId`) and read there
   * (seriesNoteOf); a note on a later section (import, sync) stays stored and is passed over. A week item's own note wins over
   * it (shownNote). Checked like Item.note: text, no length rule.
   */
  note?: string;
  createdAt: Millis;
  updatedAt: Millis;
}

/**
 * What happened on one day of a series (W-E1, W1 requirement 1): id `<seriesId>~<IsoDate>`, or `<seriesId>~<IsoWeek>` for the
 * whole week („Diese Woche auslassen“). Exists only when something happened; taking something back clears a field and keeps the
 * entry (G2 no. 2), so nothing comes back after a sync. A moved day keeps its original date as key (RECURRENCE-ID, WDH-04).
 */
export interface RecurrenceDay {
  id: Id;
  seriesId: Id;
  key: IsoDate | IsoWeek;
  doneAt?: Millis;
  skipped?: boolean;
  /** Moved within its week (W-E10, calendar): new day and time (one group in the sync). */
  movedDate?: IsoDate;
  movedStart?: HHMM;
  movedEnd?: HHMM;
  movedTimeRangeId?: Id;
  updatedAt: Millis;
}

/** Präzisionsstufe der Platzierung: Woche · Tag · Zeitbereich · Uhrzeit (abgeleitet, nie gespeichert). */
export type Precision = 0 | 1 | 2 | 3;

type ThemeSetting = 'deep' | 'lite' | 'auto';
type DensitySetting = 'compact' | 'comfortable' | 'auto';

export interface Settings {
  stdColumnWidth: number; // Default 480 (Standardbreite), 320–640
  maxSubColumns: 2 | 3;
  theme: ThemeSetting;
  density: DensitySetting;
  timeRangesEnabled: boolean;
  snapMinutes: 5 | 10 | 15 | 30;
  defaultDurationMin: number;
  hourHeightPx: number; // 64 (48–96)
  weekEdgeDirection: 'rightIsNext' | 'leftIsNext';
  hideDone: boolean;
  hiddenColumnIds: Id[]; // gerätelokal (Entscheidung 32)
  showHiddenInCalendar: boolean; // Elemente ausgeblendeter Spalten im Kalender trotzdem zeigen (R36)
  collapsedColumnIds: Id[]; // eingeklappte Abschnitte am Handy-Board (Plan §6.3)
  trayCollapsed: boolean | null; // Ablage-Zeile im Kalender eingeklappt; null = automatisch (am Handy zu, am Desktop offen)
  hud: boolean; // Perf-HUD (nur Entwicklung)
  // `inspectorCollapsed` (44-px-Leiste, Plan §6.5) entfiel mit r12s/p08 (Robin N038 Punkt 8): die Details sind nur offen oder zu;
  // ältere Exporte und Datensätze tragen das Feld noch, mergeSettings/Import lassen es fallen
  seedQuery: string | null; // zuletzt geladene Testdaten-Parameter (Plan §9), für den Perf-Export; null = keine
}

export const DEFAULT_SETTINGS: Settings = {
  stdColumnWidth: 480,
  maxSubColumns: 2,
  theme: 'auto',
  density: 'auto',
  timeRangesEnabled: true,
  snapMinutes: 15,
  defaultDurationMin: 60,
  hourHeightPx: 64,
  // r14-nf (Robin N305 „links vorherige Woche, rechts nächste Woche“): the right edge is the next week (the default until Teil D;
  // between r14-hw and r14-nf it was the left one). Settings are stored as a whole (putSettings): a device that saved its settings
  // once keeps the value it had
  weekEdgeDirection: 'rightIsNext',
  hideDone: false,
  hiddenColumnIds: [],
  showHiddenInCalendar: false,
  collapsedColumnIds: [],
  trayCollapsed: null,
  hud: false,
  seedQuery: null,
};

/** Patch = feldweise Änderung an einem Item mit Vorher-Zustand für Undo. */
export interface Patch {
  itemId: Id;
  before: Partial<Item>;
  after: Partial<Item>;
}

/**
 * The app's views (r12c/p15a, decision C-E1 of Auftrag runde12-los-c): week board, calendar, pinboard („Pinnwand“, route
 * /pinnwand) and „Editor & Dateien“ (route /dateien). Undo entries persist them (`UndoEntry.view`), so these values are fixed
 * from here on – never rename one; an unknown stored value reads as 'board'. The register with routes and labels is
 * src/ui/app/views.ts.
 * r13-gk3 (Robin N187 „eine neue Page … das soll dann die erste sein, dann kommt Kalender, dann kommt Wochenboard, dann Pinnwand
 * und dann Editor und Dateien“; SPEZ N187 §5): the day plan (`dayplan`, route /tagesplan) is the first view; the order of this
 * list is the order of the topbar. A new key is harmless for stored undo entries (undo.ts reads unknown keys as 'board'); the
 * existing four keep their values.
 * r14-gf7 (Robin N214-9 „Wochenboard und Kalender tauschen bitte im Menü oben“; überholt: „dann kommt Kalender, dann kommt
 * Wochenboard“ of N187): the week board before the calendar – in every stage of the bar, in the phone's menu of views. Only the
 * order changes: keys, routes and the start (`/`, the week board) stay; nothing stores the order or an index into it.
 * r14-ro (Robin N262 „Tagesplan und Kalender tauschen, das ist logischer … Kalender will man dennoch eher links haben, weil links
 * Aussagekraft am wichtigsten … Das Wochenboard ist halt so in der Mitte, so Balance“; überholt: N214-9's Tagesplan · Wochenboard ·
 * Kalender): Kalender · Wochenboard · Tagesplan · Pinnwand · Markdown. Again only the order: keys, routes, the start and the
 * stages of the bar (core/layout/topbarFit reckons with the sum, the longest or the chosen name and the count) stay.
 * r14-ph (ME20, ADR 0025; Robin N314 „eine Comes Later, wie wir es ursprünglich auch dann in Tagesplan hatten“): a sixth view
 * `photos` (route /fotos) at the end – a page that only says it comes later. An older version reads `photos` in its undo log as
 * 'board' (undo.ts storedViewKey); no data stage.
 */
export const VIEW_KEYS = ['calendar', 'board', 'dayplan', 'canvas', 'library', 'photos'] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];

/**
 * Art eines Undo-Eintrags: feldweise Patches (Standard), das Löschen ganzer Elemente mit Schnappschuss oder eine Änderung der
 * Einstellungen (Spalte ausblenden, Runde 11 D10 – `settings` trägt die Felder vorher/nachher).
 */
type UndoKind = 'patch' | 'delete' | 'settings';

/**
 * One row of an undo section (C-E12 (1), r12c/p15a): the row with its id before and after the action – `before: null` means
 * the action created it, `after: null` that it removed it. Undo writes `before`, redo `after`.
 */
export interface SectionEdit<T> {
  id: Id;
  before: T | null;
  after: T | null;
}


/**
 * Sections of an undo entry beyond the item patches (C-E12 (1)): an entry is composed and may carry several sections; what a
 * new entry does is said by its sections alone (no new `kind`). Persisted with the entry (serializeUndoPayload), applied by
 * the store's `applySections` hook (from 15b in one transaction via applyChangeSet).
 */
export interface UndoSections {
  documents?: SectionEdit<DocumentSnapshot>[];
  documentLinks?: SectionEdit<ItemDocument>[];
  canvases?: SectionEdit<Canvas>[];
  canvasCards?: SectionEdit<CanvasCard>[];
  /** r13-u5w1 (W1 requirement 7): sections of a series and day entries – the actions of W2 to W4 are one entry each. */
  recurrences?: SectionEdit<Recurrence>[];
  recurrenceDays?: SectionEdit<RecurrenceDay>[];
  /** r13-u5w1 (U5 requirement 3): labels. */
  labels?: SectionEdit<Label>[];
  /** r13-u5w1 (Z0 data part): connections between pinboard cards. */
  canvasEdges?: SectionEdit<CanvasEdge>[];
}

/** The section keys of UndoSections, in the order undo and redo name them (serialization, checks). */
export const UNDO_SECTION_KEYS = ['documents', 'documentLinks', 'canvases', 'canvasCards', 'recurrences', 'recurrenceDays', 'labels', 'canvasEdges'] as const satisfies readonly (keyof UndoSections)[];

/**
 * The rows of a whole-data-set change (r13-s5: an import) per table, before and after: `before: null` = the import created the
 * row, `after: null` = it removed it; links by `itemId|documentId`. Undo writes `before`, redo `after`, both like a sync apply
 * (the store's applyImport); settings: only the ones that travel.
 */
export interface DatasetEdit {
  columns?: SectionEdit<Column>[];
  timeRanges?: SectionEdit<TimeRange>[];
  items?: SectionEdit<Item>[];
  documents?: SectionEdit<Document>[];
  itemDocuments?: SectionEdit<ItemDocument>[];
  canvases?: SectionEdit<Canvas>[];
  canvasCards?: SectionEdit<CanvasCard>[];
  /** r13-s6: media records (never their bytes). */
  assets?: SectionEdit<Asset>[];
  /** r13-u5w1: the tables of data stage v6. */
  labels?: SectionEdit<Label>[];
  recurrences?: SectionEdit<Recurrence>[];
  recurrenceDays?: SectionEdit<RecurrenceDay>[];
  canvasEdges?: SectionEdit<CanvasEdge>[];
  settings?: { before: Partial<Settings>; after: Partial<Settings> };
}

export interface UndoEntry extends UndoSections {
  /**
   * View the action happened in (C-E2): undo and redo switch there first when another view is visible. Missing = 'board'
   * (entries from before r12c/p15a, actions before any view showed).
   */
  view?: ViewKey;
  id: Id;
  at: Millis;
  label: string;
  patches: Patch[];
  kind?: UndoKind; // fehlt = 'patch'
  /** Mitgelöschte Stammdaten (Spalte, Zeitbereich): Undo stellt sie VOR den Patches wieder her, Redo löscht sie danach erneut. */
  meta?: { columns?: Column[]; timeRanges?: TimeRange[] };
  /** kind 'delete': Schnappschuss der gelöschten Elemente und ihrer Dokument-Verknüpfungen. */
  items?: Item[];
  itemDocuments?: ItemDocument[];
  /** Geänderte bzw. neu angelegte Zeitbereiche (Von/Bis, Name): Undo setzt `before` (null = wieder entfernen), Redo `after`. */
  rangeEdits?: { before: TimeRange | null; after: TimeRange }[];
  /** kind 'settings': geänderte Einstellungsfelder (z. B. hiddenColumnIds); Undo setzt `before`, Redo `after`. */
  settings?: { before: Partial<Settings>; after: Partial<Settings> };
  /**
   * Changed fields of columns (r12s/p12: moved, recoloured): only the fields the action changed, so undoing a move never takes
   * back a later rename. Undo sets `before`, redo `after`; a column removed meanwhile (sync) is skipped.
   */
  columnEdits?: ColumnEdit[];
  /** An import (r13-s5): every row it changed, applied as one step (DatasetEdit). */
  dataset?: DatasetEdit;
}

/** Fields of one column an undoable column action changed (r12s/p12). */
interface ColumnEdit {
  id: Id;
  before: ColumnFields;
  after: ColumnFields;
}

/**
 * The column fields such an edit may carry: its place, its colour, its compartments (r12s/p13) and their kind (r13-u5w1; `null` =
 * „Eigene“ – the entry goes through JSON in the undo log, where an undefined field would vanish, like `slots: []` for none).
 */
export type ColumnFields = Partial<Pick<Column, 'order' | 'colorKey' | 'slots'>> & { slotMode?: ColumnSlotMode | null };
