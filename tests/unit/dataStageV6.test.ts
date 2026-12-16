// Data stage v6 (r13-u5w1; U5 requirements 1 to 8, W1 requirements 4 to 7, Z0 data part 1 to 6; ADR 0018):
// - fields and checks: an item's kind (never a done appointment), labels, connections (EDGE_SELF, EDGE_CANVAS, EDGE_CARD_MISSING),
//   a note's shape, a column's compartments with their kind;
// - the derivation (ADR 0011): slotModeOf for old data, effectiveSlotId with kind, done and stage, the drop into a stage, and the
//   property over 2000 changes extended by done, kind, appointment and stage;
// - undo: one entry with a rule, a day entry and a week item (and a label and a connection) undone and redone exactly, in the
//   repository and in memory;
// - export and import: JSON and package with every new field and table, overlapping sections after two splits (R13-U5W1-B2),
//   the checks of parseExportBundle, „Als Kopie“ with new series ids and every derived id rewritten alike;
// - two devices over one folder (runSync, as canvasSync.test.ts): checking and „Als Termin“ at the same time never make a done
//   appointment; the same day checked twice is one entry; skipping and taking back at once – the younger wins, nothing comes
//   back; a connection reversed and relabelled at once keeps its two cards together; compartments and their kind as one group;
// - the sync's keep rule for touched week items (R13-U5W1-B1, weekItemsToKeep).

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { canvasCardId, canvasEdgeId, DEFAULT_CANVAS_ID, defaultCanvas } from '../../src/core/canvas/cardRules';
import { APP_NAME } from '../../src/core/domain/appName';
import { buildPackageFiles } from '../../src/core/exchange/exportPackage';
import { planImport } from '../../src/core/exchange/importModes';
import { readImport } from '../../src/core/exchange/importPackage';
import { writeZip } from '../../src/core/exchange/zip';
import { weekDays } from '../../src/core/domain/isoWeek';
import { applyPatch, beforeOf } from '../../src/core/domain/moveRules';
import {
  cellSections,
  columnSlotErrors,
  effectiveSlotId,
  makeSlot,
  normalizeSlotPatch,
  type SlotColumn,
  slotDropPatch,
  slotListOf,
  slotModeOf,
  withCanonicalSlots,
} from '../../src/core/domain/slots';
import {
  type CanvasCard,
  type CanvasEdge,
  type Column,
  DEFAULT_SETTINGS,
  type Item,
  type Label,
  type Patch,
  type Recurrence,
  type RecurrenceDay,
  type UndoEntry,
} from '../../src/core/domain/types';
import { validateCanvasCard, validateCanvasEdge, validateItem, validateLabel, validateSeries } from '../../src/core/domain/validate';
import { weekItemsToKeep } from '../../src/core/recurrence/syncKeep';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { type ExportBundle, parseExportBundle } from '../../src/core/store/repository';
import { mulberry32 } from '../../src/core/store/seed';
import { runSync } from '../../src/core/sync/engine';
import { compareHlc, type Hlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { diffSyncData, materialize } from '../../src/core/sync/materialize';
import { mergeLines } from '../../src/core/sync/merge';
import { checkOp, diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MemoryTransport } from '../../src/core/sync/transport';
import { LOG_VERSION, type LogLine, type SyncOp } from '../../src/core/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const WEEK = '2026-W44'; // Mo 2026-10-26 … So 2026-11-01
const DAYS = weekDays(WEEK);
const codes = (errors: readonly { code: string }[]) => errors.map((e) => e.code);
const item = (id: string, over: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'c1', week: WEEK, sortKey: 'a0', createdAt: T, updatedAt: T, ...over });
const ctx = { columns: [{ id: 'c1' }], timeRanges: [] };

const MO = makeSlot('mo', 'Mo');
const DI = makeSlot('di', 'Di');
const NOTES = makeSlot('n', 'Notizen');
const STAGES = [
  { id: 'p1', label: 'Plan' },
  { id: 'p2', label: 'Do' },
  { id: 'p3', label: 'Done' },
];
const FREE: SlotColumn = { slots: [MO, NOTES] };
const DAYS_COL: SlotColumn = { slots: [MO, DI] };
const PROJECT: SlotColumn = { slots: STAGES, slotMode: 'stages' };

// ---------------------------------------------------------------------------------------------------------------------------
// Fields and checks
// ---------------------------------------------------------------------------------------------------------------------------

describe('fields and checks (U5 requirement 1, Z0 data part 4)', () => {
  it('an item: a known kind, an appointment never done; label and series only by the form of the reference', () => {
    expect(validateItem(item('a', { kind: 'event' }), ctx)).toEqual([]);
    expect(validateItem(item('a', { doneAt: T }), ctx)).toEqual([]);
    expect(codes(validateItem(item('a', { kind: 'event', doneAt: T }), ctx))).toEqual(['EVENT_DONE']);
    expect(codes(validateItem(item('a', { kind: 'meeting' as never }), ctx))).toEqual(['KIND_INVALID']);
    expect(codes(validateItem(item('a', { labelId: '' }), ctx))).toEqual(['LABEL_INVALID']);
    // an unknown label means „none“ and stays stored (like a compartment the column no longer has)
    expect(validateItem(item('a', { labelId: 'gone' }), ctx)).toEqual([]);
    expect(codes(validateItem(item('a', { recurrenceId: 's1~2026-W44' }), ctx))).toEqual(['RECURRENCE_INVALID']);
    expect(validateItem(item('s1~2026-W44', { recurrenceId: 's1' }), ctx)).toEqual([]);
  });

  it('a label: name 1–24 characters, a symbol of the fixed list, an order; its column only by the form', () => {
    const label: Label = { id: 'l1', name: 'Wichtig', icon: 'star', columnId: 'c1', order: 0, createdAt: T, updatedAt: T };
    expect(validateLabel(label)).toEqual([]);
    expect(validateLabel({ ...label, columnId: undefined })).toEqual([]);
    expect(codes(validateLabel({ ...label, name: ' ' }))).toEqual(['LABEL_NAME']);
    expect(codes(validateLabel({ ...label, name: 'x'.repeat(25) }))).toEqual(['LABEL_NAME']);
    expect(validateLabel({ ...label, name: '🏃'.repeat(24) })).toEqual([]);
    expect(codes(validateLabel({ ...label, icon: 'rocket' as never }))).toEqual(['LABEL_ICON']);
    expect(codes(validateLabel({ ...label, order: Number.NaN }))).toEqual(['LABEL_ORDER']);
    expect(codes(validateLabel({ ...label, columnId: '' }))).toEqual(['LABEL_COLUMN']);
  });

  it('canvasEdgeId: one id per pinboard and unordered pair – both directions, both devices; short, without „|“, never a card id', () => {
    const a = canvasCardId(DEFAULT_CANVAS_ID, 'image', `sha256-${'a'.repeat(64)}`);
    const b = canvasCardId(DEFAULT_CANVAS_ID, 'image', `sha256-${'b'.repeat(64)}`);
    const id = canvasEdgeId(DEFAULT_CANVAS_ID, a, b);
    expect(canvasEdgeId(DEFAULT_CANVAS_ID, b, a)).toBe(id);
    expect(id.startsWith(`${DEFAULT_CANVAS_ID}~edge~`)).toBe(true);
    expect(id.length).toBeLessThan(80);
    expect(id.includes('|')).toBe(false);
    expect(canvasEdgeId('cv2', a, b)).not.toBe(id);
    expect(canvasEdgeId(DEFAULT_CANVAS_ID, a, `${b}x`)).not.toBe(id);
  });

  it('a connection: never a card with itself, both cards on its pinboard, its id from pinboard and pair; a missing card is a code, not removed', () => {
    const from = 'cv~doc~d1';
    const to = 'cv~doc~d2';
    const edge: CanvasEdge = { id: canvasEdgeId('cv', from, to), canvasId: 'cv', fromCardId: from, toCardId: to, ends: 'end', createdAt: T, updatedAt: T };
    const cardCanvas = new Map([
      [from, 'cv'],
      [to, 'cv'],
    ]);
    expect(validateCanvasEdge(edge, { canvasIds: new Set(['cv']), cardCanvas })).toEqual([]);
    expect(codes(validateCanvasEdge({ ...edge, toCardId: from, id: canvasEdgeId('cv', from, from) }))).toEqual(['EDGE_SELF']);
    expect(codes(validateCanvasEdge(edge, { canvasIds: new Set(['other']) }))).toEqual(['EDGE_CANVAS']);
    expect(codes(validateCanvasEdge(edge, { cardCanvas: new Map([...cardCanvas, [to, 'cv2']]) }))).toEqual(['EDGE_CANVAS']);
    expect(codes(validateCanvasEdge(edge, { cardCanvas: new Map([[from, 'cv']]) }))).toEqual(['EDGE_CARD_MISSING']);
    expect(codes(validateCanvasEdge({ ...edge, id: 'cv~edge~0' }))).toEqual(['EDGE_ID']);
    expect(codes(validateCanvasEdge({ ...edge, ends: 'start' as never }))).toEqual(['EDGE_ENDS']);
    expect(codes(validateCanvasEdge({ ...edge, label: 'zwei\nZeilen' }))).toEqual(['EDGE_LABEL']);
    expect(codes(validateCanvasEdge({ ...edge, label: 'x'.repeat(81) }))).toEqual(['EDGE_LABEL']);
    expect(validateCanvasEdge({ ...edge, label: 'x'.repeat(80), colorKey: 'green', ends: 'both' })).toEqual([]);
    expect(codes(validateCanvasEdge({ ...edge, colorKey: 'gold' as never }))).toEqual(['EDGE_COLOR']);
  });

  it('a note’s shape: one of the fixed list (unused until Z2; another kind ignores it – a merge never makes it invalid)', () => {
    const note: CanvasCard = { id: canvasCardId('cv', 'note', 'd1'), canvasId: 'cv', kind: 'note', refId: 'd1', x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: T, updatedAt: T };
    const ids = { canvasIds: new Set(['cv']) };
    for (const shape of ['rect', 'rounded', 'ellipse', 'diamond'] as const) expect(validateCanvasCard({ ...note, shape }, ids)).toEqual([]);
    expect(codes(validateCanvasCard({ ...note, shape: 'star' as never }, ids))).toEqual(['CARD_SHAPE']);
    const doc: CanvasCard = { ...note, kind: 'document', id: canvasCardId('cv', 'document', 'd1'), width: 360, shape: 'ellipse' };
    expect(validateCanvasCard(doc, ids)).toEqual([]);
  });

  it('compartments with their kind (columnSlotErrors): weekdays distinct and bound, 2 to 6 stages without weekdays', () => {
    expect(columnSlotErrors({ slots: [MO, NOTES] })).toEqual([]);
    expect(columnSlotErrors({ slots: [MO, DI], slotMode: 'weekdays' })).toEqual([]);
    expect(columnSlotErrors({ slots: [MO, NOTES], slotMode: 'weekdays' })).toHaveLength(1);
    expect(columnSlotErrors({ slots: [MO, makeSlot('mo2', 'Montag')], slotMode: 'weekdays' })).toHaveLength(1);
    expect(columnSlotErrors({ slots: STAGES, slotMode: 'stages' })).toEqual([]);
    expect(columnSlotErrors({ slots: STAGES.slice(0, 1), slotMode: 'stages' })).toHaveLength(1);
    expect(columnSlotErrors({ slots: [...STAGES, ...STAGES.map((s) => ({ ...s, id: `${s.id}b` })), { id: 'x', label: 'X' }], slotMode: 'stages' })).toHaveLength(1);
    expect(columnSlotErrors({ slots: [MO, ...STAGES], slotMode: 'stages' })).toHaveLength(1);
    expect(columnSlotErrors({ slots: STAGES, slotMode: 'kanban' })).toEqual(['Art der Fächer ist unbekannt']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// The derivation (ADR 0011, U5 requirement 2)
// ---------------------------------------------------------------------------------------------------------------------------

describe('slotModeOf and the one derivation with kind, done and stage (U5 requirement 2)', () => {
  it('slotModeOf: old columns need no rebuild – compartments all on days are „Wochentage“, mixed ones stay „Eigene“', () => {
    expect(slotModeOf(undefined)).toBe('free');
    expect(slotModeOf({})).toBe('free');
    expect(slotModeOf({ slots: [MO, DI] })).toBe('weekdays');
    expect(slotModeOf({ slots: [MO, NOTES] })).toBe('free');
    expect(slotModeOf({ slots: [MO, NOTES], slotMode: 'weekdays' })).toBe('weekdays');
    expect(slotModeOf(PROJECT)).toBe('stages');
  });

  it('„Eigene“ and „Wochentage“ derive exactly as before: the column gives the same answers as its plain list', () => {
    const rnd = mulberry32(5);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    for (let n = 0; n < 500; n++) {
      const it = item(`i${n}`, { date: pick([undefined, ...DAYS]), slotId: pick([undefined, 'mo', 'di', 'n', 'gone']), doneAt: pick([undefined, T]), kind: pick([undefined, 'event' as const]) });
      for (const col of [FREE, DAYS_COL]) expect(effectiveSlotId(it, col)).toBe(effectiveSlotId(it, col.slots ?? []));
    }
  });

  it('a project: a done task in the last stage, else its stored stage, else the first; an appointment never in the last', () => {
    expect(effectiveSlotId(item('a'), PROJECT)).toBe('p1');
    expect(effectiveSlotId(item('a', { slotId: 'p2' }), PROJECT)).toBe('p2');
    expect(effectiveSlotId(item('a', { slotId: 'p2', doneAt: T }), PROJECT)).toBe('p3');
    expect(effectiveSlotId(item('a', { slotId: 'p3' }), PROJECT)).toBe('p1');
    expect(effectiveSlotId(item('a', { slotId: 'gone' }), PROJECT)).toBe('p1');
    // a date binds nothing in a project (stages carry no weekday)
    expect(effectiveSlotId(item('a', { date: DAYS[0], slotId: 'p2' }), { ...PROJECT, slots: [...STAGES.slice(0, 2), { ...STAGES[2], weekday: 1 }] })).toBe('p2');
    expect(effectiveSlotId(item('a', { kind: 'event', slotId: 'p3' }), PROJECT)).toBe('p1');
    expect(effectiveSlotId(item('a', { kind: 'event', slotId: 'p2' }), PROJECT)).toBe('p2');
  });

  it('a drop into a stage: the last makes a task done (its stage stays for the way back), another opens it again; an appointment refuses the last', () => {
    const open = item('a', { columnId: 'c3', slotId: 'p2' });
    const done = slotDropPatch(open, PROJECT, 'p3', T + 5);
    expect(done).toEqual({ doneAt: T + 5 });
    const back = applyPatch(open, done);
    expect(effectiveSlotId(back, PROJECT)).toBe('p3');
    expect(slotDropPatch(back, PROJECT, 'p2', T + 6)).toEqual({ doneAt: undefined });
    expect(slotDropPatch(back, PROJECT, 'p1', T + 6)).toEqual({ doneAt: undefined, slotId: undefined });
    expect(slotDropPatch(open, PROJECT, null)).toEqual({ slotId: undefined });
    expect(slotDropPatch(item('e', { kind: 'event' }), PROJECT, 'p3', T)).toEqual({});
    // without a time a task cannot become done: it stays
    expect(slotDropPatch(open, PROJECT, 'p3')).toEqual({});
  });

  it('the sections of a project cell follow doneAt: a check moves the card to the last stage', () => {
    const cards = [item('a', { slotId: 'p2', sortKey: 'a0' }), item('b', { sortKey: 'a1' }), item('c', { doneAt: T, sortKey: 'a2' })];
    expect(cellSections(cards, PROJECT).counts).toEqual([1, 1, 1, 0]);
    expect(cellSections([cards[0], cards[1], { ...cards[2], doneAt: undefined }], PROJECT).counts).toEqual([2, 1, 0, 0]);
  });

  it('property (ADR 0011, 2000 random changes, with done, kind, appointment and stage): no change moves a card by itself, the stored form is canonical, undo is exact; a drop lands where it was dropped; never a done appointment or one in the last stage', () => {
    const rnd = mulberry32(61);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    const columns: Record<string, SlotColumn> = { c1: FREE, c2: DAYS_COL, c3: PROJECT, c4: {} };
    const sourceOf = (columnId: string) => columns[columnId];
    const refs = [undefined, 'mo', 'di', 'n', 'p1', 'p2', 'p3', 'gone'];
    let drops = 0;
    for (let n = 0; n < 2000; n++) {
      const kind = pick([undefined, undefined, 'event' as const]);
      const it = item(`i${n}`, { columnId: pick(['c1', 'c2', 'c3', 'c4']), date: pick([undefined, ...DAYS]), slotId: pick(refs), kind, doneAt: kind ? undefined : pick([undefined, T]) });
      const changes: Partial<Item>[] = [
        { date: pick([undefined, ...DAYS]) },
        { columnId: pick(['c1', 'c2', 'c3', 'c4']) },
        { title: 'x' },
        { slotId: pick(refs) },
        // checking (never an appointment) and „Als Termin“/„Als Aufgabe“ (the check goes in the same patch, U-E10)
        it.kind === 'event' ? { title: 'y' } : { doneAt: it.doneAt === undefined ? T + 1 : undefined },
        it.kind === 'event' ? { kind: undefined } : { kind: 'event', doneAt: undefined },
      ];
      const after = pick(changes);
      const out = withCanonicalSlots({ [it.id]: it }, [{ itemId: it.id, before: beforeOf(it, after), after }], sourceOf);
      const plain = applyPatch(it, after);
      const fixed = applyPatch(it, out[0].after);
      expect(effectiveSlotId(fixed, sourceOf(fixed.columnId))).toBe(effectiveSlotId(plain, sourceOf(plain.columnId)));
      expect(normalizeSlotPatch(fixed, sourceOf(fixed.columnId))).toEqual({});
      expect(applyPatch(fixed, out[0].before)).toEqual(it);
      expect(fixed.kind === 'event' && fixed.doneAt !== undefined).toBe(false);
      if (fixed.columnId === 'c3' && fixed.kind === 'event') expect(effectiveSlotId(fixed, PROJECT)).not.toBe('p3');
      // a drop into a section of its own column
      const col = sourceOf(fixed.columnId);
      const slots = slotListOf(col);
      if (slots.length === 0) continue;
      const target = pick([null, ...slots.map((s) => s.id)]);
      const patch = slotDropPatch(fixed, col, target, T + 2);
      const landed = applyPatch(fixed, patch);
      if (col === PROJECT && fixed.kind === 'event' && target === 'p3') {
        expect(patch).toEqual({});
        continue;
      }
      drops++;
      expect(effectiveSlotId(landed, col)).toBe(col === PROJECT ? (target ?? 'p1') : (target ?? undefined));
      expect(normalizeSlotPatch(landed, col)).toEqual({});
      expect(landed.kind === 'event' && landed.doneAt !== undefined).toBe(false);
    }
    expect(drops).toBeGreaterThan(1000);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Undo (U5 requirement 3, W1 requirement 7)
// ---------------------------------------------------------------------------------------------------------------------------

const RULE: Recurrence = { id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', counts: true, unit: 'week', every: 1, weekdays: [1, 3, 5], from: '2026-10-26', createdAt: T, updatedAt: T };
const DAY: RecurrenceDay = { id: 's1~2026-10-26', seriesId: 's1', key: '2026-10-26', doneAt: T, updatedAt: T };
const LABEL: Label = { id: 'l1', name: 'Wichtig', icon: 'star', columnId: 'c1', order: 0, createdAt: T, updatedAt: T };

let n = 0;
const state = () => useAppStore.getState();

describe('undo: one entry with a rule, a day entry and a week item (W1 requirement 7) and with a label and a connection (U5 requirement 3)', () => {
  beforeEach(() => {
    n++;
  });

  it('is undone and redone exactly – in the repository and in memory, also after a restart (the entry from the log)', async () => {
    const repo = createRepository(createDb(`stage-v6-undo-${n}`));
    const column: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T };
    await repo.putColumns([column]);
    // r13-w2: the week item carries its series' title (G2 no. 7) – the store's creation after loading would set it otherwise
    const weekItem = item(`s1~${WEEK}`, { title: RULE.title, recurrenceId: 's1', labelId: 'l1', kind: 'event', date: DAYS[0] });
    const edge: CanvasEdge = { id: canvasEdgeId(DEFAULT_CANVAS_ID, 'canvas-allgemein~doc~d1', 'canvas-allgemein~doc~d2'), canvasId: DEFAULT_CANVAS_ID, fromCardId: 'canvas-allgemein~doc~d1', toCardId: 'canvas-allgemein~doc~d2', ends: 'end', createdAt: T, updatedAt: T };
    // the state after the action (W2 „Als Routine“ with the first check, U11 a label, Z0 a connection) and its entry in the log
    const entry: UndoEntry = {
      id: 'u-v6',
      at: T,
      label: 'Wiederholung angelegt',
      patches: [{ itemId: weekItem.id, before: { id: undefined }, after: { ...weekItem } } as Patch],
      recurrences: [{ id: RULE.id, before: null, after: RULE }],
      recurrenceDays: [{ id: DAY.id, before: null, after: DAY }],
      labels: [{ id: LABEL.id, before: null, after: LABEL }],
      canvasEdges: [{ id: edge.id, before: null, after: edge }],
      view: 'board',
    };
    await repo.applyChangeSet({ items: [weekItem], recurrences: [RULE], recurrenceDays: [DAY], labels: [LABEL], canvases: [defaultCanvas()], canvasEdges: [edge] }, entry);
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [] });
    await state().init();
    expect(state().items[weekItem.id]).toEqual(weekItem);
    // r13-w2 (W-E9): the store creates the other week items of the rule after loading – they are no part of the entry; done
    // here before the undo, so the rows below are the entry's own
    await state().ensureRecurringWeeks();
    expect(state().items[weekItem.id]).toEqual(weekItem);

    await state().undo();
    expect(await repo.recurrences.list()).toEqual([]);
    expect(await repo.recurrences.days()).toEqual([]);
    expect(await repo.labels.list()).toEqual([]);
    expect(await repo.canvasEdges.list()).toEqual([]);
    expect((await repo.allItems()).map((i) => i.id)).not.toContain(weekItem.id);
    expect(state().items[weekItem.id]).toBeUndefined();

    await state().redo();
    expect(await repo.recurrences.list()).toEqual([RULE]);
    expect(await repo.recurrences.days()).toEqual([DAY]);
    expect(await repo.labels.list()).toEqual([LABEL]);
    expect(await repo.canvasEdges.list()).toEqual([edge]);
    const back = (await repo.allItems()).find((i) => i.id === weekItem.id);
    expect({ ...back, updatedAt: T }).toEqual(weekItem);
    expect(state().items[weekItem.id]).toMatchObject({ recurrenceId: 's1', labelId: 'l1', kind: 'event' });
  });

  it('a column’s kind in a column edit: undo gives „Eigene“ back (null in the log), redo the stages', async () => {
    const repo = createRepository(createDb(`stage-v6-col-${n}`));
    const column: Column = { id: 'c1', name: 'Projekt', colorKey: 'red', order: 0, slots: STAGES, slotMode: 'stages', createdAt: T, updatedAt: T };
    const entry: UndoEntry = { id: 'u-col', at: T, label: 'Art geändert', patches: [], columnEdits: [{ id: 'c1', before: { slots: [], slotMode: null }, after: { slots: STAGES, slotMode: 'stages' } }] };
    await repo.putColumns([column]);
    await repo.undo.push(entry);
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [] });
    await state().init();
    await state().undo();
    const undone = state().columns.find((c) => c.id === 'c1')!;
    expect('slotMode' in undone || 'slots' in undone).toBe(false);
    await state().redo();
    expect(state().columns.find((c) => c.id === 'c1')).toMatchObject({ slotMode: 'stages', slots: STAGES });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Export and import (U5 requirement 4, W1 requirement 6)
// ---------------------------------------------------------------------------------------------------------------------------

/** A data set with every new field and table: a project column, an appointment with a label, a routine split twice at once. */
function v6Bundle(): ExportBundle {
  const columns: Column[] = [
    { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, slots: [MO, DI], slotMode: 'weekdays', createdAt: T, updatedAt: T },
    { id: 'c3', name: 'Projekt', colorKey: 'red', order: 1, slots: STAGES, slotMode: 'stages', createdAt: T, updatedAt: T },
  ];
  // two devices split the series at once (X and Y): s1 ends before Y, both follow-ups are open – they overlap (R13-U5W1-B2)
  const recurrences: Recurrence[] = [
    { ...RULE, until: '2026-11-08' },
    { ...RULE, id: 's1~2026-11-02', from: '2026-11-02', weekdays: [2, 4], updatedAt: T + 1 },
    { ...RULE, id: 's1~2026-11-09', from: '2026-11-09', unit: 'day', every: 2, weekdays: undefined, start: '07:00', end: '07:30', updatedAt: T + 2 },
  ];
  const cards: CanvasCard[] = [
    { id: canvasCardId(DEFAULT_CANVAS_ID, 'item', `s1~${WEEK}`), canvasId: DEFAULT_CANVAS_ID, kind: 'item', refId: `s1~${WEEK}`, x: 0, y: 0, width: 220, z: 'a0', collapsed: false, createdAt: T, updatedAt: T },
    { id: canvasCardId(DEFAULT_CANVAS_ID, 'item', 'i5'), canvasId: DEFAULT_CANVAS_ID, kind: 'item', refId: 'i5', x: 320, y: 0, width: 220, z: 'a1', collapsed: false, createdAt: T, updatedAt: T },
  ];
  return {
    version: 1,
    exportedAt: T,
    columns,
    timeRanges: [],
    settings: DEFAULT_SETTINGS,
    items: [
      item(`s1~${WEEK}`, { recurrenceId: 's1', date: DAYS[0], slotId: undefined }),
      item('s1', { week: '2026-W43', recurrenceId: 's1', sortKey: 'a1' }),
      item('i5', { columnId: 'c3', kind: 'event', labelId: 'l1', slotId: 'p2', sortKey: 'a2' }),
    ],
    documents: [],
    itemDocuments: [],
    canvases: [defaultCanvas()],
    canvasCards: cards.map((c) => (c.refId === 'i5' ? c : c)),
    assets: [],
    labels: [LABEL, { ...LABEL, id: 'l2', name: 'Projekt', icon: 'briefcase', columnId: 'c3', order: 1 }],
    recurrences,
    recurrenceDays: [DAY, { id: 's1~2026-W45', seriesId: 's1', key: '2026-W45', skipped: true, updatedAt: T }],
    canvasEdges: [{ id: canvasEdgeId(DEFAULT_CANVAS_ID, cards[0].id, cards[1].id), canvasId: DEFAULT_CANVAS_ID, fromCardId: cards[0].id, toCardId: cards[1].id, ends: 'both', label: 'danach', createdAt: T, updatedAt: T }],
  };
}

const lists = (b: ExportBundle) => JSON.stringify([b.columns, b.items, b.canvasCards, b.labels, b.recurrences, b.recurrenceDays, b.canvasEdges]);

describe('export and import with every new field and table (U5 requirement 4, W1 requirement 6)', () => {
  it('JSON (version 1 stays) and package (format 2 stays) give back the same data set', () => {
    const b = v6Bundle();
    expect(lists(parseExportBundle(JSON.stringify(b)))).toBe(lists(b));
    const { files } = buildPackageFiles({ bundle: b, exportedAt: T, app: { name: APP_NAME, version: 'test' }, exportedLabel: '29.10.2026' });
    const source = readImport([{ name: 'paket.zip', bytes: writeZip(files, T) }]);
    expect(source.kind).toBe('package');
    if (source.kind !== 'package') return;
    expect(source.skippedFields).toEqual([]);
    expect(lists(source.bundle)).toBe(lists(b));
    const manifest = JSON.parse(new TextDecoder().decode(files[0].bytes)) as { formatVersion: number; counts: Record<string, number> };
    expect(manifest.formatVersion).toBe(2);
    expect(manifest.counts).toMatchObject({ labels: 2, recurrences: 3, recurrenceDays: 2, canvasEdges: 1 });
  });

  it('R13-U5W1-B2: overlapping sections after two splits at once are imported – only the app’s own actions check validateSeries', () => {
    const b = v6Bundle();
    expect(codes(validateSeries(b.recurrences))).toEqual(['SERIES_OVERLAP']);
    expect(parseExportBundle(JSON.stringify(b)).recurrences).toHaveLength(3);
  });

  it('parseExportBundle checks kind and compartments together, labels, sections, day entries and connections', () => {
    const bad = (change: (b: ExportBundle) => void) => {
      const b = v6Bundle();
      change(b);
      return () => parseExportBundle(JSON.stringify(b));
    };
    expect(bad((b) => (b.items[2] = { ...b.items[2], doneAt: T }))).toThrow(/nie erledigt/);
    expect(bad((b) => (b.columns[1] = { ...b.columns[1], slots: STAGES.slice(0, 1) }))).toThrow(/Stufen/);
    expect(bad((b) => (b.columns[0] = { ...b.columns[0], slots: [MO, NOTES] }))).toThrow(/Wochentag/);
    expect(bad((b) => (b.labels[0] = { ...b.labels[0], icon: 'rocket' as never }))).toThrow(/Kategorie/);
    expect(bad((b) => (b.recurrences[0] = { ...b.recurrences[0], columnId: 'weg' }))).toThrow(/Wiederholung/);
    expect(bad((b) => (b.recurrenceDays[0] = { ...b.recurrenceDays[0], id: 's2~2026-10-26' }))).toThrow(/Tageseintrag/);
    expect(bad((b) => (b.canvasEdges[0] = { ...b.canvasEdges[0], toCardId: b.canvasEdges[0].fromCardId }))).toThrow(/Verbindung/);
    // a connection whose card is missing stays (not drawn, never removed silently)
    expect(parseExportBundle(JSON.stringify({ ...v6Bundle(), canvasCards: [] })).canvasEdges).toHaveLength(1);
    // an older export without the lists: empty
    const { labels: _l, recurrences: _r, recurrenceDays: _d, canvasEdges: _e, ...old } = v6Bundle();
    const parsed = parseExportBundle(JSON.stringify({ ...old, items: old.items.slice(0, 2) }));
    expect([parsed.labels, parsed.recurrences, parsed.recurrenceDays, parsed.canvasEdges]).toEqual([[], [], [], []]);
  });

  it('„Als Kopie“: a new series id and every id derived from it rewritten alike; labels by name in the mapped column; connections anew from their cards', () => {
    let k = 0;
    const local: ExportBundle = { ...v6Bundle(), items: [], labels: [LABEL], recurrences: [], recurrenceDays: [], canvasCards: [], canvasEdges: [] };
    const { bundle } = planImport(local, { kind: 'backup', bundle: v6Bundle() }, 'copy', { newId: () => `n${++k}`, label: () => '', now: T });
    const series = bundle.recurrences.filter((r) => r.title === 'Laufen' && r.seriesId !== 's1');
    expect(new Set(series.map((r) => r.seriesId)).size).toBe(1);
    const sid = series[0].seriesId;
    expect(sid).not.toBe('s1');
    expect(series.map((r) => r.id).sort()).toEqual([sid, `${sid}~2026-11-02`, `${sid}~2026-11-09`]);
    const copies = bundle.items.filter((i) => i.recurrenceId === sid);
    expect(copies.map((i) => i.id).sort()).toEqual([sid, `${sid}~${WEEK}`]);
    expect(bundle.recurrenceDays.map((d) => d.id).sort()).toEqual([`${sid}~2026-10-26`, `${sid}~2026-W45`]);
    expect(bundle.recurrenceDays.every((d) => d.seriesId === sid)).toBe(true);
    // the label of the same name in the same column is this device's; the other one is new, in the column the copy maps to
    expect(bundle.labels.map((l) => l.id).sort()).toEqual(['l1', bundle.labels.find((l) => l.name === 'Projekt')!.id].sort());
    // the appointment's label „Wichtig“ is this device's of the same name and column
    const appointment = bundle.items.find((i) => i.kind === 'event' && i.id !== 'i5')!;
    expect(appointment.labelId).toBe('l1');
    // the copied connection joins the copied cards, its id from them
    const edges = bundle.canvasEdges;
    expect(edges).toHaveLength(1);
    const cardIds = new Set(bundle.canvasCards.map((c) => c.id));
    expect(cardIds.has(edges[0].fromCardId) && cardIds.has(edges[0].toCardId)).toBe(true);
    expect(edges[0].id).toBe(canvasEdgeId(edges[0].canvasId, edges[0].fromCardId, edges[0].toCardId));
    // the result is a valid data set
    expect(() => parseExportBundle(JSON.stringify(bundle))).not.toThrow();
    // „Zusammenführen“ and „Ersetzen“ keep the ids
    for (const mode of ['merge', 'replace'] as const) {
      const kept = planImport(local, { kind: 'backup', bundle: v6Bundle() }, mode, { newId: () => 'x', label: () => '', now: T }).bundle;
      expect(kept.recurrences.map((r) => r.id).sort()).toEqual(['s1', 's1~2026-11-02', 's1~2026-11-09']);
      expect(kept.recurrenceDays.map((d) => d.id).sort()).toEqual(['s1~2026-10-26', 's1~2026-W45']);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Two devices over one folder (U5 requirement 6, W1 requirement 5, Z0 data part 5)
// ---------------------------------------------------------------------------------------------------------------------------

/** A device with its own clock and outbox (canvasSync.test.ts): an edit becomes ops (diffToOps, as the app's sync does). */
class Device {
  hlc: string | undefined;
  outbox: SyncOp[] = [];
  data: SyncData = emptySyncData();
  constructor(
    readonly id: string,
    readonly folder: MemoryTransport,
    public now = T,
  ) {}

  change(edit: (d: SyncData) => SyncData): void {
    const next = edit(structuredClone(this.data));
    const cur = unpackHlc(this.hlc) ?? zeroHlc(this.id);
    this.hlc = packHlc(tickHlc(cur, this.now));
    const ops = diffToOps(this.data, next, this.hlc, this.id);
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

function seedData(): SyncData {
  return {
    ...emptySyncData(),
    columns: [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T }],
    items: [item('a', { columnId: 'c1' })],
    labels: [LABEL],
    recurrences: [RULE],
    canvases: [defaultCanvas()],
    canvasCards: ['d1', 'd2', 'd3'].map((d) => ({ id: canvasCardId(DEFAULT_CANVAS_ID, 'note', d), canvasId: DEFAULT_CANVAS_ID, kind: 'note' as const, refId: d, x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: T, updatedAt: T })),
  };
}

async function pair() {
  const folder = new MemoryTransport();
  const a = new Device('dev-a', folder);
  const b = new Device('dev-b', folder);
  a.change(() => seedData());
  await a.sync();
  await b.sync();
  return { a, b };
}

const patchItem = (id: string, fields: Partial<Item>, at: number) => (d: SyncData): SyncData => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...fields, updatedAt: at } : i)) });
const putDay = (day: RecurrenceDay) => (d: SyncData): SyncData => ({ ...d, recurrenceDays: [...d.recurrenceDays.filter((x) => x.id !== day.id), day] });

describe('two devices: data stage v6 in the sync', () => {
  it('checking on one device and „Als Termin“ on the other at the same time never make a done appointment – the younger action wins as a whole (both orders)', async () => {
    for (const younger of ['check', 'event'] as const) {
      const { a, b } = await pair();
      a.now = younger === 'check' ? T + 20 : T + 10;
      b.now = younger === 'event' ? T + 20 : T + 10;
      a.change(patchItem('a', { doneAt: a.now }, a.now));
      b.change(patchItem('a', { kind: 'event', doneAt: undefined }, b.now));
      await a.sync();
      await b.sync();
      await a.sync();
      for (const d of [a, b]) {
        const it = d.data.items.find((i) => i.id === 'a')!;
        expect(it.kind === 'event' && it.doneAt !== undefined, `${younger} on ${d.id}`).toBe(false);
        expect(it.kind, younger).toBe(younger === 'event' ? 'event' : undefined);
        expect(it.doneAt !== undefined, younger).toBe(younger === 'check');
      }
    }
  });

  it('the same day checked on both devices is ONE day entry (`<seriesId>~<date>`); skipping and taking back at once – the younger wins, nothing comes back', async () => {
    const { a, b } = await pair();
    a.now = T + 10;
    b.now = T + 11;
    a.change(putDay({ id: 's1~2026-10-28', seriesId: 's1', key: '2026-10-28', doneAt: T + 10, updatedAt: T + 10 }));
    b.change(putDay({ id: 's1~2026-10-28', seriesId: 's1', key: '2026-10-28', doneAt: T + 11, updatedAt: T + 11 }));
    await a.sync();
    await b.sync();
    await a.sync();
    expect(a.data.recurrenceDays).toEqual(b.data.recurrenceDays);
    expect(a.data.recurrenceDays.filter((d) => d.key === '2026-10-28')).toEqual([{ id: 's1~2026-10-28', seriesId: 's1', key: '2026-10-28', doneAt: T + 11, updatedAt: T + 11 }]);
    // skip on A, take back (the field cleared, the entry stays) on B a moment later
    a.now = T + 20;
    b.now = T + 21;
    a.change(putDay({ id: 's1~2026-10-30', seriesId: 's1', key: '2026-10-30', skipped: true, updatedAt: T + 20 }));
    await a.sync();
    await b.sync();
    b.change(putDay({ id: 's1~2026-10-30', seriesId: 's1', key: '2026-10-30', updatedAt: T + 21 }));
    a.now = T + 22;
    a.change(putDay({ id: 's1~2026-10-29', seriesId: 's1', key: '2026-10-29', skipped: true, updatedAt: T + 22 }));
    await b.sync();
    await a.sync();
    await b.sync();
    expect(a.data.recurrenceDays).toEqual(b.data.recurrenceDays);
    expect(a.data.recurrenceDays.find((d) => d.key === '2026-10-30')).toEqual({ id: 's1~2026-10-30', seriesId: 's1', key: '2026-10-30', updatedAt: T + 21 });
    expect(a.data.recurrenceDays.find((d) => d.key === '2026-10-29')?.skipped).toBe(true);
  });

  it('a connection reversed on one device and relabelled on the other at once keeps its two cards together; a section’s pattern travels as one group', async () => {
    const { a, b } = await pair();
    const [c1, c2] = a.data.canvasCards.map((c) => c.id);
    const edge: CanvasEdge = { id: canvasEdgeId(DEFAULT_CANVAS_ID, c1, c2), canvasId: DEFAULT_CANVAS_ID, fromCardId: c1, toCardId: c2, ends: 'end', createdAt: T, updatedAt: T };
    a.change((d) => ({ ...d, canvasEdges: [edge] }));
    await a.sync();
    await b.sync();
    a.now = T + 10;
    b.now = T + 11;
    a.change((d) => ({ ...d, canvasEdges: d.canvasEdges.map((e) => ({ ...e, fromCardId: c2, toCardId: c1, updatedAt: T + 10 })) }));
    b.change((d) => ({ ...d, canvasEdges: d.canvasEdges.map((e) => ({ ...e, label: 'danach', updatedAt: T + 11 })) }));
    // the pattern: A changes the weekdays, B the interval (whole groups: the younger pattern wins as a whole)
    a.change((d) => ({ ...d, recurrences: d.recurrences.map((r) => ({ ...r, weekdays: [2, 4], updatedAt: T + 10 })) }));
    b.change((d) => ({ ...d, recurrences: d.recurrences.map((r) => ({ ...r, every: 2, updatedAt: T + 11 })) }));
    await a.sync();
    await b.sync();
    await a.sync();
    expect(a.data.canvasEdges).toEqual(b.data.canvasEdges);
    expect(a.data.canvasEdges[0]).toMatchObject({ fromCardId: c2, toCardId: c1, label: 'danach' });
    expect(a.data.recurrences).toEqual(b.data.recurrences);
    expect(a.data.recurrences[0]).toMatchObject({ weekdays: [1, 3, 5], every: 2 });
  });

  it('a column’s compartments and their kind travel as one group; labels travel like any record', async () => {
    const { a, b } = await pair();
    a.now = T + 10;
    b.now = T + 11;
    a.change((d) => ({ ...d, columns: d.columns.map((c) => ({ ...c, slots: STAGES, slotMode: 'stages' as const, updatedAt: T + 10 })) }));
    b.change((d) => ({ ...d, columns: d.columns.map((c) => ({ ...c, slots: [MO, DI], slotMode: 'weekdays' as const, updatedAt: T + 11 })), labels: d.labels.map((l) => ({ ...l, name: 'Sehr wichtig', updatedAt: T + 11 })) }));
    await a.sync();
    await b.sync();
    await a.sync();
    expect(a.data.columns).toEqual(b.data.columns);
    expect(a.data.columns[0]).toMatchObject({ slots: [MO, DI], slotMode: 'weekdays' });
    expect(columnSlotErrors(a.data.columns[0])).toEqual([]);
    expect(a.data.labels).toEqual([{ ...LABEL, name: 'Sehr wichtig', updatedAt: T + 11 }]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// The keep rule of the sync (R13-U5W1-B1)
// ---------------------------------------------------------------------------------------------------------------------------

describe('weekItemsToKeep: a touched week item survives a concurrent removal or create (R13-U5W1-B1)', () => {
  const x = item(`s1~${WEEK}`, { recurrenceId: 's1', date: DAYS[2] });
  const ids = (kept: { id: string }[]) => kept.map((k) => k.id);

  it('a removal: kept – a note, a check, a move of its own since the last sync; not kept – only the title (the series’), an ordinary item, no base', () => {
    expect(weekItemsToKeep([x], [{ ...x, note: 'Knie', updatedAt: T + 5 }], [x.id])).toEqual([{ id: x.id, item: { ...x, note: 'Knie', updatedAt: T + 5 } }]);
    expect(ids(weekItemsToKeep([x], [{ ...x, doneAt: T + 5 }], [x.id]))).toEqual([x.id]);
    expect(ids(weekItemsToKeep([x], [{ ...x, sortKey: 'b0' }], [x.id]))).toEqual([x.id]);
    expect(weekItemsToKeep([x], [{ ...x, title: 'Lesen', updatedAt: T + 5 }], [x.id])).toEqual([]);
    expect(weekItemsToKeep([x], [x], [x.id])).toEqual([]);
    const plain = item('p');
    expect(weekItemsToKeep([plain], [{ ...plain, note: 'x' }], ['p'])).toEqual([]);
    expect(weekItemsToKeep(undefined, [{ ...x, note: 'Knie' }], [x.id])).toEqual([]);
    // new since the last sync: kept with a note or a check, not when untouched
    expect(ids(weekItemsToKeep([], [{ ...x, note: 'Knie' }], [x.id]))).toEqual([x.id]);
    expect(weekItemsToKeep([], [x], [x.id])).toEqual([]);
    // only ids the result removes
    expect(weekItemsToKeep([x], [{ ...x, note: 'Knie' }], [])).toEqual([]);
  });

  it('another device’s own create of the same item: a bare one never overwrites a touched version here; both touched – joined (its note, our check)', () => {
    const mine = { ...x, note: 'Knie', updatedAt: T + 5 };
    const bareThere = { ...x, createdAt: T + 7, updatedAt: T + 7 };
    expect(weekItemsToKeep([], [mine], [], [bareThere])).toEqual([{ id: x.id, item: mine }]);
    // the same creation (an edit of what this device sent) is never kept against: the younger edit wins as the merge says
    expect(weekItemsToKeep([mine], [mine], [], [{ ...mine, note: undefined, updatedAt: T + 9 }])).toEqual([]);
    // both untouched: nothing to keep
    expect(weekItemsToKeep([], [x], [], [bareThere])).toEqual([]);
    // here a check, there a note (both made the item on their own): joined, the check never on an appointment
    const checked = { ...x, doneAt: T + 6, updatedAt: T + 6 };
    const noted = { ...x, createdAt: T + 3, note: 'Knie', updatedAt: T + 8 };
    expect(weekItemsToKeep([], [checked], [], [noted])).toEqual([{ id: x.id, item: { ...noted, doneAt: T + 6, updatedAt: T + 8 } }]);
    expect(weekItemsToKeep([], [checked], [], [{ ...noted, kind: 'event' }])).toEqual([]);
    // theirs has everything mine has: nothing to add
    expect(weekItemsToKeep([], [checked], [], [{ ...noted, doneAt: T + 2 }])).toEqual([]);
  });
});

describe('the merge keeps a week item whose removal is older than a change of it (R13-U5W1-B1, materialize)', () => {
  const x = item(`s1~${WEEK}`, { recurrenceId: 's1', date: DAYS[2] });
  const line = (deviceId: string, seq: number, hlc: Hlc, op: Omit<SyncOp, 'hlc' | 'deviceId'>): LogLine => ({ ...op, hlc: packHlc(hlc), deviceId, v: LOG_VERSION, seq, sha256: '' }) as LogLine;
  const at = (wall: number, node: string): Hlc => ({ wall, counter: 0, node });
  const seedLines = (): LogLine[] => [
    line('dev-b', 1, at(T + 1, 'dev-b'), { entity: 'column', id: 'c1', kind: 'put', fields: { name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T } }),
    line('dev-b', 2, at(T + 1, 'dev-b'), { entity: 'item', id: x.id, kind: 'put', fields: { ...x, id: undefined } as never }),
  ];
  const result = (lines: LogLine[]) => {
    const state = mergeLines(undefined, lines);
    return materialize(state).data.items.find((i) => i.id === x.id);
  };

  it('a note written after the remover’s last sync outlives the removal (stamped just after that sync); an informed removal (younger than the note) removes it; an ordinary item keeps the old rule', () => {
    // B synced at T+2; A writes a note at T+5 (a patch: A had the item); B's weekPlan, not knowing it, removes the item – stamped just after B's last sync
    const note = line('dev-a', 1, at(T + 5, 'dev-a'), { entity: 'item', id: x.id, kind: 'patch', fields: { note: 'Knie', updatedAt: T + 5 } });
    const staleRemoval = line('dev-b', 3, tickHlc(at(T + 2, 'dev-b'), 0), { entity: 'item', id: x.id, kind: 'del' });
    expect(result([...seedLines(), note, staleRemoval])).toMatchObject({ id: x.id, note: 'Knie', recurrenceId: 's1' });
    // in any order of the lines (the merge is a lattice)
    expect(result([staleRemoval, note, ...seedLines()])).toMatchObject({ note: 'Knie' });
    // a person who had seen the note removes the item later: gone
    const informed = line('dev-b', 3, at(T + 9, 'dev-b'), { entity: 'item', id: x.id, kind: 'del' });
    expect(result([...seedLines(), note, informed])).toBeUndefined();
    // only the title changed (the series', weekPlan's): the removal stands
    const title = line('dev-a', 1, at(T + 5, 'dev-a'), { entity: 'item', id: x.id, kind: 'patch', fields: { title: 'Lesen', updatedAt: T + 5 } });
    expect(result([...seedLines(), title, staleRemoval])).toBeUndefined();
    // an ordinary item: a tombstone beats every field change as before
    const plainLines = seedLines().map((l) => (l.entity === 'item' ? { ...l, fields: { ...l.fields, recurrenceId: null } } : l));
    expect(result([...plainLines, note, staleRemoval])).toBeUndefined();
  });
});

describe('the sync knows the new kinds and fields: form checks of an op, ids, and the rules when the merged record is materialized', () => {
  const H = packHlc({ wall: T, counter: 0, node: 'dev-a' });
  const op = (entity: SyncOp['entity'], id: string, fields: Record<string, unknown>, kind: SyncOp['kind'] = 'patch'): SyncOp => ({ hlc: H, deviceId: 'dev-a', entity, id, kind, fields: fields as never });
  const code = (o: SyncOp) => checkOp(o)?.reason;

  it('field checks: known values pass, wrong ones are FIELD_INVALID; ids of connections and day entries', () => {
    expect(code(op('item', 'i1', { kind: 'event', doneAt: null }))).toBeUndefined();
    expect(code(op('item', 'i1', { kind: 'meeting', doneAt: null }))).toBe('FIELD_INVALID');
    expect(code(op('item', 'i1', { recurrenceId: 's~1' }))).toBe('FIELD_INVALID');
    expect(code(op('column', 'c1', { slotMode: 'kanban', slots: null }))).toBe('FIELD_INVALID');
    expect(code(op('canvasCard', canvasCardId('cv', 'note', 'd1'), { shape: 'star' }))).toBe('FIELD_INVALID');
    expect(code(op('label', 'l1', { icon: 'rocket' }))).toBe('FIELD_INVALID');
    const rule = { unit: 'week', every: 1, weekdays: [1], timesPerWeek: null, monthBy: null, from: '2026-10-26', until: null, count: null, pause: null, timeRangeId: null, start: null, end: null, counts: null, goal: null };
    expect(code(op('recurrence', 's1', rule))).toBeUndefined();
    expect(code(op('recurrence', 's1', { ...rule, weekdays: [9] }))).toBe('FIELD_INVALID');
    expect(code(op('recurrence', 's1', { ...rule, pause: { restCount: 0 } }))).toBe('FIELD_INVALID');
    expect(code(op('recurrence', 's1', { ...rule, goal: { target: 0, since: '2026-10-26', atGoal: 'end' } }))).toBe('FIELD_INVALID');
    expect(code(op('recurrence', 's1', { ...rule, from: '26.10.' }))).toBe('FIELD_INVALID');
    expect(code(op('recurrenceDay', 's1~2026-10-26', { key: 'gestern' }))).toBe('FIELD_INVALID');
    expect(code(op('recurrenceDay', 's1~2026-10-26', { doneAt: T, skipped: null }))).toBeUndefined();
    expect(code(op('canvasEdge', 'cv~edge~ab', { ends: 'start' }))).toBe('FIELD_INVALID');
    expect(code(op('canvasEdge', 'cv~edge~ab', { fromCardId: 'a', toCardId: 'b' }))).toBeUndefined();
    // a connection lies on a pinboard id, a day entry on a series id
    expect(code(op('canvasEdge', '~edge~ab', { label: 'x' }))).toBe('SHAPE');
    expect(code(op('recurrenceDay', '~2026-10-26', { doneAt: T, skipped: null }))).toBe('SHAPE');
  });

  type LineSpec = { entity: SyncOp['entity']; id: string; kind?: SyncOp['kind']; fields?: Record<string, unknown> };
  const lines = (...specs: LineSpec[]): LogLine[] =>
    specs.map((o, i) => ({ v: LOG_VERSION, seq: i + 1, sha256: 'x', hlc: packHlc({ wall: T + i, counter: 0, node: 'dev-a' }), deviceId: 'dev-a', entity: o.entity, id: o.id, kind: o.kind ?? 'put', fields: o.fields as never }) as LogLine);
  const column = { name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: T, updatedAt: T };
  const canvas = { title: 'Allgemein', order: 0, createdAt: T, updatedAt: T };
  const ruleRow = (columnId: string, over: Record<string, unknown> = {}) => ({ seriesId: 's1', title: 'Laufen', columnId, unit: 'day', every: 1, from: '2026-10-26', createdAt: T, updatedAt: T, ...over });

  it('materialize: invalid labels, sections and day entries are reported (the local version stays); a section of a deleted column goes to the recovery column', () => {
    const r = materialize(
      mergeLines(
        undefined,
        lines(
          { entity: 'column', id: 'c1', fields: column },
          { entity: 'column', id: 'c2', fields: { ...column, name: 'Weg' } },
          { entity: 'label', id: 'l1', fields: { name: 'x'.repeat(30), icon: 'star', order: 0, createdAt: T, updatedAt: T } },
          { entity: 'label', id: 'l2', fields: { name: 'Gut', icon: 'star', order: 1, columnId: 'gone', createdAt: T, updatedAt: T } },
          { entity: 'recurrence', id: 's1', fields: ruleRow('c1', { until: '2026-10-01' }) },
          { entity: 'recurrence', id: 's2', fields: ruleRow('c2', { seriesId: 's2', slotId: 'x' }) },
          { entity: 'recurrenceDay', id: 's1~2026-10-27', fields: { seriesId: 's2', key: '2026-10-27', updatedAt: T } },
          { entity: 'recurrenceDay', id: 's1~2026-10-28', fields: { seriesId: 's1', key: '2026-10-28', doneAt: T, updatedAt: T } },
          { entity: 'column', id: 'c2', kind: 'del' },
        ),
      ),
    );
    expect(r.invalid.map((i) => [i.entity, i.id, i.code])).toEqual([
      ['label', 'l1', 'LABEL_NAME'],
      ['recurrence', 's1', 'REC_UNTIL'],
      ['recurrenceDay', 's1~2026-10-27', 'DAY_ID'],
    ]);
    expect(r.data.labels.map((l) => l.id)).toEqual(['l2']);
    expect(r.data.recurrences.map((x) => x.id)).toEqual(['s2']);
    expect(r.data.recurrences[0].columnId).not.toBe('c2');
    expect(r.data.recurrences[0].slotId).toBeUndefined();
    expect(r.data.columns.some((c) => c.id === r.data.recurrences[0].columnId)).toBe(true);
    expect(r.data.recurrenceDays.map((d) => d.id)).toEqual(['s1~2026-10-28']);
    // the diff keeps a kept section's column
    const local = { ...emptySyncData(), columns: [{ ...column, id: 'c9' }], recurrences: [{ ...RULE, id: 's1', columnId: 'c9' }] };
    const d = diffSyncData(local, r.data, r.invalid);
    expect(d.columns.remove).not.toContain('c9');
    expect(d.recurrences.remove).toEqual([]);
  });

  it('materialize: a connection on a deleted pinboard goes with it, one on an invalid pinboard is not reported again, one of a card with itself is invalid, a missing card is fine', () => {
    const a = canvasCardId('cv', 'note', 'd1');
    const b = canvasCardId('cv', 'note', 'd2');
    const edge = (canvasId: string, from: string, to: string): LineSpec => ({ entity: 'canvasEdge', id: canvasEdgeId(canvasId, from, to), fields: { canvasId, fromCardId: from, toCardId: to, ends: 'end', createdAt: T, updatedAt: T } });
    const r = materialize(
      mergeLines(
        undefined,
        lines(
          { entity: 'canvas', id: 'cv', fields: canvas },
          { entity: 'canvas', id: 'gone', fields: canvas },
          { entity: 'canvas', id: 'bad', fields: { ...canvas, title: ' ' } },
          { entity: 'canvasCard', id: a, fields: { canvasId: 'cv', kind: 'note', refId: 'd1', x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: T, updatedAt: T } },
          edge('cv', a, b),
          edge('cv', a, a),
          edge('gone', 'gone~doc~x', 'gone~doc~y'),
          edge('bad', 'bad~doc~x', 'bad~doc~y'),
          { entity: 'canvas', id: 'gone', kind: 'del' },
        ),
      ),
    );
    expect(r.data.canvasEdges.map((e) => e.id)).toEqual([canvasEdgeId('cv', a, b)]);
    expect(r.invalid.map((i) => [i.entity, i.code])).toEqual([
      ['canvas', 'CANVAS_TITLE'],
      ['canvasEdge', 'EDGE_SELF'],
    ]);
    const kept = { id: canvasEdgeId('bad', 'bad~doc~x', 'bad~doc~y'), canvasId: 'bad', fromCardId: 'bad~doc~x', toCardId: 'bad~doc~y', ends: 'end' as const, createdAt: T, updatedAt: T };
    const local = { ...emptySyncData(), canvases: [{ ...canvas, id: 'bad' }], canvasEdges: [kept] };
    expect(diffSyncData(local, r.data, r.invalid).canvasEdges.remove).toEqual([]);
  });
});

describe('import: the rest of „Als Kopie“ and „Zusammenführen“ for the tables of data stage v6', () => {
  it('„Als Kopie“ maps a section’s compartment, time range and label onto this device’s or drops them; a moved day keeps a mapped time range; a connection of a pinboard not copied stays out', () => {
    let k = 0;
    const ranges = [{ id: 'r1', name: 'Morgen', from: '06:00', to: '09:00', order: 0 }];
    const incoming: ExportBundle = {
      ...v6Bundle(),
      timeRanges: [...ranges, { id: 'r2', name: 'Abend', from: '18:00', to: '20:00', order: 1 }],
      columns: [{ id: 'cx', name: 'Sport', colorKey: 'green', order: 0, slots: [makeSlot('sx', 'Notizen'), makeSlot('sy', 'Lauf')], createdAt: T, updatedAt: T }, ...v6Bundle().columns.slice(1)],
      items: [item('free', { columnId: 'cx', recurrenceId: 's9' })],
      recurrences: [
        { ...RULE, columnId: 'cx', slotId: 'sx', timeRangeId: 'r1', labelId: 'l1' },
        { ...RULE, id: 's1~2026-11-09', from: '2026-11-09', columnId: 'cx', slotId: 'sy', timeRangeId: 'gone', labelId: 'gone' },
      ],
      recurrenceDays: [
        { id: 's1~2026-10-28', seriesId: 's1', key: '2026-10-28', movedDate: '2026-10-29', movedTimeRangeId: 'r1', updatedAt: T },
        { id: 's1~2026-10-30', seriesId: 's1', key: '2026-10-30', movedTimeRangeId: 'r9', updatedAt: T },
      ],
      labels: [{ ...LABEL, columnId: 'cx' }, { ...LABEL, id: 'l3', name: 'Ohne Spalte', columnId: undefined }],
      canvases: [defaultCanvas()],
      canvasEdges: [{ ...v6Bundle().canvasEdges[0], canvasId: 'other' }],
    };
    const local: ExportBundle = { ...v6Bundle(), timeRanges: ranges, columns: [{ id: 'c1', name: 'sport', colorKey: 'green', order: 0, slots: [makeSlot('mine', 'Notizen')], createdAt: T, updatedAt: T }], items: [], labels: [LABEL], recurrences: [], recurrenceDays: [], canvasEdges: [] };
    const { bundle } = planImport(local, { kind: 'backup', bundle: incoming }, 'copy', { newId: () => `n${++k}`, label: () => 'x', now: T });
    const [first, next] = [...bundle.recurrences].sort((a, b) => (a.from < b.from ? -1 : 1));
    expect(first).toMatchObject({ columnId: 'c1', slotId: 'mine', timeRangeId: 'r1', labelId: 'l1' });
    expect(next.slotId).toBeUndefined();
    expect(next.timeRangeId).toBeUndefined();
    expect(next.labelId).toBeUndefined();
    const days = [...bundle.recurrenceDays].sort((a, b) => (a.key < b.key ? -1 : 1));
    expect(days[0].movedTimeRangeId).toBe('r1');
    expect(days[1].movedTimeRangeId).toBeUndefined();
    // a week item of a series without sections here gets a new series id as well
    const free = bundle.items.find((i) => i.title === 'free')!;
    expect(free.recurrenceId).not.toBe('s9');
    expect(bundle.labels.find((l) => l.name === 'Ohne Spalte')?.columnId).toBeUndefined();
    expect(bundle.canvasEdges).toEqual([]);
  });

  it('„Zusammenführen“: a section of a column the result does not have and a connection of a pinboard it does not have stay out (counted)', () => {
    const local: ExportBundle = { ...v6Bundle(), recurrences: [], canvasEdges: [], labels: [] };
    const incoming: ExportBundle = { ...v6Bundle(), recurrences: [{ ...RULE, columnId: 'nowhere' }, RULE], canvasEdges: [{ ...v6Bundle().canvasEdges[0], canvasId: 'nowhere' }] };
    const { bundle, stats } = planImport(local, { kind: 'backup', bundle: incoming }, 'merge', { newId: () => 'x', label: () => 'x', now: T });
    expect(bundle.recurrences.map((r) => r.columnId)).toEqual(['c1']);
    expect(bundle.canvasEdges).toEqual([]);
    expect(stats.skipped).toBeGreaterThanOrEqual(2);
    expect(bundle.labels.map((l) => l.id).sort()).toEqual(['l1', 'l2']);
  });
});
