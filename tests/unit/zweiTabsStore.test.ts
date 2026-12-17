// r14-w1 (Auftrag runde14-1.1-web-betrieb W1-1, W1-3, W1-4, Anforderung 9 (a); Befund MT-1): the store as tab B, tab A as a second
// repository on the same database (fake-indexeddb). A writes, B gets the channel's message (receiveTabChange) and reads exactly
// those rows anew into memory – items, columns, settings, categories, pinboard cards, series; during a drag the rows wait for the
// drop; an undo in B never takes back A's change (guarded, B reads the record anew: `differs`); the undo stack of B holds only B's
// entries. Sammelrunde Los 1.1-W: „Erneut versuchen“ after a refused write writes only B's fields (R14-W1-B1), the series rows of a
// title change go field by field (B2), a change of A during B's start is read after it (B3), an undo that skipped A's field says so
// (B4), and two tabs starting on an empty database write the standard columns once (B7).
// Los 1.1-WN, Paket WN1 (RV-W1-1 to RV-W1-7): the sync tab writes only with a base – a change of the other tab to the same card
// or to the settings stays, whether its message waits behind a keyboard lift or is still on the way; a keyboard lift and a drag hold
// the other tab's rows at most DAY_DRAG_WAIT_MS, then everything but the held card is read; undo and redo remove a row only while it
// is as the entry left it; memory takes only what the guarded write writes (no flash); a tab starting at the same time keeps its
// undo rows (taken only when the lock is still free on a second look); a tab back from the back-forward cache reads everything anew;
// one change is one message and the reading tab writes nothing back; one document in two windows keeps both texts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Asset, Canvas, CanvasCard, Column, Document, Item, Label, Recurrence, TimeRange } from '../../src/core/domain/types';
import { planImport } from '../../src/core/exchange/importModes';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { type ExportBundle, parseExportBundle, type Repository, type WriteNote } from '../../src/core/store/repository';
import type { SyncDataDiff } from '../../src/core/sync/materialize';
import { linkId } from '../../src/core/sync/schema';
import { setDragBusy } from '../../src/ui/drag/dragBusy';
import * as store from '../../src/ui/state/appStore';
import { datasetMark, DAY_DRAG_WAIT_MS, PARTLY_ELSEWHERE_NOTE, receiveTabChange, setRepositoryForTests, tabWriteNote, UNSAVED_TEXT, unsavedWriteCount, useAppStore, writesSettled } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
const week = isoWeekOf('2026-12-10');
const column: Column = { id: 'c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
const item: Item = { id: 'i1', title: 'Einkaufen', columnId: 'c1', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 };

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 11, 10, 12, 0, 0));
});
afterEach(() => {
  setDragBusy(false);
  vi.useRealTimers();
});

const state = () => useAppStore.getState();

/**
 * Tab A (a repository of its own) and the store as tab B on one database; B's repository reports its writes like the app's.
 * `wrap`: the repository the store gets (a database that refuses writes, a start interleaved with A); `empty`: no column, no item;
 * `extra`: more rows A writes before B starts.
 */
async function twoTabs(
  opts: { wrap?: (b: Repository, a: Repository) => Repository; empty?: boolean; extra?: (a: Repository) => Promise<void>; liveTabs?: () => Promise<ReadonlySet<string> | undefined> } = {},
): Promise<{ a: Repository; b: Repository; aNotes: WriteNote[]; bNotes: WriteNote[]; name: string }> {
  const name = `zwei-tabs-store-${n++}`;
  // the writes each tab reports – what the channel would carry (WN1, RV-W1-7: one change, one message, nothing written back)
  const aNotes: WriteNote[] = [];
  const bNotes: WriteNote[] = [];
  const a = createRepository(createDb(name), { tab: 'A', onWrite: (x) => aNotes.push(x) });
  if (!opts.empty) {
    await a.putColumns([column]);
    await a.putItems([item]);
  }
  await opts.extra?.(a);
  aNotes.length = 0;
  const b = createRepository(createDb(name), {
    tab: 'B',
    liveTabs: opts.liveTabs,
    onWrite: (x) => {
      bNotes.push(x);
      tabWriteNote(x);
    },
  });
  setRepositoryForTests(opts.wrap ? opts.wrap(b, a) : b);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
  await state().init();
  await writesSettled();
  bNotes.length = 0;
  return { a, b, aNotes, bNotes, name };
}

/** A sync's data diff (applySyncDiff): `change` fills it. */
function syncDiff(change: (d: SyncDataDiff) => void): SyncDataDiff {
  const table = () => ({ put: [], remove: [] });
  const d = { columns: table(), timeRanges: table(), items: table(), documents: table(), itemDocuments: table(), canvases: table(), canvasCards: table(), assets: table(), labels: table(), recurrences: table(), recurrenceDays: table(), canvasEdges: table(), settings: {}, changes: 0 } as SyncDataDiff;
  change(d);
  d.changes = 1;
  return d;
}

const storedItem = async (r: Repository, id = 'i1') => (await r.allItems()).find((i) => i.id === id);
const keysOf = (list: readonly { entity: string; id: string }[] | undefined) => (list ?? []).map((d) => `${d.entity}:${d.id}`).sort();

describe('two tabs – the other tab’s rows in memory (W1-1)', () => {
  it('an item A renames appears in B, only that row anew', async () => {
    const { a } = await twoTabs();
    const other = state().items.i1;
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Wocheneinkauf', updatedAt: 2 } }] });
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }] });
    await writesSettled();
    expect(state().items.i1.title).toBe('Wocheneinkauf');
    expect(state().items.i1).not.toBe(other);
  });

  it('an item A creates and one A removes', async () => {
    const { a } = await twoTabs();
    await a.putItems([{ ...item, id: 'i2', title: 'Neu' }]);
    await a.deleteItems(['i1']);
    receiveTabChange({ records: [{ entity: 'item', id: 'i2' }, { entity: 'item', id: 'i1' }] });
    await writesSettled();
    expect(state().items.i2?.title).toBe('Neu');
    expect(state().items.i1).toBeUndefined();
  });

  it('a row that equals memory keeps its object (no render)', async () => {
    await twoTabs();
    const before = state().items;
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }] });
    await writesSettled();
    expect(state().items).toBe(before);
  });

  it('columns, settings, categories, pinboard cards and series', async () => {
    const { a } = await twoTabs();
    const label: Label = { id: 'l1', name: 'Wichtig', icon: 'star', columnId: 'c1', order: 0, createdAt: 1, updatedAt: 1 };
    const canvasId = state().canvases[0]?.id as string;
    const card: CanvasCard = { id: 'k1', canvasId, kind: 'item', refId: 'i1', x: 10, y: 10, width: 200, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 1 };
    const series: Recurrence = { id: 'r1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'week', every: 1, weekdays: [4], from: '2026-12-01', createdAt: 1, updatedAt: 1 };
    await a.putColumns([{ ...column, name: 'Beruf', updatedAt: 2 }], { before: [column] });
    const settings = (await a.loadMeta()).settings;
    await a.putSettings({ ...settings, hideDone: !settings.hideDone }, { before: settings });
    await a.applyChangeSet({ labels: [label], canvasCards: [card], recurrences: [series] });
    receiveTabChange({
      records: [
        { entity: 'column', id: 'c1' },
        { entity: 'settings', id: 'settings' },
        { entity: 'label', id: 'l1' },
        { entity: 'canvasCard', id: 'k1' },
        { entity: 'recurrence', id: 'r1' },
      ],
    });
    await writesSettled();
    expect(state().columns[0].name).toBe('Beruf');
    expect(state().settings.hideDone).toBe(!settings.hideDone);
    expect(state().labels.get('l1')?.name).toBe('Wichtig');
    expect(state().canvasCards.get(canvasId)?.get('k1')?.x).toBe(10);
    expect(state().seriesSections.get('s1')?.[0]?.title).toBe('Laufen');
  });

  it('during a drag the rows wait for the drop (no card moves under the finger)', async () => {
    const { a } = await twoTabs();
    setDragBusy(true);
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Später', updatedAt: 2 } }] });
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }] });
    await writesSettled();
    expect(state().items.i1.title).toBe('Einkaufen');
    setDragBusy(false);
    await vi.waitFor(() => expect(state().items.i1.title).toBe('Später'));
  });

  it('an import or reset in A: B reloads the whole data set', async () => {
    const { a } = await twoTabs();
    await a.putItems([{ ...item, id: 'i9', title: 'Importiert' }]);
    receiveTabChange({ all: true });
    await writesSettled();
    expect(state().items.i9?.title).toBe('Importiert');
  });
});

describe('two tabs – B writes only its fields, undo per tab (W1-2, W1-4)', () => {
  it('B ticks the card A renamed before B heard of it – both stay, B shows both', async () => {
    const { a, b } = await twoTabs();
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von A', updatedAt: 2 } }] });
    await state().toggleItemDone('i1', false);
    await writesSettled();
    const stored = (await b.allItems()).find((i) => i.id === 'i1');
    expect(stored?.title).toBe('Von A');
    expect(stored?.doneAt).toBeTypeOf('number');
  });

  it('undo in B never takes back A’s change of the same field; B reads the record anew', async () => {
    const { a, b } = await twoTabs();
    await state().applyAction('Titel geändert', [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von B' } }], false);
    await writesSettled();
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Von B' }, after: { title: 'Von A', updatedAt: Date.now() + 5 } }] });
    await state().undo();
    await writesSettled();
    expect((await b.allItems()).find((i) => i.id === 'i1')?.title).toBe('Von A');
    await vi.waitFor(() => expect(state().items.i1.title).toBe('Von A'));
  });

  it('undo in B takes back B’s own field and leaves A’s other field', async () => {
    const { a, b } = await twoTabs();
    await state().applyAction('Titel geändert', [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von B' } }], false);
    await writesSettled();
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { note: undefined }, after: { note: 'Notiz von A', updatedAt: Date.now() + 5 } }] });
    await state().undo();
    await writesSettled();
    expect((await b.allItems()).find((i) => i.id === 'i1')).toMatchObject({ title: 'Einkaufen', note: 'Notiz von A' });
  });

  it('a column rename in A survives B’s undo of its recolour', async () => {
    const { a, b } = await twoTabs();
    await state().setColumnColor('c1', 'red');
    await writesSettled();
    await a.putColumns([{ ...column, colorKey: 'red', name: 'Von A', updatedAt: Date.now() + 5 }], { before: [{ ...column, colorKey: 'red' }] });
    await state().undo();
    await writesSettled();
    expect((await b.loadMeta()).columns[0]).toMatchObject({ name: 'Von A', colorKey: 'blue' });
  });

  it('B’s stack holds only B’s entries – A’s entry in the log is never offered', async () => {
    const { a, b } = await twoTabs();
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von A', updatedAt: 2 } }] }, { id: 'a-entry', at: 2, label: 'A', patches: [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von A' } }] });
    expect(await b.undo.all()).toEqual([]);
    expect(state().canUndo).toBe(false);
    await state().undo();
    await writesSettled();
    expect((await b.allItems()).find((i) => i.id === 'i1')?.title).toBe('Von A');
    expect((await a.undo.all()).map((e) => e.id)).toEqual(['a-entry']);
  });
});

/** B's database refuses the next `count.left` writes of items, series and columns (as a full disk does). */
function refusing(b: Repository, count: { left: number }): Repository {
  const refuse = () => {
    if (count.left > 0) {
      count.left -= 1;
      throw new Error('QuotaExceededError: Speicher voll');
    }
  };
  return {
    ...b,
    applyPatches: async (...args) => {
      refuse();
      await b.applyPatches(...args);
    },
    applyChangeSet: async (...args) => {
      refuse();
      await b.applyChangeSet(...args);
    },
    putColumns: async (...args) => {
      refuse();
      await b.putColumns(...args);
    },
  };
}

describe('two tabs – a refused write of B retried field by field (R14-W1-B1, B2)', () => {
  it('„Erneut versuchen“ writes B’s title only – A’s note of the same card, written meanwhile, stays', async () => {
    const left = { left: 0 };
    const { a, b } = await twoTabs({ wrap: (repo) => refusing(repo, left) });
    left.left = 2;
    expect(await state().applyAction('Titel geändert', [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von B' } }], false)).toBe(false);
    expect(state().toast?.text).toBe(UNSAVED_TEXT);
    // A writes another field of the same card; B hears of it, but keeps its waiting change (the record is held)
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { note: undefined }, after: { note: 'Notiz von A', updatedAt: Date.now() + 5 } }] });
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }] });
    await writesSettled();
    expect(state().items.i1.note).toBeUndefined();
    state().toast?.action?.run();
    await writesSettled();
    expect(unsavedWriteCount()).toBe(0);
    expect((await b.allItems()).find((i) => i.id === 'i1')).toMatchObject({ title: 'Von B', note: 'Notiz von A' });
    // B reads the merged card anew (`differs`)
    await vi.waitFor(() => expect(state().items.i1).toMatchObject({ title: 'Von B', note: 'Notiz von A' }));
  });

  it('a refused column rename retried: A’s colour of the same column stays', async () => {
    const left = { left: 0 };
    const { a, b } = await twoTabs({ wrap: (repo) => refusing(repo, left) });
    left.left = 2;
    await state().putColumn({ ...column, name: 'Von B', updatedAt: Date.now() });
    await writesSettled();
    expect(unsavedWriteCount()).toBe(1);
    await a.putColumns([{ ...column, colorKey: 'red', updatedAt: Date.now() + 5 }], { before: [column] });
    state().toast?.action?.run();
    await writesSettled();
    expect((await b.loadMeta()).columns[0]).toMatchObject({ name: 'Von B', colorKey: 'red' });
  });

  it('the title of a routine’s week item: its series row goes field by field – A’s change of the rule stays (B2)', async () => {
    const series: Recurrence = { id: 'r1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'week', every: 1, weekdays: [4], from: '2026-12-01', createdAt: 1, updatedAt: 1 };
    const weekItem: Item = { id: 'w1', title: 'Laufen', columnId: 'c1', week, sortKey: 'a1', recurrenceId: 's1', date: '2026-12-10', createdAt: 1, updatedAt: 1 };
    const { a, b } = await twoTabs({
      extra: async (repo) => {
        await repo.applyChangeSet({ recurrences: [series] });
        await repo.putItems([weekItem]);
      },
    });
    expect(state().seriesSections.get('s1')?.[0]?.title).toBe('Laufen');
    // A changes the rule of the series; B has not heard of it yet and renames the week item (its title belongs to the series)
    await a.applyChangeSet({ recurrences: [{ ...series, every: 2, updatedAt: Date.now() + 5 }], before: { recurrences: [series] } });
    await state().applyAction('Titel geändert', [{ itemId: 'w1', before: { title: 'Laufen' }, after: { title: 'Joggen' } }], false);
    await writesSettled();
    const stored = (await b.recurrences.list()).find((r) => r.id === 'r1');
    expect(stored).toMatchObject({ title: 'Joggen', every: 2 });
  });
});

describe('two tabs – start, undo note, standard columns (R14-W1-B3, B4, B7)', () => {
  it('a change of A that arrives while B starts is read once B’s start is through (B3)', async () => {
    let interleaved = false;
    await twoTabs({
      wrap: (b, a) => ({
        ...b,
        // A renames the card after B's start read the items, and its message arrives before B is ready
        allItems: async () => {
          const list = await b.allItems();
          if (!interleaved) {
            interleaved = true;
            await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Während des Starts', updatedAt: Date.now() + 5 } }] });
            receiveTabChange({ records: [{ entity: 'item', id: 'i1' }] });
            await writesSettled();
          }
          return list;
        },
      }),
    });
    expect(interleaved).toBe(true);
    await vi.waitFor(() => expect(state().items.i1.title).toBe('Während des Starts'));
  });

  it('an undo that leaves A’s change of the same field says so; one that took back all of B’s change does not (B4)', async () => {
    const { a } = await twoTabs();
    await state().applyAction('Titel geändert', [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von B' } }], false);
    await writesSettled();
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Von B' }, after: { title: 'Von A', updatedAt: Date.now() + 5 } }] });
    await state().undo();
    await writesSettled();
    expect(state().toast?.text).toBe(`Rückgängig: Titel geändert · ${PARTLY_ELSEWHERE_NOTE}`);

    await state().applyAction('Erledigt', [{ itemId: 'i1', before: { doneAt: undefined }, after: { doneAt: 5 } }], false);
    await writesSettled();
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { note: undefined }, after: { note: 'Notiz von A', updatedAt: Date.now() + 9 } }] });
    await state().undo();
    await writesSettled();
    expect(state().toast?.text).toBe('Rückgängig: Erledigt');
  });

  it('two tabs starting on an empty database: the standard columns once (B7)', async () => {
    let raced = false;
    await twoTabs({
      empty: true,
      wrap: (b, a) => ({
        ...b,
        // A's start writes its standard columns while B's start is between its read (no column) and its write
        readFlag: async (key) => {
          if (!raced) {
            raced = true;
            await a.putColumns([{ ...column, id: 'von-a' }]);
          }
          return b.readFlag(key);
        },
      }),
    });
    expect(raced).toBe(true);
    expect(state().columns.map((c) => c.id)).toEqual(['von-a']);
  });
});

const range: TimeRange = { id: 't1', name: 'Morgen', from: '06:00', to: '10:00', order: 0 };
const titlePatch = (id: string, from: string, to: string, at = Date.now() + 5) => ({ itemId: id, before: { title: from }, after: { title: to, updatedAt: at } });
const notePatch = (id: string, note: string, at = Date.now() + 5) => ({ itemId: id, before: { note: undefined }, after: { note, updatedAt: at } });

describe('two tabs – the sync tab writes only with a base (WN1, RV-W1-1)', () => {
  it('the sync tab lifts a card by the keyboard, the other tab changes a setting and a field of that card, a sync applies to the card – the other tab’s changes stay', async () => {
    const { a, b } = await twoTabs();
    expect(state().liftKeyboard('i1')).toBe(true);
    // the sync has read the local data set (its mark); then the other tab writes, and its message waits behind the lift
    const mark = datasetMark();
    const settings = (await a.loadMeta()).settings;
    await a.applyChangeSet({ itemPatches: [notePatch('i1', 'Notiz vom anderen Tab')] });
    await a.putSettings({ ...settings, theme: 'deep' }, { before: settings });
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }, { entity: 'settings', id: 'settings' }] });
    await writesSettled();
    const report = await state().applySyncDiff(
      syncDiff((d) => {
        d.items.put = [{ ...item, title: 'Vom anderen Gerät', updatedAt: Date.now() + 9 }];
        d.settings = { snapMinutes: 30 };
      }),
      { mark, documents: new Map() },
    );
    await writesSettled();
    expect((await storedItem(b))?.note).toBe('Notiz vom anderen Tab');
    expect((await b.loadMeta()).settings.theme).toBe('deep');
    // what waits for the other tab's message is left for the next sync (pendingRefresh like deferred; a waiting setting: all)
    expect(keysOf(report.deferred)).toEqual(['item:i1', 'settings:settings']);
    // memory follows the database once the lift ends
    state().cancelKeyboardLift();
    await vi.waitFor(() => expect(state().items.i1.note).toBe('Notiz vom anderen Tab'));
    expect(state().settings.theme).toBe('deep');
  });

  it('a change of the other tab whose message is still on the way: the sync lays only its own fields on the stored rows and settings', async () => {
    const { a, b } = await twoTabs({ extra: (repo) => repo.putTimeRanges([range]) });
    const mark = datasetMark();
    const settings = (await a.loadMeta()).settings;
    await a.applyChangeSet({ itemPatches: [notePatch('i1', 'Notiz vom anderen Tab')] });
    await a.putSettings({ ...settings, theme: 'deep' }, { before: settings });
    await a.putColumns([{ ...column, colorKey: 'red', updatedAt: Date.now() + 5 }], { before: [column] });
    await a.putTimeRanges([{ ...range, name: 'Früh' }], { before: [range] });
    // no receiveTabChange: the sync applies before the message arrives
    await state().applySyncDiff(
      syncDiff((d) => {
        d.items.put = [{ ...item, title: 'Vom anderen Gerät', updatedAt: Date.now() + 9 }];
        d.columns.put = [{ ...column, name: 'Beruf', updatedAt: Date.now() + 9 }];
        d.timeRanges.put = [{ ...range, to: '11:00' }];
        d.settings = { snapMinutes: 30 };
      }),
      { mark, documents: new Map() },
    );
    await writesSettled();
    expect(await storedItem(b)).toMatchObject({ title: 'Vom anderen Gerät', note: 'Notiz vom anderen Tab' });
    expect((await b.loadMeta()).settings).toMatchObject({ theme: 'deep', snapMinutes: 30 });
    expect((await b.loadMeta()).columns[0]).toMatchObject({ name: 'Beruf', colorKey: 'red' });
    expect((await b.loadMeta()).timeRanges[0]).toMatchObject({ name: 'Früh', to: '11:00' });
    // the sync tab reads what differs from what it wrote (`differs`): memory and database alike
    await vi.waitFor(() => expect(state().items.i1).toMatchObject({ title: 'Vom anderen Gerät', note: 'Notiz vom anderen Tab' }));
    await vi.waitFor(() => expect(state().settings).toMatchObject({ theme: 'deep', snapMinutes: 30 }));
    await vi.waitFor(() => expect(state().columns[0]).toMatchObject({ name: 'Beruf', colorKey: 'red' }));
  });
});

describe('two tabs – a lift or a drag holds the other tab’s rows at most DAY_DRAG_WAIT_MS (WN1, RV-W1-3)', () => {
  const second: Item = { ...item, id: 'i2', title: 'Zweites', sortKey: 'a1' };

  it('a keyboard lift: before the deadline nothing is read, after it everything but the lifted card, the lifted card after the lift', async () => {
    const { a } = await twoTabs({ extra: (repo) => repo.putItems([second]) });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    expect(state().liftKeyboard('i1')).toBe(true);
    await a.applyChangeSet({ itemPatches: [titlePatch('i1', 'Einkaufen', 'Gehoben, von A'), titlePatch('i2', 'Zweites', 'Zweites, von A')] });
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }, { entity: 'item', id: 'i2' }] });
    await writesSettled();
    vi.advanceTimersByTime(DAY_DRAG_WAIT_MS - 1);
    await writesSettled();
    expect(state().items.i2.title).toBe('Zweites');
    vi.advanceTimersByTime(1);
    await writesSettled();
    expect(state().items.i2.title).toBe('Zweites, von A');
    // the lifted card keeps its preview and its fields until the lift ends
    expect(state().keyboardLift?.itemId).toBe('i1');
    expect(state().items.i1.title).toBe('Einkaufen');
    state().cancelKeyboardLift();
    await writesSettled();
    expect(state().items.i1.title).toBe('Gehoben, von A');
  });

  it('a drag: after DAY_DRAG_WAIT_MS everything but the dragged card is read, the dragged card after the drop (the cap its comment names)', async () => {
    const { a } = await twoTabs({ extra: (repo) => repo.putItems([second]) });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    (setDragBusy as (busy: boolean, itemId?: string) => void)(true, 'i1');
    await a.applyChangeSet({ itemPatches: [titlePatch('i1', 'Einkaufen', 'Gezogen, von A'), titlePatch('i2', 'Zweites', 'Zweites, von A')] });
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }, { entity: 'item', id: 'i2' }] });
    await writesSettled();
    vi.advanceTimersByTime(DAY_DRAG_WAIT_MS - 1);
    await writesSettled();
    expect(state().items.i2.title).toBe('Zweites');
    vi.advanceTimersByTime(1);
    await writesSettled();
    expect(state().items.i2.title).toBe('Zweites, von A');
    expect(state().items.i1.title).toBe('Einkaufen');
    setDragBusy(false);
    await writesSettled();
    expect(state().items.i1.title).toBe('Gezogen, von A');
  });
});

describe('two tabs – undo and redo remove a row only while it is as the entry left it (WN1, RV-W1-2, RV-W1-6)', () => {
  it('undo of „angelegt“: the other tab renamed the new card since – it stays, the toast says so', async () => {
    const { a, b } = await twoTabs();
    const made = await state().createItem({ title: 'Neu', columnId: 'c1', week });
    await writesSettled();
    await a.applyChangeSet({ itemPatches: [titlePatch(made.id, 'Neu', 'Neu, von A')] });
    await state().undo();
    await writesSettled();
    expect((await storedItem(b, made.id))?.title).toBe('Neu, von A');
    await vi.waitFor(() => expect(state().items[made.id]?.title).toBe('Neu, von A'));
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('undo of „angelegt“ without a change of the other tab removes the card, without the note (counter case)', async () => {
    const { b } = await twoTabs();
    const made = await state().createItem({ title: 'Neu', columnId: 'c1', week });
    await writesSettled();
    await state().undo();
    await writesSettled();
    expect(await storedItem(b, made.id)).toBeUndefined();
    expect(state().items[made.id]).toBeUndefined();
    expect(state().toast?.text ?? '').not.toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('redo of „gelöscht“: the other tab changed the card after the undo – it stays', async () => {
    const { a, b } = await twoTabs();
    await state().deleteItem('i1');
    await writesSettled();
    await state().undo();
    await writesSettled();
    expect(await storedItem(b)).toBeDefined();
    await a.applyChangeSet({ itemPatches: [notePatch('i1', 'Notiz vom anderen Tab')] });
    await state().redo();
    await writesSettled();
    expect((await storedItem(b))?.note).toBe('Notiz vom anderen Tab');
    await vi.waitFor(() => expect(state().items.i1?.note).toBe('Notiz vom anderen Tab'));
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('a category: undo of its creation leaves it when the other tab renamed it since', async () => {
    const { a, b } = await twoTabs();
    const made = (await state().createLabel('c1', { name: 'Wichtig' })) as Label;
    expect(made).toBeDefined();
    await writesSettled();
    await a.applyChangeSet({ labels: [{ ...made, name: 'Sehr wichtig', updatedAt: Date.now() + 5 }], before: { labels: [made] } });
    receiveTabChange({ records: [{ entity: 'label', id: made.id }] });
    await writesSettled();
    await state().undo();
    await writesSettled();
    expect((await b.labels.list()).find((l) => l.id === made.id)?.name).toBe('Sehr wichtig');
    expect(state().labels.get(made.id)?.name).toBe('Sehr wichtig');
  });

  it('undo shows no flash of the value it leaves: memory takes only the fields still as the entry left them (RV-W1-6)', async () => {
    const { a } = await twoTabs();
    await state().applyAction('Titel geändert', [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von B' } }], false);
    await writesSettled();
    await a.applyChangeSet({ itemPatches: [titlePatch('i1', 'Von B', 'Von A')] });
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }] });
    await writesSettled();
    expect(state().items.i1.title).toBe('Von A');
    const seen: (string | undefined)[] = [];
    const off = useAppStore.subscribe((s) => {
      seen.push(s.items.i1?.title);
    });
    await state().undo();
    await writesSettled();
    off();
    expect(seen).not.toContain('Einkaufen');
    expect(state().items.i1.title).toBe('Von A');
  });
});

describe('two tabs – start, return, messages, a document (WN1, RV-W1-4, RV-W1-5, RV-W1-7)', () => {
  it('a tab starting at the same time keeps its undo rows: taken only when its lock is still free UNDO_CLAIM_CONFIRM_MS later', async () => {
    const live = new Set<string>(['B']);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { name } = await twoTabs({
      liveTabs: async () => live,
      // the other tab's rows: it starts at the same moment, its lock is not held yet when this tab reads the log
      extra: (repo) => repo.undo.push({ id: 'a1', at: 1, label: 'Von A', patches: [] }),
    });
    await writesSettled();
    expect(state().canUndo).toBe(false);
    live.add('A'); // the other tab has its lock now
    vi.advanceTimersByTime(store.UNDO_CLAIM_CONFIRM_MS);
    await writesSettled();
    expect(state().canUndo).toBe(false);
    const other = createRepository(createDb(name), { tab: 'A', liveTabs: async () => live });
    expect((await other.undo.all()).map((e) => e.id)).toEqual(['a1']);
  });

  it('rows of a closed tab: taken once its lock is still free UNDO_CLAIM_CONFIRM_MS after the load, not before', async () => {
    const live = new Set<string>(['B']);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await twoTabs({ liveTabs: async () => live, extra: (repo) => repo.undo.push({ id: 'a1', at: 1, label: 'Von A', patches: [] }) });
    await writesSettled();
    expect(state().canUndo).toBe(false);
    vi.advanceTimersByTime(store.UNDO_CLAIM_CONFIRM_MS - 1);
    await writesSettled();
    expect(state().canUndo).toBe(false);
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(state().canUndo).toBe(true));
  });

  it('back from the back-forward cache (or `resume`): the tab reads everything anew – also what it never heard of', async () => {
    const { a } = await twoTabs();
    await a.applyChangeSet({ itemPatches: [titlePatch('i1', 'Einkaufen', 'Verpasst')] });
    // no message: the tab was frozen or in the back-forward cache
    await writesSettled();
    expect(state().items.i1.title).toBe('Einkaufen');
    store.tabReturned();
    await writesSettled();
    await vi.waitFor(() => expect(state().items.i1.title).toBe('Verpasst'));
  });

  it('one change, one message – the reading tab writes nothing back, also not through the week items of a series', async () => {
    const series: Recurrence = { id: 'r1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'week', every: 1, weekdays: [4], from: '2030-01-03', createdAt: 1, updatedAt: 1 };
    const { a, aNotes, bNotes } = await twoTabs({ extra: (repo) => repo.applyChangeSet({ recurrences: [series] }) });
    await a.applyChangeSet({ itemPatches: [titlePatch('i1', 'Einkaufen', 'Von A')] });
    expect(aNotes).toHaveLength(1);
    expect(keysOf(aNotes[0].records)).toEqual(['item:i1']);
    receiveTabChange({ records: aNotes[0].records });
    await writesSettled();
    expect(state().items.i1.title).toBe('Von A');
    // a series: reading it plans the week items (scheduleEnsure) – nothing to plan, nothing written
    await a.applyChangeSet({ recurrences: [{ ...series, title: 'Joggen', updatedAt: Date.now() + 5 }], before: { recurrences: [series] } });
    expect(aNotes).toHaveLength(2);
    receiveTabChange({ records: aNotes[1].records });
    await writesSettled();
    expect(state().seriesSections.get('s1')?.[0]?.title).toBe('Joggen');
    expect(await state().ensureRecurringWeeks()).toBe(0);
    await writesSettled();
    expect(bNotes).toEqual([]);
  });

  it('one document in two windows: the other tab saves a text, this tab saves its draft on the old revision – both texts stay', async () => {
    const doc: Document = { id: 'd1', kind: 'document', title: 'Notiz', markdown: 'Anfang', createdAt: 1, updatedAt: 1 } as Document;
    const { a, b } = await twoTabs({ extra: (repo) => repo.applyChangeSet({ documents: [doc] }) });
    const base = state().docIndex.get('d1')?.updatedAt;
    expect(base).toBe(1);
    await a.applyChangeSet({ documents: [{ ...doc, markdown: 'Anfang, vom anderen Tab', updatedAt: Date.now() + 5 }] });
    receiveTabChange({ records: [{ entity: 'document', id: 'd1' }] });
    await writesSettled();
    expect(state().docIndex.get('d1')?.updatedAt).toBe(Date.now() + 5);
    expect(await state().saveDocumentText('d1', 'Anfang, von diesem Tab', base)).toEqual({ ok: true });
    const stored = (await b.documents.get('d1'))?.markdown ?? '';
    expect(stored).toContain('Anfang, vom anderen Tab');
    expect(stored).toContain('Anfang, von diesem Tab');
  });
});

// Nachbesserung WN1 (R14-WN1-B1 to B4, N1): a sync writes every table with a base; an undo or a redo removes a pinboard or an item
// only with its own children; an import's undo is guarded in every table; an undo of column fields never flashes in memory; memory
// follows the repository's guard (guardsUndo).
describe('two tabs – sync and undo guarded in every table (Nachbesserung WN1)', () => {
  const canvas: Canvas = { id: 'cv1', title: 'Pinnwand', order: 0, createdAt: 1, updatedAt: 1 };
  const card: CanvasCard = { id: 'k1', canvasId: 'cv1', kind: 'item', refId: 'i1', x: 10, y: 10, width: 200, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 1 };
  const label: Label = { id: 'l1', name: 'Wichtig', icon: 'star', columnId: 'c1', order: 0, createdAt: 1, updatedAt: 1 };
  const asset = { id: 'sha256-a1', kind: 'image', mime: 'image/png', bytes: 10, width: 320, height: 200, origin: { source: 'picker' }, createdAt: 1, updatedAt: 1 } as Asset;
  const doc: Document = { id: 'd1', kind: 'document', title: 'Notiz', markdown: 'Anfang', createdAt: 1, updatedAt: 1 } as Document;

  it('B1: a sync writes cards, categories and media with a base – a field the other tab wrote, whose message is still on the way, stays', async () => {
    const { a, b } = await twoTabs({ extra: (r) => r.applyChangeSet({ canvases: [canvas], canvasCards: [card], labels: [label], assets: [asset] }) });
    expect(state().canvasCards.get('cv1')?.get('k1')?.x).toBe(10);
    const mark = datasetMark();
    const t = Date.now();
    // A changes the card's position, the category's name and the picture's description; B has not heard of it yet
    await a.applyChangeSet({
      canvasCards: [{ ...card, x: 50, updatedAt: t + 5 }],
      labels: [{ ...label, name: 'Sehr wichtig', updatedAt: t + 5 }],
      assets: [{ ...asset, alt: 'Skizze vom Montag', updatedAt: t + 5 }],
      before: { canvasCards: [card], labels: [label], assets: [asset] },
    });
    // the sync brings another field of each
    await state().applySyncDiff(
      syncDiff((d) => {
        d.canvasCards.put = [{ ...card, width: 320, updatedAt: t + 9 }];
        d.labels.put = [{ ...label, icon: 'flag', updatedAt: t + 9 }];
        d.assets.put = [{ ...asset, width: 640, updatedAt: t + 9 }];
      }),
      { mark, documents: new Map() },
    );
    await writesSettled();
    expect((await b.canvas.cards()).find((c) => c.id === 'k1')).toMatchObject({ width: 320, x: 50 });
    expect((await b.labels.list()).find((l) => l.id === 'l1')).toMatchObject({ icon: 'flag', name: 'Sehr wichtig' });
    expect(await b.assets.get('sha256-a1')).toMatchObject({ width: 640, alt: 'Skizze vom Montag' });
  });

  it('B2: undo of „Pinnwand angelegt“ keeps the pinboard with the card the other tab laid on it since – and says so', async () => {
    const { a, b } = await twoTabs();
    const canvasId = (await state().createCanvas('Neue Pinnwand')) as string;
    await writesSettled();
    const k9: CanvasCard = { ...card, id: 'k9', canvasId };
    await a.applyChangeSet({ canvasCards: [k9] });
    receiveTabChange({ records: [{ entity: 'canvasCard', id: 'k9' }] });
    await writesSettled();
    expect(state().canvasCards.get(canvasId)?.get('k9')).toBeDefined();
    await state().undo();
    await writesSettled();
    expect((await b.canvas.cards()).filter((c) => c.canvasId === canvasId).map((c) => c.id)).toEqual(['k9']);
    expect((await b.canvas.list()).some((c) => c.id === canvasId)).toBe(true);
    expect(state().canvases.some((c) => c.id === canvasId)).toBe(true);
    expect(state().canvasCards.get(canvasId)?.get('k9')).toBeDefined();
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('B2: undo of an item’s creation keeps it with the document the other tab attached since; this tab’s own link goes with it', async () => {
    const { a, b } = await twoTabs({ extra: (r) => r.applyChangeSet({ documents: [doc, { ...doc, id: 'd2', title: 'Eigene' }] }) });
    const created = await state().createItem({ title: 'Neu', columnId: 'c1', week });
    await writesSettled();
    await a.documents.link({ itemId: created.id, documentId: 'd1', sort: 0 });
    receiveTabChange({ records: [{ entity: 'itemDocument', id: linkId(created.id, 'd1') }] });
    await writesSettled();
    expect(state().docLinks.get(created.id)?.map((l) => l.documentId)).toEqual(['d1']);
    await state().undo();
    await writesSettled();
    expect(await storedItem(b, created.id)).toBeDefined();
    expect((await b.documents.linksFor([created.id])).map((l) => l.documentId)).toEqual(['d1']);
    expect(state().items[created.id]).toBeDefined();
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);

    // without the other tab's link (this tab's own, the entry's undo after its redo) the item goes with it, as before
    const second = await state().createItem({ title: 'Zweites', columnId: 'c1', week });
    await writesSettled();
    await b.documents.link({ itemId: second.id, documentId: 'd2', sort: 0 });
    await state().undo();
    await writesSettled();
    expect(await storedItem(b, second.id)).toBeUndefined();
    expect(state().items[second.id]).toBeUndefined();
  });

  /** Tab B reloads (F5): the same tab id and undo log, the module's memory starts afresh. */
  async function reloadB(name: string): Promise<Repository> {
    const b = createRepository(createDb(name), { tab: 'B', onWrite: tabWriteNote });
    setRepositoryForTests(b);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
    await state().init();
    await writesSettled();
    return b;
  }

  it('B2 (rest): undo of an item’s creation after this tab reloaded keeps it with the document the other tab attached before', async () => {
    const { a, name } = await twoTabs({ extra: (r) => r.applyChangeSet({ documents: [doc] }) });
    const created = await state().createItem({ title: 'Neu', columnId: 'c1', week });
    await writesSettled();
    await a.documents.link({ itemId: created.id, documentId: 'd1', sort: 0 });
    receiveTabChange({ records: [{ entity: 'itemDocument', id: linkId(created.id, 'd1') }] });
    await writesSettled();
    const b = await reloadB(name);
    expect(state().canUndo).toBe(true);
    await state().undo();
    await writesSettled();
    expect(await storedItem(b, created.id)).toBeDefined();
    expect((await b.documents.linksFor([created.id])).map((l) => l.documentId)).toEqual(['d1']);
    expect(state().items[created.id]).toBeDefined();
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('B2 (rest): undo of an item’s creation keeps it with the document the other tab attached whose message is still on the way', async () => {
    const { a, b } = await twoTabs({ extra: (r) => r.applyChangeSet({ documents: [doc] }) });
    const created = await state().createItem({ title: 'Neu', columnId: 'c1', week });
    await writesSettled();
    await a.documents.link({ itemId: created.id, documentId: 'd1', sort: 0 });
    const seen: boolean[] = [];
    const stop = useAppStore.subscribe((s) => seen.push(!!s.items[created.id]));
    await state().undo();
    await writesSettled();
    stop();
    expect(await storedItem(b, created.id)).toBeDefined();
    expect((await b.documents.linksFor([created.id])).map((l) => l.documentId)).toEqual(['d1']);
    // memory keeps it too, without a moment of absence
    expect(seen).not.toContain(false);
    expect(state().items[created.id]).toBeDefined();
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('B2 (rest): a link a sync brought is another device’s – undo of the creation keeps the item with it', async () => {
    const { b } = await twoTabs({ extra: (r) => r.applyChangeSet({ documents: [doc] }) });
    const created = await state().createItem({ title: 'Neu', columnId: 'c1', week });
    await writesSettled();
    await state().applySyncDiff(
      syncDiff((d) => {
        d.itemDocuments.put = [{ itemId: created.id, documentId: 'd1', sort: 0 }];
      }),
      { mark: datasetMark(), documents: new Map() },
    );
    await writesSettled();
    await state().undo();
    await writesSettled();
    expect(await storedItem(b, created.id)).toBeDefined();
    expect((await b.documents.linksFor([created.id])).map((l) => l.documentId)).toEqual(['d1']);
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('B2 (rest): undo of a copy after a reload takes the copy’s links along – the entry names them (counter case)', async () => {
    const { name } = await twoTabs({ extra: (r) => r.applyChangeSet({ documents: [doc], documentLinks: [{ itemId: 'i1', documentId: 'd1', sort: 0 }] }) });
    const copy = await state().copyItem('i1', 'cell');
    await writesSettled();
    expect(copy).toBeDefined();
    const b = await reloadB(name);
    expect((await b.documents.linksFor([copy!.id])).map((l) => l.documentId)).toEqual(['d1']);
    await state().undo();
    await writesSettled();
    expect(await storedItem(b, copy!.id)).toBeUndefined();
    expect(await b.documents.linksFor([copy!.id])).toEqual([]);
    expect(state().items[copy!.id]).toBeUndefined();
    expect(state().toast?.text ?? '').not.toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('B2: redo of „gelöscht“ keeps the item the other tab attached a document to since', async () => {
    const { a, b } = await twoTabs({ extra: (r) => r.applyChangeSet({ documents: [doc] }) });
    await state().deleteItem('i1');
    await writesSettled();
    await state().undo();
    await writesSettled();
    expect(state().items.i1).toBeDefined();
    await a.documents.link({ itemId: 'i1', documentId: 'd1', sort: 0 });
    receiveTabChange({ records: [{ entity: 'itemDocument', id: linkId('i1', 'd1') }] });
    await writesSettled();
    await state().redo();
    await writesSettled();
    expect(await storedItem(b)).toBeDefined();
    expect((await b.documents.linksFor(['i1'])).map((l) => l.documentId)).toEqual(['d1']);
    expect(state().items.i1).toBeDefined();
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('B3: undo of an import keeps the document, category and pinboard the other tab changed since – in the database and in memory', async () => {
    const { a, b } = await twoTabs();
    const local = parseExportBundle(await b.exportJson());
    const t = Date.now();
    const imported: ExportBundle = {
      ...local,
      documents: [...local.documents, { ...doc, id: 'd-imp', title: 'Aus der Datei', markdown: 'Importiert', createdAt: t, updatedAt: t }],
      labels: [...local.labels, { ...label, id: 'l-imp', name: 'Importiert', createdAt: t, updatedAt: t }],
      canvases: [...local.canvases, { ...canvas, id: 'cv-imp', title: 'Importierte Pinnwand', createdAt: t, updatedAt: t }],
    };
    const deps = { newId: () => globalThis.crypto.randomUUID(), label: () => 'Import', now: t };
    const { undoable } = await state().applyImport((l) => planImport(l, { kind: 'backup', bundle: imported }, 'merge', deps), 'Import zusammengeführt');
    expect(undoable).toBe(true);
    await writesSettled();
    const docId = [...state().docIndex.values()].find((d) => d.title === 'Aus der Datei')?.id as string;
    const imp = {
      doc: await b.documents.get(docId),
      label: (await b.labels.list()).find((l) => l.name === 'Importiert') as Label,
      canvas: (await b.canvas.list()).find((c) => c.title === 'Importierte Pinnwand') as Canvas,
    };
    expect(imp.doc && imp.label && imp.canvas).toBeTruthy();
    // A edits the document's text, renames the category and lays a card on the pinboard; its messages arrive
    await a.applyChangeSet({
      documents: [{ ...imp.doc!, markdown: 'Vom anderen Tab', updatedAt: t + 5 }],
      labels: [{ ...imp.label, name: 'Umbenannt', updatedAt: t + 5 }],
      canvasCards: [{ ...card, id: 'k-a', canvasId: imp.canvas.id }],
      before: { labels: [imp.label] },
    });
    receiveTabChange({ records: [{ entity: 'document', id: docId }, { entity: 'label', id: imp.label.id }, { entity: 'canvasCard', id: 'k-a' }] });
    await writesSettled();
    await state().undo();
    await writesSettled();
    expect((await b.documents.get(docId))?.markdown).toBe('Vom anderen Tab');
    expect((await b.labels.list()).find((l) => l.id === imp.label.id)?.name).toBe('Umbenannt');
    expect((await b.canvas.list()).some((c) => c.id === imp.canvas.id)).toBe(true);
    expect((await b.canvas.cards()).some((c) => c.id === 'k-a')).toBe(true);
    expect(state().docIndex.has(docId)).toBe(true);
    expect(state().labels.get(imp.label.id)?.name).toBe('Umbenannt');
    expect(state().canvases.some((c) => c.id === imp.canvas.id)).toBe(true);
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('B4: undo of a column colour the other tab changed since – memory never shows the old colour for a moment', async () => {
    const { a } = await twoTabs();
    expect(await state().setColumnColor('c1', 'green')).toBe(true);
    await writesSettled();
    const mine = state().columns.find((c) => c.id === 'c1') as Column;
    await a.putColumns([{ ...mine, colorKey: 'red', updatedAt: Date.now() + 5 }], { before: [mine] });
    receiveTabChange({ records: [{ entity: 'column', id: 'c1' }] });
    await writesSettled();
    expect(state().columns.find((c) => c.id === 'c1')?.colorKey).toBe('red');
    const seen: (string | undefined)[] = [];
    const stop = useAppStore.subscribe((s) => seen.push(s.columns.find((c) => c.id === 'c1')?.colorKey));
    await state().undo();
    await writesSettled();
    stop();
    expect(seen).not.toContain('blue');
    expect(state().columns.find((c) => c.id === 'c1')?.colorKey).toBe('red');
    expect(state().toast?.text).toContain(PARTLY_ELSEWHERE_NOTE);
  });

  it('N1: with a repository that writes an undo whole (native: one window), memory takes the undo whole too', async () => {
    const { a } = await twoTabs({ wrap: (b) => ({ ...b, guardsUndo: false }) });
    await state().applyAction('Titel geändert', [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von B' } }]);
    await writesSettled();
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Von B' }, after: { title: 'Von A', updatedAt: Date.now() + 5 } }] });
    receiveTabChange({ records: [{ entity: 'item', id: 'i1' }] });
    await writesSettled();
    expect(state().items.i1.title).toBe('Von A');
    const seen: (string | undefined)[] = [];
    const stop = useAppStore.subscribe((s) => seen.push(s.items.i1?.title));
    await state().undo();
    stop();
    // memory takes the entry's value at once (the database of one window holds it after the write; guarded, it would stay)
    expect(seen[0]).toBe('Einkaufen');
  });
});
