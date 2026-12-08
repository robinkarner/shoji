// Held writes (r14-sp, Auftrag runde14-1.0.2-teil-a Paket SP requirement 2; R14-L3): a write the database refused twice names the
// records it touched – in the vocabulary of the sync (SyncEntity and id, settings as SETTINGS_ID). „Erneut versuchen“ and the next
// write that goes through write those records as memory holds them THEN: a row in memory is put, a row gone from memory is removed.
// So a retry never writes an older value over a later one (memory is always at least as new as the database: every way changes
// memory first), and one rule serves every way – an action, creating, deleting, columns, time ranges, categories, compartments,
// pinboard cards, an undo, a sync apply. Documents are the exception: their text lives in the database only; a held write keeps
// the document rows it wrote and puts one again only while memory's index still shows its revision.

import type { Asset, Canvas, CanvasCard, CanvasEdge, Column, Document, Id, Item, ItemDocument, Label, Recurrence, RecurrenceDay, Settings, TimeRange } from '../domain/types';
import { type SyncDataDiff, syncRecordKey, type TableDiff } from '../sync/materialize';
import { linkId, RECORD_ENTITIES, SETTINGS_ID, splitLinkId, SYNC_LIST_OF, type SyncEntity, syncRecordIdOf } from '../sync/schema';
import type { ChangeSet, DocumentLinkRef } from './repository';

/** A record a write touched: its kind and id (a link „item|document“ as linkId, the settings as SETTINGS_ID). */
export interface HeldRecord {
  entity: SyncEntity;
  id: Id;
}

/** A write the database refused twice: the records it touched and the document rows it wrote (their text is not in memory). */
export interface HeldWrite {
  records: readonly HeldRecord[];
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
  columns: { put: Column[]; remove: Id[] };
  timeRanges: { put: TimeRange[]; remove: Id[] };
  /** Items, links, documents, pinboards, cards, connections, media records, labels, series and day entries: one transaction. */
  changeSet: ChangeSet;
  settings?: Settings;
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

/** The links of a change set as records (linkId of item and document). */
const linkRecords = (links: readonly DocumentLinkRef[] | undefined): HeldRecord[] => (links ?? []).map((l) => ({ entity: 'itemDocument', id: linkId(l.itemId, l.documentId) }));

/** Every record a change set puts or removes, and the document rows it writes. */
export function heldOfChangeSet(cs: ChangeSet): HeldWrite {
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
  return cs.documents?.length ? { records, documents: cs.documents } : { records };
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

/** Whether memory holds the record (a held write of it is a creation or a change, not a removal). */
function inMemory(memory: HeldMemory, entity: SyncEntity, id: Id): boolean {
  const has = (rows: readonly { id: Id }[]) => rows.some((r) => r.id === id);
  switch (entity) {
    case 'settings':
      return true;
    case 'item':
      return !!memory.items[id];
    case 'column':
      return has(memory.columns);
    case 'timeRange':
      return has(memory.timeRanges);
    case 'document':
      return memory.docIndex.has(id);
    case 'itemDocument': {
      const pair = splitLinkId(id);
      return !!pair && !!memory.docLinks.get(pair[0])?.some((l) => l.documentId === pair[1]);
    }
    case 'canvas':
      return has(memory.canvases);
    case 'canvasCard':
      return inNested(memory.canvasCards, id) !== undefined;
    case 'canvasEdge':
      return inNested(memory.canvasEdges, id) !== undefined;
    case 'asset':
      return memory.assets.has(id);
    case 'label':
      return memory.labels.has(id);
    case 'recurrence':
      return memory.recurrences.has(id);
    case 'recurrenceDay':
      return memory.recurrenceDays.has(id);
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
 */
export function heldRewrite(held: readonly HeldWrite[], memory: HeldMemory): HeldRewrite {
  const seen = new Set<string>();
  const out: HeldRewrite = { columns: { put: [], remove: [] }, timeRanges: { put: [], remove: [] }, changeSet: {}, documentsIfMissing: [] };
  const cs = out.changeSet;
  const push = <K extends keyof ChangeSet>(key: K, value: NonNullable<ChangeSet[K]>[number]) => {
    const list = (cs[key] ?? []) as unknown[];
    list.push(value);
    (cs as Record<string, unknown[]>)[key] = list;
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
      switch (entity) {
        case 'settings':
          out.settings = memory.settings;
          break;
        case 'item': {
          const row = memory.items[id];
          if (row) push('items', row);
          else push('deleteItemIds', id);
          break;
        }
        case 'column': {
          const row = columns.get(id);
          if (row) out.columns.put.push(row);
          else out.columns.remove.push(id);
          break;
        }
        case 'timeRange': {
          const row = ranges.get(id);
          if (row) out.timeRanges.put.push(row);
          else out.timeRanges.remove.push(id);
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
          if (row) push('canvases', row);
          else push('deleteCanvasIds', id);
          break;
        }
        case 'canvasCard': {
          const row = inNested(memory.canvasCards, id);
          if (row) push('canvasCards', row);
          else push('deleteCanvasCardIds', id);
          break;
        }
        case 'canvasEdge': {
          const row = inNested(memory.canvasEdges, id);
          if (row) push('canvasEdges', row);
          else push('deleteCanvasEdgeIds', id);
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
          if (row) push('labels', row);
          else push('deleteLabelIds', id);
          break;
        }
        case 'recurrence': {
          const row = memory.recurrences.get(id);
          if (row) push('recurrences', row);
          else push('deleteRecurrenceIds', id);
          break;
        }
        case 'recurrenceDay': {
          const row = memory.recurrenceDays.get(id);
          if (row) push('recurrenceDays', row);
          else push('deleteRecurrenceDayIds', id);
          break;
        }
      }
    }
  }
  return out;
}
