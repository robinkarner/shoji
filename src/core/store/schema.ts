// Drizzle-Schema (nativ, expo-sqlite). Die Dexie-Variante in db.ts muss dieselbe Tabellenliste tragen (Test §11).

import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const items = sqliteTable(
  'items',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    note: text('note'),
    columnId: text('column_id').notNull(),
    week: text('week').notNull(),
    date: text('date'),
    timeRangeId: text('time_range_id'),
    start: text('start'),
    end: text('end'),
    sortKey: text('sort_key').notNull(),
    slotId: text('slot_id'), // r12s/p13: explicit compartment of the item's column
    doneAt: integer('done_at'),
    kind: text('kind'), // r13-u5w1: 'event' = appointment; null = task
    labelId: text('label_id'), // r13-u5w1: label of the item
    recurrenceId: text('recurrence_id'), // r13-u5w1: series of a week item
    durationMin: integer('duration_min'), // r13-g17: estimated duration without a clock time (5–1439); null = none
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('items_week_column').on(t.week, t.columnId), index('items_date').on(t.date), index('items_recurrence').on(t.recurrenceId)],
);

export const columns = sqliteTable('columns', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  colorKey: text('color_key').notNull(),
  order: integer('order').notNull(),
  slots: text('slots'), // r12s/p13: compartments as JSON (ColumnSlot[]); null = none
  slotMode: text('slot_mode'), // r13-u5w1: 'weekdays' | 'stages' (r13-g17: | 'today'); null = „Eigene“
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const timeRanges = sqliteTable('time_ranges', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  from: text('from').notNull(),
  to: text('to').notNull(),
  order: integer('order').notNull(),
  colorKey: text('color_key'),
});

export const documents = sqliteTable('documents', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  markdown: text('markdown').notNull(),
  kind: text('kind').notNull().default('document'), // r12c/p15b: 'note' | 'document'; old rows get 'document'
  colorKey: text('color_key'), // r12c/p15b: colour of a note
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

/**
 * Derived library index (r12c/p15b requirement 2): one row per document (metaOf), written in the same transaction as the
 * document; never synced, never exported, not in a backup. The native repository fills missing rows itself (the migration
 * creates the table empty – the display title and the preview are computed in TypeScript).
 */
export const documentMeta = sqliteTable(
  'document_meta',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    ownTitle: text('own_title').notNull(),
    kind: text('kind').notNull(),
    colorKey: text('color_key'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    size: integer('size').notNull(),
    preview: text('preview').notNull(),
  },
  (t) => [index('document_meta_kind').on(t.kind), index('document_meta_updated').on(t.updatedAt)],
);

export const itemDocuments = sqliteTable(
  'item_documents',
  {
    itemId: text('item_id').notNull(),
    documentId: text('document_id').notNull(),
    sort: integer('sort').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.documentId] })],
);

/** Pinboards (r12c/p17a): the default one „Allgemein“ has the fixed id `canvas-allgemein`; `column_id` = pinboard of a category. */
export const canvases = sqliteTable(
  'canvases',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    order: integer('order').notNull(),
    columnId: text('column_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('canvases_order').on(t.order)],
);

/**
 * Cards on a pinboard (r12c/p17a): the id is `${canvas_id}~${target}~${ref_id}` (deterministic, one card per target and
 * pinboard); `height` NULL = height from the content; `collapsed` 0/1.
 */
export const canvasCards = sqliteTable(
  'canvas_cards',
  {
    id: text('id').primaryKey(),
    canvasId: text('canvas_id').notNull(),
    kind: text('kind').notNull(),
    refId: text('ref_id').notNull(),
    x: integer('x').notNull(),
    y: integer('y').notNull(),
    width: integer('width').notNull(),
    height: integer('height'),
    z: text('z').notNull(),
    collapsed: integer('collapsed', { mode: 'boolean' }).notNull().default(false),
    shape: text('shape'), // r13-u5w1 (Z-E9): a note's shape; null = as today
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('canvas_cards_canvas').on(t.canvasId), index('canvas_cards_ref').on(t.refId), index('canvas_cards_canvas_ref').on(t.canvasId, t.refId)],
);

/**
 * Media records (r13-s6, ADR 0016): the id is the content hash `sha256-<hex>` of the stored bytes; the bytes themselves never lie
 * here – they are files under the documents folder (`assets/<id>.<ending>`, previews apart). `preview` and `origin` are JSON.
 */
export const assets = sqliteTable(
  'assets',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    mime: text('mime').notNull(),
    bytes: integer('bytes').notNull(),
    width: integer('width'),
    height: integer('height'),
    preview: text('preview'), // JSON { mime, bytes, width, height }
    origin: text('origin').notNull(), // JSON { source, name?, originalBytes?, originalMime? }
    alt: text('alt'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('assets_kind').on(t.kind), index('assets_created').on(t.createdAt)],
);

/**
 * Derived references to media (r13-s6): one row per owner (a document by its links, later an image card) and medium, written in
 * the same transaction as the owner; never synced, never exported, not in a backup (like document_meta).
 */
export const assetRefs = sqliteTable(
  'asset_refs',
  {
    ownerKind: text('owner_kind').notNull(),
    ownerId: text('owner_id').notNull(),
    assetId: text('asset_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerKind, t.ownerId, t.assetId] }), index('asset_refs_asset').on(t.assetId), index('asset_refs_owner').on(t.ownerKind, t.ownerId)],
);

/** Labels (r13-u5w1, U-E11): app-wide, bound to a column (`column_id`; null = everywhere). */
export const labels = sqliteTable(
  'labels',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    icon: text('icon').notNull(),
    columnId: text('column_id'),
    order: integer('order').notNull(),
    shade: integer('shade'), // r13-g17: shade 1–10; null = the default
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('labels_column').on(t.columnId), index('labels_order').on(t.order)],
);

/**
 * Sections of a recurrence series (r13-u5w1, W-E1, W1 requirement 4): `series_id` = id of the first section; `weekdays`, `pause`
 * and `goal` as JSON; `counts` 0/1. Streak, record, rate and goal state are computed, never stored.
 */
export const recurrences = sqliteTable(
  'recurrences',
  {
    id: text('id').primaryKey(),
    seriesId: text('series_id').notNull(),
    title: text('title').notNull(),
    columnId: text('column_id').notNull(),
    slotId: text('slot_id'),
    kind: text('kind'),
    labelId: text('label_id'),
    counts: integer('counts', { mode: 'boolean' }),
    unit: text('unit').notNull(),
    every: integer('every').notNull(),
    weekdays: text('weekdays'), // JSON Weekday[]
    timesPerWeek: integer('times_per_week'),
    monthBy: text('month_by'),
    from: text('from').notNull(),
    until: text('until'),
    count: integer('count'),
    pause: text('pause'), // JSON { restUntil?, restCount? }
    timeRangeId: text('time_range_id'),
    start: text('start'),
    end: text('end'),
    goal: text('goal'), // JSON { target, since, by?, atGoal }
    note: text('note'), // r13-g17: the series' note (read on the first section only); null = none
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('recurrences_series').on(t.seriesId), index('recurrences_column').on(t.columnId)],
);

/** What happened on one day or week of a series (r13-u5w1, W-E1): id `<series_id>~<key>`; `skipped` 0/1. */
export const recurrenceDays = sqliteTable(
  'recurrence_days',
  {
    id: text('id').primaryKey(),
    seriesId: text('series_id').notNull(),
    key: text('key').notNull(),
    doneAt: integer('done_at'),
    skipped: integer('skipped', { mode: 'boolean' }),
    movedDate: text('moved_date'),
    movedStart: text('moved_start'),
    movedEnd: text('moved_end'),
    movedTimeRangeId: text('moved_time_range_id'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('recurrence_days_series').on(t.seriesId)],
);

/** Connections between pinboard cards (r13-u5w1, Z0 data part): id `<canvas_id>~edge~<hash of the pair>` (canvasEdgeId). */
export const canvasEdges = sqliteTable(
  'canvas_edges',
  {
    id: text('id').primaryKey(),
    canvasId: text('canvas_id').notNull(),
    fromCardId: text('from_card_id').notNull(),
    toCardId: text('to_card_id').notNull(),
    ends: text('ends').notNull(),
    label: text('label'),
    colorKey: text('color_key'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('canvas_edges_canvas').on(t.canvasId)],
);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(), // JSON
});

export const undoLog = sqliteTable('undo_log', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  id: text('id').notNull(),
  at: integer('at').notNull(),
  label: text('label').notNull(),
  patches: text('patches').notNull(), // JSON
});
