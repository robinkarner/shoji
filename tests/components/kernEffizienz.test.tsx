// Kern-Effizienz ohne sichtbare Änderung (r14-gl7, Auftrag runde14-1.1-grundlagen Paket GL7), natively in the app (iOS, iPad quer,
// the real tab layout):
// - KP-10: a title's measured lines equal to what the board laid out with compute nothing; one line more exactly one layout (the
//   device log's counters `measured` and `layout` with the switch on count the same as the render probe and computeBoardLayout);
//   a report while the card's width still springs is dropped (natively every frame of the spring wrapped the text anew).
// - KP-2: a card checked off renders its own row only; moved to the next week, its two rows.
// - KP-12: opening the details renders the Inspector at most twice and the DocumentEditor at most three times (before: 6 and 8).
// - KP-7: one width per opening by the one rule (viewWidthBeside) – the board and the day plan.
// - KP-3: the calendar's now line ticks only while the calendar is shown – hidden for 2 minutes 0 renders, shown 2 (the line, not
//   the calendar: R14-GL7-B1); back in view after minutes the calendar renders as often as in the same minute.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { Slot } from 'expo-router';
import { render } from '@testing-library/react-native';
import { act, renderRouter, screen } from 'expo-router/testing-library';
import { useEffect, useState } from 'react';
import { Dimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import TabsLayout from '@/app/(tabs)/_layout';
import BoardRoute from '@/app/(tabs)/index';
import CalendarRoute from '@/app/(tabs)/calendar';
import FilesRoute from '@/app/(tabs)/dateien';
import PinboardRoute from '@/app/(tabs)/pinnwand';
import DayPlanRoute from '@/app/(tabs)/tagesplan';
import PhotosRoute from '@/app/(tabs)/fotos';
import { addWeeks } from '@/core/domain/isoWeek';
import { EMPTY_VIEW_MEMORY } from '@/core/domain/viewMemory';
import { setDeviceLog } from '@/dev/deviceLog';
import { setPerfEnabled } from '@/dev/perfProbe';
import { probeWindowStart, probeWindowStop } from '@/dev/renderProbe';
import { useViewMemory } from '@/ui/app/viewMemory';
import { switchView } from '@/ui/app/viewScene';
import { resetWeekViews } from '@/ui/app/weekViews';
import { chosenCardMotion } from '@/ui/board/layoutMotion';
import { DragProvider } from '@/ui/drag/DragContext';
import { inspectorContent } from '@/ui/inspector/DetailsSide';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { setPanelSide } from '@/ui/state/panelSidePref';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

/** What the probes below collect (globalThis: jest.mock factories may not reach this module's bindings). */
type Probes = { layouts: number; work: { measured: number; layout: number }; lines: Map<string, number>; widths: number[] };
const probes = (): Probes => (globalThis as unknown as { __gl7: Probes }).__gl7;
(globalThis as unknown as { __gl7: Probes }).__gl7 = { layouts: 0, work: { measured: 0, layout: 0 }, lines: new Map(), widths: [] };

jest.mock('@/core/layout/boardLayout', () => {
  const actual = jest.requireActual<typeof import('@/core/layout/boardLayout')>('@/core/layout/boardLayout');
  return {
    ...actual,
    computeBoardLayout: (input: Parameters<typeof actual.computeBoardLayout>[0]) => {
      const p = (globalThis as unknown as { __gl7?: Probes }).__gl7;
      if (p) p.layouts++;
      return actual.computeBoardLayout(input);
    },
  };
});
// the lines the board lays out with, per title (its estimate: titleLinesFor at the card's title width)
jest.mock('@/ui/common/measureText', () => {
  const actual = jest.requireActual<typeof import('@/ui/common/measureText')>('@/ui/common/measureText');
  return {
    ...actual,
    titleLinesFor: (title: string, widthPx: number) => {
      const n = actual.titleLinesFor(title, widthPx);
      (globalThis as unknown as { __gl7?: Probes }).__gl7?.lines.set(title, n);
      return n;
    },
  };
});
// the device log's counters while it is on (GL5: the board's onMeasured and computeBoardLayout)
jest.mock('@/dev/deviceLog', () => {
  const actual = jest.requireActual<typeof import('@/dev/deviceLog')>('@/dev/deviceLog');
  return {
    ...actual,
    countWork: (kind: 'measured' | 'layout') => {
      const p = (globalThis as unknown as { __gl7?: Probes }).__gl7;
      if (p && actual.deviceLogOn()) p.work[kind]++;
      actual.countWork(kind);
    },
  };
});
// every width of the one rule (KP-7)
jest.mock('@/core/layout/viewWidth', () => {
  const actual = jest.requireActual<typeof import('@/core/layout/viewWidth')>('@/core/layout/viewWidth');
  return {
    ...actual,
    viewWidthBeside: (w: number, l: number, r: number, panel: number) => {
      const v = actual.viewWidthBeside(w, l, r, panel);
      (globalThis as unknown as { __gl7?: Probes }).__gl7?.widths.push(v);
      return v;
    },
  };
});

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('standard-navigation', () => ({ createStandardNavigator: () => undefined }));
jest.mock('react-native-gesture-handler/src/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));
jest.mock('react-native-gesture-handler/lib/commonjs/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));
jest.mock('react-native-gesture-handler/lib/module/useIsomorphicLayoutEffect', () => ({ useIsomorphicLayoutEffect: jest.requireActual<typeof import('react')>('react').useLayoutEffect }));

const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
const IPAD_QUER = { width: 1180, height: 820 };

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

type Inst = { type: unknown; props: Record<string, unknown>; parent: Inst | null; children: (Inst | string)[]; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;

async function settle(ms = 40): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function layOutAll(): Promise<void> {
  const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
  await act(async () => {
    for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: IPAD_QUER.width, height: IPAD_QUER.height - INSETS.top - INSETS.bottom } } });
  });
}

async function mountApp(): Promise<void> {
  Dimensions.set({ window: { ...IPAD_QUER, scale: 2, fontScale: 1 }, screen: { ...IPAD_QUER, scale: 2, fontScale: 1 } });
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
  await layOutAll();
  await settle();
  // the store's selection outlives a mount (the board takes it back): every case starts without one
  await act(async () => useAppStore.getState().select(undefined));
  await settle(120);
}

/** Open items of the current week in shown columns, sorted by id. */
function itemsOfThisWeek(): string[] {
  const s = useAppStore.getState();
  return Object.keys(s.items)
    .sort()
    .filter((i) => s.items[i].week === s.currentWeek && s.items[i].doneAt === undefined && !s.settings.hiddenColumnIds.includes(s.items[i].columnId));
}

const textOf = (i: Inst | string): string => (typeof i === 'string' ? i : (i.children ?? []).map(textOf).join(''));

/** The card title's host Text natively (CardView: onTextLayout → the card's line count) – only where the title is the board's only one. */
function titleText(title: string): Inst | undefined {
  const all = root().queryAll((i) => i.type === 'Text' && typeof i.props.onTextLayout === 'function' && textOf(i).replace(/­/g, '') === title);
  return all.length === 1 ? all[0] : undefined;
}

async function reportLines(text: Inst, lines: number): Promise<void> {
  await act(async () => (text.props.onTextLayout as (e: unknown) => void)({ nativeEvent: { lines: Array.from({ length: lines }, () => ({ text: '' })) } }));
  await settle(40);
}

/** One act in a render window: renders per name, layouts, the device log's counters. */
async function counted(fn: () => Promise<void> | void, ms = 80): Promise<{ renders: Record<string, number>; layouts: number; measured: number; workLayouts: number }> {
  const p = probes();
  p.layouts = 0;
  p.work = { measured: 0, layout: 0 };
  probeWindowStart('gl7');
  await act(async () => {
    await fn();
  });
  await settle(ms);
  const renders = probeWindowStop();
  return { renders, layouts: p.layouts, measured: p.work.measured, workLayouts: p.work.layout };
}

/** The in-flow hull as rendered (DetailsSide: overflow hidden, height 100 %, a numeric width > 0), its width or 0. */
function hullWidth(): number {
  for (const v of root().queryAll((i) => i.type === 'View')) {
    const merged = Object.assign({}, ...([] as unknown[]).concat(v.props.style as unknown).flat(4).filter(Boolean)) as Record<string, unknown>;
    if (merged.overflow === 'hidden' && merged.height === '100%' && typeof merged.width === 'number' && merged.width > 0) return merged.width;
  }
  return 0;
}

const original = Dimensions.get('window');
beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('kern-effizienz')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
  setPerfEnabled(true);
});
afterAll(() => {
  setPerfEnabled(false);
  setDeviceLog(false);
  Dimensions.set({ window: original, screen: original });
});

describe('KP-10: measured title lines natively', () => {
  it('lines as laid out: 0 layouts; one line more: exactly 1 (device log = render probe = computeBoardLayout); while the width springs: 0', async () => {
    await mountApp();
    setDeviceLog(true);
    const s = useAppStore.getState();
    const a = itemsOfThisWeek().find((id) => titleText(s.items[id].title) !== undefined && probes().lines.has(s.items[id].title));
    expect(a).toBeDefined();
    const title = s.items[a!].title;
    const text = titleText(title)!;
    const laid = probes().lines.get(title)!;
    const same = await counted(() => reportLines(text, laid));
    const more = await counted(() => reportLines(text, laid + 1));
    const again = await counted(() => reportLines(text, laid + 1));
    console.log(`[KP-10] ${laid} Zeilen: gleich ${JSON.stringify({ l: same.layouts, m: same.measured, b: same.renders.Board ?? 0 })} · eine mehr ${JSON.stringify({ l: more.layouts, m: more.measured, w: more.workLayouts, b: more.renders.Board ?? 0 })} · nochmals ${again.layouts}`);
    expect({ layouts: same.layouts, measured: same.measured, board: same.renders.Board ?? 0 }).toEqual({ layouts: 0, measured: 0, board: 0 });
    expect({ layouts: more.layouts, measured: more.measured, workLayouts: more.workLayouts, board: more.renders.Board ?? 0 }).toEqual({ layouts: 1, measured: 1, workLayouts: 1, board: 1 });
    expect(again.layouts).toBe(0);
    // the width springs: the chosen card hands its width value to the board (layoutMotion chosenCardMotion) – one off its goal
    await act(async () => useAppStore.getState().select(a));
    await settle(120);
    const week = useAppStore.getState().items[a!].week;
    const w = chosenCardMotion(a!, week, week).now?.w;
    expect(w).toBeDefined();
    const rest = w!.value;
    expect(titleText(title)).toBe(text);
    w!.value = rest + 40;
    const springing = await counted(() => reportLines(titleText(title)!, laid + 3));
    w!.value = rest;
    // counter case: the same report at rest computes once (the path is live)
    const settled = await counted(() => reportLines(titleText(title)!, laid + 3));
    console.log(`[KP-10] Feder: ${springing.layouts} Rechnungen, in Ruhe ${settled.layouts}`);
    expect({ springing: springing.layouts, measured: springing.measured }).toEqual({ springing: 0, measured: 0 });
    expect(settled.layouts).toBe(1);
    await act(async () => useAppStore.getState().select(undefined));
    setDeviceLog(false);
    await screen.unmount();
    await settle(5);
  }, 120_000);
});

describe('KP-2 and KP-12: what renders', () => {
  it('a card checked off renders its row only, moved to the next week its two rows; opening the details: Inspector ≤ 2, DocumentEditor ≤ 3', async () => {
    await mountApp();
    await act(async () => setPanelSide('board', 'right'));
    await settle();
    const [a, b] = itemsOfThisWeek();
    const done = await counted(() => useAppStore.getState().toggleItemDone(a).then(() => undefined), 120);
    const undo = await counted(() => useAppStore.getState().toggleItemDone(a).then(() => undefined), 120);
    const next = addWeeks(useAppStore.getState().items[b].week, 1);
    const moved = await counted(() => useAppStore.getState().moveItem(b, { kind: 'week', week: next }).then(() => undefined), 120);
    console.log(`[KP-2] abgehakt WeekRow ${done.renders.WeekRow ?? 0}, zurück ${undo.renders.WeekRow ?? 0}, Woche vor ${moved.renders.WeekRow ?? 0}`);
    expect({ done: done.renders.WeekRow ?? 0, undo: undo.renders.WeekRow ?? 0, moved: moved.renders.WeekRow ?? 0 }).toEqual({ done: 1, undo: 1, moved: 2 });
    // natively the mount only: before r14-gl7 also the shield's arming after the double tap's time (DOUBLE_TAP_MS; now ArmingShield
    // arms itself) and the drafts' follow after the mount (it gave an equal base a new object); in the web's iPad profile the settle
    // comes on top (the panel stands open)
    const open = await counted(() => useAppStore.getState().select(a), 400);
    console.log(`[KP-12] öffnen: ${JSON.stringify(open.renders)}`);
    expect(hullWidth()).toBeGreaterThan(0);
    expect({ inspector: (open.renders.Inspector ?? 0) <= 2, documentEditor: (open.renders.DocumentEditor ?? 0) <= 3, mounted: (open.renders.Inspector ?? 0) > 0 }).toEqual({ inspector: true, documentEditor: true, mounted: true });
    await act(async () => useAppStore.getState().select(undefined));
    await screen.unmount();
    await settle(5);
  }, 120_000);
});

/** A hull around the details as DetailsSide builds it: each of its renders makes a new element of the same Inspector. */
function Hull({ id, onClose }: { id: string; onClose: () => void }) {
  const [, setN] = useState(0);
  useEffect(() => {
    (globalThis as unknown as { __hullBump?: () => void }).__hullBump = () => setN((n) => n + 1);
  }, []);
  return <View style={{ width: 384 }}>{inspectorContent(onClose)(id, 'inflow', 'right')}</View>;
}

describe('KP-12: a commit of the hull renders the details 0 times', () => {
  it('the hull renders again (its width, its stage) – the Inspector not; counter case: another item renders it', async () => {
    Dimensions.set({ window: { ...IPAD_QUER, scale: 2, fontScale: 1 }, screen: { ...IPAD_QUER, scale: 2, fontScale: 1 } });
    const [a, b] = itemsOfThisWeek();
    const onClose = () => undefined;
    const ui = (id: string) => (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...IPAD_QUER }, insets: INSETS }}>
          <DragProvider>
            <ThemeProvider>
              <Hull id={id} onClose={onClose} />
            </ThemeProvider>
          </DragProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    );
    const view = await render(ui(a));
    try {
      await settle(400);
      const bump = await counted(() => (globalThis as unknown as { __hullBump: () => void }).__hullBump());
      const other = await counted(() => view.rerender(ui(b)));
      console.log(`[KP-12] Hülle neu: Inspector ${bump.renders.Inspector ?? 0}; anderes Element: ${other.renders.Inspector ?? 0}`);
      expect({ hull: bump.renders.Inspector ?? 0, other: (other.renders.Inspector ?? 0) > 0 }).toEqual({ hull: 0, other: true });
    } finally {
      await view.unmount();
      await settle(5);
    }
  }, 60_000);
});

describe('KP-7: one width per opening by the one rule', () => {
  for (const view of ['board', 'dayplan'] as const) {
    it(`${view}: the view's width beside the panel takes one new value when the panel opens – the window less the panel`, async () => {
      await mountApp();
      if (view === 'dayplan') {
        await act(async () => switchView('dayplan'));
        await settle(120);
        await layOutAll();
        await settle();
      }
      const [a] = itemsOfThisWeek();
      probes().widths.length = 0;
      await counted(() => useAppStore.getState().select(a), 400);
      const hull = hullWidth();
      const fresh = [...new Set(probes().widths)].filter((v) => v !== IPAD_QUER.width - INSETS.left - INSETS.right);
      console.log(`[KP-7] ${view}: Leiste ${hull}, Breiten ${JSON.stringify([...new Set(probes().widths)])}`);
      expect(hull).toBeGreaterThan(0);
      expect(fresh).toEqual([IPAD_QUER.width - INSETS.left - INSETS.right - hull]);
      await act(async () => useAppStore.getState().select(undefined));
      await screen.unmount();
      await settle(5);
    }, 120_000);
  }
});

describe('KP-3: the calendar’s now line ticks only while shown', () => {
  // Nachbesserung (R14-GL7-B1): the minute is no state of Calendar any more (nowMinute.ts) – a tick renders the now line of today's
  // column, not the calendar; the switch back after a minute renders the calendar as often as one in the same minute (before: once
  // more, before the paint)
  it('hidden for 2 minutes: Calendar and now line 0 renders; shown: the line 2 (Calendar 0); back after minutes: Calendar as in the same minute', async () => {
    await mountApp();
    await act(async () => switchView('calendar'));
    await settle(120);
    await act(async () => switchView('board'));
    await settle(120);
    jest.useFakeTimers({ now: new Date('2026-12-10T10:00:30') });
    const add = (into: Record<string, number>, r: Record<string, number>) => {
      for (const k of ['Calendar', 'NowLine']) into[k] = (into[k] ?? 0) + (r[k] ?? 0);
    };
    // two minutes in steps of 10 s: one act per step (in one act React would batch both ticks into one render)
    const twoMinutes = async (name: string): Promise<Record<string, number>> => {
      const n: Record<string, number> = {};
      for (let i = 0; i < 12; i++) {
        probeWindowStart(name);
        await act(async () => {
          jest.advanceTimersByTime(10_000);
        });
        add(n, probeWindowStop());
      }
      return n;
    };
    // a switch with its navigation (it runs on timers too: 3 s in steps), in one window
    const switchTo = async (view: 'calendar' | 'board', name: string): Promise<Record<string, number>> => {
      const n: Record<string, number> = {};
      probeWindowStart(name);
      await act(async () => switchView(view));
      for (let i = 0; i < 30; i++) {
        await act(async () => {
          jest.advanceTimersByTime(100);
        });
      }
      add(n, probeWindowStop());
      return n;
    };
    const hidden = await twoMinutes('versteckt');
    const back = await switchTo('calendar', 'zurueck-nach-minuten');
    const shown = await twoMinutes('sichtbar');
    // counter case of the switch: away and back within the same minute (10:04:33 → 10:04:39)
    await switchTo('board', 'weg');
    const same = await switchTo('calendar', 'zurueck-gleiche-minute');
    jest.useRealTimers();
    console.log(`[KP-3] versteckt ${JSON.stringify(hidden)}, sichtbar ${JSON.stringify(shown)}, zurück nach Minuten ${JSON.stringify(back)}, in derselben Minute ${JSON.stringify(same)}`);
    expect({ hidden, shown: shown.NowLine, shownCalendar: shown.Calendar }).toEqual({ hidden: { Calendar: 0, NowLine: 0 }, shown: 2, shownCalendar: 0 });
    // the line moved to the new minute at the switch (once), the calendar rendered no more than in the same minute (at most once)
    expect({ line: back.NowLine, sameLine: same.NowLine, calendar: back.Calendar, atMostOnce: back.Calendar <= 1 }).toEqual({ line: 1, sameLine: 0, calendar: same.Calendar, atMostOnce: true });
    await screen.unmount();
  }, 120_000);
});
