// Repository auf expo-sqlite + Drizzle (iOS/Android). Schreibzugriffe sind synchron auf dem JS-Thread —
// im Perf-HUD messen, Ziel < 20 ms (Plan §5.7/§10.1).

import { and, asc, eq, gt, gte, inArray, is, lte, sql } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';

import type {
  Asset,
  AssetRef,
  Canvas,
  CanvasCard,
  CanvasEdge,
  Column,
  ColumnSlot,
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
import { metaOf } from '../domain/documents';
import { plainTextOf } from '../domain/markdownBlocks';
import { META_FORMAT } from '../domain/markdownPreview';
import { applyPatch } from '../domain/moveRules';
import { compareWeeks } from '../domain/isoWeek';
import { byItemThenLinkSort } from '../domain/order';
import { documentAssetRefs } from '../media/assets';
import { getDb, type NativeDb } from './db.native';
import { type ChangeSet, changeSetIsEmpty, type ExportBundle, mergeSettings, META_FORMAT_FLAG, normalizeDocument, parseExportBundle, type Repository, SETTINGS_KEY } from './repository';
import * as s from './schema';
import { deserializeUndoPayload, serializeUndoPayload } from './undo';

type ItemRow = typeof s.items.$inferSelect;

/** Höchstzahl Ids je `IN (…)`: weit unter SQLites Variablen-Grenze (ältere Builds 999). */
const SQL_IN_CHUNK = 500;

const undoRow = (entry: UndoEntry): typeof s.undoLog.$inferInsert => ({
  id: entry.id,
  at: entry.at,
  label: entry.label,
  patches: serializeUndoPayload(entry),
});

function rowToItem(r: ItemRow): Item {
  const item: Item = {
    id: r.id,
    title: r.title,
    columnId: r.columnId,
    week: r.week,
    sortKey: r.sortKey,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
  if (r.note != null) item.note = r.note;
  if (r.date != null) item.date = r.date;
  if (r.timeRangeId != null) item.timeRangeId = r.timeRangeId;
  if (r.start != null) item.start = r.start;
  if (r.end != null) item.end = r.end;
  if (r.slotId != null) item.slotId = r.slotId;
  if (r.doneAt != null) item.doneAt = r.doneAt;
  // r13-u5w1 (data stage v6)
  if (r.kind != null) item.kind = r.kind as Item['kind'];
  if (r.labelId != null) item.labelId = r.labelId;
  if (r.recurrenceId != null) item.recurrenceId = r.recurrenceId;
  // r13-g17 (sync schema 6, migration 0006)
  if (r.durationMin != null) item.durationMin = r.durationMin;
  return item;
}

function itemToRow(i: Item): typeof s.items.$inferInsert {
  return {
    id: i.id,
    title: i.title,
    note: i.note ?? null,
    columnId: i.columnId,
    week: i.week,
    date: i.date ?? null,
    timeRangeId: i.timeRangeId ?? null,
    start: i.start ?? null,
    end: i.end ?? null,
    sortKey: i.sortKey,
    slotId: i.slotId ?? null,
    doneAt: i.doneAt ?? null,
    kind: i.kind ?? null,
    labelId: i.labelId ?? null,
    recurrenceId: i.recurrenceId ?? null,
    durationMin: i.durationMin ?? null,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
  };
}

function rowToColumn(r: typeof s.columns.$inferSelect): Column {
  const column: Column = { id: r.id, name: r.name, colorKey: r.colorKey as Column['colorKey'], order: r.order, createdAt: r.createdAt, updatedAt: r.updatedAt };
  const slots = parseSlots(r.slots);
  if (slots.length > 0) column.slots = slots;
  if (r.slotMode != null) column.slotMode = r.slotMode as Column['slotMode'];
  return column;
}

/** Compartments from their JSON column (r12s/p13); unreadable or missing = none (a broken row never blocks the start). */
function parseSlots(json: string | null): ColumnSlot[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? (v as ColumnSlot[]) : [];
  } catch {
    return [];
  }
}

function columnToRow(c: Column): typeof s.columns.$inferInsert {
  return { id: c.id, name: c.name, colorKey: c.colorKey, order: c.order, slots: c.slots?.length ? JSON.stringify(c.slots) : null, slotMode: c.slotMode ?? null, createdAt: c.createdAt, updatedAt: c.updatedAt };
}

function rowToRange(r: typeof s.timeRanges.$inferSelect): TimeRange {
  const t: TimeRange = { id: r.id, name: r.name, from: r.from, to: r.to, order: r.order };
  if (r.colorKey) t.colorKey = r.colorKey as TimeRange['colorKey'];
  return t;
}

/** Document row → domain (r12c/p15b: kind always set by the column default, colour absent = NULL). */
function rowToDocument(r: typeof s.documents.$inferSelect): Document {
  const doc: Document = { id: r.id, title: r.title, markdown: r.markdown, kind: r.kind as Document['kind'], createdAt: r.createdAt, updatedAt: r.updatedAt };
  if (r.colorKey != null) doc.colorKey = r.colorKey as Document['colorKey'];
  return doc;
}

function documentToRow(d: Document): typeof s.documents.$inferInsert {
  const n = normalizeDocument(d);
  return { id: n.id, title: n.title, markdown: n.markdown, kind: n.kind, colorKey: n.colorKey ?? null, createdAt: n.createdAt, updatedAt: n.updatedAt };
}

function rowToMeta(r: typeof s.documentMeta.$inferSelect): DocumentMeta {
  const meta: DocumentMeta = { id: r.id, title: r.title, ownTitle: r.ownTitle, kind: r.kind as DocumentMeta['kind'], createdAt: r.createdAt, updatedAt: r.updatedAt, size: r.size, preview: r.preview };
  if (r.colorKey != null) meta.colorKey = r.colorKey as DocumentMeta['colorKey'];
  return meta;
}

function metaToRow(m: DocumentMeta): typeof s.documentMeta.$inferInsert {
  return { ...m, colorKey: m.colorKey ?? null };
}

/** Default page of plainTexts (r12c/p15b requirement 3: at most 100 documents per portion). */
const PLAIN_TEXT_PAGE = 100;

/** Pinboard row → domain (r12c/p17a: the category absent = NULL). */
function rowToCanvas(r: typeof s.canvases.$inferSelect): Canvas {
  const c: Canvas = { id: r.id, title: r.title, order: r.order, createdAt: r.createdAt, updatedAt: r.updatedAt };
  if (r.columnId != null) c.columnId = r.columnId;
  return c;
}

function canvasToRow(c: Canvas): typeof s.canvases.$inferInsert {
  return { id: c.id, title: c.title, order: c.order, columnId: c.columnId ?? null, createdAt: c.createdAt, updatedAt: c.updatedAt };
}

/** Card row → domain (r12c/p17a: height absent = NULL, collapsed as boolean). */
function rowToCard(r: typeof s.canvasCards.$inferSelect): CanvasCard {
  const card: CanvasCard = {
    id: r.id,
    canvasId: r.canvasId,
    kind: r.kind as CanvasCard['kind'],
    refId: r.refId,
    x: r.x,
    y: r.y,
    width: r.width,
    z: r.z,
    collapsed: r.collapsed,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
  if (r.height != null) card.height = r.height;
  if (r.shape != null) card.shape = r.shape as CanvasCard['shape'];
  return card;
}

function cardToRow(c: CanvasCard): typeof s.canvasCards.$inferInsert {
  return { id: c.id, canvasId: c.canvasId, kind: c.kind, refId: c.refId, x: c.x, y: c.y, width: c.width, height: c.height ?? null, z: c.z, collapsed: c.collapsed, shape: c.shape ?? null, createdAt: c.createdAt, updatedAt: c.updatedAt };
}

/** JSON text of a column → value; a broken or missing value is undefined (the record stays readable). */
function parseJsonColumn<T>(v: string | null): T | undefined {
  if (v == null) return undefined;
  try {
    return JSON.parse(v) as T;
  } catch {
    return undefined;
  }
}

/** Media row → domain (r13-s6: absent fields = NULL, preview and origin as JSON). */
function rowToAsset(r: typeof s.assets.$inferSelect): Asset {
  const a: Asset = { id: r.id, kind: r.kind as Asset['kind'], mime: r.mime, bytes: r.bytes, origin: parseJsonColumn<Asset['origin']>(r.origin) ?? { source: 'import' }, createdAt: r.createdAt, updatedAt: r.updatedAt };
  if (r.width != null) a.width = r.width;
  if (r.height != null) a.height = r.height;
  const preview = parseJsonColumn<Asset['preview']>(r.preview);
  if (preview) a.preview = preview;
  if (r.alt != null) a.alt = r.alt;
  return a;
}

function assetToRow(a: Asset): typeof s.assets.$inferInsert {
  return { id: a.id, kind: a.kind, mime: a.mime, bytes: a.bytes, width: a.width ?? null, height: a.height ?? null, preview: a.preview ? JSON.stringify(a.preview) : null, origin: JSON.stringify(a.origin), alt: a.alt ?? null, createdAt: a.createdAt, updatedAt: a.updatedAt };
}

/** Only the fields that are set: NULL → absent (the domain's optional fields). */
function present<T extends object>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== null && v !== undefined) out[k] = v;
  return out as T;
}

/** Label row → domain (r13-u5w1; r13-g17: shade NULL = absent). */
function rowToLabel(r: typeof s.labels.$inferSelect): Label {
  return present<Label>({ ...r });
}

function labelToRow(l: Label): typeof s.labels.$inferInsert {
  return { id: l.id, name: l.name, icon: l.icon, columnId: l.columnId ?? null, order: l.order, shade: l.shade ?? null, createdAt: l.createdAt, updatedAt: l.updatedAt };
}

/** Section row → domain (r13-u5w1): weekdays, pause and goal from JSON (a broken value is left out), counts as boolean. */
function rowToRecurrence(r: typeof s.recurrences.$inferSelect): Recurrence {
  return present<Recurrence>({
    ...r,
    weekdays: parseJsonColumn<Recurrence['weekdays']>(r.weekdays),
    pause: parseJsonColumn<Recurrence['pause']>(r.pause),
    goal: parseJsonColumn<Recurrence['goal']>(r.goal),
  });
}

function recurrenceToRow(r: Recurrence): typeof s.recurrences.$inferInsert {
  return {
    id: r.id,
    seriesId: r.seriesId,
    title: r.title,
    columnId: r.columnId,
    slotId: r.slotId ?? null,
    kind: r.kind ?? null,
    labelId: r.labelId ?? null,
    counts: r.counts ?? null,
    unit: r.unit,
    every: r.every,
    weekdays: r.weekdays ? JSON.stringify(r.weekdays) : null,
    timesPerWeek: r.timesPerWeek ?? null,
    monthBy: r.monthBy ?? null,
    from: r.from,
    until: r.until ?? null,
    count: r.count ?? null,
    pause: r.pause ? JSON.stringify(r.pause) : null,
    timeRangeId: r.timeRangeId ?? null,
    start: r.start ?? null,
    end: r.end ?? null,
    goal: r.goal ? JSON.stringify(r.goal) : null,
    note: r.note ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

/** Day entry row → domain (r13-u5w1): skipped as boolean. */
function rowToDay(r: typeof s.recurrenceDays.$inferSelect): RecurrenceDay {
  return present<RecurrenceDay>({ ...r });
}

function dayToRow(d: RecurrenceDay): typeof s.recurrenceDays.$inferInsert {
  return {
    id: d.id,
    seriesId: d.seriesId,
    key: d.key,
    doneAt: d.doneAt ?? null,
    skipped: d.skipped ?? null,
    movedDate: d.movedDate ?? null,
    movedStart: d.movedStart ?? null,
    movedEnd: d.movedEnd ?? null,
    movedTimeRangeId: d.movedTimeRangeId ?? null,
    updatedAt: d.updatedAt,
  };
}

/** Connection row → domain (r13-u5w1, Z0 data part). */
function rowToEdge(r: typeof s.canvasEdges.$inferSelect): CanvasEdge {
  return present<CanvasEdge>({ ...r });
}

function edgeToRow(e: CanvasEdge): typeof s.canvasEdges.$inferInsert {
  return { id: e.id, canvasId: e.canvasId, fromCardId: e.fromCardId, toCardId: e.toCardId, ends: e.ends, label: e.label ?? null, colorKey: e.colorKey ?? null, createdAt: e.createdAt, updatedAt: e.updatedAt };
}

type Tx = Parameters<Parameters<NativeDb['transaction']>[0]>[0];

export function createRepository(db: NativeDb = getDb()): Repository {
  const upsertColumns = (tx: Tx | NativeDb, columns: Column[]) => {
    for (const c of columns) {
      const row = columnToRow(c);
      tx.insert(s.columns).values(row).onConflictDoUpdate({ target: s.columns.id, set: row }).run();
    }
  };
  const upsertRanges = (tx: Tx | NativeDb, ranges: TimeRange[]) => {
    for (const r of ranges) {
      const row = { ...r, colorKey: r.colorKey ?? null };
      tx.insert(s.timeRanges).values(row).onConflictDoUpdate({ target: s.timeRanges.id, set: row }).run();
    }
  };
  const upsertItems = (tx: Tx | NativeDb, items: Item[]) => {
    for (const i of items) tx.insert(s.items).values(itemToRow(i)).onConflictDoUpdate({ target: s.items.id, set: itemToRow(i) }).run();
  };
  const putSettingsRow = (tx: Tx | NativeDb, key: string, value: string) => {
    const row = { key, value };
    tx.insert(s.settings).values(row).onConflictDoUpdate({ target: s.settings.key, set: row }).run();
  };
  /** A document and its index row (r12c/p15b: the row follows the document in the same transaction). */
  const upsertDocs = (tx: Tx | NativeDb, docs: Document[]) => {
    for (const d of docs) {
      const row = documentToRow(d);
      tx.insert(s.documents).values(row).onConflictDoUpdate({ target: s.documents.id, set: row }).run();
      const meta = metaToRow(metaOf(normalizeDocument(d)));
      tx.insert(s.documentMeta).values(meta).onConflictDoUpdate({ target: s.documentMeta.id, set: meta }).run();
      // r13-s6: its references to media anew from the text, in the same transaction
      tx.delete(s.assetRefs).where(and(eq(s.assetRefs.ownerKind, 'document'), eq(s.assetRefs.ownerId, d.id))).run();
      for (const ref of documentAssetRefs(d)) tx.insert(s.assetRefs).values(ref).onConflictDoNothing().run();
    }
  };
  const deleteDocs = (tx: Tx | NativeDb, ids: Id[]) => {
    for (let i = 0; i < ids.length; i += SQL_IN_CHUNK) {
      const chunk = ids.slice(i, i + SQL_IN_CHUNK);
      tx.delete(s.itemDocuments).where(inArray(s.itemDocuments.documentId, chunk)).run();
      tx.delete(s.documents).where(inArray(s.documents.id, chunk)).run();
      tx.delete(s.documentMeta).where(inArray(s.documentMeta.id, chunk)).run();
      tx.delete(s.assetRefs).where(and(eq(s.assetRefs.ownerKind, 'document'), inArray(s.assetRefs.ownerId, chunk))).run();
    }
  };
  const upsertAssets = (tx: Tx | NativeDb, list: Asset[]) => {
    for (const a of list) {
      const row = assetToRow(a);
      tx.insert(s.assets).values(row).onConflictDoUpdate({ target: s.assets.id, set: row }).run();
    }
  };
  const upsertCanvases = (tx: Tx | NativeDb, list: Canvas[]) => {
    for (const c of list) {
      const row = canvasToRow(c);
      tx.insert(s.canvases).values(row).onConflictDoUpdate({ target: s.canvases.id, set: row }).run();
    }
  };
  const upsertCards = (tx: Tx | NativeDb, list: CanvasCard[]) => {
    for (const c of list) {
      const row = cardToRow(c);
      tx.insert(s.canvasCards).values(row).onConflictDoUpdate({ target: s.canvasCards.id, set: row }).run();
    }
  };
  // r13-u5w1 (data stage v6)
  const upsertLabels = (tx: Tx | NativeDb, list: Label[]) => {
    for (const l of list) {
      const row = labelToRow(l);
      tx.insert(s.labels).values(row).onConflictDoUpdate({ target: s.labels.id, set: row }).run();
    }
  };
  const upsertRecurrences = (tx: Tx | NativeDb, list: Recurrence[]) => {
    for (const r of list) {
      const row = recurrenceToRow(r);
      tx.insert(s.recurrences).values(row).onConflictDoUpdate({ target: s.recurrences.id, set: row }).run();
    }
  };
  const upsertDays = (tx: Tx | NativeDb, list: RecurrenceDay[]) => {
    for (const d of list) {
      const row = dayToRow(d);
      tx.insert(s.recurrenceDays).values(row).onConflictDoUpdate({ target: s.recurrenceDays.id, set: row }).run();
    }
  };
  const upsertEdges = (tx: Tx | NativeDb, list: CanvasEdge[]) => {
    for (const e of list) {
      const row = edgeToRow(e);
      tx.insert(s.canvasEdges).values(row).onConflictDoUpdate({ target: s.canvasEdges.id, set: row }).run();
    }
  };
  /** Rows of one of the tables of data stage v6 by id, in chunks. */
  const deleteByIds = (tx: Tx, table: typeof s.labels | typeof s.recurrences | typeof s.recurrenceDays | typeof s.canvasEdges, ids: readonly Id[] | undefined) => {
    const list = ids ?? [];
    for (let i = 0; i < list.length; i += SQL_IN_CHUNK) tx.delete(table).where(inArray(table.id, list.slice(i, i + SQL_IN_CHUNK))).run();
  };
  /**
   * Every index row anew from the documents (right after the v3 migration the table is empty; rows of an older preview format) –
   * read once; the format mark goes in the same transaction (r12fs/fs10, W30).
   */
  const rebuildMeta = (): DocumentMeta[] => {
    let metas: DocumentMeta[] = [];
    db.transaction((tx) => {
      metas = tx.select().from(s.documents).all().map(rowToDocument).map(metaOf);
      tx.delete(s.documentMeta).run();
      for (const m of metas) tx.insert(s.documentMeta).values(metaToRow(m)).run();
      putSettingsRow(tx, META_FORMAT_FLAG, String(META_FORMAT));
    });
    return metas;
  };
  // every table of the schema (r12c/p15b, GEMEINSAM „Schema-Stufen“: the list is derived from schema.ts, so a later table is
  // cleared too; no foreign keys, so the order does not matter)
  const ALL_TABLES = (Object.values(s) as unknown[]).filter((v): v is SQLiteTable => is(v, SQLiteTable));
  const clearAll = (tx: Tx) => {
    for (const t of ALL_TABLES) tx.delete(t).run();
  };

  const repo: Repository = {
    async loadMeta() {
      // equal order by id (r13-s1b requirement 3)
      const columns = db.select().from(s.columns).orderBy(asc(s.columns.order), asc(s.columns.id)).all().map(rowToColumn);
      const timeRanges = db.select().from(s.timeRanges).orderBy(asc(s.timeRanges.order), asc(s.timeRanges.id)).all().map(rowToRange);
      const row = db.select().from(s.settings).where(eq(s.settings.key, SETTINGS_KEY)).get();
      return { columns, timeRanges, settings: mergeSettings(row?.value) };
    },
    async itemsInWeeks(from: IsoWeek, to: IsoWeek) {
      // ISO-Wochenstrings sortieren lexikografisch korrekt (YYYY-Www); zur Sicherheit nachfiltern.
      const rows = db.select().from(s.items).where(and(gte(s.items.week, from), lte(s.items.week, to))).all();
      return rows.map(rowToItem).filter((i) => compareWeeks(i.week, from) >= 0 && compareWeeks(i.week, to) <= 0);
    },
    async allItems() {
      return db.select().from(s.items).all().map(rowToItem);
    },
    async applyPatches(patches: Patch[], undo?: UndoEntry) {
      // Wie Dexie: der Fall „nur Element-Patches“ von applyChangeSet (Gleichschritt mit createRepository.ts)
      await repo.applyChangeSet({ itemPatches: patches }, undo);
    },
    async applyChangeSet(cs: ChangeSet, undo?: UndoEntry) {
      if (changeSetIsEmpty(cs) && !undo) return;
      // ONE Drizzle transaction (C-E12 (3)): a throwing statement rolls back every row of the set. Order as in Dexie: removals
      // first (links, items with their links, documents with their links and index rows), then documents, items, patches, links.
      db.transaction((tx) => {
        for (const l of cs.deleteDocumentLinks ?? []) {
          tx.delete(s.itemDocuments).where(and(eq(s.itemDocuments.itemId, l.itemId), eq(s.itemDocuments.documentId, l.documentId))).run();
        }
        const itemIds = cs.deleteItemIds ?? [];
        for (let i = 0; i < itemIds.length; i += SQL_IN_CHUNK) {
          const chunk = itemIds.slice(i, i + SQL_IN_CHUNK);
          tx.delete(s.items).where(inArray(s.items.id, chunk)).run();
          tx.delete(s.itemDocuments).where(inArray(s.itemDocuments.itemId, chunk)).run();
        }
        if (cs.deleteDocumentIds?.length) deleteDocs(tx, cs.deleteDocumentIds);
        // pinboards (r12c/p17a): cards, then pinboards with all their cards – removed before anything is written
        const cardIds = cs.deleteCanvasCardIds ?? [];
        for (let i = 0; i < cardIds.length; i += SQL_IN_CHUNK) tx.delete(s.canvasCards).where(inArray(s.canvasCards.id, cardIds.slice(i, i + SQL_IN_CHUNK))).run();
        const canvasIds = cs.deleteCanvasIds ?? [];
        for (let i = 0; i < canvasIds.length; i += SQL_IN_CHUNK) {
          const chunk = canvasIds.slice(i, i + SQL_IN_CHUNK);
          tx.delete(s.canvasCards).where(inArray(s.canvasCards.canvasId, chunk)).run();
          // r13-u5w1: a pinboard's connections go with it
          tx.delete(s.canvasEdges).where(inArray(s.canvasEdges.canvasId, chunk)).run();
          tx.delete(s.canvases).where(inArray(s.canvases.id, chunk)).run();
        }
        const assetIds = cs.deleteAssetIds ?? [];
        for (let i = 0; i < assetIds.length; i += SQL_IN_CHUNK) tx.delete(s.assets).where(inArray(s.assets.id, assetIds.slice(i, i + SQL_IN_CHUNK))).run();
        // r13-u5w1 (data stage v6): each table on its own
        deleteByIds(tx, s.labels, cs.deleteLabelIds);
        deleteByIds(tx, s.recurrences, cs.deleteRecurrenceIds);
        deleteByIds(tx, s.recurrenceDays, cs.deleteRecurrenceDayIds);
        deleteByIds(tx, s.canvasEdges, cs.deleteCanvasEdgeIds);
        if (cs.documents?.length) upsertDocs(tx, cs.documents);
        if (cs.items?.length) upsertItems(tx, cs.items);
        // Elemente gebündelt lesen, der Reihe nach verrechnen, einmal je Element schreiben
        const patches = cs.itemPatches ?? [];
        const ids = [...new Set(patches.map((p) => p.itemId))];
        const next = new Map<Id, Item>();
        for (let i = 0; i < ids.length; i += SQL_IN_CHUNK) {
          for (const row of tx.select().from(s.items).where(inArray(s.items.id, ids.slice(i, i + SQL_IN_CHUNK))).all()) {
            next.set(row.id, rowToItem(row));
          }
        }
        for (const p of patches) {
          const current = next.get(p.itemId);
          if (current) next.set(p.itemId, applyPatch(current, p.after));
        }
        for (const item of next.values()) tx.update(s.items).set(itemToRow(item)).where(eq(s.items.id, item.id)).run();
        for (const link of cs.documentLinks ?? []) {
          tx.insert(s.itemDocuments)
            .values(link)
            .onConflictDoUpdate({ target: [s.itemDocuments.itemId, s.itemDocuments.documentId], set: { sort: link.sort } })
            .run();
        }
        if (cs.canvases?.length) upsertCanvases(tx, cs.canvases);
        if (cs.canvasCards?.length) upsertCards(tx, cs.canvasCards);
        if (cs.assets?.length) upsertAssets(tx, cs.assets);
        if (cs.labels?.length) upsertLabels(tx, cs.labels);
        if (cs.recurrences?.length) upsertRecurrences(tx, cs.recurrences);
        if (cs.recurrenceDays?.length) upsertDays(tx, cs.recurrenceDays);
        if (cs.canvasEdges?.length) upsertEdges(tx, cs.canvasEdges);
        if (undo) tx.insert(s.undoLog).values(undoRow(undo)).run();
      });
    },
    async putItems(items: Item[]) {
      db.transaction((tx) => upsertItems(tx, items));
    },
    async deleteItems(ids: Id[]) {
      if (ids.length === 0) return;
      db.transaction((tx) => {
        tx.delete(s.items).where(inArray(s.items.id, ids)).run();
        tx.delete(s.itemDocuments).where(inArray(s.itemDocuments.itemId, ids)).run();
      });
    },
    async putColumns(columns: Column[]) {
      db.transaction((tx) => upsertColumns(tx, columns));
    },
    async deleteColumn(id: Id) {
      db.delete(s.columns).where(eq(s.columns.id, id)).run();
    },
    async putTimeRanges(ranges: TimeRange[]) {
      db.transaction((tx) => upsertRanges(tx, ranges));
    },
    async deleteTimeRange(id: Id) {
      db.delete(s.timeRanges).where(eq(s.timeRanges.id, id)).run();
    },
    async putSettings(settings: Settings) {
      putSettingsRow(db, SETTINGS_KEY, JSON.stringify(settings));
    },
    async readFlag(key: string) {
      return db.select().from(s.settings).where(eq(s.settings.key, key)).get()?.value;
    },
    async writeFlag(key: string, value: string) {
      putSettingsRow(db, key, value);
    },
    documents: {
      async get(id: Id) {
        const row = db.select().from(s.documents).where(eq(s.documents.id, id)).get();
        return row ? rowToDocument(row) : undefined;
      },
      async put(doc: Document) {
        db.transaction((tx) => upsertDocs(tx, [doc]));
      },
      async forItem(itemId: Id) {
        const links = db.select().from(s.itemDocuments).where(eq(s.itemDocuments.itemId, itemId)).orderBy(asc(s.itemDocuments.sort), asc(s.itemDocuments.documentId)).all();
        const out: Document[] = [];
        for (const l of links) {
          const d = db.select().from(s.documents).where(eq(s.documents.id, l.documentId)).get();
          if (d) out.push(rowToDocument(d));
        }
        return out;
      },
      async linksFor(itemIds: Id[]) {
        if (itemIds.length === 0) return [];
        return db.select().from(s.itemDocuments).where(inArray(s.itemDocuments.itemId, itemIds)).all();
      },
      async link(link: ItemDocument) {
        db.insert(s.itemDocuments)
          .values(link)
          .onConflictDoUpdate({ target: [s.itemDocuments.itemId, s.itemDocuments.documentId], set: { sort: link.sort } })
          .run();
      },
      async unlink(itemId: Id, documentId: Id) {
        db.delete(s.itemDocuments).where(and(eq(s.itemDocuments.itemId, itemId), eq(s.itemDocuments.documentId, documentId))).run();
      },
      async delete(id: Id) {
        db.transaction((tx) => deleteDocs(tx, [id]));
      },
      async list() {
        // the counts read no text; right after the v3 migration the index is empty and is filled here once, rows of another
        // preview format are rebuilt once (r12fs/fs10)
        const docs = db.select({ n: sql<number>`count(*)` }).from(s.documents).get()?.n ?? 0;
        const metas = db.select().from(s.documentMeta).all().map(rowToMeta);
        const format = db.select().from(s.settings).where(eq(s.settings.key, META_FORMAT_FLAG)).get()?.value;
        return metas.length === docs && format === String(META_FORMAT) ? metas : rebuildMeta();
      },
      async meta(id: Id) {
        const row = db.select().from(s.documentMeta).where(eq(s.documentMeta.id, id)).get();
        return row ? rowToMeta(row) : undefined;
      },
      async plainTexts(page = {}) {
        const limit = page.limit ?? PLAIN_TEXT_PAGE;
        const base = db.select({ id: s.documents.id, markdown: s.documents.markdown }).from(s.documents);
        const rows = (page.after === undefined ? base : base.where(gt(s.documents.id, page.after))).orderBy(asc(s.documents.id)).limit(limit).all();
        return rows.map((r) => ({ id: r.id, text: plainTextOf(r.markdown) }));
      },
      async itemsFor(documentId: Id) {
        return db.select().from(s.itemDocuments).where(eq(s.itemDocuments.documentId, documentId)).all();
      },
      async linksAll() {
        return db.select().from(s.itemDocuments).all();
      },
    },
    canvas: {
      async list() {
        return db.select().from(s.canvases).orderBy(asc(s.canvases.order), asc(s.canvases.id)).all().map(rowToCanvas);
      },
      async cards() {
        return db.select().from(s.canvasCards).all().map(rowToCard);
      },
    },
    assets: {
      async get(id: Id) {
        const row = db.select().from(s.assets).where(eq(s.assets.id, id)).get();
        return row ? rowToAsset(row) : undefined;
      },
      async list() {
        return db.select().from(s.assets).orderBy(asc(s.assets.id)).all().map(rowToAsset);
      },
      async refs(): Promise<AssetRef[]> {
        return db.select().from(s.assetRefs).all().map((r) => ({ ownerKind: r.ownerKind as AssetRef['ownerKind'], ownerId: r.ownerId, assetId: r.assetId }));
      },
    },
    labels: {
      async list() {
        return db.select().from(s.labels).orderBy(asc(s.labels.order), asc(s.labels.id)).all().map(rowToLabel);
      },
    },
    recurrences: {
      async list() {
        return db.select().from(s.recurrences).orderBy(asc(s.recurrences.id)).all().map(rowToRecurrence);
      },
      async days() {
        return db.select().from(s.recurrenceDays).orderBy(asc(s.recurrenceDays.id)).all().map(rowToDay);
      },
    },
    canvasEdges: {
      async list() {
        return db.select().from(s.canvasEdges).orderBy(asc(s.canvasEdges.id)).all().map(rowToEdge);
      },
    },
    undo: {
      async push(entry: UndoEntry) {
        db.insert(s.undoLog).values(undoRow(entry)).run();
      },
      async pop() {
        const last = db.select().from(s.undoLog).orderBy(sql`${s.undoLog.seq} desc`).limit(1).get();
        if (!last) return undefined;
        db.delete(s.undoLog).where(eq(s.undoLog.seq, last.seq)).run();
        return { id: last.id, at: last.at, label: last.label, ...deserializeUndoPayload(last.patches) };
      },
      async replaceTop(entry: UndoEntry) {
        const last = db.select({ seq: s.undoLog.seq, id: s.undoLog.id }).from(s.undoLog).orderBy(sql`${s.undoLog.seq} desc`).limit(1).get();
        if (last?.id !== entry.id) return;
        const { label, at, patches } = undoRow(entry);
        db.update(s.undoLog).set({ label, at, patches }).where(eq(s.undoLog.seq, last.seq)).run();
      },
      async all() {
        return db
          .select()
          .from(s.undoLog)
          .orderBy(asc(s.undoLog.seq))
          .all()
          .map((r) => ({ id: r.id, at: r.at, label: r.label, ...deserializeUndoPayload(r.patches) }));
      },
      async trim(max: number) {
        // Zählen, dann nur die ältesten Schlüssel holen (wie Dexie)
        const count = db.select({ n: sql<number>`count(*)` }).from(s.undoLog).get()?.n ?? 0;
        if (count <= max) return;
        const surplus = db
          .select({ seq: s.undoLog.seq })
          .from(s.undoLog)
          .orderBy(asc(s.undoLog.seq))
          .limit(count - max)
          .all()
          .map((r) => r.seq);
        db.delete(s.undoLog).where(inArray(s.undoLog.seq, surplus)).run();
      },
    },
    async exportJson() {
      const meta = await repo.loadMeta();
      const bundle: ExportBundle = {
        version: 1,
        exportedAt: Date.now(),
        columns: meta.columns,
        timeRanges: meta.timeRanges,
        // Perf-HUD ist gerätelokal (nur Entwicklung) und wandert nicht mit
        settings: { ...meta.settings, hud: false },
        items: await repo.allItems(),
        documents: db.select().from(s.documents).all().map(rowToDocument),
        itemDocuments: db.select().from(s.itemDocuments).all().sort(byItemThenLinkSort),
        canvases: await repo.canvas.list(),
        canvasCards: await repo.canvas.cards(),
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
      db.transaction((tx) => {
        clearAll(tx);
        upsertColumns(tx, bundle.columns);
        upsertRanges(tx, bundle.timeRanges);
        putSettingsRow(tx, SETTINGS_KEY, JSON.stringify(bundle.settings));
        upsertItems(tx, bundle.items);
        upsertDocs(tx, bundle.documents);
        // the index rows were just written in the current format: no rebuild on the next list
        putSettingsRow(tx, META_FORMAT_FLAG, String(META_FORMAT));
        for (const l of bundle.itemDocuments) tx.insert(s.itemDocuments).values(l).run();
        upsertCanvases(tx, bundle.canvases);
        upsertCards(tx, bundle.canvasCards);
        upsertAssets(tx, bundle.assets);
        upsertLabels(tx, bundle.labels);
        upsertRecurrences(tx, bundle.recurrences);
        upsertDays(tx, bundle.recurrenceDays);
        upsertEdges(tx, bundle.canvasEdges);
      });
    },
    async reset() {
      db.transaction((tx) => clearAll(tx));
    },
    async countItems() {
      const r = db.select({ n: sql<number>`count(*)` }).from(s.items).get();
      return r?.n ?? 0;
    },
  };
  return repo;
}
