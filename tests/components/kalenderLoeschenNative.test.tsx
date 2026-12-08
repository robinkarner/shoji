// r14-kl (Auftrag runde14-1.0.2-teil-a, Paket KL requirement 7 (b); Robin N224 question 7, E3): the calendar's „Löschen“ bar in the
// iOS app (jest-expo), the routes rendered as liftNetSites.test.tsx renders them, with the test profile „voll“:
// - the lift measures the bar and shows it (owner 1 and deleteCell ≥ 0 – the bar's own rule, DeleteBar), the release elsewhere
//   takes it away again;
// - released over the bar (the last hit from the moves, never anew from onEnd) the block is deleted through the store's deleteItem
//   with ONE undo entry „Element gelöscht“ – undo brings it back; the drag ends and frees the ghost.
// Reanimated's mock measures every view as 0 × 0 at (0, 0): the bar is given its rectangle here (its native face: dashed, 56 high).

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { type ReactElement, useEffect } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { type ComposedGesture, GestureHandlerRootView, type PanGesture } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import CalendarRoute from '@/app/(tabs)/calendar';
import type { ViewKey } from '@/core/domain/types';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { type DragShared, DragProvider, PHASE_IDLE, PHASE_LIFTED, useDragJs, useDragShared } from '@/ui/drag/DragContext';
import { isDragBusyJs } from '@/ui/drag/dragBusy';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

/** The calendar blocks built through liftAfterHold (their hold and pan). */
const mockBuilt: { site: string; gesture: ComposedGesture }[] = [];
jest.mock('@/ui/drag/holdGesture', () => {
  const actual = jest.requireActual<typeof import('@/ui/drag/holdGesture')>('@/ui/drag/holdGesture');
  return {
    ...actual,
    liftAfterHold: (pan: PanGesture, ms: number, site: string) => {
      const g = actual.liftAfterHold(pan, ms, site);
      mockBuilt.push({ site, gesture: g as ComposedGesture });
      return g;
    },
  };
});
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
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => '/calendar',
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

/** The bar's window rectangle on the iPad (1180 × 820): 56 high, 16 above the safe area's edge (20), between the day edges. */
const BAR = { pageX: 240, pageY: 820 - 20 - 56, width: 880, height: 56 };
const reanimated = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
const measure0 = reanimated.measure as (ref: unknown) => unknown;
reanimated.measure = (ref: { current?: { props?: { style?: unknown } } | null }) => {
  const s = StyleSheet.flatten(ref?.current?.props?.style as never) as { borderStyle?: string; height?: number } | undefined;
  if (s?.borderStyle === 'dashed' && s.height === 56) return { x: 0, y: 0, ...BAR };
  return measure0(ref);
};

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

const IPAD = { width: 1180, height: 820 };
const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
type Inst = { props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
    jest.advanceTimersByTime(1);
    await Promise.resolve();
  });
}

async function show(make: () => ReactElement, view: ViewKey): Promise<void> {
  Dimensions.set({ window: { ...IPAD, scale: 2, fontScale: 1 }, screen: { ...IPAD, scale: 2, fontScale: 1 } });
  const metrics = { frame: { x: 0, y: 0, ...IPAD }, insets: INSETS };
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
      for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: IPAD.width, height: IPAD.height - INSETS.top - INSETS.bottom } } });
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

/** The first mounted calendar block: its hold's and its pan's callbacks. */
function firstBlock(): { hold: H; pan: H } {
  const mounted = new Set<unknown>();
  for (const g of mockDetectors.values()) {
    if (!g) continue;
    mounted.add(g);
    const parts = (g as { toGestureArray?: () => unknown[] }).toGestureArray?.();
    if (parts) for (const p of parts) mounted.add(p);
  }
  const b = mockBuilt.find((x) => x.site === 'calendar-block' && (mounted.has(x.gesture) || mounted.has(x.gesture.toGestureArray()[0])));
  if (!b) throw new Error('no calendar block mounted');
  const [hold, pan] = b.gesture.toGestureArray();
  return { hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
}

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

async function moveTo(el: { pan: H }, mp: ReturnType<typeof manager>, x: number, y: number): Promise<void> {
  await act(async () => {
    el.pan.onTouchesMove?.(touch(x, y), mp);
    el.pan.onStart?.(ev(x, y));
    el.pan.onUpdate?.(ev(x, y));
    await Promise.resolve();
  });
}

async function release(el: { hold: H; pan: H }, mp: ReturnType<typeof manager>, x: number, y: number): Promise<void> {
  await act(async () => {
    el.pan.onTouchesUp?.({ ...touch(x, y), numberOfTouches: 0 }, mp);
    el.hold.onTouchesUp?.({ ...touch(x, y), numberOfTouches: 0 }, manager());
    // RNGH's end of a drag that moved: success
    el.pan.onEnd?.(ev(x, y), true);
    el.pan.onFinalize?.(ev(x, y), true);
    el.hold.onFinalize?.(ev(x, y), true);
    await Promise.resolve();
  });
}

const original = Dimensions.get('window');
beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('kalender-loeschen-native')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed({ profile: 'voll' });
  });
});
afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('the calendar’s „Löschen“ bar in the iOS app (r14-kl, E3)', () => {
  it('the lift shows the bar (owner 1, deleteCell 0); let go elsewhere it goes again, nothing is deleted', async () => {
    mockBuilt.length = 0;
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    await show(() => <CalendarRoute />, 'calendar');
    const el = firstBlock();
    const mp = await lift(el, 300, 300);
    const d = shared.d!;
    expect(d.phase.value).toBe(PHASE_LIFTED);
    const id = d.activeId.value;
    // the bar shows (deleteCell 0), nothing under the finger (deleteHover −1)
    expect([d.deleteCell.value, d.deleteHover.value]).toEqual([0, -1]);
    const count = Object.keys(useAppStore.getState().items).length;
    await moveTo(el, mp, 320, 420);
    expect(['beside the bar', d.deleteHover.value]).toEqual(['beside the bar', -1]);
    await release(el, mp, 320, 420);
    await settle(1500);
    expect(d.phase.value).toBe(PHASE_IDLE);
    // the bar gone with the release, nothing deleted, the block still there
    expect([d.deleteCell.value, d.deleteHover.value]).toEqual([-1, -1]);
    expect(Object.keys(useAppStore.getState().items).length).toBe(count);
    expect(useAppStore.getState().items[id]).toBeDefined();
    await leave();
  });

  it('released over the bar: deleted through deleteItem with one undo entry „Element gelöscht“ – undo brings it back', async () => {
    mockBuilt.length = 0;
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    await show(() => <CalendarRoute />, 'calendar');
    const el = firstBlock();
    const mp = await lift(el, 300, 300);
    const d = shared.d!;
    const id = d.activeId.value;
    // a stored item (not a routine day)
    expect(useAppStore.getState().items[id]).toBeDefined();
    const deleteItem = jest.spyOn(useAppStore.getState(), 'deleteItem');
    await moveTo(el, mp, 320, 420);
    // onto the bar's middle: the last hit is the bar
    await moveTo(el, mp, BAR.pageX + BAR.width / 2, BAR.pageY + BAR.height / 2);
    expect(['over the bar', d.deleteHover.value]).toEqual(['over the bar', 0]);
    // onEnd gets the start position (RNGH web's lost move) – the drop must not hit anew from it
    await act(async () => {
      el.pan.onTouchesUp?.({ ...touch(BAR.pageX + BAR.width / 2, BAR.pageY + BAR.height / 2), numberOfTouches: 0 }, mp);
      el.pan.onEnd?.(ev(300, 300), true);
      el.pan.onFinalize?.(ev(300, 300), true);
      el.hold.onFinalize?.(ev(300, 300), true);
      await Promise.resolve();
    });
    // the deletion runs in the store's chain: gone at once, its undo entry once it is written
    for (let i = 0; i < 30 && (useAppStore.getState().items[id] || !useAppStore.getState().undoTop); i++) await settle(100);
    expect(deleteItem).toHaveBeenCalledWith(id);
    expect(useAppStore.getState().items[id]).toBeUndefined();
    expect(useAppStore.getState().undoTop?.label).toBe('Element gelöscht');
    // „Rückgängig“ in the toast
    expect(useAppStore.getState().toast?.canUndo).toBe(true);
    await settle(1500);
    expect(d.phase.value).toBe(PHASE_IDLE);
    expect(shared.ghost).toBeUndefined();
    expect(isDragBusyJs()).toBe(false);
    await act(async () => {
      await useAppStore.getState().undo();
    });
    await settle(100);
    expect(['back after undo', !!useAppStore.getState().items[id]]).toEqual(['back after undo', true]);
    deleteItem.mockRestore();
    await leave();
  });
});
