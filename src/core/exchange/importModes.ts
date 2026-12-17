// The kinds of an import (r13-s5 requirement 3) as pure functions of this device's data set and the file's: the data set after
// the import, and what happened. „Zusammenführen“ (default): by id, the younger `updatedAt` wins, a differing document text stays
// as a conflict copy (importMerge.ts, r13-s1b). „Ersetzen“: the file's data set; the settings that travel come from the file, the
// device-local ones stay. „Als Kopie“: every record gets a new id (a template from another person) – a column with the same
// name and a time range with the same from–to are this device's, the default pinboard „Allgemein“ stays one; then merged. A
// Markdown folder adds its documents. Plus the German texts of the summary before and the toast after. Deterministic: ids and
// times come from the caller.
// Los S, final round: „Zusammenführen“ and „Als Kopie“ stop with a German message when the columns would exceed MAX_COLUMNS
// (R13-S1B-B2); a setting of the file whose value fails the sync schema's check is left out and named (R13-S5-B4); an empty
// recovery column nobody changed does not come in with the file (R13-S1B-H1 b). r13-sr1: „Zusammenführen“ leaves out the file's
// unchanged default columns and time ranges that have a counterpart here (defaultLists.ts withoutUnchangedDefaults, rule 'import').
// r14-wn2 (R14-WSCH-B3): nothing is left out silently – a time range of the file that does not fit next to the ones here gives its
// items to the range it overlaps (importMerge.ts), and the plan says before the import what does not fit and where it goes
// (`ImportFit`, `importFitNotes`); the toast after it counts the items placed in another range.

import { DEFAULT_CANVAS_ID, canvasCardId, canvasEdgeId } from '../canvas/cardRules';
import { isIdleRecoveryColumn, MAX_COLUMNS } from '../domain/columns';
import { plural } from '../domain/plural';
import type { Canvas, CanvasCard, CanvasEdge, Column, Document, Id, Item, ItemDocument, Label, Millis, Recurrence, RecurrenceDay, Settings, TimeRange } from '../domain/types';
import { derivedKey, SERIES_SEPARATOR } from '../recurrence/ids';
import { type ConflictCopyLabel, type ImportMergeStats, mergeImportBundle } from '../store/importMerge';
import type { ExportBundle } from '../store/repository';
import { canonicalJson } from '../sync/canonical';
import { SETTINGS_FIELDS, syncedSettingsOf } from '../sync/schema';
import { withoutUnchangedDefaults } from './defaultLists';
import type { ImportSource } from './importPackage';
import { MARKDOWN_FOLDER_LIMITS, type MarkdownFolderPlan } from './markdownFolder';
import { importRejectionNote } from '../domain/markdownImport';
import { folderImageRefs } from '../media/folderImages';

/** r13-s6: the image files of a folder its notes point at (each once), in path order – the ones the import makes media. */
export function folderImagesInUse(plan: Pick<MarkdownFolderPlan, 'documents' | 'documentPaths' | 'imageFiles'>): string[] {
  const paths = plan.imageFiles.map((f) => f.path);
  const used = new Set<string>();
  plan.documents.forEach((d, i) => {
    for (const ref of folderImageRefs(d.markdown, plan.documentPaths[i] ?? '', paths)) used.add(ref.path);
  });
  return [...used].sort();
}

/** The notes about a folder's pictures: taken over, SVG kept as the reference (refused by the processing), not pointed at. */
function folderImageNotes(plan: MarkdownFolderPlan): string[] {
  const used = folderImagesInUse(plan);
  const svg = used.filter((p) => /\.svg$/i.test(p)).length;
  const taken = used.length - svg;
  const notes: string[] = [];
  if (taken) notes.push(taken === 1 ? '1 Bild wird übernommen' : `${taken} Bilder werden übernommen`);
  if (svg) notes.push(`${svg === 1 ? '1 SVG-Bild bleibt' : `${svg} SVG-Bilder bleiben`} als Verweis (SVG wird noch nicht unterstützt)`);
  const unused = plan.images - used.length;
  if (unused) notes.push(`${plural(unused, 'Bild', 'Bilder')} ohne Verweis aus einer Notiz ausgelassen`);
  return notes;
}

export type ImportMode = 'merge' | 'replace' | 'copy';

export interface ImportStats extends ImportMergeStats {
  /** Records of this device the import removed („Ersetzen“). */
  removed: number;
  /** r14-wn2: items of the file that come in, but in another time range than in the file (absent: none). */
  moved?: number;
}

type RangeFace = Pick<TimeRange, 'name' | 'from' | 'to'>;

/** r14-wn2: a time range of the file that does not fit next to the ones here – what lies in it goes to `to`. */
export interface RangeMove {
  from: RangeFace;
  /** The range here that takes its items; absent: none at that time of day – they keep their day without a range. */
  to?: RangeFace;
  /** Items of the file that come in and lie in `to` now. */
  items: number;
}

/** r14-wn2 (Auftrag runde14-1.1-web-nacharbeit WN2 requirement 1): what of the file does not fit here, and where it goes. */
export interface ImportFit {
  moves: RangeMove[];
  /** Titles of the file's items that are invalid here and stay out (in the file's order). */
  leftOutItems: string[];
  /** Other records of the file that stay out: links, pinboard cards, sections, connections without their counterpart here. */
  leftOutOther: number;
}

const NO_FIT: ImportFit = { moves: [], leftOutItems: [], leftOutOther: 0 };

const face = (t: TimeRange): RangeFace => ({ name: t.name, from: t.from, to: t.to });
const sameFace = (a: RangeFace, b: RangeFace | undefined) => !!b && a.name === b.name && a.from === b.from && a.to === b.to;

/**
 * What of `file` (the records as the merge sees them, before its default lists are left out) does not fit next to `local`, read
 * from the result: every item of the file the import takes (new here, or younger than this device's) that lies in another time
 * range in `result` than in the file – grouped by the file's range, a range with the same name and from–to here does not count
 * (it is the same range) – and every such item missing from `result`. `skipped`: the merge's count of records left out.
 */
export function importFitOf(local: ExportBundle, file: ExportBundle, result: ExportBundle, skipped: number): ImportFit {
  const mine = new Map(local.items.map((i) => [i.id, i] as const));
  const got = new Map(result.items.map((i) => [i.id, i] as const));
  const fileRanges = new Map(file.timeRanges.map((t) => [t.id, t] as const));
  const hereRanges = new Map([...local.timeRanges, ...result.timeRanges].map((t) => [t.id, t] as const));
  const moves = new Map<Id, RangeMove>();
  const leftOutItems: string[] = [];
  for (const it of file.items) {
    const own = mine.get(it.id);
    if (own && !(it.updatedAt > own.updatedAt)) continue; // this device's version stays – nothing of the file to place
    const now = got.get(it.id);
    if (!now || now.updatedAt !== it.updatedAt) {
      leftOutItems.push(it.title);
      continue;
    }
    if (it.timeRangeId === undefined || it.timeRangeId === now.timeRangeId) continue;
    const from = fileRanges.get(it.timeRangeId);
    const to = now.timeRangeId === undefined ? undefined : hereRanges.get(now.timeRangeId);
    if (!from || sameFace(face(from), to)) continue;
    const move = moves.get(it.timeRangeId) ?? { from: face(from), ...(to ? { to: face(to) } : {}), items: 0 };
    move.items++;
    moves.set(it.timeRangeId, move);
  }
  return { moves: [...moves.values()].sort((a, b) => (a.from.from < b.from.from ? -1 : a.from.from > b.from.from ? 1 : 0)), leftOutItems, leftOutOther: Math.max(0, skipped - leftOutItems.length) };
}

/**
 * „Als Kopie“ maps a time range of the file onto the one here with the same from–to (copyBundle); one with another name is a move
 * the person should see before (r14-wn2) – with the count of the file's items in it.
 */
function copyRangeMoves(incoming: ExportBundle, local: ExportBundle): RangeMove[] {
  const moves: RangeMove[] = [];
  for (const t of incoming.timeRanges) {
    const here = local.timeRanges.find((x) => x.from === t.from && x.to === t.to);
    if (!here || here.name === t.name) continue;
    const items = incoming.items.filter((i) => i.timeRangeId === t.id).length;
    if (items > 0) moves.push({ from: face(t), to: face(here), items });
  }
  return moves;
}

const span = (t: RangeFace) => `${t.from}–${t.to}`;

/** The titles named in a note: the first three, then „…“. */
function titles(list: readonly string[]): string {
  const shown = list.slice(0, 3).map((t) => `„${t}“`);
  return list.length > 3 ? `${shown.join(', ')} …` : shown.join(', ');
}

/** r14-wn2: the lines of the summary before the import – what does not fit and where it goes (empty: everything fits). */
export function importFitNotes(fit: ImportFit): string[] {
  const notes = fit.moves.map((m) =>
    m.to
      ? `Zeitbereich „${m.from.name}“ ${span(m.from)} überschneidet sich mit „${m.to.name}“ ${span(m.to)}: ${plural(m.items, 'Element kommt', 'Elemente kommen')} in „${m.to.name}“`
      : `Zeitbereich „${m.from.name}“ ${span(m.from)} passt nicht: ${plural(m.items, 'Element bleibt', 'Elemente bleiben')} an ${m.items === 1 ? 'seinem' : 'ihrem'} Tag ohne Zeitbereich`,
  );
  if (fit.leftOutItems.length) notes.push(`${plural(fit.leftOutItems.length, 'Element ist', 'Elemente sind')} hier ungültig und ${fit.leftOutItems.length === 1 ? 'bleibt' : 'bleiben'} weg: ${titles(fit.leftOutItems)}`);
  if (fit.leftOutOther) notes.push(`${plural(fit.leftOutOther, 'weiterer Eintrag', 'weitere Einträge')} ohne Gegenstück hier (Verknüpfung, Pinnwand-Karte, Abschnitt) ${fit.leftOutOther === 1 ? 'bleibt' : 'bleiben'} weg`);
  return notes;
}

export interface ImportDeps {
  newId: () => Id;
  /** Label of a conflict copy (local time, read by the store). */
  label: ConflictCopyLabel;
  /** Time of documents created from Markdown files. */
  now: Millis;
}

const LISTS = ['columns', 'timeRanges', 'items', 'documents', 'itemDocuments', 'canvases', 'canvasCards', 'assets', 'labels', 'recurrences', 'recurrenceDays', 'canvasEdges'] as const;

function keyOf(list: (typeof LISTS)[number], record: unknown): string {
  if (list === 'itemDocuments') {
    const l = record as ItemDocument;
    return `${l.itemId}|${l.documentId}`;
  }
  return (record as { id: Id }).id;
}

/** Added, changed and removed records between two data sets (the count of „Ersetzen“). */
export function replaceStats(local: ExportBundle, next: ExportBundle): ImportStats {
  const stats: ImportStats = { added: 0, updated: 0, copies: 0, skipped: 0, removed: 0 };
  for (const list of LISTS) {
    const before = new Map(((local[list] ?? []) as unknown[]).map((r) => [keyOf(list, r), canonicalJson(r)] as const));
    const after = new Set<string>();
    for (const r of (next[list] ?? []) as unknown[]) {
      const key = keyOf(list, r);
      after.add(key);
      const old = before.get(key);
      if (old === undefined) stats.added++;
      else if (old !== canonicalJson(r)) stats.updated++;
    }
    for (const key of before.keys()) if (!after.has(key)) stats.removed++;
  }
  return stats;
}

/**
 * „Als Kopie“: the file's records with new ids, ready to merge. A column of the same name (case and blanks ignored) and a time
 * range with the same from–to map onto this device's (they are not copied); compartments of a mapped column by their label.
 */
export function copyBundle(incoming: ExportBundle, local: ExportBundle, newId: () => Id): ExportBundle {
  const name = (s: string) => s.trim().toLowerCase();
  const localColumns = new Map(local.columns.map((c) => [name(c.name), c] as const));
  const columnIds = new Map<Id, Id>();
  const mappedColumn = new Map<Id, Column>();
  const columns: Column[] = [];
  let order = local.columns.reduce((m, c) => Math.max(m, c.order + 1), 0);
  for (const c of incoming.columns) {
    const mine = localColumns.get(name(c.name));
    if (mine) {
      columnIds.set(c.id, mine.id);
      mappedColumn.set(c.id, mine);
      continue;
    }
    const id = newId();
    columnIds.set(c.id, id);
    columns.push({ ...c, id, order: order++ });
  }
  const localRanges = new Map(local.timeRanges.map((t) => [`${t.from}-${t.to}`, t.id] as const));
  const rangeIds = new Map<Id, Id>();
  const timeRanges: TimeRange[] = [];
  let rangeOrder = local.timeRanges.reduce((m, t) => Math.max(m, t.order + 1), 0);
  for (const t of incoming.timeRanges) {
    const mine = localRanges.get(`${t.from}-${t.to}`);
    if (mine) {
      rangeIds.set(t.id, mine);
      continue;
    }
    const id = newId();
    rangeIds.set(t.id, id);
    timeRanges.push({ ...t, id, order: rangeOrder++ });
  }
  // r13-u5w1: labels map onto this device's of the same name in the mapped column (like columns), the others get new ids
  const labelIds = new Map<Id, Id>();
  const labels: Label[] = [];
  for (const l of incoming.labels ?? []) {
    const columnId = l.columnId === undefined ? undefined : (columnIds.get(l.columnId) ?? l.columnId);
    const mine = (local.labels ?? []).find((x) => x.columnId === columnId && name(x.name) === name(l.name));
    if (mine) {
      labelIds.set(l.id, mine.id);
      continue;
    }
    const id = newId();
    labelIds.set(l.id, id);
    const copy: Label = { ...l, id };
    if (columnId === undefined) delete copy.columnId;
    else copy.columnId = columnId;
    labels.push(copy);
  }
  // r13-u5w1 (W1 requirement 6): every series gets a new id, and every id derived from it (`<seriesId>~<key>`: sections, week
  // items, day entries) is rewritten alike – the copy is a series of its own with the same weeks and days
  const seriesIds = new Map<Id, Id>();
  for (const r of incoming.recurrences ?? []) if (!seriesIds.has(r.seriesId)) seriesIds.set(r.seriesId, newId());
  for (const it of incoming.items) if (it.recurrenceId !== undefined && !seriesIds.has(it.recurrenceId)) seriesIds.set(it.recurrenceId, newId());
  for (const d of incoming.recurrenceDays ?? []) if (!seriesIds.has(d.seriesId)) seriesIds.set(d.seriesId, newId());
  const derived = (id: Id, seriesId: Id | undefined): Id | undefined => {
    if (seriesId === undefined) return undefined;
    const to = seriesIds.get(seriesId);
    if (to === undefined) return undefined;
    if (id === seriesId) return to;
    const key = derivedKey(id, seriesId);
    return key === undefined ? undefined : `${to}${SERIES_SEPARATOR}${key}`;
  };
  /** A compartment of a column mapped onto this device's: the one with the same label there, else none. */
  const mappedSlot = (columnId: Id, slotId: Id | undefined): Id | undefined | null => {
    const target = mappedColumn.get(columnId);
    if (slotId === undefined || !target) return null; // null = keep as it is
    const label = incoming.columns.find((c) => c.id === columnId)?.slots?.find((s) => s.id === slotId)?.label;
    return label === undefined ? undefined : target.slots?.find((s) => name(s.label) === name(label))?.id;
  };
  const itemIds = new Map<Id, Id>();
  const items: Item[] = incoming.items.map((it) => {
    const id = derived(it.id, it.recurrenceId) ?? newId();
    itemIds.set(it.id, id);
    const copy: Item = { ...it, id, columnId: columnIds.get(it.columnId) ?? it.columnId };
    if (it.recurrenceId !== undefined) copy.recurrenceId = seriesIds.get(it.recurrenceId) ?? it.recurrenceId;
    if (it.labelId !== undefined) {
      const label = labelIds.get(it.labelId);
      if (label) copy.labelId = label;
      else delete copy.labelId;
    }
    if (it.timeRangeId !== undefined) {
      const range = rangeIds.get(it.timeRangeId);
      if (range) copy.timeRangeId = range;
      else delete copy.timeRangeId;
    }
    // a compartment of a column mapped onto this device's: the one with the same label there, else none
    const target = mappedColumn.get(it.columnId);
    if (it.slotId !== undefined && target) {
      const label = incoming.columns.find((c) => c.id === it.columnId)?.slots?.find((s) => s.id === it.slotId)?.label;
      const mine = label === undefined ? undefined : target.slots?.find((s) => name(s.label) === name(label));
      if (mine) copy.slotId = mine.id;
      else delete copy.slotId;
    }
    return copy;
  });
  const recurrences: Recurrence[] = (incoming.recurrences ?? []).map((r) => {
    const copy: Recurrence = { ...r, id: derived(r.id, r.seriesId) ?? newId(), seriesId: seriesIds.get(r.seriesId) ?? r.seriesId, columnId: columnIds.get(r.columnId) ?? r.columnId };
    const slot = mappedSlot(r.columnId, r.slotId);
    if (slot === undefined) delete copy.slotId;
    else if (slot !== null) copy.slotId = slot;
    if (r.timeRangeId !== undefined) {
      const range = rangeIds.get(r.timeRangeId);
      if (range) copy.timeRangeId = range;
      else delete copy.timeRangeId;
    }
    if (r.labelId !== undefined) {
      const label = labelIds.get(r.labelId);
      if (label) copy.labelId = label;
      else delete copy.labelId;
    }
    return copy;
  });
  const recurrenceDays: RecurrenceDay[] = (incoming.recurrenceDays ?? []).map((d) => {
    const copy: RecurrenceDay = { ...d, id: derived(d.id, d.seriesId) ?? newId(), seriesId: seriesIds.get(d.seriesId) ?? d.seriesId };
    if (d.movedTimeRangeId !== undefined) {
      const range = rangeIds.get(d.movedTimeRangeId);
      if (range) copy.movedTimeRangeId = range;
      else delete copy.movedTimeRangeId;
    }
    return copy;
  });
  const docIds = new Map<Id, Id>();
  const documents: Document[] = incoming.documents.map((d) => {
    const id = newId();
    docIds.set(d.id, id);
    return { ...d, id };
  });
  const itemDocuments: ItemDocument[] = incoming.itemDocuments.flatMap((l) => {
    const itemId = itemIds.get(l.itemId);
    const documentId = docIds.get(l.documentId);
    return itemId && documentId ? [{ ...l, itemId, documentId }] : [];
  });
  const canvasIds = new Map<Id, Id>();
  const canvases: Canvas[] = incoming.canvases.map((c) => {
    const id = c.id === DEFAULT_CANVAS_ID ? DEFAULT_CANVAS_ID : newId();
    canvasIds.set(c.id, id);
    const copy: Canvas = { ...c, id };
    if (c.columnId !== undefined) {
      const col = columnIds.get(c.columnId);
      if (col) copy.columnId = col;
      else delete copy.columnId;
    }
    return copy;
  });
  const cardIds = new Map<Id, Id>();
  const canvasCards: CanvasCard[] = incoming.canvasCards.flatMap((card) => {
    const canvasId = canvasIds.get(card.canvasId);
    // a medium keeps its id (its content hash: the same picture is the same medium); a missing target stays a placeholder
    const refId = card.kind === 'image' ? card.refId : ((card.kind === 'item' ? itemIds : docIds).get(card.refId) ?? newId());
    if (!canvasId) return [];
    const id = canvasCardId(canvasId, card.kind, refId);
    cardIds.set(card.id, id);
    return [{ ...card, canvasId, refId, id }];
  });
  // r13-u5w1 (Z0 data part): a connection follows its pinboard and its two cards (their new ids), its id anew from them
  const canvasEdges: CanvasEdge[] = (incoming.canvasEdges ?? []).flatMap((e) => {
    const canvasId = canvasIds.get(e.canvasId);
    if (!canvasId) return [];
    const fromCardId = cardIds.get(e.fromCardId) ?? e.fromCardId;
    const toCardId = cardIds.get(e.toCardId) ?? e.toCardId;
    return [{ ...e, canvasId, fromCardId, toCardId, id: canvasEdgeId(canvasId, fromCardId, toCardId) }];
  });
  // the default pinboard is this device's: never carried over with the file's title or time
  const ownDefault = local.canvases.find((c) => c.id === DEFAULT_CANVAS_ID);
  return {
    ...incoming,
    columns,
    timeRanges,
    items,
    documents,
    itemDocuments,
    canvases: ownDefault ? canvases.filter((c) => c.id !== DEFAULT_CANVAS_ID) : canvases,
    canvasCards,
    labels,
    recurrences,
    recurrenceDays,
    canvasEdges,
  };
}

/** The synced settings of a file whose values fail the sync schema's checks (R13-S5-B4), sorted – left out and named. */
export function invalidSettingsOf(settings: Partial<Settings>): string[] {
  const synced = syncedSettingsOf(settings) as Record<string, unknown>;
  return Object.keys(synced)
    .filter((key) => !SETTINGS_FIELDS[key as keyof typeof SETTINGS_FIELDS].check(synced[key]))
    .sort();
}

/** The synced settings of a file with valid values only (an invalid one keeps this device's value). */
function validSyncedSettingsOf(settings: Partial<Settings>): Partial<Settings> {
  const invalid = new Set(invalidSettingsOf(settings));
  return Object.fromEntries(Object.entries(syncedSettingsOf(settings)).filter(([key]) => !invalid.has(key))) as Partial<Settings>;
}

/** The German message when an import would leave more than MAX_COLUMNS columns (R13-S1B-B2). */
export function tooManyColumnsText(count: number): string {
  return `Zusammen wären es ${count} Spalten, höchstens ${MAX_COLUMNS} gehen – bitte vorher Spalten entfernen oder zusammenlegen`;
}

/** Without an empty recovery column nobody changed (R13-S1B-H1 b): the file may carry one from the time it was needed. */
function withoutIdleRecoveryColumn(bundle: ExportBundle): ExportBundle {
  const used = new Set(bundle.items.map((i) => i.columnId));
  const columns = bundle.columns.filter((c) => !isIdleRecoveryColumn(c, used.has(c.id)));
  return columns.length === bundle.columns.length ? bundle : { ...bundle, columns };
}

/**
 * The data set after importing `source` in `mode` (Markdown: its documents added, the mode does not apply) and what of the file
 * does not fit (`fit`, r14-wn2; empty for „Ersetzen“ and Markdown). Throws with a German message when „Zusammenführen“ or „Als
 * Kopie“ would leave more than MAX_COLUMNS columns – nothing is changed then.
 */
export function planImport(local: ExportBundle, source: ImportSource, mode: ImportMode, deps: ImportDeps): { bundle: ExportBundle; stats: ImportStats; fit: ImportFit } {
  if (source.kind === 'markdown') {
    const documents: Document[] = source.plan.documents.map((d) => ({ id: deps.newId(), title: d.title, markdown: d.markdown, kind: 'document', createdAt: deps.now, updatedAt: deps.now }));
    return { bundle: { ...local, documents: [...local.documents, ...documents] }, stats: { added: documents.length, updated: 0, copies: 0, skipped: 0, removed: 0 }, fit: NO_FIT };
  }
  const incoming = withoutIdleRecoveryColumn(source.bundle);
  if (mode === 'replace') {
    // a file from before the pinboards has no „Allgemein“: this device keeps its own (the app always has it)
    const ownDefault = local.canvases.find((c) => c.id === DEFAULT_CANVAS_ID);
    const canvases = ownDefault && !incoming.canvases.some((c) => c.id === DEFAULT_CANVAS_ID) ? [ownDefault, ...incoming.canvases] : incoming.canvases;
    const bundle: ExportBundle = { ...incoming, canvases, settings: { ...local.settings, ...validSyncedSettingsOf(incoming.settings) } };
    return { bundle, stats: replaceStats(local, bundle), fit: NO_FIT };
  }
  // r13-sr1 (requirement 2, R13-SR1-B1): „Zusammenführen“ does not take over a file's unchanged default column or time range that
  // has a counterpart here (same name; same or overlapping from–to) – another device's export, the old iPad app: it would come in
  // a second time under another id; its items move into the counterpart instead. Without a counterpart it comes in as before (a
  // default deleted here comes back from an own backup). Any other range that overlaps one here gives its items to it in the merge.
  const file = mode === 'copy' ? copyBundle(incoming, local, deps.newId) : incoming;
  const merged = mergeImportBundle(local, mode === 'copy' ? file : withoutUnchangedDefaults(incoming, local, 'import'), deps.label);
  // the columns of both together: never more than the board allows (a device already beyond it – a recovery column as the
  // ninth – may stay there, but the import adds none)
  const count = merged.bundle.columns.length;
  if (count > MAX_COLUMNS && count > local.columns.length) throw new Error(tooManyColumnsText(count));
  const found = importFitOf(local, file, merged.bundle, merged.stats.skipped);
  const fit = mode === 'copy' ? { ...found, moves: [...copyRangeMoves(incoming, local), ...found.moves] } : found;
  const moved = fit.moves.reduce((n, m) => n + m.items, 0);
  return { bundle: merged.bundle, stats: { ...merged.stats, removed: 0, ...(moved ? { moved } : {}) }, fit };
}

const countsOf = (b: ExportBundle) =>
  [
    plural(b.columns.length, 'Spalte', 'Spalten'),
    plural(b.items.length, 'Element', 'Elemente'),
    plural(b.documents.length, 'Dokument', 'Dokumente'),
    plural(b.canvases.length, 'Pinnwand', 'Pinnwände'),
  ].join(', ');

/** The summary before the import: what the file holds („12 Spalten, 340 Elemente, 25 Dokumente, 2 Pinnwände“). */
export function sourceSummary(source: ImportSource): string {
  if (source.kind === 'markdown') return `${plural(source.plan.documents.length, 'Markdown-Datei', 'Markdown-Dateien')} → ${plural(source.plan.documents.length, 'Dokument', 'Dokumente')}`;
  const what = source.kind === 'package' ? `Paket (Format ${source.formatVersion})` : 'JSON-Sicherung';
  return `${what}: ${countsOf(source.bundle)}`;
}

/** Notes of the summary: what is left out or changed, one line each. */
export function sourceNotes(source: ImportSource): string[] {
  const notes: string[] = [];
  if (source.kind === 'package') {
    if (source.skippedFields.length) notes.push(`${plural(source.skippedFields.length, 'Feld', 'Felder')} aus einer neueren Version übersprungen: ${source.skippedFields.join(', ')}`);
    if (source.changedFiles.length) notes.push(`${plural(source.changedFiles.length, 'Datei', 'Dateien')} seit dem Export verändert – der geänderte Text wird übernommen`);
  }
  if (source.kind !== 'markdown') {
    const invalid = invalidSettingsOf(source.bundle.settings);
    if (invalid.length) notes.push(`${plural(invalid.length, 'Einstellung', 'Einstellungen')} mit ungültigem Wert ausgelassen: ${invalid.join(', ')}`);
  }
  if (source.kind === 'markdown') {
    const rejected = importRejectionNote(source.plan.rejected, MARKDOWN_FOLDER_LIMITS);
    if (rejected) notes.push(rejected);
    // r13-s6: the pictures the notes point at become media; the others stay out
    notes.push(...folderImageNotes(source.plan));
    if (source.plan.otherFiles) notes.push(`${plural(source.plan.otherFiles, 'andere Datei', 'andere Dateien')} ausgelassen`);
  }
  if (source.kind !== 'backup' && source.skippedEntries.length) notes.push(`${plural(source.skippedEntries.length, 'Eintrag', 'Einträge')} des ZIP ausgelassen (unsicherer Pfad)`);
  return notes;
}

/** The toast after the import: „Import · 3 neu · 1 aktualisiert · 1 Konfliktkopie · 2 ausgelassen“. */
export function importOutcomeText(stats: ImportStats): string {
  const parts = [`${stats.added} neu`];
  if (stats.updated) parts.push(`${stats.updated} aktualisiert`);
  if (stats.removed) parts.push(`${stats.removed} entfernt`);
  if (stats.copies) parts.push(plural(stats.copies, 'Konfliktkopie', 'Konfliktkopien'));
  // r14-wn2: the items the summary named before, now in another time range
  if (stats.moved) parts.push(`${stats.moved} in anderem Zeitbereich`);
  if (stats.skipped) parts.push(`${stats.skipped} ausgelassen`);
  return `Import · ${parts.join(' · ')}`;
}
