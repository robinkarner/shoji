// The element panel beside the board in the app (r14-gl1, Auftrag runde14-1.1-grundlagen Paket GL1 requirements 3, 5 and 6; G-E7;
// N367
// and). The iOS app as
// jest-expo runs it – the real tab layout, the iPad across (1180 × 820) and upright (820 × 1180), four columns (the standard seed),
// the panel on the right and on the left:
// - one layout of the board per opening, stage change and closing, with the end width – the board takes its width from the window
//   less the safe sides and the panel in the commit that opens the panel; its onLayout afterwards (what Yoga gives it) is only a
//   check and lays out nothing (before: 1564 − 384 first, the right width only after onLayout – two layouts, the panel over the
//   right columns in between; the study's probe .werkstatt/r26-analyse/layout/jest/probe.log);
// - renders per element id (renderProbe keys): no card renders but the tapped (closed) one, Card at most 2 and CardView at most 3
//   in sum (before: 179 each, `sideways` was a prop of every card); counter case in the same run: a card whose title changes renders;
//   a CardView whose meta line changes its level at the new column width renders by design (r14-zz KE15: „heute“/„morgen“ is longer
//   than the weekday, so which cards cross a level depends on today's date) – only those, counted through useBoardLineLevel;
// - the calendar (requirement 6): with the panel in the flow (1366 × 1024) its day columns have their end width in the commit that
//   opens the panel, and the calendar's onLayout afterwards changes nothing.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Slot } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import TabsLayout from '@/app/(tabs)/_layout';
import BoardRoute from '@/app/(tabs)/index';
import CalendarRoute from '@/app/(tabs)/calendar';
import FilesRoute from '@/app/(tabs)/dateien';
import PinboardRoute from '@/app/(tabs)/pinnwand';
import DayPlanRoute from '@/app/(tabs)/tagesplan';
import PhotosRoute from '@/app/(tabs)/fotos';
import { EMPTY_VIEW_MEMORY } from '@/core/domain/viewMemory';
import { setPerfEnabled } from '@/dev/perfProbe';
import { probeWindowKeyed, probeWindowStart, probeWindowStop } from '@/dev/renderProbe';
import { useViewMemory } from '@/ui/app/viewMemory';
import { switchView } from '@/ui/app/viewScene';
import { resetWeekViews } from '@/ui/app/weekViews';
import { openDetailsFor } from '@/ui/calendar/detailCardState';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { setPanelSide } from '@/ui/state/panelSidePref';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

/** Every layout the board computes: the window it lays out for (board + panel), the panel, the column width. */
type LayoutRow = { vw: number; panel: number; col: number; columns: number };
const layouts: LayoutRow[] = [];
jest.mock('@/core/layout/boardLayout', () => {
  const actual = jest.requireActual<typeof import('@/core/layout/boardLayout')>('@/core/layout/boardLayout');
  return {
    ...actual,
    computeBoardLayout: (input: Parameters<typeof actual.computeBoardLayout>[0]) => {
      const r = actual.computeBoardLayout(input);
      (globalThis as unknown as { __boardLayouts?: LayoutRow[] }).__boardLayouts?.push({ vw: input.viewportWidth, panel: input.inspectorWidth, col: r.columnWidth, columns: input.columns.length });
      return r;
    },
  };
});
(globalThis as unknown as { __boardLayouts: LayoutRow[] }).__boardLayouts = layouts;

/** Cards whose meta-line level changed in the current step (the reason a CardView renders without its Card, r14-zz KE15). */
type LevelProbe = { last: Map<string, number>; changed: Set<string> };
jest.mock('@/ui/board/shownTitles', () => {
  const actual = jest.requireActual<typeof import('@/ui/board/shownTitles')>('@/ui/board/shownTitles');
  return {
    ...actual,
    useBoardLineLevel: (id: string | undefined, fallback: number, choose: (titleWidth: number) => number) => {
      const level = actual.useBoardLineLevel(id, fallback, choose);
      const g = globalThis as unknown as { __lineLevels?: LevelProbe };
      if (id !== undefined && g.__lineLevels) {
        const prev = g.__lineLevels.last.get(id);
        if (prev !== undefined && prev !== level) g.__lineLevels.changed.add(id);
        g.__lineLevels.last.set(id, level);
      }
      return level;
    },
  };
});
const lineLevels: LevelProbe = { last: new Map(), changed: new Set() };
(globalThis as unknown as { __lineLevels: LevelProbe }).__lineLevels = lineLevels;

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('standard-navigation', () => ({ createStandardNavigator: () => undefined }));
jest.mock('react-native-gesture-handler/src/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));
jest.mock('react-native-gesture-handler/lib/commonjs/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));
jest.mock('react-native-gesture-handler/lib/module/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));

const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
type Device = { name: string; width: number; height: number };
const IPAD_QUER: Device = { name: 'iPad quer', width: 1180, height: 820 };
const IPAD_HOCH: Device = { name: 'iPad hoch', width: 820, height: 1180 };
/** The large iPad across: the calendar's panel stands in the flow from 1328 px. */
const IPAD_GROSS: Device = { name: 'iPad 13 quer', width: 1366, height: 1024 };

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

async function settle(ms = 40): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** Every view with an onLayout gets the screen less the bars – the native layout pass before any panel opens. */
async function layOutAll(d: Device): Promise<void> {
  const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
  await act(async () => {
    for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: d.width, height: d.height - INSETS.top - INSETS.bottom } } });
  });
}

/** The board's root: the view with onLayout around its vertical scroll view. */
function boardRoot(): Inst {
  const scroll = root().queryAll((i) => i.type === 'RCTScrollView' && i.props.horizontal !== true && typeof i.props.onScrollBeginDrag === 'function')[0];
  let r = scroll;
  while (r.parent && typeof r.props.onLayout !== 'function') r = r.parent;
  return r;
}

/** What Yoga gives the board after a commit: the window less the safe sides and the panel beside it. */
async function boardLayout(width: number, d: Device): Promise<void> {
  const on = boardRoot().props.onLayout as (e: unknown) => void;
  await act(async () => on({ nativeEvent: { layout: { x: 0, y: 0, width, height: d.height - INSETS.top - INSETS.bottom } } }));
}

/** The in-flow hull as rendered (DetailsSide: overflow hidden, height 100 %, a numeric width > 0), or undefined. */
function hullHost(): { host: Inst; width: number } | undefined {
  for (const v of root().queryAll((i) => i.type === 'View')) {
    const merged = Object.assign({}, ...([] as unknown[]).concat(v.props.style as unknown).flat(4).filter(Boolean)) as Record<string, unknown>;
    if (merged.overflow === 'hidden' && merged.height === '100%' && typeof merged.width === 'number' && merged.width > 0) return { host: v, width: merged.width };
  }
  return undefined;
}

const hullWidth = (): number => hullHost()?.width ?? 0;

async function mountApp(d: Device): Promise<void> {
  Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
  useViewMemory.setState(EMPTY_VIEW_MEMORY, true);
  resetWeekViews();
  await renderRouter(
    {
      _layout: TestRoot,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': BoardRoute,
      '(tabs)/tagesplan': DayPlanRoute,
      '(tabs)/calendar': CalendarRoute,
      '(tabs)/pinnwand': PinboardRoute,
      '(tabs)/dateien': FilesRoute,
      '(tabs)/fotos': PhotosRoute,
    },
    { initialUrl: '/' },
  );
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
  jest.useRealTimers();
  await settle();
  await layOutAll(d);
  await settle();
}

/** Open items of the current week in shown columns, sorted by id. */
function itemsOfThisWeek(): string[] {
  const s = useAppStore.getState();
  return Object.keys(s.items)
    .sort()
    .filter((i) => s.items[i].week === s.currentWeek && s.items[i].doneAt === undefined && !s.settings.hiddenColumnIds.includes(s.items[i].columnId));
}

type Step = { layouts: LayoutRow[]; renders: Record<string, number>; cardIds: string[]; cardViewIds: string[]; lineChanged: string[]; hull: number };

/** One act in a render window: the board's layouts and the renders (per name and per card id) until Yoga's onLayout has come. */
async function step(fn: () => void, yoga: (hull: number) => number, d: Device): Promise<Step> {
  layouts.length = 0;
  lineLevels.changed.clear();
  probeWindowStart('schritt');
  await act(async () => fn());
  await settle(80);
  const hull = hullWidth();
  await boardLayout(yoga(hull), d);
  await settle(80);
  const renders = probeWindowStop();
  const keyed = probeWindowKeyed();
  return { layouts: layouts.splice(0, layouts.length), renders, cardIds: Object.keys(keyed.Card ?? {}), cardViewIds: Object.keys(keyed.CardView ?? {}), lineChanged: [...lineLevels.changed], hull };
}

const original = Dimensions.get('window');
beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('leiste-breite')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
  setPerfEnabled(true);
});
afterAll(() => {
  setPerfEnabled(false);
  Dimensions.set({ window: original, screen: original });
});

/**
 * The renders of one opening, closing or stage change: only `allowed` cards, Card at most 2 and CardView at most 3 in sum. A CardView
 * whose meta-line level changed in the step may render besides (once each; its Card must not).
 */
function expectOnlyCards(s: Step, allowed: string[], what: string): void {
  const card = s.renders.Card ?? 0;
  const lineOnly = s.lineChanged.filter((id) => !allowed.includes(id));
  const view = (s.renders.CardView ?? 0) - lineOnly.length;
  if (lineOnly.length > 0) console.log(`[leiste] ${what}: Zeile neu bei ${lineOnly.join(', ')}`);
  expect({ what, others: s.cardIds.filter((id) => !allowed.includes(id)), viewOthers: s.cardViewIds.filter((id) => !allowed.includes(id) && !lineOnly.includes(id)), cardAtMost2: card <= 2, cardViewAtMost3: view <= 3 }).toEqual({
    what,
    others: [],
    viewOthers: [],
    cardAtMost2: true,
    cardViewAtMost3: true,
  });
}

describe('the board beside the panel in the app: one layout with the end width, no card renders but the tapped one', () => {
  for (const d of [IPAD_QUER, IPAD_HOCH]) {
    for (const side of ['right', 'left'] as const) {
      it(`${d.name}, panel ${side}: open, stage change, close`, async () => {
        await mountApp(d);
        await act(async () => setPanelSide('board', side));
        await settle();
        const [a] = itemsOfThisWeek();
        const yogaOpen = (hull: number) => d.width - INSETS.left - INSETS.right - hull;
        // open: the selection (a tap on a card)
        const open = await step(() => useAppStore.getState().select(a), yogaOpen, d);
        const panel = open.hull;
        // the panel stands in the flow; one layout with the end width (the window = board + panel), four columns
        expect(panel).toBeGreaterThan(0);
        expect({ step: `${d.name} ${side} open`, layouts: open.layouts }).toEqual({ step: `${d.name} ${side} open`, layouts: [expect.objectContaining({ vw: d.width, panel, columns: 4 })] });
        expectOnlyCards(open, [a], 'open');
        // the stage switch „Leiste breiter“: across one layout for the wider panel; upright compact „wide“ lies over the board,
        // which keeps the narrow room – no layout at all
        // 1.1-WN-GP1: upright compact the switch is „Vollbild“ / „Vollbild beenden“ (the whole view)
        const wider = screen.queryAllByLabelText(/^(Leiste breiter|Vollbild)$/);
        expect(wider.length).toBeGreaterThan(0);
        const wide = await step(() => fireEvent.press(wider[0]), (hull) => d.width - (hull >= d.width ? panel : hull), d);
        const wideWant = wide.hull >= d.width ? [] : [expect.objectContaining({ vw: d.width, panel: wide.hull })];
        expect({ step: `${d.name} ${side} wider`, layouts: wide.layouts }).toEqual({ step: `${d.name} ${side} wider`, layouts: wideWant });
        expectOnlyCards(wide, [a], 'wider');
        const narrower = screen.queryAllByLabelText(/^(Leiste schmaler|Vollbild beenden)$/);
        const narrow = await step(() => fireEvent.press(narrower[0]), yogaOpen, d);
        const narrowWant = wide.hull >= d.width ? [] : [expect.objectContaining({ vw: d.width, panel })];
        expect({ step: `${d.name} ${side} narrower`, layouts: narrow.layouts }).toEqual({ step: `${d.name} ${side} narrower`, layouts: narrowWant });
        expectOnlyCards(narrow, [a], 'narrower');
        // close
        const close = await step(() => useAppStore.getState().select(undefined), () => d.width, d);
        expect({ step: `${d.name} ${side} close`, layouts: close.layouts }).toEqual({ step: `${d.name} ${side} close`, layouts: [expect.objectContaining({ vw: d.width, panel: 0, columns: 4 })] });
        expectOnlyCards(close, [a], 'close');
        // counter case in the same run: a card whose title changes renders
        const counter = await step(
          () => useAppStore.setState((s) => ({ items: { ...s.items, [a]: { ...s.items[a], title: `${s.items[a].title} geändert` } } })),
          () => d.width,
          d,
        );
        expect(counter.cardIds).toContain(a);
        console.log(`[leiste] ${d.name} ${side}: auf ${JSON.stringify({ l: open.layouts.length, card: open.renders.Card ?? 0, view: open.renders.CardView ?? 0 })} · Stufe ${wide.layouts.length}/${narrow.layouts.length} · zu ${JSON.stringify({ l: close.layouts.length, card: close.renders.Card ?? 0 })} · Gegenfall Card ${counter.renders.Card ?? 0}`);
        await screen.unmount();
        await settle(5);
      }, 120_000);
    }
  }
});

/**
 * The calendar's outermost view with onLayout (its wrap: natively its width came from there) – from a day's range section („Vormittag“)
 * up to the row that holds the panel's hull, which it never reaches.
 */
function calendarWrap(hull: Inst): Inst | undefined {
  const section = root().queryAll((i) => i.props.accessibilityLabel === 'Vormittag')[0];
  let wrap: Inst | undefined;
  for (let r: Inst | null = section ?? null; r; r = r.parent) {
    if (r.queryAll((i) => i === hull).length > 0) break;
    if (typeof r.props.onLayout === 'function') wrap = r;
  }
  return wrap;
}

/** The day widths the calendar rendered with in the window just closed (renderProbe key of „CalendarColumns“). */
const calendarWidths = (): string[] => Object.keys(probeWindowKeyed().CalendarColumns ?? {});

describe('the calendar beside the panel in the app (requirement 6): the day columns take their end width in the opening commit', () => {
  it('iPad 13 across (1366 × 1024): the panel in the flow on the right – the calendar’s onLayout afterwards changes no width', async () => {
    await mountApp(IPAD_GROSS);
    await act(async () => switchView('calendar'));
    await settle();
    await layOutAll(IPAD_GROSS);
    await settle(80);
    // at rest: the day width of a render (a title change of an item renders the calendar)
    probeWindowStart('ruhe');
    const [a] = itemsOfThisWeek();
    await act(async () => useAppStore.setState((s) => ({ items: { ...s.items, [a]: { ...s.items[a], title: `${s.items[a].title} ·` } } })));
    await settle(80);
    probeWindowStop();
    const rest = calendarWidths();
    // open: the panel in the flow, then what Yoga gives the calendar's wrap – the window less the panel
    probeWindowStart('oeffnen');
    await act(async () => openDetailsFor(a));
    await settle(120);
    const hull = hullHost();
    expect(hull).toBeDefined();
    const wrap = calendarWrap(hull!.host);
    expect(wrap).toBeDefined();
    await act(async () => (wrap!.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: IPAD_GROSS.width - hull!.width, height: IPAD_GROSS.height - INSETS.top - INSETS.bottom } } }));
    await settle(120);
    const renders = probeWindowStop();
    const opened = calendarWidths();
    console.log(`[kalender] 1366: Leiste ${hull!.width}, Tagesbreite in Ruhe ${JSON.stringify(rest)}, beim Öffnen und nach onLayout ${JSON.stringify(opened)}, Renders ${JSON.stringify(renders)}`);
    // the calendar rendered with one day width after the opening – the end width, not first the old one and then the new one
    expect(rest.length).toBe(1);
    expect({ widths: opened.filter((w) => w !== rest[0]) }).toEqual({ widths: [expect.any(String)] });
    expect({ widths: opened }).toEqual({ widths: opened.filter((w) => w !== rest[0]) });
    await screen.unmount();
    await settle(5);
  }, 120_000);
});
