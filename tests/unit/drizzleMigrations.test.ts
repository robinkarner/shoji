// Smoke test of the native migrations (r12c/p15b requirement 1, L-19): the SQL files of drizzle/ run in the order of the journal
// on an in-memory SQLite (node:sqlite, built into Node 24 – no package), the way DbGate.native.tsx runs them on the device.
// Data of the first version stays through every later migration, new columns and tables are there (with their defaults), the
// tables at the end are exactly those of src/core/store/schema.ts, and drizzle/migrations.js carries every journal entry.
// Not covered: useMigrations itself and createRepository.native.ts (contract test against the native adapter: Los E, BR-20 (a)).

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import * as schema from '../../src/core/store/schema';

type Row = Record<string, unknown>;
interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): { all(...params: unknown[]): Row[]; run(...params: unknown[]): unknown };
  close(): void;
}

/** node:sqlite when this Node has it (22.5+); older Node skips the suite with a note instead of failing. */
function loadSqlite(): { DatabaseSync: new (path: string) => SqliteDb } | undefined {
  try {
    return createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: new (path: string) => SqliteDb };
  } catch {
    return undefined;
  }
}
const sqlite = loadSqlite();

const drizzleDir = fileURLToPath(new URL('../../drizzle/', import.meta.url));
const journal = JSON.parse(readFileSync(`${drizzleDir}meta/_journal.json`, 'utf8')) as { entries: { idx: number; tag: string }[] };
const statementsOf = (tag: string) =>
  readFileSync(`${drizzleDir}${tag}.sql`, 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean);

const T0 = 1_760_000_000_000;

/** Rows of the first version (written right after 0000): one per table, documents with Markdown and an umlaut. */
const V1_ROWS: Record<string, Row[]> = {
  columns: [{ id: 'c1', name: 'Arbeit', color_key: 'blue', order: 0, created_at: T0, updated_at: T0 }],
  time_ranges: [{ id: 'r1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0, color_key: null }],
  items: [{ id: 'i1', title: 'Bericht', note: null, column_id: 'c1', week: '2026-W41', date: '2026-10-06', time_range_id: 'r1', start: null, end: null, sort_key: 'a0', done_at: null, created_at: T0, updated_at: T0 }],
  documents: [
    { id: 'd1', title: 'Notiz', markdown: '# Bericht\n- [ ] Zahlen für Übung', created_at: T0, updated_at: T0 },
    { id: 'd2', title: '', markdown: '', created_at: T0, updated_at: T0 + 1 },
  ],
  item_documents: [{ item_id: 'i1', document_id: 'd1', sort: 0 }],
  settings: [{ key: 'settings', value: '{"theme":"lite"}' }],
  undo_log: [{ seq: 1, id: 'u1', at: T0, label: 'Erledigt', patches: '{"patches":[]}' }],
};

/**
 * Rows of data stage v6 (r13-u5w1, migration 0005), written right after 0005 so the later migrations (r13-g17: 0006) lift them:
 * one per new table, without the columns of later stages.
 */
const V6_ROWS: Record<string, Row[]> = {
  labels: [{ id: 'l1', name: 'Wichtig', icon: 'star', column_id: 'c1', order: 0, created_at: T0, updated_at: T0 }],
  recurrences: [{ id: 'r1', series_id: 'r1', title: 'Laufen', column_id: 'c1', unit: 'week', every: 1, weekdays: '[1,3]', from: '2026-10-19', created_at: T0, updated_at: T0 }],
  recurrence_days: [{ id: 'r1~2026-10-19', series_id: 'r1', key: '2026-10-19', done_at: T0, updated_at: T0 }],
  canvas_edges: [{ id: 'canvas-allgemein~edge~0', canvas_id: 'canvas-allgemein', from_card_id: 'a', to_card_id: 'b', ends: 'end', created_at: T0, updated_at: T0 }],
};

const quote = (name: string) => `"${name}"`;

function insertRows(db: SqliteDb, table: string, rows: Row[]): void {
  for (const row of rows) {
    const keys = Object.keys(row);
    db.prepare(`INSERT INTO ${quote(table)} (${keys.map(quote).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k] as never));
  }
}

const tablesOf = (db: SqliteDb) =>
  db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all()
    .map((r) => String(r.name));

const columnInfo = (db: SqliteDb, table: string) => db.prepare(`PRAGMA table_info(${quote(table)})`).all() as { name: string; notnull: number; dflt_value: string | null }[];

/** Every row of the first version (or of `sample`) is still there with its values (later columns may be added beside them). */
function expectV1RowsKept(db: SqliteDb, after: string, sample: Record<string, Row[]> = V1_ROWS): void {
  for (const [table, rows] of Object.entries(sample)) {
    const now = db.prepare(`SELECT * FROM ${quote(table)}`).all();
    expect(now, `${table} after ${after}`).toHaveLength(rows.length);
    for (const row of rows) expect(now, `${table} after ${after}`).toContainEqual(expect.objectContaining(row));
  }
}

describe.skipIf(!sqlite)(`Drizzle migrations on node:sqlite (smoke test, r12c/p15b)${sqlite ? '' : ' – skipped: this Node has no node:sqlite (22.5 or newer needed)'}`, () => {
  it('every migration in journal order keeps the data of v1; new columns and tables appear with their defaults', () => {
    const db = new sqlite!.DatabaseSync(':memory:');
    try {
      const [first, ...later] = journal.entries;
      expect(first.idx).toBe(0);
      for (const stmt of statementsOf(first.tag)) db.exec(stmt);
      for (const [table, rows] of Object.entries(V1_ROWS)) insertRows(db, table, rows);
      expectV1RowsKept(db, first.tag);
      for (const entry of later) {
        for (const stmt of statementsOf(entry.tag)) db.exec(stmt);
        expectV1RowsKept(db, entry.tag);
        // data stage v6 (0005): the four new tables empty right after it; then its rows, which every later migration keeps
        if (entry.idx === 5) {
          for (const table of Object.keys(V6_ROWS)) expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).all(), table).toEqual([{ n: 0 }]);
          for (const [table, rows] of Object.entries(V6_ROWS)) insertRows(db, table, rows);
        }
        if (entry.idx > 5) expectV1RowsKept(db, entry.tag, V6_ROWS);
      }
      // v2 (0001, r12s/p13): compartments – new nullable columns, old rows NULL
      expect(db.prepare('SELECT slots FROM columns').all()).toEqual([{ slots: null }]);
      expect(db.prepare('SELECT slot_id FROM items').all()).toEqual([{ slot_id: null }]);
      // v3 (0002, r12c/p15b): kind NOT NULL DEFAULT 'document' on every old document, colour NULL, the index table there (filled
      // by the native repository on its first list – the display title and the preview are computed in TypeScript)
      const kind = columnInfo(db, 'documents').find((c) => c.name === 'kind');
      expect(kind).toMatchObject({ notnull: 1, dflt_value: "'document'" });
      expect(db.prepare('SELECT id, kind, color_key FROM documents ORDER BY id').all()).toEqual([
        { id: 'd1', kind: 'document', color_key: null },
        { id: 'd2', kind: 'document', color_key: null },
      ]);
      expect(db.prepare('SELECT count(*) AS n FROM document_meta').all()).toEqual([{ n: 0 }]);
      insertRows(db, 'documents', [{ id: 'd3', title: 'Einkauf', markdown: '- Äpfel', kind: 'note', color_key: 'green', created_at: T0, updated_at: T0 }]);
      expect(db.prepare(`SELECT kind, color_key FROM documents WHERE id = 'd3'`).all()).toEqual([{ kind: 'note', color_key: 'green' }]);
      // a document without kind (an insert that leaves the column out) gets the default
      db.exec(`INSERT INTO documents (id, title, markdown, created_at, updated_at) VALUES ('d4', '', 'x', ${T0}, ${T0})`);
      expect(db.prepare(`SELECT kind FROM documents WHERE id = 'd4'`).all()).toEqual([{ kind: 'document' }]);
      // v4 (0003, r12c/p17a): pinboards and cards – both tables empty after the migration (the store creates „Allgemein“);
      // collapsed defaults to 0, height may be NULL, the pair index (canvas_id, ref_id) exists
      expect(db.prepare('SELECT count(*) AS n FROM canvases').all()).toEqual([{ n: 0 }]);
      expect(db.prepare('SELECT count(*) AS n FROM canvas_cards').all()).toEqual([{ n: 0 }]);
      insertRows(db, 'canvases', [{ id: 'canvas-allgemein', title: 'Allgemein', order: 0, column_id: null, created_at: T0, updated_at: T0 }]);
      db.exec(`INSERT INTO canvas_cards (id, canvas_id, kind, ref_id, x, y, width, z, created_at, updated_at) VALUES ('canvas-allgemein~doc~d3', 'canvas-allgemein', 'note', 'd3', 16, -8, 240, 'a0', ${T0}, ${T0})`);
      expect(db.prepare('SELECT collapsed, height FROM canvas_cards').all()).toEqual([{ collapsed: 0, height: null }]);
      const indexes = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'canvas_cards' ORDER BY name`).all().map((r) => String(r.name));
      expect(indexes).toEqual(expect.arrayContaining(['canvas_cards_canvas', 'canvas_cards_canvas_ref', 'canvas_cards_ref']));
      // v5 (0004, r13-s6): media records and their references – both empty after the migration (the native repository writes
      // the references with each document); NULL for the optional fields, the key over (owner_kind, owner_id, asset_id)
      expect(db.prepare('SELECT count(*) AS n FROM assets').all()).toEqual([{ n: 0 }]);
      expect(db.prepare('SELECT count(*) AS n FROM asset_refs').all()).toEqual([{ n: 0 }]);
      const photo = `sha256-${'a'.repeat(64)}`;
      db.exec(`INSERT INTO assets (id, kind, mime, bytes, origin, created_at, updated_at) VALUES ('${photo}', 'image', 'image/jpeg', 1000, '{"source":"paste"}', ${T0}, ${T0})`);
      expect(db.prepare('SELECT width, height, preview, alt FROM assets').all()).toEqual([{ width: null, height: null, preview: null, alt: null }]);
      insertRows(db, 'asset_refs', [{ owner_kind: 'document', owner_id: 'd1', asset_id: photo }]);
      expect(() => insertRows(db, 'asset_refs', [{ owner_kind: 'document', owner_id: 'd1', asset_id: photo }])).toThrow();
      const refIndexes = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'asset_refs' ORDER BY name`).all().map((r) => String(r.name));
      expect(refIndexes).toEqual(expect.arrayContaining(['asset_refs_asset', 'asset_refs_owner']));
      // v6 (0005, r13-u5w1, data stage v6): the new fields NULL on every old row (a task, „Eigene“ compartments, a rectangle),
      // the four new tables empty right after it (checked in the loop), the index of an item's series there
      expect(db.prepare('SELECT kind, label_id, recurrence_id FROM items WHERE id = ?').all('i1')).toEqual([{ kind: null, label_id: null, recurrence_id: null }]);
      expect(db.prepare('SELECT slot_mode FROM columns').all()).toEqual([{ slot_mode: null }]);
      expect(db.prepare('SELECT shape FROM canvas_cards').all()).toEqual([{ shape: null }]);
      expect(db.prepare('SELECT counts, until, count, pause, goal FROM recurrences').all()).toEqual([{ counts: null, until: null, count: null, pause: null, goal: null }]);
      expect(db.prepare('SELECT skipped, moved_date FROM recurrence_days').all()).toEqual([{ skipped: null, moved_date: null }]);
      const v6Indexes = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name`).all().map((r) => String(r.name));
      expect(v6Indexes).toEqual(expect.arrayContaining(['items_recurrence', 'labels_column', 'labels_order', 'recurrences_series', 'recurrences_column', 'recurrence_days_series', 'canvas_edges_canvas']));
      // sync schema 6 (0006, r13-g17): three nullable columns, NULL on every older row (no duration, the default shade, no
      // series note), no new index; written values read back
      expect(db.prepare('SELECT duration_min FROM items').all()).toEqual([{ duration_min: null }]);
      expect(db.prepare('SELECT shade FROM labels').all()).toEqual([{ shade: null }]);
      expect(db.prepare('SELECT note FROM recurrences').all()).toEqual([{ note: null }]);
      db.exec(`UPDATE items SET duration_min = 45 WHERE id = 'i1'`);
      db.exec(`UPDATE labels SET shade = 7 WHERE id = 'l1'`);
      db.exec(`UPDATE recurrences SET note = 'Laufschuhe – Übung' WHERE id = 'r1'`);
      expect(db.prepare('SELECT duration_min FROM items').all()).toEqual([{ duration_min: 45 }]);
      expect(db.prepare('SELECT shade FROM labels').all()).toEqual([{ shade: 7 }]);
      expect(db.prepare('SELECT note FROM recurrences').all()).toEqual([{ note: 'Laufschuhe – Übung' }]);
      const g17 = journal.entries.find((e) => e.idx === 6)!;
      expect(statementsOf(g17.tag).map((s) => s.replace(/\s+/g, ' '))).toEqual([
        'ALTER TABLE `items` ADD `duration_min` integer;',
        'ALTER TABLE `labels` ADD `shade` integer;',
        'ALTER TABLE `recurrences` ADD `note` text;',
      ]);
    } finally {
      db.close();
    }
  });

  it('the tables and columns after the last migration are exactly those of schema.ts', () => {
    const db = new sqlite!.DatabaseSync(':memory:');
    try {
      for (const entry of journal.entries) for (const stmt of statementsOf(entry.tag)) db.exec(stmt);
      const drizzleTables = (Object.values(schema) as unknown[]).filter((v): v is SQLiteTable => is(v, SQLiteTable));
      expect(tablesOf(db)).toEqual(drizzleTables.map((t) => getTableName(t)).sort());
      for (const table of drizzleTables) {
        const expected = Object.values(getTableColumns(table))
          .map((c) => c.name)
          .sort();
        expect(columnInfo(db, getTableName(table)).map((c) => c.name).sort(), getTableName(table)).toEqual(expected);
      }
    } finally {
      db.close();
    }
  });

  it('drizzle/migrations.js imports and runs every journal entry, in order', () => {
    const js = readFileSync(`${drizzleDir}migrations.js`, 'utf8');
    for (const entry of journal.entries) {
      const key = `m${String(entry.idx).padStart(4, '0')}`;
      expect(js, entry.tag).toContain(`import ${key} from './${entry.tag}.sql';`);
      expect(js, entry.tag).toMatch(new RegExp(`migrations:\\s*{[^}]*\\b${key}\\b`));
    }
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, i) => i));
  });
});

