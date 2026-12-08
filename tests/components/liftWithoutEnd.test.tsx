// A lift without an end no longer locks dragging (Paket r14-gf2, Auftrag runde14-1.0.1 Paket GF2 requirements 1, 4 and 6; Robin
// N214: „dann freest es. Dann kann ich nicht mehr Drag and Drop machen“). Natively Gesture Handler 2.32 could lift a card and
// never send its end (diagnosis .werkstatt/r16/diagnose/ziehen-touch, probe ZiehenProbe): the phase stayed „lifted“ and every
// other card was refused. The phone's drag controller is driven here as Gesture Handler calls it natively (jest-expo renders as
// iOS): the card's gesture is the shared hold gesture (holdGesture.ts) – the hold lifts, and then no end comes for the card. The
// nets (the controller's src/ui/drag/liftNet.ts and the gesture's own) end such a lift whatever started it, free the ghost and
// dragBusy, and leave a real drag alone.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { useEffect } from 'react';
import { type ComposedGesture, Gesture } from 'react-native-gesture-handler';
import { useAnimatedRef, useSharedValue } from 'react-native-reanimated';

import { LIFT_NET } from '@/core/physics/liftNet';
import { type DragShared, DragProvider, PHASE_DRAGGING, PHASE_IDLE, PHASE_LIFTED, useDragJs, useDragShared } from '@/ui/drag/DragContext';
import { isDragBusyJs } from '@/ui/drag/dragBusy';
import { useMobileDrag } from '@/ui/mobile/useMobileDrag';
import { useItemMenu } from '@/ui/state/itemUi';

const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
// the mocked makeMutable leaves `tuning.value` undefined: the tuned values as constants
jest.mock('@/dev/tuning', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/dev/tuning'),
  tunedHysteresis: () => 8,
  tunedDeadzone: () => 4,
  tunedReflowSpring: (velocity = 0) => ({ stiffness: 400, damping: 40, mass: 1, velocity, energyThreshold: 0.001 }),
  useTunedHoldMs: () => 250,
}));

const WEEK = '2026-W47';
const GEOM = { week: WEEK, columnIds: ['c1'], tops: [0], heights: [300], count: 1, listOffset: 40, cardYs: [[0, 52]], cardHs: [[44, 44]], cardCounts: [2] };

type H = Record<string, (...a: unknown[]) => void>;
/** A card's native gesture: the hold (LongPress) and the pan of the shared hold gesture. */
interface Card {
  hold: H;
  pan: H;
}
/** What the harness rendered: the drag context, the ghost and the two cards' gestures. */
const api: { current?: { d: DragShared; ghost: () => string | undefined; a: Card; b: Card } } = {};

function parts(g: unknown): Card {
  const [hold, pan] = (g as ComposedGesture).toGestureArray();
  expect(hold.handlerName).toBe('LongPressGestureHandler');
  expect(pan.handlerName).toBe('PanGestureHandler');
  expect(pan.config.activateAfterLongPress).toBeUndefined();
  return { hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
}

function Harness() {
  const pagerRef = useAnimatedRef();
  const drag = useMobileDrag({ pagerRef: pagerRef as never, onDrop: () => 'noop', onFlip: () => undefined, onLift: () => undefined, onRelease: () => undefined, onTap: () => undefined });
  const d = useDragShared();
  const js = useDragJs();
  const refA = useAnimatedRef();
  const refB = useAnimatedRef();
  const pa = useSharedValue(0);
  const pb = useSharedValue(0);
  const native = Gesture.Native();
  drag.publishGeometry(GEOM as never);
  const a = parts(drag.makeCardGesture('a', WEEK, 'c1', 0, 0, refA as never, native, pa));
  const b = parts(drag.makeCardGesture('b', WEEK, 'c1', 0, 1, refB as never, native, pb));
  const ghost = js.ghostItemId;
  useEffect(() => {
    api.current = { d, ghost: () => ghost, a, b };
  });
  return null;
}

const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x: 10, y: 10, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number) => {
  const t = { id: 0, x: 10, y: 10, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: 1, handlerTag: 1, state: 2, pointerType: 0 };
};
const lifted = (x: number, y: number) => ({ ...touch(x, y), numberOfTouches: 0 });
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });

/** Run gesture callbacks as one native dispatch; the microtasks (scheduleOnRN) settle after it. */
const dispatch = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};
/** Time passes: the nets' JS timers fire, their looks run (scheduleOnUI is a 0-ms timer in the worklets mock). */
const pass = async (ms: number) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    jest.advanceTimersByTime(1);
    await Promise.resolve();
  });
};

async function mount(): Promise<NonNullable<typeof api.current>> {
  await render(
    <DragProvider>
      <Harness />
    </DragProvider>,
  );
  if (!api.current) throw new Error('harness not rendered');
  return api.current;
}

/** The first finger on a card: both recognizers get it, the pan begins; returns the pan's manager (fail = refused). */
function down(card: Card, x: number, y: number): ReturnType<typeof manager> {
  const mp = manager();
  card.pan.onTouchesDown(touch(x, y), mp);
  card.hold.onTouchesDown(touch(x, y), manager());
  card.pan.onBegin(ev(x, y));
  return mp;
}

/** Card a is held until the hold lifts it – and then nothing comes for a (whatever the cause). */
async function liftWithoutEnd(): Promise<NonNullable<typeof api.current>> {
  const r = await mount();
  await dispatch(() => {
    down(r.a, 100, 200);
    r.a.hold.onStart(ev(100, 200));
  });
  expect(r.d.phase.value).toBe(PHASE_LIFTED);
  expect(r.d.activeId.value).toBe('a');
  expect(api.current?.ghost()).toBe('a');
  expect(isDragBusyJs()).toBe(true);
  return r;
}

/** Card b is pressed and held until its lift; returns its pan's manager (fail = refused). */
async function pressB(b: Card): Promise<ReturnType<typeof manager>> {
  let mb = manager();
  await dispatch(() => {
    mb = down(b, 100, 260);
    b.hold.onStart(ev(100, 260));
  });
  return mb;
}

/** r14-mt (E26): the item menu's requests – an end by a net is no release and opens none. */
const menus: unknown[] = [];
useItemMenu.subscribe((s, prev) => {
  if (s.request && s.request !== prev.request) menus.push(s.request);
});

/** The ghost and dragBusy are free again (requirement 6); r14-mt: no menu opened. */
function expectFree(d: DragShared): void {
  expect(d.phase.value).toBe(PHASE_IDLE);
  expect(d.activeId.value).toBe('');
  expect(api.current?.ghost()).toBeUndefined();
  expect(isDragBusyJs()).toBe(false);
  expect(menus).toEqual([]);
}

describe('a lift without an end no longer locks dragging (r14-gf2, phone controller)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  });
  afterEach(() => {
    jest.useRealTimers();
    api.current = undefined;
    menus.length = 0;
    useItemMenu.getState().hide();
  });

  it('onStart without an end: once iOS cancels the failed recognizer at the release, the lift ends after the grace, frees ghost and dragBusy, and another card lifts', async () => {
    const { a, b, d } = await liftWithoutEnd();
    // the finger is lifted: iOS resets the failed recognizer, Gesture Handler cancels the pointers it still holds
    await dispatch(() => a.pan.onTouchesCancelled(touch(100, 200), manager()));
    await pass(LIFT_NET.goneGraceMs - 50);
    expect(d.phase.value).toBe(PHASE_LIFTED);
    await pass(100);
    expectFree(d);
    const mb = await pressB(b);
    expect(mb.fail).not.toHaveBeenCalled();
    expect(d.phase.value).toBe(PHASE_LIFTED);
    expect(d.activeId.value).toBe('b');
  });

  it('onStart without an end: a press right after the finger left ends the stale lift at once and lifts its own card', async () => {
    const { a, b, d } = await liftWithoutEnd();
    await dispatch(() => a.pan.onTouchesCancelled(touch(100, 200), manager()));
    const mb = await pressB(b);
    expect(mb.fail).not.toHaveBeenCalled();
    expect(d.activeId.value).toBe('b');
    expect(d.phase.value).toBe(PHASE_LIFTED);
  });

  it('the hold reports the release and the pan nothing: the gesture’s own net ends the lift after the grace', async () => {
    const { a, d } = await liftWithoutEnd();
    // only the hold hears the finger leave (its end is lost); the pan stays silent
    await dispatch(() => a.hold.onTouchesUp(lifted(100, 200), manager()));
    await pass(LIFT_NET.goneGraceMs - 50);
    expect(d.phase.value).toBe(PHASE_LIFTED);
    await pass(100);
    expectFree(d);
  });

  it('onStart without any later event: a lift that never moved ends after the silence', async () => {
    const { b, d } = await liftWithoutEnd();
    // without a sign that the finger left, a press on another card is refused as during any drag (it may be a second finger)
    const refused = await pressB(b);
    expect(refused.fail).toHaveBeenCalled();
    await pass(LIFT_NET.silentMs - 100);
    expect(d.phase.value).toBe(PHASE_LIFTED);
    await pass(200);
    expectFree(d);
  });

  it('a held lift that gets events is never cancelled by the silence; its finger is down, so another card stays refused', async () => {
    const { a, b, d } = await liftWithoutEnd();
    // the finger rests on the lifted card: its contact changes now and then, the position stays (no move, still lifted)
    for (let i = 0; i < 6; i++) {
      await dispatch(() => {
        a.pan.onTouchesMove(touch(100, 200), manager());
        a.hold.onTouchesMove(touch(100, 200), manager());
      });
      await pass(LIFT_NET.silentMs / 2);
    }
    expect(d.phase.value).toBe(PHASE_LIFTED);
    expect(d.activeId.value).toBe('a');
    const mb = await pressB(b);
    expect(mb.fail).toHaveBeenCalled();
    expect(d.activeId.value).toBe('a');
  });

  it('a normal drag ends as before; the grace that follows its release changes nothing', async () => {
    const { a, b, d } = await liftWithoutEnd();
    const mp = manager();
    await dispatch(() => {
      a.pan.onTouchesMove(touch(100, 230), mp);
      a.pan.onStart(ev(100, 230));
      a.pan.onUpdate(ev(100, 230));
    });
    expect(mp.activate).toHaveBeenCalledTimes(1);
    expect(d.phase.value).toBe(PHASE_DRAGGING);
    await dispatch(() => {
      a.pan.onTouchesUp(lifted(100, 230), mp);
      a.hold.onTouchesUp(lifted(100, 230), manager());
      a.pan.onEnd(ev(100, 230), true);
      a.pan.onFinalize(ev(100, 230), true);
      a.hold.onFinalize(ev(100, 230), true);
    });
    await pass(LIFT_NET.goneGraceMs + 100);
    expect(d.phase.value).toBe(PHASE_IDLE);
    // the next drag is free
    const mb = await pressB(b);
    expect(mb.fail).not.toHaveBeenCalled();
    expect(d.activeId.value).toBe('b');
  });
});
