// Late lines (R13-U5W1-B7; r13-sr2 requirement 1, P-SR2-1 and V-3 in .werkstatt/release-1.0/sa0/ERGEBNIS.md): a note written
// offline is not lost when another device removed the item without knowing it. First the SA0 cases (A1, taken over from
// .werkstatt/release-1.0/sa0/kern.test.ts, only the import paths adapted), red before r13-sr2; then the property test of the rule
// over three devices on the store path (syncStoreDevice.ts) and the knowledge (V-3) case by case.
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { canvasCardId, DEFAULT_CANVAS_ID, defaultCanvas } from '../../src/core/canvas/cardRules';
import type { CanvasCard, Column, Document, Item, Recurrence } from '../../src/core/domain/types';
import { canonicalJson } from '../../src/core/sync/canonical';
import type { SyncResult } from '../../src/core/sync/engine';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MemoryTransport } from '../../src/core/sync/transport';
import { at, column, Dev, item, noteOf } from './syncSa0Device';
import { dataText, StoreDevice } from './syncStoreDevice';

// the store-path devices import syncStore (as tests/unit/syncStore.test.ts does)
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

describe('A1 späte Zeilen (R13-U5W1-B7)', () => {
  for (const kind of ['gewöhnliches Element', 'Wochen-Kasterl'] as const) {
    it(`${kind}: eine offline geschriebene Notiz geht nicht verloren, wenn ein Gerät das Element ohne sie entfernt`, async () => {
      const folder = new MemoryTransport();
      const [a, b, c] = [new Dev('dev-a', folder), new Dev('dev-b', folder), new Dev('dev-c', folder)];
      const x = kind === 'Wochen-Kasterl' ? item('s1~2026-W45', { recurrenceId: 's1', date: '2026-11-04' }) : item('x1');
      c.edit((d) => ({ ...d, columns: [column], items: [x] }));
      await c.sync(at(1));
      await a.sync(at(2));
      await b.sync(at(2));
      // B writes a note offline at T+5; A syncs at T+6 (the note is not in the folder yet); B uploads it at T+7
      b.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === x.id ? { ...i, note: 'Knie', updatedAt: at(5) } : i)) }));
      await a.sync(at(6));
      await b.sync(at(7));
      // A removes the item at T+8 without having seen the note (its last sync was T+6) and syncs at T+9
      a.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== x.id) }));
      const ra = await a.sync(at(9));
      const rb = await b.sync(at(10));
      // Auftrag SR2 Anforderung 1: the item comes back with the note (or is listed visibly) – here: kept with the note
      expect(noteOf(rb.data, x.id)).toBe('Knie');
      expect(noteOf(ra.data, x.id) ?? noteOf((await a.sync(at(11))).data, x.id)).toBe('Knie');
    });
  }
});

// --- Property test P-SR2-1 -----------------------------------------------------------------------------------------------

const T0 = Date.UTC(2026, 10, 2, 8, 0, 0);
const MINUTE = 60_000;
const RULE1_RUNS = 2000;
const RULE1_SEED = 13_2201;

type Kind = 'item' | 'weekItem' | 'document' | 'card';
const COLUMNS: Column[] = [
  { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T0, updatedAt: T0 },
  { id: 'c2', name: 'Haus', colorKey: 'blue', order: 1, createdAt: T0, updatedAt: T0 },
];
const DOC: Document = { id: 'd1', title: 'Plan', markdown: 'Anfang', kind: 'document', createdAt: T0, updatedAt: T0 };
const CARD_BASE: CanvasCard = { id: '', canvasId: DEFAULT_CANVAS_ID, kind: 'document', refId: 'd1', x: 16, y: 32, width: 360, z: 'a0', collapsed: false, createdAt: T0, updatedAt: T0 };
const CARD: CanvasCard = { ...CARD_BASE, id: canvasCardId(CARD_BASE.canvasId, CARD_BASE.kind, CARD_BASE.refId) };
const ITEM: Item = { id: 'x1', title: 'Laufen', columnId: 'c1', week: '2026-W45', sortKey: 'a0', createdAt: T0, updatedAt: T0 };
const WEEK_ITEM: Item = { ...ITEM, id: 's1~2026-W45', recurrenceId: 's1', date: '2026-11-04' };

/** Per kind: the seed, the record, the change of B (a person's text, note or card) and of C (a move or a title), as values. */
interface KindSpec {
  seed: () => SyncData;
  find: (d: SyncData) => Record<string, unknown> | undefined;
  editB: (d: SyncData, at: number) => SyncData;
  editC: (d: SyncData, at: number) => SyncData;
  valueB: (r: Record<string, unknown>) => unknown;
  valueC: (r: Record<string, unknown>) => unknown;
  b: unknown;
  c: unknown;
}

const withSeed = (extra: Partial<SyncData>): SyncData => ({ ...emptySyncData(), columns: COLUMNS, canvases: [defaultCanvas()], documents: [DOC], ...extra });
const itemSpec = (x: Item): KindSpec => ({
  seed: () => withSeed({ items: [x] }),
  find: (d) => d.items.find((i) => i.id === x.id) as Record<string, unknown> | undefined,
  editB: (d, t) => ({ ...d, items: d.items.map((i) => (i.id === x.id ? { ...i, note: 'Knie', updatedAt: t } : i)) }),
  editC: (d, t) => ({ ...d, items: d.items.map((i) => (i.id === x.id ? { ...i, columnId: 'c2', updatedAt: t } : i)) }),
  valueB: (r) => r.note,
  valueC: (r) => r.columnId,
  b: 'Knie',
  c: 'c2',
});
const SPECS: Record<Kind, KindSpec> = {
  item: itemSpec(ITEM),
  weekItem: itemSpec(WEEK_ITEM),
  document: {
    seed: () => withSeed({}),
    find: (d) => d.documents.find((x) => x.id === 'd1') as Record<string, unknown> | undefined,
    editB: (d, t) => ({ ...d, documents: d.documents.map((x) => (x.id === 'd1' ? { ...x, markdown: 'Anfang\n\nvon B', updatedAt: t } : x)) }),
    editC: (d, t) => ({ ...d, documents: d.documents.map((x) => (x.id === 'd1' ? { ...x, title: 'Plan von C', updatedAt: t } : x)) }),
    valueB: (r) => r.markdown,
    valueC: (r) => r.title,
    b: 'Anfang\n\nvon B',
    c: 'Plan von C',
  },
  card: {
    seed: () => withSeed({ canvasCards: [CARD] }),
    find: (d) => d.canvasCards.find((x) => x.id === CARD.id) as Record<string, unknown> | undefined,
    editB: (d, t) => ({ ...d, canvasCards: d.canvasCards.map((x) => (x.id === CARD.id ? { ...x, collapsed: true, updatedAt: t } : x)) }),
    editC: (d, t) => ({ ...d, canvasCards: d.canvasCards.map((x) => (x.id === CARD.id ? { ...x, x: 400, y: 200, updatedAt: t } : x)) }),
    valueB: (r) => r.collapsed,
    valueC: (r) => [r.x, r.y],
    b: true,
    c: [400, 200],
  },
};
const removeFrom = (kind: Kind, d: SyncData): SyncData => {
  // a card whose document is gone stays as a placeholder (materialize) – removing the document removes only it
  if (kind === 'document') return { ...d, documents: d.documents.filter((x) => x.id !== 'd1') };
  if (kind === 'card') return { ...d, canvasCards: d.canvasCards.filter((x) => x.id !== CARD.id) };
  const id = (kind === 'item' ? ITEM : WEEK_ITEM).id;
  return { ...d, items: d.items.filter((i) => i.id !== id) };
};

type Step = { kind: 'sync'; dev: 'A' | 'B' | 'C'; noSnapshot: boolean; dt: number } | { kind: 'B' | 'A' | 'C'; dt: number };

const arbCase = fc.record({
  kind: fc.constantFrom<Kind>('item', 'weekItem', 'document', 'card'),
  // B's change before the removal (uploaded and read by A), after it, at the same time (no run between), or anywhere
  order: fc.constantFrom('vor', 'nach', 'zugleich', 'frei'),
  syncs: fc.array(fc.record({ dev: fc.constantFrom<'A' | 'B' | 'C'>('A', 'B', 'C'), noSnapshot: fc.boolean(), dt: fc.integer({ min: 1, max: 180 }) }), { maxLength: 7 }),
  posB: fc.nat({ max: 20 }),
  posA: fc.nat({ max: 20 }),
  posC: fc.nat({ max: 20 }),
  withC: fc.boolean(),
  // runs of the removing device right after the removal (P-SR2-1: 0, 1, at least 3)
  aRuns: fc.constantFrom(0, 1, 3),
  dts: fc.tuple(fc.integer({ min: 1, max: 180 }), fc.integer({ min: 1, max: 180 }), fc.integer({ min: 1, max: 180 })),
});
type Case = typeof arbCase extends fc.Arbitrary<infer C> ? C : never;

function schedule(c: Case): Step[] {
  const steps: Step[] = c.syncs.map((s) => ({ kind: 'sync', ...s }));
  const at = (pos: number, from = 0) => from + (pos % (steps.length - from + 1));
  const sync = (dev: 'A' | 'B' | 'C'): Step => ({ kind: 'sync', dev, noSnapshot: false, dt: 1 });
  const b: Step = { kind: 'B', dt: c.dts[0] };
  const removal: Step[] = [{ kind: 'A', dt: c.dts[1] }, ...Array.from({ length: c.aRuns }, () => sync('A'))];
  if (c.order === 'vor') {
    const i = at(c.posB);
    steps.splice(i, 0, b, sync('B'), sync('A'));
    steps.splice(at(c.posA, i + 3), 0, ...removal);
  } else if (c.order === 'nach') {
    const i = at(c.posA);
    steps.splice(i, 0, ...removal);
    steps.splice(at(c.posB, i + removal.length), 0, b);
  } else if (c.order === 'zugleich') {
    steps.splice(at(c.posA), 0, ...(c.posB % 2 ? [b, ...removal] : [removal[0], b, ...removal.slice(1)]));
  } else {
    steps.splice(at(c.posB), 0, b);
    steps.splice(at(c.posA), 0, ...removal);
  }
  if (c.withC) steps.splice(at(c.posC), 0, { kind: 'C', dt: c.dts[2] });
  return steps;
}

const stats = { cases: 0, mustLive: 0, informed: 0, refused: 0, revived: 0, kinds: {} as Record<string, number>, orders: {} as Record<string, number>, aRuns: {} as Record<string, number>, noSnapshotRuns: 0 };

async function runCase(c: Case): Promise<void> {
  const spec = SPECS[c.kind];
  const folder = new MemoryTransport();
  const dev = { A: new StoreDevice('dev-a', folder), B: new StoreDevice('dev-b', folder), C: new StoreDevice('dev-c', folder) };
  let t = T0 + MINUTE;
  dev.C.edit(() => spec.seed());
  await dev.C.sync(t);
  for (const d of [dev.A, dev.B]) await d.sync((t += MINUTE));
  let bEdited = false;
  let cEdited = false;
  let bKnownToA = false;
  let cKnownToA = false;
  for (const step of schedule(c)) {
    t += step.dt * MINUTE;
    if (step.kind === 'sync') {
      if (step.noSnapshot) stats.noSnapshotRuns++;
      await dev[step.dev].sync(t, { noSnapshot: step.noSnapshot });
    } else if (step.kind === 'B') {
      if (spec.find(dev.B.data)) {
        dev.B.edit((d) => spec.editB(d, t));
        bEdited = true;
      }
    } else if (step.kind === 'C') {
      if (spec.find(dev.C.data)) {
        dev.C.edit((d) => spec.editC(d, t));
        cEdited = true;
      }
    } else {
      // the person on A removes the record with what A's device shows now
      const shown = spec.find(dev.A.data);
      expect(shown, 'A still has the record').toBeDefined();
      bKnownToA = bEdited && canonicalJson(spec.valueB(shown!) ?? null) === canonicalJson(spec.b);
      cKnownToA = cEdited && canonicalJson(spec.valueC(shown!) ?? null) === canonicalJson(spec.c);
      dev.A.edit((d) => removeFrom(c.kind, d));
    }
  }
  // quiet: every device syncs until nothing changes (three rounds; the last must change nothing)
  for (let round = 0; round < 3; round++) for (const d of [dev.A, dev.B, dev.C]) await d.sync((t += MINUTE));
  const finals = [dev.A, dev.B, dev.C].map((d) => dataText(d.data));
  // G1: every device the same
  expect(finals[1]).toBe(finals[0]);
  expect(finals[2]).toBe(finals[0]);
  for (const d of [dev.A, dev.B, dev.C]) {
    const last = d.results[d.results.length - 1];
    expect(last.invalid).toEqual([]);
    expect(last.quarantine).toEqual([]);
    expect(last.appended, `${d.id} quiet`).toBe(0);
  }
  // G2: a change the removing person had not seen is never lost – the record lives with it; else the removal stands
  const mustLive = (bEdited && !bKnownToA) || (cEdited && !cKnownToA);
  const final = spec.find(dev.A.data);
  const all: SyncResult[] = [...dev.A.results, ...dev.B.results, ...dev.C.results];
  const refused = all.some((r) => r.refused.length > 0);
  const revived = all.some((r) => r.revived.length > 0);
  stats.cases++;
  stats.kinds[c.kind] = (stats.kinds[c.kind] ?? 0) + 1;
  stats.orders[c.order] = (stats.orders[c.order] ?? 0) + 1;
  stats.aRuns[c.aRuns] = (stats.aRuns[c.aRuns] ?? 0) + 1;
  if (refused) stats.refused++;
  if (revived) stats.revived++;
  if (mustLive) {
    stats.mustLive++;
    expect(final, `${c.kind}: the unseen change keeps the record`).toBeDefined();
    if (bEdited) expect(spec.valueB(final!)).toEqual(spec.b);
    if (cEdited) expect(spec.valueC(final!)).toEqual(spec.c);
    // visible: a refused removal or a record put back (a week item may also stay by its own rule, R13-U5W1-B1)
    if (c.kind !== 'weekItem') expect(refused || revived, 'refused or revived').toBe(true);
  } else {
    stats.informed++;
    expect(final, `${c.kind}: an informed removal stays at the first attempt`).toBeUndefined();
  }
}

describe('P-SR2-1 late lines: property over three devices (store path, 2000 cases)', () => {
  it(
    'nothing a person changed unseen is lost by a removal; an informed removal stays; every device ends alike – item, week item, document, pinboard card; removal 0, 1 or 3 runs before the late line; runs without own snapshot',
    async () => {
      await fc.assert(fc.asyncProperty(arbCase, runCase), { numRuns: RULE1_RUNS, seed: RULE1_SEED });
      console.info(`P-SR2-1 Statistik: ${JSON.stringify(stats)}`);
      // both outcomes are covered broadly
      expect(stats.mustLive).toBeGreaterThan(RULE1_RUNS / 10);
      expect(stats.informed).toBeGreaterThan(RULE1_RUNS / 20);
    },
    300_000,
  );
});

// --- The reviewer's cases of P-SR2-1 (V-2: .werkstatt/release-1.0/sa0/pruefung/sync-korrektheit/regeln.test.ts), taken over with
// their expectations against the product code – devices on the store path instead of the reviewer's re-built rule ------------------

describe('Prüfer-Fälle P-SR2-1 (regeln.test.ts) gegen den Produktcode', () => {
  const setup = async () => {
    const folder = new MemoryTransport();
    const [a, b, c] = [new StoreDevice('dev-a', folder), new StoreDevice('dev-b', folder), new StoreDevice('dev-c', folder)];
    c.edit(() => ({ ...emptySyncData(), columns: COLUMNS, items: [{ ...ITEM, createdAt: at(1), updatedAt: at(1) }] }));
    await c.sync(at(1));
    await a.sync(at(2));
    await b.sync(at(2));
    b.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Knie', updatedAt: at(5) })) }));
    await b.sync(at(7));
    return { a, b, c, folder };
  };

  it('P-SR2-1 × P-SU2-1 Kontrolle (Snapshot je Lauf): wer die Notiz gesehen hat und dann entfernt, entfernt wirklich', async () => {
    const { a } = await setup();
    const seen = await a.sync(at(8));
    expect(noteOf(seen.data, 'x1')).toBe('Knie');
    a.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== 'x1') }));
    const r = await a.sync(at(10));
    expect(r.data.items.some((i) => i.id === 'x1')).toBe(false);
  });

  it('P-SR2-1 × P-SU2-1 mit SU2 (kein Snapshot im Lauf, der die Notiz las): die informierte Entfernung bleibt – auch beim zweiten Versuch', async () => {
    const { a } = await setup();
    const seen = await a.sync(at(8), { noSnapshot: true });
    expect(noteOf(seen.data, 'x1')).toBe('Knie');
    for (const k of [10, 12]) {
      a.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== 'x1') }));
      const r = await a.sync(at(k), { noSnapshot: true });
      expect(r.data.items.some((i) => i.id === 'x1'), `Entfernen bei T+${k}`).toBe(false);
    }
  });

  it('Wiederherstellen durch B: eine gleichzeitige Verschiebung von C (ohne den Grabstein gesehen zu haben) überlebt', async () => {
    for (const cBeforeRemoval of [true, false]) {
      const folder = new MemoryTransport();
      const [a, b, c] = [new StoreDevice('dev-a', folder), new StoreDevice('dev-b', folder), new StoreDevice('dev-c', folder)];
      c.edit(() => ({ ...emptySyncData(), columns: COLUMNS, items: [{ ...ITEM, createdAt: at(1), updatedAt: at(1) }] }));
      await c.sync(at(1));
      await a.sync(at(2));
      await b.sync(at(2));
      // B notes offline (T+5), C moves offline (T+5:30 or T+6:30), A removes x1 at T+6 without having seen either
      b.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Knie', updatedAt: at(5) })) }));
      const cAt = cBeforeRemoval ? at(5) + 30_000 : at(6) + 30_000;
      c.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, columnId: 'c2', updatedAt: cAt })) }));
      a.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== 'x1') }));
      await a.sync(at(6));
      await b.sync(at(7)); // B's note on A's tombstone: put back
      await c.sync(at(8)); // C uploads its move
      for (let round = 0; round < 2; round++) for (const d of [a, b, c]) await d.sync(at(9 + round));
      for (const d of [a, b, c]) {
        const x1 = d.data.items.find((i) => i.id === 'x1');
        expect(x1?.note).toBe('Knie');
        expect(x1?.columnId, `C verschob bei ${(cAt - at(0)) / 60_000} min`).toBe('c2');
      }
    }
  });

  it('a read-only run (schema gate) between: the change on the removed item goes up after the update and keeps it', async () => {
    const folder = new MemoryTransport();
    const [a, b] = [new StoreDevice('dev-a', folder), new StoreDevice('dev-b', folder)];
    a.edit(() => ({ ...emptySyncData(), columns: COLUMNS, items: [{ ...ITEM, createdAt: at(1), updatedAt: at(1) }] }));
    await a.sync(at(1));
    await b.sync(at(2));
    b.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Knie', updatedAt: at(5) })) }));
    a.edit((d) => ({ ...d, items: [] }));
    await a.sync(at(6));
    // B is read-only (a newer device in the folder): the rules count in memory, nothing goes up
    const ro = await b.sync(at(7), { readOnly: true });
    expect(ro.appended).toBe(0);
    expect(noteOf(b.data, 'x1')).toBe('Knie');
    // after the update: the held change goes up (a put of the difference on A's tombstone) and keeps the item
    await b.sync(at(8));
    await a.sync(at(9));
    await b.sync(at(10));
    for (const d of [a, b]) expect(noteOf(d.data, 'x1')).toBe('Knie');
  });

  it('Geltungsbereich Dokument: ein Gerät entfernt es ohne die späte Textänderung eines anderen – der Text geht nicht spurlos verloren', async () => {
    const folder = new MemoryTransport();
    const [a, b] = [new StoreDevice('dev-a', folder), new StoreDevice('dev-b', folder)];
    a.edit(() => ({ ...emptySyncData(), documents: [{ id: 'd1', title: 'Plan', markdown: 'Plan', kind: 'document', createdAt: at(1), updatedAt: at(1) }] }));
    await a.sync(at(1));
    await b.sync(at(2));
    // B adds offline (T+5), A removes the document at T+6 without having seen B's text; B uploads afterwards
    b.edit((d) => ({ ...d, documents: d.documents.map((x) => ({ ...x, markdown: 'Plan\n\nWichtig: Termin verschoben', updatedAt: at(5) })) }));
    a.edit((d) => ({ ...d, documents: [] }));
    await a.sync(at(6));
    await b.sync(at(7));
    await a.sync(at(8));
    for (const d of [a, b]) expect(JSON.stringify(d.data)).toContain('Termin verschoben');
  });
});

describe('Sammelrunde r13-gk1: Fälle aus Prüfung 1 von r13-sr2', () => {
  it('R13-SR2-B3 (H-110 c as written): the second device notes offline, the PC removes and syncs, then the second device, then the PC – the PC says once „wieder da“', async () => {
    const folder = new MemoryTransport();
    const [pc, ipad] = [new StoreDevice('dev-pc', folder), new StoreDevice('dev-ipad', folder)];
    pc.edit(() => ({ ...emptySyncData(), columns: COLUMNS, items: [{ ...ITEM, createdAt: at(1), updatedAt: at(1) }] }));
    await pc.sync(at(1));
    await ipad.sync(at(2));
    ipad.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'offline', updatedAt: at(5) })) }));
    pc.edit((d) => ({ ...d, items: [] }));
    const pc1 = await pc.sync(at(6));
    const ip1 = await ipad.sync(at(7));
    const pc2 = await pc.sync(at(8));
    const pc3 = await pc.sync(at(9));
    // the second device brings it back (rule 3), the removing device names it on its next run – and only then
    expect(ip1.revived).toEqual([{ entity: 'item', id: 'x1' }]);
    expect([pc1, pc2, pc3].map((r) => r.revived)).toEqual([[], [{ entity: 'item', id: 'x1' }], []]);
    for (const d of [pc, ipad]) expect(noteOf(d.data, 'x1')).toBe('offline');
  });

  for (const order of ['rename-first', 'remove-first'] as const) {
    it(`R13-SR2-B6 (P-SR2-1 pitfall d): a series rename on another device (title mirrored into its week items) brings no removed week item back – ${order}`, async () => {
      const series: Recurrence = { id: 'r1', seriesId: 'r1', title: 'Laufen', columnId: 'c1', unit: 'week', every: 1, weekdays: [3], from: '2026-11-02', createdAt: T0, updatedAt: T0 };
      const weekItem: Item = { id: 'r1~2026-W45', title: 'Laufen', columnId: 'c1', week: '2026-W45', sortKey: 'a0', recurrenceId: 'r1', date: '2026-11-04', createdAt: T0, updatedAt: T0 };
      const folder = new MemoryTransport();
      const [a, b] = [new StoreDevice('dev-a', folder), new StoreDevice('dev-b', folder)];
      a.edit(() => ({ ...emptySyncData(), columns: COLUMNS, recurrences: [series], items: [weekItem, { ...ITEM, sortKey: 'a1' }] }));
      await a.sync(T0 + MINUTE);
      await b.sync(T0 + 2 * MINUTE);
      const rename = () =>
        b.edit((d) => ({
          ...d,
          recurrences: (d.recurrences ?? []).map((r) => (r.id === 'r1' ? { ...r, title: 'Joggen', updatedAt: T0 + 5 * MINUTE } : r)),
          items: d.items.map((i) => (i.recurrenceId === 'r1' ? { ...i, title: 'Joggen', updatedAt: T0 + 5 * MINUTE } : i)),
        }));
      const remove = () => a.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== weekItem.id) }));
      if (order === 'rename-first') {
        rename();
        await b.sync(T0 + 6 * MINUTE);
        remove(); // A has not read B's rename
        await a.sync(T0 + 7 * MINUTE);
      } else {
        remove();
        await a.sync(T0 + 6 * MINUTE);
        rename(); // B has not read A's removal
        await b.sync(T0 + 7 * MINUTE);
      }
      let t = T0 + 10 * MINUTE;
      for (let round = 0; round < 3; round++) for (const d of [a, b]) await d.sync((t += MINUTE));
      expect(dataText(a.data)).toBe(dataText(b.data));
      expect(a.data.items.find((i) => i.id === weekItem.id), 'week item stays removed').toBeUndefined();
      expect(a.data.recurrences?.find((r) => r.id === 'r1')?.title).toBe('Joggen');
    });
  }
});
