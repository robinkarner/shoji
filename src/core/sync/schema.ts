// Was der Sync kennt (Plan §8.2): Arten, Felder mit Prüfung, Pflichtfelder, gekoppelte Felder und die Trennung der
// Einstellungen in „wandern mit dem Bestand“ und „bleiben auf dem Gerät“ (Entscheidung 32, §7.5).
// Jede Feldliste ist gegen den Domain-Typ vollständig (Record über die Schlüssel) — ein neues Feld bricht tsc, bis es hier steht.

import { splitCanvasCardId } from '../canvas/cardRules';
import { isHHMM, isIsoDate, isIsoWeek } from '../domain/isoWeek';
import { isAssetId } from '../media/assets';
import { slotListErrors } from '../domain/slots';
import {
  type Asset,
  ASSET_KINDS,
  ASSET_SOURCES,
  type Canvas,
  CANVAS_CARD_KINDS,
  CANVAS_CARD_SHAPES,
  CANVAS_EDGE_ENDS,
  type CanvasCard,
  type CanvasEdge,
  CATEGORY_COLOR_KEYS,
  type Column,
  COLUMN_SLOT_MODES,
  type Document,
  DOCUMENT_KINDS,
  type Id,
  type Item,
  ITEM_KINDS,
  type ItemDocument,
  type Label,
  LABEL_ICONS,
  type Recurrence,
  RECURRENCE_UNITS,
  type RecurrenceDay,
  type Settings,
  type TimeRange,
} from '../domain/types';
import { isPlainObject as isObject } from './canonical';

/**
 * Version of what the sync knows (entities, fields, required flags, coupled groups, device-local settings, keys of a log line,
 * snapshot format) – r13-s1 requirement 3. Every change there raises it: tests/unit/syncWorkspace.test.ts pins a checksum per
 * version. A device that finds a device file with a higher number only reads (schema gate, workspace.ts).
 * 3 (r13-s1b): text ops carry `base` and `author`, snapshots their text versions (format 2) – an app with 2 cannot read them.
 * 4 (r13-s6): the kind `asset` (media records; their bytes travel as files of their own, never in the log) and the card kind
 *   `image` (`Pinnwand~asset~<id>`).
 * 5 (r13-u5w1, data stage v6 – one jump for U5, W1 and the data part of Z0): item fields `kind` (coupled with `doneAt`),
 *   `labelId`, `recurrenceId`; column field `slotMode` (coupled with `slots`); card field `shape`; the kinds `label`,
 *   `recurrence`, `recurrenceDay` and `canvasEdge`.
 * 6 (r13-g17, sync schema 6 – one jump for the data of Los M): item field `durationMin` (one group with the placement, a field
 *   the group gained later); label field `shade`; section field `note` (the series' note, not coupled); the column kind
 *   `today`; a range's `from` and `to` coupled (CAL-26: the younger write wins both, materialize fits the older ranges –
 *   G17-E5), lines of schema 5 with only one of them still read (OLD_SINGLE_GROUP_FIELDS).
 */
export const SYNC_SCHEMA_VERSION = 6;

export type SyncEntity =
  | 'item'
  | 'column'
  | 'timeRange'
  | 'document'
  | 'itemDocument'
  | 'canvas'
  | 'canvasCard'
  | 'asset'
  | 'label'
  | 'recurrence'
  | 'recurrenceDay'
  | 'canvasEdge'
  | 'settings';
/** Arten mit eigenen Datensätzen (anlegen, ändern, löschen); `settings` ist ein einzelner Datensatz nur mit Feldänderungen. */
export type RecordEntity = Exclude<SyncEntity, 'settings'>;

export const SYNC_ENTITIES: readonly SyncEntity[] = ['column', 'timeRange', 'item', 'document', 'itemDocument', 'canvas', 'canvasCard', 'asset', 'label', 'recurrence', 'recurrenceDay', 'canvasEdge', 'settings'];

/** The record kinds (every entity but the settings), in the order of SYNC_ENTITIES – for tables kept per kind. */
export const RECORD_ENTITIES = SYNC_ENTITIES.filter((e): e is RecordEntity => e !== 'settings');

export interface EntityRecordMap {
  item: Item;
  column: Column;
  timeRange: TimeRange;
  document: Document;
  itemDocument: ItemDocument;
  canvas: Canvas;
  canvasCard: CanvasCard;
  asset: Asset;
  label: Label;
  recurrence: Recurrence;
  recurrenceDay: RecurrenceDay;
  canvasEdge: CanvasEdge;
}

/**
 * The list of SyncData (and of an export bundle) that holds each record kind (r13-u5w1): one place for the loops over all lists
 * (diffSyncData, omitFromDiff, diffToOps, the sync base) – a new kind is one line here.
 */
export const SYNC_LIST_OF = {
  column: 'columns',
  timeRange: 'timeRanges',
  item: 'items',
  document: 'documents',
  itemDocument: 'itemDocuments',
  canvas: 'canvases',
  canvasCard: 'canvasCards',
  asset: 'assets',
  label: 'labels',
  recurrence: 'recurrences',
  recurrenceDay: 'recurrenceDays',
  canvasEdge: 'canvasEdges',
} as const satisfies { [E in RecordEntity]: string };

export type SyncListKey = (typeof SYNC_LIST_OF)[RecordEntity];

/** The lists that came after the first sync version: a stored base or bundle from before has them not (read as empty). */
export const LATER_SYNC_LISTS: readonly SyncListKey[] = ['canvases', 'canvasCards', 'assets', 'labels', 'recurrences', 'recurrenceDays', 'canvasEdges'];

interface FieldSpec {
  /** Pflichtfeld: beim Anlegen gesetzt, nie null (= entfernt). */
  required: boolean;
  check: (v: unknown) => boolean;
}

const MAX_ID_LENGTH = 200;
const PIPE = 0x7c;
const TILDE = 0x7e;

/** Id eines Datensatzes: nicht leer, ohne Steuerzeichen und ohne „|“ (Trenner der Verknüpfungs-Id). */
function isEntityId(v: unknown): v is Id {
  if (typeof v !== 'string' || v.length < 1 || v.length > MAX_ID_LENGTH) return false;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || c === PIPE) return false;
  }
  return true;
}

const isStr = (v: unknown) => typeof v === 'string';
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const isBool = (v: unknown) => typeof v === 'boolean';
const oneOf = (values: readonly unknown[]) => (v: unknown) => values.includes(v);
const inRange = (lo: number, hi: number) => (v: unknown) => isNum(v) && (v as number) >= lo && (v as number) <= hi;
/** Compartments of a column (r12s/p13): a valid list whose ids are record ids. */
const isSlotList = (v: unknown) =>
  Array.isArray(v) && slotListErrors(v).length === 0 && v.every((x) => isEntityId((x as { id?: unknown }).id));
const req = (check: (v: unknown) => boolean): FieldSpec => ({ required: true, check });
const opt = (check: (v: unknown) => boolean): FieldSpec => ({ required: false, check });

export const ITEM_FIELDS: Record<Exclude<keyof Item, 'id'>, FieldSpec> = {
  title: req(isStr),
  note: opt(isStr),
  columnId: req(isEntityId),
  week: req((v) => typeof v === 'string' && isIsoWeek(v)),
  date: opt((v) => typeof v === 'string' && isIsoDate(v)),
  timeRangeId: opt(isEntityId),
  start: opt((v) => typeof v === 'string' && isHHMM(v)),
  end: opt((v) => typeof v === 'string' && isHHMM(v)),
  sortKey: req(isStr),
  slotId: opt(isEntityId),
  doneAt: opt(isNum),
  // r13-u5w1: kind (one group with doneAt – never a done appointment), label, series of a week item
  kind: opt(oneOf(ITEM_KINDS)),
  labelId: opt(isEntityId),
  recurrenceId: opt((v) => isSeriesId(v)),
  // r13-g17 (G17-E4): form only – the range (ITEM_DURATION) checks validateItem when the merged record is materialized
  durationMin: opt(isNum),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

const COLUMN_FIELDS: Record<Exclude<keyof Column, 'id'>, FieldSpec> = {
  name: req(isStr),
  colorKey: req(oneOf(CATEGORY_COLOR_KEYS)),
  order: req(isNum),
  slots: opt(isSlotList),
  // r13-u5w1: the kind of the compartments (one group with slots)
  slotMode: opt(oneOf(COLUMN_SLOT_MODES)),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

const TIME_RANGE_FIELDS: Record<Exclude<keyof TimeRange, 'id'>, FieldSpec> = {
  name: req(isStr),
  from: req((v) => typeof v === 'string' && isHHMM(v)),
  to: req((v) => typeof v === 'string' && isHHMM(v)),
  order: req(isNum),
  colorKey: opt(oneOf(CATEGORY_COLOR_KEYS)),
};

export const DOCUMENT_FIELDS: Record<Exclude<keyof Document, 'id'>, FieldSpec> = {
  title: req(isStr),
  markdown: req(isStr),
  // r12c/p15b: optional – a record of a device before the document core has none (it is a document)
  kind: opt(oneOf(DOCUMENT_KINDS)),
  colorKey: opt(oneOf(CATEGORY_COLOR_KEYS)),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

const ITEM_DOCUMENT_FIELDS: Record<keyof ItemDocument, FieldSpec> = {
  itemId: req(isEntityId),
  documentId: req(isEntityId),
  sort: req(isNum),
};

/** Id of a pinboard: a record id without „~“ (the separator of card ids, r12c/p17a). */
function isCanvasId(v: unknown): v is Id {
  return isEntityId(v) && !v.includes(String.fromCharCode(TILDE));
}

/** Id of a series (r13-u5w1): a record id without „~“ (the separator of derived ids `<seriesId>~<key>`, W-E1). */
function isSeriesId(v: unknown): v is Id {
  return isEntityId(v) && !v.includes(String.fromCharCode(TILDE));
}

const isWhole = (v: unknown) => typeof v === 'number' && Number.isInteger(v);

const CANVAS_FIELDS: Record<Exclude<keyof Canvas, 'id'>, FieldSpec> = {
  title: req(isStr),
  order: req(isNum),
  columnId: opt(isEntityId),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

/** Form only; the size limits per kind (CARD_SIZE) check validateCanvasCard when the merged card is materialized. */
const CANVAS_CARD_FIELDS: Record<Exclude<keyof CanvasCard, 'id'>, FieldSpec> = {
  canvasId: req(isCanvasId),
  kind: req(oneOf(CANVAS_CARD_KINDS)),
  refId: req(isEntityId),
  x: req(isWhole),
  y: req(isWhole),
  width: req(isWhole),
  height: opt(isWhole),
  z: req((v) => typeof v === 'string' && v.length > 0),
  collapsed: req(isBool),
  // r13-u5w1 (Z-E9): a note's shape, unused until Z2
  shape: opt(oneOf(CANVAS_CARD_SHAPES)),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

const isCount = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isEdge = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 1;

/** Preview of a medium: its own type, size and measures (r13-s6). */
const isAssetPreview = (v: unknown) => isObject(v) && isStr(v.mime) && isCount(v.bytes) && isEdge(v.width) && isEdge(v.height);
/** Origin of a medium: a known source, the rest optional. */
const isAssetOrigin = (v: unknown) =>
  isObject(v) &&
  (ASSET_SOURCES as readonly unknown[]).includes(v.source) &&
  (v.name === undefined || isStr(v.name)) &&
  (v.originalBytes === undefined || isCount(v.originalBytes)) &&
  (v.originalMime === undefined || isStr(v.originalMime));

/** A media record (r13-s6, ADR 0016): metadata only – the bytes are never a field. */
const ASSET_FIELDS: Record<Exclude<keyof Asset, 'id'>, FieldSpec> = {
  kind: req(oneOf(ASSET_KINDS)),
  mime: req((v) => typeof v === 'string' && v.includes('/')),
  bytes: req(isCount),
  width: opt(isEdge),
  height: opt(isEdge),
  preview: opt(isAssetPreview),
  origin: req(isAssetOrigin),
  alt: opt(isStr),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

// --- Data stage v6 (r13-u5w1): labels, recurrences, day entries, connections. Form only; the rules (validateLabel,
// validateRecurrence, validateRecurrenceDay, validateCanvasEdge) check the merged record when it is materialized.

const isDateStr = (v: unknown) => typeof v === 'string' && isIsoDate(v);
const isTime = (v: unknown) => typeof v === 'string' && isHHMM(v);
const isPositiveInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 1;

/** A label (U5 requirement 1). */
const LABEL_FIELDS: Record<Exclude<keyof Label, 'id'>, FieldSpec> = {
  name: req(isStr),
  icon: req(oneOf(LABEL_ICONS)),
  columnId: opt(isEntityId),
  order: req(isNum),
  // r13-g17 (G17-E1): form only – the range (LABEL_SHADE) checks validateLabel when the merged record is materialized
  shade: opt(isNum),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

/** ISO weekdays of a pattern: a list of whole numbers 1–7 (ascending and distinct: validateRecurrence). */
const isWeekdayList = (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= 7 && v.every((d) => typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= 7);
/** The end before a pause (W-E8). */
const isPause = (v: unknown) => isObject(v) && (v.restUntil === undefined || isDateStr(v.restUntil)) && (v.restCount === undefined || isPositiveInt(v.restCount));
/** The goal of a routine (W-E5). */
const isGoal = (v: unknown) => isObject(v) && isPositiveInt(v.target) && isDateStr(v.since) && (v.by === undefined || isDateStr(v.by)) && isStr(v.atGoal);

/** One section of a series (W1 requirement 1). */
const RECURRENCE_FIELDS: Record<Exclude<keyof Recurrence, 'id'>, FieldSpec> = {
  seriesId: req(isSeriesId),
  title: req(isStr),
  columnId: req(isEntityId),
  slotId: opt(isEntityId),
  kind: opt(oneOf(ITEM_KINDS)),
  labelId: opt(isEntityId),
  counts: opt(isBool),
  unit: req(oneOf(RECURRENCE_UNITS)),
  every: req(isPositiveInt),
  weekdays: opt(isWeekdayList),
  timesPerWeek: opt(isPositiveInt),
  monthBy: opt(isStr),
  from: req(isDateStr),
  until: opt(isDateStr),
  count: opt(isPositiveInt),
  pause: opt(isPause),
  timeRangeId: opt(isEntityId),
  start: opt(isTime),
  end: opt(isTime),
  goal: opt(isGoal),
  // r13-g17 (G17-E3): the series' note – a field of its own, not coupled (a split „Ab hier“ and a note never touch each other)
  note: opt(isStr),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

/** A day entry (W1 requirement 1): its key a date or a week. */
const RECURRENCE_DAY_FIELDS: Record<Exclude<keyof RecurrenceDay, 'id'>, FieldSpec> = {
  seriesId: req(isSeriesId),
  key: req((v) => typeof v === 'string' && (isIsoDate(v) || isIsoWeek(v))),
  doneAt: opt(isNum),
  skipped: opt(isBool),
  movedDate: opt(isDateStr),
  movedStart: opt(isTime),
  movedEnd: opt(isTime),
  movedTimeRangeId: opt(isEntityId),
  updatedAt: req(isNum),
};

/** A connection between two cards of a pinboard (Z0 data part 1). */
const CANVAS_EDGE_FIELDS: Record<Exclude<keyof CanvasEdge, 'id'>, FieldSpec> = {
  canvasId: req(isCanvasId),
  fromCardId: req(isEntityId),
  toCardId: req(isEntityId),
  ends: req(oneOf(CANVAS_EDGE_ENDS)),
  label: opt(isStr),
  colorKey: opt(oneOf(CATEGORY_COLOR_KEYS)),
  createdAt: req(isNum),
  updatedAt: req(isNum),
};

/**
 * Einstellungen, die mit dem Bestand wandern (Planungs-Einstellungen). Alles andere bleibt auf dem Gerät — gleiche Teilung
 * wie DEVICE_LOCAL_SETTINGS im App-Store (Export/Import).
 */
type SyncedSettingsKey =
  | 'timeRangesEnabled'
  | 'snapMinutes'
  | 'defaultDurationMin'
  | 'weekEdgeDirection'
  | 'hideDone'
  | 'stdColumnWidth'
  | 'maxSubColumns';
type DeviceLocalSettingsKey = Exclude<keyof Settings, SyncedSettingsKey>;
export type SyncedSettings = Partial<Pick<Settings, SyncedSettingsKey>>;

export const SETTINGS_FIELDS: Record<SyncedSettingsKey, FieldSpec> = {
  timeRangesEnabled: req(isBool),
  snapMinutes: req(oneOf([5, 10, 15, 30])),
  defaultDurationMin: req(inRange(15, 24 * 60)),
  weekEdgeDirection: req(oneOf(['rightIsNext', 'leftIsNext'])),
  hideDone: req(isBool),
  stdColumnWidth: req(inRange(320, 640)),
  maxSubColumns: req(oneOf([2, 3])),
};

/** Gerätelokale Einstellungen mit Begründung; eine Op, die eines davon trägt, landet in der Quarantäne. */
export const DEVICE_LOCAL_SETTINGS: Record<DeviceLocalSettingsKey, string> = {
  hiddenColumnIds: 'Ausblenden ist je Gerät (Entscheidung 32)',
  showHiddenInCalendar: 'gehört zum Ausblenden je Gerät',
  collapsedColumnIds: 'eingeklappte Abschnitte am Handy-Board',
  trayCollapsed: 'Ablage-Zeile je Bildschirmbreite',
  theme: 'Theme gerätegeweit (§7.5)',
  density: 'Dichte folgt Zeiger und Breite',
  hourHeightPx: 'Stundenhöhe ist der Zoom dieses Bildschirms',
  hud: 'Perf-HUD nur in der Entwicklung',
  seedQuery: 'Testdaten-Parameter nur für die Messung auf diesem Gerät',
};

export const SETTINGS_ID = 'settings';

export const ENTITY_FIELDS: Record<SyncEntity, Readonly<Record<string, FieldSpec>>> = {
  item: ITEM_FIELDS,
  column: COLUMN_FIELDS,
  timeRange: TIME_RANGE_FIELDS,
  document: DOCUMENT_FIELDS,
  itemDocument: ITEM_DOCUMENT_FIELDS,
  canvas: CANVAS_FIELDS,
  canvasCard: CANVAS_CARD_FIELDS,
  asset: ASSET_FIELDS,
  label: LABEL_FIELDS,
  recurrence: RECURRENCE_FIELDS,
  recurrenceDay: RECURRENCE_DAY_FIELDS,
  canvasEdge: CANVAS_EDGE_FIELDS,
  settings: SETTINGS_FIELDS,
};

/**
 * Platzierung eines Elements ist EIN Register: Woche, Tag, Zeitbereich und Uhrzeit hängen über I3–I6 zusammen. Feldweises
 * Last-Writer-Wins könnte sonst den Tag des einen Geräts mit der Woche des anderen mischen. Jede Item-Op, die eines dieser
 * Felder trägt, trägt alle (null = leer) — dann gewinnt je Feld dieselbe Op, und die Platzierung bleibt in sich gültig.
 * r13-g17 (G17-E4): the estimated duration belongs to it – a duration on one device and a clock time on the other end with the
 * younger placement as a whole (never a clock time and a stale duration side by side). An app with schema 5 writes the placement
 * without it (LATER_GROUP_FIELDS): then it reads as empty when older than that placement.
 */
export const PLACEMENT_FIELDS = ['week', 'date', 'timeRangeId', 'start', 'end', 'durationMin'] as const satisfies readonly (keyof Item)[];

/**
 * Coupled fields per entity (r12c/p17a requirement 2, generalizing PLACEMENT_FIELDS): every op that carries one field of a group
 * carries the whole group (null = empty), so each field of the group is won by the same op – a card moved on two devices at once
 * ends at the position of the younger move, never at x of one device and y of the other; likewise width and height.
 * r13-u5w1 (data stage v6): an item's kind and done state (U-E11: checking on one device and „Als Termin“ on the other never make
 * a done appointment – the younger action wins as a whole); a column's compartments and their kind (a project's stages never
 * mix with weekdays); a section's rule – pattern, start, end with the pause, time, „Als Routine zählen“ and goal – as ONE group
 * (G2 no. 2: their checks depend on each other – an end before the start, a time on a pattern without a day, a goal without
 * „zählen“ –, so „Ab hier“ on one device and „Pausieren“ on the other end with the younger rule, never a mix); the template
 * (title, column, compartment, kind, label) field by field; a day entry's check with its skip and its move; a connection's two
 * cards (reversing swaps both, Z0 data part 5).
 * r13-g17 (G17-E5, CAL-26): a range's start and end – a push on one device and a move on the other end with the younger span
 * whole, never the start of one and the end of the other; materialize fits the older ranges around it.
 */
export const COUPLED_FIELDS: Record<SyncEntity, readonly (readonly string[])[]> = {
  item: [PLACEMENT_FIELDS, ['kind', 'doneAt']] satisfies readonly (readonly (keyof Item)[])[],
  column: [['slots', 'slotMode']] satisfies readonly (readonly (keyof Column)[])[],
  timeRange: [['from', 'to']] satisfies readonly (readonly (keyof TimeRange)[])[],
  document: [],
  itemDocument: [],
  canvas: [],
  canvasCard: [
    ['x', 'y'],
    ['width', 'height'],
  ] satisfies readonly (readonly (keyof CanvasCard)[])[],
  asset: [],
  label: [],
  recurrence: [['unit', 'every', 'weekdays', 'timesPerWeek', 'monthBy', 'from', 'until', 'count', 'pause', 'timeRangeId', 'start', 'end', 'counts', 'goal']] satisfies readonly (readonly (keyof Recurrence)[])[],
  recurrenceDay: [
    ['doneAt', 'skipped'],
    ['movedDate', 'movedStart', 'movedEnd', 'movedTimeRangeId'],
  ] satisfies readonly (readonly (keyof RecurrenceDay)[])[],
  canvasEdge: [['fromCardId', 'toCardId']] satisfies readonly (readonly (keyof CanvasEdge)[])[],
  settings: [],
};

/**
 * Fields a group of COUPLED_FIELDS gained after older apps wrote it (R13-U5W1-B5): an app with sync schema 4 checks an item with
 * `doneAt` alone and edits compartments with `slots` alone – those lines stay in every log until it is compacted. checkOp takes a
 * patch that leaves out only such fields; materialize reads a field of a group written before the group's youngest write as
 * empty (as a put does with the fields it does not name), so the younger write wins the whole group in either form.
 */
export const LATER_GROUP_FIELDS: Partial<Record<SyncEntity, readonly string[]>> = {
  // r13-g17: an app with schema 5 moves an item without `durationMin` (G17-E4)
  item: ['kind', 'durationMin'] satisfies readonly (keyof Item)[],
  column: ['slotMode'] satisfies readonly (keyof Column)[],
};

/**
 * Fields of a coupled group that an older sync schema wrote one by one (r13-g17, G17-E5): up to schema 5 a range's `from` or `to`
 * alone (a pushed edge, KD1). Those lines stay in the logs until they are compacted, and ops carry no schema version – so checkOp
 * takes a patch with only some of them from any line (this app always writes both: withCoupledFields), and materialize never
 * reads them as empty, unlike LATER_GROUP_FIELDS: both are required, an empty one would drop the range with its items. They win
 * field by field as under schema 5; an overlap that leaves is fitted in materialize (settleRanges).
 */
export const OLD_SINGLE_GROUP_FIELDS: Partial<Record<SyncEntity, readonly string[]>> = {
  timeRange: ['from', 'to'] satisfies readonly (keyof TimeRange)[],
};

/** The keys plus every field coupled to one of them (COUPLED_FIELDS), in a new list; order: the given keys, then the added ones. */
export function withCoupledFields(entity: SyncEntity, keys: readonly string[]): string[] {
  const out = [...keys];
  for (const group of COUPLED_FIELDS[entity]) {
    if (!group.some((f) => out.includes(f))) continue;
    for (const f of group) if (!out.includes(f)) out.push(f);
  }
  return out;
}

const LINK_SEPARATOR = '|';

/** Id einer Verknüpfung Element ↔ Dokument (ein Datensatz je Paar). */
export function linkId(itemId: Id, documentId: Id): string {
  return `${itemId}${LINK_SEPARATOR}${documentId}`;
}

export function splitLinkId(id: string): [Id, Id] | undefined {
  const parts = id.split(LINK_SEPARATOR);
  return parts.length === 2 && isEntityId(parts[0]) && isEntityId(parts[1]) ? [parts[0], parts[1]] : undefined;
}

/**
 * Id eines Datensatzes dieser Art: Verknüpfungen „Element|Dokument“, Pinnwände ohne „~“, Karten „Pinnwand~Ziel~Id“
 * (r12c/p17a, splitCanvasCardId), alle anderen isEntityId.
 */
export function isRecordId(entity: SyncEntity, id: unknown): id is Id {
  if (entity === 'itemDocument') return typeof id === 'string' && splitLinkId(id) !== undefined;
  if (entity === 'canvas') return isCanvasId(id);
  if (entity === 'canvasCard') {
    if (!isEntityId(id)) return false;
    const parts = splitCanvasCardId(id);
    // r13-s6: an image card's target is a medium (its id the content hash)
    return parts !== undefined && isCanvasId(parts.canvasId) && (parts.target === 'asset' ? isAssetId(parts.refId) : isEntityId(parts.refId));
  }
  // r13-s6: a medium's id is the content hash of its bytes
  if (entity === 'asset') return isAssetId(id);
  // r13-u5w1: a connection lies on a pinboard (`<canvasId>~edge~…`); a day entry is `<seriesId>~<key>`
  if (entity === 'canvasEdge') return isEntityId(id) && isCanvasId(id.split(String.fromCharCode(TILDE))[0]);
  if (entity === 'recurrenceDay') return isEntityId(id) && isSeriesId(id.split(String.fromCharCode(TILDE))[0]);
  return isEntityId(id);
}

/** The record key of a row of a kind: its id, for a link `itemId|documentId` (linkId). */
export function syncRecordIdOf(entity: RecordEntity, row: unknown): Id {
  if (entity === 'itemDocument') {
    const l = row as ItemDocument;
    return linkId(l.itemId, l.documentId);
  }
  return (row as { id: Id }).id;
}

/** Synchronisierter Bestand — das, was ein Abgleich liefert und woraus Ops entstehen. */
export interface SyncData {
  columns: Column[];
  timeRanges: TimeRange[];
  items: Item[];
  documents: Document[];
  itemDocuments: ItemDocument[];
  /** r12c/p17a; a stored sync base from before has none (read as empty – syncStore.parseSyncBase). */
  canvases: Canvas[];
  canvasCards: CanvasCard[];
  /** r13-s6; a stored sync base from before has none (read as empty – syncStore.parseSyncBase). */
  assets: Asset[];
  /** r13-u5w1 (data stage v6); a stored sync base from before has none (read as empty, LATER_SYNC_LISTS). */
  labels: Label[];
  recurrences: Recurrence[];
  recurrenceDays: RecurrenceDay[];
  canvasEdges: CanvasEdge[];
  settings: SyncedSettings;
}

export function emptySyncData(): SyncData {
  return { columns: [], timeRanges: [], items: [], documents: [], itemDocuments: [], canvases: [], canvasCards: [], assets: [], labels: [], recurrences: [], recurrenceDays: [], canvasEdges: [], settings: {} };
}

/** Nur die wandernden Einstellungen (gerätelokale fallen weg). */
export function syncedSettingsOf(settings: Partial<Settings>): SyncedSettings {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(SETTINGS_FIELDS)) {
    const v = (settings as Record<string, unknown>)[key];
    if (v !== undefined) out[key] = v;
  }
  return out as SyncedSettings;
}
