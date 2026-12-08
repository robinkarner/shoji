// r14-gf4 (Auftrag runde14-1.0.1 Paket GF4; Robin N214: „dass das Wochenboard nicht mal beim Menü-Switch in derselben Position
// bleibt“). Natively react-native-screens froze the tab left (freezeOnBlur: React Suspense through react-freeze); coming back,
// React tore down and rebuilt every layout effect of the board in the commit that showed it: every gesture handler dropped and
// created anew, the start anchor scrolled again, and a width of 0 rebuilt the scroll views at offset 0 (diagnosis
// .werkstatt/r16/diagnose/ansichtswechsel, probes A, B and C). Here the real tab layout (src/app/(tabs)/_layout.tsx) runs under
// Expo Router's test router as the iOS app runs it (jest-expo, Platform ios, react-native-screens with its freeze, Gesture
// Handler attaching in layout effects as on the device): Board → Calendar → Board keeps both views as they were. Also here: a
// thaw (react-freeze around a scene, as a frozen tab would get it) does not scroll again (requirement 3), a width of 0 keeps the
// board (requirement 2), a switch ends a title or column name edit without the mark „Tipp daneben“ (requirement 6, Z-6), and the
// costs of the views that stay unfrozen now: renders of hidden views on store changes (requirement 5, numbers in the log).

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Slot } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Profiler, type ReactNode } from 'react';
import { Dimensions, ScrollView } from 'react-native';
import { Freeze } from 'react-freeze';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { create } from 'zustand';

import TabsLayout from '@/app/(tabs)/_layout';
import BoardRoute from '@/app/(tabs)/index';
import CalendarRoute from '@/app/(tabs)/calendar';
import FilesRoute from '@/app/(tabs)/dateien';
import PinboardRoute from '@/app/(tabs)/pinnwand';
import DayPlanRoute from '@/app/(tabs)/tagesplan';
import PhotosRoute from '@/app/(tabs)/fotos';
import { addWeeks, compareWeeks } from '@/core/domain/isoWeek';
import { EMPTY_VIEW_MEMORY } from '@/core/domain/viewMemory';
import type { Item, ViewKey } from '@/core/domain/types';
import { setPerfEnabled } from '@/dev/perfProbe';
import { probeWindowStart, probeWindowStop } from '@/dev/renderProbe';
import { useViewMemory } from '@/ui/app/viewMemory';
import { switchView } from '@/ui/app/viewScene';
import { readWeekOf, resetWeekViews, showWeekIn } from '@/ui/app/weekViews';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { takeDismissKind, useColumnEdit, useColumnsEditor, useTitleEdit } from '@/ui/state/itemUi';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// Expo Router's unstable standard-navigation API (not used by the app) loads an ESM-only package Jest does not transform
jest.mock('standard-navigation', () => ({ createStandardNavigator: () => undefined }));
// On the device navigator.product === 'ReactNative': Gesture Handler's GestureDetector attaches its handlers in a LAYOUT effect
// (useIsomorphicLayoutEffect) – the one a freeze tears down. In Jest navigator.product is unset and it would take useEffect.
jest.mock('react-native-gesture-handler/src/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));
jest.mock('react-native-gesture-handler/lib/commonjs/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));
jest.mock('react-native-gesture-handler/lib/module/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));

// the gesture handler module's calls (the GestureDetector is real, only the native module is a mock)
const calls = { create: 0, drop: 0, attach: 0 };
for (const path of ['react-native-gesture-handler/src/RNGestureHandlerModule', 'react-native-gesture-handler/lib/commonjs/RNGestureHandlerModule', 'react-native-gesture-handler/lib/module/RNGestureHandlerModule']) {
  try {
    const m = jest.requireMock<{ default?: Record<string, unknown> } & Record<string, unknown>>(path);
    const target = (m.default ?? m) as Record<string, unknown>;
    target.createGestureHandler = () => void calls.create++;
    target.dropGestureHandler = () => void calls.drop++;
    target.attachGestureHandler = () => void calls.attach++;
  } catch {
    // variant not resolvable here
  }
}

type ScrollMock = { mock: { calls: unknown[][] }; mockClear: () => void };
const scrollTo = (ScrollView.prototype as unknown as { scrollTo: ScrollMock }).scrollTo;
function zero(): void {
  calls.create = calls.drop = calls.attach = 0;
  scrollTo.mockClear();
}

/** A thaw as react-native-screens gives a frozen tab: react-freeze around the scene's content, switched by the test. */
const useFrozen = create<Partial<Record<ViewKey, boolean>>>(() => ({}));
/** Renders per tab scene (React's Profiler: commits and the time React spent rendering the scene). */
let renders: Partial<Record<ViewKey, { commits: number; ms: number }>> = {};
function scene(view: ViewKey, Route: () => ReactNode) {
  return function Scene() {
    const frozen = useFrozen((f) => !!f[view]);
    return (
      <Freeze freeze={frozen}>
        <Profiler
          id={view}
          onRender={(_id, _phase, actual) => {
            const r = (renders[view] ??= { commits: 0, ms: 0 });
            r.commits++;
            r.ms += actual;
          }}
        >
          <Route />
        </Profiler>
      </Freeze>
    );
  };
}

const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
type Device = { name: string; width: number; height: number };
const IPAD_QUER: Device = { name: 'iPad quer', width: 1180, height: 820 };
const IPAD_HOCH: Device = { name: 'iPad hoch', width: 820, height: 1180 };
const IPHONE: Device = { name: 'iPhone', width: 390, height: 844 };

function TestRoot() {
  const d = Dimensions.get('window');
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: INSETS }}>
        <DragProvider>
          <ThemeProvider>
            <Slot />
          </ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

type Inst = { type: unknown; props: Record<string, unknown>; parent: Inst | null; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const hostScrollViews = (under: Inst = root()) => under.queryAll((i) => i.type === 'RCTScrollView');

/** Every view with an onLayout handler gets the screen's size (minus the bars), as the native layout pass would give it. */
async function layOut(d: Device): Promise<void> {
  const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
  await act(async () => {
    for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: d.width, height: d.height - INSETS.top - INSETS.bottom } } });
  });
}

/** Let effects, store writes and timers of a few frames run inside act. */
async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function show(view: ViewKey, d: Device): Promise<void> {
  await act(async () => switchView(view));
  await settle();
  await layOut(d);
  await settle();
}

/**
 * The app as the iOS build runs it at `d`: the real tab layout with the six views (r14-ph), the board first; then every view in `visits`
 * once (each mounts on its first visit, lazy) and back to the board.
 */
async function mountApp(d: Device, visits: ViewKey[] = []): Promise<void> {
  Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
  useViewMemory.setState(EMPTY_VIEW_MEMORY, true);
  resetWeekViews();
  useFrozen.setState({}, true);
  // the test router turns the fake timers on for its own clock; the store (fake-indexeddb) and the scenes need real ones
  await renderRouter(
    {
      _layout: TestRoot,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': scene('board', BoardRoute),
      '(tabs)/tagesplan': scene('dayplan', DayPlanRoute),
      '(tabs)/calendar': scene('calendar', CalendarRoute),
      '(tabs)/pinnwand': scene('canvas', PinboardRoute),
      '(tabs)/dateien': scene('library', FilesRoute),
      // r14-ph (ME20): the sixth view
      '(tabs)/fotos': scene('photos', PhotosRoute),
    },
    { initialUrl: '/' },
  );
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
  jest.useRealTimers();
  await settle();
  await layOut(d);
  await settle();
  for (const v of visits) await show(v, d);
  if (visits.length > 0) await show('board', d);
}

async function unmountApp(): Promise<void> {
  await screen.unmount();
  await settle(5);
}

/** An item of the current week in its first visible column (it stands in the board's first rows and in the calendar). */
function itemOfThisWeek(): Item {
  const s = useAppStore.getState();
  const ids = Object.keys(s.items).sort();
  const id = ids.find((i) => s.items[i].week === s.currentWeek && s.items[i].doneAt === undefined &&!s.settings.hiddenColumnIds.includes(s.items[i].columnId)) ?? ids[0];
  return s.items[id];
}

const original = Dimensions.get('window');
beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('view-switch')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
});
beforeEach(() => {
  takeDismissKind();
  zero();
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});

describe('view switch natively (iOS, the real tab layout)', () => {
  for (const d of [IPAD_QUER, IPAD_HOCH, IPHONE]) {
    it(`Board → Kalender → Board keeps both views as they were – no gesture handler dropped or created, no scroll set: ${d.name}`, async () => {
      await mountApp(d, ['calendar']);
      const scrollsBefore = hostScrollViews();
      zero();
      const t0 = performance.now();
      await show('calendar', d);
      await show('board', d);
      await show('calendar', d);
      await show('board', d);
      // R14-GF4-B2: the same host scroll views, not only as many (a remount makes new instances)
      const scrollsAfter = hostScrollViews();
      const same = scrollsAfter.length === scrollsBefore.length && scrollsAfter.every((s, i) => s === scrollsBefore[i]);
      const after = { ...calls, scrollTo: scrollTo.mock.calls.map((c) => c[0]), scrollViews: scrollsAfter.length, same };
      console.log(`[wechsel] ${d.name}: vier Wechsel ${Math.round(performance.now() - t0)} ms (mit je 30 ms Pause ×2), ${JSON.stringify(after)}`);
      await unmountApp();
      expect(after).toEqual({ create: 0, drop: 0, attach: 0, scrollTo: [], scrollViews: scrollsBefore.length, same: true });
    }, 60_000);
  }

  // r14-ph (ME20): the photos page too
  it('no view freezes on blur (E2): switching through all six views drops and creates no gesture handler', async () => {
    await mountApp(IPAD_QUER, ['dayplan', 'calendar', 'canvas', 'library', 'photos']);
    zero();
    for (const v of ['canvas', 'calendar', 'library', 'photos', 'dayplan', 'board'] as const) await show(v, IPAD_QUER);
    const after = { ...calls };
    await unmountApp();
    expect(after).toEqual({ create: 0, drop: 0, attach: 0 });
  }, 60_000);

  it('a thaw does not scroll again: the start anchor and „Start 07:00“ run once per real change (requirement 3)', async () => {
    await act(async () => useAppStore.getState().updateSettings({ timeRangesEnabled: false }));
    await mountApp(IPAD_QUER, ['calendar']);
    zero();
    for (const v of ['board', 'calendar'] as const) {
      await act(async () => useFrozen.setState({ [v]: true }));
      await settle();
      await act(async () => useFrozen.setState({ [v]: false }));
      await settle();
    }
    const after = scrollTo.mock.calls.map((c) => c[0]);
    await unmountApp();
    await act(async () => useAppStore.getState().updateSettings({ timeRangesEnabled: true }));
    expect(after).toEqual([]);
  }, 60_000);

  it('a board width of 0 (hidden or detached) keeps its layout and scroll views; the width back sets nothing (requirement 2, probe C)', async () => {
    // only the board is mounted: its two scroll views; its root is the nearest view above them with onLayout
    await mountApp(IPAD_QUER);
    let boardRoot = hostScrollViews().find((i) => i.props.horizontal !== true && typeof i.props.onScrollBeginDrag === 'function')!;
    while (boardRoot.parent && typeof boardRoot.props.onLayout !== 'function') boardRoot = boardRoot.parent;
    const onLayout = boardRoot.props.onLayout as (e: unknown) => void;
    const before = hostScrollViews(boardRoot);
    zero();
    await act(async () => onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 0, height: 0 } } }));
    await settle();
    const atZero = hostScrollViews(boardRoot).length;
    await act(async () => onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: IPAD_QUER.width, height: IPAD_QUER.height - INSETS.top - INSETS.bottom } } }));
    await settle();
    // R14-GF4-B2: the same two host scroll views as before (instances, not only their number)
    const scrollsAfter = hostScrollViews(boardRoot);
    const same = scrollsAfter.length === before.length && scrollsAfter.every((s, i) => s === before[i]);
    const after = { ...calls, scrollTo: scrollTo.mock.calls.length, scrollViews: scrollsAfter.length, atZero, same };
    await unmountApp();
    expect(before).toHaveLength(2);
    expect(after).toEqual({ create: 0, drop: 0, attach: 0, scrollTo: 0, scrollViews: 2, atZero: 2, same: true });
  }, 60_000);

  it('a switch ends and saves the title typed in a card, without the mark „Tipp daneben“ (requirement 6, Z-6)', async () => {
    await mountApp(IPAD_QUER, ['calendar']);
    const item = itemOfThisWeek();
    await act(async () => useTitleEdit.getState().start(item.id));
    await settle();
    const field = screen.getByDisplayValue(item.title);
    await act(async () => fireEvent.changeText(field, 'Titel beim Wechsel'));
    // in the switch's own step, before React renders it: saved and ended
    let atSwitch: unknown;
    await act(async () => {
      switchView('calendar');
      atSwitch = { title: useAppStore.getState().items[item.id]?.title, editing: useTitleEdit.getState().editingId };
    });
    await settle();
    // natively UIKit takes the focus from the field of the detached view a moment later: that blur must find the edit ended
    const still = screen.queryAllByDisplayValue('Titel beim Wechsel', { includeHiddenElements: true })[0];
    if (still) await act(async () => fireEvent(still, 'blur', { nativeEvent: {} }));
    await settle();
    const after = { title: useAppStore.getState().items[item.id]?.title, editing: useTitleEdit.getState().editingId, mark: takeDismissKind() };
    await unmountApp();
    expect(atSwitch).toEqual({ title: 'Titel beim Wechsel', editing: undefined });
    expect(after).toEqual({ title: 'Titel beim Wechsel', editing: undefined, mark: undefined });
  }, 60_000);

  it('a switch ends and saves a column name being typed, without the mark „Tipp daneben“ (requirement 6, Z-6)', async () => {
    await mountApp(IPAD_QUER, ['calendar']);
    const s = useAppStore.getState();
    const column = s.columns.find((c) => !s.settings.hiddenColumnIds.includes(c.id))!;
    await act(async () => useColumnEdit.getState().start(column.id));
    await settle();
    const field = screen.getByLabelText(`Spalte ${column.name} umbenennen`);
    await act(async () => fireEvent(field, 'focus', { nativeEvent: {} }));
    await act(async () => fireEvent.changeText(field, 'Spalte beim Wechsel'));
    await show('calendar', IPAD_QUER);
    // the late blur of the detached field (natively UIKit), if the field is still there
    const still = screen.queryAllByDisplayValue('Spalte beim Wechsel', { includeHiddenElements: true })[0];
    if (still) await act(async () => fireEvent(still, 'blur', { nativeEvent: {} }));
    await settle();
    const after = {
      name: useAppStore.getState().columns.find((c) => c.id === column.id)?.name,
      editing: useColumnEdit.getState().editingId,
      mark: takeDismissKind(),
    };
    await unmountApp();
    expect(after).toEqual({ name: 'Spalte beim Wechsel', editing: undefined, mark: undefined });
  }, 60_000);

  it('a switch saves the name typed in a field of the columns mode, without the mark (requirement 6, Z-6)', async () => {
    await mountApp(IPAD_QUER, ['calendar']);
    const s = useAppStore.getState();
    const column = s.columns.find((c) => !s.settings.hiddenColumnIds.includes(c.id))!;
    await act(async () => useColumnsEditor.getState().setActive(true));
    await settle();
    const field = screen.getByLabelText(`Spaltenname ${column.name}`);
    await act(async () => fireEvent(field, 'focus', { nativeEvent: {} }));
    await act(async () => fireEvent.changeText(field, 'Modus beim Wechsel'));
    let atSwitch: string | undefined;
    await act(async () => {
      switchView('calendar');
      atSwitch = useAppStore.getState().columns.find((c) => c.id === column.id)?.name;
    });
    await settle();
    const still = screen.queryAllByDisplayValue('Modus beim Wechsel', { includeHiddenElements: true })[0];
    if (still) await act(async () => fireEvent(still, 'blur', { nativeEvent: {} }));
    await settle();
    const after = { name: useAppStore.getState().columns.find((c) => c.id === column.id)?.name, mode: useColumnsEditor.getState().active, mark: takeDismissKind() };
    await show('board', IPAD_QUER);
    const back = useColumnsEditor.getState().active;
    await act(async () => useColumnsEditor.getState().setActive(false));
    await unmountApp();
    expect(atSwitch).toBe('Modus beim Wechsel');
    // the mode is the board's own: parked while the calendar is shown, back with the board (viewMemory.ts)
    expect({ ...after, back }).toEqual({ name: 'Modus beim Wechsel', mode: false, mark: undefined, back: true });
  }, 60_000);

  it('costs of the unfrozen views: no hidden screen or container renders for the shown view’s selection, none in a cascade for data (requirement 5)', async () => {
    await mountApp(IPAD_QUER, ['dayplan', 'calendar', 'canvas', 'library']);
    const item = itemOfThisWeek();
    const s = useAppStore.getState();
    const other = s.columns.find((c) => c.id !== item.columnId && !s.settings.hiddenColumnIds.includes(c.id))!;
    const changes: [string, () => Promise<unknown> | void][] = [
      ['Auswahl', () => useAppStore.getState().select(item.id)],
      ['Auswahl aufheben', () => useAppStore.getState().select(undefined)],
      ['Titel', () => useAppStore.getState().applyAction('Titel geändert', [{ itemId: item.id, before: { title: item.title }, after: { title: `${item.title} 2` } }])],
      ['Erledigt', () => useAppStore.getState().toggleItemDone(item.id)],
      ['Woche vor', () => useAppStore.getState().moveItem(item.id, { kind: 'week', week: addWeeks(item.week, 1) })],
      ['Spalte', () => useAppStore.getState().moveItem(item.id, { kind: 'column', columnId: other.id })],
      ['Neu', () => useAppStore.getState().createItem({ title: 'Neu beim Messen', columnId: item.columnId, week: item.week })],
    ];
    setPerfEnabled(true);
    const rows: Record<string, { scenes: typeof renders; components: Record<string, number> }> = {};
    for (const [label, run] of changes) {
      renders = {};
      probeWindowStart(label);
      await act(async () => {
        await run();
      });
      await settle();
      rows[label] = { scenes: renders, components: probeWindowStop() };
    }
    setPerfEnabled(false);
    await unmountApp();
    const hidden: ViewKey[] = ['dayplan', 'calendar', 'canvas', 'library'];
    const cell = (x?: { commits: number; ms: number }) => (x ? `${x.commits}× ${x.ms.toFixed(1)} ms` : '0');
    const table = Object.entries(rows).map(([label, r]) => {
      const sum = hidden.reduce((a, v) => ({ commits: a.commits + (r.scenes[v]?.commits ?? 0), ms: a.ms + (r.scenes[v]?.ms ?? 0) }), { commits: 0, ms: 0 });
      return { label, board: cell(r.scenes.board), ...Object.fromEntries(hidden.map((v) => [v, cell(r.scenes[v])])), verborgen: cell(sum), components: r.components };
    });
    console.log(`[kosten] ${JSON.stringify(table, null, 1)}`);
    // the shown view's selection: the board renders (counter case); the hidden views' screens and containers do not (each keeps
    // its own selection, useOwnItemId in viewMemory.ts) – only small parts that read the selection (a calendar block)
    // r14-tp2: the day plan of 1.1 – its screen, page and head (DayPlanLive, DayPage, DayHeader)
    const roots = ['CalendarScreen', 'Calendar', 'DayColumn', 'PinnwandScreen', 'CanvasSurface', 'DateienScreen', 'DayPlanScreen', 'DayPlanLive', 'DayPage', 'DayHeader'];
    for (const label of ['Auswahl', 'Auswahl aufheben']) {
      expect([label, rows[label].components.BoardScreen ?? 0]).toEqual([label, expect.any(Number)]);
      expect(rows[label].components.BoardScreen ?? 0).toBeGreaterThan(0);
      for (const n of roots) expect([label, n, rows[label].components[n] ?? 0]).toEqual([label, n, 0]);
    }
    // r14-tp2 (Paket TP2 requirement 6): a hidden day plan renders 0 times for a change of data on the board – the counter case in the
    // same window: the shown board's scene commits
    for (const label of ['Titel', 'Erledigt', 'Woche vor', 'Spalte', 'Neu']) {
      expect([label, rows[label].scenes.board?.commits ?? 0]).toEqual([label, expect.any(Number)]);
      expect(rows[label].scenes.board?.commits ?? 0).toBeGreaterThan(0);
      for (const n of ['DayPlanLive', 'DayPage', 'DayHeader']) expect([label, n, rows[label].components[n] ?? 0]).toEqual([label, n, 0]);
    }
    // a change of data: no hidden view renders in a cascade (measured at most 5 commits, the pinboard for a title on a card)
    for (const [label, r] of Object.entries(rows)) for (const v of hidden) expect([label, v, (r.scenes[v]?.commits ?? 0) <= 6]).toEqual([label, v, true]);
  }, 120_000);
});

// r14-wo (Auftrag runde14-1.0.2-teil-a, Paket WO, requirement 6 (c); Robin N224 question 10 „Ich würde es synken“, E5): the week in
// view goes along – a switch with another week jumps (the board's hidden scroll view gets the new offset, the calendar and the
// phone's board their week), with the same week nothing moves (no scrollTo, GF4).
describe('view switch natively: the week goes along (r14-wo)', () => {
  const pressAll = async (label: string, times: number) => {
    for (let i = 0; i < times; i++) {
      await act(async () => fireEvent.press(screen.getAllByLabelText(label)[0]));
      await settle();
    }
  };
  const calls0 = () => scrollTo.mock.calls.map((c) => c[0] as { y?: number; animated?: boolean });

  it('iPad quer: calendar on KW+2 → board jumps there at once (no glide); the same week back and forth sets no scroll', async () => {
    await mountApp(IPAD_QUER, ['calendar']);
    const current = useAppStore.getState().currentWeek;
    await show('calendar', IPAD_QUER);
    const calStart = readWeekOf('calendar');
    await pressAll('Woche vor', 2);
    const calPaged = readWeekOf('calendar');
    zero();
    await show('board', IPAD_QUER);
    const jump = { board: readWeekOf('board'), scrolls: calls0() };
    zero();
    await show('calendar', IPAD_QUER);
    await show('board', IPAD_QUER);
    const same = { board: readWeekOf('board'), calendar: readWeekOf('calendar'), scrolls: calls0().length };
    await unmountApp();
    expect({ calStart, calPaged }).toEqual({ calStart: current, calPaged: addWeeks(current, 2) });
    expect(jump.board).toBe(addWeeks(current, 2));
    expect(jump.scrolls.length).toBeGreaterThan(0);
    for (const s of jump.scrolls) expect(s).toEqual(expect.objectContaining({ animated: false, y: expect.any(Number) }));
    expect(jump.scrolls[0].y).toBeGreaterThan(0);
    expect(same).toEqual({ board: addWeeks(current, 2), calendar: addWeeks(current, 2), scrolls: 0 });
  }, 60_000);

  it('iPad quer: calendar on KW−55 (before the board’s rows) and KW+49 (near their end) → the board has the week on top; back the calendar stays (R14-WO-B1, B2)', async () => {
    await mountApp(IPAD_QUER, ['calendar']);
    const current = useAppStore.getState().currentWeek;
    const seen: Record<string, unknown> = {};
    for (const n of [-55, 49]) {
      const week = addWeeks(current, n);
      await show('calendar', IPAD_QUER);
      // the calendar shows that week (its own way of taking a week – as 55 presses of „Woche zurück“ would page it)
      await act(async () => showWeekIn('calendar', week));
      await settle();
      const calendar = readWeekOf('calendar');
      zero();
      await show('board', IPAD_QUER);
      const s = useAppStore.getState();
      const scrolls = calls0();
      seen[n] = { calendar, board: readWeekOf('board'), inRows: compareWeeks(s.loadedFrom, week) <= 0 && compareWeeks(week, s.loadedTo) < 0, last: scrolls.at(-1) };
      await show('calendar', IPAD_QUER);
      seen[`${n} back`] = readWeekOf('calendar');
    }
    await unmountApp();
    // KW−55: the rows widen to it in the switch's step – the board's first row, set on top at once. r14-hw (SA-N3, L-78): the rows in
    // view then stand at the start of the loaded weeks – the window grows by a block above them and the week keeps its place on top
    // (before: scrolled to 0 and stayed the first row); the board's week in view is it either way
    expect(seen[-55]).toEqual({ calendar: addWeeks(current, -55), board: addWeeks(current, -55), inRows: true, last: expect.objectContaining({ y: expect.any(Number), animated: false }) });
    expect(seen['-55 back']).toBe(addWeeks(current, -55));
    // KW+49: the rows reach past it, the board's week in view is it (before: 8 weeks earlier, and the calendar went back with it)
    expect(seen[49]).toEqual({ calendar: addWeeks(current, 49), board: addWeeks(current, 49), inRows: true, last: expect.objectContaining({ y: expect.any(Number), animated: false }) });
    expect((seen[49] as { last: { y: number } }).last.y).toBeGreaterThan(0);
    expect(seen['49 back']).toBe(addWeeks(current, 49));
  }, 60_000);

  it('iPhone: the phone’s board on KW+2 → the calendar (first visit and mounted) shows KW+2; back with the same week nothing moves', async () => {
    await mountApp(IPHONE);
    const current = useAppStore.getState().currentWeek;
    await pressAll('Folgewoche', 2);
    // first visit: the calendar mounts in the week handed over (its arrival)
    await show('calendar', IPHONE);
    const firstVisit = readWeekOf('calendar');
    zero();
    await show('board', IPHONE);
    const back = { board: readWeekOf('board'), scrolls: calls0().length };
    // mounted: the board one week further, the calendar follows; and back the board stays
    await pressAll('Folgewoche', 1);
    await show('calendar', IPHONE);
    const mounted = readWeekOf('calendar');
    await show('board', IPHONE);
    const stays = readWeekOf('board');
    await unmountApp();
    expect(firstVisit).toBe(addWeeks(current, 2));
    expect(back).toEqual({ board: addWeeks(current, 2), scrolls: 0 });
    expect(mounted).toBe(addWeeks(current, 3));
    expect(stays).toBe(addWeeks(current, 3));
  }, 60_000);
});
