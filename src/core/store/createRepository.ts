// Repository auf Dexie (Web; Vitest über fake-indexeddb). Gleicher Basisname wie createRepository.native.ts,
// Metro wählt per Plattform.

import type { Column, Document, DocumentMeta, Id, IsoWeek, Item, ItemDocument, Patch, Settings, TimeRange, UndoEntry } from '../domain/types';
import { metaOf } from '../domain/documents';
import { plainTextOf } from '../domain/markdownBlocks';
import { META_FORMAT } from '../domain/markdownPreview';
import { applyPatch } from '../domain/moveRules';
import { documentAssetRefs } from '../media/assets';
import { compareWeeks } from '../domain/isoWeek';
import { byItemThenLinkSort, byOrderThenId } from '../domain/order';
import type { SyncDataDiff, TableDiff } from '../sync/materialize';
import { linkId, RECORD_ENTITIES, type RecordEntity, splitLinkId, SYNC_LIST_OF, type SyncEntity } from '../sync/schema';
import type { Table } from 'dexie';
import { type AppDb, getDb, type UndoRow } from './db';
import { ENTITY_OF_BASES, heldOfChangeSet, type HeldRecord, recordsOf, SETTINGS_RECORDS } from './heldWrites';
import { type ChangeSet, changeSetIsEmpty, changeSetTables, type ExportBundle, mergeSettings, META_FORMAT_FLAG, parseExportBundle, type Repository, type RowBases, SETTINGS_KEY, type SettingsWrite, settingsToStore, type StoredRecords, type WriteNote } from './repository';
import { byId, guardedPatch, guardSkips, parentsWithForeignChildren, removableIds, type RemoveWrite, rowToStore, type RowWrite, sameRow } from './rowMerge';
import { deserializeUndoPayload, serializeUndoPayload } from './undo';

/** Default page of plainTexts (r12c/p15b requirement 3: at most 100 documents per portion). */
const PLAIN_TEXT_PAGE = 100;

/**
 * R14-W1-B5: without Web Locks the undo log keeps at most this many other tabs' worth of rows (× UNDO_MAX) besides the own – room
 * for a few open windows; past it the oldest rows of other tabs go.
 */
export const FOREIGN_UNDO_TABS = 4;

/** r14-w1: the tab of a repository without the option (tests, one window). */
export const DEFAULT_TAB = 'tab';

/** r14-w1: what the store hands the web repository (multi-tab, W1-1 and W1-4). */
export interface RepositoryOptions {
  /** This tab's id – every undo row carries it (platform tabIdentity: kept in sessionStorage, held by a Web Lock). */
  tab?: string | Promise<string>;
  /** The tabs open now (their locks held) – rows of every other tab go to the tab that reads the log; undefined = unknown. */
  liveTabs?: () => Promise<ReadonlySet<string> | undefined>;
  /** Called after every write's transaction went through (the store tells the other tabs and reads `differs` anew). */
  onWrite?: (note: WriteNote) => void;
}

/** The Dexie table of each kind of record (readRecords). */
const TABLE_OF: Record<RecordEntity, string> = {
  item: 'items',
  column: 'columns',
  timeRange: 'time_ranges',
  document: 'documents',
  itemDocument: 'item_documents',
  canvas: 'canvases',
  canvasCard: 'canvas_cards',
  canvasEdge: 'canvas_edges',
  asset: 'assets',
  label: 'labels',
  recurrence: 'recurrences',
  recurrenceDay: 'recurrence_days',
};

export function createRepository(db: AppDb = getDb(), options: RepositoryOptions = {}): Repository {
  const tabOf = async (): Promise<string> => (await options.tab) ?? DEFAULT_TAB;
  const undoRow = (entry: UndoEntry, tab: string): UndoRow => ({ id: entry.id, at: entry.at, label: entry.label, patches: serializeUndoPayload(entry), tab });
  const entryOf = (r: UndoRow): UndoEntry => ({ id: r.id, at: r.at, label: r.label, ...deserializeUndoPayload(r.patches) });

  /** r14-w1: tells the store (and through it the other tabs) what a write that went through touched. */
  const note = (n: WriteNote) => {
    if (options.onWrite && (n.records.length || n.all || n.differs?.length || n.skipped?.length)) options.onWrite(n);
  };

  /**
   * r14-w1 (W1-2, W1-4): the rows to put for `rows` – with a base (`before`) or guarded field by field on the stored rows (read here,
   * inside the caller's transaction), else whole. Records whose stored row will not be the given row go into `differs`.
   */
  // `any` as the insert type: Dexie's differs per table (EntityTable); only get and put are used
  const rowsToPut = async <T extends { id: Id }>(table: Table<T, Id, any>, entity: SyncEntity, rows: readonly T[] | undefined, write: RowWrite<T>, differs: HeldRecord[], skipped: HeldRecord[] = []): Promise<T[]> => {
    if (!rows?.length) return [];
    if (!write.before?.length && !write.guarded) return [...rows];
    const bases = byId(write.before);
    const stored = await table.bulkGet(rows.map((r) => r.id));
    const out: T[] = [];
    rows.forEach((row, i) => {
      const result = rowToStore(stored[i], bases.get(row.id), row, !!write.guarded);
      if (result.write) out.push(result.write);
      if (!result.stored || !sameRow(result.stored, row)) differs.push({ entity, id: row.id });
      if (result.skipped) skipped.push({ entity, id: row.id });
    });
    return out;
  };

  /**
   * WN1 (RV-W1-2, W1-4): the ids of `ids` an undo or a redo may remove, read inside the caller's transaction – a row whose stored
   * fields are no longer its guard row's (the row as the entry left it) stays as another tab changed it: `skipped` and `differs`
   * (the tab reads it back). Without a guard row (or none stored) an id is removed as before.
   */
  const removable = async <T extends { id: Id }>(table: Table<T, Id, any>, entity: SyncEntity, ids: readonly Id[] | undefined, guard: readonly T[] | undefined, differs: HeldRecord[], skipped: HeldRecord[]): Promise<Id[]> => {
    if (!ids?.length) return [];
    const bases = byId(guard);
    const checked = ids.filter((id) => bases.has(id));
    if (checked.length === 0) return [...ids];
    const stored = new Map<Id, T>();
    (await table.bulkGet(checked)).forEach((row) => {
      if (row) stored.set(row.id, row);
    });
    const { remove, kept } = removableIds(ids, bases, stored);
    for (const id of kept) {
      differs.push({ entity, id });
      skipped.push({ entity, id });
    }
    return remove;
  };

  /** WN1: one row of a table removed – with `guard` only while it is stored as the guard row (deleteColumn, deleteTimeRange). */
  const removeOne = async <T extends { id: Id }>(table: Table<T, Id, any>, entity: SyncEntity, id: Id, guard: T | undefined) => {
    const differs: HeldRecord[] = [];
    const skipped: HeldRecord[] = [];
    if (!guard) await table.delete(id);
    else {
      await db.transaction('rw', table, async () => {
        const gone = await removable(table, entity, [id], [guard], differs, skipped);
        if (gone.length) await table.delete(id);
      });
    }
    note({ records: recordsOf(entity, [id]), differs, ...(skipped.length ? { skipped } : {}) });
  };

  /**
   * R14-WN1-B2 (W1-4): of `ids` an undo or a redo removes, those without a foreign child (`foreign`: parentsWithForeignChildren) – a
   * pinboard with a card or a connection, an item with a link another tab added since stays with it (`skipped`, `differs`).
   */
  const withoutForeign = (entity: SyncEntity, ids: readonly Id[], foreign: ReadonlySet<Id>, differs: HeldRecord[], skipped: HeldRecord[]): Id[] =>
    ids.filter((id) => {
      if (!foreign.has(id)) return true;
      differs.push({ entity, id });
      skipped.push({ entity, id });
      return false;
    });

  /** R14-WN1-B2: the items of `ids` with a stored link not in `own` (keys linkId; read inside the caller's transaction). */
  const itemsWithForeignLinks = async (ids: readonly Id[], own: ReadonlySet<string>): Promise<Set<Id>> => {
    if (ids.length === 0) return new Set();
    const links = await db.item_documents.where('itemId').anyOf([...ids]).toArray();
    return parentsWithForeignChildren(links.map((l) => ({ parent: l.itemId, key: linkId(l.itemId, l.documentId) })), own);
  };

  /** r14-w1: a table's rows in their own transaction, field by field when `write` asks for it (putItems, putColumns, putTimeRanges). */
  const putRows = async <T extends { id: Id }>(table: Table<T, Id, any>, entity: SyncEntity, rows: T[], write: RowWrite<T> = {}) => {
    const differs: HeldRecord[] = [];
    const skipped: HeldRecord[] = [];
    await db.transaction('rw', table, async () => {
      const put = await rowsToPut(table, entity, rows, write, differs, skipped);
      if (put.length) await table.bulkPut(put);
    });
    note({ records: recordsOf(entity, rows.map((r) => r.id)), differs, ...(skipped.length ? { skipped } : {}) });
  };

  /**
   * r14-w1 (W1-4): this tab's rows of the undo log, by seq – kept up to date by every add and removal of this repository, read
   * once (scanUndo) before the first use: trim runs after every action and must not read every entry with its payload.
   */
  let ownUndo: Set<number> | undefined;

  /**
   * WN1 (RV-W1-4): the tabs whose rows the last read of the log found while their lock was free – taken only on a second look
   * (claimClosed): a tab starting at the same moment (a restored browser, two windows opened at once) may not hold its lock yet.
   */
  let suspects: ReadonlySet<string> | undefined;

  /**
   * Reads the whole log once: the rows of this tab, and takes rows without a tab (from before W1) – in one transaction, so two tabs
   * never take the same row. Rows of a tab whose lock is free are only noted (suspects). Returns this tab's rows by seq.
   */
  const scanUndo = async (): Promise<UndoRow[]> => {
    const tab = await tabOf();
    const live = await options.liveTabs?.();
    const own = await db.transaction('rw', db.undo_log, async () => {
      const rows = await db.undo_log.orderBy('seq').toArray();
      const claimed = rows.filter((r) => r.tab === undefined);
      if (claimed.length) await db.undo_log.bulkPut(claimed.map((r) => ({ ...r, tab })));
      suspects = live === undefined ? undefined : new Set(rows.flatMap((r) => (r.tab !== undefined && r.tab !== tab && !live.has(r.tab) ? [r.tab] : [])));
      const claimedSeqs = new Set(claimed.map((r) => r.seq));
      return rows.filter((r) => r.tab === tab || claimedSeqs.has(r.seq));
    });
    ownUndo = new Set(own.map((r) => r.seq as number));
    return own;
  };

  /** WN1 (RV-W1-4): the second look – the suspects' rows whose lock is still free go to this tab, in one transaction. */
  const claimClosed = async (): Promise<boolean> => {
    const noted = suspects;
    suspects = undefined;
    if (!noted?.size || !options.liveTabs) return false;
    const live = await options.liveTabs();
    if (live === undefined) return false;
    const closed = new Set([...noted].filter((t) => !live.has(t)));
    if (closed.size === 0) return false;
    const tab = await tabOf();
    const taken = await db.transaction('rw', db.undo_log, async () => {
      const rows = (await db.undo_log.orderBy('seq').toArray()).filter((r) => r.tab !== undefined && closed.has(r.tab));
      if (rows.length) await db.undo_log.bulkPut(rows.map((r) => ({ ...r, tab })));
      return rows;
    });
    for (const r of taken) ownUndo?.add(r.seq as number);
    return taken.length > 0;
  };

  const ownSeqs = async (): Promise<number[]> => {
    if (!ownUndo) await scanUndo();
    return [...(ownUndo ?? [])].sort((a, b) => a - b);
  };

  /**
   * R14-W1-B5: without Web Locks (http over a home-network address: no secure context) no tab knows which tabs are closed, so none
   * takes their rows and the log would grow without end. Then the rows of other tabs are kept up to FOREIGN_UNDO_TABS × `max`,
   * the oldest go first (a closed tab's – an open tab's newest entries are the youngest). Counts and keys only, never a payload.
   */
  const trimForeign = async (max: number) => {
    if (!options.liveTabs || (await options.liveTabs()) !== undefined) return;
    const own = ownUndo ?? new Set<number>();
    const cap = FOREIGN_UNDO_TABS * max;
    if ((await db.undo_log.count()) - own.size <= cap) return;
    const foreign = ((await db.undo_log.orderBy('seq').primaryKeys()) as number[]).filter((seq) => !own.has(seq));
    if (foreign.length > cap) await db.undo_log.bulkDelete(foreign.slice(0, foreign.length - cap));
  };

  /** Adds an undo row of this tab inside a running transaction and keeps its seq. */
  const addUndo = (entry: UndoEntry, tab: string) =>
    db.undo_log.add(undoRow(entry, tab)).then((seq) => {
      ownUndo?.add(seq as number);
    });
  /**
   * Documents and their index rows – only inside a transaction over both tables (the row follows the document). Stored as given:
   * a record without kind (sync of an older device) stays without – it reads as 'document' (metaOf), and the next sync sends no
   * field change for it. The import and the v3 upgrade set the kind (r12c/p15b requirement 1).
   */
  const putDocs = async (docs: Document[]) => {
    await Promise.all([db.documents.bulkPut(docs), db.document_meta.bulkPut(docs.map(metaOf)), putDocRefs(docs)]);
  };

  /**
   * The references of documents to media (r13-s6): their rows anew from the texts, in the transaction of the documents (it must
   * include asset_refs). The common case – a text without a medium, none before – is one index lookup.
   */
  const putDocRefs = async (docs: Document[]) => {
    await db.asset_refs.where('[ownerKind+ownerId]').anyOf(docs.map((d) => ['document', d.id])).delete();
    const rows = docs.flatMap(documentAssetRefs);
    if (rows.length) await db.asset_refs.bulkPut(rows);
  };

  /**
   * Every index row anew from the documents (a missing or stale index, or rows of an older preview format) – the one time every
   * text is read; the format mark goes in the same transaction (r12fs/fs10, W30).
   */
  const rebuildMeta = (): Promise<DocumentMeta[]> =>
    db.transaction('rw', db.documents, db.document_meta, db.settings, async () => {
      const metas = (await db.documents.toArray()).map(metaOf);
      await db.document_meta.clear();
      await db.document_meta.bulkPut(metas);
      await db.settings.put({ key: META_FORMAT_FLAG, value: String(META_FORMAT) });
      return metas;
    });

  /**
   * Item patches on the stored items: one read, then the rows to write (several patches on one item in order). r14-w1 (W1-4):
   * `guarded` (undo, redo) – a field only where the stored value is still the patch's `before`; an item that is gone, or a field
   * another tab changed since, goes into `differs`.
   */
  const patchedItems = async (patches: Patch[], guarded: boolean, differs: HeldRecord[], skipped: HeldRecord[] = []): Promise<Item[]> => {
    const ids = [...new Set(patches.map((p) => p.itemId))];
    if (ids.length === 0) return [];
    const rows = await db.items.bulkGet(ids);
    const next = new Map<Id, Item>();
    rows.forEach((row) => {
      if (row) next.set(row.id, row);
    });
    const touched = new Set<Id>();
    const differ = (id: Id) => {
      if (!differs.some((d) => d.entity === 'item' && d.id === id)) differs.push({ entity: 'item', id });
    };
    // R14-W1-B4: guarded, an item gone or a field another tab changed since (neither the entry's value nor the target)
    const skip = (id: Id) => {
      if (!skipped.some((d) => d.entity === 'item' && d.id === id)) skipped.push({ entity: 'item', id });
    };
    for (const p of patches) {
      const current = next.get(p.itemId);
      if (!current) {
        differ(p.itemId);
        if (guarded) skip(p.itemId);
        continue;
      }
      if (!guarded) {
        next.set(p.itemId, applyPatch(current, p.after));
        touched.add(p.itemId);
        continue;
      }
      const g = guardedPatch(current, p.before, p.after);
      if (g.dropped) differ(p.itemId);
      if (g.dropped && guardSkips(current, p.before, p.after)) skip(p.itemId);
      if (Object.keys(g.after).length === 0) continue;
      next.set(p.itemId, applyPatch(current, g.after));
      touched.add(p.itemId);
    }
    return [...touched].map((id) => next.get(id) as Item);
  };

  const repo: Repository = {
    guardsUndo: true,
    async loadMeta() {
      const [columns, timeRanges, settingsRow] = await Promise.all([
        db.columns.orderBy('order').toArray(),
        db.time_ranges.orderBy('order').toArray(),
        db.settings.get(SETTINGS_KEY),
      ]);
      return { columns, timeRanges, settings: mergeSettings(settingsRow?.value) };
    },
    async itemsInWeeks(from: IsoWeek, to: IsoWeek) {
      const all = await db.items.toArray();
      return all.filter((i) => compareWeeks(i.week, from) >= 0 && compareWeeks(i.week, to) <= 0);
    },
    async allItems() {
      return db.items.toArray();
    },
    async applyPatches(patches: Patch[], undo?: UndoEntry) {
      // Ein Lesen und ein Schreiben je Transaktion statt get/put je Patch (jedes await wäre ein eigener IndexedDB-Umlauf);
      // der Undo-Eintrag geht im selben Zug ins Log. Der Fall „nur Element-Patches“ von applyChangeSet (C-E12 (3)).
      await repo.applyChangeSet({ itemPatches: patches }, undo);
    },
    async applyChangeSet(cs: ChangeSet, undo?: UndoEntry) {
      if (changeSetIsEmpty(cs) && !undo) return;
      const tables = changeSetTables(cs, !!undo).map((name) => db.table(name));
      const tab = undo ? await tabOf() : DEFAULT_TAB;
      const before = cs.before ?? {};
      const guarded = !!cs.guarded;
      const differs: HeldRecord[] = [];
      const skipped: HeldRecord[] = [];
      /** r14-w1 (W1-2, W1-4): the rows of one table, with their bases field by field on the stored rows. */
      const edited = <K extends keyof RowBases>(key: K, rows: NonNullable<RowBases[K]> | undefined) =>
        rowsToPut(db.table(TABLE_OF[ENTITY_OF_BASES[key] as RecordEntity]), ENTITY_OF_BASES[key], rows as readonly { id: Id }[] | undefined, { before: before[key] as readonly { id: Id }[] | undefined, guarded }, differs, skipped);
      // ONE transaction: a failing request anywhere aborts it and nothing of the set stays (C-E12 (3)). Removals first, then the
      // writes issued together (IndexedDB runs the requests of a transaction in order; every await would be a round trip).
      await db.transaction('rw', tables, async () => {
        // WN1 (RV-W1-2): guarded (undo, redo), a removal with a base goes only while the stored row is still that base
        const guardedRemovals = async (): Promise<ChangeSet> => {
          const [baseItems, baseCanvases, cardIds, edgeIds, labelIds, recurrenceIds, dayIds, assetIds] = await Promise.all([
            removable(db.items, 'item', cs.deleteItemIds, before.items, differs, skipped),
            removable(db.canvases, 'canvas', cs.deleteCanvasIds, before.canvases, differs, skipped),
            removable(db.canvas_cards, 'canvasCard', cs.deleteCanvasCardIds, before.canvasCards, differs, skipped),
            removable(db.canvas_edges, 'canvasEdge', cs.deleteCanvasEdgeIds, before.canvasEdges, differs, skipped),
            removable(db.labels, 'label', cs.deleteLabelIds, before.labels, differs, skipped),
            removable(db.recurrences, 'recurrence', cs.deleteRecurrenceIds, before.recurrences, differs, skipped),
            removable(db.recurrence_days, 'recurrenceDay', cs.deleteRecurrenceDayIds, before.recurrenceDays, differs, skipped),
            removable(db.assets, 'asset', cs.deleteAssetIds, before.assets, differs, skipped),
          ]);
          // R14-WN1-B2: what goes along with a row an undo or a redo removes (one with a base: a pinboard's cards and connections, an
          // item's links) must be the set's own – the ones it removes itself (a link of a document it removes too); else the row stays
          // with them. A removal without a base (a series' week items) goes as before.
          const own = new Set([...cardIds.map((id) => `card:${id}`), ...edgeIds.map((id) => `edge:${id}`)]);
          const canvasBases = byId(before.canvases);
          const checkedCanvases = baseCanvases.filter((id) => canvasBases.has(id));
          const [cardRows, edgeRows] = checkedCanvases.length
            ? await Promise.all([db.canvas_cards.where('canvasId').anyOf(checkedCanvases).toArray(), db.canvas_edges.where('canvasId').anyOf(checkedCanvases).toArray()])
            : [[], []];
          const crowded = parentsWithForeignChildren([...cardRows.map((c) => ({ parent: c.canvasId, key: `card:${c.id}` })), ...edgeRows.map((e) => ({ parent: e.canvasId, key: `edge:${e.id}` }))], own);
          const ownLinks = new Set([...(cs.deleteDocumentLinks ?? []), ...(cs.ownLinks ?? [])].map((l) => linkId(l.itemId, l.documentId)));
          // a link of a document the set removes goes with the document (its own), not with the item
          for (const id of cs.deleteDocumentIds ?? []) for (const item of baseItems) ownLinks.add(linkId(item, id));
          const itemBases = byId(before.items);
          const linked = await itemsWithForeignLinks(baseItems.filter((id) => itemBases.has(id)), ownLinks);
          const items = withoutForeign('item', baseItems, linked, differs, skipped);
          const canvasIds = withoutForeign('canvas', baseCanvases, crowded, differs, skipped);
          return { ...cs, deleteItemIds: items, deleteCanvasIds: canvasIds, deleteCanvasCardIds: cardIds, deleteCanvasEdgeIds: edgeIds, deleteLabelIds: labelIds, deleteRecurrenceIds: recurrenceIds, deleteRecurrenceDayIds: dayIds, deleteAssetIds: assetIds };
        };
        const gone = guarded ? await guardedRemovals() : cs;
        const removals: Promise<unknown>[] = [];
        if (gone.deleteDocumentLinks?.length) removals.push(db.item_documents.bulkDelete(gone.deleteDocumentLinks.map((l) => [l.itemId, l.documentId] as [string, string])));
        if (gone.deleteItemIds?.length) {
          removals.push(db.items.bulkDelete(gone.deleteItemIds), db.item_documents.where('itemId').anyOf(gone.deleteItemIds).delete());
        }
        if (gone.deleteDocumentIds?.length) {
          const ids = gone.deleteDocumentIds;
          removals.push(
            db.item_documents.where('documentId').anyOf(ids).delete(),
            db.documents.bulkDelete(ids),
            db.document_meta.bulkDelete(ids),
            db.asset_refs.where('[ownerKind+ownerId]').anyOf(ids.map((id) => ['document', id])).delete(),
          );
        }
        if (gone.deleteCanvasCardIds?.length) removals.push(db.canvas_cards.bulkDelete(gone.deleteCanvasCardIds));
        if (gone.deleteCanvasIds?.length) {
          // r13-u5w1: a pinboard's connections go with it, like its cards
          removals.push(
            db.canvas_cards.where('canvasId').anyOf(gone.deleteCanvasIds).delete(),
            db.canvas_edges.where('canvasId').anyOf(gone.deleteCanvasIds).delete(),
            db.canvases.bulkDelete(gone.deleteCanvasIds),
          );
        }
        if (gone.deleteAssetIds?.length) removals.push(db.assets.bulkDelete(gone.deleteAssetIds));
        // r13-u5w1 (data stage v6): each table on its own
        if (gone.deleteLabelIds?.length) removals.push(db.labels.bulkDelete(gone.deleteLabelIds));
        if (gone.deleteRecurrenceIds?.length) removals.push(db.recurrences.bulkDelete(gone.deleteRecurrenceIds));
        if (gone.deleteRecurrenceDayIds?.length) removals.push(db.recurrence_days.bulkDelete(gone.deleteRecurrenceDayIds));
        if (gone.deleteCanvasEdgeIds?.length) removals.push(db.canvas_edges.bulkDelete(gone.deleteCanvasEdgeIds));
        await Promise.all(removals);
        // r14-w1: the stored rows of edited rows and patched items, read together after the removals
        const [items, created, canvases, cards, labels, recurrences, days, edges, assets] = await Promise.all([
          cs.itemPatches?.length ? patchedItems(cs.itemPatches, guarded, differs, skipped) : Promise.resolve([]),
          edited('items', cs.items),
          edited('canvases', cs.canvases),
          edited('canvasCards', cs.canvasCards),
          edited('labels', cs.labels),
          edited('recurrences', cs.recurrences),
          edited('recurrenceDays', cs.recurrenceDays),
          edited('canvasEdges', cs.canvasEdges),
          edited('assets', cs.assets),
        ]);
        const writes: Promise<unknown>[] = [];
        if (cs.documents?.length) writes.push(putDocs(cs.documents));
        if (created.length) writes.push(db.items.bulkPut(created as Item[]));
        if (items.length) writes.push(db.items.bulkPut(items));
        if (cs.documentLinks?.length) writes.push(db.item_documents.bulkPut(cs.documentLinks));
        if (canvases.length) writes.push(db.canvases.bulkPut(canvases as never));
        if (cards.length) writes.push(db.canvas_cards.bulkPut(cards as never));
        if (assets.length) writes.push(db.assets.bulkPut(assets as never));
        if (labels.length) writes.push(db.labels.bulkPut(labels as never));
        if (recurrences.length) writes.push(db.recurrences.bulkPut(recurrences as never));
        if (days.length) writes.push(db.recurrence_days.bulkPut(days as never));
        if (edges.length) writes.push(db.canvas_edges.bulkPut(edges as never));
        if (undo) writes.push(addUndo(undo, tab));
        await Promise.all(writes);
      });
      note({ records: heldOfChangeSet(cs).records, differs, ...(skipped.length ? { skipped } : {}) });
    },
    async putItems(items: Item[], write?: RowWrite<Item>) {
      await putRows(db.items, 'item', items, write);
    },
    async deleteItems(ids: Id[], write?: RemoveWrite<Item>) {
      const differs: HeldRecord[] = [];
      const skipped: HeldRecord[] = [];
      await db.transaction('rw', db.items, db.item_documents, async () => {
        const unchanged = await removable(db.items, 'item', ids, write?.guard, differs, skipped);
        // R14-WN1-B2: guarded, an item with a link the entry does not know stays – its links would go with it
        const own = new Set((write?.links ?? []).map((l) => linkId(l.itemId, l.documentId)));
        const guarded = byId(write?.guard);
        const gone = guarded.size ? withoutForeign('item', unchanged, await itemsWithForeignLinks(unchanged.filter((id) => guarded.has(id)), own), differs, skipped) : unchanged;
        await db.items.bulkDelete(gone);
        await db.item_documents.where('itemId').anyOf(gone).delete();
      });
      note({ records: recordsOf('item', ids), differs, ...(skipped.length ? { skipped } : {}) });
    },
    async putColumns(columns: Column[], write?: RowWrite<Column>) {
      await putRows(db.columns, 'column', columns, write);
    },
    async deleteColumn(id: Id, guard?: Column) {
      await removeOne(db.columns, 'column', id, guard);
    },
    async putTimeRanges(ranges: TimeRange[], write?: RowWrite<TimeRange>) {
      await putRows(db.time_ranges, 'timeRange', ranges, write);
    },
    async deleteTimeRange(id: Id, guard?: TimeRange) {
      await removeOne(db.time_ranges, 'timeRange', id, guard);
    },
    async putSettings(settings: Settings, write?: SettingsWrite) {
      const before = write?.before;
      if (!before) {
        await db.settings.put({ key: SETTINGS_KEY, value: JSON.stringify(settings) });
        note({ records: SETTINGS_RECORDS });
        return;
      }
      // r14-w1 (W1-2): only the keys this change made, on the stored settings – read and written in one transaction
      let differs = false;
      let skipped = false;
      await db.transaction('rw', db.settings, async () => {
        const raw = (await db.settings.get(SETTINGS_KEY))?.value;
        const out = settingsToStore(raw, before, settings, !!write.guarded);
        if (out) await db.settings.put({ key: SETTINGS_KEY, value: JSON.stringify(out) });
        const stored = mergeSettings(out ?? raw);
        differs = (Object.keys(settings) as (keyof Settings)[]).some((k) => JSON.stringify(stored[k]) !== JSON.stringify(settings[k]));
        // R14-W1-B4: guarded, a key another tab changed since stays
        skipped = !!write.guarded && guardSkips(mergeSettings(raw), before, settings);
      });
      note({ records: SETTINGS_RECORDS, ...(differs ? { differs: SETTINGS_RECORDS } : {}), ...(skipped ? { skipped: SETTINGS_RECORDS } : {}) });
    },
    async seedColumns(columns: Column[], ranges: TimeRange[]) {
      const written = await db.transaction('rw', db.columns, db.time_ranges, async () => {
        if ((await db.columns.count()) > 0) return { columns: false, ranges: false };
        await db.columns.bulkPut(columns);
        const withRanges = ranges.length > 0 && (await db.time_ranges.count()) === 0;
        if (withRanges) await db.time_ranges.bulkPut(ranges);
        return { columns: true, ranges: withRanges };
      });
      if (written.columns) {
        note({ records: [...recordsOf('column', columns.map((c) => c.id)), ...(written.ranges ? recordsOf('timeRange', ranges.map((t) => t.id)) : [])] });
      }
      return written.columns;
    },
    async readFlag(key: string) {
      return (await db.settings.get(key))?.value;
    },
    async writeFlag(key: string, value: string) {
      await db.settings.put({ key, value });
    },
    documents: {
      async get(id: Id) {
        return db.documents.get(id);
      },
      async put(doc: Document) {
        await db.transaction('rw', db.documents, db.document_meta, db.asset_refs, () => putDocs([doc]));
        note({ records: recordsOf('document', [doc.id]) });
      },
      async forItem(itemId: Id) {
        const links = await db.item_documents.where('itemId').equals(itemId).sortBy('sort');
        const docs = await db.documents.bulkGet(links.map((l) => l.documentId));
        return docs.filter((d): d is Document => !!d);
      },
      async linksFor(itemIds: Id[]) {
        if (itemIds.length === 0) return [];
        return db.item_documents.where('itemId').anyOf(itemIds).toArray();
      },
      async link(link: ItemDocument) {
        await db.item_documents.put(link);
        note({ records: recordsOf('itemDocument', [linkId(link.itemId, link.documentId)]) });
      },
      async unlink(itemId: Id, documentId: Id) {
        await db.item_documents.delete([itemId, documentId]);
        note({ records: recordsOf('itemDocument', [linkId(itemId, documentId)]) });
      },
      async delete(id: Id) {
        await repo.applyChangeSet({ deleteDocumentIds: [id] });
      },
      async list() {
        // count() reads no document (IndexedDB counts keys); the index rows carry no text; rows of another preview format are
        // rebuilt once (r12fs/fs10)
        const [count, metas, format] = await Promise.all([db.documents.count(), db.document_meta.toArray(), db.settings.get(META_FORMAT_FLAG)]);
        return metas.length === count && format?.value === String(META_FORMAT) ? metas : rebuildMeta();
      },
      async meta(id: Id) {
        return db.document_meta.get(id);
      },
      async plainTexts(page = {}) {
        const limit = page.limit ?? PLAIN_TEXT_PAGE;
        const range = page.after === undefined ? db.documents.toCollection() : db.documents.where(':id').above(page.after);
        const docs = await range.limit(limit).toArray();
        return docs.map((d) => ({ id: d.id, text: plainTextOf(d.markdown) }));
      },
      async itemsFor(documentId: Id) {
        return db.item_documents.where('documentId').equals(documentId).toArray();
      },
      async linksAll() {
        return db.item_documents.toArray();
      },
    },
    canvas: {
      async list() {
        return (await db.canvases.toArray()).sort(byOrderThenId);
      },
      async cards() {
        return db.canvas_cards.toArray();
      },
    },
    assets: {
      async get(id: Id) {
        return db.assets.get(id);
      },
      async list() {
        return db.assets.orderBy('id').toArray();
      },
      async refs() {
        return db.asset_refs.toArray();
      },
    },
    labels: {
      async list() {
        return (await db.labels.toArray()).sort(byOrderThenId);
      },
    },
    recurrences: {
      async list() {
        return db.recurrences.orderBy('id').toArray();
      },
      async days() {
        return db.recurrence_days.orderBy('id').toArray();
      },
    },
    canvasEdges: {
      async list() {
        return db.canvas_edges.orderBy('id').toArray();
      },
    },
    async readRecords(records) {
      const wanted = new Map<SyncEntity, Set<Id>>();
      for (const r of records) wanted.set(r.entity, (wanted.get(r.entity) ?? new Set()).add(r.id));
      const lists = Object.fromEntries(RECORD_ENTITIES.map((e) => [SYNC_LIST_OF[e], { put: [], remove: [] }])) as unknown as Record<string, TableDiff<unknown>>;
      const entities = RECORD_ENTITIES.filter((e) => wanted.has(e));
      const scope = [...entities.map((e) => db.table(TABLE_OF[e])), ...(wanted.has('settings') ? [db.settings] : [])];
      let settings: Settings | undefined;
      if (scope.length === 0) return { diff: { ...lists, settings: {}, changes: 0 } as unknown as SyncDataDiff };
      // one read transaction: the rows of all records as one state of the database
      await db.transaction('r', scope, async () => {
        await Promise.all([
          ...entities.map(async (entity) => {
            const ids = [...(wanted.get(entity) ?? [])];
            const keys = entity === 'itemDocument' ? ids.map((id) => splitLinkId(id)).filter((k): k is [Id, Id] => !!k) : ids;
            const rows = await db.table(TABLE_OF[entity]).bulkGet(keys);
            const out = lists[SYNC_LIST_OF[entity]];
            rows.forEach((row, i) => {
              const id = entity === 'itemDocument' ? linkId(...(keys[i] as [Id, Id])) : (keys[i] as Id);
              if (row) out.put.push(row);
              else out.remove.push(id);
            });
          }),
          wanted.has('settings') ? db.settings.get(SETTINGS_KEY).then((row) => (settings = mergeSettings(row?.value))) : Promise.resolve(),
        ]);
      });
      const changes = Object.values(lists).reduce((n, t) => n + t.put.length + t.remove.length, 0);
      return { diff: { ...lists, settings: {}, changes } as unknown as SyncDataDiff, ...(settings ? { settings } : {}) } satisfies StoredRecords;
    },
    undo: {
      async push(entry: UndoEntry) {
        const tab = await tabOf();
        await db.transaction('rw', db.undo_log, () => addUndo(entry, tab));
      },
      async pop() {
        // r14-w1 (W1-4): the newest row of THIS tab – never one of another tab
        const seqs = await ownSeqs();
        const tab = await tabOf();
        for (let i = seqs.length - 1; i >= 0; i -= 1) {
          const seq = seqs[i];
          ownUndo?.delete(seq);
          const row = await db.undo_log.get(seq);
          if (!row || row.tab !== tab) continue; // gone with an import of another tab
          await db.undo_log.delete(seq);
          return entryOf(row);
        }
        return undefined;
      },
      async replaceTop(entry: UndoEntry) {
        const seqs = await ownSeqs();
        const tab = await tabOf();
        const seq = seqs[seqs.length - 1];
        if (seq === undefined) return;
        await db.transaction('rw', db.undo_log, async () => {
          const last = await db.undo_log.get(seq);
          if (last?.id === entry.id && last.tab === tab) await db.undo_log.put({ ...undoRow(entry, tab), seq });
        });
      },
      async all() {
        // the load: this tab's rows, with the ones it takes (scanUndo)
        return (await scanUndo()).map(entryOf);
      },
      claimClosed,
      async trim(max: number) {
        // only this tab's rows, by the kept keys (runs after every action: never every entry with its payload)
        const seqs = await ownSeqs();
        if (seqs.length > max) {
          const surplus = seqs.slice(0, seqs.length - max);
          await db.undo_log.bulkDelete(surplus);
          for (const seq of surplus) ownUndo?.delete(seq);
        }
        await trimForeign(max);
      },
    },
    async exportJson() {
      const bundle: ExportBundle = {
        version: 1,
        exportedAt: Date.now(),
        // r13-s1b requirement 3: equal order by id, links by item, sort and document – the same file on every device
        columns: (await db.columns.toArray()).sort(byOrderThenId),
        timeRanges: (await db.time_ranges.toArray()).sort(byOrderThenId),
        // Perf-HUD ist gerätelokal (nur Entwicklung) und wandert nicht mit
        settings: { ...(await repo.loadMeta()).settings, hud: false },
        items: await db.items.toArray(),
        documents: await db.documents.toArray(),
        itemDocuments: (await db.item_documents.toArray()).sort(byItemThenLinkSort),
        canvases: await repo.canvas.list(),
        canvasCards: await db.canvas_cards.toArray(),
        assets: await repo.assets.list(),
        labels: await repo.labels.list(),
        recurrences: await repo.recurrences.list(),
        recurrenceDays: await repo.recurrences.days(),
        canvasEdges: await repo.canvasEdges.list(),
      };
      return JSON.stringify(bundle, null, 2);
    },
    async importJson(json: string) {
      // Erst vollständig prüfen (wirft), dann Löschen und Schreiben in EINER Transaktion — nie ein leerer Bestand bei Fehlern.
      const bundle = parseExportBundle(json);
      await db.transaction('rw', db.tables, async () => {
        for (const t of db.tables) await t.clear();
        await db.columns.bulkPut(bundle.columns);
        await db.time_ranges.bulkPut(bundle.timeRanges);
        await db.settings.put({ key: SETTINGS_KEY, value: JSON.stringify(bundle.settings) });
        await db.items.bulkPut(bundle.items);
        await putDocs(bundle.documents);
        // the index rows were just written in the current format: no rebuild on the next list
        await db.settings.put({ key: META_FORMAT_FLAG, value: String(META_FORMAT) });
        await db.item_documents.bulkPut(bundle.itemDocuments);
        await db.canvases.bulkPut(bundle.canvases);
        await db.canvas_cards.bulkPut(bundle.canvasCards);
        await db.assets.bulkPut(bundle.assets);
        await db.labels.bulkPut(bundle.labels);
        await db.recurrences.bulkPut(bundle.recurrences);
        await db.recurrence_days.bulkPut(bundle.recurrenceDays);
        await db.canvas_edges.bulkPut(bundle.canvasEdges);
      });
      ownUndo = new Set();
      note({ records: [], all: true });
    },
    async reset() {
      await db.transaction('rw', db.tables, async () => {
        for (const t of db.tables) await t.clear();
      });
      ownUndo = new Set();
      note({ records: [], all: true });
    },
    async countItems() {
      return db.items.count();
    },
  };
  return repo;
}
