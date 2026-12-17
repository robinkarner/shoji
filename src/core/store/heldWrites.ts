// Held writes (r14-sp, Auftrag runde14-1.0.2-teil-a Paket SP requirement 2; R14-L3): a write the database refused twice names the
// records it touched – in the vocabulary of the sync (SyncEntity and id, settings as SETTINGS_ID). „Erneut versuchen“ and the next
// write that goes through write those records as memory holds them THEN: a row in memory is put, a row gone from memory is removed.
// So a retry never writes an older value over a later one (memory is always at least as new as the database: every way changes
// memory first), and one rule serves every way – an action, creating, deleting, columns, time ranges, categories, compartments,
// pinboard cards, an undo, a sync apply. Documents are the exception: their text lives in the database only; a held write keeps
// the document rows it wrote and puts one again only while memory's index still shows its revision.

import { applyPatch } from '../domain/moveRules';
import type { Asset, Canvas, CanvasCard, CanvasEdge, Column, Document, Id, Item, ItemDocument, Label, Patch, Recurrence, RecurrenceDay, Settings, TimeRange } from '../domain/types';
import { type SyncDataDiff, syncRecordKey, type TableDiff } from '../sync/materialize';
import { linkId, RECORD_ENTITIES, SETTINGS_ID, splitLinkId, SYNC_LIST_OF, type SyncEntity, syncRecordIdOf } from '../sync/schema';
import type { ChangeSet, DocumentLinkRef, RowBases } from './repository';

/** A record a write touched: its kind and id (a link „item|document“ as linkId, the settings as SETTINGS_ID). */
export interface HeldRecord {
  entity: SyncEntity;
  id: Id;
}

/** A write the database refused twice: the records it touched and the document rows it wrote (their text is not in memory). */
export interface HeldWrite {
  records: readonly HeldRecord[];
  /**
   * R14-W1-B1: memory's rows of records before the change (by syncRecordKey; the settings: the settings the change compared with) –
   * the retry writes only the fields memory changed against them, onto the row the database holds then, so a field another tab
   * changed meanwhile stays (W1-2). A record without one is put whole, as before (a creation; the native app ignores bases).
   */
  bases?: ReadonlyMap<string, unknown>;
  documents?: readonly Document[];
  /**
   * Written by a sync's apply: the other device's version, no change of this device – the next sync applies anew over it
   * (heldInDiff leaves it in the diff), so a later change or removal of the other device is never sent back as this device's.
   */
  fromSync?: boolean;
}

/** What a held write is rewritten from: the store's memory (appStore, its slices). */
export interface HeldMemory {
  items: Readonly<Record<Id, Item>>;
  columns: readonly Column[];
  timeRanges: readonly TimeRange[];
  settings: Settings;
  /** The library index: the revision of every document memory knows. */
  docIndex: ReadonlyMap<Id, { updatedAt: number }>;
  docLinks: ReadonlyMap<Id, readonly ItemDocument[]>;
  canvases: readonly Canvas[];
  canvasCards: ReadonlyMap<Id, ReadonlyMap<Id, CanvasCard>>;
  canvasEdges: ReadonlyMap<Id, ReadonlyMap<Id, CanvasEdge>>;
  labels: ReadonlyMap<Id, Label>;
  recurrences: ReadonlyMap<Id, Recurrence>;
  recurrenceDays: ReadonlyMap<Id, RecurrenceDay>;
  assets: ReadonlyMap<Id, Asset>;
}

/** The writes that bring the database to memory's state of the held records (written in this order: references first). */
export interface HeldRewrite {
  /** R14-W1-B1: `before` – the bases of the rows put (field by field onto the stored rows); absent when none has one. */
  columns: { put: Column[]; remove: Id[]; before?: Column[] };
  timeRanges: { put: TimeRange[]; remove: Id[]; before?: TimeRange[] };
  /**
   * Items, links, documents, pinboards, cards, connections, media records, labels, series and day entries: one transaction; its
   * `before` (R14-W1-B1) holds the bases of the rows that have one.
   */
  changeSet: ChangeSet;
  settings?: Settings;
  /** R14-W1-B1: the settings the held change compared with – only the keys memory changed against them are written. */
  settingsBefore?: Partial<Settings>;
  /**
   * The newest held row of a document memory's index shows at another revision (typed on since): put only where the database has
   * no row of it at all – a creation that waited – never over a stored version.
   */
  documentsIfMissing: Document[];
}

/** The records of one kind. */
export function recordsOf(entity: SyncEntity, ids: Iterable<Id>): HeldRecord[] {
  return [...ids].map((id) => ({ entity, id }));
}

/** A held write of the settings (one record). */
export const SETTINGS_RECORDS: readonly HeldRecord[] = [{ entity: 'settings', id: SETTINGS_ID }];

/** r14-w1: the tables of a change set's bases and their kind (the web repository writes them field by field). */
export const ENTITY_OF_BASES: Record<keyof RowBases, SyncEntity> = {
  items: 'item',
  canvases: 'canvas',
  canvasCards: 'canvasCard',
  canvasEdges: 'canvasEdge',
  labels: 'label',
  recurrences: 'recurrence',
  recurrenceDays: 'recurrenceDay',
  assets: 'asset',
};

/**
 * R14-WN1-B1: the bases of a set's rows from memory – each row put by the set as memory holds it before the set is applied. A sync
 * or an import writes with them only the fields it changes onto the stored rows (W1-2): a field another tab wrote since, whose
 * message has not arrived yet, stays. A row memory does not hold has none (new: put whole). Call it before memory takes the set.
 */
export function memoryBases(cs: ChangeSet, memory: HeldMemory): RowBases {
  const out: Record<string, unknown[]> = {};
  for (const key of Object.keys(ENTITY_OF_BASES) as (keyof RowBases)[]) {
    const rows = cs[key] as readonly { id: Id }[] | undefined;
    const found = (rows ?? []).flatMap((row) => {
      const mem = memoryRow(memory, ENTITY_OF_BASES[key], row.id);
      return mem === undefined ? [] : [mem];
    });
    if (found.length) out[key] = found;
  }
  return out as RowBases;
}

/** R14-W1-B1: `rows` (memory's rows before the change) as bases of `entity`, added to `into` (an id already there keeps its base). */
export function rowBases(entity: SyncEntity, rows: Iterable<{ id: Id }> | undefined, into = new Map<string, unknown>()): Map<string, unknown> {
  for (const row of rows ?? []) {
    const key = syncRecordKey(entity, row.id);
    if (!into.has(key)) into.set(key, row);
  }
  return into;
}

/**
 * R14-W1-B1: the bases of item patches – each item as memory holds it with its patches' `before` laid on, the first patch's last
 * (the row before the change, whether memory shows it already changed or not yet). An item not in memory has none.
 */
export function patchBases(patches: readonly Patch[], items: Readonly<Record<Id, Item>>, into = new Map<string, unknown>()): Map<string, unknown> {
  // an item a patch creates or removes (an existence patch: `id` in `after`) has none – a creation waits whole
  const existence = new Set(patches.filter((p) => 'id' in p.after).map((p) => p.itemId));
  const found = new Map<string, Item>();
  for (let i = patches.length - 1; i >= 0; i -= 1) {
    const p = patches[i];
    const key = syncRecordKey('item', p.itemId);
    const row = found.get(key) ?? items[p.itemId];
    if (row && !existence.has(p.itemId) && !into.has(key)) found.set(key, applyPatch(row, p.before));
  }
  for (const [key, row] of found) into.set(key, row);
  return into;
}

/** R14-W1-B1: a held write of rows of one kind with their bases (memory's rows before the change; one without a base is new). */
export function heldRows(entity: SyncEntity, ids: Iterable<Id>, before: Iterable<{ id: Id }> | undefined): HeldWrite {
  const records = recordsOf(entity, ids);
  const wanted = new Set(records.map((r) => r.id));
  const bases = rowBases(entity, [...(before ?? [])].filter((row) => wanted.has(row.id)));
  return bases.size ? { records, bases } : { records };
}

/** R14-W1-B1: a held write of item patches with their bases (patchBases). */
export function heldPatches(patches: readonly Patch[], items: Readonly<Record<Id, Item>>): HeldWrite {
  const records = recordsOf('item', new Set(patches.map((p) => p.itemId)));
  const bases = patchBases(patches, items);
  return bases.size ? { records, bases } : { records };
}

/** R14-W1-B1: a held write of the settings with the settings the change compared with. */
export function heldSettings(before: Partial<Settings>): HeldWrite {
  return { records: SETTINGS_RECORDS, bases: new Map([[syncRecordKey('settings', SETTINGS_ID), before]]) };
}

/** The links of a change set as records (linkId of item and document). */
const linkRecords = (links: readonly DocumentLinkRef[] | undefined): HeldRecord[] => (links ?? []).map((l) => ({ entity: 'itemDocument', id: linkId(l.itemId, l.documentId) }));

/**
 * Every record a change set puts or removes, and the document rows it writes. R14-W1-B1: with its bases – the set's `before` and,
 * with `items` (memory's items when the set is written), the items its patches change (patchBases).
 */
export function heldOfChangeSet(cs: ChangeSet, items?: Readonly<Record<Id, Item>>): HeldWrite {
  const ids = <T extends { id: Id }>(rows: readonly T[] | undefined) => (rows ?? []).map((r) => r.id);
  const records: HeldRecord[] = [
    ...recordsOf('item', [...(cs.itemPatches ?? []).map((p) => p.itemId), ...ids(cs.items), ...(cs.deleteItemIds ?? [])]),
    ...recordsOf('document', [...ids(cs.documents), ...(cs.deleteDocumentIds ?? [])]),
    ...linkRecords(cs.documentLinks),
    ...linkRecords(cs.deleteDocumentLinks),
    ...recordsOf('canvas', [...ids(cs.canvases), ...(cs.deleteCanvasIds ?? [])]),
    ...recordsOf('canvasCard', [...ids(cs.canvasCards), ...(cs.deleteCanvasCardIds ?? [])]),
    ...recordsOf('canvasEdge', [...ids(cs.canvasEdges), ...(cs.deleteCanvasEdgeIds ?? [])]),
    ...recordsOf('asset', [...ids(cs.assets), ...(cs.deleteAssetIds ?? [])]),
    ...recordsOf('label', [...ids(cs.labels), ...(cs.deleteLabelIds ?? [])]),
    ...recordsOf('recurrence', [...ids(cs.recurrences), ...(cs.deleteRecurrenceIds ?? [])]),
    ...recordsOf('recurrenceDay', [...ids(cs.recurrenceDays), ...(cs.deleteRecurrenceDayIds ?? [])]),
  ];
  const bases = new Map<string, unknown>();
  for (const key of Object.keys(cs.before ?? {}) as (keyof RowBases)[]) {
    const written = new Set(ids(cs[key] as readonly { id: Id }[] | undefined));
    rowBases(ENTITY_OF_BASES[key], (cs.before?.[key] ?? []).filter((row) => written.has(row.id)), bases);
  }
  // an item the set creates (no base) or removes keeps none from its patches: a creation waits whole
  const created = new Set([...ids(cs.items).filter((id) => !bases.has(syncRecordKey('item', id))), ...(cs.deleteItemIds ?? [])]);
  if (items && cs.itemPatches?.length) patchBases(cs.itemPatches.filter((p) => !created.has(p.itemId)), items, bases);
  return { records, ...(bases.size ? { bases } : {}), ...(cs.documents?.length ? { documents: cs.documents } : {}) };
}

/**
 * R14-SP-B2: the records of a sync's diff that a held write names – memory shows this device's change of them, the database does
 * not yet. Applied over them, the other device's version would replace the waiting change on screen, and „Erneut versuchen“ would
 * then write that version (the change gone without a word). The sync leaves them out and keeps the version it read in its base,
 * so the run after the retry sends the change and the merge decides. The settings are never among them: the sync reads them from
 * memory, a waiting change of them goes out with the run. Nor are the records of a held sync apply (`fromSync`): they are the
 * other device's version, which the next sync applies anew. Nor is a waiting removal the other device changed since (gone from
 * memory, put by the diff): it comes back as without the refusal – a removal wins only over the changes it saw, and sent one run
 * later it would have seen this one and dropped it.
 */
export function heldInDiff(held: readonly HeldWrite[], diff: SyncDataDiff, memory: HeldMemory): HeldRecord[] {
  const keys = new Set<string>();
  for (const h of held) if (!h.fromSync) for (const r of h.records) if (r.entity !== 'settings') keys.add(syncRecordKey(r.entity, r.id));
  if (keys.size === 0) return [];
  const out: HeldRecord[] = [];
  for (const entity of RECORD_ENTITIES) {
    const table = (diff as Partial<SyncDataDiff>)[SYNC_LIST_OF[entity]] as TableDiff<unknown> | undefined;
    if (!table) continue;
    for (const row of table.put) {
      const id = syncRecordIdOf(entity, row);
      if (keys.has(syncRecordKey(entity, id)) && inMemory(memory, entity, id)) out.push({ entity, id });
    }
    for (const id of table.remove) if (keys.has(syncRecordKey(entity, id))) out.push({ entity, id });
  }
  return out;
}

/**
 * WN1 (RV-W1-1): the records of a sync's diff whose key (syncRecordKey) is in `keys` – put or removed – and the settings as one
 * record when their key is in it and the diff brings any. The web tab's records another tab wrote that this tab has not read yet
 * (pendingRefresh, held behind a drag or a keyboard lift): the sync leaves them for its next run, like a record this tab changed
 * since the sync read – its memory is not the stored state, so neither the base nor the write may come from it.
 */
export function diffRecordsIn(diff: SyncDataDiff, keys: ReadonlySet<string>): HeldRecord[] {
  if (keys.size === 0) return [];
  const out: HeldRecord[] = [];
  for (const entity of RECORD_ENTITIES) {
    const table = (diff as Partial<SyncDataDiff>)[SYNC_LIST_OF[entity]] as TableDiff<unknown> | undefined;
    if (!table) continue;
    for (const row of table.put) {
      const id = syncRecordIdOf(entity, row);
      if (keys.has(syncRecordKey(entity, id))) out.push({ entity, id });
    }
    for (const id of table.remove) if (keys.has(syncRecordKey(entity, id))) out.push({ entity, id });
  }
  if (keys.has(syncRecordKey('settings', SETTINGS_ID)) && Object.keys(diff.settings).length) out.push(...SETTINGS_RECORDS);
  return out;
}

/** Whether memory holds the record (a held write of it is a creation or a change, not a removal). */
function inMemory(memory: HeldMemory, entity: SyncEntity, id: Id): boolean {
  return memoryRow(memory, entity, id) !== undefined;
}

/**
 * The row memory holds for a record (the settings: the whole object), undefined when none – the same object as long as memory did not
 * change it (every change replaces the changed row: r14-w1 compares it before and after reading another tab's rows).
 */
export function memoryRow(memory: HeldMemory, entity: SyncEntity, id: Id): unknown {
  const find = <T extends { id: Id }>(rows: readonly T[]) => rows.find((r) => r.id === id);
  switch (entity) {
    case 'settings':
      return memory.settings;
    case 'item':
      return memory.items[id];
    case 'column':
      return find(memory.columns);
    case 'timeRange':
      return find(memory.timeRanges);
    case 'document':
      return memory.docIndex.get(id);
    case 'itemDocument': {
      const pair = splitLinkId(id);
      return pair ? memory.docLinks.get(pair[0])?.find((l) => l.documentId === pair[1]) : undefined;
    }
    case 'canvas':
      return find(memory.canvases);
    case 'canvasCard':
      return inNested(memory.canvasCards, id);
    case 'canvasEdge':
      return inNested(memory.canvasEdges, id);
    case 'asset':
      return memory.assets.get(id);
    case 'label':
      return memory.labels.get(id);
    case 'recurrence':
      return memory.recurrences.get(id);
    case 'recurrenceDay':
      return memory.recurrenceDays.get(id);
  }
}

/**
 * R14-SP-B2: the newest row of a document a held write waits with (a creation, a rename, a colour) – a text save writes it first
 * when the database's row is older, so the text goes on top of it instead of on the database's older title.
 */
export function heldDocumentRow(held: readonly HeldWrite[], id: Id): Document | undefined {
  let newest: Document | undefined;
  for (const h of held) for (const d of h.documents ?? []) if (d.id === id && (!newest || d.updatedAt >= newest.updatedAt)) newest = d;
  return newest;
}

/** One record in a nested map (pinboard → id → row): pinboard cards and connections. */
function inNested<T>(map: ReadonlyMap<Id, ReadonlyMap<Id, T>>, id: Id): T | undefined {
  for (const inner of map.values()) {
    const row = inner.get(id);
    if (row) return row;
  }
  return undefined;
}

/**
 * The writes for the held records, each record once, as memory holds it now: in memory → put, gone → removed. A document is put
 * only with a held row of the revision memory's index shows (its text is in the database only; a later save wrote its own row);
 * gone from the index → removed. Rows of a pinboard that goes are removed with it (the repository takes cards and connections along).
 * R14-W1-B1: a record with a base (the first held write that names it decides – the oldest change) goes with it, so the web
 * repository writes only the fields memory changed against it onto the stored row; another tab's field stays.
 */
export function heldRewrite(held: readonly HeldWrite[], memory: HeldMemory): HeldRewrite {
  const seen = new Set<string>();
  const out: HeldRewrite = { columns: { put: [], remove: [] }, timeRanges: { put: [], remove: [] }, changeSet: {}, documentsIfMissing: [] };
  const cs = out.changeSet;
  const push = <K extends Exclude<keyof ChangeSet, 'before' | 'guarded'>>(key: K, value: NonNullable<ChangeSet[K]>[number]) => {
    const list = (cs[key] ?? []) as unknown[];
    list.push(value);
    (cs as Record<string, unknown[]>)[key] = list;
  };
  /** R14-W1-B1: the base of a row put by the set, into its `before`. */
  const based = <K extends keyof RowBases>(key: K, base: unknown) => {
    if (base === undefined) return;
    const before = (cs.before ??= {}) as Record<string, unknown[]>;
    (before[key] ??= []).push(base);
  };
  /** R14-W1-B1: the base of a column or time range put outside the set. */
  const basedOutside = (part: { before?: unknown[] }, base: unknown) => {
    if (base !== undefined) (part.before ??= []).push(base);
  };
  const rows = new Map<Id, Document[]>();
  for (const h of held) for (const d of h.documents ?? []) rows.set(d.id, [...(rows.get(d.id) ?? []), d]);
  const columns = new Map(memory.columns.map((c) => [c.id, c] as const));
  const ranges = new Map(memory.timeRanges.map((t) => [t.id, t] as const));
  const canvases = new Map(memory.canvases.map((c) => [c.id, c] as const));
  for (const h of held) {
    for (const { entity, id } of h.records) {
      const key = `${entity}:${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const base = h.bases?.get(key);
      switch (entity) {
        case 'settings':
          out.settings = memory.settings;
          if (base !== undefined) out.settingsBefore = base as Partial<Settings>;
          break;
        case 'item': {
          const row = memory.items[id];
          if (row) {
            push('items', row);
            based('items', base);
          } else push('deleteItemIds', id);
          break;
        }
        case 'column': {
          const row = columns.get(id);
          if (row) {
            out.columns.put.push(row);
            basedOutside(out.columns, base);
          } else out.columns.remove.push(id);
          break;
        }
        case 'timeRange': {
          const row = ranges.get(id);
          if (row) {
            out.timeRanges.put.push(row);
            basedOutside(out.timeRanges, base);
          } else out.timeRanges.remove.push(id);
          break;
        }
        case 'document': {
          const shown = memory.docIndex.get(id);
          if (!shown) push('deleteDocumentIds', id);
          else {
            const held = rows.get(id) ?? [];
            const row = held.filter((d) => d.updatedAt === shown.updatedAt).pop();
            if (row) push('documents', row);
            else if (held.length) out.documentsIfMissing.push(held.reduce((a, b) => (b.updatedAt >= a.updatedAt ? b : a)));
          }
          break;
        }
        case 'itemDocument': {
          const pair = splitLinkId(id);
          if (!pair) break;
          const row = memory.docLinks.get(pair[0])?.find((l) => l.documentId === pair[1]);
          if (row) push('documentLinks', row);
          else push('deleteDocumentLinks', { itemId: pair[0], documentId: pair[1] });
          break;
        }
        case 'canvas': {
          const row = canvases.get(id);
          if (row) {
            push('canvases', row);
            based('canvases', base);
          } else push('deleteCanvasIds', id);
          break;
        }
        case 'canvasCard': {
          const row = inNested(memory.canvasCards, id);
          if (row) {
            push('canvasCards', row);
            based('canvasCards', base);
          } else push('deleteCanvasCardIds', id);
          break;
        }
        case 'canvasEdge': {
          const row = inNested(memory.canvasEdges, id);
          if (row) {
            push('canvasEdges', row);
            based('canvasEdges', base);
          } else push('deleteCanvasEdgeIds', id);
          break;
        }
        case 'asset': {
          const row = memory.assets.get(id);
          if (row) push('assets', row);
          else push('deleteAssetIds', id);
          break;
        }
        case 'label': {
          const row = memory.labels.get(id);
          if (row) {
            push('labels', row);
            based('labels', base);
          } else push('deleteLabelIds', id);
          break;
        }
        case 'recurrence': {
          const row = memory.recurrences.get(id);
          if (row) {
            push('recurrences', row);
            based('recurrences', base);
          } else push('deleteRecurrenceIds', id);
          break;
        }
        case 'recurrenceDay': {
          const row = memory.recurrenceDays.get(id);
          if (row) {
            push('recurrenceDays', row);
            based('recurrenceDays', base);
          } else push('deleteRecurrenceDayIds', id);
          break;
        }
      }
    }
  }
  return out;
}
