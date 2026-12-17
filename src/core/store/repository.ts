// Repository-Interface (Plan §5.7): komplett async, damit SQLite (nativ) und Dexie (Web) dasselbe Interface tragen.
// Dazu die plattformneutralen Helfer für Settings-Merge und Import-Prüfung, die beide Implementierungen teilen.

import type {
  Asset,
  AssetRef,
  Canvas,
  CanvasCard,
  CanvasEdge,
  Column,
  Document,
  DocumentMeta,
  Id,
  IsoWeek,
  Item,
  ItemDocument,
  Label,
  Patch,
  Recurrence,
  RecurrenceDay,
  Settings,
  TimeRange,
  UndoEntry,
} from '../domain/types';
import { APP_NAME } from '../domain/appName';
import { DEFAULT_DOCUMENT_KIND } from '../domain/documents';
import { columnSlotErrors } from '../domain/slots';
import { DEFAULT_SETTINGS } from '../domain/types';
import {
  validateCanvas,
  validateCanvasCard,
  validateCanvasEdge,
  validateDocument,
  validateItem,
  validateLabel,
  validateRecurrence,
  validateRecurrenceDay,
  validateTimeRangeSet,
} from '../domain/validate';
import { assetErrors } from '../media/assets';
import type { SyncDataDiff } from '../sync/materialize';
import type { HeldRecord } from './heldWrites';
import { type RemoveWrite, type RowWrite, sameValue } from './rowMerge';

/** Key of one link (item, document) to remove. */
export interface DocumentLinkRef {
  itemId: Id;
  documentId: Id;
}

/**
 * Rows to write across tables in ONE transaction (C-E12 (3), r12c/p15b): applyChangeSet removes first – links, items with
 * their links, documents with their links and index rows – then writes documents (with their index rows), items, the item
 * patches (on the stored items; unknown ones skipped) and links. So a set may replace what it removes; a link never points at
 * a document the same set removed unless the set writes it again. Since r12c/p17a pinboards and cards as well: removed first
 * (cards, then pinboards with all their cards), written last (pinboards, then cards). Removing an item or a document does not
 * touch its cards – the store removes them explicitly in the same set (a sync that removes a target leaves a placeholder card).
 * r13-u5w1 (data stage v6): labels, sections of a series, day entries and connections – removed first, written last, each table
 * on its own (no cascade: a section, a day entry and an item of a series are separate rows; removing a card leaves its
 * connections, removing a pinboard takes them along like its cards).
 */
export interface ChangeSet {
  itemPatches?: Patch[];
  items?: Item[];
  deleteItemIds?: Id[];
  documents?: Document[];
  deleteDocumentIds?: Id[];
  documentLinks?: ItemDocument[];
  deleteDocumentLinks?: DocumentLinkRef[];
  canvases?: Canvas[];
  /** Pinboards to remove, each with every card and connection on it. */
  deleteCanvasIds?: Id[];
  canvasCards?: CanvasCard[];
  deleteCanvasCardIds?: Id[];
  /** r13-s6: media records (written last; never their bytes, which live in the platform's store). */
  assets?: Asset[];
  deleteAssetIds?: Id[];
  /** r13-u5w1: the tables of data stage v6. */
  labels?: Label[];
  deleteLabelIds?: Id[];
  recurrences?: Recurrence[];
  deleteRecurrenceIds?: Id[];
  recurrenceDays?: RecurrenceDay[];
  deleteRecurrenceDayIds?: Id[];
  canvasEdges?: CanvasEdge[];
  deleteCanvasEdgeIds?: Id[];
  /**
   * r14-w1 (W1-2, MT-1): memory's rows before the change, per table – a written row with its base here goes field by field onto
   * the stored row (core/store/rowMerge); a row without one is new and put whole (an action's creation, a sync record, an import).
   * Removals stay removals. The native repository ignores it (one tab, memory is the database's state).
   */
  before?: RowBases;
  /**
   * r14-w1 (W1-4): an undo or a redo – a written field (item patches: the fields of `after`) only where the stored value is still
   * the base's (`before`), a new row only where none is stored; what another tab changed since stays.
   */
  guarded?: boolean;
  /**
   * R14-WN1-B2 (guarded): the links an item removed with a base (`before.items`) may take along besides `deleteDocumentLinks` – the
   * store names them (the entry's and this tab's own); an item with another stored link (another tab's since) stays with it.
   */
  ownLinks?: readonly DocumentLinkRef[];
}

/** r14-w1: the tables a set may write field by field, with their rows. */
export interface RowBases {
  items?: readonly Item[];
  canvases?: readonly Canvas[];
  canvasCards?: readonly CanvasCard[];
  canvasEdges?: readonly CanvasEdge[];
  labels?: readonly Label[];
  recurrences?: readonly Recurrence[];
  recurrenceDays?: readonly RecurrenceDay[];
  /** R14-WN1-B1, B3: media records (a description edited, an import's undo) – field by field like every other row. */
  assets?: readonly Asset[];
}

/**
 * r14-w1 (W1-1): what a write of the web repository reports once its transaction is through – the records it touched (in the
 * sync's vocabulary, for the other tabs), `all` after an import or a reset, and `differs`: records whose stored row is not the
 * row the caller wrote (merged with another tab's fields, skipped by an undo's guard, gone) – the writing tab reads them anew.
 */
export interface WriteNote {
  records: readonly HeldRecord[];
  all?: boolean;
  differs?: readonly HeldRecord[];
  /**
   * R14-W1-B4: records an undo or a redo (guarded) left partly as another tab changed them – a field it would have written was
   * changed there since, or the row is gone; the store says so in the undo's toast.
   */
  skipped?: readonly HeldRecord[];
}

/** r14-w1: the stored rows of records (a refresh from another tab): per list the rows found and the ids gone; the settings when asked. */
export interface StoredRecords {
  diff: SyncDataDiff;
  settings?: Settings;
}

/** Does the set write anything? (an empty set without undo entry opens no transaction) */
export function changeSetIsEmpty(cs: ChangeSet): boolean {
  return !(
    cs.itemPatches?.length ||
    cs.items?.length ||
    cs.deleteItemIds?.length ||
    cs.documents?.length ||
    cs.deleteDocumentIds?.length ||
    cs.documentLinks?.length ||
    cs.deleteDocumentLinks?.length ||
    cs.canvases?.length ||
    cs.deleteCanvasIds?.length ||
    cs.canvasCards?.length ||
    cs.deleteCanvasCardIds?.length ||
    cs.assets?.length ||
    cs.deleteAssetIds?.length ||
    cs.labels?.length ||
    cs.deleteLabelIds?.length ||
    cs.recurrences?.length ||
    cs.deleteRecurrenceIds?.length ||
    cs.recurrenceDays?.length ||
    cs.deleteRecurrenceDayIds?.length ||
    cs.canvasEdges?.length ||
    cs.deleteCanvasEdgeIds?.length
  );
}

/** The tables a set touches (raw names, as the Dexie stores and Drizzle tables are called) – the scope of its transaction. */
export function changeSetTables(cs: ChangeSet, withUndo: boolean): string[] {
  const tables = new Set<string>();
  if (cs.itemPatches?.length || cs.items?.length || cs.deleteItemIds?.length) tables.add('items');
  if (cs.deleteItemIds?.length || cs.documentLinks?.length || cs.deleteDocumentLinks?.length || cs.deleteDocumentIds?.length) tables.add('item_documents');
  if (cs.documents?.length || cs.deleteDocumentIds?.length) {
    tables.add('documents');
    tables.add('document_meta');
    // r13-s6: a document's references to media follow its text in the same transaction
    tables.add('asset_refs');
  }
  if (cs.assets?.length || cs.deleteAssetIds?.length) tables.add('assets');
  if (cs.canvases?.length || cs.deleteCanvasIds?.length) tables.add('canvases');
  if (cs.canvasCards?.length || cs.deleteCanvasCardIds?.length || cs.deleteCanvasIds?.length) tables.add('canvas_cards');
  // r13-u5w1: data stage v6
  if (cs.labels?.length || cs.deleteLabelIds?.length) tables.add('labels');
  if (cs.recurrences?.length || cs.deleteRecurrenceIds?.length) tables.add('recurrences');
  if (cs.recurrenceDays?.length || cs.deleteRecurrenceDayIds?.length) tables.add('recurrence_days');
  if (cs.canvasEdges?.length || cs.deleteCanvasEdgeIds?.length || cs.deleteCanvasIds?.length) tables.add('canvas_edges');
  if (withUndo) tables.add('undo_log');
  return [...tables];
}

/** A document as stored: the kind always set (old exports, sync records and rows before v3 carry none). */
export function normalizeDocument(doc: Document): Document {
  return doc.kind === undefined ? { ...doc, kind: DEFAULT_DOCUMENT_KIND } : doc;
}

export interface Repository {
  /**
   * R14-WN1 (W1-4): this repository writes an undo's or a redo's rows guarded (`guarded`, `guard`: a field or a row another tab
   * changed since stays) – the web one. The native one has one window and writes them whole; the store's memory part of an undo
   * follows the repository (guarded only here), so memory and database never part.
   */
  readonly guardsUndo?: boolean;
  loadMeta(): Promise<{ columns: Column[]; timeRanges: TimeRange[]; settings: Settings }>;
  itemsInWeeks(from: IsoWeek, to: IsoWeek): Promise<Item[]>;
  allItems(): Promise<Item[]>;
  /**
   * Patches in EINER Transaktion; mit `undo` landet der Undo-Eintrag in derselben Transaktion im Log (eine Nutzeraktion =
   * ein Schreibzugriff, Plan §10.1 Zeile 6). Gekürzt wird das Log danach über undo.trim. Unbekannte Elemente: übersprungen.
   */
  applyPatches(patches: Patch[], undo?: UndoEntry): Promise<void>;
  /**
   * Writes a change set across tables in ONE transaction (C-E12 (3), r12c/p15b): either every row of it is written or none;
   * with `undo` the entry goes into the log in the same transaction (an action), without it not (applying undo or redo – the
   * undo manager moves the entry itself). applyPatches is the case of item patches only.
   */
  applyChangeSet(changeSet: ChangeSet, undo?: UndoEntry): Promise<void>;
  /** r14-w1: `write` – field by field on the stored rows (W1-2) or guarded (W1-4); without it whole, as before. */
  putItems(items: Item[], write?: RowWrite<Item>): Promise<void>;
  /**
   * WN1 (RV-W1-2): `write.guard` (undo, redo) – an item goes only while its stored fields are its guard row's; else it stays as
   * another tab changed it (`skipped`). The same for deleteColumn and deleteTimeRange with `guard`, and for the removals of a
   * guarded change set with a base in `before`. R14-WN1-B2: with `guard` an item with a stored link not in `write.links` stays too
   * (its links go along with it), as a guarded set's pinboard with a card or a connection the set does not remove and its item with
   * a link it does not remove. The native repository has one window and removes as before.
   */
  deleteItems(ids: Id[], write?: RemoveWrite<Item>): Promise<void>;
  putColumns(columns: Column[], write?: RowWrite<Column>): Promise<void>;
  deleteColumn(id: Id, guard?: Column): Promise<void>;
  putTimeRanges(ranges: TimeRange[], write?: RowWrite<TimeRange>): Promise<void>;
  deleteTimeRange(id: Id, guard?: TimeRange): Promise<void>;
  /** r14-w1: with `write.before` only the keys changed against it, laid on the stored settings (settingsToStore). */
  putSettings(settings: Settings, write?: SettingsWrite): Promise<void>;
  /** Freie Schlüssel in der settings-Tabelle neben 'settings' (z. B. 'seeded'); kein Teil des Exports. */
  readFlag(key: string): Promise<string | undefined>;
  writeFlag(key: string, value: string): Promise<void>;
  documents: {
    get(id: Id): Promise<Document | undefined>;
    put(doc: Document): Promise<void>;
    forItem(itemId: Id): Promise<Document[]>;
    /** Verknüpfungen mehrerer Elemente (Schnappschuss fürs Undo einer Löschung). */
    linksFor(itemIds: Id[]): Promise<ItemDocument[]>;
    link(link: ItemDocument): Promise<void>;
    unlink(itemId: Id, documentId: Id): Promise<void>;
    /** Dokument samt allen Verknüpfungen in EINER Transaktion entfernen (Abgleich, Plan §8.2); unbekannt = nichts. */
    delete(id: Id): Promise<void>;
    /**
     * The library index (r12c/p15b requirement 2): one row per document from document_meta – never the text. A missing or
     * stale index (a native database right after its migration) is rebuilt first, the one time every text is read.
     */
    list(): Promise<DocumentMeta[]>;
    /** The index row of one document (revision check of a text save without reading the text). */
    meta(id: Id): Promise<DocumentMeta | undefined>;
    /**
     * Plain text of the documents in id order, a page at a time (the plain-text index is built in portions, r12c/p15b
     * requirement 3): the documents after `after`, at most `limit` (default 100).
     */
    plainTexts(page?: { after?: Id; limit?: number }): Promise<{ id: Id; text: string }[]>;
    /** Links of one document (which items it hangs on). */
    itemsFor(documentId: Id): Promise<ItemDocument[]>;
    /** Every link (the store's index of links, loaded at the start). */
    linksAll(): Promise<ItemDocument[]>;
  };
  /** Pinboards and their cards (r12c/p17a); written only through applyChangeSet. */
  canvas: {
    /** Every pinboard, by `order` (then id). */
    list(): Promise<Canvas[]>;
    /** Every card of every pinboard (the store holds them all: at most a few thousand small rows). */
    cards(): Promise<CanvasCard[]>;
  };
  /** Media records and their references (r13-s6, ADR 0016); written only through applyChangeSet, never their bytes. */
  assets: {
    get(id: Id): Promise<Asset | undefined>;
    list(): Promise<Asset[]>;
    /** Every reference (derived from the owners: a document's links). */
    refs(): Promise<AssetRef[]>;
  };
  /**
   * The tables of data stage v6 (r13-u5w1), each read whole (small rows; the store keeps them in memory from their packages on);
   * written only through applyChangeSet.
   */
  labels: {
    /** Every label, by `order` (then id). */
    list(): Promise<Label[]>;
  };
  recurrences: {
    /** Every section of every series, by id. */
    list(): Promise<Recurrence[]>;
    /** Every day entry, by id. */
    days(): Promise<RecurrenceDay[]>;
  };
  canvasEdges: {
    /** Every connection of every pinboard, by id. */
    list(): Promise<CanvasEdge[]>;
  };
  /**
   * r14-w1 (W1-1): the stored rows of `records` in one read (a tab refreshes what another tab wrote). Only the web repository has
   * it – the app has one window.
   */
  readRecords?(records: readonly HeldRecord[]): Promise<StoredRecords>;
  /**
   * R14-W1-B7: the standard columns – and the time ranges, when none is stored – only while the database holds no column, read and
   * written in ONE transaction: two tabs starting on an empty database at once never both write them (IndexedDB runs the two
   * transactions one after the other). False: a column was there already, nothing written. Only the web repository has it – the
   * app has one window and writes them as before.
   */
  seedColumns?(columns: Column[], ranges: TimeRange[]): Promise<boolean>;
  /**
   * The undo log. r14-w1 (W1-4): in the web every row carries its tab (createRepository's option `tab`) – a tab reads, takes,
   * replaces and trims only its own rows; rows without a tab (from before W1) go to the tab that reads the log first, rows of a
   * closed tab on a second look (claimClosed, WN1). The native repository has one window and one log.
   */
  undo: {
    push(entry: UndoEntry): Promise<void>;
    pop(): Promise<UndoEntry | undefined>;
    /** r14-gl9: the newest row takes `entry` in its place when it has its id (its position stays); else nothing changes. */
    replaceTop(entry: UndoEntry): Promise<void>;
    all(): Promise<UndoEntry[]>;
    trim(max: number): Promise<void>;
    /**
     * WN1 (RV-W1-4): takes the rows of the tabs whose lock was free when this tab last read the log (all) and is free still – a tab
     * starting at the same moment holds its lock by now and keeps its rows. True when rows were taken (the store reads the log
     * anew). Only the web repository has it; without Web Locks it takes nothing.
     */
    claimClosed?(): Promise<boolean>;
  };
  exportJson(): Promise<string>;
  /** Prüft das Bundle vollständig (parseExportBundle), bevor irgendetwas gelöscht wird; ersetzt dann alles in EINER Transaktion. */
  importJson(json: string): Promise<void>;
  reset(): Promise<void>;
  /** Anzahl Items — für den Seed-Check und das HUD. */
  countItems(): Promise<number>;
}

export interface ExportBundle {
  version: 1;
  exportedAt: number;
  columns: Column[];
  timeRanges: TimeRange[];
  settings: Settings;
  items: Item[];
  documents: Document[];
  itemDocuments: ItemDocument[];
  /** r12c/p17a; an export from before has none (read as empty). */
  canvases: Canvas[];
  canvasCards: CanvasCard[];
  /** r13-s6: media records without bytes; an export from before has none (read as empty). */
  assets: Asset[];
  /** r13-u5w1 (data stage v6): an export from before has none (read as empty). */
  labels: Label[];
  recurrences: Recurrence[];
  recurrenceDays: RecurrenceDay[];
  canvasEdges: CanvasEdge[];
}

export const UNDO_MAX = 50;

/** Schlüssel der settings-Tabelle, unter dem der eigentliche Settings-Datensatz liegt. */
export const SETTINGS_KEY = 'settings';
/** Marker „erster Start ist erledigt“ — nur beim allerersten Start lädt die Entwicklung den Seed (Plan §9). */
export const SEEDED_FLAG = 'seeded';
/**
 * Format of the stored previews in `document_meta` (r12fs/fs10, W30): both adapters rebuild the index once when it is not
 * META_FORMAT and set it in the same transaction – no schema step, no upgrade, no backup.
 */
export const META_FORMAT_FLAG = 'docs.metaFormat';

/**
 * Gespeicherte Settings (JSON-Text oder bereits geparst) mit den Defaults mischen: nur bekannte Schlüssel werden
 * übernommen, defekter Text liefert die Defaults — ein korrupter Datensatz darf den Start nie blockieren.
 */
export function mergeSettings(raw: unknown): Settings {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
  }
  const settings: Settings = { ...DEFAULT_SETTINGS };
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return settings;
  const source = parsed as Record<string, unknown>;
  const target = settings as unknown as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (key in source && source[key] !== undefined) target[key] = source[key];
  }
  return settings;
}

/** r14-w1: how putSettings writes – `before`: memory's settings before the change; `guarded`: an undo or redo (W1-4). */
export interface SettingsWrite {
  before?: Partial<Settings>;
  guarded?: boolean;
}

/**
 * r14-w1 (W1-2): the settings row to store – the keys `next` changes against `before`, laid on the stored object (`raw`: its JSON
 * text or object; keys of a later version stay); guarded (W1-4) only keys whose stored value (defaults filled in) is still
 * `before`'s. undefined: nothing to write.
 */
export function settingsToStore(raw: unknown, before: Partial<Settings>, next: Partial<Settings>, guarded = false): Record<string, unknown> | undefined {
  let stored: unknown = raw;
  if (typeof raw === 'string') {
    try {
      stored = JSON.parse(raw);
    } catch {
      stored = undefined;
    }
  }
  const effective = mergeSettings(raw) as unknown as Record<string, unknown>;
  // the whole row as before W1 (every known key, defaults filled in) and the keys a later version stored
  const out: Record<string, unknown> = { ...effective, ...(stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {}) };
  const was = before as Record<string, unknown>;
  const now = next as Record<string, unknown>;
  let changed = false;
  for (const k of Object.keys(now)) {
    if (sameValue(was[k], now[k])) continue;
    if (guarded && !sameValue(effective[k], was[k])) continue;
    if (sameValue(effective[k], now[k])) continue;
    if (now[k] === undefined) delete out[k];
    else out[k] = now[k];
    changed = true;
  }
  return changed ? out : undefined;
}

/** Wirft mit deutscher Meldung, wenn das Bundle nicht importierbar ist; liefert sonst ein normalisiertes Bundle. */
export function parseExportBundle(json: string): ExportBundle {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('Datei ist kein gültiges JSON');
  }
  return checkExportBundle(parsed);
}

/** The checks of parseExportBundle on a parsed object (r13-s5: a package assembles it from daten.json and the .md files). */
export function checkExportBundle(parsed: unknown): ExportBundle {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`Datei enthält kein ${APP_NAME}-Export-Objekt`);
  const b = parsed as Record<string, unknown>;
  if (b.version !== 1) throw new Error(`Unbekannte Export-Version: ${String(b.version)}`);
  for (const key of ['columns', 'timeRanges', 'items', 'documents', 'itemDocuments'] as const) {
    if (!Array.isArray(b[key])) throw new Error(`Feld „${key}“ fehlt oder ist keine Liste`);
  }
  const columns = b.columns as Column[];
  const timeRanges = b.timeRanges as TimeRange[];
  const items = b.items as Item[];
  // r12c/p15b: an export from before the document core has no kind – it is a document; kind and colour must be known values,
  // the size is not checked (a text from before the limit stays whole)
  const documents = (b.documents as Document[]).map((d) => {
    if (!d || typeof d.id !== 'string' || typeof d.markdown !== 'string') throw new Error('Dokument ohne Id oder Text');
    const errors = validateDocument(d, { size: false });
    if (errors.length) throw new Error(`Dokument „${d.title || d.id}“: ${errors.map((e) => e.message).join(', ')}`);
    return normalizeDocument({ ...d, title: typeof d.title === 'string' ? d.title : '' });
  });
  for (const c of columns) {
    if (!c || typeof c.id !== 'string' || typeof c.name !== 'string') throw new Error('Spalte ohne Id oder Name');
    // r12s/p13: compartments are optional (an older export has none); a present list must be valid – since r13-u5w1 together
    // with their kind (U5 requirement 4)
    const slotErrors = columnSlotErrors(c);
    if (slotErrors.length) throw new Error(`Spalte „${c.name}“: ${slotErrors.join(', ')}`);
  }
  for (const t of timeRanges) {
    if (!t || typeof t.id !== 'string' || typeof t.from !== 'string' || typeof t.to !== 'string') throw new Error('Zeitbereich ohne Id oder Von/Bis');
  }
  // I7: Von < Bis und paarweise überschneidungsfrei — ein überlappender Bestand würde Kalender-Abschnitte doppelt belegen.
  const rangeErrors = validateTimeRangeSet(timeRanges);
  if (rangeErrors.length) throw new Error(rangeErrors.map((e) => e.message).join(', '));
  // I8 (Dubletten) absichtlich nicht geprüft: Bestandsdaten dürfen beim Import nicht an der Sortierung scheitern.
  const ctx = { columns, timeRanges };
  for (const it of items) {
    if (!it || typeof it.id !== 'string' || typeof it.title !== 'string' || typeof it.sortKey !== 'string') throw new Error('Element ohne Id, Titel oder sortKey');
    const errors = validateItem(it, ctx);
    if (errors.length) throw new Error(`Element „${it.title}“: ${errors.map((e) => e.message).join(', ')}`);
  }
  // r12c/p17a: pinboards and cards are optional lists (an export from before has none = empty); a card must lie on a pinboard of
  // the bundle and carry its deterministic id; a missing target is no error (the card shows a placeholder, never removed silently)
  const canvases = optionalList(b.canvases, 'canvases') as Canvas[];
  const canvasCards = optionalList(b.canvasCards, 'canvasCards') as CanvasCard[];
  for (const c of canvases) {
    if (!c || typeof c.id !== 'string') throw new Error('Pinnwand ohne Id');
    const errors = validateCanvas(c);
    if (errors.length) throw new Error(`Pinnwand „${c.id}“: ${errors.map((e) => e.message).join(', ')}`);
  }
  const canvasIds = new Set(canvases.map((c) => c.id));
  for (const card of canvasCards) {
    if (!card || typeof card.id !== 'string' || typeof card.refId !== 'string' || typeof card.z !== 'string') throw new Error('Karte ohne Id, Ziel oder z');
    const errors = validateCanvasCard({ ...card, collapsed: card.collapsed === true }, { canvasIds });
    if (errors.length) throw new Error(`Karte „${card.id}“: ${errors.map((e) => e.message).join(', ')}`);
  }
  // r13-s6: media records are an optional list; a record must be one (a content hash as id, a type, sizes) – never bytes
  const assets = optionalList(b.assets, 'assets') as Asset[];
  for (const a of assets) {
    const errors = a && typeof a === 'object' ? assetErrors(a) : ['kein Objekt'];
    if (errors.length) throw new Error(`Medium „${String((a as Partial<Asset> | null)?.id)}“: ${errors.join(', ')}`);
  }
  // r13-u5w1 (data stage v6): optional lists (an export from before has none = empty). Labels and day entries by themselves;
  // a section of a series needs its column and time range (W1 requirement 2) – overlapping sections are valid here (two devices
  // that split at once leave them; the later start governs, R13-U5W1-B2); a connection lies on a pinboard of the bundle with
  // both cards there – a missing card is no error (not drawn, never removed silently).
  const labels = optionalList(b.labels, 'labels') as Label[];
  for (const l of labels) {
    if (!l || typeof l.id !== 'string') throw new Error('Kategorie ohne Id');
    const errors = validateLabel(l);
    if (errors.length) throw new Error(`Kategorie „${String(l.name ?? l.id)}“: ${errors.map((e) => e.message).join(', ')}`);
  }
  const recurrences = optionalList(b.recurrences, 'recurrences') as Recurrence[];
  for (const r of recurrences) {
    if (!r || typeof r.id !== 'string') throw new Error('Wiederholung ohne Id');
    const errors = validateRecurrence(r, ctx);
    if (errors.length) throw new Error(`Wiederholung „${String(r.title ?? r.id)}“: ${errors.map((e) => e.message).join(', ')}`);
  }
  const recurrenceDays = optionalList(b.recurrenceDays, 'recurrenceDays') as RecurrenceDay[];
  for (const d of recurrenceDays) {
    if (!d || typeof d.id !== 'string') throw new Error('Tageseintrag ohne Id');
    const errors = validateRecurrenceDay(d);
    if (errors.length) throw new Error(`Tageseintrag „${d.id}“: ${errors.map((e) => e.message).join(', ')}`);
  }
  const canvasEdges = optionalList(b.canvasEdges, 'canvasEdges') as CanvasEdge[];
  const cardCanvas = new Map(canvasCards.map((c) => [c.id, c.canvasId] as const));
  for (const e of canvasEdges) {
    if (!e || typeof e.id !== 'string') throw new Error('Verbindung ohne Id');
    const errors = validateCanvasEdge(e, { canvasIds, cardCanvas }).filter((x) => x.code !== 'EDGE_CARD_MISSING');
    if (errors.length) throw new Error(`Verbindung „${e.id}“: ${errors.map((x) => x.message).join(', ')}`);
  }
  return {
    version: 1,
    exportedAt: typeof b.exportedAt === 'number' ? b.exportedAt : 0,
    columns,
    timeRanges,
    settings: mergeSettings(b.settings),
    items,
    documents,
    itemDocuments: b.itemDocuments as ItemDocument[],
    canvases,
    canvasCards: canvasCards.map((card) => ({ ...card, collapsed: card.collapsed === true })),
    assets,
    labels,
    recurrences,
    recurrenceDays,
    canvasEdges,
  };
}

/** A list of the bundle that older exports do not have: missing = empty, present = must be a list. */
function optionalList(v: unknown, key: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error(`Feld „${key}“ ist keine Liste`);
  return v;
}
