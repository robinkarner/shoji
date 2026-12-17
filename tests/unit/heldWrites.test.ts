// Held writes (r14-sp, Paket SP requirement 2, core/store/heldWrites.ts): a write the database refused twice names its records; a
// retry writes them as memory holds them then – in memory → put, gone → removed, each record once, documents only at the revision
// the index shows (or, a creation that waited, only where the database has none).

import { describe, expect, it } from 'vitest';

import type { Asset, CanvasCard, Column, DatasetEdit, Document, Item, ItemDocument, Label, Recurrence, Settings, TimeRange } from '../../src/core/domain/types';
import { DEFAULT_SETTINGS } from '../../src/core/domain/types';
import { basesIn, datasetEditBases, guardedDiffOnMemory } from '../../src/core/store/datasetEdit';
import { diffRecordsIn, heldDocumentRow, heldInDiff, type HeldMemory, heldOfChangeSet, heldPatches, heldRewrite, heldRows, heldSettings, memoryBases, recordsOf, SETTINGS_RECORDS } from '../../src/core/store/heldWrites';
import { diffSyncData } from '../../src/core/sync/materialize';
import { emptySyncData, linkId } from '../../src/core/sync/schema';

const T = 1_760_000_000_000;
const item = (id: string, title: string): Item => ({ id, title, columnId: 'c1', week: '2026-W42', sortKey: 'a0', createdAt: T, updatedAt: T });
const column = (id: string, name: string, order = 0): Column => ({ id, name, colorKey: 'green', order, createdAt: T, updatedAt: T });
const range = (id: string): TimeRange => ({ id, name: 'Morgen', from: '06:00', to: '10:00', order: 0 }) as TimeRange;
const doc = (id: string, updatedAt: number, markdown = 'Text'): Document => ({ id, title: 'Notiz', markdown, kind: 'document', createdAt: T, updatedAt });

function memory(over: Partial<HeldMemory> = {}): HeldMemory {
  return {
    items: {},
    columns: [],
    timeRanges: [],
    settings: DEFAULT_SETTINGS as Settings,
    docIndex: new Map(),
    docLinks: new Map(),
    canvases: [],
    canvasCards: new Map(),
    canvasEdges: new Map(),
    labels: new Map(),
    recurrences: new Map(),
    recurrenceDays: new Map(),
    assets: new Map(),
    ...over,
  };
}

describe('heldRewrite: memory as it is now, for the held records', () => {
  it('a record in memory is put with its current value, one gone is removed – each once', () => {
    const m = memory({ items: { a: item('a', 'später') }, columns: [column('c1', 'Sport')], timeRanges: [range('t1')] });
    const rw = heldRewrite(
      [
        { records: [...recordsOf('item', ['a', 'b']), ...recordsOf('column', ['c1', 'c2'])] },
        { records: [...recordsOf('item', ['a']), ...recordsOf('timeRange', ['t1', 't2']), ...SETTINGS_RECORDS] },
      ],
      m,
    );
    expect(rw.changeSet).toEqual({ items: [item('a', 'später')], deleteItemIds: ['b'] });
    expect(rw.columns).toEqual({ put: [column('c1', 'Sport')], remove: ['c2'] });
    expect(rw.timeRanges).toEqual({ put: [range('t1')], remove: ['t2'] });
    expect(rw.settings).toBe(m.settings);
  });

  it('links, cards, categories and series rows: put from memory or removed', () => {
    const link: ItemDocument = { itemId: 'a', documentId: 'd1', sort: 0 };
    const card = { id: 'k1', canvasId: 'cv' } as CanvasCard;
    const label = { id: 'l1' } as Label;
    const rec = { id: 'r1' } as Recurrence;
    const m = memory({ docLinks: new Map([['a', [link]]]), canvasCards: new Map([['cv', new Map([['k1', card]])]]), labels: new Map([['l1', label]]), recurrences: new Map([['r1', rec]]) });
    const rw = heldRewrite(
      [
        {
          records: [
            ...recordsOf('itemDocument', [linkId('a', 'd1'), linkId('a', 'd2')]),
            ...recordsOf('canvasCard', ['k1', 'k2']),
            ...recordsOf('label', ['l1', 'l2']),
            ...recordsOf('recurrence', ['r1', 'r2']),
          ],
        },
      ],
      m,
    );
    expect(rw.changeSet).toEqual({
      documentLinks: [link],
      deleteDocumentLinks: [{ itemId: 'a', documentId: 'd2' }],
      canvasCards: [card],
      deleteCanvasCardIds: ['k2'],
      labels: [label],
      deleteLabelIds: ['l2'],
      recurrences: [rec],
      deleteRecurrenceIds: ['r2'],
    });
  });

  it('documents: the held row of the revision the index shows; another revision only where the database has none; gone → removed', () => {
    const m = memory({ docIndex: new Map([['d1', { updatedAt: 2 }], ['d2', { updatedAt: 9 }]]) });
    const rw = heldRewrite([{ records: recordsOf('document', ['d1', 'd2', 'd3']), documents: [doc('d1', 1, 'alt'), doc('d1', 2, 'neu'), doc('d2', 3)] }], m);
    expect(rw.changeSet).toEqual({ documents: [doc('d1', 2, 'neu')], deleteDocumentIds: ['d3'] });
    expect(rw.documentsIfMissing).toEqual([doc('d2', 3)]);
  });

  it('heldOfChangeSet names every record of a change set and keeps its document rows', () => {
    const held = heldOfChangeSet({
      itemPatches: [{ itemId: 'a', before: {}, after: { title: 'x' } }],
      deleteItemIds: ['b'],
      documents: [doc('d1', 1)],
      documentLinks: [{ itemId: 'a', documentId: 'd1', sort: 0 }],
      deleteCanvasCardIds: ['k1'],
      labels: [{ id: 'l1' } as Label],
    });
    expect(held.records).toEqual([
      { entity: 'item', id: 'a' },
      { entity: 'item', id: 'b' },
      { entity: 'document', id: 'd1' },
      { entity: 'itemDocument', id: linkId('a', 'd1') },
      { entity: 'canvasCard', id: 'k1' },
      { entity: 'label', id: 'l1' },
    ]);
    expect(held.documents).toEqual([doc('d1', 1)]);
  });
});

describe('R14-W1-B1: a held write keeps its bases – the retry goes field by field', () => {
  it('heldRewrite: the first held write that names a record gives its base (the oldest change), for every kind', () => {
    const was = item('a', 'alt');
    const m = memory({
      items: { a: { ...item('a', 'neu'), note: 'zwei' }, n: item('n', 'neu angelegt') },
      columns: [column('c1', 'Neu')],
      timeRanges: [{ ...range('t1'), to: '11:00' }],
      recurrences: new Map([['r1', { id: 'r1', title: 'neu' } as Recurrence]]),
      settings: { ...(DEFAULT_SETTINGS as Settings), hideDone: true },
    });
    const rw = heldRewrite(
      [
        { records: recordsOf('item', ['n']) }, // a creation: no base, put whole
        heldPatches([{ itemId: 'a', before: { title: 'alt' }, after: { title: 'neu' } }], { a: was }),
        heldPatches([{ itemId: 'a', before: { note: undefined }, after: { note: 'zwei' } }], { a: { ...was, title: 'neu' } }),
        heldRows('column', ['c1'], [column('c1', 'Alt'), column('c9', 'fremd')]),
        heldRows('timeRange', ['t1'], [range('t1')]),
        { records: recordsOf('recurrence', ['r1']), bases: new Map([['recurrence:r1', { id: 'r1', title: 'alt' }]]) },
        heldSettings(DEFAULT_SETTINGS as Settings),
      ],
      m,
    );
    expect(rw.changeSet.items).toEqual([m.items.n, m.items.a]);
    expect(rw.changeSet.before).toEqual({ items: [was], recurrences: [{ id: 'r1', title: 'alt' }] });
    expect(rw.columns).toEqual({ put: [column('c1', 'Neu')], remove: [], before: [column('c1', 'Alt')] });
    expect(rw.timeRanges.before).toEqual([range('t1')]);
    expect(rw.settings).toBe(m.settings);
    expect(rw.settingsBefore).toEqual(DEFAULT_SETTINGS);
  });

  it('a record whose first held write is its creation stays whole, even when a later held write has a base', () => {
    const m = memory({ items: { a: item('a', 'neu') } });
    const rw = heldRewrite([{ records: recordsOf('item', ['a']) }, heldPatches([{ itemId: 'a', before: { title: 'erst' }, after: { title: 'neu' } }], m.items)], m);
    expect(rw.changeSet).toEqual({ items: [item('a', 'neu')] });
  });

  it('heldOfChangeSet: the set’s `before` and its patches’ items as bases – never for an item the set creates or removes', () => {
    const items = { a: { ...item('a', 'neu'), note: 'x' }, c: item('c', 'neu') };
    const held = heldOfChangeSet(
      {
        itemPatches: [
          { itemId: 'a', before: { title: 'alt' }, after: { title: 'neu' } },
          { itemId: 'a', before: { note: undefined }, after: { note: 'x' } },
          { itemId: 'c', before: { title: 'alt' }, after: { title: 'neu' } },
          { itemId: 'd', before: { title: 'alt' }, after: { title: 'neu' } },
        ],
        items: [item('c', 'neu')],
        recurrences: [{ id: 'r1', title: 'neu' } as Recurrence],
        before: { recurrences: [{ id: 'r1', title: 'alt' } as Recurrence, { id: 'r9', title: 'fremd' } as Recurrence] },
      },
      items,
    );
    expect([...(held.bases ?? new Map())]).toEqual([
      ['recurrence:r1', { id: 'r1', title: 'alt' }],
      ['item:a', item('a', 'alt')],
    ]);
  });
});

describe('R14-SP-B2: what a sync leaves to a held write of this device', () => {
  const before = { ...emptySyncData(), items: [item('a', 'alt'), item('b', 'alt'), item('x', 'alt'), item('gone', 'alt')], columns: [column('c1', 'Sport'), column('c2', 'Medizin', 1)] };
  const after = { ...before, items: [item('a', 'neu'), item('b', 'neu'), item('x', 'neu'), item('new', 'neu')], columns: [column('c1', 'Sport'), { ...column('c2', 'Medizin', 1), colorKey: 'red' as const }] };
  const diff = diffSyncData(before, after, []);
  // memory: this device changed a, b, c2 and removed x and gone (its writes wait)
  const mine = memory({ items: { a: item('a', 'meins'), b: item('b', 'alt') }, columns: [column('c1', 'Sport'), column('c2', 'Umbenannt', 1)] });

  it('heldInDiff: the diff records a held write of this device names – a change kept, a removal the other device changed since yields', () => {
    const held = heldInDiff(
      [
        { records: [...recordsOf('item', ['a', 'x', 'gone', 'elsewhere']), ...recordsOf('column', ['c2']), ...SETTINGS_RECORDS] },
        { records: recordsOf('item', ['b']), fromSync: true },
      ],
      diff,
      mine,
    );
    // x: removed here, changed there – it comes back as without the refusal; gone: removed on both, nothing to decide
    expect(held).toEqual([
      { entity: 'column', id: 'c2' },
      { entity: 'item', id: 'a' },
      { entity: 'item', id: 'gone' },
    ]);
    // counter-check: nothing held, nothing left out; a held sync apply is applied anew
    expect(heldInDiff([], diff, mine)).toEqual([]);
    expect(heldInDiff([{ records: recordsOf('item', ['b']), fromSync: true }], diff, mine)).toEqual([]);
  });

  it('diffRecordsIn (WN1, RV-W1-1): the diff records another tab wrote and this tab has not read yet – put, removed, the settings', () => {
    const withSettings = { ...diff, settings: { snapMinutes: 30 } } as typeof diff;
    const keys = new Set(['item:a', 'item:gone', 'column:c2', 'item:unread-elsewhere', 'settings:settings']);
    expect(diffRecordsIn(withSettings, keys)).toEqual([
      { entity: 'column', id: 'c2' },
      { entity: 'item', id: 'a' },
      { entity: 'item', id: 'gone' },
      ...SETTINGS_RECORDS,
    ]);
    // the settings only when the diff brings any; no key, nothing
    expect(diffRecordsIn({ ...diff, settings: {} } as typeof diff, new Set(['settings:settings']))).toEqual([]);
    expect(diffRecordsIn(withSettings, new Set())).toEqual([]);
  });

  it('heldDocumentRow: the newest waiting row of the document, none for another', () => {
    const held = [{ records: recordsOf('document', ['d1']), documents: [doc('d1', 2, 'zwei')] }, { records: recordsOf('document', ['d1', 'd2']), documents: [doc('d1', 5, 'fünf'), doc('d2', 9)] }];
    expect(heldDocumentRow(held, 'd1')).toEqual(doc('d1', 5, 'fünf'));
    expect(heldDocumentRow(held, 'd3')).toBeUndefined();
  });
});

describe('Nachbesserung WN1 (R14-WN1-B1, B3): the bases of a sync and of an import’s undo', () => {
  const label = (id: string, name: string): Label => ({ id, name, icon: 'star', columnId: 'c1', order: 0, createdAt: T, updatedAt: T });
  const asset = { id: 'sha256-a', kind: 'image', mime: 'image/png', bytes: 10, origin: { source: 'picker' }, createdAt: T, updatedAt: T } as Asset;

  it('memoryBases: each row a set puts, as memory holds it – none for a row memory does not hold (new)', () => {
    const m = memory({ labels: new Map([['l1', label('l1', 'Alt')]]), assets: new Map([[asset.id, asset]]) });
    const bases = memoryBases({ labels: [label('l1', 'Neu'), label('l2', 'Ganz neu')], assets: [{ ...asset, alt: 'Bild' }], recurrences: [] }, m);
    expect(bases).toEqual({ labels: [label('l1', 'Alt')], assets: [asset] });
    expect(memoryBases({}, m)).toEqual({});
  });

  it('datasetEditBases: undo – each row as the import left it (after), redo – as before it; created or removed on that side: none', () => {
    const edit: DatasetEdit = {
      labels: [
        { id: 'l1', before: label('l1', 'Vorher'), after: label('l1', 'Nachher') },
        { id: 'l2', before: null, after: label('l2', 'Neu') },
      ],
      settings: { before: { hideDone: false }, after: { hideDone: true } },
    };
    expect(datasetEditBases(edit, 'undo')).toEqual({ lists: { labels: [label('l1', 'Nachher'), label('l2', 'Neu')] }, settings: { hideDone: true } });
    expect(datasetEditBases(edit, 'redo')).toEqual({ lists: { labels: [label('l1', 'Vorher')] }, settings: { hideDone: false } });
    expect(basesIn<Label>(datasetEditBases(edit, 'redo'), 'canvases')).toEqual([]);
  });

  it('guardedDiffOnMemory: memory takes only what the guarded undo writes – a row or a setting another tab changed since stays', () => {
    const now = item('a', 'Von A');
    const mem = {
      items: { a: now, b: item('b', 'Importiert') },
      columns: [column('c1', 'Sport')],
      timeRanges: [],
      assets: new Map<string, Asset>(),
      settings: { ...(DEFAULT_SETTINGS as Settings), hideDone: false, theme: 'deep' } as Settings,
    };
    const diff = diffSyncData(emptySyncData(), emptySyncData(), []);
    diff.items = { put: [item('a', 'Vorher')], remove: ['b'] };
    diff.columns = { put: [column('c1', 'Vorher')], remove: [] };
    diff.settings = { hideDone: true, theme: 'auto' } as typeof diff.settings;
    // the import left the theme lite; another tab chose deep since
    const bases = { lists: { items: [item('a', 'Importiert'), item('b', 'Importiert')], columns: [column('c1', 'Sport')] }, settings: { hideDone: false, theme: 'lite' } };
    const out = guardedDiffOnMemory(mem, diff, bases);
    // 'a': another tab renamed it since – stays; 'b' as the import left it – goes; the column as it left it – takes the undo
    expect(out.diff.items).toEqual({ put: [], remove: ['b'] });
    expect(out.diff.columns.put.map((c) => c.name)).toEqual(['Vorher']);
    // hideDone as the import left it – taken; the theme another tab changed since – stays
    expect(out.diff.settings).toEqual({ hideDone: true });
    expect(out.skipped).toBe(true);
    // nothing changed since: everything taken, nothing skipped
    const calm = guardedDiffOnMemory({ ...mem, items: { a: item('a', 'Importiert'), b: item('b', 'Importiert') }, settings: { ...mem.settings, theme: 'lite' } as Settings }, diff, bases);
    expect(calm.diff.items.put.map((i) => i.title)).toEqual(['Vorher']);
    expect(calm.diff.settings).toEqual({ hideDone: true, theme: 'auto' });
    expect(calm.skipped).toBe(false);
  });
});
