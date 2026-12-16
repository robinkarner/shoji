// Dragging an element whose title is open, as the iOS app (Paket r14-tz, Auftrag runde14-1.0.2-teil-d Paket TZ, Abnahme (b); E56;
// N214-3). jest-expo
// renders as iOS; the board's card, the calendar's block and the tray's chip stand with their title open, and their shared hold
// gesture is driven as Gesture Handler calls it natively. The field's text and box come from the native events (onLayout of the
// field, onTextLayout of its hidden text). Held beside the drawn lines the element lifts: what was typed is taken over as one undo
// step of its own and the writing ends; let go without a move while it was written it opens no menu (E26: while writing, holding
// opens none), else – only opened – its menu as for any element. Held on the text while it writes nothing lifts (both recognizers
// fail, the text input keeps the touch). r14-gl2 (G-E2, N214-3; until then E56: also right after it opened): only selected,
// a hold on the text lifts too – one still surface lies over the field, a tap on it sets the caret where it hit (caretAtPoint).
// What only the iPad shows: the system's loupe and the keyboard (Handtest H-180).

import 'fake-indexeddb/auto';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useEffect } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { type ComposedGesture, GestureHandlerRootView } from 'react-native-gesture-handler';

import { isoWeekOf, todayLocal } from '@/core/domain/isoWeek';
import { type Column, DEFAULT_SETTINGS, type Item } from '@/core/domain/types';
import { DENSITY } from '@/core/layout/density';
import { Board } from '@/ui/board/Board';
import { Calendar } from '@/ui/calendar/Calendar';
import { calendarMemory } from '@/ui/calendar/createFlow';
import { type DragShared, DragProvider, PHASE_IDLE, PHASE_LIFTED, useDragShared } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { type ItemMenuRequest, useItemMenu, useTitleEdit } from '@/ui/state/itemUi';
import { resetTitleSessionForTests } from '@/ui/state/titleSession';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});
jest.mock('@/ui/common/keyboardInset', () => ({ ...jest.requireActual<object>('@/ui/common/keyboardInset'), useKeyboardInset: () => 0 }));
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});
const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
// one rectangle for every measured view (the calendar's element in the window), away from the finger
reanimatedMock.measure = () => ({ x: 0, y: 0, width: 180, height: 40, pageX: 560, pageY: 1000 });

// every element's drag gesture as its view built it last
const mockBuilt = new Map<string, ComposedGesture>();
jest.mock('@/ui/drag/useBoardDrag', () => {
  const actual = jest.requireActual<typeof import('@/ui/drag/useBoardDrag')>('@/ui/drag/useBoardDrag');
  const { useMemo } = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    useBoardDrag: (...args: Parameters<typeof actual.useBoardDrag>) => {
      const c = actual.useBoardDrag(...args);
      return useMemo(
        () => ({
          ...c,
          makeCardGesture: (...a: Parameters<typeof c.makeCardGesture>) => {
            const g = c.makeCardGesture(...a);
            mockBuilt.set(a[0], g as ComposedGesture);
            return g;
          },
        }),
        [c],
      );
    },
  };
});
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

const shared: { d?: DragShared } = {};
function Probe() {
  const d = useDragShared();
  useEffect(() => {
    shared.d = d;
  });
  return null;
}

type H = Record<string, (...a: unknown[]) => void>;
type Inst = { type?: unknown; props: Record<string, unknown>; parent?: Inst | null; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const FIELD = 'Titel bearbeiten';

/** A press at (x, y) of the element, its finger at (300, 300) in the window. */
const touch = (x: number, y: number) => {
  const t = { id: 0, x, y, absoluteX: 300, absoluteY: 300 };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: 1, handlerTag: 1, state: 2, pointerType: 0 };
};
const ev = (x: number, y: number) => ({ absoluteX: 300, absoluteY: 300, x, y, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });

async function dispatch(run: () => void): Promise<void> {
  await act(async () => {
    run();
    await Promise.resolve();
  });
}
async function settle(ms = 30): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await new Promise<void>((r) => setImmediate(r));
    jest.advanceTimersByTime(1);
    await new Promise<void>((r) => setImmediate(r));
  });
}

function gestureOf(id: string): { hold: H; pan: H } {
  const g = mockBuilt.get(id);
  if (!g) throw new Error(`no gesture built for ${id}`);
  const [hold, pan] = g.toGestureArray();
  expect([hold.handlerName, pan.handlerName]).toEqual(['LongPressGestureHandler', 'PanGestureHandler']);
  return { hold: hold.handlers as unknown as H, pan: pan.handlers as unknown as H };
}

/** The finger goes down at (x, y) of the element `id` and holds: did the press stay with the gesture (then the hold lifts)? */
async function hold(id: string, x: number, y: number): Promise<{ lifted: boolean; g: { hold: H; pan: H }; mp: ReturnType<typeof manager> }> {
  const g = gestureOf(id);
  const mp = manager();
  const mh = manager();
  await dispatch(() => {
    g.pan.onTouchesDown(touch(x, y), mp);
    g.hold.onTouchesDown(touch(x, y), mh);
  });
  // UIKit: a failed recognizer never fires
  expect(mp.fail.mock.calls.length).toBe(mh.fail.mock.calls.length);
  if (mp.fail.mock.calls.length > 0) return { lifted: false, g, mp };
  await dispatch(() => {
    g.pan.onBegin(ev(x, y));
    g.hold.onStart(ev(x, y));
  });
  return { lifted: shared.d?.phase.value === PHASE_LIFTED && shared.d.activeId.value === id, g, mp };
}

/** Let go without a move: the pan fails at the release, the hold's end ends the lift. */
async function letGo(g: { hold: H; pan: H }, mp: ReturnType<typeof manager>, x: number, y: number): Promise<void> {
  await dispatch(() => {
    g.pan.onTouchesUp({ ...touch(x, y), numberOfTouches: 0 }, mp);
    g.hold.onTouchesUp({ ...touch(x, y), numberOfTouches: 0 }, manager());
    g.pan.onFinalize(ev(x, y), false);
    g.hold.onFinalize(ev(x, y), true);
  });
  await settle(400);
  await settle(1500);
}

const field = () => screen.getByLabelText(FIELD);
/** The still surfaces beside the text (the only hidden views with a responder of their own). */
const surfaces = () => root().queryAll((i) => i.props['aria-hidden'] === true && typeof i.props.onResponderRelease === 'function');
const styleOf = (i: Inst) => StyleSheet.flatten(i.props.style as object) as { left: number; top: number; width: number; height: number };

/**
 * The native events of the open field: its box in its parent, and the one drawn line of its text `width` px wide (the hidden text
 * reports it) – or the drawn lines, from the top down.
 */
async function layOut(box: { x: number; y: number; width: number; height: number }, width: number, lines?: { text: string; width: number; y: number; height: number }[]): Promise<void> {
  await fireEvent(field(), 'layout', { nativeEvent: { layout: box } });
  const text = field().props.value as string;
  const mirror = root().queryAll((i) => i.props['aria-hidden'] === true && typeof i.props.onTextLayout === 'function' && i.props.children === text);
  expect(mirror.length).toBeGreaterThan(0);
  await act(async () => (mirror[0].props.onTextLayout as (e: unknown) => void)({ nativeEvent: { lines: lines ?? [{ text, width, x: 0, y: 0, height: box.height }] } }));
}

const menus: ItemMenuRequest[] = [];
useItemMenu.subscribe((s, prev) => {
  if (s.request && s.request !== prev.request) menus.push(s.request);
});

const column = (i: number): Column => ({ id: `col-${i + 1}`, name: `Spalte ${i + 1}`, colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });
const store = () => useAppStore.getState();

/** The only undo step is the typed title; taking it back brings the old title and leaves nothing to undo. */
async function expectOneTitleStep(id: string, typed: string, old: string): Promise<void> {
  expect(store().items[id].title).toBe(typed);
  expect(store().undoTop?.label).toBe('Titel geändert');
  await act(async () => {
    await store().undo();
  });
  expect(store().items[id].title).toBe(old);
  expect(store().canUndo).toBe(false);
}

const original = Dimensions.get('window');
let db = 0;
beforeAll(async () => {
  Dimensions.set({ window: { width: 1024, height: 768, scale: 2, fontScale: 1 }, screen: { width: 1024, height: 768, scale: 2, fontScale: 1 } });
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});

async function freshStore(items: Item[]): Promise<void> {
  setRepositoryForTests(createRepository(createDb(`title-lift-${++db}`)));
  await act(async () => {
    await store().init();
  });
  useAppStore.setState({
    columns: [column(0), column(1), column(2)],
    items: Object.fromEntries(items.map((i) => [i.id, i])),
    timeRanges: [],
    selectedItemId: undefined,
    toast: undefined,
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', hiddenColumnIds: [], timeRangesEnabled: true },
  });
  expect(store().canUndo).toBe(false);
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  mockBuilt.clear();
  menus.length = 0;
  useItemMenu.getState().hide();
  useTitleEdit.getState().stop();
  // r14-gl4: the title session of a case whose field stayed open (its teardown's timer cleared) does not reach into the next
  resetTitleSessionForTests();
});
afterEach(() => {
  useTitleEdit.getState().stop();
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('r14-tz (E56): a board card with its title open (iOS app)', () => {
  const X = 1 + 13; // the card's border and left padding (core cardCheckbox)

  async function show(): Promise<{ x: number; y: number; width: number }> {
    const week = store().currentWeek;
    await freshStore([
      { id: 'it-1', title: 'Zahnarzt', columnId: 'col-1', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
      { id: 'it-2', title: 'Steuer', columnId: 'col-2', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
    ]);
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <Probe />
          <Board inspectorWidth={0} />
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await settle();
    await act(async () => useTitleEdit.getState().start('it-1'));
    await settle();
    await fireEvent(field(), 'focus');
    await layOut({ x: 0, y: 0, width: 190, height: 20 }, 62);
    return { x: X, y: 0, width: 190 };
  }

  it('held beside the text (in the field, right of the line) it lifts: the typed text is one undo step, the writing ends; a release in place opens no menu', async () => {
    await show();
    await fireEvent.changeText(field(), 'Zahnarzt!');
    await layOut({ x: 0, y: 0, width: 190, height: 20 }, 66);
    const { lifted, g, mp } = await hold('it-1', X + 120, 16);
    expect(lifted).toBe(true);
    await settle();
    // the writing ended at the lift: saved, no longer the edited element; the field stays mounted until the drop
    expect(store().items['it-1'].title).toBe('Zahnarzt!');
    expect(useTitleEdit.getState().editingId).toBeUndefined();
    expect(screen.queryAllByLabelText(FIELD)).toHaveLength(1);
    await letGo(g, mp, X + 120, 16);
    expect(shared.d?.phase.value).toBe(PHASE_IDLE);
    expect(screen.queryAllByLabelText(FIELD)).toHaveLength(0);
    expect(menus).toEqual([]);
    await expectOneTitleStep('it-1', 'Zahnarzt!', 'Zahnarzt');
    // the next hold, its title closed, opens the menu again (E26)
    const again = await hold('it-1', X + 120, 16);
    expect(again.lifted).toBe(true);
    await letGo(again.g, again.mp, X + 120, 16);
    expect(menus.map((m) => m.itemId)).toEqual(['it-1']);
  });

  it('held on the padding it lifts too; an unchanged title leaves no undo step', async () => {
    await show();
    const { lifted, g, mp } = await hold('it-1', 5, 16);
    expect(lifted).toBe(true);
    await letGo(g, mp, 5, 16);
    // only opened, not written in: its menu as for any element
    expect(menus.map((m) => m.itemId)).toEqual(['it-1']);
    expect(store().canUndo).toBe(false);
    expect(store().items['it-1'].title).toBe('Zahnarzt');
  });

  // r14-tz (E56) kept a hold on the text of a just opened title; r14-gl2 (G-E2, N214-3
  //): only a title that writes keeps it
  it('held on the text while it writes nothing lifts; the field stays open', async () => {
    await show();
    await fireEvent.changeText(field(), 'Zahnarzt!');
    await layOut({ x: 0, y: 0, width: 190, height: 20 }, 66);
    expect((await hold('it-1', X + 20, 16)).lifted).toBe(false);
    expect((await hold('it-1', X + 64, 16)).lifted).toBe(false);
    expect(useTitleEdit.getState()).toMatchObject({ editingId: 'it-1', writingId: 'it-1' });
    expect(field().props.value).toBe('Zahnarzt!');
    expect(shared.d?.activeId.value).toBe('');
  });

  it('selected, its field focused: held 300 ms on the text it lifts (G-E2, V651); let go in place its menu opens, the title is as it was; then another card lifts', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await show();
      expect(useTitleEdit.getState()).toMatchObject({ editingId: 'it-1', writingId: undefined });
      const { lifted, g, mp } = await hold('it-1', X + 20, 16);
      expect(lifted).toBe(true);
      await settle();
      expect(useTitleEdit.getState().editingId).toBeUndefined();
      await letGo(g, mp, X + 20, 16);
      expect(shared.d?.phase.value).toBe(PHASE_IDLE);
      expect(screen.queryAllByLabelText(FIELD)).toHaveLength(0);
      // only opened, not written in: the element's menu (E26); nothing to undo
      expect(menus.map((m) => m.itemId)).toEqual(['it-1']);
      expect(store().items['it-1'].title).toBe('Zahnarzt');
      expect(store().canUndo).toBe(false);
      await act(async () => useItemMenu.getState().hide());
      // no hang: the next card lifts at once
      const next = await hold('it-2', X + 20, 16);
      expect(next.lifted).toBe(true);
      await letGo(next.g, next.mp, X + 20, 16);
      expect(shared.d?.phase.value).toBe(PHASE_IDLE);
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });

  it('without an open title it lifts over its text as before', async () => {
    await show();
    await act(async () => useTitleEdit.getState().stop());
    await settle();
    const { lifted, g, mp } = await hold('it-1', X + 20, 16);
    expect(lifted).toBe(true);
    await letGo(g, mp, X + 20, 16);
    expect(menus.map((m) => m.itemId)).toEqual(['it-1']);
  });

  /** A tap on a still surface at (x, y) of it: down and up in the same place. */
  async function tapSurface(s: Inst, x: number, y: number): Promise<void> {
    const at = { locationX: x, locationY: y, pageX: 300 + x, pageY: 300 + y };
    await act(async () => (s.props.onResponderGrant as (e: unknown) => void)({ nativeEvent: at }));
    await act(async () => (s.props.onResponderRelease as (e: unknown) => void)({ nativeEvent: at }));
  }

  // r14-tz (E56): the surfaces lay beside the text as soon as the title was open; r14-gl2 (G-E2, N214-3): only while it writes
  it('while it writes a still surface covers the field beside its text (2 px after the line’s end); a tap there sets the caret at the line’s end', async () => {
    await show();
    await fireEvent.changeText(field(), 'Zahnarzt!');
    await layOut({ x: 0, y: 0, width: 190, height: 20 }, 62);
    const s = surfaces();
    expect(s.map(styleOf)).toEqual([expect.objectContaining({ left: 64, top: 0, width: 126, height: 20 })]);
    expect((s[0].props.onStartShouldSetResponder as () => boolean)()).toBe(true);
    await tapSurface(s[0], 0, 8);
    expect(field().props.selection).toEqual({ start: 9, end: 9 });
    // the user's next own selection takes over
    await fireEvent(field(), 'selectionChange', { nativeEvent: { selection: { start: 2, end: 2 } } });
    expect(field().props.selection).toBeUndefined();
    expect(useTitleEdit.getState().editingId).toBe('it-1');
  });

  it('selected, one still surface covers the whole field: a tap on the text sets the caret on the line it hit and writes; beside it the line’s end (G-E2, caretAtPoint)', async () => {
    await show();
    await fireEvent(field(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 190, height: 43 } } });
    // the title as drawn in two lines (the hidden text reports them, the system's larger text: 21.6 px)
    const title = 'Zahnarzt am Donnerstag anrufen';
    await act(async () => useAppStore.setState({ items: { ...store().items, 'it-1': { ...store().items['it-1'], title } } }));
    await settle();
    expect(field().props.value).toBe(title);
    await layOut({ x: 0, y: 0, width: 190, height: 43 }, 0, [
      { text: 'Zahnarzt am Donnerstag ', width: 170, y: 0, height: 21.6 },
      { text: 'anrufen', width: 50, y: 21.6, height: 21.6 },
    ]);
    const s = surfaces();
    expect(s.map(styleOf)).toEqual([expect.objectContaining({ left: 0, top: 0, width: 190, height: 43 })]);
    // the second line's start: the row it hit, never the title's end
    await tapSurface(s[0], 1, 30);
    expect(field().props.selection).toEqual({ start: 23, end: 23 });
    expect(useTitleEdit.getState()).toMatchObject({ editingId: 'it-1', writingId: 'it-1' });
    // inside the second line
    await act(async () => useTitleEdit.getState().start('it-1'));
    await fireEvent(field(), 'selectionChange', { nativeEvent: { selection: { start: 0, end: 0 } } });
    await settle();
    const again = surfaces();
    expect(again.map(styleOf)).toEqual([expect.objectContaining({ left: 0, top: 0, width: 190, height: 43 })]);
    await tapSurface(again[0], 25, 30);
    const at = (field().props.selection as { start: number }).start;
    expect(at).toBeGreaterThan(23);
    expect(at).toBeLessThan(title.length);
    // a finger that moved sets nothing
    await act(async () => useTitleEdit.getState().start('it-1'));
    await fireEvent(field(), 'selectionChange', { nativeEvent: { selection: { start: 0, end: 0 } } });
    await settle();
    const moved = surfaces()[0];
    await act(async () => (moved.props.onResponderGrant as (e: unknown) => void)({ nativeEvent: { locationX: 2, locationY: 5, pageX: 302, pageY: 305 } }));
    await act(async () => (moved.props.onResponderRelease as (e: unknown) => void)({ nativeEvent: { locationX: 2, locationY: 25, pageX: 302, pageY: 325 } }));
    expect(field().props.selection).toBeUndefined();
    expect(useTitleEdit.getState().writingId).toBeUndefined();
    // beside the short second line: its end, the title only selected still
    await tapSurface(moved, 120, 30);
    expect(field().props.selection).toEqual({ start: title.length, end: title.length });
    expect(useTitleEdit.getState().writingId).toBeUndefined();
  });

  it('with the system’s larger text (lines 21.6 px tall instead of 18) the lower part of a drawn line stays the text’s (R14-TZ-B3)', async () => {
    await show();
    await fireEvent.changeText(field(), 'Zahnarzt am Donnerstag anrufen');
    const top = DENSITY.comfortable.cardPaddingVertical;
    await layOut({ x: 0, y: 0, width: 190, height: 43 }, 0, [
      { text: 'Zahnarzt am Donnerstag ', width: 170, y: 0, height: 21.6 },
      { text: 'anrufen', width: 50, y: 21.6, height: 21.6 },
    ]);
    // the last pixels of the first line: with 18 px lines they counted as „beside the short second line“
    expect((await hold('it-1', X + 120, top + 21)).lifted).toBe(false);
    // the surfaces follow the drawn lines: beside the first line down to its end, then beside the short second one
    const s = surfaces().map(styleOf);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ left: 172, top: 0 });
    expect(s[1].left).toBe(52);
    expect(s[1].top).toBeCloseTo(23.6, 3);
    // beside the second line it lifts
    const { lifted, g, mp } = await hold('it-1', X + 120, top + 32);
    expect(lifted).toBe(true);
    await letGo(g, mp, X + 120, top + 32);
  });
});

describe('r14-tz (E56): a calendar block and a chip with their title open (iOS app)', () => {
  async function show(id: 'blk' | 'tray-0'): Promise<void> {
    calendarMemory.chosen = undefined;
    const today = todayLocal(new Date());
    const week = isoWeekOf(today);
    await freshStore([
      { id: 'tray-0', title: 'Reifen', columnId: 'col-1', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 },
      { id: 'blk', title: 'Friseur', columnId: 'col-1', week, date: today, sortKey: 'b0', createdAt: 1, updatedAt: 1 },
    ]);
    Dimensions.set({ window: { width: 1180, height: 820, scale: 2, fontScale: 1 }, screen: { width: 1180, height: 820, scale: 2, fontScale: 1 } });
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <Probe />
          <ThemeProvider>
            <Calendar onSelect={() => undefined} startView="3day"areaWidth={1180} areaTargetWidth={1180} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await settle();
    await act(async () => useTitleEdit.getState().start(id));
    await settle();
    await fireEvent(field(), 'focus');
  }

  // the block's field lies in its sheet (the same border and padding as the block), the chip's is the chip's own child
  it.each<['blk' | 'tray-0', string, { x: number; y: number; width: number; height: number }]>([
    ['blk', 'Friseur', { x: 11, y: 5, width: 180, height: 16 }],
    ['tray-0', 'Reifen', { x: 13, y: 13, width: 160, height: 18 }],
  ])('%s: held on the text it lifts while only selected (G-E2), not while it writes; held beside the text it lifts, the typed text is one undo step, the writing ends', async (id, title, box) => {
    await show(id);
    await layOut(box, 46);
    // where the text starts in the element: the zone its gesture reads
    const textX = box.x + 10;
    const y = box.y + box.height / 2;
    // r14-tz (E56) kept this hold; r14-gl2 (G-E2, N214-3): just opened, a hold on the text lifts – let go in place, the menu
    const first = await hold(id, textX, y);
    expect(first.lifted).toBe(true);
    await letGo(first.g, first.mp, textX, y);
    expect(shared.d?.phase.value).toBe(PHASE_IDLE);
    expect(menus.map((m) => m.itemId)).toEqual([id]);
    expect(store().canUndo).toBe(false);
    await act(async () => useItemMenu.getState().hide());
    // opened again, written in: the text keeps the hold
    await act(async () => useTitleEdit.getState().start(id));
    await settle();
    await fireEvent(field(), 'focus');
    await layOut(box, 46);
    await fireEvent.changeText(field(), `${title}!`);
    await layOut(box, 50);
    expect((await hold(id, textX, y)).lifted).toBe(false);
    expect(useTitleEdit.getState()).toMatchObject({ editingId: id, writingId: id });
    // beside the text, inside the field
    const { lifted, g, mp } = await hold(id, box.x + 120, y);
    expect(lifted).toBe(true);
    await settle();
    expect(store().items[id].title).toBe(`${title}!`);
    await letGo(g, mp, box.x + 120, y);
    expect(shared.d?.phase.value).toBe(PHASE_IDLE);
    expect(useTitleEdit.getState().editingId).toBeUndefined();
    expect(screen.queryAllByLabelText(FIELD)).toHaveLength(0);
    // the second lift was written in: no further menu
    expect(menus.map((m) => m.itemId)).toEqual([id]);
    await expectOneTitleStep(id, `${title}!`, title);
  });
});
