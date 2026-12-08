// Holding opens the element's menu at the touch – the calendar (Paket r14-mt, Auftrag runde14-1.0.2-teil-c Paket MT requirements
// 1, 3, 4 and 7 (a); E26, E24; Robin N235 „wie man am iPad arbeitet normalerweise“). The calendar as the iPad app renders it
// (jest-expo renders as iOS, 820 × 1180 held upright: the tray is the drawer there): a block of today's all-day row and the
// drawer's chips are driven as Gesture Handler calls the shared hold gesture natively – the hold lifts, the finger lets go without
// a move. Then exactly one menu request comes, with the element's window rectangle (measure: one fixed rectangle here); in the
// drawer it stays open (or comes back), a move beyond HOLD_SLOP, a second finger and the end of the net ask for none, and a drag out
// of the drawer leaves it closed as after Teil B. The board's and the phone's cases: holdGesture.test.tsx,
// liftReleaseWeekEdge.test.tsx and liftWithoutEnd.test.tsx.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Dimensions } from 'react-native';
import { type ComposedGesture, GestureHandlerRootView } from 'react-native-gesture-handler';

import { isoWeekOf, todayLocal } from '@/core/domain/isoWeek';
import type { Column } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import { LIFT_NET } from '@/core/physics/liftNet';
import { Calendar } from '@/ui/calendar/Calendar';
import { calendarMemory } from '@/ui/calendar/createFlow';
import { type DragShared, DragProvider, PHASE_IDLE, PHASE_LIFTED, useDragShared } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';
import { type ItemMenuRequest, useItemMenu } from '@/ui/state/itemUi';
import { ThemeProvider } from '@/ui/theme/useTheme';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/calendar',
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('calendar') };
});
jest.mock('@/ui/common/keyboardInset', () => ({ useKeyboardInset: () => 0 }));
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});
// every element's drag gesture as the calendar built it last (its block or chip calls makeDragGesture with its id)
const mockBuilt = new Map<string, ComposedGesture>();
jest.mock('@/ui/calendar/useCalendarDrag', () => {
  const actual = jest.requireActual<typeof import('@/ui/calendar/useCalendarDrag')>('@/ui/calendar/useCalendarDrag');
  const { useMemo } = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useCalendarDrag: (opts: Parameters<typeof actual.useCalendarDrag>[0]) => {
      const c = actual.useCalendarDrag(opts);
      return useMemo(
        () => ({
          ...c,
          makeDragGesture: (...a: Parameters<typeof c.makeDragGesture>) => {
            const g = c.makeDragGesture(...a);
            mockBuilt.set(a[0], g as ComposedGesture);
            return g;
          },
        }),
        [c],
      );
    },
  };
});
// measure: one rectangle for every view (the element's place in the window); away from the finger, so no delete bar is hit there
const RECT = { x: 0, y: 0, width: 180, height: 40, pageX: 560, pageY: 1000 };
const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.measure = () => RECT;

const shared: { d?: DragShared } = {};
function Probe() {
  const d = useDragShared();
  useEffect(() => {
    shared.d = d;
  });
  return null;
}

type H = Record<string, (...a: unknown[]) => void>;
const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x: 12, y: 12, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number, count = 1) => {
  const t = { id: count - 1, x: 12, y: 12, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: count, handlerTag: 1, state: 2, pointerType: 0 };
};
const up = (x: number, y: number) => ({ ...touch(x, y), numberOfTouches: 0 });
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });

/** Gesture callbacks as one native dispatch, then timers and microtasks of a few frames (fake timers: the nets' timers). */
async function dispatch(run: () => void): Promise<void> {
  await act(async () => {
    run();
    await Promise.resolve();
  });
}
async function settle(ms = 30): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    jest.advanceTimersByTime(1);
    await Promise.resolve();
  });
}

/** The element's native gesture: the hold (LongPress) and the pan of the shared hold gesture. */
function gestureOf(id: string): { hold: H; pan: H } {
  const g = mockBuilt.get(id);
  if (!g) throw new Error(`no gesture built for ${id}`);
  const [hold, pan] = g.toGestureArray();
  expect([hold.handlerName, pan.handlerName]).toEqual(['LongPressGestureHandler', 'PanGestureHandler']);
  return { hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
}

/** The finger holds the element until the hold lifts it; returns the pan's manager. */
async function lift(id: string, x: number, y: number): Promise<{ g: { hold: H; pan: H }; mp: ReturnType<typeof manager> }> {
  const g = gestureOf(id);
  const mp = manager();
  await dispatch(() => {
    g.pan.onTouchesDown(touch(x, y), mp);
    g.hold.onTouchesDown(touch(x, y), manager());
    g.pan.onBegin(ev(x, y));
    g.hold.onStart(ev(x, y));
  });
  expect(shared.d?.phase.value).toBe(PHASE_LIFTED);
  expect(shared.d?.activeId.value).toBe(id);
  return { g, mp };
}

/** Let go without a move: the pan never activated – it fails at the release, the hold's end ends the lift (holdGesture). */
async function releaseStill(g: { hold: H; pan: H }, mp: ReturnType<typeof manager>, x: number, y: number): Promise<void> {
  await dispatch(() => {
    g.pan.onTouchesUp(up(x, y), mp);
    g.hold.onTouchesUp(up(x, y), manager());
    g.pan.onFinalize(ev(x, y), false);
    g.hold.onFinalize(ev(x, y), true);
  });
  await settle(400);
  await settle(1500);
}

/** r14-mt: the item menu's requests since the case began. */
const menus: ItemMenuRequest[] = [];
useItemMenu.subscribe((s, prev) => {
  if (s.request && s.request !== prev.request) menus.push(s.request);
});
const MENU_RECT = { x: RECT.pageX, y: RECT.pageY, width: RECT.width, height: RECT.height };

const column: Column = { id: 'col-1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };

describe('r14-mt: holding opens the element’s menu in the calendar (iOS app, iPad upright)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    Dimensions.set({ window: { width: 820, height: 1180, scale: 2, fontScale: 1 }, screen: { width: 820, height: 1180, scale: 2, fontScale: 1 } });
    calendarMemory.chosen = undefined;
    mockBuilt.clear();
    menus.length = 0;
    useItemMenu.getState().hide();
    const today = todayLocal(new Date());
    const week = isoWeekOf(today);
    const chips = ['Steuer machen', 'Reifen wechseln'].map((title, i) => ({ id: `tray-${i}`, title, columnId: 'col-1', week, sortKey: `a${i}`, createdAt: 1, updatedAt: 1 }));
    // a block of today's all-day row (the hour grid lays its blocks out only with a measured height, none in Jest)
    const block = { id: 'blk', title: 'Zahnarzt', columnId: 'col-1', week, date: today, sortKey: 'b0', createdAt: 1, updatedAt: 1 };
    useAppStore.setState({ columns: [column], items: Object.fromEntries([...chips, block].map((c) => [c.id, c])), timeRanges: [], selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, timeRangesEnabled: true } });
  });
  afterEach(async () => {
    await screen.unmount();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  async function show(): Promise<void> {
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <Probe />
          <ThemeProvider>
            <Calendar onSelect={() => undefined} startView="week" areaWidth={820} areaTargetWidth={820} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await settle();
  }
  async function openDrawer(): Promise<void> {
    await act(async () => fireEvent.press(screen.getAllByRole('button', { name: /^Ablage ausklappen/ })[0]));
    await settle();
    expect(screen.getAllByRole('button', { name: /^Ablage einklappen/ }).length).toBeGreaterThan(0);
  }

  it('a block held until it lifts and let go without a move: it stays (no drop) and exactly one menu request comes, at the block', async () => {
    await show();
    const before = useAppStore.getState().items.blk;
    const { g, mp } = await lift('blk', 300, 300);
    await releaseStill(g, mp, 300, 300);
    expect(shared.d?.phase.value).toBe(PHASE_IDLE);
    expect(menus).toEqual([{ itemId: 'blk', x: MENU_RECT.x + 90, y: MENU_RECT.y + 20, inlineEdit: false, rect: MENU_RECT }]);
    expect(useAppStore.getState().items.blk).toEqual(before);
    expect(useAppStore.getState().selectedItemId).toBeUndefined();
  });

  it('a chip in the drawer: let go without a move – one menu request at the chip, the drawer stays open (E26, KA2 requirement 4)', async () => {
    await show();
    await openDrawer();
    const before = useAppStore.getState().items['tray-0'];
    const { g, mp } = await lift('tray-0', 200, 300);
    await releaseStill(g, mp, 200, 300);
    expect(menus).toEqual([{ itemId: 'tray-0', x: MENU_RECT.x + 90, y: MENU_RECT.y + 20, inlineEdit: false, rect: MENU_RECT }]);
    expect(useAppStore.getState().items['tray-0']).toEqual(before);
    // the drawer open (it stayed, or glided away at the lift and came back)
    expect(screen.getAllByRole('button', { name: /^Ablage einklappen/ }).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('button', { name: /^Ablage ausklappen/ })).toHaveLength(0);
  });

  it('a chip drawn out of the drawer beyond HOLD_SLOP: no menu, and the drawer stays closed as after Teil B', async () => {
    await show();
    await openDrawer();
    const { g, mp } = await lift('tray-0', 200, 300);
    await dispatch(() => g.pan.onTouchesMove(touch(205, 300), mp));
    await dispatch(() => g.pan.onStart(ev(205, 300)));
    await dispatch(() => g.pan.onUpdate(ev(260, 300)));
    await dispatch(() => g.pan.onUpdate(ev(400, 320)));
    await dispatch(() => {
      g.pan.onTouchesUp(up(400, 320), mp);
      g.hold.onTouchesUp(up(400, 320), manager());
      g.pan.onEnd(ev(400, 320), true);
      g.pan.onFinalize(ev(400, 320), true);
      g.hold.onFinalize(ev(400, 320), true);
    });
    await settle(400);
    await settle(1500);
    expect(menus).toEqual([]);
    expect(screen.getAllByRole('button', { name: /^Ablage ausklappen/ }).length).toBeGreaterThan(0);
  });

  it('a second finger cancels the lift – no menu', async () => {
    await show();
    const { g } = await lift('blk', 300, 300);
    await dispatch(() => {
      g.pan.onTouchesDown(touch(380, 300, 2), manager());
      g.hold.onTouchesDown(touch(380, 300, 2), manager());
      g.pan.onFinalize(ev(300, 300), false);
      g.hold.onFinalize(ev(300, 300), false);
    });
    await settle(400);
    await settle(1500);
    expect(shared.d?.phase.value).toBe(PHASE_IDLE);
    expect(menus).toEqual([]);
  });

  it('a lift the net ends (its finger left, no end came) – no menu', async () => {
    await show();
    const { g } = await lift('blk', 300, 300);
    await dispatch(() => g.pan.onTouchesCancelled(touch(300, 300), manager()));
    await settle(LIFT_NET.goneGraceMs + 100);
    await settle(1500);
    expect(shared.d?.phase.value).toBe(PHASE_IDLE);
    expect(menus).toEqual([]);
  });
});

// Sammelrunde Los 1.0.2-C (R14-MT-B1; MT requirement 7 (a) „daneben und in der Schublade“): the iPad held across – the tray beside
// the calendar, no drawer; its chip held and let go without a move asks for the menu as in the drawer, a second finger for none
describe('r14-mt: holding a chip of the tray beside the calendar (iOS app, iPad across)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    Dimensions.set({ window: { width: 1180, height: 820, scale: 2, fontScale: 1 }, screen: { width: 1180, height: 820, scale: 2, fontScale: 1 } });
    calendarMemory.chosen = undefined;
    mockBuilt.clear();
    menus.length = 0;
    useItemMenu.getState().hide();
    const week = isoWeekOf(todayLocal(new Date()));
    const chips = ['Steuer machen', 'Reifen wechseln'].map((title, i) => ({ id: `tray-${i}`, title, columnId: 'col-1', week, sortKey: `a${i}`, createdAt: 1, updatedAt: 1 }));
    useAppStore.setState({ columns: [column], items: Object.fromEntries(chips.map((c) => [c.id, c])), timeRanges: [], selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, timeRangesEnabled: true } });
  });
  afterEach(async () => {
    await screen.unmount();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  async function showAcross(): Promise<void> {
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <Probe />
          <ThemeProvider>
            <Calendar onSelect={() => undefined} startView="week" areaWidth={1180} areaTargetWidth={1180} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await settle();
    // beside: no drawer to open, the chips are mounted at once
    expect(screen.queryAllByRole('button', { name: /^Ablage ausklappen/ })).toHaveLength(0);
  }

  it('a chip beside the calendar: let go without a move – one menu request at the chip, it stays in the tray', async () => {
    await showAcross();
    const before = useAppStore.getState().items['tray-0'];
    const { g, mp } = await lift('tray-0', 1080, 300);
    await releaseStill(g, mp, 1080, 300);
    expect(shared.d?.phase.value).toBe(PHASE_IDLE);
    expect(menus).toEqual([{ itemId: 'tray-0', x: MENU_RECT.x + 90, y: MENU_RECT.y + 20, inlineEdit: false, rect: MENU_RECT }]);
    expect(useAppStore.getState().items['tray-0']).toEqual(before);
    expect(screen.queryAllByRole('button', { name: /^Ablage ausklappen/ })).toHaveLength(0);
  });

  it('a second finger on a lifted chip beside the calendar cancels the lift – no menu', async () => {
    await showAcross();
    const { g } = await lift('tray-1', 1080, 340);
    await dispatch(() => {
      g.pan.onTouchesDown(touch(1120, 340, 2), manager());
      g.hold.onTouchesDown(touch(1120, 340, 2), manager());
      g.pan.onFinalize(ev(1080, 340), false);
      g.hold.onFinalize(ev(1080, 340), false);
    });
    await settle(400);
    await settle(1500);
    expect(shared.d?.phase.value).toBe(PHASE_IDLE);
    expect(menus).toEqual([]);
  });
});
