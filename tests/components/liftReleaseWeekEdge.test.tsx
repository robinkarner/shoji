// Letting go without a target and dragging into another week (Paket r14-gf3, Auftrag runde14-1.0.1 Paket GF3 requirements 1 to 6;
// Robin N215: „man bekommt es nicht hin, das in die nächste oder in die letzte Kalenderwoche zu schieben“ (N215-2) – „wenn man
// dann das wieder loslässt … dann ist er automatisch in der Detail-View der Aufgabe. Das ist auch komplett unerwünscht“ (N215-3)).
// The phone's drag controller is driven as Gesture Handler calls it natively (jest-expo renders as iOS): the shared hold gesture
// lifts, the pan takes over at the first move, and per frame the controller's frame callback runs (edge paging, auto-scroll) with
// the frame clock of the test. The page flip is the board's: onFlip asks for the next week, and the next page reports itself
// active (onPageActivated) a little later – as MobileBoard and MobilePage do after their render.
// - E1: lifted and let go in place is a cancel at the touch – no tap, no details, the card back in its place.
// - Requirement 2: one week per visit of the edge – resting there flips once; leaving and coming back flips again.
// - Requirement 3: let go while the page flips, the drop waits for the new page and lands at the finger there: no fade, not at
//   the column's end. The page activates as MobilePage does (onPageActivated, then onDataCommitted in the same effect): the gap
//   stays open until the drop's commit has rendered (R14-GF3-B2).
// - Requirements 4 and 6: the board's frame callbacks (the card drag's edge band, a lifted column head's) keep their identity
//   across renders – Reanimated re-registers a frame callback whenever its function changes.
// Before the fix (unchanged code, protocol .werkstatt/r16/r14-gf3/jest-vorher.log) these cases failed with exactly the mechanics
// the diagnosis named: four flips while resting 1.5 s at the edge, the drop during the flip at the column's end of the week the
// finger left with a fading ghost, onTap after a lift let go in place, and a re-registered frame callback per board render.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { Dimensions } from 'react-native';
import { type ComposedGesture, Gesture } from 'react-native-gesture-handler';
import { type FrameInfo, useAnimatedRef, useSharedValue } from 'react-native-reanimated';

import type { Column, Item } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import type { PageGeom } from '@/core/layout/mobileGeometry';
import { Board } from '@/ui/board/Board';
import { type DragShared, DragProvider, PHASE_DRAGGING, PHASE_IDLE, PHASE_LIFTED, useDragShared } from '@/ui/drag/DragContext';
import { type MobileDragController, type MobileDropIntent, REFLOW_REBASE, useMobileDrag } from '@/ui/mobile/useMobileDrag';
import { useAppStore } from '@/ui/state/appStore';
import { type ItemMenuRequest, useItemMenu } from '@/ui/state/itemUi';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});
// the mocked makeMutable leaves `tuning.value` undefined: the tuned values as constants (as liftWithoutEnd.test.tsx)
jest.mock('@/dev/tuning', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/dev/tuning'),
  tunedHysteresis: () => 8,
  tunedDeadzone: () => 4,
  tunedReflowSpring: (velocity = 0) => ({ stiffness: 400, damping: 40, mass: 1, velocity, energyThreshold: 0.001 }),
  useTunedHoldMs: () => 250,
}));

// --- Reanimated's frame callbacks and measure as the native runtime has them ------------------------------------------------
// useFrameCallback: the latest function of each hook is called per frame by the test (frame()); like Reanimated, a new function
// unregisters the old one and registers itself (its effect depends on the callback) – counted for requirements 4 and 6.
// measure: the rectangles of the harness's views (pager, scroll area, cards) on the screen of an iPhone.
const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
type FrameCb = (f: FrameInfo) => void;
const frameSlots: { cb: FrameCb }[] = [];
const frameCount = { registered: 0, unregistered: 0 };
reanimatedMock.useFrameCallback = (cb: FrameCb) => {
  const react = jest.requireActual<typeof import('react')>('react');
  const [slot] = react.useState(() => {
    const s = { cb };
    frameSlots.push(s);
    return s;
  });
  slot.cb = cb;
  react.useEffect(() => {
    frameCount.registered += 1;
    return () => {
      frameCount.unregistered += 1;
    };
  }, [cb]);
  return react.useState(() => ({ setActive: () => undefined, isActive: false, callbackId: -1 }))[0];
};
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
  pageX: number;
  pageY: number;
}
const rects = new WeakMap<object, Rect>();
const NO_RECT: Rect = { x: 0, y: 0, width: 0, height: 0, pageX: 0, pageY: 0 };
reanimatedMock.measure = (ref: object) => rects.get(ref) ?? NO_RECT;
const rect = (pageY: number, height: number): Rect => ({ x: 0, y: 0, width: 390, height, pageX: 0, pageY });

// --- the phone ---------------------------------------------------------------------------------------------------------------
const WEEK = '2026-W47';
const NEXT = '2026-W48';
/** The scroll area of the page starts 100 pt below the screen's top. */
const AREA_Y = 100;
/**
 * The page the drag starts on: column c1 with the cards a and b (list 40 pt below the section's top), then column c2, empty.
 * The finger at y 200 (content y 100) lies in c1 here.
 */
const PAGE_A: PageGeom = { week: WEEK, columnIds: ['c1', 'c2'], tops: [0, 200], heights: [200, 120], count: 2, listOffset: 40, cardYs: [[0, 52], []], cardHs: [[44, 44], []], cardCounts: [2, 0] };
/** The next week: c1 empty and short, c2 with two cards – the finger at content y 100 lies in c2 here, above its first card. */
const PAGE_B: PageGeom = { week: NEXT, columnIds: ['c1', 'c2'], tops: [0, 80], heights: [80, 200], count: 2, listOffset: 40, cardYs: [[], [0, 52]], cardHs: [[], [44, 44]], cardCounts: [0, 2] };

type H = Record<string, (...a: unknown[]) => void>;
interface CardG {
  hold: H;
  pan: H;
}
interface Phone {
  d: DragShared;
  drag: MobileDragController;
  a: CardG;
  pageScroll: { value: number };
  pageActive: { value: number };
}
const phone: { current?: Phone } = {};
const calls: { taps: string[]; drops: MobileDropIntent[]; flips: number[] } = { taps: [], drops: [], flips: [] };
/** r14-mt (E26): the item menu's requests (a hold let go without a move asks for the card's menu). */
const menus: ItemMenuRequest[] = [];
useItemMenu.subscribe((s, prev) => {
  if (s.request && s.request !== prev.request) menus.push(s.request);
});

function parts(g: unknown): CardG {
  const [hold, pan] = (g as ComposedGesture).toGestureArray();
  expect(hold.handlerName).toBe('LongPressGestureHandler');
  expect(pan.handlerName).toBe('PanGestureHandler');
  return { hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
}

function PhoneHarness() {
  const pagerRef = useAnimatedRef();
  const drag = useMobileDrag({
    pagerRef: pagerRef as never,
    onDrop: (intent) => {
      calls.drops.push(intent);
      return 'applied';
    },
    onFlip: (dir) => {
      calls.flips.push(dir);
    },
    onLift: () => undefined,
    onRelease: () => undefined,
    onTap: (id) => {
      calls.taps.push(id);
    },
  });
  const d = useDragShared();
  const refA = useAnimatedRef();
  const pressA = useSharedValue(0);
  const pageScroll = useSharedValue(0);
  const pageActive = useSharedValue(1);
  const [native] = useState(() => Gesture.Native());
  rects.set(pagerRef, rect(0, 760));
  rects.set(drag.scrollRef, rect(AREA_Y, 600));
  rects.set(refA, rect(AREA_Y + 40, 44));
  const a = parts(drag.makeCardGesture('a', WEEK, 'c1', 0, 0, refA as never, native, pressA));
  useEffect(() => {
    drag.publishGeometry(PAGE_A);
    drag.setContentHeight(600);
  }, [drag]);
  useEffect(() => {
    phone.current = { d, drag, a, pageScroll, pageActive };
  });
  return null;
}

const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x: 10, y: 10, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number) => {
  const t = { id: 0, x: 10, y: 10, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: 1, handlerTag: 1, state: 2, pointerType: 0 };
};
const up = (x: number, y: number) => ({ ...touch(x, y), numberOfTouches: 0 });
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });

/** Gesture callbacks as one native dispatch; the microtasks (scheduleOnRN) settle after it. */
const dispatch = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};
/** Time passes: timers fire, scheduleOnUI (a 0-ms frame in the worklets mock) runs. */
const pass = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    jest.advanceTimersByTime(1);
    await Promise.resolve();
  });
};

/** The frame clock of the test (ms). */
let now = 0;
/** One frame of 16 ms: every frame callback runs with the frame's timestamp, its scheduleOnRN calls settle. */
async function frame(): Promise<void> {
  now += 16;
  await act(async () => {
    for (const s of frameSlots) s.cb({ timestamp: now, timeSincePreviousFrame: 16, timeSinceFirstFrame: now } as FrameInfo);
    await Promise.resolve();
  });
}

async function mountPhone(): Promise<Phone> {
  await render(
    <DragProvider>
      <PhoneHarness />
    </DragProvider>,
  );
  await act(async () => {});
  if (!phone.current) throw new Error('phone harness not rendered');
  return phone.current;
}

/** Card a is held until the hold lifts it (the finger in its middle, x 100). */
async function lift(p: Phone): Promise<ReturnType<typeof manager>> {
  const mp = manager();
  await dispatch(() => {
    p.a.pan.onTouchesDown(touch(100, AREA_Y + 60), mp);
    p.a.hold.onTouchesDown(touch(100, AREA_Y + 60), manager());
    p.a.pan.onBegin(ev(100, AREA_Y + 60));
    p.a.hold.onStart(ev(100, AREA_Y + 60));
  });
  expect(p.d.phase.value).toBe(PHASE_LIFTED);
  return mp;
}

/** A move of the lifted card's finger: natively the touch first, then the pan's update (the first move activates the pan). */
async function move(p: Phone, mp: ReturnType<typeof manager>, x: number, y: number): Promise<void> {
  await dispatch(() => {
    p.a.pan.onTouchesMove(touch(x, y), mp);
    if (mp.activate.mock.calls.length === 1 && p.d.phase.value === PHASE_LIFTED) p.a.pan.onStart(ev(x, y));
    p.a.pan.onUpdate(ev(x, y));
  });
}

/** The finger leaves the screen: the pan's touches, the hold's, then the pan's end and both finalizes. */
async function release(p: Phone, mp: ReturnType<typeof manager>, x: number, y: number): Promise<void> {
  await dispatch(() => {
    p.a.pan.onTouchesUp(up(x, y), mp);
    p.a.hold.onTouchesUp(up(x, y), manager());
    p.a.pan.onEnd(ev(x, y), true);
    p.a.pan.onFinalize(ev(x, y), true);
    p.a.hold.onFinalize(ev(x, y), true);
  });
}

/**
 * The next week's page renders and reports itself active as MobilePage's layout effect does: onPageActivated, then onDataCommitted
 * in the same effect (natively both queued on the UI thread in this order; R14-GF3-B2).
 */
async function activateNext(p: Phone): Promise<void> {
  p.pageScroll.value = 0;
  p.pageActive.value = 0;
  await dispatch(() => {
    p.drag.onPageActivated(p.pageScroll as never, p.pageActive as never, 600, PAGE_B);
    p.drag.onDataCommitted();
  });
  await pass(1);
}

/** Rests at (x, y) for `ms` with a finger's tremor every 48 ms; a flip asked for is answered by the next page `answerAfter` ms later. */
async function rest(p: Phone, mp: ReturnType<typeof manager>, x: number, y: number, ms: number, answerAfter: number | null): Promise<void> {
  const until = now + ms;
  let asked = calls.flips.length;
  let askedAt = -1;
  for (let k = 0; now < until; k++) {
    if (k % 3 === 0) await move(p, mp, x + (k % 2 ? 1 : -1), y);
    await frame();
    if (calls.flips.length > asked && askedAt < 0) askedAt = now;
    if (answerAfter !== null && askedAt >= 0 && now - askedAt >= answerAfter) {
      await activateNext(p);
      asked = calls.flips.length;
      askedAt = -1;
    }
  }
}

const IPHONE = { width: 390, height: 844, scale: 3, fontScale: 1 };
const original = Dimensions.get('window');

describe('the phone: letting go and the week edge (r14-gf3, iOS order)', () => {
  beforeAll(() => {
    Dimensions.set({ window: IPHONE, screen: IPHONE });
  });
  afterAll(() => {
    Dimensions.set({ window: original, screen: original });
  });
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    calls.taps.length = 0;
    calls.drops.length = 0;
    calls.flips.length = 0;
    menus.length = 0;
    useItemMenu.getState().hide();
    frameSlots.length = 0;
    now = 10_000;
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    phone.current = undefined;
  });

  it('E1 (N215-3): lifted by the hold and let go in place is a cancel – no tap, no drop, the card back in its place', async () => {
    const p = await mountPhone();
    const mp = await lift(p);
    // the pan never activated: it fails at the release, the hold's end ends the lift (holdGesture)
    await dispatch(() => {
      p.a.pan.onTouchesUp(up(100, AREA_Y + 60), mp);
      p.a.hold.onTouchesUp(up(100, AREA_Y + 60), manager());
      p.a.pan.onFinalize(ev(100, AREA_Y + 60), false);
      p.a.hold.onFinalize(ev(100, AREA_Y + 60), true);
    });
    await pass(20);
    // no tap after a lift: the details do not open
    expect(calls.taps).toEqual([]);
    expect(calls.drops).toEqual([]);
    expect(p.d.phase.value).toBe(PHASE_IDLE);
    expect(p.d.activeId.value).toBe('');
    // the ghost went back to the card's own place at full size
    expect(p.d.scale.value).toBe(1);
    expect(p.d.ghostY.value).toBeCloseTo(AREA_Y + 40, 0);
    // r14-mt (E26, Robin N235): … and the card's menu opens at the card – one request with its rectangle, the title on its page
    expect(menus).toEqual([{ itemId: 'a', x: 195, y: AREA_Y + 62, inlineEdit: false, rect: { x: 0, y: AREA_Y + 40, width: 390, height: 44 } }]);
  });

  it('r14-mt (E26): a move beyond HOLD_SLOP since the lift and back to its place is a drag – no menu, no tap', async () => {
    const p = await mountPhone();
    const mp = await lift(p);
    await move(p, mp, 100, AREA_Y + 90);
    await move(p, mp, 100, AREA_Y + 60);
    await release(p, mp, 100, AREA_Y + 60);
    await pass(20);
    expect(menus).toEqual([]);
    expect(calls.taps).toEqual([]);
  });

  it('r14-mt (E26): a second finger cancels the lift – no menu', async () => {
    const p = await mountPhone();
    await lift(p);
    await dispatch(() => {
      p.a.pan.onTouchesDown({ ...touch(200, AREA_Y + 60), numberOfTouches: 2 }, manager());
      p.a.hold.onTouchesDown({ ...touch(200, AREA_Y + 60), numberOfTouches: 2 }, manager());
      p.a.pan.onFinalize(ev(100, AREA_Y + 60), false);
      p.a.hold.onFinalize(ev(100, AREA_Y + 60), false);
    });
    await pass(20);
    expect(p.d.phase.value).toBe(PHASE_IDLE);
    expect(menus).toEqual([]);
  });

  it('requirement 2 (N215-2): resting 1.5 s at the right edge turns exactly one week; leaving and coming back turns the next', async () => {
    const p = await mountPhone();
    const mp = await lift(p);
    // out of the edge zones first (the countdown arms there), then into the right edge (the last 44 pt of the pager)
    await move(p, mp, 200, AREA_Y + 100);
    await frame();
    expect(p.d.phase.value).toBe(PHASE_DRAGGING);
    await move(p, mp, 380, AREA_Y + 100);
    // the next page answers each flip 120 ms later (render and activation), as the board does
    await rest(p, mp, 380, AREA_Y + 100, 1500, 120);
    // one week per visit of the edge
    expect(calls.flips).toEqual([1]);
    // while it rests on after the flip, the edge shows no new countdown
    expect(p.d.edgeProgress.value).toBe(0);
    // out of the zone and back: the next week
    await move(p, mp, 200, AREA_Y + 100);
    await frame();
    await frame();
    await move(p, mp, 380, AREA_Y + 100);
    await rest(p, mp, 380, AREA_Y + 100, 600, 120);
    expect(calls.flips).toEqual([1, 1]);
  });

  it('requirement 3: let go while the page flips – the drop waits for the next page and lands at the finger there, without fading', async () => {
    const p = await mountPhone();
    const mp = await lift(p);
    await move(p, mp, 200, AREA_Y + 100);
    await frame();
    await move(p, mp, 380, AREA_Y + 100);
    // rest until the edge asks for the next week; the next page has not answered yet
    await rest(p, mp, 380, AREA_Y + 100, 400, null);
    expect(calls.flips).toEqual([1]);
    await release(p, mp, 380, AREA_Y + 100);
    // nothing is dropped on the page the finger left, and the ghost does not fade where it is
    expect({ drops: calls.drops, scale: p.d.scale.value }).toEqual({ drops: [], scale: expect.any(Number) });
    expect(p.d.scale.value).not.toBe(0.96);
    // the next page reports itself active: the drop is resolved there a frame later, at the finger (content y 100: column c2,
    // above its cards)
    await activateNext(p);
    await pass(16);
    expect(calls.drops).toEqual([{ itemId: 'a', week: NEXT, columnId: 'c2', slotId: '', index: 0 }]);
    // R14-GF3-B2: the activation's own onDataCommitted came before the drop's commit rendered – the gap in c2 stays open for the
    // landing (no rest spec, no rebase), so the neighbours do not jump before the card stands in the new layout
    expect(p.drag.reflow.value.dstSection).toBe(1);
    expect(p.drag.reflowSnap.value).not.toBe(REFLOW_REBASE);
    // the ghost lands in the gap at full size; the drag is over
    expect(p.d.scale.value).toBe(1);
    expect(p.d.phase.value).toBe(PHASE_IDLE);
    // the commit renders: the page's effect reports it, the spec rests and the views rebase on the new layout
    await dispatch(() => p.drag.onDataCommitted());
    await pass(1);
    expect({ dst: p.drag.reflow.value.dstSection, snap: p.drag.reflowSnap.value }).toEqual({ dst: -1, snap: REFLOW_REBASE });
  });

  it('requirement 3: the next page answers before the release – the drop lands at the finger as always', async () => {
    const p = await mountPhone();
    const mp = await lift(p);
    await move(p, mp, 200, AREA_Y + 100);
    await frame();
    await move(p, mp, 380, AREA_Y + 100);
    await rest(p, mp, 380, AREA_Y + 100, 600, 60);
    expect(calls.flips).toEqual([1]);
    await release(p, mp, 380, AREA_Y + 100);
    expect(calls.drops).toEqual([{ itemId: 'a', week: NEXT, columnId: 'c2', slotId: '', index: 0 }]);
    expect(p.d.phase.value).toBe(PHASE_IDLE);
  });
});

// --- the board's frame callbacks (requirements 4 and 6) ------------------------------------------------------------------------
const column = (i: number, name = `Spalte ${i + 1}`): Column => ({ id: `col-${i + 1}`, name, colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });

describe('the board’s frame callbacks keep their identity across renders (r14-gf3, requirements 4 and 6)', () => {
  const IPAD = { width: 1024, height: 768, scale: 2, fontScale: 1 };
  beforeAll(() => {
    Dimensions.set({ window: IPAD, screen: IPAD });
  });
  afterAll(() => {
    Dimensions.set({ window: original, screen: original });
  });

  it('a new card and a renamed column re-render board and heads; no frame callback is registered anew', async () => {
    const week = useAppStore.getState().currentWeek;
    const items: Record<string, Item> = {
      'it-1': { id: 'it-1', title: 'Erste Aufgabe', columnId: 'col-1', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
    };
    useAppStore.setState({
      columns: [column(0), column(1), column(2)],
      items,
      selectedItemId: undefined,
      settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', hiddenColumnIds: [] },
    });
    frameSlots.length = 0;
    await render(
      <DragProvider>
        <Board inspectorWidth={0} />
      </DragProvider>,
    );
    await act(async () => {});
    // the board's edge band and one per column head
    expect(frameSlots.length).toBeGreaterThanOrEqual(4);
    const before = { ...frameCount };
    await act(async () => {
      useAppStore.setState((s) => ({ items: { ...s.items, 'it-2': { id: 'it-2', title: 'Zweite Aufgabe', columnId: 'col-2', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 } } }));
    });
    await act(async () => {
      useAppStore.setState((s) => ({ columns: s.columns.map((c, i) => (i === 0 ? { ...c, name: 'Umbenannt' } : c)) }));
    });
    await act(async () => {
      useAppStore.setState((s) => ({ items: { ...s.items, 'it-3': { id: 'it-3', title: 'Dritte Aufgabe', columnId: 'col-3', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 } } }));
    });
    // frame callbacks registered anew by a render (Reanimated unregisters the old function first)
    expect({ unregistered: frameCount.unregistered - before.unregistered, registered: frameCount.registered - before.registered }).toEqual({ unregistered: 0, registered: 0 });
  });
});
