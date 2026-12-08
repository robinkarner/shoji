// r12s/p13 requirement 0 on iOS/Android (P13-B5) and the gate's message (P13-B4): which native migrations are pending, the raw
// SQLite rows turned into the backup bundle's records (and back through the import check), the readable reason of a failed
// backup, and the one-time notice after a lift.

import { getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';

import { makeSlot } from '../../src/core/domain/slots';
import { backupBundleFromTables, BUNDLE_DERIVED_TABLES, BUNDLE_LIST_OF_TABLE, BUNDLE_SIDE_TABLES } from '../../src/core/store/backup';
import { NATIVE_TABLES, nativeMigrationState, sqliteRowsToTables } from '../../src/core/store/nativeGate';
import { parseExportBundle, SETTINGS_KEY } from '../../src/core/store/repository';
import * as schema from '../../src/core/store/schema';
import { openThroughGate, readableGateReason, type UpgradeGatePorts } from '../../src/core/store/upgradeGate';
import { backupTimeLabel, noteUpgrade, takeUpgradeNotice, upgradeNoticeText } from '../../src/ui/common/upgradeNotice';

const WHENS = [1791487819540, 1792469634615];

describe('nativeMigrationState', () => {
  it('pending only when existing data lag behind the journal; a fresh database has nothing to back up', () => {
    expect(nativeMigrationState(null, WHENS)).toEqual({ from: 0, to: 2, pending: false });
    expect(nativeMigrationState(WHENS[0], WHENS)).toEqual({ from: 1, to: 2, pending: true });
    expect(nativeMigrationState(WHENS[1], WHENS)).toEqual({ from: 2, to: 2, pending: false });
    // a newer app wrote a later migration: nothing pending for this code
    expect(nativeMigrationState(WHENS[1] + 1000, WHENS)).toEqual({ from: 2, to: 2, pending: false });
    // a skipped version (v1 → v3)
    expect(nativeMigrationState(WHENS[0], [...WHENS, WHENS[1] + 5])).toEqual({ from: 1, to: 3, pending: true });
  });
});

describe('sqliteRowsToTables → backup bundle → import check', () => {
  it('snake_case to camelCase, NULL left out, the compartments parsed; settings and undo log as stored', () => {
    const slots = [makeSlot('s1', 'Mo')];
    const raw = {
      items: [{ id: 'i1', title: 'A', note: null, column_id: 'c1', week: '2026-W41', date: '2026-10-05', time_range_id: null, start: null, end: null, sort_key: 'a0', slot_id: null, done_at: null, created_at: 1, updated_at: 2 }],
      columns: [
        { id: 'c1', name: 'Arbeit', color_key: 'blue', order: 0, slots: JSON.stringify(slots), created_at: 1, updated_at: 1 },
        { id: 'c2', name: 'Alt', color_key: 'red', order: 1, slots: null, created_at: 1, updated_at: 1 },
        { id: 'c3', name: 'Kaputt', color_key: 'red', order: 2, slots: '{nope', created_at: 1, updated_at: 1 },
      ],
      time_ranges: [{ id: 'r1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0, color_key: null }],
      settings: [
        { key: SETTINGS_KEY, value: JSON.stringify({ snapMinutes: 30 }) },
        { key: 'seeded', value: '1' },
      ],
      undo_log: [{ seq: 1, id: 'u1', at: 5, label: 'x', patches: '[]' }],
      documents: [],
      item_documents: [{ item_id: 'i1', document_id: 'd1', sort: 0 }],
    };
    const tables = sqliteRowsToTables(raw);
    expect(tables.items[0]).toEqual({ id: 'i1', title: 'A', columnId: 'c1', week: '2026-W41', date: '2026-10-05', sortKey: 'a0', createdAt: 1, updatedAt: 2 });
    expect(tables.columns[0]).toMatchObject({ id: 'c1', colorKey: 'blue', slots });
    expect('slots' in (tables.columns[1] as object)).toBe(false);
    expect('slots' in (tables.columns[2] as object)).toBe(false);
    expect(tables.time_ranges[0]).toEqual({ id: 'r1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 });
    expect(tables.item_documents[0]).toEqual({ itemId: 'i1', documentId: 'd1', sort: 0 });
    expect(tables.settings).toEqual(raw.settings);
    expect(tables.undo_log).toEqual(raw.undo_log);
    // the bundle reads them, and the import check takes the bundle
    const bundle = backupBundleFromTables(tables, 1, 99);
    expect(bundle.settings.snapMinutes).toBe(30);
    expect(bundle.flags).toEqual({ seeded: '1' });
    const parsed = parseExportBundle(JSON.stringify(bundle));
    expect(parsed.items).toHaveLength(1);
    expect(parsed.columns.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
    expect(NATIVE_TABLES).toEqual(['items', 'columns', 'time_ranges', 'settings', 'undo_log', 'documents', 'item_documents', 'canvases', 'canvas_cards', 'assets', 'labels', 'recurrences', 'recurrence_days', 'canvas_edges']);
  });

  it('r13-s6: media records – preview and origin parsed from JSON, NULL fields absent, and the import check takes them (never bytes)', () => {
    const id = `sha256-${'c'.repeat(64)}`;
    const tables = sqliteRowsToTables({
      assets: [
        { id, kind: 'image', mime: 'image/jpeg', bytes: 1200, width: 2048, height: 1024, preview: '{"mime":"image/jpeg","bytes":90,"width":512,"height":256}', origin: '{"source":"paste"}', alt: null, created_at: 1, updated_at: 2 },
      ],
    });
    expect(tables.assets[0]).toEqual({ id, kind: 'image', mime: 'image/jpeg', bytes: 1200, width: 2048, height: 1024, preview: { mime: 'image/jpeg', bytes: 90, width: 512, height: 256 }, origin: { source: 'paste' }, createdAt: 1, updatedAt: 2 });
    expect(parseExportBundle(JSON.stringify(backupBundleFromTables(tables, 5, 9))).assets).toEqual(tables.assets);
  });

  it('r12c/p17a: pinboards and cards – collapsed 0/1 becomes a boolean, NULL height absent, and the import check takes them', () => {
    const tables = sqliteRowsToTables({
      canvases: [{ id: 'canvas-allgemein', title: 'Allgemein', order: 0, column_id: null, created_at: 1, updated_at: 1 }],
      canvas_cards: [
        { id: 'canvas-allgemein~doc~d1', canvas_id: 'canvas-allgemein', kind: 'note', ref_id: 'd1', x: 16, y: 32, width: 240, height: null, z: 'a0', collapsed: 0, created_at: 1, updated_at: 2 },
        { id: 'canvas-allgemein~item~i1', canvas_id: 'canvas-allgemein', kind: 'item', ref_id: 'i1', x: 0, y: 0, width: 220, height: 96, z: 'a1', collapsed: 1, created_at: 1, updated_at: 1 },
      ],
    });
    expect(tables.canvases[0]).toEqual({ id: 'canvas-allgemein', title: 'Allgemein', order: 0, createdAt: 1, updatedAt: 1 });
    expect(tables.canvas_cards[0]).toEqual({ id: 'canvas-allgemein~doc~d1', canvasId: 'canvas-allgemein', kind: 'note', refId: 'd1', x: 16, y: 32, width: 240, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 2 });
    expect(tables.canvas_cards[1]).toMatchObject({ height: 96, collapsed: true });
    const parsed = parseExportBundle(JSON.stringify(backupBundleFromTables(tables, 4, 9)));
    expect(parsed.canvasCards.map((c) => [c.id, c.collapsed])).toEqual([
      ['canvas-allgemein~doc~d1', false],
      ['canvas-allgemein~item~i1', true],
    ]);
  });

  it('the native backup reads every table of the Drizzle schema, and the bundle keeps each one (guard for later schema steps)', () => {
    // r12c/p15-0 (N2): NATIVE_TABLES is a hand list – a table a later migration adds would be missing from every native backup.
    // Derived tables (r12c/p15b: document_meta) are rebuilt from the others by the import that restores a backup: not read.
    const drizzle = (Object.values(schema) as unknown[])
      .filter((v): v is SQLiteTable => is(v, SQLiteTable))
      .map((t) => getTableName(t))
      .filter((t) => !(BUNDLE_DERIVED_TABLES as readonly string[]).includes(t))
      .sort();
    expect([...NATIVE_TABLES].sort()).toEqual(drizzle);
    expect([...Object.keys(BUNDLE_LIST_OF_TABLE), ...BUNDLE_SIDE_TABLES].sort()).toEqual(drizzle);
    expect(BUNDLE_DERIVED_TABLES).toEqual(['document_meta', 'asset_refs']);
  });

  it('through the gate: a pending migration takes the backup first, a failed one migrates nothing', async () => {
    const calls: string[] = [];
    const ports = (fail: boolean): UpgradeGatePorts => ({
      openUnlifted: async () => (calls.push('check'), nativeMigrationState(WHENS[0], WHENS).pending ? 'refused' : 'opened'),
      readInstalled: async () => (calls.push('read'), { version: 1, tables: sqliteRowsToTables({ items: [{ id: 'i1', title: 'A', column_id: 'c1', week: '2026-W41', sort_key: 'a0', created_at: 1, updated_at: 1 }] }) }),
      writeBackup: async () => {
        calls.push('backup');
        if (fail) throw new Error('Speicher voll');
      },
      listBackups: async () => [],
      removeBackup: async () => undefined,
      openLifting: async () => void calls.push('migrate'),
      now: () => 7,
      newId: () => 'n',
    });
    expect(await openThroughGate(ports(false), 2)).toMatchObject({ kind: 'opened', upgraded: { from: 1, to: 2, at: 7 } });
    expect(calls).toEqual(['check', 'read', 'backup', 'migrate']);
    calls.length = 0;
    expect(await openThroughGate(ports(true), 2)).toMatchObject({ kind: 'backupFailed', from: 1, to: 2 });
    expect(calls).toEqual(['check', 'read', 'backup']);
  });
});

describe('the gate’s message and notice (P13-B4, requirement 0.5)', () => {
  it('readableGateReason: one German line, a full store says so', () => {
    expect(readableGateReason('QuotaExceededError Speicher voll (simuliert)\n QuotaExceededError: Speicher voll (simuliert)')).toBe('Der Speicher des Browsers ist voll.');
    expect(readableGateReason('UnknownError: Internal error opening backing store')).toBe('Internal error opening backing store.');
    expect(readableGateReason('Lesen fehlgeschlagen!')).toBe('Lesen fehlgeschlagen!');
    expect(readableGateReason('\n  \n')).toBe('Unbekannter Fehler.');
    expect(readableGateReason('TypeError:')).toBe('Unbekannter Fehler.');
  });

  it('the notice after a lift shows once, with the backup’s local date and time', () => {
    const at = new Date(2026, 9, 20, 7, 5).getTime();
    expect(takeUpgradeNotice()).toBeUndefined();
    noteUpgrade({ from: 1, to: 2, backupId: 'b', at });
    const u = takeUpgradeNotice()!;
    expect(upgradeNoticeText(u)).toBe('Daten auf Version 2 gehoben · Sicherung vom 20.10.2026, 07:05 liegt bereit');
    expect(takeUpgradeNotice()).toBeUndefined();
    expect(backupTimeLabel(new Date(2026, 0, 3, 23, 59).getTime())).toBe('3.1.2026, 23:59');
  });
});
