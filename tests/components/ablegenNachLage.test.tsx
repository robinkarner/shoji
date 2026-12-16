// Dropping by place on the iPad app (Paket r14-gl8, Auftrag runde14-1.1-grundlagen Paket GL8 requirement 1; Gebrauchsprobe vorher
// GPV1, V1172). jest-expo renders as iOS; the real
// board's drag controller is taken from the render and a card's shared hold gesture is driven as Gesture Handler calls it natively
// (as holdGesture.test.tsx). The board's drop and delete callbacks are recorded instead of reaching the store.
// - An entirely empty week: at the lift its „+ Element“ field lies in the middle of the row. The finger brings the card down onto
//   that field as it stood (its middle), waits and lets go: the card lands in that week – the landing place opens first, the field
//   moves below it and counts only there (hitTest.ts rule (a)). Before the change the field under the finger (its 44-pt touch area)
//   took the card and the release deleted it.
// - The counter-case: on down onto the field as it is drawn below the open slot – the release deletes (only the drawn strip does).
// The scroll area is measured as a real view (1024 × 700 pt): the mock's 0-high view put every point in the auto-scroll band,
// where no zone counts (P05-B5) – the case would have passed without the rule.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import type { ComposedGesture } from 'react-native-gesture-handler';

import { addWeeks } from '@/core/domain/isoWeek';
import type { Column, Item } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import { ADD_FIELD_H } from '@/core/layout/cellColumns';
import { deleteZoneRect } from '@/core/layout/geometry';
import { Board } from '@/ui/board/Board';
import { type DragShared, DragProvider, PHASE_DRAGGING, PHASE_IDLE, PHASE_LIFTED } from '@/ui/drag/DragContext';
import type { BoardDragController, DropIntent } from '@/ui/drag/useBoardDrag';
import { useAppStore } from '@/ui/state/appStore';

const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
// the rows' scroll area as a real view: 1024 × 700 pt at the window's top left
reanimatedMock.measure = () => ({ x: 0, y: 0, width: 1024, height: 700, pageX: 0, pageY: 0 });
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});
// the board's drag controller and the drag context as the board renders them; its drop and delete recorded
const mockBoard: { controller?: BoardDragController; d?: DragShared; drops: DropIntent[]; deletes: string[] } = { drops: [], deletes: [] };
jest.mock('@/ui/drag/useBoardDrag', () => {
  const actual = jest.requireActual<typeof import('@/ui/drag/useBoardDrag')>('@/ui/drag/useBoardDrag');
  const context = jest.requireActual<typeof import('@/ui/drag/DragContext')>('@/ui/drag/DragContext');
  return {
    ...actual,
    useBoardDrag: (...args: Parameters<typeof actual.useBoardDrag>) => {
      const [, onTap, , inset] = args;
      const controller = actual.useBoardDrag(
        (intent) => {
          mockBoard.drops.push(intent);
        },
        onTap,
        (id) => {
          mockBoard.deletes.push(id);
        },
        inset,
      );
      mockBoard.controller = controller;
      mockBoard.d = context.useDragShared();
      return controller;
    },
  };
});

type H = Record<string, (...a: unknown[]) => void>;
const column = (i: number): Column => ({ id: `col-${i + 1}`, name: `Spalte ${i + 1}`, colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });
const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x: 10, y: 10, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number) => {
  const t = { id: 0, x: 10, y: 10, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: 1, handlerTag: 1, state: 2, pointerType: 0 };
};
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });
const dispatch = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

let week = '';
async function renderBoard(): Promise<{ c: BoardDragController; d: DragShared }> {
  week = useAppStore.getState().currentWeek;
  // one card in the current week; the week after it entirely empty
  const items: Record<string, Item> = {
    'it-1': { id: 'it-1', title: 'Erste Aufgabe', columnId: 'col-1', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
    'it-2': { id: 'it-2', title: 'Zweite Aufgabe', columnId: 'col-2', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
  };
  useAppStore.setState({
    columns: [column(0), column(1), column(2)],
    items,
    selectedItemId: undefined,
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', hiddenColumnIds: [] },
  });
  await render(
    <DragProvider>
      <Board inspectorWidth={0} />
    </DragProvider>,
  );
  await act(async () => {});
  const c = mockBoard.controller;
  const d = mockBoard.d;
  if (!c || !d) throw new Error('board controller not rendered');
  expect(d.geometry.value).not.toBeNull();
  expect(d.cardTargets.value['it-1']).toBeDefined();
  return { c, d };
}

/** The card's native drag gesture: Simultaneous(hold, pan). */
function cardGesture(c: BoardDragController, id: string, columnId: string): { hold: H; pan: H } {
  const [hold, pan] = (c.makeCardGesture(id, week, columnId) as ComposedGesture).toGestureArray();
  return { hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
}

/** A point in content coordinates on the window (the scroll area at 0/0, as measured above). */
const onWindow = (d: DragShared, x: number, y: number) => ({ x: x + d.containerX.value - d.scrollX.value, y: y + d.containerY.value - d.scrollY.value });

const original = Dimensions.get('window');
beforeAll(() => {
  // iPad held landscape (1024 × 768 pt), as the iPad app runs it
  Dimensions.set({ window: { width: 1024, height: 768, scale: 2, fontScale: 1 }, screen: { width: 1024, height: 768, scale: 2, fontScale: 1 } });
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  mockBoard.drops = [];
  mockBoard.deletes = [];
});
afterEach(() => {
  jest.useRealTimers();
  mockBoard.controller = undefined;
  mockBoard.d = undefined;
});

/**
 * Lifts it-1 by the hold at its middle and moves the finger in `steps` straight to each point of `path` (content coordinates);
 * returns the finger's last window point and the pan's handlers.
 */
async function liftAndMove(c: BoardDragController, d: DragShared, path: { x: number; y: number }[], steps = 16) {
  const card = cardGesture(c, 'it-1', 'col-1');
  const t = d.cardTargets.value['it-1'];
  const top = d.rowGeom.value[week].top;
  // the scroll area is measured at the lift: the press point from its rest box in content coordinates (container 0/0 before)
  let at = { x: t.x + t.w / 2 - d.scrollX.value, y: top + t.y + t.h / 2 - d.scrollY.value };
  const mp = manager();
  const mh = manager();
  await dispatch(() => {
    card.pan.onTouchesDown(touch(at.x, at.y), mp);
    card.hold.onTouchesDown(touch(at.x, at.y), mh);
    card.pan.onBegin(ev(at.x, at.y));
  });
  await dispatch(() => card.hold.onStart(ev(at.x, at.y)));
  expect(d.phase.value).toBe(PHASE_LIFTED);
  await dispatch(() => card.pan.onTouchesMove(touch(at.x, at.y + 1), mp));
  await dispatch(() => card.pan.onStart(ev(at.x, at.y + 1)));
  for (const p of path) {
    const to = onWindow(d, p.x, p.y);
    const from = at;
    for (let i = 1; i <= steps; i++) {
      const x = from.x + ((to.x - from.x) * i) / steps;
      const y = from.y + ((to.y - from.y) * i) / steps;
      await dispatch(() => {
        card.pan.onTouchesMove(touch(x, y), mp);
        card.pan.onUpdate(ev(x, y));
      });
    }
    at = to;
  }
  expect(d.phase.value).toBe(PHASE_DRAGGING);
  return { card, mp, at };
}

async function release(card: { hold: H; pan: H }, mp: ReturnType<typeof manager>, at: { x: number; y: number }) {
  await dispatch(() => {
    card.pan.onTouchesUp(touch(at.x, at.y), mp);
    card.pan.onEnd(ev(at.x, at.y), true);
    card.pan.onFinalize(ev(at.x, at.y), true);
    card.hold.onFinalize(ev(at.x, at.y), true);
  });
  await act(async () => {
    jest.advanceTimersByTime(600);
    await Promise.resolve();
  });
}

describe('iPad app: dropping by place, not by time (r14-gl8, GPV1)', () => {
  it('let go over the „+ Element“ field of an entirely empty week, as it stood at the lift: the card lands in that week – no deletion', async () => {
    const { c, d } = await renderBoard();
    const next = addWeeks(week, 1);
    const g = d.geometry.value!;
    const ci = g.cells.findIndex((cell) => cell.week === next && cell.columnId === 'col-1');
    expect(ci).toBeGreaterThanOrEqual(0);
    expect(g.cells.filter((cell) => cell.week === next).every((cell) => cell.itemIds.length === 0)).toBe(true); // the week is empty
    const rest = g.rects[ci];
    const field = deleteZoneRect(rest, ADD_FIELD_H);
    // at the lift the field lies inside the empty week (it is no taller than its least height)
    expect(field.y + field.h).toBeLessThan(rest.y + rest.h);
    const aim = { x: field.x + field.w / 2, y: field.y + field.h / 2 };
    const { card, mp, at } = await liftAndMove(c, d, [{ x: aim.x, y: rest.y - 30 }, aim]);
    // held there: the slot opened in the empty week, which grew – its field is drawn below the slot now, away from the finger
    const now = d.geometry.value!.rects[ci];
    await release(card, mp, at);
    expect(mockBoard.deletes).toEqual([]); // nothing deleted
    expect(mockBoard.drops).toEqual([expect.objectContaining({ itemId: 'it-1', week: next, columnId: 'col-1' })]);
    expect(d.phase.value).not.toBe(PHASE_DRAGGING);
    expect(now.h).toBeGreaterThan(rest.h); // the empty week had made room
    expect(deleteZoneRect(now, ADD_FIELD_H).y).toBeGreaterThan(aim.y); // the field below the finger
  });

  it('the counter-case: on down onto the field as it is drawn below the open slot – the release deletes', async () => {
    const { c, d } = await renderBoard();
    const next = addWeeks(week, 1);
    const g = d.geometry.value!;
    const ci = g.cells.findIndex((cell) => cell.week === next && cell.columnId === 'col-1');
    const rest = g.rects[ci];
    const mid = { x: rest.x + rest.w / 2, y: rest.y + rest.h / 2 };
    const first = await liftAndMove(c, d, [{ x: mid.x, y: rest.y - 30 }, mid]);
    const drawn = deleteZoneRect(d.geometry.value!.rects[ci], ADD_FIELD_H);
    // its part below the week as it stood (rule (a)): the lower part of the strip
    const onStrip = { x: drawn.x + drawn.w / 2, y: Math.max(drawn.y + drawn.h / 2, rest.y + rest.h + 2) };
    expect(onStrip.y).toBeLessThanOrEqual(drawn.y + drawn.h);
    let at = first.at;
    const to = onWindow(d, onStrip.x, onStrip.y);
    for (let i = 1; i <= 8; i++) {
      const x = at.x + ((to.x - at.x) * i) / 8;
      const y = at.y + ((to.y - at.y) * i) / 8;
      await dispatch(() => {
        first.card.pan.onTouchesMove(touch(x, y), first.mp);
        first.card.pan.onUpdate(ev(x, y));
      });
    }
    at = to;
    expect(d.deleteHover.value).toBe(ci); // „Löschen“ under the finger
    await release(first.card, first.mp, at);
    expect(mockBoard.deletes).toEqual(['it-1']);
    expect(mockBoard.drops).toEqual([]);
    expect(d.phase.value === PHASE_IDLE || d.phase.value !== PHASE_DRAGGING).toBe(true);
  });
});
