// r14-gf6 (Auftrag runde14-1.0.1 Paket GF6; N214, N215 and his
// pictures 3, 5 and 6 in .werkstatt/r16/robin-bilder-n217/): what the calendar does natively (jest-expo, iOS) – Chrome never shows it:
// - today's dot is a flex sibling of the weekday, never an absolute `left: '100%'` (picture 3: iOS resolved the percentage against
//   the day column and the dot stood on the „D“ of the next day);
// - the card's height is its content's – the head's layout and the body's content size – so it grows when the content does and keeps
//   its side (picture 6: it measured its own clamped frame and could only shrink, a new item's card scrolled with room below); its
//   cap is the area above the on-screen keyboard (requirement 4);
// - a press during a lift shows no preview (picture 5: „+ Aufgabe · Nachmittagsschicht“ stood on while an item was dragged).

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react-native';
import { createRef, type RefObject, useEffect, useRef } from 'react';
import { Dimensions, ScrollView, StyleSheet, View } from 'react-native';

import { Gesture, GestureHandlerRootView, type PanGesture } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';

import { addDays, isoWeekOf, todayLocal, weekDays } from '@/core/domain/isoWeek';
import type { Column } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import { calendarStartView, type CalendarStartView } from '@/core/layout/calendarStart';
import { detailCardMaxHeight } from '@/core/layout/detailCardPlacement';
import { rangeStripWidth } from '@/core/layout/timeRangeLayout';
import { Calendar } from '@/ui/calendar/Calendar';
import { calendarMemory, type CalendarCreateContext, dismissCreateSpot, holdCreateSpot, useCalendarCreate, useCreateSpot } from '@/ui/calendar/createFlow';
import type { SpotRect } from '@/core/layout/createSpot';
import { CreateSpotLayer, CreateSpotPreview } from '@/ui/calendar/CreateSpotPreview';
import * as popupFocus from '@/ui/board/popupFocus';
import { DragProvider } from '@/ui/drag/DragContext';
import { ThemeProvider } from '@/ui/theme/useTheme';
import { useCardFrame } from '@/ui/calendar/DetailCard';
import { registerCardAnchor } from '@/ui/calendar/detailCardState';
import { SectionSlot } from '@/ui/calendar/SectionSlot';
import { DayHeader, dayOpenName } from '@/ui/calendar/TodayMark';
import { DRAWER_SHADOW_ROOM, TrayHull } from '@/ui/calendar/TrayHull';
import type { CalendarDragController } from '@/ui/calendar/useCalendarDrag';
import { useTopbarInline } from '@/ui/app/topbarInline';
import { useAppStore } from '@/ui/state/appStore';

import { dotViews, HIDDEN, makeTheme } from './helpers';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
// as tests/components/CanvasCardFace.test.tsx: expo-router is no module Jest transforms – the router replaced
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/calendar',
  useLocalSearchParams: () => ({}),
}));
// as tests/components/anlegenTouch.test.tsx: the scene module replaced
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('calendar') };
});
// the keyboard's height as the test sets it (natively from the keyboard's events)
const mockKeyboard = { height: 0 };
jest.mock('@/ui/common/keyboardInset', () => ({ useKeyboardInset: (active: boolean) => (active ? mockKeyboard.height : 0) }));
// R14-GF6-G3: the card keeps the toast's foot band free above the safe area (none here)
// r14-ka1: the calendar itself reads the insets' context (its bottom: none without a provider)
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});

type Rect = [number, number, number, number];

type DotNode = { type: string; props: Record<string, unknown>; children: (DotNode | string)[] | null };

/** r14-gp: the boxes of the corner dots (6 × 6, absolute) in the rendered tree. */
function dotPlaces(node: unknown): DotNode[] {
  if (!node || typeof node === 'string') return [];
  if (Array.isArray(node)) return node.flatMap(dotPlaces);
  const n = node as DotNode;
  const s = (StyleSheet.flatten(n.props.style as never) ?? {}) as { width?: unknown; height?: unknown; position?: unknown };
  const own = n.type === 'View' && s.width === 6 && s.height === 6 && s.position === 'absolute' ? [n] : [];
  return [...own, ...(n.children ?? []).flatMap(dotPlaces)];
}

describe('today’s dot in the date bar (N214-6, N215-5, picture 3)', () => {
  it('stands in the weekday’s row after it, balanced by a blank as wide on the left – no absolute position, no percentage', async () => {
    await render(<DayHeader date="2026-11-16" isToday theme={makeTheme('deep')} />);
    const dot = screen.getByTestId('today-dot', { includeHiddenElements: true });
    const style = StyleSheet.flatten(dot.props.style) as Record<string, unknown>;
    // in the flow: no position, no inset, no percentage anywhere in its style
    expect(style.position).toBeUndefined();
    for (const k of ['left', 'right', 'top', 'bottom', 'marginTop']) expect(style[k]).toBeUndefined();
    expect(Object.values(style).some((v) => typeof v === 'string' && v.endsWith('%'))).toBe(false);
    expect(style.width).toBe(6);
    // the gap beside the weekday
    expect(style.marginLeft).toBe(5);
    // weekday and dot in one row, the dot centred on the weekday's line
    const row = dot.parent!;
    const rowStyle = StyleSheet.flatten(row.props.style) as Record<string, unknown>;
    expect(rowStyle.flexDirection).toBe('row');
    expect(rowStyle.alignItems).toBe('center');
    // the row: blank (gap plus dot), weekday, dot – the weekday stays centred over the number
    const kids = row.children.filter((c): c is Exclude<typeof c, string> => typeof c === 'object');
    expect(kids).toHaveLength(3);
    expect((StyleSheet.flatten(kids[0].props.style) as Record<string, unknown>).width).toBe(11);
    expect(kids[2]).toBe(dot);
    expect(screen.getByText('MO')).toBeTruthy();
  });

  it('no dot beside another day', async () => {
    await render(<DayHeader date="2026-11-17" isToday={false} theme={makeTheme('deep')} />);
    expect(screen.queryByTestId('today-dot', { includeHiddenElements: true })).toBeNull();
  });
});

describe('the native detail card grows with its content (N214-7, picture 6) and stays above the keyboard', () => {
  const measured = new Map<object, Rect>();
  let frame: ReturnType<typeof useCardFrame> | null = null;
  const layerRef = createRef<View>();

  function Card({ layer, id = 'it-card', follow }: { layer: RefObject<View | null>; id?: string; follow?: string }) {
    const f = useCardFrame(id, layer, () => undefined, follow);
    frame = f;
    return (
      <View ref={f.cardRef} testID="card" onLayout={f.onNativeLayout} style={f.nativeStyle}>
        <View testID="head" onLayout={f.onNativeHead} />
        <ScrollView testID="body" onContentSizeChange={f.onNativeBody} />
      </View>
    );
  }

  /** measureInWindow of a host instance answers with the rectangle the test gave it. */
  function measureAs(node: unknown, rect: Rect): void {
    if (!node) throw new Error('no host instance to measure');
    measured.set(node as object, rect);
    (node as { measureInWindow: unknown }).measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) => cb(...(measured.get(node as object) as Rect));
  }

  const styleOf = () => StyleSheet.flatten(screen.getByTestId('card').props.style) as { top: number; left: number; maxHeight: number; width: number };
  const layout = (id: string, height: number) => fireEvent(screen.getByTestId(id), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } });
  const content = (height: number) => fireEvent(screen.getByTestId('body'), 'contentSizeChange', 360, height);

  let unregister: () => void = () => undefined;
  beforeEach(() => {
    mockKeyboard.height = 0;
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 1366, height: 1024, scale: 2, fontScale: 1 });
    unregister = registerCardAnchor('it-card', () => ({ measureInWindow: (cb) => cb(900, 400, 170, 30) }));
  });
  afterEach(() => {
    unregister();
    jest.restoreAllMocks();
    frame = null;
  });

  const tree = (id?: string, follow?: string) => (
    <View ref={layerRef}>
      <Card layer={layerRef} id={id} follow={follow} />
    </View>
  );

  async function mount(id?: string) {
    const view = await render(tree(id));
    measureAs(layerRef.current, [0, 60, 1366, 900]);
    // the card's own frame: clamped by the last max height (250) – never its content
    measureAs(frame!.cardRef.current, [0, 0, 360, 250]);
    return view;
  }

  it('the frame alone gives the first place; the head and the body’s content give the height – it grows past the frame', async () => {
    await mount();
    await layout('card', 250);
    // before the content is known: the frame
    expect(styleOf().maxHeight).toBe(250);
    await layout('head', 50);
    await content(240);
    const first = styleOf();
    // head + body + the border
    expect(first.maxHeight).toBe(50 + 240 + 2);
    // the title row comes back after the sheet closed: the body grows – the card with it (past its 250-px frame), same place
    await content(300);
    const grown = styleOf();
    expect(grown.maxHeight).toBe(50 + 300 + 2);
    expect(grown.top).toBe(first.top);
    expect(grown.left).toBe(first.left);
  });

  it('the cap is the area, never the frame: a content taller than the area scrolls inside the area', async () => {
    await mount();
    await layout('head', 50);
    await content(2000);
    expect(styleOf().maxHeight).toBeLessThanOrEqual(detailCardMaxHeight(900));
    expect(styleOf().maxHeight).toBeGreaterThan(250);
  });

  // Nachbesserung r14-kl (R14-KL-G1 „unten einen weichen Verlauf statt eines harten Schnitts“): only a card that fits nowhere whole
  // scrolls – and says so (its foot fades, DetailCard's CardFade); the whole card does not
  it('a card that fits nowhere whole is cut (its foot fades); a whole one is not', async () => {
    await mount();
    await layout('head', 50);
    await content(300);
    expect(frame!.nativeCut).toBe(false);
    await content(2000);
    expect(frame!.nativeCut).toBe(true);
    await content(300);
    expect(frame!.nativeCut).toBe(false);
  });

  // R14-KL-G1 (the iPad's day view: a wide block low in the view – no room below, none beside): above the item, its foot 4 px above
  // it; the title coming back grows it upwards, the foot stays
  it('no room below or beside: above the item, growing upwards with its content', async () => {
    const unWide = registerCardAnchor('wide', () => ({ measureInWindow: (cb) => cb(100, 700, 1200, 60) }));
    try {
      await mount('wide');
      await layout('head', 50);
      await content(300);
      const first = styleOf();
      // layer coordinates (its top 60): the foot at 700 − 4
      expect(first.top + first.maxHeight).toBe(700 - 4 - 60);
      expect(first.left).toBe(100);
      await content(356);
      const grown = styleOf();
      expect(grown.top + grown.maxHeight).toBe(700 - 4 - 60);
      expect(grown.top).toBe(first.top - 56);
    } finally {
      unWide();
    }
  });

  // R14-GF6-B3 (N214-7): the side is kept only where the whole card fits there – the keyboard
  // under a card below the item moves it beside the item at its full height instead of cutting it to a scrolling strip
  it('the keyboard comes: the whole card stays above the keys – beside the item where it no longer fits below, never cut', async () => {
    const view = await mount();
    await layout('head', 50);
    await content(300);
    const before = styleOf();
    // first below the item (layer coordinates: item 400 + 30 + 4 − 60)
    expect(before.top).toBe(374);
    mockKeyboard.height = 400;
    await view.rerender(tree());
    await act(async () => {});
    const up = styleOf();
    // layer coordinates: its top 60 in the window; the keys from 1024 − 400 = 624
    expect(60 + up.top + up.maxHeight).toBeLessThanOrEqual(1024 - 400);
    // the whole content, beside the item (left of it: the right has no room for 360 px)
    expect(up.maxHeight).toBe(50 + 300 + 2);
    expect(up.left + up.width).toBeLessThanOrEqual(900);
    // where the whole card still fits below, it stays there
    mockKeyboard.height = 0;
    await view.rerender(tree());
    await act(async () => {});
    expect(styleOf().maxHeight).toBe(50 + 300 + 2);
  });

  // R14-GF6-B2: the card is not keyed by its item – the side of the item before never carries over (it stood out of the area)
  it('another item: the side is chosen anew – A on Monday (right) → B on Sunday stands left of B, inside the area', async () => {
    const unA = registerCardAnchor('a', () => ({ measureInWindow: (cb) => cb(100, 800, 170, 30) }));
    const unB = registerCardAnchor('b', () => ({ measureInWindow: (cb) => cb(1180, 800, 170, 30) }));
    try {
      const view = await mount('a');
      await layout('card', 250);
      await layout('head', 50);
      await content(240);
      const a = styleOf();
      // A: right of Monday
      expect(a.left).toBe(100 + 170 + 4);
      await view.rerender(tree('b'));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
      const b = styleOf();
      // B: inside the 1366-px area, left of Sunday
      expect(b.left + b.width).toBeLessThanOrEqual(1366 - 8);
      expect(b.left).toBe(1180 - 4 - 360);
    } finally {
      unA();
      unB();
    }
  });

  it('the item moved by the card’s chips (follow): the place is chosen anew at the item’s new place', async () => {
    let at: Rect = [100, 800, 170, 30];
    const un = registerCardAnchor('m', () => ({ measureInWindow: (cb) => cb(...at) }));
    try {
      const view = await render(tree('m', 'Mo'));
      measureAs(layerRef.current, [0, 60, 1366, 900]);
      measureAs(frame!.cardRef.current, [0, 0, 360, 250]);
      await layout('card', 250);
      await layout('head', 50);
      await content(240);
      expect(styleOf().left).toBe(100 + 170 + 4);
      // the day chip moved it to Sunday
      at = [1180, 800, 170, 30];
      await view.rerender(tree('m', 'So'));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
      const s = styleOf();
      expect(s.left + s.width).toBeLessThanOrEqual(1366 - 8);
      expect(s.left).toBe(1180 - 4 - 360);
    } finally {
      un();
    }
  });
});

describe('no preview while an item is lifted (picture 5, requirement 5)', () => {
  const column: Column = { id: 'col-1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
  // r14-al2 (E51): the context without the tray's filter (it no longer chooses the column) – with revealInTray instead
  const ctx: CalendarCreateContext = { columnIds: ['col-1'], firstId: 'col-1', trayShown: false, openTray: () => undefined, revealInTray: () => undefined, days: ['2026-11-16', '2026-11-17'], trayWeek: '2026-W47', today: '2026-11-16', touch: true };

  beforeEach(() => {
    useAppStore.setState({ columns: [column], items: {}, selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS } });
    dismissCreateSpot();
  });
  afterEach(() => holdCreateSpot(false));

  function useCreate() {
    const ref = useRef<CalendarCreateContext | null>(ctx);
    return useCalendarCreate(() => undefined, ref);
  }

  it('a tap on the free area at the touch shows the preview; during a lift it shows none and the lift discards one', async () => {
    const { result } = await renderHook(() => useCreate());
    await act(async () => result.current.onCreate({ kind: 'time', date: '2026-11-17', minute: 14 * 60 }));
    // the first tap shows the preview
    expect(useCreateSpot.getState().spot).toBeDefined();
    // the lift discards it …
    await act(async () => holdCreateSpot(true));
    expect(useCreateSpot.getState().spot).toBeUndefined();
    // … and a press while the item is lifted brings none back (natively a tap the lift did not cancel)
    await act(async () => result.current.onCreate({ kind: 'range', date: '2026-11-16', timeRangeId: 'tr-1' }));
    expect(useCreateSpot.getState().spot).toBeUndefined();
    // landed: the next tap shows it again
    await act(async () => holdCreateSpot(false));
    await act(async () => result.current.onCreate({ kind: 'time', date: '2026-11-17', minute: 15 * 60 }));
    expect(useCreateSpot.getState().spot).toBeDefined();
  });

  it('a calendar that goes away during a drag leaves no hold behind', async () => {
    const first = await renderHook(() => useCreate());
    await act(async () => holdCreateSpot(true));
    await first.unmount();
    const again = await renderHook(() => useCreate());
    await act(async () => again.result.current.onCreate({ kind: 'time', date: '2026-11-17', minute: 14 * 60 }));
    expect(useCreateSpot.getState().spot).toBeDefined();
  });

  // Sammelrunde Los 1.0.1 (R14-GF5-B5; Leitung 2026-11-18 after N215-3 and N222, as the week board)
  it('a hold released without a pull (the create gesture’s short pull) shows the preview as a tap does and creates nothing; a pulled span creates', async () => {
    const createItem = jest.fn(async (fields: Record<string, unknown>) => ({ ...fields }) as never);
    const real = useAppStore.getState().createItem;
    useAppStore.setState({ createItem: createItem as never });
    try {
      const { result } = await renderHook(() => useCreate());
      // in a range: the preview, nothing created
      await act(async () => result.current.onCreateDrag({ kind: 'range', day: 0, timeRangeId: 'tr-1' }));
      expect(useCreateSpot.getState().spot).toEqual({ kind: 'range', date: '2026-11-16', timeRangeId: 'tr-1' });
      expect(createItem).not.toHaveBeenCalled();
      // a second hold beside the open preview only discards it (as a tap beside, D6)
      await act(async () => result.current.onCreateDrag({ kind: 'time', day: 1, minute: 14 * 60 }));
      expect(useCreateSpot.getState().spot).toBeUndefined();
      expect(createItem).not.toHaveBeenCalled();
      // in the hour grid: the preview, nothing created
      await act(async () => result.current.onCreateDrag({ kind: 'time', day: 1, minute: 14 * 60 }));
      expect(useCreateSpot.getState().spot).toEqual({ kind: 'time', date: '2026-11-17', minute: 14 * 60 });
      expect(createItem).not.toHaveBeenCalled();
      // a pull after the hold draws its span: it creates at once, as before
      await act(async () => dismissCreateSpot());
      await act(async () => result.current.onCreateDrag({ kind: 'span', day: 0, startMin: 9 * 60, endMin: 10 * 60 }));
      expect(createItem).toHaveBeenCalledTimes(1);
    } finally {
      useAppStore.setState({ createItem: real });
    }
  });
});

// r14-ka1 (Auftrag runde14-1.0.2-teil-b Paket KA1, abnahme (h); E12, E13, E14; N215, N224, N235 Ansatz A, Fragen 1 und 2):
// natively (iOS) the ranges stand in a strip of 44 px with their turned short names, the calendar starts by the day width and the
// week can be chosen on the phone too.
describe('r14-ka1: the strip, the start by the day width and the week natively (E12, E14)', () => {
  const column: Column = { id: 'col-1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
  const ranges = [
    { id: 'tr-v', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
    { id: 'tr-n', name: 'Nachmittagsschicht', from: '13:00', to: '17:00', order: 1 },
    { id: 'tr-a', name: 'Abendaktivität', from: '18:00', to: '22:00', order: 2 },
  ];

  beforeEach(() => {
    Dimensions.set({ window: { width: 390, height: 844, scale: 3, fontScale: 1 }, screen: { width: 390, height: 844, scale: 3, fontScale: 1 } });
    calendarMemory.chosen = undefined;
    useAppStore.setState({ columns: [column], items: {}, timeRanges: ranges, selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, timeRangesEnabled: true } });
  });

  async function show(startView: CalendarStartView) {
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <ThemeProvider>
            <Calendar onSelect={() => undefined} startView={startView} areaWidth={390} areaTargetWidth={390} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await act(async () => undefined);
  }

  it('the strip is 44 px at the touch; every band shows its short name and start time turned by −90° (E12, E13)', async () => {
    await show('3day');
    // the band of each range: its full name in the assistive name, its short name drawn
    for (const [name, short] of [
      ['Vormittag', 'Vormittag'],
      ['Nachmittagsschicht', 'Nachmit.'],
      ['Abendaktivität', 'Abendakti.'],
    ]) {
      const band = screen.getByLabelText(new RegExp(`^${name}, `));
      // the short name is drawn (aria-hidden: the band's assistive name says the full one)
      expect(screen.getAllByText(short, { includeHiddenElements: true }).length).toBeGreaterThan(0);
      // the band fills the strip: the first view above it with a width is the axis, 44 px wide
      let up = band.parent;
      while (up && (StyleSheet.flatten(up.props.style) as { width?: number } | undefined)?.width === undefined) up = up.parent;
      expect((StyleSheet.flatten(up!.props.style) as { width?: number }).width).toBe(44);
    }
    const label = screen.getAllByText('Nachmit.', { includeHiddenElements: true })[0].parent!;
    const style = StyleSheet.flatten(label.props.style) as { transform?: { rotate?: string }[] };
    expect(style.transform?.[0]?.rotate).toBe('-90deg');
    expect(screen.getAllByText('13:00', { includeHiddenElements: true }).length).toBeGreaterThan(0);
    expect(rangeStripWidth(true)).toBe(44);
  });

  // r14-bf (P04, KE16; P06): the now line under the elements in both modes, its dot over them; the line under „TAG“ at today
  it.each([true, false])('the now line lies before the day’s elements, its dot after them; today’s all-day cell draws the row’s line (ranges %s)', async (ranged) => {
    const today = todayLocal(new Date());
    useAppStore.setState({
      settings: { ...DEFAULT_SETTINGS, timeRangesEnabled: ranged },
      timeRanges: [{ id: 'tr-ganz', name: 'Ganzer Tag', from: '00:00', to: '23:59', order: 0 }],
      items: { e1: { id: 'e1', title: 'Angebot', columnId: 'col-1', week: isoWeekOf(today), date: today, start: '00:10', end: '23:40', sortKey: 'a0', createdAt: 1, updatedAt: 1 } } as never,
      itemsVersion: useAppStore.getState().itemsVersion + 1,
    });
    await show('3day');
    const line = screen.getAllByTestId('now-line', HIDDEN)[0];
    const body = line.parent!;
    const at = (i: typeof line) => body.children.indexOf(i);
    const dot = screen.getAllByTestId('now-dot', HIDDEN).find((d) => d.parent === body)!;
    const title = screen.getAllByText('Angebot', HIDDEN).find((t) => {
      let up = t.parent;
      while (up && up !== body) up = up.parent;
      return up === body;
    })!;
    let holder = title as unknown as typeof line;
    while (holder.parent !== body) holder = holder.parent!;
    expect(at(line)).toBeLessThan(at(holder));
    expect(at(dot)).toBeGreaterThan(at(holder));
    expect((StyleSheet.flatten(dot.props.style) as { top?: number }).top).toBeCloseTo((StyleSheet.flatten(line.props.style) as { top: number }).top - 3, 5);
    const foot = StyleSheet.flatten(screen.getAllByTestId('all-day-foot', HIDDEN)[0].props.style) as { bottom?: number; height?: number };
    expect(foot).toMatchObject({ bottom: 0, height: 1 });
  });

  it('starts by the day width (E14): 3 days at 390, the week at 844 × 390', async () => {
    expect(calendarStartView({ width: 390, touch: true })).toBe('3day');
    expect(calendarStartView({ width: 844, insetLeft: 47, insetRight: 47, touch: true })).toBe('week');
    await show('3day');
    expect(screen.getByRole('button', { name: '3 Tage' }).props.accessibilityState?.selected).toBe(true);
    expect(screen.getByRole('button', { name: 'Woche' }).props.accessibilityState?.selected).toBe(false);
  });

  it('the week can be chosen on the phone (E14) and the choice holds for the session', async () => {
    await show('3day');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Woche' })));
    await act(async () => undefined);
    expect(calendarMemory.chosen).toBe('week');
    expect(screen.getByRole('button', { name: 'Woche' }).props.accessibilityState?.selected).toBe(true);
  });
});

// r14-kr3 (Auftrag runde14-1.0.2-teil-d Paket KR3, Abnahme (b); E59, SA-K11, N310 „ja“): natively a tap on a day's head in
// „3 Tage“ and „Woche“ opens that day in „Tag“; a chosen place goes, a press that moved is none, „Tag“ has no such press
describe('r14-kr3: the day’s head opens its day natively (E59)', () => {
  const column: Column = { id: 'col-1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
  const today = todayLocal(new Date());

  beforeEach(() => {
    Dimensions.set({ window: { width: 390, height: 844, scale: 3, fontScale: 1 }, screen: { width: 390, height: 844, scale: 3, fontScale: 1 } });
    calendarMemory.chosen = undefined;
    calendarMemory.today = undefined;
    useAppStore.setState({ columns: [column], items: {}, timeRanges: [], selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, timeRangesEnabled: true } });
  });

  async function show(startView: CalendarStartView) {
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <ThemeProvider>
            <Calendar onSelect={() => undefined} startView={startView} areaWidth={390} areaTargetWidth={390} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await act(async () => undefined);
  }

  /** The heads of the shown page that open their day (the neighbouring pages are hidden). */
  const heads = () => screen.queryAllByRole('button', { name: / öffnen$/ });
  const at = (pageX: number, pageY = 20) => ({ nativeEvent: { pageX, pageY } });

  it.each(['3day', 'week'] as const)('%s: a tap on a head shows „Tag“ with that day; a chosen place goes, nothing is created', async (view) => {
    await show(view);
    expect(heads()).toHaveLength(view === 'week' ? 7 : 3);
    // the second day shown – in the week from Monday on, in three days from today on
    const date = view === 'week' ? weekDays(isoWeekOf(today))[1] : addDays(today, 1);
    await act(async () => useCreateSpot.setState({ spot: { kind: 'allDay', date } }));
    const name = dayOpenName(date, date === today);
    await act(async () => fireEvent(screen.getByRole('button', { name }), 'pressIn', at(100)));
    await act(async () => fireEvent.press(screen.getByRole('button', { name }), at(103)));
    await act(async () => undefined);
    expect(calendarMemory.chosen).toBe('day');
    expect(calendarMemory.anchor).toBe(date);
    expect(screen.getByRole('button', { name: 'Tag' }).props.accessibilityState?.selected).toBe(true);
    expect(useCreateSpot.getState().spot).toBeUndefined();
    expect(Object.keys(useAppStore.getState().items)).toHaveLength(0);
    // „Tag“: the head has no action
    expect(heads()).toHaveLength(0);
  });

  // R14-KR3-B2 (G2): after „Tag“ a block kept the day view's width in „Woche“ – its slot took the animated width off, and Reanimated
  // leaves the last value on the view. The style stays and says „auto“ (the mock runs no mapper: this checks that it stays)
  it('a block’s slot: its own width in „Tag“, none of its own in one column – also after „Tag“', async () => {
    function Slot({ full }: { full?: number }) {
      const zero = useSharedValue(0);
      const trayShift = useSharedValue({ pack: '', dx: [], dy: [], src: -1, dst: -1, mark: 0, markShift: 0, rebase: false });
      const drag = { snapKind: zero, snapDay: zero, dockShown: zero, dockSplit: zero, trayShift } as unknown as CalendarDragController;
      return (
        <SectionSlot drag={drag} dayIndex={0} sectionIndex={0} full={full} half={0} itemId="it-slot" pack="" slot={0}>
          <View testID="slot-block" />
        </SectionSlot>
      );
    }
    const width = () => (StyleSheet.flatten(screen.getByTestId('slot-block').parent!.props.style) as { width?: unknown }).width;
    const view = await render(<Slot full={566} />);
    expect(width()).toBe(566);
    await view.rerender(<Slot />);
    expect(width()).toBe('auto');
    await view.rerender(<Slot full={1136} />);
    expect(width()).toBe(1136);
  });

  // R14-KR3-B1: „Tag“ takes the press layer away while it is pressed or hovered – back in „Woche“ the same head is at rest
  it('a head pressed while „Tag“ opens comes back at rest', async () => {
    const theme = makeTheme('deep');
    const head = (open: boolean) => <DayHeader date="2026-11-17" isToday={false} theme={theme} onOpen={open ? () => undefined : undefined} />;
    const tone = () => (StyleSheet.flatten(screen.getByText('DI', { includeHiddenElements: true }).props.style) as { color?: unknown }).color;
    const view = await render(head(true));
    expect(tone()).toBe(theme.c.muted);
    await act(async () => fireEvent(screen.getByRole('button'), 'pressIn', at(100)));
    expect(tone()).toBe(theme.c.ink2);
    await view.rerender(head(false));
    expect(tone()).toBe(theme.c.muted);
    await view.rerender(head(true));
    expect(tone()).toBe(theme.c.muted);
  });

  it('a press that moved 10 px or more opens nothing (a swipe on the head)', async () => {
    await show('week');
    const head = heads()[3];
    await act(async () => fireEvent(head, 'pressIn', at(200)));
    await act(async () => fireEvent.press(head, at(170)));
    expect(calendarMemory.chosen).toBeUndefined();
    expect(heads()).toHaveLength(7);
  });

  it('the press fills the cell out of the flow – 48 px high, nothing in the head moves; today’s name says so', async () => {
    await render(<DayHeader date="2026-11-17" isToday={false} theme={makeTheme('deep')} onOpen={() => undefined} />);
    const press = screen.getByRole('button', { name: 'Dienstag, 17. November öffnen' });
    const style = StyleSheet.flatten(press.props.style) as Record<string, unknown>;
    expect(style).toMatchObject({ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 });
    expect((StyleSheet.flatten(press.parent!.props.style) as { height?: number }).height).toBe(48);
    expect(dayOpenName('2026-11-16', true)).toBe('Heute, Montag, 16. November öffnen');
  });
});

// r14-ka2 (Auftrag runde14-1.0.2-teil-b Paket KA2, Abnahme (g); E15, Frage 3): natively (iOS) the phone's tray is the drawer – its
// handle stands in the phone's bar (topbarInline lead), opens and closes it; the drawer slides by transform only and follows the
// drag controller's `drawerShown`, which a lifted item outside it sets to 0 (the lift's glide away); closed it takes no press and
// is hidden from VoiceOver.
describe('r14-ka2: the drawer natively (E15)', () => {
  const column: Column = { id: 'col-1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
  // the tray shows the shown week's open items – the week of today (the calendar starts there)
  const chips = ['Steuer machen', 'Reifen wechseln'].map((title, i) => ({ id: `tray-${i}`, title, columnId: 'col-1', week: isoWeekOf(todayLocal(new Date())), sortKey: `a${i}`, createdAt: 1, updatedAt: 1 }));

  /** The phone's bar draws the view's lead (as Topbar does). */
  function Lead() {
    const lead = useTopbarInline((s) => s.leads.calendar);
    return <>{lead?.node ?? null}</>;
  }

  beforeEach(() => {
    Dimensions.set({ window: { width: 390, height: 844, scale: 3, fontScale: 1 }, screen: { width: 390, height: 844, scale: 3, fontScale: 1 } });
    calendarMemory.chosen = undefined;
    useAppStore.setState({ columns: [column], items: Object.fromEntries(chips.map((c) => [c.id, c])), timeRanges: [], selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, timeRangesEnabled: true } });
  });

  async function show() {
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <ThemeProvider>
            <Lead />
            <Calendar onSelect={() => undefined} startView="3day" areaWidth={390} areaTargetWidth={390} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await act(async () => undefined);
  }

  it('the handle in the phone’s bar opens the drawer over the grid and closes it; closed it is hidden and takes no press', async () => {
    await show();
    const handle = screen.getByRole('button', { name: /^Ablage ausklappen · 2 offen$/ });
    // closed at the start: no content, the drawer hidden from VoiceOver
    expect(screen.queryByText('Steuer machen')).toBeNull();
    await act(async () => fireEvent.press(handle));
    await act(async () => undefined);
    // open: its head and its chips, the handle says it closes
    expect(screen.getByRole('button', { name: 'Ablage einklappen' })).toBeTruthy();
    expect(screen.getAllByText('Steuer machen', { includeHiddenElements: true }).length).toBeGreaterThan(0);
    const closeHandle = screen.getByRole('button', { name: /^Ablage einklappen · 2 offen$/ });
    await act(async () => fireEvent.press(closeHandle));
    // the content stays while the drawer slides out, then goes
    await act(async () => new Promise((r) => setTimeout(r, 420)));
    expect(screen.queryByText('Steuer machen')).toBeNull();
    expect(screen.getByRole('button', { name: /^Ablage ausklappen · 2 offen$/ })).toBeTruthy();
  });

  // Nachbesserung r14-ks (R14-KS-B5, Abnahme (a); E22, N236): natively
  // neither a block in the grid nor a chip in the drawer shows the grip's dots or a grip to hold – the whole element lifts.
  // r14-gp (E35, N265; L-78): this is the phone (390 × 844) – the corner dots stay away here;
  // r14-gk (E41, N293): from 768 px too (the iPad case below), the calendar carries none in any width
  it('r14-ks: no grip and no dots at a block in the grid and at the chips in the drawer (E22; E35: the phone)', async () => {
    const today = todayLocal(new Date());
    // a block of today's all-day row (the hour grid lays its blocks out only with a measured height, none in Jest)
    const block = { id: 'blk', title: 'Zahnarzt', columnId: 'col-1', week: isoWeekOf(today), date: today, sortKey: 'b0', createdAt: 1, updatedAt: 1 };
    useAppStore.setState((s) => ({ items: { ...s.items, [block.id]: block } }));
    await show();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: /^Ablage ausklappen · 2 offen$/ })));
    await act(async () => undefined);
    // both kinds are drawn (no empty pass): the block in today's column, the chips in the open drawer
    expect(screen.getAllByText('Zahnarzt', HIDDEN).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Steuer machen', HIDDEN).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Reifen wechseln', HIDDEN).length).toBeGreaterThan(0);
    // no 2 × 2 dots anywhere in the calendar
    expect(dotViews(screen.toJSON())).toBe(0);
    expect(screen.queryAllByLabelText(/^(Griff zum Verschieben|Ziehen)$/, HIDDEN)).toHaveLength(0);
  });

  // r14-gk (E41, N293; Abnahme (b); L-78:
  // r14-gp drew them here from 768 px – on the all-day appointment and the drawer's chips at 0.35): at the iPad (820 × 1180, touch)
  // no element of the calendar carries corner dots – an appointment, a task of two lines, the drawer's chips
  it('r14-gk: at the iPad no block of the all-day row and no chip of the drawer carries corner dots (touch from 768)', async () => {
    Dimensions.set({ window: { width: 820, height: 1180, scale: 2, fontScale: 1 }, screen: { width: 820, height: 1180, scale: 2, fontScale: 1 } });
    const today = todayLocal(new Date());
    const week = isoWeekOf(today);
    const event = { id: 'evt', title: 'Zahnarzt', kind: 'event' as const, columnId: 'col-1', week, date: today, sortKey: 'b0', createdAt: 1, updatedAt: 1 };
    // a task of two lines in the week's narrow all-day slot (r14-gp gave it dots in its bottom corner; a one-line task had none)
    const task = { id: 'tsk', title: 'Steuerberater anrufen', columnId: 'col-1', week, date: today, sortKey: 'b1', createdAt: 1, updatedAt: 1 };
    useAppStore.setState((s) => ({ items: { ...s.items, [event.id]: event, [task.id]: task } }));
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <ThemeProvider>
            <Lead />
            <Calendar onSelect={() => undefined} startView="week" areaWidth={820} areaTargetWidth={820} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await act(async () => undefined);
    expect(screen.getAllByText('Zahnarzt', HIDDEN).length).toBeGreaterThan(0);
    // (a narrow block draws its title hyphenated – soft hyphens – or in rows: one text per row)
    expect(screen.getAllByText(/^Steu/, HIDDEN).length).toBeGreaterThan(0);
    // the grid: no dots at any block (before r14-gk: the appointment's)
    expect(dotPlaces(screen.toJSON())).toHaveLength(0);
    expect(dotViews(screen.toJSON())).toBe(0);
    // the drawer open: no dots at its chips either (before r14-gk: each chip beside its circle)
    await act(async () => fireEvent.press(screen.getAllByRole('button', { name: /^Ablage ausklappen/ })[0]));
    await act(async () => undefined);
    expect(screen.getAllByText('Steuer machen', HIDDEN).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Reifen wechseln', HIDDEN).length).toBeGreaterThan(0);
    expect(dotPlaces(screen.toJSON())).toHaveLength(0);
    expect(dotViews(screen.toJSON())).toBe(0);
    // no grip, no new target
    expect(screen.queryAllByLabelText(/^(Griff zum Verschieben|Ziehen)$/, HIDDEN)).toHaveLength(0);
  });

  /** The drawer head: the row that holds the drawer's own „Ablage einklappen“ (its style carries the row's height). */
  function drawerHeadStyle() {
    let node = screen.getByRole('button', { name: 'Ablage einklappen' }).parent;
    while (node && (StyleSheet.flatten(node.props.style) as { height?: number } | undefined)?.height === undefined) node = node.parent;
    return StyleSheet.flatten(node?.props.style) as { height?: number; borderBottomWidth?: number };
  }

  // Nachbesserung r14-ka2 (R14-KA2-B3, G2 „Kanten fluchten“): natively too the drawer's head is as high as the date bar beside it
  // (48 + its line) – its line continues the date bar's
  it('the drawer’s head is 48 + 1 px high – the date bar’s line goes on in it', async () => {
    await show();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: /^Ablage ausklappen · 2 offen$/ })));
    await act(async () => undefined);
    const head = drawerHeadStyle();
    expect(head.height).toBe(49);
    expect(head.borderBottomWidth).toBe(1);
  });

  // Nachbesserung r14-ka2 (R14-KA2-B4, G5): across, lower than 500 px, the drawer's head carries the filter as a symbol (the tray's
  // week in its menu) – no „⋯“, no filter row
  it('across (844 × 390): the filter is the head’s symbol, no „⋯“ and no filter row', async () => {
    Dimensions.set({ window: { width: 844, height: 390, scale: 3, fontScale: 1 }, screen: { width: 844, height: 390, scale: 3, fontScale: 1 } });
    await show();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: /^Ablage ausklappen · 2 offen$/ })));
    await act(async () => undefined);
    expect(drawerHeadStyle().height).toBe(49);
    expect(screen.getAllByRole('button', { name: 'Ablage filtern: Alle Spalten' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /^Woche der Ablage/ })).toBeNull();
  });

  // Nachbesserung r14-ka2 (R14-KA2-G3): at 360 px the handle in the phone's bar shows its symbol alone – „Kalender“ keeps its room;
  // its name keeps the count
  it('at 360 px the handle is its symbol alone; its name keeps the count', async () => {
    Dimensions.set({ window: { width: 360, height: 800, scale: 3, fontScale: 1 }, screen: { width: 360, height: 800, scale: 3, fontScale: 1 } });
    await show();
    const handle = screen.getByRole('button', { name: /^Ablage ausklappen · 2 offen$/ });
    expect(within(handle).queryByText('2')).toBeNull();
    Dimensions.set({ window: { width: 390, height: 844, scale: 3, fontScale: 1 }, screen: { width: 390, height: 844, scale: 3, fontScale: 1 } });
  });

  // (the slide itself – translateX by a spring on the UI thread, following `drawerShown` – the Reanimated mock does not run; the
  // web specs measure it: kalender-schublade.spec.ts, Gate A in the Nachweis)
  it('the drawer’s form natively: over the grid, its width, in at 1; closed (what a lift outside it sets) it takes no press and is hidden', async () => {
    const theme = makeTheme('deep');
    function Probe({ open }: { open: boolean }) {
      const shown = useSharedValue(open ? 1 : 0);
      useEffect(() => {
        shown.value = open ? 1 : 0;
      }, [open, shown]);
      return (
        <TrayHull theme={theme} form="drawer" width={248} open={open} shown={shown}>
          <View testID="drawer-content" />
        </TrayHull>
      );
    }
    const view = await render(<Probe open />);
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    const hull = () => screen.getByTestId('drawer-content', { includeHiddenElements: true }).parent!;
    const tx = () => ((StyleSheet.flatten(hull().props.style) as { transform?: { translateX?: number }[] }).transform ?? []).reduce((s, t) => s + (t.translateX ?? 0), 0);
    expect(tx()).toBe(0);
    const open = StyleSheet.flatten(hull().props.style) as { position?: string; width?: number; pointerEvents?: string };
    expect(open.position).toBe('absolute');
    expect(open.width).toBe(248);
    expect(open.pointerEvents).toBeUndefined();
    // the lift outside the drawer: drawerShown 0 – closed, it takes no press and VoiceOver skips it (it slides beyond the left
    // edge by its width and its shadow's room, DRAWER_SHADOW_ROOM)
    await view.rerender(<Probe open={false} />);
    await act(async () => new Promise((r) => setTimeout(r, 600)));
    expect(DRAWER_SHADOW_ROOM).toBeGreaterThan(0);
    const closed = StyleSheet.flatten(hull().props.style) as { pointerEvents?: string };
    expect(closed.pointerEvents).toBe('none');
    expect(hull().props.accessibilityElementsHidden).toBe(true);
  });
});

// r14-al2 (Auftrag runde14-1.0.2-teil-d Paket AL2, Abnahme (b); E51, E40 (1); N283
// N214-16, SA-K4): natively (iOS) the first
// tap sets the ghost with „Aufgabe“, „Termin“ and the column's chip, the second creates in the chip's column; the head at the touch
// has no create buttons – the one „+“ with its sheet „Neu“ creates.
describe('r14-al2: the chosen place and one way to create natively (E51)', () => {
  const work: Column = { id: 'col-1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
  const sport: Column = { id: 'col-2', name: 'Sport', colorKey: 'green', order: 1, createdAt: 1, updatedAt: 1 };
  const ctx: CalendarCreateContext = { columnIds: ['col-1', 'col-2'], firstId: 'col-1', trayShown: false, openTray: () => undefined, revealInTray: () => undefined, days: ['2026-11-16', '2026-11-17'], trayWeek: '2026-W47', today: '2026-11-16', touch: true };
  let createItem: jest.Mock<(fields: Record<string, unknown>) => Promise<never>>;
  let real: ReturnType<typeof useAppStore.getState>['createItem'];

  beforeEach(() => {
    createItem = jest.fn(async (fields: Record<string, unknown>) => ({ ...fields }) as never);
    real = useAppStore.getState().createItem;
    calendarMemory.lastColumnId = undefined;
    calendarMemory.chosen = undefined;
    useAppStore.setState({ columns: [work, sport], items: {}, timeRanges: [], selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, timeRangesEnabled: false }, createItem: createItem as never });
    dismissCreateSpot();
  });
  afterEach(() => {
    useAppStore.setState({ createItem: real });
    calendarMemory.lastColumnId = undefined;
  });

  const NO_ITEMS: readonly SpotRect[] = [];
  /** The calendar's create hook, one day's ring (the hour grid of Tue 17, 108 px wide – the iPad upright's week) and the bar's layer. */
  function SpotDay({ handle, dayIndex = 1, items = NO_ITEMS }: { handle: RefObject<ReturnType<typeof useCalendarCreate> | null>; dayIndex?: number; items?: readonly SpotRect[] }) {
    const ref = useRef<CalendarCreateContext | null>(ctx);
    const create = useCalendarCreate(() => undefined, ref);
    const body = useRef<View>(null);
    const cell = useRef<View>(null);
    handle.current = create;
    return (
      <ThemeProvider>
        <View ref={cell} testID="cell" />
        <View ref={body} testID="body" style={{ width: 108, height: 1440 }}>
          <CreateSpotPreview date="2026-11-17" dayIndex={dayIndex} place="body" host={body} width={108} pxPerMin={1} height={1440} items={items} />
          <CreateSpotPreview date="2026-11-17" dayIndex={dayIndex} place="allDay" host={cell} width={108} height={60} items={NO_ITEMS} />
        </View>
        <CreateSpotLayer touch left={0} />
      </ThemeProvider>
    );
  }

  /** Jest has no layout: the views are measured where the test says (by their testID; the bar's layer has none). */
  function measureAt(rects: Record<string, { x: number; y: number; width: number; height: number }>) {
    return jest.spyOn(popupFocus, 'anchorOf').mockImplementation((view, done) => {
      const id = (view as unknown as { props?: { testID?: string } } | null)?.props?.testID ?? 'layer';
      done(rects[id] ?? rects.layer, null);
    });
  }

  it('the first tap sets the ghost with the place, „Termin“, „Aufgabe“ and the chip; nothing is created', async () => {
    const handle = createRef<ReturnType<typeof useCalendarCreate>>() as RefObject<ReturnType<typeof useCalendarCreate> | null>;
    await render(<SpotDay handle={handle} />);
    await act(async () => handle.current!.onCreate({ kind: 'time', date: '2026-11-17', minute: 14 * 60 + 5 }));
    expect(screen.getByTestId('createspot')).toBeTruthy();
    // r14-gl3 (G-E3; L-78 with N369, an exception of E31): the ring says „Neuer Eintrag · 14:00“ (the time small behind it),
    // its assistive name „Neuer Eintrag, 14:00, Dienstag“. Before: the place „14:00“ alone
    // R14-GL3-G1 (Sammelrunde „schluss“): the day of 108 px holds not all in one line – „Neuer Eintrag“ over „14:00“, no dot
    const ringText = within(screen.getByTestId('createspot-ring'));
    expect(ringText.getByText(/^Neuer Eintrag/)).toBeTruthy();
    expect(ringText.getByText('\n14:00')).toBeTruthy();
    expect(ringText.queryByText(/·/)).toBeNull();
    expect(ringText.getByLabelText('Neuer Eintrag, 14:00, Dienstag')).toBeTruthy();
    // R14-AL2-L1 (N313; L-78, before: at a clock time the appointment first): „Aufgabe“ left at every place; the appointment
    // still is the kind that fits a clock time
    expect(useCreateSpot.getState().fit).toBe('event');
    expect(screen.getAllByLabelText(/in Arbeit anlegen$/).map((n) => n.props.accessibilityLabel)).toEqual(['Aufgabe in Arbeit anlegen', 'Termin in Arbeit anlegen']);
    expect(screen.getByLabelText('Termin in Arbeit anlegen')).toBeTruthy();
    expect(screen.getByLabelText('Aufgabe in Arbeit anlegen')).toBeTruthy();
    expect(screen.getByLabelText('Spalte: Arbeit')).toBeTruthy();
    // r14-ak (E62): both words and the column's name in the bar, its rows 44 px at the touch, 156 px wide at a 104-px ring, lifted as
    // a menu; the ring the default duration (60 min at 1 px per minute), without a shadow
    const bar = within(screen.getByTestId('createspot'));
    for (const word of ['Aufgabe', 'Termin', 'Arbeit']) expect(bar.getByText(word)).toBeTruthy();
    const termin = StyleSheet.flatten(screen.getByTestId('createspot-event').props.style) as { height?: number };
    expect(termin.height).toBe(44);
    const barStyle = StyleSheet.flatten(screen.getByTestId('createspot').props.style) as { width?: number; boxShadow?: string };
    expect(barStyle.width).toBe(156);
    expect(barStyle.boxShadow).toBeTruthy();
    const ring = StyleSheet.flatten(screen.getByTestId('createspot-ring').props.style) as { height?: number; boxShadow?: string; pointerEvents?: string };
    expect(ring.height).toBe(DEFAULT_SETTINGS.defaultDurationMin);
    expect(ring.boxShadow).toBeUndefined();
    // over an element a press goes through to it
    expect(ring.pointerEvents).toBe('box-none');
    expect(createItem).not.toHaveBeenCalled();
  });

  it('r14-ak (E62): the bar stands under the ring where the views were measured, over it before a block and at the window’s foot; without its ring it goes', async () => {
    Dimensions.set({ window: { width: 820, height: 1180, scale: 2, fontScale: 1 }, screen: { width: 820, height: 1180, scale: 2, fontScale: 1 } });
    const layer = { x: 0, y: 61, width: 820, height: 1119 };
    const base = { layer, cell: { x: 264, y: 170, width: 108, height: 60 }, body: { x: 264, y: 230, width: 108, height: 1440 } };
    const at = (y: number) => ({ ...base, 'createspot-ring': { x: 266, y, width: 104, height: 60 } });
    const place = () => StyleSheet.flatten(screen.getByTestId('createspot').props.style) as { left?: number; top?: number; opacity?: number };
    const measure = measureAt(at(600));
    try {
      const handle = createRef<ReturnType<typeof useCalendarCreate>>() as RefObject<ReturnType<typeof useCalendarCreate> | null>;
      const { rerender } = await render(<SpotDay handle={handle} />);
      await act(async () => handle.current!.onCreate({ kind: 'time', date: '2026-11-17', minute: 370 }));
      // in the layer's own coordinates: under the ring (660 + 4), flush left with it
      expect(place()).toMatchObject({ left: 266, top: 664 - layer.y });
      expect(place().opacity).toBeUndefined();
      // at the window's foot: over the ring (91 px high, 4 px between)
      measureAt(at(1100));
      await act(async () => fireEvent(screen.getByTestId('createspot-ring'), 'layout', { nativeEvent: { layout: { x: 2, y: 0, width: 104, height: 60 } } }));
      expect(place()).toMatchObject({ left: 266, top: 1100 - 4 - 91 - layer.y });
      // a block 10 px under the ring (the day's own list, no search): over it too
      measureAt(at(600));
      await rerender(<SpotDay handle={handle} items={[{ left: 2, right: 106, top: 440, bottom: 500 }]} />);
      await act(async () => undefined);
      expect(place()).toMatchObject({ left: 266, top: 600 - 4 - 91 - layer.y });
      // its day is on no shown page any more: the ring goes and the bar with it
      await rerender(<SpotDay handle={handle} dayIndex={-1} />);
      await act(async () => undefined);
      expect(useCreateSpot.getState().spot).toBeUndefined();
      expect(screen.queryByTestId('createspot')).toBeNull();
      expect(createItem).not.toHaveBeenCalled();
    } finally {
      measure.mockRestore();
    }
  });

  it('r14-ak (E62 „Verwerfen“): another window size discards the place', async () => {
    const handle = createRef<ReturnType<typeof useCalendarCreate>>() as RefObject<ReturnType<typeof useCalendarCreate> | null>;
    await render(<SpotDay handle={handle} />);
    await act(async () => handle.current!.onCreate({ kind: 'time', date: '2026-11-17', minute: 14 * 60 }));
    expect(screen.getByTestId('createspot')).toBeTruthy();
    await act(async () => Dimensions.set({ window: { width: 1180, height: 820, scale: 2, fontScale: 1 }, screen: { width: 1180, height: 820, scale: 2, fontScale: 1 } }));
    expect(useCreateSpot.getState().spot).toBeUndefined();
    expect(screen.queryByTestId('createspot')).toBeNull();
  });

  it('the chip’s choice holds at once; the second tap on „Aufgabe“ creates a task at 14:00 in the chip’s column and remembers it', async () => {
    // Nachbesserung (R14-AL2-B2): the column chosen through its pick and its menu, as a finger does – Jest has no layout, the pick
    // and the ghost are measured where the test says
    const measure = jest.spyOn(popupFocus, 'anchorOf').mockImplementation((_view, done) => done({ x: 600, y: 700, width: 104, height: 44 }, null));
    const handle = createRef<ReturnType<typeof useCalendarCreate>>() as RefObject<ReturnType<typeof useCalendarCreate> | null>;
    await render(<SpotDay handle={handle} />);
    await act(async () => handle.current!.onCreate({ kind: 'time', date: '2026-11-17', minute: 14 * 60 }));
    await act(async () => fireEvent.press(screen.getByLabelText('Spalte: Arbeit')));
    expect(useCreateSpot.getState().menu).toBe(true);
    await act(async () => fireEvent.press(screen.getByLabelText('Sport')));
    expect(screen.getByLabelText('Spalte: Sport')).toBeTruthy();
    expect(calendarMemory.lastColumnId).toBe('col-2');
    measure.mockRestore();
    await act(async () => fireEvent.press(screen.getByLabelText('Aufgabe in Sport anlegen')));
    expect(createItem).toHaveBeenCalledTimes(1);
    const fields = createItem.mock.calls[0][0];
    expect(fields).toMatchObject({ columnId: 'col-2', title: 'Neue Aufgabe', date: '2026-11-17', start: '14:00' });
    expect(fields.kind).toBeUndefined();
    expect(useCreateSpot.getState().spot).toBeUndefined();
    // the next ghost offers the remembered column
    await act(async () => handle.current!.onCreate({ kind: 'time', date: '2026-11-17', minute: 16 * 60 }));
    expect(screen.getByLabelText('Spalte: Sport')).toBeTruthy();
  });

  it('a tap beside the open ghost only discards it (D6: 0 items)', async () => {
    const handle = createRef<ReturnType<typeof useCalendarCreate>>() as RefObject<ReturnType<typeof useCalendarCreate> | null>;
    await render(<SpotDay handle={handle} />);
    await act(async () => handle.current!.onCreate({ kind: 'time', date: '2026-11-17', minute: 14 * 60 }));
    await act(async () => handle.current!.onCreate({ kind: 'time', date: '2026-11-16', minute: 9 * 60 }));
    expect(useCreateSpot.getState().spot).toBeUndefined();
    expect(screen.queryByTestId('createspot')).toBeNull();
    expect(createItem).not.toHaveBeenCalled();
  });

  it('R14-AK-B1: a swipe’s begin lets go of the place, and paging does before the new week is rendered (its ring glided from its bar)', async () => {
    Dimensions.set({ window: { width: 820, height: 1180, scale: 2, fontScale: 1 }, screen: { width: 820, height: 1180, scale: 2, fontScale: 1 } });
    // every pan the calendar builds; its swipes are those that fail up and down beyond a few px
    const pans: PanGesture[] = [];
    const panOf = Gesture.Pan;
    Gesture.Pan = () => {
      const p = panOf();
      pans.push(p);
      return p;
    };
    try {
      await render(
        <GestureHandlerRootView style={{ flex: 1 }}>
          <DragProvider>
            <ThemeProvider>
              <Calendar onSelect={() => undefined} startView="week" areaWidth={820} areaTargetWidth={820} />
            </ThemeProvider>
          </DragProvider>
        </GestureHandlerRootView>,
      );
      await act(async () => undefined);
    } finally {
      Gesture.Pan = panOf;
    }
    interface Built {
      config: { activeOffsetXStart?: number; failOffsetYStart?: number };
      handlers: { onStart?: (e: object) => void; onEnd?: (e: object, success: boolean) => void };
    }
    const swipe = (pans as unknown as Built[]).find((p) => p.config.activeOffsetXStart !== undefined && p.config.failOffsetYStart !== undefined && p.handlers.onStart && p.handlers.onEnd);
    expect(swipe).toBeTruthy();
    const choose = () => act(async () => useCreateSpot.setState({ spot: { kind: 'time', date: '2026-11-17', minute: 14 * 60 }, place: '14:00' }));
    // the begin (also of a swipe that springs back)
    await choose();
    await act(async () => swipe!.handlers.onStart!({}));
    expect(useCreateSpot.getState().spot).toBeUndefined();
    // the page turns: at once, not with the new week's commit (nothing is rendered until the act ends)
    await choose();
    let left: unknown = 'steht noch';
    await act(async () => {
      swipe!.handlers.onEnd!({ velocityX: -2000, translationX: -300 }, true);
      await Promise.resolve();
      await Promise.resolve();
      left = useCreateSpot.getState().spot;
    });
    expect(left).toBeUndefined();
  });

  it('the head at the touch (iPad across, 1366 px) has no create buttons; the one „+“ opens „Neu“ and creates there', async () => {
    Dimensions.set({ window: { width: 1366, height: 1024, scale: 2, fontScale: 1 }, screen: { width: 1366, height: 1024, scale: 2, fontScale: 1 } });
    await render(
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DragProvider>
          <ThemeProvider>
            <Calendar onSelect={() => undefined} startView="week" areaWidth={1366} areaTargetWidth={1366} />
          </ThemeProvider>
        </DragProvider>
      </GestureHandlerRootView>,
    );
    await act(async () => undefined);
    // SA-K4: one way per operation – no „+ Aufgabe“ / „Termin“ in the head, no pair below
    expect(screen.queryByLabelText('Aufgabe anlegen')).toBeNull();
    expect(screen.queryByLabelText('Termin anlegen')).toBeNull();
    const plus = screen.getAllByLabelText('Neu anlegen');
    expect(plus).toHaveLength(1);
    await act(async () => fireEvent.press(plus[0]));
    await act(async () => undefined);
    const sheet = screen.getByTestId('newsheet');
    await act(async () => fireEvent.press(within(sheet).getByText('Sport')));
    await act(async () => fireEvent.press(within(sheet).getByTestId('newsheet-event')));
    expect(createItem).toHaveBeenCalledTimes(1);
    expect(createItem.mock.calls[0][0]).toMatchObject({ columnId: 'col-2', kind: 'event', title: 'Neuer Termin' });
    expect(calendarMemory.lastColumnId).toBe('col-2');
  });
});
