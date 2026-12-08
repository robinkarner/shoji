// Import in the store (r13-s5 requirement 3): applyImport applies the data set after the import like a sync and keeps ONE undo
// entry – undo brings the state before (documents with their text, removed items), redo the state after, the entry survives a
// restart (undo log); „Zusammenführen“ with a package exported here and changed in an editor keeps both texts; an import that
// changes nothing writes no entry.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_NAME } from '../../src/core/domain/appName';
import type { Document } from '../../src/core/domain/types';
import { buildPackage } from '../../src/core/exchange/exportPackage';
import { readImport } from '../../src/core/exchange/importPackage';
import { planImport } from '../../src/core/exchange/importModes';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { type ExportBundle, parseExportBundle, type Repository } from '../../src/core/store/repository';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
const T = Date.UTC(2026, 9, 27, 9, 0, 0);
const state = () => useAppStore.getState();

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 27, 10, 0, 0));
});

async function freshStore(repo: Repository = createRepository(createDb(`import-${n++}`))) {
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
  return repo;
}

const exported = async (repo: Repository) => parseExportBundle(await repo.exportJson());
const deps = { newId: () => globalThis.crypto.randomUUID(), label: () => 'Import', now: T };

describe('applyImport: ein Import ist EIN Rückgängig-Schritt', () => {
  it('Ersetzen: Undo bringt Elemente und Dokumente samt Text zurück, Redo ersetzt wieder; der Eintrag übersteht einen Neustart', async () => {
    const repo = await freshStore();
    await state().loadSeed({ weeks: 2, cols: 2, perCell: 2 });
    const before = await exported(repo);
    expect(before.items.length).toBeGreaterThan(0);
    const doc: Document = { id: 'doc-x', title: 'Aus dem Paket', markdown: '# Hallo\n\nText', kind: 'document', createdAt: T, updatedAt: T };
    const file: ExportBundle = { ...before, items: before.items.slice(0, 1), documents: [doc], itemDocuments: [], canvasCards: [] };
    const source = readImport([{ name: 'p.zip', bytes: buildPackage({ bundle: file, exportedAt: T, app: { name: APP_NAME, version: '1' }, exportedLabel: 'x' }) }]);

    const { stats, undoable } = await state().applyImport((local) => planImport(local, source, 'replace', deps), 'Import ersetzt');
    expect(undoable).toBe(true);
    expect(stats.removed).toBeGreaterThan(0);
    expect(Object.keys(state().items)).toEqual([before.items[0].id]);
    expect((await repo.documents.get('doc-x'))?.markdown).toBe('# Hallo\n\nText');
    expect(state().docIndex.has('doc-x')).toBe(true);

    // restart on the same database: the entry is in the log
    await freshStore(repo);
    await state().undo();
    const undone = await exported(repo);
    expect(undone.items.map((i) => i.id).sort()).toEqual(before.items.map((i) => i.id).sort());
    expect(undone.documents).toEqual(before.documents);
    expect(await repo.documents.get('doc-x')).toBeUndefined();
    expect(Object.keys(state().items).length).toBe(before.items.length);

    await state().redo();
    expect(Object.keys(state().items)).toEqual([before.items[0].id]);
    expect((await repo.documents.get('doc-x'))?.title).toBe('Aus dem Paket');
  });

  it('Zusammenführen ohne Änderung: kein Eintrag; mit neuem Element: ein Eintrag „Import …“, Rückgängig nimmt nur das weg', async () => {
    const repo = await freshStore();
    await state().loadSeed({ weeks: 1, cols: 2, perCell: 1 });
    const before = await exported(repo);
    const same = await state().applyImport((local) => planImport(local, { kind: 'backup', bundle: before }, 'merge', deps), 'Import');
    expect(same.changes).toBe(0);
    const label = (await repo.undo.all()).at(-1)?.label;

    const extra = { ...before.items[0], id: 'neu-1', title: 'Neu aus der Datei', updatedAt: T };
    const merged = await state().applyImport((local) => planImport(local, { kind: 'backup', bundle: { ...before, items: [...before.items, extra] } }, 'merge', deps), 'Import zusammengeführt');
    expect(merged.stats.added).toBe(1);
    expect(state().items['neu-1']?.title).toBe('Neu aus der Datei');
    const log = await repo.undo.all();
    expect(log.at(-1)?.label).toBe('Import zusammengeführt');
    expect(log.at(-2)?.label).toBe(label);
    await state().undo();
    expect(state().items['neu-1']).toBeUndefined();
    expect(Object.keys(state().items).length).toBe(before.items.length);
  });
});
