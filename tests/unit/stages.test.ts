// Stages of a project column (r13-u8, U8 requirements 1 to 11; U-E12; ADR 0011; Frühprüfung criteria a to c, findings B1 to B3):
// - the arrow (stageAdvance): the next stage at its end, from the last but one into the last = done, the stage it left stored as the
//   way back; no arrow for an appointment, a done task or another column;
// - „Erledigt“ (stageDoneToggle, stageDoneFields): a check goes to the end of the last stage with its way back (also the first,
//   B1/B2); reopening back into the stored stage, else the last but one; the same on a routine's paths (B3);
// - a drop (stageDropSection + slotDropPatch, as appStore.boardPlacement): no „Allgemein“ in a project, an appointment never into
//   the last stage; a new card starts in the first stage (slotCreateFields);
// - property over 2000 random changes (arrow, check, reopen, drop, create, routine week items, „holen“, kind, column, duplicate,
//   title): the place follows from doneAt and the stored stage only, every card stands in exactly one section, the stored form is
//   canonical, undo is exact, the count of „holen“ is right after every change and „holen“ moves, never copies;
// - „holen“, „Done“ folded, kind change to a project, duplicate and column change, routines in the first stage (weekPlan);
// - hit test and relayout: a project cell opens no band „Allgemein“ while dragging and has no free section as a target; an
//   appointment over the last stage takes the last but one – a straight pull down through every stage, mouse and touch;
// - the store: advanceStage with one undo entry and the toast „Nach „Do““, toggleItemDone reopening into the stored stage, a check
//   from anywhere lands in the last stage;
// - routine cards (Prüfung 1, R13-U8-B4): „Erledigt“ by a stage only the routine's way – with points never (stageLockOf in the
//   drop, the hit test of board and phone, the chip; the arrow checks today's point), with a goal through the goal step („Ziel
//   erreicht“, „danach beenden“ in the same entry); the property runs routine cards with points and with a goal as well.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addWeeks, compareWeeks } from '../../src/core/domain/isoWeek';
import { duplicatePlan } from '../../src/core/domain/itemActions';
import { kindPatch } from '../../src/core/domain/itemKind';
import { applyPatch, beforeOf, moveToCell } from '../../src/core/domain/moveRules';
import { cellSections, effectiveSlotId, normalizeSlotPatch, planSlotKind, type SlotColumn, slotCreateFields, slotDropPatch, slotListOf, slotsForKind, withCanonicalSlots } from '../../src/core/domain/slots';
import { appendKey, cellItems } from '../../src/core/domain/sortKeys';
import {
  defaultStages,
  inFoldedDone,
  isStageSource,
  lastStageClosed,
  STAGE_LOCK_DONE,
  STAGE_LOCK_NONE,
  STAGE_LOCK_OPEN,
  type StageLock,
  stageAdvance,
  stageAdvanceTitle,
  stageAdvanceToast,
  stageCarry,
  stageCarryLabel,
  stageControl,
  stageDoneFields,
  stageDoneToggle,
  stageDropSection,
  stageFetchPatches,
  stageFetchToast,
  stageFolded,
  stageFoldKey,
  stageFoldLabel,
  stageLockOf,
  stageRange,
} from '../../src/core/domain/stages';
import type { Column, ColumnSlot, Id, Item, Recurrence } from '../../src/core/domain/types';
import { weekItemId } from '../../src/core/recurrence/ids';
import { computeBoardLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { ADD_FIELD_H, ADD_FIELD_HIT, CELL_FOOTER_ADD, CELL_FOOTER_ADD_TOUCH, freeBandReserve, SLOT_MIN_H } from '../../src/core/layout/cellColumns';
import { buildPageGeom, stageLockedHit } from '../../src/core/layout/mobileGeometry';
import { cardHeight, DENSITY } from '../../src/core/layout/density';
import { applyRelayoutDelta, boardGeometry, type DragView, type RowFrame, type SlotTarget } from '../../src/core/layout/geometry';
import { type MoveSpec, relayoutAffected } from '../../src/core/layout/relayoutWorklet';
import { armedDeleteCell, boardDropSpot, type DropSpot, HYSTERESIS_PX, INSERT_DEADZONE_PX, restSectionOf, slotHit, ZONE_HERE } from '../../src/core/physics/hitTest';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { mulberry32 } from '../../src/core/store/seed';
import { boardPlacement, getRepository, keyboardLiftStep, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { GOAL_END_TOAST, GOAL_REACHED_TOAST, ROUTINE_DAYS_TOAST } from '../../src/ui/state/recurrenceSlice';
import { carryLabels } from '../../src/ui/state/stageView';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const T = Date.UTC(2026, 9, 9, 10, 0, 0);
const W41 = '2026-W41';
const W42 = '2026-W42';
const PLAN: ColumnSlot = { id: 'p1', label: 'Plan' };
const DO: ColumnSlot = { id: 'p2', label: 'Do' };
const DONE: ColumnSlot = { id: 'p3', label: 'Done' };
const PROJECT: SlotColumn = { slots: [PLAN, DO, DONE], slotMode: 'stages' };
const TWO: SlotColumn = { slots: [{ id: 'q1', label: 'Offen' }, { id: 'q2', label: 'Fertig' }], slotMode: 'stages' };
const FIVE: SlotColumn = { slots: ['Idee', 'Plan', 'Bau', 'Test', 'Fertig'].map((label, i) => ({ id: `r${i + 1}`, label })), slotMode: 'stages' };
const FREE: SlotColumn = { slots: [{ id: 'n', label: 'Notizen' }, { id: 'mo', label: 'Mo', weekday: 1 }] };
const item = (id: string, over: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'p', week: W41, sortKey: 'a0', createdAt: T, updatedAt: T, ...over });

describe('the arrow, the check and the drop of a project (U8 requirements 2 to 5)', () => {
  it('stageControl: an arrow for an open task (into the next stage), none for a done task, an appointment or another column', () => {
    expect(stageControl(item('a'), PROJECT)).toEqual({ next: DO, toDone: false });
    expect(stageControl(item('a', { slotId: 'p2' }), PROJECT)).toEqual({ next: DONE, toDone: true });
    // a stale or canonical-less reference reads as the derivation reads it: the first stage
    expect(stageControl(item('a', { slotId: 'p3' }), PROJECT)).toEqual({ next: DO, toDone: false });
    expect(stageControl(item('a', { slotId: 'gone' }), PROJECT)).toEqual({ next: DO, toDone: false });
    expect(stageControl(item('a', { doneAt: T }), PROJECT)).toBeUndefined();
    expect(stageControl(item('a', { kind: 'event' }), PROJECT)).toBeUndefined();
    expect(stageControl(item('a'), FREE)).toBeUndefined();
    expect(stageControl(item('a'), undefined)).toBeUndefined();
    expect(stageControl(item('a'), [PLAN, DO, DONE])).toBeUndefined();
    expect(stageControl(item('a'), TWO)).toEqual({ next: TWO.slots![1], toDone: true });
    // a single stage is never valid (columnSlotErrors) and has nowhere to go
    expect(stageControl(item('a'), { slots: [PLAN], slotMode: 'stages' })).toBeUndefined();
    expect(stageAdvanceTitle(DO)).toBe('Weiter nach „Do“');
    expect(stageAdvanceToast(DO)).toBe('Nach „Do“');
    expect(isStageSource(PROJECT)).toBe(true);
    expect(isStageSource({ slots: [], slotMode: 'stages' })).toBe(false);
  });

  it('stageAdvance: Plan → Do at the end of the cell, Do → Done sets doneAt and keeps the stage for the way back', () => {
    const a = item('a', { sortKey: 'a0' });
    const cell = [a, item('b', { sortKey: 'a1', slotId: 'p2' }), item('c', { sortKey: 'a2' })];
    const step = stageAdvance(a, PROJECT, cell, T + 1)!;
    expect(step.to).toEqual(DO);
    expect(step.done).toBe(false);
    const inDo = applyPatch(a, step.patch);
    expect(effectiveSlotId(inDo, PROJECT)).toBe('p2');
    expect(inDo.sortKey > 'a2').toBe(true);
    // last of the cell, so last of its stage
    expect(cellSections([inDo, ...cell.slice(1)].sort((x, y) => (x.sortKey < y.sortKey ? -1 : 1)), PROJECT).ordered.map((i) => i.id)).toEqual(['c', 'b', 'a']);
    const step2 = stageAdvance(inDo, PROJECT, [inDo, ...cell.slice(1)], T + 2)!;
    expect(step2).toEqual({ patch: { doneAt: T + 2 }, to: DONE, done: true });
    const done = applyPatch(inDo, step2.patch);
    expect(done.slotId).toBe('p2');
    expect(effectiveSlotId(done, PROJECT)).toBe('p3');
    expect(stageAdvance(done, PROJECT, [done], T + 3)).toBeUndefined();
    // two stages: the first leads straight into done, the first stored as the way back (B1)
    expect(stageAdvance(item('q', { columnId: 'q' }), TWO, [], T)?.patch).toEqual({ doneAt: T, slotId: 'q1' });
    expect(stageAdvance(item('e', { kind: 'event' }), PROJECT, [], T)).toBeUndefined();
  });

  it('stageDoneToggle: a check stores the way back (also the first, B1) and goes to the end of the cell (B2); reopening goes back into the stored stage, else the last but one', () => {
    // alone in its cell: no new key; in „Plan“ the first is stored while done
    expect(stageDoneToggle(item('a'), PROJECT, T)).toEqual({ doneAt: T, slotId: 'p1' });
    expect(stageDoneToggle(item('a', { slotId: 'p2' }), PROJECT, T)).toEqual({ doneAt: T });
    // with neighbours below it: to the end of the cell (the end of the last stage), as the arrow
    const cell = [item('a', { sortKey: 'a0' }), item('b', { sortKey: 'a1', doneAt: T })];
    const checked = stageDoneToggle(cell[0], PROJECT, T + 1, cell);
    expect(checked.doneAt).toBe(T + 1);
    expect(checked.slotId).toBe('p1');
    expect(checked.sortKey! > 'a1').toBe(true);
    expect(stageDoneToggle(item('a', { slotId: 'p2', doneAt: T }), PROJECT, T + 1)).toEqual({ doneAt: undefined });
    // the way back „Plan“: open again in „Plan“, nothing stored any more (the open form)
    expect(stageDoneToggle(item('a', { slotId: 'p1', doneAt: T }), PROJECT, T + 1)).toEqual({ doneAt: undefined, slotId: undefined });
    // done elsewhere (no way back): into the last but one
    expect(stageDoneToggle(item('a', { doneAt: T }), PROJECT, T + 1)).toEqual({ doneAt: undefined, slotId: 'p2' });
    expect(stageDoneToggle(item('a', { doneAt: T }), FIVE, T + 1)).toEqual({ doneAt: undefined, slotId: 'r4' });
    expect(stageDoneToggle(item('a', { doneAt: T, slotId: 'r2' }), FIVE, T + 1)).toEqual({ doneAt: undefined });
    expect(stageDoneToggle(item('a', { doneAt: T, slotId: 'r1' }), FIVE, T + 1)).toEqual({ doneAt: undefined, slotId: undefined });
    // two stages: the last but one is the first (nothing stored)
    expect(stageDoneToggle(item('a', { doneAt: T }), TWO, T + 1)).toEqual({ doneAt: undefined });
    // elsewhere as toggleDone; an appointment gets no stage fields
    expect(stageDoneToggle(item('a', { doneAt: T }), FREE, T + 1, cell)).toEqual({ doneAt: undefined });
    expect(stageDoneToggle(item('a'), FREE, T, cell)).toEqual({ doneAt: T });
    expect(stageDoneFields(item('e', { kind: 'event' }), PROJECT, true, cell)).toEqual({});
  });

  it('stageDropSection and slotCreateFields: no „Allgemein“ in a project, an appointment never into the last stage; new cards in the first', () => {
    const task = item('a');
    const event = item('e', { kind: 'event' });
    expect([0, 1, 2, 3].map((s) => stageDropSection(task, PROJECT, s))).toEqual([0, 1, 2, 2]);
    expect([0, 1, 2, 3].map((s) => stageDropSection(event, PROJECT, s))).toEqual([0, 1, 1, 1]);
    expect([0, 1, 2].map((s) => stageDropSection(task, FREE, s))).toEqual([0, 1, 2]);
    expect(lastStageClosed(event)).toBe(true);
    expect(lastStageClosed(task)).toBe(false);
    for (const s of ['p1', 'p2', 'p3']) expect(slotCreateFields(PROJECT, W41, s)).toEqual({});
    expect(effectiveSlotId(item('new'), PROJECT)).toBe('p1');
  });

  it('stageLockOf (R13-U8-B4): a routine card with points neither enters the last stage open nor leaves it done; an appointment never enters it', () => {
    expect(stageLockOf(item('a'))).toBe(STAGE_LOCK_NONE);
    expect(stageLockOf(item('a', { doneAt: T }))).toBe(STAGE_LOCK_NONE);
    expect(stageLockOf(item('e', { kind: 'event' }), true)).toBe(STAGE_LOCK_OPEN);
    expect(stageLockOf(item('r'), true)).toBe(STAGE_LOCK_OPEN);
    expect(stageLockOf(item('r', { doneAt: T }), true)).toBe(STAGE_LOCK_DONE);
    expect(stageRange(3, STAGE_LOCK_NONE)).toEqual([0, 2]);
    expect(stageRange(3, STAGE_LOCK_OPEN)).toEqual([0, 1]);
    expect(stageRange(3, STAGE_LOCK_DONE)).toEqual([2, 2]);
    expect(stageRange(2, STAGE_LOCK_OPEN)).toEqual([0, 0]);
    const open = item('r');
    const done = item('r', { doneAt: T });
    expect([0, 1, 2, 3].map((s) => stageDropSection(open, PROJECT, s, stageLockOf(open, true)))).toEqual([0, 1, 1, 1]);
    expect([0, 1, 2, 3].map((s) => stageDropSection(done, PROJECT, s, stageLockOf(done, true)))).toEqual([2, 2, 2, 2]);
    // another column: the section as given
    expect(stageDropSection(done, FREE, 0, STAGE_LOCK_DONE)).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Property: the place follows from doneAt and the stored stage only (Frühprüfung criterion a)
// ---------------------------------------------------------------------------------------------------------------------------

describe('property (ADR 0011, 2000 random changes in project columns of 2, 3 and 5 stages beside other columns)', () => {
  it('every card stands in exactly one section, a done task in the last stage and nothing else there, the stored form is canonical, every action does what it says, the count of „holen“ is right, undo is exact', () => {
    const rnd = mulberry32(83);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    const columns: Record<Id, SlotColumn> = { p: PROJECT, q: TWO, r: FIVE, f: FREE, x: {} };
    const ids = Object.keys(columns);
    const projects = ids.filter((id) => isStageSource(columns[id]));
    // „holen“ brings the open tasks of W40 and W41 into the current week W42
    const W40 = '2026-W40';
    const weeks = [W40, W41, W42];
    const CURRENT = W42;
    let items: Record<Id, Item> = {};
    let now = T;
    let seq = 0;
    const counts: Record<string, number> = {};
    const count = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
    const stageOf = (it: Item) => slotListOf(columns[it.columnId]).findIndex((s) => s.id === effectiveSlotId(it, columns[it.columnId]));
    // R13-U8-B4: a routine's week item has points (its done mark is the mirror of its points: no stage changes it, the arrow into
    // the last checks today's point), a goal (checks go through the goal step – the card's patch as any task's) or neither
    const way: Record<Id, 'plain' | 'points' | 'goal'> = {};
    const pointsOf = (it: Item) => way[it.id] === 'points';
    // the store's path of a user action: every changed card's reference canonical afterwards (stageAction → withCanonicalSlots)
    const commit = (id: Id, after: Partial<Item>) => {
      const before = items[id];
      const out = withCanonicalSlots(items, [{ itemId: id, before: beforeOf(before, after), after }], (cid) => columns[cid]);
      const next = applyPatch(before, out[0].after);
      expect(applyPatch(next, out[0].before), 'undo is exact').toEqual(before);
      items = { ...items, [id]: next };
      return next;
    };
    // a routine's paths (recurrenceSlice stageEntry: toggleRoutineItemDone, the mirror of the points) write the patch as it is
    const commitRaw = (id: Id, after: Partial<Item>) => {
      const before = items[id];
      const next = applyPatch(before, after);
      expect(applyPatch(next, beforeOf(before, after)), 'undo is exact').toEqual(before);
      items = { ...items, [id]: next };
      return next;
    };
    for (let n = 0; n < 2000; n++) {
      now += 1000;
      const all = Object.values(items);
      const op =
        all.length < 8
          ? 'create'
          : pick(['create', 'create', 'routine', 'routine', 'advance', 'advance', 'advance', 'advance', 'check', 'check', 'check', 'check', 'check', 'check', 'drop', 'drop', 'drop', 'drop', 'kind', 'column', 'column', 'duplicate', 'fetch', 'title']);
      if (op === 'create' || op === 'routine') {
        // „+ Element“, N, double tap: the chosen stage does not count (requirement 5); a routine's week item (weekPlan) has no stage
        // in a project either (requirement 10, G3) – it begins in the first stage every week
        const columnId = pick(ids);
        const week = pick(weeks);
        const chosen = pick([...slotListOf(columns[columnId]).map((s) => s.id), 'none']);
        const fields = op === 'routine' || chosen === 'none' ? {} : slotCreateFields(columns[columnId], week, chosen);
        const it: Item = {
          id: `i${seq++}`,
          title: 't',
          columnId,
          week,
          sortKey: appendKey(cellItems(items, week, columnId)),
          createdAt: now,
          updatedAt: now,
          ...fields,
          ...(op === 'routine' ? { recurrenceId: `s${seq}` } : rnd() < 0.2 ? { kind: 'event' as const } : {}),
        };
        items = { ...items, [it.id]: it };
        if (op === 'routine') way[it.id] = pick(['plain', 'points', 'goal'] as const);
        if (isStageSource(columns[columnId])) {
          expect(stageOf(it), 'a new card in the first stage').toBe(0);
          count(op === 'routine' ? 'routine week item in a project' : 'create in a project');
        }
      } else if (op === 'fetch') {
        // „holen“ in a project column (requirement 6): its open tasks of past weeks into W42, same stage, at the end; moved, never copied
        const columnId = pick(projects);
        const source = columns[columnId];
        const carry = stageCarry(items, columnId, source, CURRENT, W40);
        if (!carry) {
          expect(stageFetchPatches(items, { items: [], weeks: [] }, CURRENT)).toEqual([]);
          continue;
        }
        const total = Object.keys(items).length;
        const stagesBefore = new Map(carry.items.map((i) => [i.id, stageOf(i)] as const));
        const others = cellItems(items, CURRENT, columnId);
        for (const p of stageFetchPatches(items, carry, CURRENT)) commit(p.itemId, p.after);
        expect(Object.keys(items).length, '„holen“ never copies').toBe(total);
        const cell = cellItems(items, CURRENT, columnId);
        expect(cell.slice(cell.length - carry.items.length).map((i) => i.id), 'at the end of the cell, oldest week first').toEqual(carry.items.map((i) => i.id));
        expect(cell.length).toBe(others.length + carry.items.length);
        for (const c of carry.items) {
          const moved = items[c.id];
          expect(moved.week).toBe(CURRENT);
          expect(stageOf(moved), 'the same stage').toBe(stagesBefore.get(c.id));
          expect(moved.recurrenceId, 'never a routine week item').toBeUndefined();
          expect(moved.kind === 'event' || moved.doneAt !== undefined, 'only open tasks').toBe(false);
        }
        expect(stageCarry(items, columnId, source, CURRENT, W40), 'nothing left to fetch').toBeUndefined();
        expect(stageCarryLabel(carry)).toBe(carry.weeks.length === 1 ? `${carry.items.length} offen aus KW ${Number(carry.weeks[0].slice(6))}` : `${carry.items.length} offen aus früheren Wochen`);
        count('fetch');
      } else {
        // B4: routine cards with points or a goal come up often enough for the arrow and the drop (about a third of their picks)
        const special = all.filter((i) => way[i.id] === 'points' || way[i.id] === 'goal');
        const it = special.length > 0 && (op === 'advance' || op === 'drop') && rnd() < 0.3 ? pick(special) : pick(all);
        const source = columns[it.columnId];
        const slots = slotListOf(source);
        if (op === 'advance') {
          const before = stageOf(it);
          const step = stageAdvance(it, source, cellItems(items, it.week, it.columnId), now);
          if (!step) {
            expect(!isStageSource(source) || it.kind === 'event' || it.doneAt !== undefined).toBe(true);
          } else if (step.done && pointsOf(it)) {
            // B4, the store's way (advanceStage → today's point, never taken back): the mirror takes the card into the last stage
            // only when that point completes the week – else it stays where it is
            if (rnd() < 0.5) {
              const next = commitRaw(it.id, { doneAt: now, ...stageDoneFields(it, source, true, cellItems(items, it.week, it.columnId)) });
              expect(stageOf(next), 'the week done: the last stage').toBe(slots.length - 1);
              expect(next.slotId, 'the way back: the stage it left').toBe(slots[before].id);
              count('points arrow completes the week');
            } else count('points arrow, the week still open');
          } else {
            const next = commit(it.id, step.patch);
            expect(stageOf(next), 'the arrow: one stage on').toBe(before + 1);
            expect(next.doneAt !== undefined, 'done exactly when it reaches the last stage').toBe(before + 1 === slots.length - 1);
            if (step.done) expect(next.slotId, 'the way back: the stage it left').toBe(slots[before].id);
            const cell = cellItems(items, it.week, it.columnId);
            expect(cell[cell.length - 1].id, 'at the end of its stage (the end of the cell)').toBe(it.id);
            count(step.done ? 'advance into done' : 'advance');
          }
        } else if (op === 'check') {
          if (it.kind === 'event') continue;
          const stored = it.slotId;
          const was = stageOf(it);
          const cell = cellItems(items, it.week, it.columnId);
          // a routine's week item: its own paths (toggleRoutineItemDone, the points' mirror) with the same rule (B3)
          const next = it.recurrenceId
            ? commitRaw(it.id, { doneAt: it.doneAt === undefined ? now : undefined, ...stageDoneFields(it, source, it.doneAt === undefined, cell) })
            : commit(it.id, stageDoneToggle(it, source, now, cell));
          if (isStageSource(source)) {
            if (next.doneAt !== undefined) {
              expect(stageOf(next), 'checked anywhere: the last stage').toBe(slots.length - 1);
              const after = cellItems(items, it.week, it.columnId);
              expect(after[after.length - 1].id, 'at the end of the last stage (B2)').toBe(it.id);
              expect(next.slotId, 'the way back: the stage it stood in (B1)').toBe(slots[was].id);
              count(it.recurrenceId ? 'routine check' : 'check');
            } else {
              const back = slots.findIndex((s) => s.id === stored);
              const want = back >= 0 && back < slots.length - 1 ? back : Math.max(0, slots.length - 2);
              expect(stageOf(next), 'reopened: the stored stage (the way back), else the last but one').toBe(want);
              count(it.recurrenceId ? 'routine reopen' : back === 0 ? 'reopen into the first' : back > 0 && back < slots.length - 1 ? 'reopen' : 'reopen without a way back');
            }
          }
        } else if (op === 'drop') {
          // a drop as boardPlacement: a cell of any column and week, a section; the end of that section's place in the cell
          // a routine card with points stays in its week (W-E10) and keeps its done mark (B4: stageLockOf, as the hit test and
          // boardPlacement with the store's series)
          const columnId = pick(ids);
          const week = pointsOf(it) ? it.week : pick(weeks);
          const target = columns[columnId];
          const targetSlots = slotListOf(target);
          const wanted = Math.floor(rnd() * (targetSlots.length + 1));
          const section = targetSlots.length > 0 ? stageDropSection(it, target, wanted, stageLockOf(it, pointsOf(it))) : 0;
          const move = moveToCell(it, week, columnId, appendKey(cellItems(items, week, columnId, it.id)));
          const moved = applyPatch(it, move);
          const slotPatch = slotDropPatch(moved, target, section < targetSlots.length ? targetSlots[section].id : null, now);
          const next = commit(it.id, { ...move, ...slotPatch });
          if (pointsOf(it)) expect(next.doneAt, 'a routine card with points keeps its done mark on a drop (B4)').toBe(it.doneAt);
          if (isStageSource(target)) {
            expect(stageOf(next), 'lands in the stage it was dropped into').toBe(section);
            if (it.kind === 'event' && wanted >= targetSlots.length - 1) count('appointment kept out of the last stage');
            else if (section === targetSlots.length - 1 && it.doneAt === undefined) count(it.recurrenceId ? 'routine drop into done' : 'drop into done');
            else if (it.doneAt !== undefined && section < targetSlots.length - 1) count('drop out of done');
            if (wanted === targetSlots.length) count('drop below the stages');
            if (pointsOf(it) && it.kind !== 'event' && it.doneAt === undefined && wanted >= targetSlots.length - 1) count('points card kept out of done');
            if (pointsOf(it) && it.kind !== 'event' && it.doneAt !== undefined && wanted < targetSlots.length - 1) count('points card kept in done');
          }
        } else if (op === 'kind') {
          commit(it.id, kindPatch(it, it.kind === 'event' ? 'task' : 'event'));
        } else if (op === 'column') {
          // requirement 10: into a project – done in the last stage, else the first; out of one – „Allgemein“, done stays
          const columnId = pick(ids);
          const next = commit(it.id, moveToCell(it, it.week, columnId, appendKey(cellItems(items, it.week, columnId, it.id))));
          expect(next.doneAt, 'the done mark stays').toBe(it.doneAt);
          if (columnId !== it.columnId && isStageSource(columns[columnId])) {
            const target = slotListOf(columns[columnId]);
            expect(stageOf(next)).toBe(next.doneAt !== undefined && next.kind !== 'event' ? target.length - 1 : 0);
            count('column into a project');
          } else if (columnId !== it.columnId && isStageSource(source) && next.date === undefined) {
            expect(effectiveSlotId(next, columns[columnId]), 'out of a project: „Allgemein“').toBeUndefined();
            count('column out of a project');
          }
        } else if (op === 'duplicate') {
          // requirement 10: a copy starts in the first stage (open – a done card is never copied as done)
          const plan = duplicatePlan(items, it.id, rnd() < 0.5 ? 'cell' : 'nextWeek', `i${seq++}`, now, source)!;
          if (!weeks.includes(plan.copy.week)) continue;
          items = { ...items, [plan.copy.id]: plan.copy };
          for (const p of plan.rekey) commit(p.itemId, p.after);
          if (isStageSource(source)) {
            expect(stageOf(plan.copy), 'a copy in the first stage').toBe(0);
            count('duplicate in a project');
          }
        } else {
          commit(it.id, { title: `t${n}` });
        }
      }
      // the whole board after every change
      for (const week of weeks) {
        for (const columnId of ids) {
          const source = columns[columnId];
          const cell = cellItems(items, week, columnId);
          expect(new Set(cell.map((i) => i.sortKey)).size, 'sort keys unique in the cell').toBe(cell.length);
          const slots = slotListOf(source);
          if (slots.length === 0) continue;
          const { counts: per } = cellSections(cell, source);
          expect(per.reduce((a, b) => a + b, 0), 'every card in exactly one section').toBe(cell.length);
          if (!isStageSource(source)) continue;
          expect(per[slots.length], 'a project has no „Allgemein“').toBe(0);
          for (const c of cell) {
            const at = stageOf(c);
            const doneTask = c.doneAt !== undefined && c.kind !== 'event';
            expect(at === slots.length - 1, 'the last stage holds exactly the done tasks').toBe(doneTask);
            expect(c.kind === 'event' && c.doneAt !== undefined, 'never a done appointment').toBe(false);
            expect(normalizeSlotPatch(c, source), 'stored form canonical').toEqual({});
            const ref = c.slotId === undefined ? -1 : slots.findIndex((s) => s.id === c.slotId);
            expect(c.slotId === undefined || (ref > 0 && ref < slots.length - 1) || (ref === 0 && doneTask), 'a middle stage stored, or while done the first (the way back)').toBe(true);
          }
        }
      }
      // the count of „holen“ (requirement 6): the open tasks of past weeks of each project column – no appointment, no routine
      for (const columnId of projects) {
        const want = Object.values(items).filter((i) => i.columnId === columnId && compareWeeks(i.week, CURRENT) < 0 && i.doneAt === undefined && i.kind !== 'event' && !i.recurrenceId);
        expect(stageCarry(items, columnId, columns[columnId], CURRENT, W40)?.items.length ?? 0, 'the count of „holen“').toBe(want.length);
      }
    }
    for (const k of [
      'create in a project',
      'routine week item in a project',
      'advance',
      'advance into done',
      'check',
      'routine check',
      'routine reopen',
      'reopen into the first',
      'drop into done',
      'drop out of done',
      'appointment kept out of the last stage',
      'drop below the stages',
      'fetch',
      'column into a project',
      'column out of a project',
      'duplicate in a project',
    ]) {
      expect(counts[k] ?? 0, `${k} happened often enough (${JSON.stringify(counts)})`).toBeGreaterThan(20);
    }
    // rarer by nature: a card done in a middle stage, and one that became done elsewhere (another column); the routine cards with
    // points or a goal (B4) on the arrow and the drop
    for (const k of ['reopen', 'reopen without a way back', 'points arrow completes the week', 'points arrow, the week still open', 'points card kept out of done', 'points card kept in done', 'routine drop into done']) {
      expect(counts[k] ?? 0, `${k} happened (${JSON.stringify(counts)})`).toBeGreaterThan(5);
    }
    // 2000 changes with the whole board checked after each: about 2.5 s alone, more under the full run
  }, 30_000);
});

// ---------------------------------------------------------------------------------------------------------------------------
// Hit test and relayout (Frühprüfung criterion c)
// ---------------------------------------------------------------------------------------------------------------------------

/** Row W41: the project column p (Plan · Do · Done) with the dragged card x in Plan and d in Do; a plain column c2 beside it. */
function fixture(mode: 'mouse' | 'touch', stages: boolean): BoardLayoutInput {
  const x: CardMeasure = { id: 'x', titleLines: 1, hasMeta: false };
  const d: CardMeasure = { id: 'd', titleLines: 2, hasMeta: false };
  return {
    viewportWidth: 1440,
    viewportHeight: 900,
    inspectorWidth: 0,
    density: 'comfortable',
    settings: { stdColumnWidth: 280, maxSubColumns: 2 },
    columns: [stages ? { id: 'p', slotMode: 'stages' } : { id: 'p' }, { id: 'c2' }],
    cellFooter: mode === 'touch' ? CELL_FOOTER_ADD_TOUCH : CELL_FOOTER_ADD,
    slotMinHeights: { p: [SLOT_MIN_H, SLOT_MIN_H, SLOT_MIN_H] },
    weeks: [
      { week: W41, cells: { p: [x, d], c2: [{ id: 'y', titleLines: 1, hasMeta: false }] }, sections: { p: [1, 1, 0, 0] } },
      { week: W42, cells: { p: [], c2: [] }, sections: { p: [0, 0, 0, 0] } },
    ],
  };
}

function viewOf(layout: BoardLayout): DragView {
  const geometry = boardGeometry(layout);
  const targets: Record<Id, SlotTarget> = {};
  const rows: Record<string, RowFrame> = {};
  layout.rows.forEach((row) => {
    rows[row.week] = { top: row.top, height: row.height };
    row.cells.forEach((cell, ci) => {
      for (const s of cell.slots) targets[s.itemId] = { x: layout.cellX[ci] + s.x, y: s.y, w: s.width, h: s.height, week: row.week };
    });
  });
  return { geometry, targets, rows };
}

/**
 * The board controller's loop (useBoardDrag.hitAndRelayout, as tests/unit/slotLiftPlace.test.ts) for a straight pull from x's
 * centre down to below the row, the ghost's centre on the pointer: the sections it targets in p, the delete zone, and the band.
 */
function pullDown(mode: 'mouse' | 'touch', stages: boolean, lock: StageLock): { sections: number[]; zone: boolean; maxFreeH: number; landed: number } {
  const input = fixture(mode, stages);
  const base = computeBoardLayout(input);
  const m = DENSITY[input.density];
  const params = { columnWidth: base.columnWidth, maxSubColumns: 2, rowMinHeight: m.rowMinHeight, cardGap: m.cardGap, cellFooter: input.cellFooter };
  const rest = viewOf(base);
  const restHeights = base.rows.map((r) => r.height);
  const cell = rest.geometry.cells.findIndex((c) => c.itemIds.includes('x'));
  const height = cardHeight(1, false, 'comfortable');
  const reserve = freeBandReserve(mode === 'touch');
  const hitH = mode === 'touch' ? ADD_FIELD_HIT : ADD_FIELD_H;
  // openSourceBand: the source relaid out as its own target before the lift state is taken
  const liftMove: MoveSpec = { itemId: 'x', height, fromWeek: W41, fromColumnId: 'p', toWeek: W41, toColumnId: 'p', toSection: 0, toIndex: 0, holdHeights: restHeights, freeReserve: reserve };
  const lift = applyRelayoutDelta(rest, relayoutAffected(base.models, restHeights, null, liftMove, params, base.cellX), base.models, 'x');
  const liftHeights = lift.geometry.rowHeights.slice();
  let move: MoveSpec | null = liftMove;
  let view = lift;
  let spot: DropSpot = { zone: -1, anchor: ZONE_HERE, cell, section: 0, index: 0 };
  let armed = cell;
  const t = view.targets.x;
  const px = view.geometry.cells[cell].x + t.w / 2;
  const y0 = view.geometry.cells[cell].y + t.y + t.h / 2;
  const bottom = view.geometry.rects[cell].y + view.geometry.rects[cell].h + 30;
  const sections: number[] = [];
  let zone = false;
  let maxFreeH = view.geometry.cells[cell].freeH ?? 0;
  let landed = -1;
  for (let py = y0; py <= bottom; py += 2) {
    const g = view.geometry;
    armed = armedDeleteCell(px, py, g.rects, armed, HYSTERESIS_PX, hitH);
    const target = boardDropSpot(px, py, px, py, g.cells, spot.zone >= 0 ? null : lift.geometry.rects, armed, spot, HYSTERESIS_PX, hitH, view.targets, 'x', INSERT_DEADZONE_PX, true, lock);
    if (target.zone >= 0) {
      zone = true;
      spot = target;
      continue;
    }
    if (target.cell < 0) continue;
    if (target.cell === cell) {
      sections.push(target.section);
      landed = target.section;
    }
    if (target.cell === spot.cell && target.section === spot.section && target.index === spot.index) continue;
    const c = g.cells[target.cell];
    const next: MoveSpec = { itemId: 'x', height, fromWeek: W41, fromColumnId: 'p', toWeek: c.week, toColumnId: c.columnId, toSection: target.section, toIndex: target.index, holdHeights: liftHeights, freeReserve: reserve };
    view = applyRelayoutDelta(view, relayoutAffected(base.models, liftHeights, move, next, params, base.cellX), base.models, 'x');
    move = next;
    spot = target;
    maxFreeH = Math.max(maxFreeH, view.geometry.cells[cell].freeH ?? 0);
  }
  return { sections: [...new Set(sections)], zone, maxFreeH, landed };
}

describe('hit test and relayout of a project cell (U8 requirement 4)', () => {
  for (const mode of ['mouse', 'touch'] as const) {
    it(`${mode}: a task pulled straight down goes Plan → Do → Done and then onto „Löschen“; no band „Allgemein“, no free section`, () => {
      const r = pullDown(mode, true, STAGE_LOCK_NONE);
      expect(r.sections).toEqual([0, 1, 2]);
      expect(r.maxFreeH, 'no band opens in a project cell').toBe(0);
      expect(r.zone, 'below the cell the delete zone takes it').toBe(true);
    });

    it(`${mode}: an appointment pulled straight down never targets Done – over its band it stays in Do`, () => {
      const r = pullDown(mode, true, STAGE_LOCK_OPEN);
      expect(r.sections).toEqual([0, 1]);
      expect(r.maxFreeH).toBe(0);
    });

    it(`${mode}: a done routine card with points pulled straight down only targets Done (R13-U8-B4)`, () => {
      const r = pullDown(mode, true, STAGE_LOCK_DONE);
      expect(r.sections).toEqual([2]);
      expect(r.maxFreeH).toBe(0);
    });

    it(`${mode}: the same pull in a column with own compartments still opens „Allgemein“ (counter-case)`, () => {
      const r = pullDown(mode, false, STAGE_LOCK_NONE);
      expect(r.sections).toContain(3);
      expect(r.maxFreeH).toBeGreaterThan(0);
    });
  }

  it('slotHit and restSectionOf: the last band maps to the last but one for an appointment; below the frames the last open stage', () => {
    const base = computeBoardLayout(fixture('mouse', true));
    const g = boardGeometry(base);
    const cell = g.cells.findIndex((c) => c.columnId === 'p' && c.week === W41);
    const c = g.cells[cell];
    expect(c.stages).toBe(true);
    const doneMid = c.y + c.frameYs![2] + c.frameHs![2] / 2;
    expect(slotHit(c.x + 10, doneMid, g.cells, -1, -1, HYSTERESIS_PX)).toEqual({ cell, section: 2 });
    expect(slotHit(c.x + 10, doneMid, g.cells, -1, -1, HYSTERESIS_PX, STAGE_LOCK_OPEN)).toEqual({ cell, section: 1 });
    const below = c.y + c.h - 2;
    expect(restSectionOf(c, below)).toBe(2);
    expect(restSectionOf(c, below, STAGE_LOCK_OPEN)).toBe(1);
    expect(restSectionOf(c, c.y + c.frameYs![0] + 2)).toBe(0);
    // a done routine card with points (R13-U8-B4): every band and below the frames – Done
    const planMid = c.y + c.frameYs![0] + c.frameHs![0] / 2;
    expect(slotHit(c.x + 10, planMid, g.cells, -1, -1, HYSTERESIS_PX, STAGE_LOCK_DONE)).toEqual({ cell, section: 2 });
    expect(restSectionOf(c, c.y + c.frameYs![0] + 2, STAGE_LOCK_DONE)).toBe(2);
    expect(restSectionOf(c, below, STAGE_LOCK_DONE)).toBe(2);
    // a plain cell with compartments: „Allgemein“
    const plain = boardGeometry(computeBoardLayout(fixture('mouse', false))).cells[cell];
    expect(plain.stages).toBeUndefined();
    expect(restSectionOf(plain, below)).toBe(3);
  });

  it('the phone (R13-U8-B4/B5): buildPageGeom marks a project’s stages; stageLockedHit keeps a card out of the stages it may not enter, at the end of the nearest', () => {
    const cols = [{ id: 'p', slots: [PLAN, DO, DONE], slotMode: 'stages' as const }, { id: 'f' }];
    const lists = new Map<Id, Item[]>([
      ['p', [item('a'), item('b', { slotId: 'p2', sortKey: 'a1' }), item('c', { doneAt: T, sortKey: 'a2' })]],
      ['f', [item('x', { columnId: 'f' })]],
    ]);
    const g = buildPageGeom(W41, cols, lists, {}, new Map(), new Map());
    expect(g.stageAt).toEqual([0, 1, 2, -1]);
    expect(g.stageN).toEqual([3, 3, 3, 0]);
    const out = [0, 0];
    // an appointment (or an open card with points) over Done: the end of Do – without the lifted card when it came from there
    stageLockedHit(g, 2, 0, STAGE_LOCK_OPEN, -1, out);
    expect(out).toEqual([1, 1]);
    stageLockedHit(g, 2, 0, STAGE_LOCK_OPEN, 1, out);
    expect(out).toEqual([1, 0]);
    // a done card with points: Done from every stage
    stageLockedHit(g, 0, 0, STAGE_LOCK_DONE, -1, out);
    expect(out).toEqual([2, 1]);
    // allowed hits and other columns stay as they are
    stageLockedHit(g, 1, 0, STAGE_LOCK_OPEN, -1, out);
    expect(out).toEqual([1, 0]);
    stageLockedHit(g, 2, 1, STAGE_LOCK_NONE, -1, out);
    expect(out).toEqual([2, 1]);
    stageLockedHit(g, 3, 0, STAGE_LOCK_DONE, -1, out);
    expect(out).toEqual([3, 0]);
    expect(buildPageGeom(W41, [{ id: 'f' }], lists, {}, new Map(), new Map()).stageAt, 'a page without a project').toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Store (U8 requirements 2, 3 and 5; Frühprüfung criterion b)
// ---------------------------------------------------------------------------------------------------------------------------

describe('store: the arrow, reopening and checking from anywhere (U8 requirements 2 and 3)', () => {
  let n = 0;
  const state = () => useAppStore.getState();
  const column: Column = { id: 'p', name: 'Projekt', colorKey: 'blue', order: 0, slots: [PLAN, DO, DONE], slotMode: 'stages', createdAt: T, updatedAt: T };

  beforeEach(async () => {
    vi.setSystemTime(new Date(T));
    const repo = createRepository(createDb(`stages-${n++}`));
    await repo.putColumns([column]);
    await repo.putItems([item('a', { sortKey: 'a0' }), item('b', { sortKey: 'a1' }), item('e', { sortKey: 'a2', kind: 'event' })]);
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await state().init();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const stage = (id: Id) => effectiveSlotId(state().items[id], column);
  const labels = async () => (await getRepository().undo.all()).map((e) => e.label);

  it('the arrow: Plan → Do → Done with one undo entry each and the toast „Nach „Do““; undo goes back step by step', async () => {
    expect(await state().advanceStage('a')).toBe(true);
    expect(stage('a')).toBe('p2');
    expect(state().toast).toMatchObject({ text: 'Nach „Do“', canUndo: true });
    // at the end of Do (the cell's last key)
    expect(state().items.a.sortKey > state().items.e.sortKey).toBe(true);
    expect(await state().advanceStage('a')).toBe(true);
    expect(stage('a')).toBe('p3');
    expect(state().items.a.doneAt).toBe(T);
    expect(state().toast?.text).toBe('Nach „Done“');
    // done: no arrow (the check reopens), and an appointment never has one
    expect(await state().advanceStage('a')).toBe(false);
    expect(await state().advanceStage('e')).toBe(false);
    expect(await labels()).toEqual(['Nach „Do“', 'Nach „Done“']);
    await state().undo();
    expect(stage('a')).toBe('p2');
    expect(state().items.a.doneAt).toBeUndefined();
    await state().undo();
    expect(stage('a')).toBe('p1');
    expect(state().items.a.sortKey).toBe('a0');
    const stored = (await getRepository().allItems()).find((i) => i.id === 'a')!;
    expect(stored.slotId).toBeUndefined();
    expect(stored.sortKey).toBe('a0');
  });

  it('the check in Done reopens into the stored stage, else the last but one; checking from anywhere lands in Done', async () => {
    await state().advanceStage('a');
    await state().advanceStage('a');
    expect(await state().toggleItemDone('a')).toBe(true);
    expect(stage('a')).toBe('p2');
    expect(state().toast?.text).toBe('Wieder offen');
    // the D key, a menu, the calendar, the details: the same action – Plan → Done by itself, at the end of the cell (B2), the way
    // back „Plan“ stored (B1); reopened back into Plan, nothing stored any more
    expect(await state().toggleItemDone('b')).toBe(true);
    expect(stage('b')).toBe('p3');
    expect(state().items.b.slotId).toBe('p1');
    const cell = cellItems(state().items, W41, 'p');
    expect(cell[cell.length - 1].id).toBe('b');
    expect(await state().toggleItemDone('b')).toBe(true);
    expect(stage('b')).toBe('p1');
    expect(state().items.b.slotId).toBeUndefined();
    await state().undo();
    expect(stage('b')).toBe('p3');
    expect(state().items.b.slotId).toBe('p1');
    await state().undo();
    expect(stage('b')).toBe('p1');
    expect(state().items.b.sortKey).toBe('a1');
    // done elsewhere without a way back (another device, an import): reopened into the last but one
    await getRepository().putItems([{ ...state().items.b, doneAt: T, slotId: undefined }]);
    await state().init();
    expect(await state().toggleItemDone('b')).toBe(true);
    expect(stage('b')).toBe('p2');
  });

  it('„holen“: the open tasks of past weeks into the current week, same stage, at the end, one undo entry; never a done task or an appointment, never a copy', async () => {
    const W39 = '2026-W39';
    const W40 = '2026-W40';
    await getRepository().putItems([
      item('o1', { week: W39, sortKey: 'a0', date: '2026-09-22' }),
      item('o2', { week: W40, sortKey: 'a0', slotId: 'p2' }),
      item('o3', { week: W40, sortKey: 'a1', doneAt: T }),
      item('o4', { week: W40, sortKey: 'a2', kind: 'event' }),
    ]);
    await state().init();
    const before = Object.keys(state().items).length;
    const carry = stageCarry(state().items, 'p', column, W41, state().loadedFrom)!;
    expect(carry.items.map((i) => i.id)).toEqual(['o1', 'o2']);
    expect(stageCarryLabel(carry)).toBe('2 offen aus früheren Wochen');
    expect(stageCarryLabel({ items: carry.items.slice(1), weeks: [W40] })).toBe('1 offen aus KW 40');
    expect(await state().fetchStageCarry('p')).toBe(true);
    expect(state().toast).toMatchObject({ text: stageFetchToast(carry), canUndo: true });
    expect(Object.keys(state().items).length, 'moved, never copied').toBe(before);
    expect(state().items.o1).toMatchObject({ week: W41, date: '2026-10-06' });
    expect(state().items.o2).toMatchObject({ week: W41, slotId: 'p2' });
    expect(stage('o2')).toBe('p2');
    const cell = cellItems(state().items, W41, 'p');
    expect(cell.slice(-2).map((i) => i.id)).toEqual(['o1', 'o2']);
    for (const id of ['o3', 'o4']) expect(state().items[id].week).toBe(W40);
    expect(stageCarry(state().items, 'p', column, W41, state().loadedFrom)).toBeUndefined();
    expect(await state().fetchStageCarry('p')).toBe(false);
    await state().undo();
    expect(state().items.o1).toMatchObject({ week: W39, date: '2026-09-22', sortKey: 'a0' });
    expect(state().items.o2.week).toBe(W40);
  });

  it('R14-GF15-B4: „holen“ counts from the board’s fixed first week – a jump to an old item widens the loaded window, not „holen“', async () => {
    const OLD = '2024-W10';
    await getRepository().putItems([item('old', { week: OLD, sortKey: 'a0' }), item('o2', { week: '2026-W40', sortKey: 'a0', slotId: 'p2' })]);
    await state().init();
    state().reachBoardWeek(OLD);
    expect(compareWeeks(state().loadedFrom, OLD), 'the window reaches the old week').toBeLessThanOrEqual(0);
    // the line and the action alike: only the week before the current one, never the item of 2024
    expect(carryLabels(state().items, [column], W41)).toEqual({ p: '1 offen aus KW 40' });
    expect(await state().fetchStageCarry('p')).toBe(true);
    expect(state().items.o2.week).toBe(W41);
    expect(state().items.old.week).toBe(OLD);
  });

  it('a copy starts in the first stage, open; W moves on only where there is an arrow', async () => {
    await state().advanceStage('a');
    const copy = await state().copyItem('a', 'cell');
    expect(copy).toBeDefined();
    expect(stage(copy!.id)).toBe('p1');
    expect(copy!.slotId).toBeUndefined();
    await state().advanceStage('a');
    const done = await state().copyItem('a', 'nextWeek');
    expect(done!.doneAt).toBeUndefined();
    expect(effectiveSlotId(done!, column)).toBe('p1');
  });


  it('a new item lands at the end of the first stage, whichever stage was chosen (N beside a card in Do)', async () => {
    await state().advanceStage('a');
    const fresh = await state().addFreshItem(W41, 'p', 'details', 'p2');
    expect(fresh).toBeDefined();
    expect(stage(fresh!.id)).toBe('p1');
    const cell = cellItems(state().items, W41, 'p');
    expect(cell[cell.length - 1].id).toBe(fresh!.id);
  });
});

describe('routines in a project column (U8 requirement 10, G3; Frühprüfung R13-U8-B3)', () => {
  let n = 0;
  const state = () => useAppStore.getState();
  const MONDAY = '2026-10-05';
  const column: Column = { id: 'p', name: 'Projekt', colorKey: 'blue', order: 0, slots: [PLAN, DO, DONE], slotMode: 'stages', createdAt: T, updatedAt: T };
  const rule = (over: Partial<Recurrence>): Recurrence => ({ id: 'r1', seriesId: 'r1', title: 'Routine', columnId: 'p', unit: 'week', every: 1, from: MONDAY, createdAt: T, updatedAt: T, ...over });

  async function storeWith(r: Recurrence): Promise<void> {
    vi.setSystemTime(new Date(T));
    const repo = createRepository(createDb(`stages-routine-${n++}`));
    await repo.putColumns([column]);
    await repo.applyChangeSet({ recurrences: [r] });
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await state().init();
    await state().ensureRecurringWeeks();
  }
  afterEach(() => {
    vi.useRealTimers();
  });
  const weekItem = () => state().items[weekItemId('r1', W41)];

  it('weekPlan: the week item begins in the first stage every week, also when the series was made in „Do“', async () => {
    await storeWith(rule({ slotId: 'p2', counts: true }));
    const own = Object.values(state().items).filter((i) => i.recurrenceId === 'r1');
    expect(own.length).toBeGreaterThan(3);
    for (const i of own) {
      expect(i.slotId).toBeUndefined();
      expect(effectiveSlotId(i, column)).toBe('p1');
    }
    // „holen“ never takes one (its week is its identity – weekPlan would make a second one)
    expect(stageCarry(state().items, 'p', column, addWeeks(W41, 2), state().loadedFrom)).toBeUndefined();
  });

  it('a routine with a goal (toggleRoutineItemDone): checked to the end of „Done“ with its way back, reopened into it', async () => {
    await storeWith(rule({ counts: true, goal: { target: 5, since: MONDAY, atGoal: 'continue' } }));
    await state().addFreshItem(W41, 'p', 'details');
    expect(await state().toggleItemDone(weekItem().id)).toBe(true);
    expect(effectiveSlotId(weekItem(), column)).toBe('p3');
    expect(weekItem().slotId).toBe('p1');
    const cell = cellItems(state().items, W41, 'p');
    expect(cell[cell.length - 1].id).toBe(weekItem().id);
    expect(await state().toggleItemDone(weekItem().id)).toBe(true);
    expect(effectiveSlotId(weekItem(), column)).toBe('p1');
    expect(weekItem().slotId).toBeUndefined();
  });

  it('points (toggleRecurringDay): the mirror moves the week item as a check does, and back', async () => {
    // Mo and Fr – today is Friday 9 Oct 2026; both done = the week done
    await storeWith(rule({ weekdays: [1, 5], counts: true }));
    await state().advanceStage(weekItem().id);
    expect(effectiveSlotId(weekItem(), column)).toBe('p2');
    expect(await state().toggleRecurringDay('r1', MONDAY)).toBe(true);
    expect(weekItem().doneAt).toBeUndefined();
    expect(await state().toggleRecurringDay('r1', '2026-10-09')).toBe(true);
    expect(weekItem().doneAt).toBeDefined();
    expect(effectiveSlotId(weekItem(), column)).toBe('p3');
    expect(weekItem().slotId).toBe('p2');
    expect(await state().toggleRecurringDay('r1', '2026-10-09')).toBe(true);
    expect(weekItem().doneAt).toBeUndefined();
    expect(effectiveSlotId(weekItem(), column)).toBe('p2');
  });

  /** A drop as the board's onDrop: boardPlacement with the store's series, then applyAction (undefined = it stands there). */
  const dropAt = (id: Id, section: number) => {
    const s = state();
    const placed = boardPlacement(s.items, s.settings, s.columns, id, { week: W41, columnId: 'p', section, index: 0 }, s);
    return { placed, run: () => (placed ? s.applyAction(placed.label, placed.patches) : Promise.resolve(false)) };
  };
  const TODAY = '2026-10-09';

  it('R13-U8-B4: the arrow into „Done“ of a routine with a goal and „danach beenden“ ends the series in the same entry; a stage is no rule change', async () => {
    await storeWith(rule({ counts: true, goal: { target: 1, since: MONDAY, atGoal: 'end' } }));
    const id = weekItem().id;
    expect(await state().advanceStage(id)).toBe(true);
    expect(state().toast?.text, 'the arrow names its stage – not „Nur diese Woche geändert“').toBe('Nach „Do“');
    const before = (await getRepository().undo.all()).length;
    expect(await state().advanceStage(id)).toBe(true);
    expect(weekItem().doneAt).toBe(T);
    expect(effectiveSlotId(weekItem(), column)).toBe('p3');
    expect(state().toast?.text).toBe(GOAL_END_TOAST);
    expect(state().seriesSections.get('r1')?.[0].until).toBe(TODAY);
    expect((await getRepository().undo.all()).length - before, 'one undo entry').toBe(1);
    await state().undo();
    expect(weekItem().doneAt).toBeUndefined();
    expect(effectiveSlotId(weekItem(), column)).toBe('p2');
    expect(state().seriesSections.get('r1')?.[0].until).toBeUndefined();
  });

  it('R13-U8-B4: a drop into „Done“ is the check of a routine with a goal („Ziel erreicht“ once), a drop out of it opens it again', async () => {
    await storeWith(rule({ counts: true, goal: { target: 1, since: MONDAY, atGoal: 'continue' } }));
    const id = weekItem().id;
    expect(await dropAt(id, 2).run()).toBe(true);
    expect(weekItem().doneAt).toBe(T);
    expect(state().toast?.text).toBe(GOAL_REACHED_TOAST);
    expect(await dropAt(id, 0).run()).toBe(true);
    expect(weekItem().doneAt).toBeUndefined();
    expect(effectiveSlotId(weekItem(), column)).toBe('p1');
  });

  it('R13-U8-B4: points – the arrow into „Done“ checks today’s point and never takes one back; a drop, the chip or any other action never changes „Erledigt“', async () => {
    // Mo and Fr – today is Friday 9 Oct 2026
    await storeWith(rule({ weekdays: [1, 5], counts: true }));
    const id = weekItem().id;
    await state().advanceStage(id);
    expect(effectiveSlotId(weekItem(), column)).toBe('p2');
    // W in „Do“: today's point – Monday is open, so the week (the mirror) stays open and the card in „Do“
    expect(await state().advanceStage(id)).toBe(true);
    expect(state().seriesDays.get('r1')?.some((d) => d.key === TODAY && d.doneAt !== undefined)).toBe(true);
    expect(weekItem().doneAt).toBeUndefined();
    expect(effectiveSlotId(weekItem(), column)).toBe('p2');
    // again: today is checked – nothing taken back, the quiet toast
    expect(await state().advanceStage(id)).toBe(false);
    expect(state().toast?.text).toBe(ROUTINE_DAYS_TOAST);
    expect(state().seriesDays.get('r1')?.some((d) => d.key === TODAY && d.doneAt !== undefined)).toBe(true);
    // a drop into „Done“ keeps it open (the last stage is closed to it, as the hit test), the chip „Done“ is refused, and a
    // change of the done mark on any other way too
    expect(dropAt(id, 2).placed?.patches.some((p) => 'doneAt' in p.after) ?? false).toBe(false);
    expect(await state().placeInSlot(id, 'p3')).toBe(false);
    expect(state().toast?.text).toBe(ROUTINE_DAYS_TOAST);
    state().dismissToast();
    expect(await state().applyAction('Erledigt', [{ itemId: id, before: { doneAt: undefined }, after: { doneAt: T } }])).toBe(false);
    expect(state().toast?.text).toBe(ROUTINE_DAYS_TOAST);
    expect(weekItem().doneAt).toBeUndefined();
    // Monday checked: the week done – the mirror takes it to the end of „Done“; no drop and no chip takes it out again
    expect(await state().toggleRecurringDay('r1', MONDAY)).toBe(true);
    expect(effectiveSlotId(weekItem(), column)).toBe('p3');
    expect(dropAt(id, 0).placed?.patches.some((p) => 'doneAt' in p.after) ?? false).toBe(false);
    expect(await state().placeInSlot(id, 'p1')).toBe(false);
    expect(weekItem().doneAt).toBeDefined();
  });
});

describe('kind change to a project, „Done“ folded, defaults (U8 requirements 1 and 7)', () => {
  it('planSlotKind to a project: the stages „Plan · Do · Done“ with new ids, open cards to the first, done tasks to the last, dates stay', () => {
    let k = 0;
    const stages = () => defaultStages(() => `s${++k}`);
    expect(stages().map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
    const col = { id: 'f', slots: [{ id: 'mo', label: 'Mo', weekday: 1 as const }, { id: 'n', label: 'Notizen' }], slotMode: 'weekdays' as const };
    const cards = [item('a', { columnId: 'f', date: '2026-10-05' }), item('b', { columnId: 'f', slotId: 'n', sortKey: 'a1' }), item('c', { columnId: 'f', doneAt: T, sortKey: 'a2' })];
    const plan = planSlotKind(cards, col, 'stages', stages);
    expect(plan.slotMode).toBe('stages');
    expect(plan.slots.map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
    expect(plan.dropped.map((s) => s.label)).toEqual(['Mo', 'Notizen']);
    expect([plan.toFirst, plan.toLast]).toEqual([2, 1]);
    const next = { slots: plan.slots, slotMode: 'stages' as const };
    const after = cards.map((c) => applyPatch(c, plan.patches.find((p) => p.itemId === c.id)?.after ?? {}));
    expect(after.map((c) => effectiveSlotId(c, next))).toEqual([plan.slots[0].id, plan.slots[0].id, plan.slots[2].id]);
    expect(after[0].date).toBe('2026-10-05');
    // from a project to „Eigene“ the stages keep their names as compartments (slotsForKind); „Wochentage“ has none for them – since
    // r13-g2 (G2-E2) they begin with Mo–Fr instead of an empty list
    expect(slotsForKind(PROJECT.slots!, 'free').map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
    const toDays = planSlotKind([], { id: 'p', ...PROJECT }, 'weekdays');
    expect(toDays.slots.map((s) => [s.label, s.weekday]), '„Do“ is a stage, not Thursday').toEqual([
      ['Mo', 1],
      ['Di', 2],
      ['Mi', 3],
      ['Do', 4],
      ['Fr', 5],
    ]);
    expect(toDays.slots.some((s) => PROJECT.slots!.some((p) => p.id === s.id)), 'no stage became a day').toBe(false);
    expect(toDays).toMatchObject({ fresh: true, slotMode: 'weekdays' });
    expect(toDays.dropped.map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
  });

  it('stageFolded: „Done“ of a past week folds (not with „Erledigte ausblenden“, not once opened, never elsewhere)', () => {
    expect(stageFolded(PROJECT, '2026-W40', W41, false, false)).toBe(true);
    expect(stageFolded(PROJECT, W41, W41, false, false)).toBe(false);
    expect(stageFolded(PROJECT, W42, W41, false, false)).toBe(false);
    expect(stageFolded(PROJECT, '2026-W40', W41, true, false)).toBe(false);
    expect(stageFolded(PROJECT, '2026-W40', W41, false, true)).toBe(false);
    expect(stageFolded(FREE, '2026-W40', W41, false, false)).toBe(false);
    expect(inFoldedDone(item('a', { doneAt: T }))).toBe(true);
    expect(inFoldedDone(item('a'))).toBe(false);
    expect(stageFoldLabel(DONE, 5)).toBe('✓ Done · 5');
    expect(stageFoldKey(W41, 'p')).toBe('2026-W41/p');
  });
});

describe('keyboard lift in a project (U8 requirements 4 and 10)', () => {
  const slots: Record<Id, readonly ColumnSlot[]> = { p: [PLAN, DO, DONE], f: FREE.slots! };
  const len = () => 1;
  const bounds = { from: W41, to: W42 };
  const entry = (done: boolean) => (c: Id) => (c === 'p' ? (done ? 2 : 0) : undefined);
  const step = (from: Parameters<typeof keyboardLiftStep>[0], dir: Parameters<typeof keyboardLiftStep>[1], done = false) => keyboardLiftStep(from, dir, ['f', 'p'], len, bounds, (c) => slots[c] ?? [], entry(done));

  it('↑/↓ go through the stages only – below „Done“ the next week, no „Allgemein“', () => {
    expect(step({ week: W41, columnId: 'p', section: 1, index: 1 }, 'down')).toEqual({ week: W41, columnId: 'p', section: 2, index: 0 });
    expect(step({ week: W41, columnId: 'p', section: 2, index: 1 }, 'down')).toEqual({ week: W42, columnId: 'p', section: 0, index: 0 });
    expect(step({ week: W42, columnId: 'p', section: 0, index: 0 }, 'up')).toEqual({ week: W41, columnId: 'p', section: 2, index: 1 });
    // a plain column with compartments keeps its „Allgemein“
    expect(step({ week: W41, columnId: 'f', section: 1, index: 1 }, 'down')).toEqual({ week: W41, columnId: 'f', section: 2, index: 0 });
  });

  it('into a project: a done task enters the last stage, any other card the first', () => {
    expect(step({ week: W41, columnId: 'f', section: 2, index: 0 }, 'right')).toEqual({ week: W41, columnId: 'p', section: 0, index: 0 });
    expect(step({ week: W41, columnId: 'f', section: 2, index: 0 }, 'right', true)).toEqual({ week: W41, columnId: 'p', section: 2, index: 0 });
    // out of it into a column with compartments: below them as before
    expect(step({ week: W41, columnId: 'p', section: 1, index: 0 }, 'left')).toEqual({ week: W41, columnId: 'f', section: 2, index: 0 });
  });
});
