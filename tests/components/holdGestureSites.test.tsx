// The shared hold gesture at each of its nine places (Paket r14-gf2, Auftrag runde14-1.0.1 Paket GF2 requirements 2 and 4: „ein
// Test je Stelle für die neue Halte-Geste“; Robin N214: „dann freest es. Dann kann ich nicht mehr Drag and Drop machen“). The iOS
// app's views as nativeViews.test.tsx renders them – Wochenboard (iPad and iPhone), Kalender and Pinnwand with the test profile
// „voll“ – and every element that lifts after a hold is checked where its view builds it: natively it is the shared hold gesture
// (a LongPress with the hold time of its place and the place's pan with manual activation), the pan carries all of the place's
// callbacks, the hold lifts with the place's own onStart and a release without a move ends it with the place's onEnd and
// onFinalize; no pan of these views lifts by Gesture Handler's activateAfterLongPress any more. The gesture's rules themselves:
// holdGesture.test.tsx.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { type ReactElement, useEffect } from 'react';
import { Dimensions } from 'react-native';
import { type ComposedGesture, Gesture, GestureHandlerRootView, type PanGesture } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import BoardRoute from '@/app/(tabs)/index';
import CalendarRoute from '@/app/(tabs)/calendar';
import PinboardRoute from '@/app/(tabs)/pinnwand';
import type { ViewKey } from '@/core/domain/types';
import { GESTURE } from '@/core/physics/springs';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { CREATE_HOLD_MS } from '@/ui/calendar/useCalendarDrag';
import { useCanvasUi } from '@/ui/canvas/canvasUi';
import { type DragShared, DragProvider, PHASE_LIFTED, useDragShared } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

type Fn = (...a: unknown[]) => unknown;
/** One element built through liftAfterHold: its place, hold time, gesture, the pan's callbacks then, and what the place ran. */
interface Built {
  site: string;
  ms: number;
  gesture: PanGesture | ComposedGesture;
  had: string[];
  ran: string[];
}
const mockBuilt: Built[] = [];
// every place's call of liftAfterHold, its pan's start, end and finalize recorded (the wrappers keep the worklet marks, so the
// gesture's development check takes them as the place's own worklets)
jest.mock('@/ui/drag/holdGesture', () => {
  const actual = jest.requireActual<typeof import('@/ui/drag/holdGesture')>('@/ui/drag/holdGesture');
  const marks = ['__workletHash', '__closure', '__initData', '__stackDetails', '__pluginVersion'];
  return {
    ...actual,
    liftAfterHold: (pan: PanGesture, ms: number, site: string) => {
      const handlers = pan.handlers as unknown as Record<string, Fn | undefined>;
      const entry: Built = { site, ms, gesture: pan, had: Object.keys(handlers).filter((k) => typeof handlers[k] === 'function'), ran: [] };
      for (const [name, key] of [
        ['start', 'onStart'],
        ['end', 'onEnd'],
        ['finalize', 'onFinalize'],
      ] as const) {
        const own = handlers[key];
        if (!own) continue;
        const wrapped: Fn = (...a) => {
          entry.ran.push(name);
          return own(...a);
        };
        for (const m of marks) if (m in own) (wrapped as unknown as Record<string, unknown>)[m] = (own as unknown as Record<string, unknown>)[m];
        handlers[key] = wrapped;
      }
      entry.gesture = actual.liftAfterHold(pan, ms, site);
      mockBuilt.push(entry);
      return entry.gesture;
    },
  };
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

/** Every pan the views build (Gesture.Pan recorded for the run). */
const pans: PanGesture[] = [];
const panOf = Gesture.Pan;
const shared: { d?: DragShared } = {};
function Probe() {
  const d = useDragShared();
  useEffect(() => {
    shared.d = d;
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

type H = Record<string, ((...a: unknown[]) => void) | undefined>;
const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x: 12, y: 12, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number, count = 1) => {
  const t = { id: 0, x: 12, y: 12, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: count, handlerTag: 1, state: 2, pointerType: 0 };
};
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });

/** The latest element of `site` built natively: its hold and pan. */
function latest(site: string): { entry: Built; hold: H; pan: H; holdCfg: Record<string, unknown>; panCfg: Record<string, unknown> } {
  const entry = [...mockBuilt].reverse().find((b) => b.site === site);
  if (!entry) throw new Error(`no ${site} built`);
  const parts = (entry.gesture as ComposedGesture).toGestureArray();
  expect(parts.map((p) => p.handlerName)).toEqual(['LongPressGestureHandler', 'PanGestureHandler']);
  const [hold, pan] = parts;
  return { entry, hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H, holdCfg: hold.config as Record<string, unknown>, panCfg: pan.config as Record<string, unknown> };
}

/** Holds the element until the hold lifts it, then lets go without a move (the pan never activated: it fails at the release). */
async function holdAndRelease(g: { hold: H; pan: H }, x: number, y: number): Promise<{ afterStart: number }> {
  let afterStart = -1;
  await act(async () => {
    g.pan.onTouchesDown?.(touch(x, y), manager());
    g.hold.onTouchesDown?.(touch(x, y), manager());
    g.pan.onBegin?.(ev(x, y));
    g.hold.onStart?.(ev(x, y));
    afterStart = shared.d?.phase.value ?? -1;
    await Promise.resolve();
  });
  await act(async () => {
    g.pan.onTouchesUp?.({ ...touch(x, y), numberOfTouches: 0 }, manager());
    g.hold.onTouchesUp?.({ ...touch(x, y), numberOfTouches: 0 }, manager());
    g.pan.onFinalize?.(ev(x, y), false);
    g.hold.onFinalize?.(ev(x, y), true);
    await Promise.resolve();
  });
  await settle(10);
  return { afterStart };
}

const original = Dimensions.get('window');
beforeAll(async () => {
  (Gesture as unknown as { Pan: () => PanGesture }).Pan = () => {
    const p = panOf();
    pans.push(p);
    return p;
  };
  setRepositoryForTests(createRepository(createDb('hold-sites')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed({ profile: 'voll' });
  });
});
afterAll(() => {
  (Gesture as unknown as { Pan: () => PanGesture }).Pan = panOf;
  Dimensions.set({ window: original, screen: original });
});

/**
 * The nine places: the view that builds them, the hold time, whether the place's lift shows in the drag context (the board, the
 * phone and the calendar share it; the others keep their own state).
 */
const SITES: { site: string; view: string; ms: number; phase: boolean }[] = [
  { site: 'board', view: 'Wochenboard (iPad)', ms: 250, phase: true },
  { site: 'column-head', view: 'Wochenboard (iPad)', ms: GESTURE.holdMs, phase: false },
  { site: 'phone', view: 'Wochenboard (iPhone)', ms: 250, phase: false },
  { site: 'calendar-block', view: 'Kalender (iPad)', ms: 250, phase: true },
  { site: 'calendar-create', view: 'Kalender (iPad)', ms: CREATE_HOLD_MS, phase: false },
  { site: 'range-edge', view: 'Kalender (iPad)', ms: 200, phase: false },
  { site: 'range-band', view: 'Kalender (iPad)', ms: 200, phase: false },
  { site: 'pinboard-card', view: 'Pinnwand (iPad)', ms: GESTURE.holdMs, phase: false },
  { site: 'pinboard-ring', view: 'Pinnwand (iPad)', ms: GESTURE.holdMs, phase: false },
];
/**
 * r14-gf3: the places that lift an element (a card, a calendar block, a pinboard card and its band ring) – their release in place
 * chose it until E1 (R14-GF3-B1: the pinboard too, the phone opened the card's route). The phone's lift needs measured views:
 * liftReleaseWeekEdge.test.tsx drives it.
 */
const ELEMENTS = ['board', 'calendar-block', 'pinboard-card', 'pinboard-ring'];
/** What a tap would have chosen: the board's or calendar's element, the pinboard's cards. */
function chosen(): { item: string | undefined; cards: readonly string[] } {
  return { item: useAppStore.getState().selectedItemId, cards: useCanvasUi.getState().selected };
}
/** How often the routes were changed so far (the phone opens an element's details as a route). */
function routerCalls(): number {
  const { router } = jest.requireMock<{ router: Record<string, { mock?: { calls: unknown[] } }> }>('expo-router');
  return Object.values(router).reduce((n, f) => n + (f.mock?.calls.length ?? 0), 0);
}
const VIEWS: Record<string, { make: () => ReactElement; key: ViewKey; path: string; device: Device }> = {
  'Wochenboard (iPad)': { make: () => <BoardRoute />, key: 'board', path: '/', device: IPAD },
  'Wochenboard (iPhone)': { make: () => <BoardRoute />, key: 'board', path: '/', device: IPHONE },
  'Kalender (iPad)': { make: () => <CalendarRoute />, key: 'calendar', path: '/calendar', device: IPAD },
  'Pinnwand (iPad)': { make: () => <PinboardRoute />, key: 'canvas', path: '/pinnwand', device: IPAD },
};

describe('the shared hold gesture at each of its nine places (r14-gf2, iOS app)', () => {
  for (const [name, v] of Object.entries(VIEWS)) {
    const here = SITES.filter((s) => s.view === name);
    it(`${name}: ${here.map((s) => s.site).join(', ')} lift with the shared hold gesture; no pan lifts by activateAfterLongPress`, async () => {
      mockBuilt.length = 0;
      pans.length = 0;
      jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
      await show(v.make, v.key, v.path, v.device);
      for (const s of here) {
        const g = latest(s.site);
        // the hold time of the place, the place's pan with manual activation and all its callbacks
        expect([s.site, g.holdCfg.minDurationMs]).toEqual([s.site, s.ms]);
        expect(g.panCfg.manualActivation).toBe(true);
        expect(g.panCfg.activateAfterLongPress).toBeUndefined();
        expect(g.entry.had).toEqual(expect.arrayContaining(['onStart', 'onFinalize']));
        // the hold rests with its pan: a column head moves only in the edit mode (the board shows outside it)
        expect([s.site, g.holdCfg.enabled]).toEqual([s.site, s.site === 'column-head' ? false : undefined]);
        // the hold lifts with the place's own start; the release without a move ends it with the place's end and finalize
        g.entry.ran.length = 0;
        await act(async () => {
          useAppStore.setState({ selectedItemId: undefined });
          useCanvasUi.getState().select([]);
        });
        const routed = routerCalls();
        const { afterStart } = await holdAndRelease(g, 300, 300);
        expect([s.site, g.entry.ran[0]]).toEqual([s.site, 'start']);
        expect([s.site, g.entry.ran.includes('finalize')]).toEqual([s.site, true]);
        if (g.entry.had.includes('onEnd')) expect([s.site, g.entry.ran.filter((r) => r === 'end').length]).toEqual([s.site, 1]);
        if (s.phase) expect([s.site, afterStart]).toEqual([s.site, PHASE_LIFTED]);
        // r14-gf3 (E1, Robin N215-3): an element lifted by the hold and let go in place is a cancel – nothing is chosen, no details
        // open (before: the long tap of rule D4 chose it on the board, the phone, in the calendar and on the pinboard)
        if (ELEMENTS.includes(s.site)) expect([s.site, chosen(), routerCalls()]).toEqual([s.site, { item: undefined, cards: [] }, routed]);
      }
      // no pan of the view lifts by Gesture Handler's activateAfterLongPress (N214-3)
      expect(pans.length).toBeGreaterThan(0);
      expect(pans.filter((p) => p.config.activateAfterLongPress !== undefined)).toHaveLength(0);
      await screen.unmount();
      await settle(5);
      jest.clearAllTimers();
      jest.useRealTimers();
    });
  }
});
