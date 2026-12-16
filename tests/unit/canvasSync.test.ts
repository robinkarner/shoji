// Pinboards in the sync (r12c/p17a requirement 2, early check (b)): two devices over one folder (runSync, MemoryTransport) –
// moving a card at the same time on both ends at the younger move as a whole (x and y coupled, never x of one device and y of the
// other; width and height likewise), the same document placed on „Allgemein“ on both devices is ONE card, removing and placing
// again revives the card, a card of a pinboard deleted elsewhere goes with it, a card whose target was deleted stays (placeholder).
// Plus the op check: a coupled group only whole, a card's fields must match its id; and materialize and the diff with pinboards
// (an invalid card or pinboard is reported once, a fixed order, omitFromDiff over every table).

import { describe, expect, it } from 'vitest';

import { canvasCardId, canvasEdgeId, DEFAULT_CANVAS_ID, defaultCanvas } from '../../src/core/canvas/cardRules';
import { newEdge, restingEdges } from '../../src/core/canvas/edges';
import type { CanvasCard, Document } from '../../src/core/domain/types';
import { runSync } from '../../src/core/sync/engine';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createLogLine } from '../../src/core/sync/logCodec';
import { diffSyncData, materialize, omitFromDiff, syncRecordKey } from '../../src/core/sync/materialize';
import { mergeLines } from '../../src/core/sync/merge';
import { checkOp, diffToOps, putOps } from '../../src/core/sync/ops';
import { COUPLED_FIELDS, emptySyncData, type SyncData, withCoupledFields } from '../../src/core/sync/schema';
import { MemoryTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';

const T = Date.UTC(2026, 9, 23, 9, 0, 0);
const A = 'dev-a';
const B = 'dev-b';

const doc = (id: string, over: Partial<Document> = {}): Document => ({ id, title: id, markdown: `# ${id}`, kind: 'document', createdAt: T, updatedAt: T, ...over });
const card = (refId: string, over: Partial<CanvasCard> = {}): CanvasCard => {
  const c: CanvasCard = { id: '', canvasId: DEFAULT_CANVAS_ID, kind: 'document', refId, x: 16, y: 32, width: 360, z: 'a0', collapsed: false, createdAt: T, updatedAt: T, ...over };
  return { ...c, id: canvasCardId(c.canvasId, c.kind, c.refId) };
};

function seed(): SyncData {
  return {
    ...emptySyncData(),
    columns: [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T }],
    items: [{ id: 'i1', title: 'Laufen', columnId: 'c1', week: '2026-W43', sortKey: 'a0', createdAt: T, updatedAt: T }],
    documents: [doc('d1'), doc('d2')],
    canvases: [defaultCanvas()],
    canvasCards: [card('d1')],
  };
}

/** A device with its own clock and outbox; `change` turns an edit of its state into ops (diffToOps, as the app's sync does). */
class Device {
  hlc: string | undefined;
  outbox: SyncOp[] = [];
  data: SyncData = emptySyncData();
  constructor(
    readonly id: string,
    readonly folder: MemoryTransport,
    public now = T,
  ) {}

  private tick(): string {
    const cur = unpackHlc(this.hlc) ?? zeroHlc(this.id);
    this.hlc = packHlc(tickHlc(cur, this.now));
    return this.hlc;
  }

  change(edit: (d: SyncData) => SyncData): void {
    const next = edit(structuredClone(this.data));
    const ops = diffToOps(this.data, next, this.tick(), this.id);
    for (const op of ops) expect(checkOp(op), JSON.stringify(op)).toBeUndefined();
    this.outbox.push(...ops);
    this.data = next;
  }

  async sync(): Promise<SyncData> {
    const r = await runSync(this.folder, { hlc: this.hlc, outbox: this.outbox }, this.id, () => this.now);
    this.outbox = this.outbox.slice(r.consumed);
    this.hlc = this.hlc !== undefined && compareHlc(this.hlc, r.hlc) > 0 ? this.hlc : r.hlc;
    expect(r.invalid).toEqual([]);
    expect(r.quarantine).toEqual([]);
    this.data = r.data;
    return r.data;
  }
}

const moveCard = (id: string, fields: Partial<CanvasCard>, at: number) => (d: SyncData): SyncData => ({
  ...d,
  canvasCards: d.canvasCards.map((c) => (c.id === id ? { ...c, ...fields, updatedAt: at } : c)),
});

async function twoDevices(): Promise<{ a: Device; b: Device }> {
  const folder = new MemoryTransport();
  const a = new Device(A, folder);
  a.change(() => seed());
  await a.sync();
  const b = new Device(B, folder, T + 5);
  await b.sync();
  expect(b.data).toEqual(a.data);
  return { a, b };
}

describe('sync of pinboards: two devices (requirement 2)', () => {
  it('the pinboard and its card go up and arrive unchanged on the other device', async () => {
    const { b } = await twoDevices();
    expect(b.data.canvases).toEqual([defaultCanvas()]);
    expect(b.data.canvasCards).toEqual([card('d1')]);
  });

  it('moving one card at the same time on both devices: the younger move wins as a whole – never x of one and y of the other', async () => {
    const { a, b } = await twoDevices();
    const id = card('d1').id;
    a.now = T + 20;
    a.change(moveCard(id, { x: 400 }, a.now)); // A moves only horizontally
    b.now = T + 30;
    b.change(moveCard(id, { y: 800 }, b.now)); // B, later, only vertically
    // each op carries the whole position (COUPLED_FIELDS), though only one coordinate changed
    expect(a.outbox.map((op) => op.fields && Object.keys(op.fields).sort())).toEqual([['updatedAt', 'x', 'y']]);
    expect(b.outbox.map((op) => op.fields && Object.keys(op.fields).sort())).toEqual([['updatedAt', 'x', 'y']]);
    await a.sync();
    await b.sync();
    const ra = await a.sync();
    const rb = await b.sync();
    expect(ra).toEqual(rb);
    const moved = ra.canvasCards.find((c) => c.id === id)!;
    expect([moved.x, moved.y]).toEqual([16, 800]); // B's position exactly – not (400, 800)
  });

  it('the older move wins when it is the younger action, whatever the order of syncing; width and height are coupled too', async () => {
    const { a, b } = await twoDevices();
    const id = card('d1').id;
    b.now = T + 30;
    b.change(moveCard(id, { x: 96, y: 96, width: 480 }, b.now)); // B first, and syncs first
    await b.sync();
    a.now = T + 40;
    a.change(moveCard(id, { y: -64, height: 240 }, a.now)); // A later, without having seen B's move
    await a.sync();
    const rb = await b.sync();
    const result = rb.canvasCards.find((c) => c.id === id)!;
    expect([result.x, result.y, result.width, result.height]).toEqual([16, -64, 360, 240]); // A's card as A saw it
    expect(await a.sync()).toEqual(rb);
  });

  it('both devices place the same document on „Allgemein“ (each with its own default pinboard): one card, one pinboard', async () => {
    const folder = new MemoryTransport();
    const base = { ...emptySyncData(), documents: [doc('d1')] };
    const a = new Device(A, folder);
    a.change(() => base);
    await a.sync();
    const b = new Device(B, folder, T + 5);
    await b.sync();
    // offline, independently: each creates the default pinboard (same fixed id) and places d1 on it at another spot
    a.now = T + 10;
    a.change((d) => ({ ...d, canvases: [defaultCanvas()], canvasCards: [card('d1', { x: 0, y: 0, createdAt: a.now, updatedAt: a.now })] }));
    b.now = T + 20;
    b.change((d) => ({ ...d, canvases: [defaultCanvas()], canvasCards: [card('d1', { x: 512, y: 256, z: 'a3', createdAt: b.now, updatedAt: b.now })] }));
    await a.sync();
    await b.sync();
    const ra = await a.sync();
    expect(ra).toEqual(b.data);
    expect(ra.canvases.map((c) => c.id)).toEqual([DEFAULT_CANVAS_ID]);
    expect(ra.canvasCards).toHaveLength(1);
    expect(ra.canvasCards[0]).toMatchObject({ id: `${DEFAULT_CANVAS_ID}~doc~d1`, x: 512, y: 256 }); // the younger placement
  });

  it('removing a card and placing it again revives the same record (a younger put beats the tombstone)', async () => {
    const { a, b } = await twoDevices();
    const id = card('d1').id;
    a.now = T + 20;
    a.change((d) => ({ ...d, canvasCards: [] }));
    await a.sync();
    expect((await b.sync()).canvasCards).toEqual([]);
    b.now = T + 30;
    b.change((d) => ({ ...d, canvasCards: [card('d1', { x: 64, createdAt: b.now, updatedAt: b.now })] }));
    await b.sync();
    const back = (await a.sync()).canvasCards;
    expect(back.map((c) => [c.id, c.x])).toEqual([[id, 64]]);
  });

  it('a pinboard deleted on one device takes the card the other added meanwhile; a deleted target leaves its card (placeholder)', async () => {
    const { a, b } = await twoDevices();
    // a second pinboard both know
    a.now = T + 10;
    a.change((d) => ({ ...d, canvases: [...d.canvases, { id: 'cv2', title: 'Projekt', order: 1, createdAt: a.now, updatedAt: a.now }] }));
    await a.sync();
    await b.sync();
    a.now = T + 20;
    a.change((d) => ({ ...d, canvases: d.canvases.filter((c) => c.id !== 'cv2') })); // A deletes it
    b.now = T + 30;
    b.change((d) => ({ ...d, canvasCards: [...d.canvasCards, card('d2', { canvasId: 'cv2', createdAt: b.now, updatedAt: b.now })] })); // B adds a card to it
    // and A deletes the document of the card on „Allgemein“
    a.change((d) => ({ ...d, documents: d.documents.filter((x) => x.id !== 'd1') }));
    await a.sync();
    await b.sync();
    const ra = await a.sync();
    expect(ra).toEqual(b.data);
    expect(ra.canvases.map((c) => c.id)).toEqual([DEFAULT_CANVAS_ID]);
    expect(ra.canvasCards.map((c) => c.id)).toEqual([card('d1').id]); // d1 is gone, its card stays
    expect(ra.documents.map((d) => d.id)).toEqual(['d2']);
  });
});

describe('sync of pinboards: the op check', () => {
  const op = (fields: Record<string, unknown>, kind: SyncOp['kind'] = 'patch', id = card('d1').id): SyncOp => ({ hlc: packHlc(tickHlc(zeroHlc(A), T)), deviceId: A, entity: 'canvasCard', id, kind, fields: fields as SyncOp['fields'] });

  it('a coupled group only whole: x without y is refused; width with height (null = from the content) is fine', () => {
    expect(checkOp(op({ x: 16 }))?.reason).toBe('GROUP_PARTIAL');
    expect(checkOp(op({ height: 200 }))?.reason).toBe('GROUP_PARTIAL');
    expect(checkOp(op({ x: 16, y: 8 }))).toBeUndefined();
    expect(checkOp(op({ width: 360, height: null }))).toBeUndefined();
    expect(checkOp(op({ x: 1.5, y: 8 }))?.reason).toBe('FIELD_INVALID'); // whole numbers only
    expect(checkOp(op({ collapsed: true }))).toBeUndefined();
    expect(COUPLED_FIELDS.canvasCard).toEqual([
      ['x', 'y'],
      ['width', 'height'],
    ]);
    expect(withCoupledFields('canvasCard', ['height', 'z'])).toEqual(['height', 'z', 'width']);
    expect(withCoupledFields('item', ['title'])).toEqual(['title']);
    // r13-g17 (G17-E4): the estimated duration belongs to the placement group
    expect(withCoupledFields('item', ['date'])).toEqual(['date', 'week', 'timeRangeId', 'start', 'end', 'durationMin']);
  });

  it('a card’s fields must match its id (no second card of one target through a sync); ids of pinboards carry no „~“', () => {
    const full = { ...card('d1') } as Record<string, unknown>;
    delete full.id;
    expect(checkOp(op(full, 'put'))).toBeUndefined();
    expect(checkOp(op({ ...full, refId: 'd2' }, 'put'))?.reason).toBe('FIELD_INVALID');
    expect(checkOp(op({ ...full, canvasId: 'cv2' }, 'put'))?.reason).toBe('FIELD_INVALID');
    expect(checkOp(op({ ...full, kind: 'item' }, 'put'))?.reason).toBe('FIELD_INVALID');
    expect(checkOp(op({ ...full, kind: 'note' }, 'put'))).toBeUndefined(); // a note is the same target as a document
    expect(checkOp(op({ x: 0, y: 0 }, 'patch', 'kein-karten-id'))?.reason).toBe('SHAPE');
    expect(checkOp({ ...op({ title: 'X', order: 0, createdAt: T, updatedAt: T }, 'put', 'a~b'), entity: 'canvas' })?.reason).toBe('SHAPE');
    expect(checkOp({ ...op({ title: 'X', order: 0, createdAt: T, updatedAt: T }, 'put', DEFAULT_CANVAS_ID), entity: 'canvas' })).toBeUndefined();
  });
});

describe('sync of pinboards: materialize and the diff', () => {
  const at = (wall: number, node = A) => packHlc({ wall, counter: 0, node });
  let seq = 0;
  const lines = (ops: SyncOp[]) => ops.map((o) => createLogLine(o, ++seq));

  it('a card outside its size limits is reported invalid (all messages); a card of an invalid pinboard is not reported twice', () => {
    const bad = { ...card('d1', { width: 40 }) };
    const broken = { id: 'cv-leer', title: '  ', order: 1, createdAt: T, updatedAt: T };
    const onBroken = card('d2', { canvasId: 'cv-leer' });
    const state = mergeLines(undefined, [
      ...lines(putOps('canvas', [defaultCanvas(), broken], at(T), A)),
      ...lines(putOps('canvasCard', [bad, onBroken], at(T + 1), A)),
    ]);
    const m = materialize(state);
    expect(m.data.canvases.map((c) => c.id)).toEqual([DEFAULT_CANVAS_ID]);
    expect(m.data.canvasCards).toEqual([]);
    expect(m.invalid.map((i) => [i.entity, i.id, i.code])).toEqual([
      ['canvas', 'cv-leer', 'CANVAS_TITLE'],
      ['canvasCard', bad.id, 'CARD_SIZE'],
    ]);
  });

  it('links and orphans come out in a fixed order however the lines arrive', () => {
    const item = (id: string) => ({ id, title: id, columnId: 'c1', week: '2026-W43', sortKey: 'a0', createdAt: T, updatedAt: T });
    const ops: SyncOp[] = [
      ...putOps('column', [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T }], at(T), A),
      ...putOps('item', [item('i2'), item('i1')], at(T + 1), A),
      ...putOps('document', [doc('d2'), doc('d1')], at(T + 2), A),
      ...putOps('itemDocument', [{ itemId: 'i2', documentId: 'd1', sort: 0 }, { itemId: 'i1', documentId: 'd2', sort: 1 }, { itemId: 'i1', documentId: 'd1', sort: 0 }], at(T + 3), A),
      // changes of records whose put never arrived: orphans (a card's and an item's)
      { hlc: at(T + 4), deviceId: A, entity: 'item', id: 'ghost-1', kind: 'patch', fields: { title: 'x', updatedAt: T } },
      { hlc: at(T + 4), deviceId: A, entity: 'canvas', id: 'ghost-2', kind: 'patch', fields: { title: 'y', updatedAt: T } },
    ];
    const forward = materialize(mergeLines(undefined, lines(ops)));
    const backward = materialize(mergeLines(undefined, lines([...ops].reverse())));
    expect(forward.data.itemDocuments.map((l) => `${l.itemId}|${l.documentId}`)).toEqual(['i1|d1', 'i1|d2', 'i2|d1']);
    expect(backward.data.itemDocuments).toEqual(forward.data.itemDocuments);
    expect(forward.orphans).toEqual([
      { entity: 'canvas', id: 'ghost-2' },
      { entity: 'item', id: 'ghost-1' },
    ]);
    expect(backward.orphans).toEqual(forward.orphans);
  });

  it('omitFromDiff leaves out the named records of every table, pinboards and cards too, and counts again', () => {
    const before = emptySyncData();
    const after = seed();
    const diff = diffSyncData(before, after, []);
    expect(diff.canvases.put).toHaveLength(1);
    expect(diff.canvasCards.put).toHaveLength(1);
    const keys = new Set([syncRecordKey('canvas', DEFAULT_CANVAS_ID), syncRecordKey('canvasCard', card('d1').id), syncRecordKey('item', 'i1'), syncRecordKey('column', 'c1'), syncRecordKey('document', 'd1')]);
    const left = omitFromDiff(diff, keys);
    expect([left.canvases.put, left.canvasCards.put, left.items.put, left.columns.put].map((t) => t.length)).toEqual([0, 0, 0, 0]);
    expect(left.documents.put.map((d) => d.id)).toEqual(['d2']);
    expect(left.changes).toBe(1);
    const removal = omitFromDiff(diffSyncData(after, before, []), new Set([syncRecordKey('canvasCard', card('d1').id)]));
    expect(removal.canvasCards.remove).toEqual([]);
    expect(removal.canvases.remove).toEqual([DEFAULT_CANVAS_ID]);
  });
});

// ── r13-z0 requirement 8 (Abgleich): connections between cards on two devices ──

describe('sync of connections: two devices (r13-z0 requirement 8)', () => {
  const at = (d: Device) => d.now;
  /** Two cards on „Allgemein“ both devices know: d1's (from the seed) and d2's. */
  async function withTwoCards(): Promise<{ a: Device; b: Device; c1: CanvasCard; c2: CanvasCard }> {
    const { a, b } = await twoDevices();
    a.now = T + 10;
    const c2 = card('d2', { x: 600, createdAt: a.now, updatedAt: a.now });
    a.change((d) => ({ ...d, canvasCards: [...d.canvasCards, c2] }));
    await a.sync();
    await b.sync();
    return { a, b, c1: card('d1'), c2 };
  }

  it('both devices connect the same pair (each its own way round): ONE record, the younger connection', async () => {
    const { a, b, c1, c2 } = await withTwoCards();
    a.now = T + 20;
    a.change((d) => ({ ...d, canvasEdges: [newEdge(DEFAULT_CANVAS_ID, c1.id, c2.id, at(a))] }));
    b.now = T + 30;
    b.change((d) => ({ ...d, canvasEdges: [{ ...newEdge(DEFAULT_CANVAS_ID, c2.id, c1.id, at(b)), label: 'von B' }] }));
    await a.sync();
    await b.sync();
    const ra = await a.sync();
    expect(ra).toEqual(b.data);
    expect(ra.canvasEdges).toHaveLength(1);
    expect(ra.canvasEdges[0]).toMatchObject({ id: canvasEdgeId(DEFAULT_CANVAS_ID, c1.id, c2.id), fromCardId: c2.id, toCardId: c1.id, label: 'von B' });
  });

  it('one device takes a card off while the other connects it: nothing drawn, nothing lost; undo on the first shows the connection again', async () => {
    const { a, b, c1, c2 } = await withTwoCards();
    // A takes c2 off the pinboard (with the connections it knows: none) – B, meanwhile, connects c1 with c2
    a.now = T + 20;
    a.change((d) => ({ ...d, canvasCards: d.canvasCards.filter((c) => c.id !== c2.id) }));
    b.now = T + 30;
    const e = newEdge(DEFAULT_CANVAS_ID, c1.id, c2.id, at(b));
    b.change((d) => ({ ...d, canvasEdges: [e] }));
    await a.sync();
    await b.sync();
    const ra = await a.sync();
    expect(ra).toEqual(b.data);
    expect(ra.canvasCards.map((c) => c.id)).toEqual([c1.id]);
    expect(ra.canvasEdges).toEqual([e]); // kept (EDGE_CARD_MISSING is never a reason to remove it)
    const rectOf = (data: SyncData) => (id: string) => {
      const c = data.canvasCards.find((x) => x.id === id);
      return c ? { x: c.x, y: c.y, width: c.width, height: 100 } : undefined;
    };
    expect(restingEdges(ra.canvasEdges, rectOf(ra), new Set())).toEqual([]); // not drawn
    // undo on A: the card comes back (a new revision) – the connection is drawn again on both devices
    a.now = T + 40;
    a.change((d) => ({ ...d, canvasCards: [...d.canvasCards, { ...c2, updatedAt: at(a) }] }));
    await a.sync();
    const rb = await b.sync();
    expect(rb.canvasCards.map((c) => c.id).sort()).toEqual([c1.id, c2.id].sort());
    expect(restingEdges(rb.canvasEdges, rectOf(rb), new Set()).map((d) => d.edge.id)).toEqual([e.id]);
  });

  it('reversing on one device and labelling on the other: both survive; from and to travel as one group', async () => {
    const { a, b, c1, c2 } = await withTwoCards();
    a.now = T + 20;
    const e = newEdge(DEFAULT_CANVAS_ID, c1.id, c2.id, at(a));
    a.change((d) => ({ ...d, canvasEdges: [e] }));
    await a.sync();
    await b.sync();
    a.now = T + 30;
    a.change((d) => ({ ...d, canvasEdges: d.canvasEdges.map((x) => ({ ...x, fromCardId: x.toCardId, toCardId: x.fromCardId, updatedAt: at(a) })) }));
    expect(a.outbox.map((op) => op.fields && Object.keys(op.fields).sort())).toEqual([['fromCardId', 'toCardId', 'updatedAt']]);
    b.now = T + 40;
    b.change((d) => ({ ...d, canvasEdges: d.canvasEdges.map((x) => ({ ...x, label: 'hängt ab', updatedAt: at(b) })) }));
    await a.sync();
    await b.sync();
    const ra = await a.sync();
    expect(ra).toEqual(b.data);
    expect(ra.canvasEdges).toEqual([expect.objectContaining({ fromCardId: c2.id, toCardId: c1.id, label: 'hängt ab' })]);
  });
});
