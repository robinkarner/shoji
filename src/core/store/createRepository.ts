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
import { type AppDb, getDb, type UndoRow } from './db';
import { type ChangeSet, changeSetIsEmpty, changeSetTables, type ExportBundle, mergeSettings, META_FORMAT_FLAG, parseExportBundle, type Repository, SETTINGS_KEY } from './repository';
import { deserializeUndoPayload, serializeUndoPayload } from './undo';

const undoRow = (entry: UndoEntry): UndoRow => ({ id: entry.id, at: entry.at, label: entry.label, patches: serializeUndoPayload(entry) });

/** Default page of plainTexts (r12c/p15b requirement 3: at most 100 documents per portion). */
const PLAIN_TEXT_PAGE = 100;


export function createRepository(db: AppDb = getDb()): Repository {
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

  /** Item patches on the stored items: one read, then the rows to write (several patches on one item in order). */
  const patchedItems = async (patches: Patch[]): Promise<Item[]> => {
    const ids = [...new Set(patches.map((p) => p.itemId))];
    if (ids.length === 0) return [];
    const rows = await db.items.bulkGet(ids);
    const next = new Map<Id, Item>();
    rows.forEach((row) => {
      if (row) next.set(row.id, row);
    });
    for (const p of patches) {
      const current = next.get(p.itemId);
      if (current) next.set(p.itemId, applyPatch(current, p.after));
    }
    return [...next.values()];
  };

  const repo: Repository = {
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
      // ONE transaction: a failing request anywhere aborts it and nothing of the set stays (C-E12 (3)). Removals first, then the
      // writes issued together (IndexedDB runs the requests of a transaction in order; every await would be a round trip).
      await db.transaction('rw', tables, async () => {
        const removals: Promise<unknown>[] = [];
        if (cs.deleteDocumentLinks?.length) removals.push(db.item_documents.bulkDelete(cs.deleteDocumentLinks.map((l) => [l.itemId, l.documentId] as [string, string])));
        if (cs.deleteItemIds?.length) {
          removals.push(db.items.bulkDelete(cs.deleteItemIds), db.item_documents.where('itemId').anyOf(cs.deleteItemIds).delete());
        }
        if (cs.deleteDocumentIds?.length) {
          const ids = cs.deleteDocumentIds;
          removals.push(
            db.item_documents.where('documentId').anyOf(ids).delete(),
            db.documents.bulkDelete(ids),
            db.document_meta.bulkDelete(ids),
            db.asset_refs.where('[ownerKind+ownerId]').anyOf(ids.map((id) => ['document', id])).delete(),
          );
        }
        if (cs.deleteCanvasCardIds?.length) removals.push(db.canvas_cards.bulkDelete(cs.deleteCanvasCardIds));
        if (cs.deleteCanvasIds?.length) {
          // r13-u5w1: a pinboard's connections go with it, like its cards
          removals.push(
            db.canvas_cards.where('canvasId').anyOf(cs.deleteCanvasIds).delete(),
            db.canvas_edges.where('canvasId').anyOf(cs.deleteCanvasIds).delete(),
            db.canvases.bulkDelete(cs.deleteCanvasIds),
          );
        }
        if (cs.deleteAssetIds?.length) removals.push(db.assets.bulkDelete(cs.deleteAssetIds));
        // r13-u5w1 (data stage v6): each table on its own
        if (cs.deleteLabelIds?.length) removals.push(db.labels.bulkDelete(cs.deleteLabelIds));
        if (cs.deleteRecurrenceIds?.length) removals.push(db.recurrences.bulkDelete(cs.deleteRecurrenceIds));
        if (cs.deleteRecurrenceDayIds?.length) removals.push(db.recurrence_days.bulkDelete(cs.deleteRecurrenceDayIds));
        if (cs.deleteCanvasEdgeIds?.length) removals.push(db.canvas_edges.bulkDelete(cs.deleteCanvasEdgeIds));
        await Promise.all(removals);
        const items = cs.itemPatches?.length ? await patchedItems(cs.itemPatches) : [];
        const writes: Promise<unknown>[] = [];
        if (cs.documents?.length) writes.push(putDocs(cs.documents));
        if (cs.items?.length) writes.push(db.items.bulkPut(cs.items));
        if (items.length) writes.push(db.items.bulkPut(items));
        if (cs.documentLinks?.length) writes.push(db.item_documents.bulkPut(cs.documentLinks));
        if (cs.canvases?.length) writes.push(db.canvases.bulkPut(cs.canvases));
        if (cs.canvasCards?.length) writes.push(db.canvas_cards.bulkPut(cs.canvasCards));
        if (cs.assets?.length) writes.push(db.assets.bulkPut(cs.assets));
        if (cs.labels?.length) writes.push(db.labels.bulkPut(cs.labels));
        if (cs.recurrences?.length) writes.push(db.recurrences.bulkPut(cs.recurrences));
        if (cs.recurrenceDays?.length) writes.push(db.recurrence_days.bulkPut(cs.recurrenceDays));
        if (cs.canvasEdges?.length) writes.push(db.canvas_edges.bulkPut(cs.canvasEdges));
        if (undo) writes.push(db.undo_log.add(undoRow(undo)));
        await Promise.all(writes);
      });
    },
    async putItems(items: Item[]) {
      await db.items.bulkPut(items);
    },
    async deleteItems(ids: Id[]) {
      await db.transaction('rw', db.items, db.item_documents, async () => {
        await db.items.bulkDelete(ids);
        await db.item_documents.where('itemId').anyOf(ids).delete();
      });
    },
    async putColumns(columns: Column[]) {
      await db.columns.bulkPut(columns);
    },
    async deleteColumn(id: Id) {
      await db.columns.delete(id);
    },
    async putTimeRanges(ranges: TimeRange[]) {
      await db.time_ranges.bulkPut(ranges);
    },
    async deleteTimeRange(id: Id) {
      await db.time_ranges.delete(id);
    },
    async putSettings(settings: Settings) {
      await db.settings.put({ key: SETTINGS_KEY, value: JSON.stringify(settings) });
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
      },
      async unlink(itemId: Id, documentId: Id) {
        await db.item_documents.delete([itemId, documentId]);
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
    undo: {
      async push(entry: UndoEntry) {
        await db.undo_log.add(undoRow(entry));
      },
      async pop() {
        const last = await db.undo_log.orderBy('seq').last();
        if (!last) return undefined;
        await db.undo_log.delete(last.seq as number);
        return { id: last.id, at: last.at, label: last.label, ...deserializeUndoPayload(last.patches) };
      },
      async replaceTop(entry: UndoEntry) {
        await db.transaction('rw', db.undo_log, async () => {
          const last = await db.undo_log.orderBy('seq').last();
          if (last?.id === entry.id) await db.undo_log.put({ ...undoRow(entry), seq: last.seq });
        });
      },
      async all() {
        const rows = await db.undo_log.orderBy('seq').toArray();
        return rows.map((r) => ({ id: r.id, at: r.at, label: r.label, ...deserializeUndoPayload(r.patches) }));
      },
      async trim(max: number) {
        // Zählen statt alle Einträge samt Patches zu lesen (läuft nach jeder Aktion); nur die ältesten Schlüssel holen
        const count = await db.undo_log.count();
        if (count <= max) return;
        const surplus = await db.undo_log.orderBy('seq').limit(count - max).primaryKeys();
        await db.undo_log.bulkDelete(surplus as number[]);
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
    },
    async reset() {
      await db.transaction('rw', db.tables, async () => {
        for (const t of db.tables) await t.clear();
      });
    },
    async countItems() {
      return db.items.count();
    },
  };
  return repo;
}
