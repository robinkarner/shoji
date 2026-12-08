// The calendar's lift net and no rebuild of a pressed element (r14-gf3, collected round of Los 1.0.1: R14-GF2-B3 and R14-GF2-B4 of
// Paket r14-gf2; Auftrag runde14-1.0.1 Paket GF2 requirements 1, 4 and 6; Robin N214: „dann freest es. Dann kann ich nicht mehr
// Drag and Drop machen“). The iOS app's views as holdGestureSites.test.tsx renders them, with the test profile „voll“.
// - R14-GF2-B3: the calendar's drag controller (useCalendarDrag → src/ui/drag/liftNet.ts useLiftNet) ends a lift that gets no end,
//   like the board's and the phone's (liftWithoutEnd.test.tsx): once the block's pan reports its pointers cancelled (iOS resets the
//   failed recognizer at the release) the lift ends after LIFT_NET.goneGraceMs, frees the ghost and dragBusy, and another block
//   lifts (the gesture's own net hears that cancel as well – the case holds the contract, whichever net ends it); a press on
//   another block right after the leave ends the stale lift at once and lifts its own block – that is the controller's alone
//   (staleOnPress; counter-check in the Nachweis: without the controller's cancel sign the press is refused).
// - R14-GF2-B4: holdToDrag (src/ui/drag/holdGesture.ts) keeps a press's state in mutables made per build. Were the pressed
//   element's gesture rebuilt during the press, Gesture Handler would put the new callbacks in mid-gesture, they would start from
//   state 0, the pan would never take over and the drop would be lost. So at the four places that lift an element the lifted
//   element's gesture stays the mounted one from the lift through the first move.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { type ReactElement, useEffect } from 'react';
import { Dimensions } from 'react-native';
import { type ComposedGesture, GestureHandlerRootView, type PanGesture } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import BoardRoute from '@/app/(tabs)/index';
import CalendarRoute from '@/app/(tabs)/calendar';
import PinboardRoute from '@/app/(tabs)/pinnwand';
import type { ViewKey } from '@/core/domain/types';
import { LIFT_NET } from '@/core/physics/liftNet';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { type DragShared, DragProvider, PHASE_DRAGGING, PHASE_IDLE, PHASE_LIFTED, useDragJs, useDragShared } from '@/ui/drag/DragContext';
import { isDragBusyJs } from '@/ui/drag/dragBusy';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

/** One element built through liftAfterHold: its place, its gesture and the build's number. */
interface Built {
  site: string;
  gesture: ComposedGesture;
  n: number;
}
const mockBuilt: Built[] = [];
let mockN = 0;
jest.mock('@/ui/drag/holdGesture', () => {
  const actual = jest.requireActual<typeof import('@/ui/drag/holdGesture')>('@/ui/drag/holdGesture');
  return {
    ...actual,
    liftAfterHold: (pan: PanGesture, ms: number, site: string) => {
      const g = actual.liftAfterHold(pan, ms, site);
      mockBuilt.push({ site, gesture: g as ComposedGesture, n: ++mockN });
      return g;
    },
  };
});
// every mounted GestureDetector's gesture of its latest render: a rebuilt element's detector holds the new gesture
const mockDetectors = new Map<number, unknown>();
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual<Record<string, unknown>>('react-native-gesture-handler');
  const React = jest.requireActual<typeof import('react')>('react');
  let next = 0;
  const Detector = (props: { gesture: unknown }) => {
    const [id] = React.useState(() => ++next);
    mockDetectors.set(id, props.gesture);
    React.useEffect(
      () => () => {
        mockDetectors.delete(id);
      },
      [id],
    );
    return React.createElement(actual.GestureDetector as never, props as never);
  };
  return { ...actual, GestureDetector: Detector };
});
let mockPath = '/';
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => mockPath,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]),
    useIsFocused: () => true,
    useNavigation: () => ({ addListener: () => () => undefined, setOptions: () => undefined }),
    Stack,
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('@/ui/app/viewScene', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/ui/app/viewScene');
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { ...actual, useViewSceneActive: () => true, ViewActiveContext: createContext(true), switchView: () => undefined, goToItem: () => undefined };
});

const shared: { d?: DragShared; ghost?: string } = {};
function Probe() {
  const d = useDragShared();
  const { ghostItemId } = useDragJs();
  useEffect(() => {
    shared.d = d;
    shared.ghost = ghostItemId;
  });
  return null;
}

type Device = { width: number; height: number };
const IPAD: Device = { width: 1180, height: 820 };
const IPHONE: Device = { width: 390, height: 844 };
const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
type Inst = { props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;

/** Effects, store loads and timers of a few frames (fake timers: the nets' timers of a lift must not outlive the test). */
async function settle(ms = 30): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    jest.advanceTimersByTime(1);
    await Promise.resolve();
  });
}

/** Renders a route as the app does natively, laid out at the device's size, and leaves it mounted. */
async function show(make: () => ReactElement, view: ViewKey, path: string, d: Device): Promise<void> {
  Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
  mockPath = path;
  const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: INSETS };
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={metrics}>
        <DragProvider>
          <Probe />
          <ThemeProvider>
            <ViewKeyContext.Provider value={view}>{make()}</ViewKeyContext.Provider>
          </ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await settle();
  for (let round = 0; round < 3; round++) {
    const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
    await act(async () => {
      for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: d.width, height: d.height - INSETS.top - INSETS.bottom } } });
    });
    await settle();
  }
}

async function leave(): Promise<void> {
  await screen.unmount();
  await settle(5);
  jest.clearAllTimers();
  jest.useRealTimers();
}

type H = Record<string, ((...a: unknown[]) => void) | undefined>;
const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x: 12, y: 12, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number, count = 1) => {
  const t = { id: 0, x: 12, y: 12, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: count, handlerTag: 1, state: 2, pointerType: 0 };
};
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });

/** All gestures of mounted GestureDetectors (the composed ones and their parts). */
function mountedGestures(): Set<unknown> {
  const out = new Set<unknown>();
  for (const gesture of mockDetectors.values()) {
    if (!gesture) continue;
    const g = gesture as { toGestureArray?: () => unknown[] };
    out.add(g);
    if (typeof g.toGestureArray === 'function') for (const p of g.toGestureArray()) out.add(p);
  }
  return out;
}
/** Is the element's gesture (or a composed gesture holding its hold) the mounted one? */
function stillMounted(g: ComposedGesture): boolean {
  const m = mountedGestures();
  return m.has(g) || m.has(g.toGestureArray()[0]);
}
/** The mounted elements of `site` (at most `n`), each with its hold's and its pan's callbacks. */
function mountedOf(site: string, n: number): { g: ComposedGesture; hold: H; pan: H }[] {
  const m = mountedGestures();
  return mockBuilt
    .filter((b) => b.site === site && (m.has(b.gesture) || m.has(b.gesture.toGestureArray()[0])))
    .slice(0, n)
    .map((b) => {
      const [hold, pan] = b.gesture.toGestureArray();
      return { g: b.gesture, hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
    });
}
/** The first finger on an element until the hold lifts it; returns the pan's manager (fail = refused). */
async function lift(el: { hold: H; pan: H }, x: number, y: number): Promise<ReturnType<typeof manager>> {
  const mp = manager();
  await act(async () => {
    el.pan.onTouchesDown?.(touch(x, y), mp);
    el.hold.onTouchesDown?.(touch(x, y), manager());
    el.pan.onBegin?.(ev(x, y));
    el.hold.onStart?.(ev(x, y));
    await Promise.resolve();
  });
  return mp;
}
/** The finger leaves without an end: only the pan reports its pointers cancelled (as in liftWithoutEnd.test.tsx). */
async function cancelledPointers(el: { pan: H }, x: number, y: number): Promise<void> {
  await act(async () => {
    el.pan.onTouchesCancelled?.(touch(x, y), manager());
    await Promise.resolve();
  });
}

const original = Dimensions.get('window');
beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('lift-net-sites')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed({ profile: 'voll' });
  });
});
afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('the calendar’s controller net ends a lift without an end (R14-GF2-B3, iOS app, iPad)', () => {
  it('the pan’s pointers cancelled at the release: after the grace the lift ends, frees ghost and dragBusy, and another block lifts', async () => {
    mockBuilt.length = 0;
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    await show(() => <CalendarRoute />, 'calendar', '/calendar', IPAD);
    const [a, b] = mountedOf('calendar-block', 2);
    expect(b).toBeDefined();
    await lift(a, 300, 300);
    const d = shared.d!;
    const liftedId = d.activeId.value;
    expect(d.phase.value).toBe(PHASE_LIFTED);
    expect(liftedId).not.toBe('');
    expect(shared.ghost).toBe(liftedId);
    expect(isDragBusyJs()).toBe(true);
    await cancelledPointers(a, 300, 300);
    await settle(LIFT_NET.goneGraceMs - 50);
    expect(d.phase.value).toBe(PHASE_LIFTED);
    // the grace ends, the block glides home (its landing spring), then everything is free
    await settle(100);
    await settle(1500);
    expect(d.phase.value).toBe(PHASE_IDLE);
    expect(d.activeId.value).toBe('');
    expect(shared.ghost).toBeUndefined();
    expect(isDragBusyJs()).toBe(false);
    const mb = await lift(b, 500, 300);
    expect(mb.fail).not.toHaveBeenCalled();
    expect(d.phase.value).toBe(PHASE_LIFTED);
    expect(d.activeId.value).not.toBe('');
    expect(d.activeId.value).not.toBe(liftedId);
    await leave();
  });

  it('a press right after the leave ends the stale lift at once and lifts its own block', async () => {
    mockBuilt.length = 0;
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    await show(() => <CalendarRoute />, 'calendar', '/calendar', IPAD);
    const [a, b] = mountedOf('calendar-block', 2);
    await lift(a, 300, 300);
    const d = shared.d!;
    const stale = d.activeId.value;
    await cancelledPointers(a, 300, 300);
    const mb = await lift(b, 500, 300);
    expect(mb.fail).not.toHaveBeenCalled();
    expect(d.phase.value).toBe(PHASE_LIFTED);
    expect(d.activeId.value).not.toBe(stale);
    expect(shared.ghost).toBe(d.activeId.value);
    await leave();
  });
});

/** The four places that lift an element, the view that builds them, whether their lift shows in the drag context. */
const PLACES: { site: string; make: () => ReactElement; key: ViewKey; path: string; device: Device; phase: boolean }[] = [
  { site: 'board', make: () => <BoardRoute />, key: 'board', path: '/', device: IPAD, phase: true },
  { site: 'phone', make: () => <BoardRoute />, key: 'board', path: '/', device: IPHONE, phase: true },
  { site: 'calendar-block', make: () => <CalendarRoute />, key: 'calendar', path: '/calendar', device: IPAD, phase: true },
  { site: 'pinboard-card', make: () => <PinboardRoute />, key: 'canvas', path: '/pinnwand', device: IPAD, phase: false },
];

describe('a pressed element’s gesture is not rebuilt during its press (R14-GF2-B4, iOS app)', () => {
  for (const p of PLACES) {
    it(`${p.site}: the lifted element keeps its mounted gesture through the lift and the first move, its pan takes over`, async () => {
      mockBuilt.length = 0;
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
      await show(p.make, p.key, p.path, p.device);
      const els = mountedOf(p.site, 3);
      expect(els.length).toBeGreaterThan(0);
      for (const el of els) {
        const mp = await lift(el, 300, 300);
        await settle(50);
        if (p.phase) expect([p.site, shared.d?.phase.value]).toEqual([p.site, PHASE_LIFTED]);
        expect([p.site, 'after the lift', stillMounted(el.g)]).toEqual([p.site, 'after the lift', true]);
        await act(async () => {
          el.pan.onTouchesMove?.(touch(303, 304), mp);
          el.pan.onStart?.(ev(303, 304));
          el.pan.onUpdate?.(ev(330, 340));
          await Promise.resolve();
        });
        await settle(50);
        expect([p.site, mp.activate.mock.calls.length]).toEqual([p.site, 1]);
        if (p.phase) expect([p.site, shared.d?.phase.value]).toEqual([p.site, PHASE_DRAGGING]);
        expect([p.site, 'after the first move', stillMounted(el.g)]).toEqual([p.site, 'after the first move', true]);
        // the release ends the drag; the next element starts from rest
        await act(async () => {
          el.pan.onTouchesUp?.({ ...touch(330, 340), numberOfTouches: 0 }, mp);
          el.hold.onTouchesUp?.({ ...touch(330, 340), numberOfTouches: 0 }, manager());
          el.pan.onEnd?.(ev(330, 340), false);
          el.pan.onFinalize?.(ev(330, 340), false);
          el.hold.onFinalize?.(ev(330, 340), false);
          await Promise.resolve();
        });
        await settle(1500);
      }
      await leave();
    });
  }
});
