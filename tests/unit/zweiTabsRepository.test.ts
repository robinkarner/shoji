// r14-w1 (Auftrag runde14-1.1-web-betrieb W1-2, W1-4, Anforderung 9 (a); Befund MT-1): two tabs of the web app – two Dexie
// repositories on ONE database (fake-indexeddb), each with its own tab id. A and B change the same record one after another from
// their old memory: both changes stay, per table; an undo writes only the fields still as its entry left them; the undo log is per
// tab (pop, load, trim), rows from before W1 go to the first tab that reads the log, rows of a closed tab too; every write reports its
// records (onWrite), `differs` when the stored row is not the written one. Sammelrunde Los 1.1-W: an undo reports what its guard
// left as the other tab changed it (`skipped`, R14-W1-B4); without Web Locks the other tabs' rows of the log stay bounded (B5); the
// standard columns of a start on an empty database are written once, whichever tab is first (B7).

import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, type Canvas, type CanvasCard, type CanvasEdge, type Column, type Item, type Label, type Recurrence, type RecurrenceDay, type Settings, type TimeRange, type UndoEntry } from '../../src/core/domain/types';
import { createRepository, FOREIGN_UNDO_TABS } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { WriteNote } from '../../src/core/store/repository';
import { serializeUndoPayload } from '../../src/core/store/undo';

let n = 0;

/** `live`: the tabs open now (Web Locks); 'unbekannt': the browser cannot tell (no Web Locks, R14-W1-B5); absent: no such option. */
function twoTabs(live?: Set<string> | 'unbekannt') {
  const name = `zwei-tabs-${n++}`;
  const db = createDb(name);
  const notes: { A: WriteNote[]; B: WriteNote[] } = { A: [], B: [] };
  const liveTabs = live === 'unbekannt' ? async () => undefined : live ? async () => live : undefined;
  const a = createRepository(db, { tab: 'A', liveTabs, onWrite: (x) => notes.A.push(x) });
  const b = createRepository(createDb(name), { tab: 'B', liveTabs, onWrite: (x) => notes.B.push(x) });
  return { db, a, b, notes };
}

const item: Item = { id: 'i1', title: 'Einkaufen', columnId: 'c1', week: '2026-W50', sortKey: 'a0', createdAt: 1, updatedAt: 1 } as Item;
const column: Column = { id: 'c1', name: 'Arbeit', colorKey: 'blue' as Column['colorKey'], order: 0, createdAt: 1, updatedAt: 1 };
const range: TimeRange = { id: 't1', name: 'Morgen', from: '06:00', to: '10:00', order: 0 };
const canvas: Canvas = { id: 'cv1', title: 'Pinnwand', order: 0, createdAt: 1, updatedAt: 1 };
const card: CanvasCard = { id: 'k1', canvasId: 'cv1', kind: 'note', refId: 'd1', x: 0, y: 0, width: 200, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 1 };
const edge: CanvasEdge = { id: 'e1', canvasId: 'cv1', fromCardId: 'k1', toCardId: 'k2', ends: 'end', createdAt: 1, updatedAt: 1 };
const label: Label = { id: 'l1', name: 'Wichtig', icon: 'star' as Label['icon'], order: 0, createdAt: 1, updatedAt: 1 };
const series: Recurrence = { id: 'r1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'week' as Recurrence['unit'], every: 1, from: '2026-12-01', createdAt: 1, updatedAt: 1 };
const day: RecurrenceDay = { id: 'rd1', seriesId: 's1', key: '2026-12-10', updatedAt: 1 };

const entry = (id: string, label = id): UndoEntry => ({ id, at: 1, label, patches: [] });

describe('two tabs – field by field (W1-2)', () => {
  it('items: A renames, B ticks from its old memory – both stay', async () => {
    const { a, b } = twoTabs();
    await a.putItems([item]);
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Wocheneinkauf', updatedAt: 2 } }] });
    await b.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { doneAt: undefined }, after: { doneAt: 5, updatedAt: 3 } }] });
    const stored = (await a.allItems())[0];
    expect(stored.title).toBe('Wocheneinkauf');
    expect(stored.doneAt).toBe(5);
  });

  it('items as whole rows (restore, creations): with a base field by field, without one new', async () => {
    const { a, b } = twoTabs();
    await a.putItems([item]);
    await a.putItems([{ ...item, title: 'Von A', updatedAt: 2 }], { before: [item] });
    await b.putItems([{ ...item, week: '2026-W51', updatedAt: 3 }], { before: [item] });
    expect((await a.allItems())[0]).toMatchObject({ title: 'Von A', week: '2026-W51', updatedAt: 3 });
  });

  it('columns: A renames, B recolours and moves – all stay', async () => {
    const { a, b } = twoTabs();
    await a.putColumns([column]);
    await a.putColumns([{ ...column, name: 'Beruf', updatedAt: 2 }], { before: [column] });
    await b.putColumns([{ ...column, colorKey: 'green' as Column['colorKey'], order: 3, updatedAt: 3 }], { before: [column] });
    expect((await a.loadMeta()).columns[0]).toMatchObject({ name: 'Beruf', colorKey: 'green', order: 3 });
  });

  it('time ranges: A renames, B moves the end – both stay', async () => {
    const { a, b } = twoTabs();
    await a.putTimeRanges([range]);
    await a.putTimeRanges([{ ...range, name: 'Früh' }], { before: [range] });
    await b.putTimeRanges([{ ...range, to: '11:00' }], { before: [range] });
    expect((await b.loadMeta()).timeRanges[0]).toMatchObject({ name: 'Früh', to: '11:00' });
  });

  it('settings: only the changed keys – A’s theme and B’s hide-done stay', async () => {
    const { a, b } = twoTabs();
    const start: Settings = { ...DEFAULT_SETTINGS };
    await a.putSettings(start);
    await a.putSettings({ ...start, theme: 'deep' }, { before: start });
    await b.putSettings({ ...start, hideDone: true }, { before: start });
    expect((await a.loadMeta()).settings).toMatchObject({ theme: 'deep', hideDone: true });
  });

  it('pinboards, cards, connections, categories, series and day entries in one change set each', async () => {
    const { a, b } = twoTabs();
    await a.applyChangeSet({ canvases: [canvas], canvasCards: [card], canvasEdges: [edge], labels: [label], recurrences: [series], recurrenceDays: [day] });
    await a.applyChangeSet({
      canvases: [{ ...canvas, title: 'Ideen', updatedAt: 2 }],
      canvasCards: [{ ...card, x: 50, updatedAt: 2 }],
      canvasEdges: [{ ...edge, label: 'führt zu', updatedAt: 2 }],
      labels: [{ ...label, name: 'Dringend', updatedAt: 2 }],
      recurrences: [{ ...series, title: 'Joggen', updatedAt: 2 }],
      recurrenceDays: [{ ...day, doneAt: 9, updatedAt: 2 }],
      before: { canvases: [canvas], canvasCards: [card], canvasEdges: [edge], labels: [label], recurrences: [series], recurrenceDays: [day] },
    });
    await b.applyChangeSet({
      canvases: [{ ...canvas, order: 4, updatedAt: 3 }],
      canvasCards: [{ ...card, width: 320, updatedAt: 3 }],
      canvasEdges: [{ ...edge, ends: 'both', updatedAt: 3 }],
      labels: [{ ...label, shade: 2, updatedAt: 3 }],
      recurrences: [{ ...series, every: 2, updatedAt: 3 }],
      recurrenceDays: [{ ...day, movedStart: '07:00', updatedAt: 3 }],
      before: { canvases: [canvas], canvasCards: [card], canvasEdges: [edge], labels: [label], recurrences: [series], recurrenceDays: [day] },
    });
    expect((await a.canvas.list())[0]).toMatchObject({ title: 'Ideen', order: 4 });
    expect((await a.canvas.cards())[0]).toMatchObject({ x: 50, width: 320 });
    expect((await a.canvasEdges.list())[0]).toMatchObject({ label: 'führt zu', ends: 'both' });
    expect((await a.labels.list())[0]).toMatchObject({ name: 'Dringend', shade: 2 });
    expect((await a.recurrences.list())[0]).toMatchObject({ title: 'Joggen', every: 2 });
    expect((await a.recurrences.days())[0]).toMatchObject({ doneAt: 9, movedStart: '07:00' });
  });

  it('a deletion stays a deletion: a field write of the other tab never brings the row back', async () => {
    const { a, b, notes } = twoTabs();
    await a.putColumns([column]);
    await a.deleteColumn('c1');
    notes.B.length = 0;
    await b.putColumns([{ ...column, name: 'Beruf' }], { before: [column] });
    expect((await a.loadMeta()).columns).toEqual([]);
    // B learns that its memory is not the database (it reads the record anew)
    expect(notes.B[0].differs).toEqual([{ entity: 'column', id: 'c1' }]);
  });

  it('without a base a row is put whole (as before W1: an action that creates)', async () => {
    const { a } = twoTabs();
    await a.putColumns([column]);
    await a.putColumns([{ ...column, name: 'Neu', colorKey: 'red' as Column['colorKey'] }]);
    expect((await a.loadMeta()).columns[0]).toMatchObject({ name: 'Neu', colorKey: 'red' });
  });

  it('reports every write with its records, `differs` when it merged another tab’s field', async () => {
    const { a, b, notes } = twoTabs();
    await a.putColumns([column]);
    expect(notes.A.at(-1)).toEqual({ records: [{ entity: 'column', id: 'c1' }], differs: [] });
    await a.putColumns([{ ...column, name: 'Beruf' }], { before: [column] });
    await b.putColumns([{ ...column, order: 2 }], { before: [column] });
    expect(notes.B.at(-1)?.differs).toEqual([{ entity: 'column', id: 'c1' }]);
    const stored = await b.readRecords!([{ entity: 'column', id: 'c1' }, { entity: 'item', id: 'gone' }, { entity: 'settings', id: 'settings' }]);
    expect(stored.diff.columns.put).toEqual([expect.objectContaining({ name: 'Beruf', order: 2 })]);
    expect(stored.diff.items.remove).toEqual(['gone']);
    expect(stored.settings).toEqual(DEFAULT_SETTINGS);
  });
});

describe('two tabs – undo (W1-4)', () => {
  it('guarded item patches: only the fields still as the entry left them', async () => {
    const { a, b, notes } = twoTabs();
    await a.putItems([item]);
    // A: title and week (its action), then B renames
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Einkaufen', week: '2026-W50' }, after: { title: 'Markt', week: '2026-W51', updatedAt: 2 } }] });
    await b.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Markt' }, after: { title: 'Von B', updatedAt: 3 } }] });
    notes.A.length = 0;
    // A undoes its action: the week goes back, B's title stays
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Markt', week: '2026-W51' }, after: { title: 'Einkaufen', week: '2026-W50', updatedAt: 4 } }], guarded: true });
    expect((await a.allItems())[0]).toMatchObject({ title: 'Von B', week: '2026-W50', updatedAt: 4 });
    expect(notes.A[0].differs).toEqual([{ entity: 'item', id: 'i1' }]);
  });

  it('guarded rows: a restored row only while none is stored, a field only while unchanged', async () => {
    const { a, b } = twoTabs();
    await a.putItems([item], { guarded: true });
    expect(await a.allItems()).toHaveLength(1);
    await b.putItems([{ ...item, title: 'Von B' }], { before: [item] });
    await a.putItems([{ ...item, title: 'Altes Undo' }], { guarded: true }); // no base: the row exists – stays as B left it
    expect((await a.allItems())[0].title).toBe('Von B');
    await a.putColumns([column]);
    await b.putColumns([{ ...column, name: 'Von B' }], { before: [column] });
    await a.putColumns([{ ...column, name: 'Undo-Name', colorKey: 'red' as Column['colorKey'] }], { before: [column], guarded: true });
    expect((await a.loadMeta()).columns[0]).toMatchObject({ name: 'Von B', colorKey: 'red' });
  });

  it('guarded settings: a key another tab changed since stays', async () => {
    const { a, b } = twoTabs();
    const start: Settings = { ...DEFAULT_SETTINGS, theme: 'deep' };
    await a.putSettings(start);
    await b.putSettings({ ...start, theme: 'lite' }, { before: start });
    await a.putSettings({ ...start, theme: 'auto', hideDone: true }, { before: start, guarded: true });
    expect((await a.loadMeta()).settings).toMatchObject({ theme: 'lite', hideDone: true });
  });

  it('pop, load and trim only touch the own rows', async () => {
    const { a, b } = twoTabs();
    await a.undo.push(entry('a1'));
    await b.undo.push(entry('b1'));
    await a.undo.push(entry('a2'));
    expect((await a.undo.all()).map((e) => e.id)).toEqual(['a1', 'a2']);
    expect((await b.undo.all()).map((e) => e.id)).toEqual(['b1']);
    expect((await a.undo.pop())?.id).toBe('a2');
    expect((await b.undo.pop())?.id).toBe('b1');
    expect(await b.undo.pop()).toBeUndefined();
    expect((await a.undo.pop())?.id).toBe('a1');
    for (const id of ['a3', 'a4', 'a5']) await a.undo.push(entry(id));
    await b.undo.push(entry('b2'));
    await a.undo.trim(1);
    expect((await a.undo.all()).map((e) => e.id)).toEqual(['a5']);
    expect((await b.undo.all()).map((e) => e.id)).toEqual(['b2']);
  });

  it('replaceTop changes only the own newest entry', async () => {
    const { a, b } = twoTabs();
    await a.undo.push(entry('a1', 'alt'));
    await b.undo.push(entry('b1'));
    await a.undo.replaceTop(entry('a1', 'neu'));
    await a.undo.replaceTop(entry('b1', 'fremd'));
    expect((await a.undo.all()).map((e) => e.label)).toEqual(['neu']);
    expect((await b.undo.all()).map((e) => e.label)).toEqual(['b1']);
  });

  it('the undo entry of a change set goes into the own log in the same transaction', async () => {
    const { a, b } = twoTabs();
    await a.applyChangeSet({ items: [item] }, entry('anlegen'));
    expect((await a.undo.all()).map((e) => e.id)).toEqual(['anlegen']);
    expect(await b.undo.all()).toEqual([]);
  });

  it('rows from before W1 (no tab) go to the first tab that reads the log – never to both', async () => {
    const { db, a, b } = twoTabs();
    // rows as 1.0.10 wrote them: no tab field
    await db.undo_log.bulkAdd([
      { id: 'alt1', at: 1, label: 'alt1', patches: serializeUndoPayload(entry('alt1')) },
      { id: 'alt2', at: 2, label: 'alt2', patches: serializeUndoPayload(entry('alt2')) },
    ]);
    expect((await b.undo.all()).map((e) => e.id)).toEqual(['alt1', 'alt2']);
    expect(await a.undo.all()).toEqual([]);
    expect((await b.undo.pop())?.id).toBe('alt2');
  });

  it('rows of a closed tab (its lock free on the load and on a second look) go to the tab that reads the log; an open tab keeps its own', async () => {
    const live = new Set(['A', 'B']);
    const { a, b } = twoTabs(live);
    await a.undo.push(entry('a1'));
    await b.undo.push(entry('b1'));
    expect((await b.undo.all()).map((e) => e.id)).toEqual(['b1']);
    live.delete('A'); // tab A was closed; after a reload B (or a new tab) takes its history – WN1 (RV-W1-4): on the second look
    const reloaded = createRepository(createDb(`zwei-tabs-${n - 1}`), { tab: 'B', liveTabs: async () => live });
    expect((await reloaded.undo.all()).map((e) => e.id)).toEqual(['b1']);
    expect(await reloaded.undo.claimClosed?.()).toBe(true);
    expect((await reloaded.undo.all()).map((e) => e.id)).toEqual(['a1', 'b1']);
    expect((await reloaded.undo.pop())?.id).toBe('b1');
    expect((await reloaded.undo.pop())?.id).toBe('a1');
  });

  it('a tab starting at the same time keeps its rows: its lock was not held yet on the load, it is on the second look (WN1, RV-W1-4)', async () => {
    const live = new Set(['A', 'B']);
    const { a, b } = twoTabs(live);
    await a.undo.push(entry('a1'));
    await b.undo.push(entry('b1'));
    // both tabs start again (a restored browser): B reads the log before A holds its lock
    live.delete('A');
    const bAgain = createRepository(createDb(`zwei-tabs-${n - 1}`), { tab: 'B', liveTabs: async () => live });
    expect((await bAgain.undo.all()).map((e) => e.id)).toEqual(['b1']);
    live.add('A');
    expect(await bAgain.undo.claimClosed?.()).toBe(false);
    const aAgain = createRepository(createDb(`zwei-tabs-${n - 1}`), { tab: 'A', liveTabs: async () => live });
    expect((await aAgain.undo.all()).map((e) => e.id)).toEqual(['a1']);
    expect((await bAgain.undo.all()).map((e) => e.id)).toEqual(['b1']);
  });

  it('without Web Locks nothing is taken on the second look either (the browser cannot tell)', async () => {
    const { a, b } = twoTabs('unbekannt');
    await a.undo.push(entry('a1'));
    expect(await b.undo.all()).toEqual([]);
    expect(await b.undo.claimClosed?.()).toBe(false);
    expect(await b.undo.all()).toEqual([]);
  });

  it('guarded removals: a row goes only while it is as the entry left it, else it stays and is reported `skipped` (WN1, RV-W1-2)', async () => {
    const { a, b, notes } = twoTabs();
    const i2 = { ...item, id: 'i2' };
    const l2 = { ...label, id: 'l2' };
    const k2 = { ...card, id: 'k2' };
    const c2 = { ...column, id: 'c2', order: 1 };
    const t2 = { ...range, id: 't2', from: '12:00', to: '14:00', order: 1 };
    await a.putItems([item, i2]);
    await a.putColumns([column, c2]);
    await a.putTimeRanges([range, t2]);
    await a.applyChangeSet({ canvases: [canvas], canvasCards: [card, k2], labels: [label, l2] });
    // A changes one of each since the entry
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { note: undefined }, after: { note: 'von A', updatedAt: 2 } }] });
    await a.applyChangeSet({ labels: [{ ...label, name: 'Von A', updatedAt: 2 }], canvasCards: [{ ...card, x: 40, updatedAt: 2 }], before: { labels: [label], canvasCards: [card] } });
    await a.putColumns([{ ...column, name: 'Von A', updatedAt: 2 }], { before: [column] });
    await a.putTimeRanges([{ ...range, name: 'Von A' }], { before: [range] });
    notes.B.length = 0;
    await b.deleteItems(['i1', 'i2'], { guard: [item, i2] });
    await b.applyChangeSet({ deleteLabelIds: ['l1', 'l2'], deleteCanvasCardIds: ['k1', 'k2'], guarded: true, before: { labels: [label, l2], canvasCards: [card, k2] } });
    await b.deleteColumn('c1', column);
    await b.deleteColumn('c2', c2);
    await b.deleteTimeRange('t1', range);
    await b.deleteTimeRange('t2', t2);
    expect((await a.allItems()).map((i) => i.id)).toEqual(['i1']);
    expect((await a.labels.list()).map((l) => l.id)).toEqual(['l1']);
    expect((await a.canvas.cards()).map((c) => c.id)).toEqual(['k1']);
    expect((await a.loadMeta()).columns.map((c) => c.id)).toEqual(['c1']);
    expect((await a.loadMeta()).timeRanges.map((t) => t.id)).toEqual(['t1']);
    const skipped = notes.B.flatMap((x) => x.skipped ?? []).map((r) => `${r.entity}:${r.id}`).sort();
    expect(skipped).toEqual(['canvasCard:k1', 'column:c1', 'item:i1', 'label:l1', 'timeRange:t1']);
    expect(notes.B.flatMap((x) => x.differs ?? []).map((r) => `${r.entity}:${r.id}`).sort()).toEqual(skipped);
    // without a guard a removal stays a removal (an action, a sync)
    await b.deleteItems(['i1']);
    expect(await a.allItems()).toEqual([]);
  });
});

describe('two tabs – Sammelrunde Los 1.1-W (R14-W1-B4, B5, B7)', () => {
  it('an undo reports `skipped` where its guard left another tab’s field – items, rows, settings; a complete one does not', async () => {
    const { a, b, notes } = twoTabs();
    await a.putItems([item]);
    await b.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Einkaufen' }, after: { title: 'Von B', updatedAt: 3 } }] });
    notes.A.length = 0;
    // A's undo of a title it set earlier: B's title stays – skipped; A's undo of its note: complete – not skipped
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Markt' }, after: { title: 'Einkaufen', updatedAt: 4 } }], guarded: true });
    expect(notes.A.at(-1)?.skipped).toEqual([{ entity: 'item', id: 'i1' }]);
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { note: undefined }, after: { note: 'zurück', updatedAt: 5 } }], guarded: true });
    expect(notes.A.at(-1)?.skipped).toBeUndefined();
    // a field already at the target is no skip (the other tab did the same)
    await a.applyChangeSet({ itemPatches: [{ itemId: 'i1', before: { title: 'Markt' }, after: { title: 'Von B', updatedAt: 6 } }], guarded: true });
    expect(notes.A.at(-1)?.skipped).toBeUndefined();

    await a.putColumns([column]);
    await b.putColumns([{ ...column, name: 'Von B' }], { before: [column] });
    await a.putColumns([{ ...column, name: 'Undo-Name' }], { before: [{ ...column, name: 'Zwischen' }], guarded: true });
    expect(notes.A.at(-1)?.skipped).toEqual([{ entity: 'column', id: 'c1' }]);
    await a.putColumns([{ ...column, name: 'Von B', colorKey: 'red' as Column['colorKey'] }], { before: [{ ...column, name: 'Von B' }], guarded: true });
    expect(notes.A.at(-1)?.skipped).toBeUndefined();

    const start: Settings = { ...DEFAULT_SETTINGS, theme: 'deep' };
    await a.putSettings(start);
    await b.putSettings({ ...start, theme: 'lite' }, { before: start });
    // A's undo of its own theme change (auto → deep) after B chose 'lite': B's theme stays – skipped
    await a.putSettings({ ...start, theme: 'deep' }, { before: { ...start, theme: 'auto' }, guarded: true });
    expect(notes.A.at(-1)?.skipped).toEqual([{ entity: 'settings', id: 'settings' }]);
  });

  it('without Web Locks the other tabs’ rows stay bounded – the oldest go, the own rows stay (B5)', async () => {
    const { a, b } = twoTabs('unbekannt');
    for (let i = 1; i <= 6; i += 1) await a.undo.push(entry(`a${i}`));
    await b.undo.push(entry('b1'));
    await b.undo.push(entry('b2'));
    await b.undo.trim(1);
    // FOREIGN_UNDO_TABS × max rows of other tabs stay (here 4 × 1): A's oldest two went
    expect(FOREIGN_UNDO_TABS).toBe(4);
    expect((await b.undo.all()).map((e) => e.id)).toEqual(['b2']);
    expect((await a.undo.all()).map((e) => e.id)).toEqual(['a3', 'a4', 'a5', 'a6']);
  });

  it('with Web Locks nothing of an open tab goes (B5 only without them)', async () => {
    const { a, b } = twoTabs(new Set(['A', 'B']));
    for (let i = 1; i <= 6; i += 1) await a.undo.push(entry(`a${i}`));
    await b.undo.push(entry('b1'));
    await b.undo.trim(1);
    expect((await a.undo.all()).map((e) => e.id)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5', 'a6']);
  });

  it('the standard columns at the same time from two tabs: one writes, the other finds them (B7)', async () => {
    const { a, b } = twoTabs();
    const results = await Promise.all([a.seedColumns!([{ ...column, id: 'von-a' }], [range]), b.seedColumns!([{ ...column, id: 'von-b' }], [{ ...range, id: 't-b' }])]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const meta = await a.loadMeta();
    expect(meta.columns).toHaveLength(1);
    expect(meta.timeRanges).toHaveLength(1);
    expect(meta.timeRanges[0].id).toBe(meta.columns[0].id === 'von-a' ? 't1' : 't-b');
    // a database with a column: nothing written
    expect(await a.seedColumns!([{ ...column, id: 'spaeter' }], [])).toBe(false);
    expect((await a.loadMeta()).columns).toHaveLength(1);
  });
});

describe('two tabs – a removal takes only its own children along (Nachbesserung WN1, R14-WN1-B2)', () => {
  it('a guarded removal of a pinboard: with a card or a connection the set does not remove (another tab’s) it stays, with its own it goes', async () => {
    const { a, b, notes } = twoTabs();
    const cv2 = { ...canvas, id: 'cv2' };
    const cv3 = { ...canvas, id: 'cv3' };
    await a.applyChangeSet({ canvases: [canvas, cv2, cv3], canvasCards: [card, { ...card, id: 'k2', canvasId: 'cv2' }], canvasEdges: [{ ...edge, canvasId: 'cv3', fromCardId: 'x', toCardId: 'y' }] });
    notes.B.length = 0;
    // cv1 with its own card k1 (the set removes it): goes; cv2 with A's card k2: stays; cv3 with A's connection: stays
    await b.applyChangeSet({ deleteCanvasIds: ['cv1', 'cv2', 'cv3'], deleteCanvasCardIds: ['k1'], guarded: true, before: { canvases: [canvas, cv2, cv3], canvasCards: [card] } });
    expect((await a.canvas.list()).map((c) => c.id).sort()).toEqual(['cv2', 'cv3']);
    expect((await a.canvas.cards()).map((c) => c.id)).toEqual(['k2']);
    expect(notes.B.flatMap((x) => x.skipped ?? []).map((r) => `${r.entity}:${r.id}`).sort()).toEqual(['canvas:cv2', 'canvas:cv3']);
    // without a base (no undo): a removal stays a removal, with everything on it
    await b.applyChangeSet({ deleteCanvasIds: ['cv2'], guarded: true });
    expect((await a.canvas.cards()).map((c) => c.id)).toEqual([]);
  });

  it('a guarded removal of an item: with a link the entry does not name (another tab’s) it stays, with its own it goes', async () => {
    const { a, b, notes } = twoTabs();
    const i2 = { ...item, id: 'i2' };
    await a.putItems([item, i2]);
    await a.documents.link({ itemId: 'i1', documentId: 'd1', sort: 0 });
    await a.documents.link({ itemId: 'i2', documentId: 'd2', sort: 0 });
    notes.B.length = 0;
    await b.deleteItems(['i1', 'i2'], { guard: [item, i2], links: [{ itemId: 'i2', documentId: 'd2' }] });
    expect((await a.allItems()).map((i) => i.id)).toEqual(['i1']);
    expect((await a.documents.linksFor(['i1', 'i2'])).map((l) => l.itemId)).toEqual(['i1']);
    expect(notes.B.flatMap((x) => x.skipped ?? []).map((r) => `${r.entity}:${r.id}`)).toEqual(['item:i1']);
    // the same in a guarded change set: its own links (ownLinks, deleteDocumentLinks) go, another stays with the item
    await a.documents.link({ itemId: 'i1', documentId: 'd3', sort: 1 });
    await b.applyChangeSet({ deleteItemIds: ['i1'], deleteDocumentLinks: [{ itemId: 'i1', documentId: 'd3' }], ownLinks: [], guarded: true, before: { items: [item] } });
    expect((await a.allItems()).map((i) => i.id)).toEqual(['i1']);
    await b.applyChangeSet({ deleteItemIds: ['i1'], ownLinks: [{ itemId: 'i1', documentId: 'd1' }], guarded: true, before: { items: [item] } });
    expect(await a.allItems()).toEqual([]);
    expect(await a.documents.linksFor(['i1'])).toEqual([]);
  });

  it('the web repository writes an undo guarded – the store’s memory follows it (guardsUndo, R14-WN1)', () => {
    expect(twoTabs().a.guardsUndo).toBe(true);
  });
});
