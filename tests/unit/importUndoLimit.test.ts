// An import too large for one undo entry (R13-S5-B2, Los S final round): with IMPORT_UNDO_MAX_CHARS made tiny here, previewImport
// says so before (the summary warns), and applyImport runs without an entry and empties undo and redo – their entries would act
// on the data set the import replaced. Small imports keep their entry (tests/unit/importStore.test.ts).

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { planImport } from '../../src/core/exchange/importModes';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { parseExportBundle, type Repository } from '../../src/core/store/repository';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('../../src/core/domain/limits', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/core/domain/limits')>()), IMPORT_UNDO_MAX_CHARS: 50 }));
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
const state = () => useAppStore.getState();
const deps = { newId: () => globalThis.crypto.randomUUID(), label: () => 'Import', now: Date.UTC(2026, 9, 28) };

async function freshStore(): Promise<Repository> {
  const repo = createRepository(createDb(`import-limit-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
  return repo;
}

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 28, 10, 0, 0));
});

describe('R13-S5-B2: an import without an undo entry', () => {
  it('is announced before and empties undo and redo; an import that changes nothing leaves them', async () => {
    const repo = await freshStore();
    await state().loadSeed({ weeks: 1, cols: 2, perCell: 1 });
    const file = parseExportBundle(await repo.exportJson());
    const column = state().columns[0].id;
    const week = Object.values(state().items)[0].week;
    await state().createItem({ title: 'Eins', columnId: column, week });
    await state().createItem({ title: 'Zwei', columnId: column, week });
    await state().undo();
    expect([state().canUndo, state().canRedo]).toEqual([true, true]);

    // the file as it was before both items: replacing removes „Eins“ – too large for the tiny limit
    const plan = (local: Parameters<typeof planImport>[0]) => planImport(local, { kind: 'backup', bundle: file }, 'replace', deps);
    expect(await state().previewImport(plan)).toEqual({ changes: 1, undoable: false });
    expect(state().canUndo).toBe(true); // a preview writes nothing

    const done = await state().applyImport(plan, 'Bestand durch Import ersetzt');
    expect(done).toMatchObject({ changes: 1, undoable: false });
    expect([state().canUndo, state().canRedo]).toEqual([false, false]);
    expect(await repo.undo.all()).toEqual([]);
    expect(Object.values(state().items).map((i) => i.title)).not.toContain('Eins');

    // nothing to change: no preview warning, nothing emptied
    await state().createItem({ title: 'Drei', columnId: column, week });
    const same = parseExportBundle(await repo.exportJson());
    const again = (local: Parameters<typeof planImport>[0]) => planImport(local, { kind: 'backup', bundle: same }, 'merge', deps);
    expect(await state().previewImport(again)).toEqual({ changes: 0, undoable: false });
    expect((await state().applyImport(again, 'Import')).changes).toBe(0);
    expect(state().canUndo).toBe(true);
  });
});
