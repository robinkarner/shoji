// r14-tp3 (Auftrag runde14-1.1-tagesplan Paket TP3, Abnahme (b); TP-E4, TP-E13): the day plan's timeline in the iOS app (jest-expo),
// the real store on Dexie over fake-indexeddb, the iPad held across (1180 × 820) and the iPhone (390 × 844):
// - a day with an appointment, a task in a range, a routine day and free time: the rows in time order, the free time between them,
//   „Heute ohne Uhrzeit“ with its count; the cards show no day and no clock time (the timeline does), their spoken names do;
// - ticking: a task's circle and a routine day's circle take effect at once in the store;
// - a tap (the card's own Tap of Gesture Handler, the app's rule handleCardTap): from 768 px the element is chosen and its title opens in
//   the card – typed there it writes through the title session, the details' title shows the same text after every key; on the
//   phone the tap opens the element's page.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import DayPlanRoute from '@/app/(tabs)/tagesplan';
import { addDays, isoWeekOf, todayLocal } from '@/core/domain/isoWeek';
import type { Item } from '@/core/domain/types';
import { templatePattern } from '@/core/recurrence/templates';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { routineDaysOf } from '@/ui/calendar/routineDays';
import { showDay } from '@/ui/dayplan/dayPlanDay';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { useTitleSession } from '@/ui/state/titleSession';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { HIDDEN } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => '/tagesplan',
    useLocalSearchParams: () => ({}),
    useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]),
    useIsFocused: () => true,
    useNavigation: () => ({ addListener: () => () => undefined, setOptions: () => undefined }),
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('@/ui/app/viewScene', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/ui/app/viewScene');
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { ...actual, useViewSceneActive: () => true, ViewActiveContext: createContext(true), switchView: () => undefined, goToItem: () => undefined };
});
// each detector leaves its gesture on its child's view (as anlegenTouch.test.tsx): the card's own Tap is run from there
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual<Record<string, unknown>>('react-native-gesture-handler');
  const React = jest.requireActual<typeof import('react')>('react');
  const Detector = (props: { gesture: unknown; children: ReactElement }) =>
    React.createElement(actual.GestureDetector as never, { ...props, children: React.cloneElement(props.children, { testGesture: props.gesture } as never) } as never);
  return { ...actual, GestureDetector: Detector };
});

const IPAD = { width: 1180, height: 820 };
const PHONE = { width: 390, height: 844 };
const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
const TODAY = todayLocal(new Date());
/** A day after today: no now line, nothing past – the rows do not depend on the hour the test runs at. */
const DAY = addDays(TODAY, 1);
const original = Dimensions.get('window');
const state = () => useAppStore.getState();
const push = router.push as unknown as jest.Mock;

type Inst = { type: unknown; props: Record<string, unknown>; parent: Inst | null; children: (Inst | string)[]; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function show(d: { width: number; height: number }): Promise<void> {
  Dimensions.set({ window: { ...d, scale: 2, fontScale: 1 }, screen: { ...d, scale: 2, fontScale: 1 } });
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...d }, insets: INSETS }}>
        <DragProvider>
          <ThemeProvider>
            <ViewKeyContext.Provider value="dayplan">
              <DayPlanRoute />
            </ViewKeyContext.Provider>
          </ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await settle(60);
}

async function make(partial: Partial<Item> & Pick<Item, 'title'>): Promise<Item> {
  let made: Item | undefined;
  const columnId = [...state().columns].sort((a, b) => a.order - b.order)[0].id;
  await act(async () => {
    made = await state().createItem({ columnId, week: isoWeekOf(partial.date ?? DAY), date: DAY, ...partial });
    await writesSettled();
  });
  return made!;
}

/** The accessible names of the cards in the order they stand (natively CardView's root carries the name). */
function cardNames(): string[] {
  return root()
    .queryAll((n) => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string' && (n.props.accessibilityLabel as string).startsWith('TP3 '))
    .map((n) => n.props.accessibilityLabel as string);
}

/** The circle of the element titled `title` (its name says the action, its hint the element). */
function circleOf(title: string): ReturnType<typeof screen.getByRole> {
  const circle = screen.getAllByRole('checkbox', HIDDEN).find((n) => n.props.accessibilityHint === title);
  if (!circle) throw new Error(`kein Kreis für ${title}`);
  return circle;
}

/** The single Tap of the detector above the card named `name` ran to its end. */
async function tapCard(name: RegExp): Promise<void> {
  let n: Inst | null = screen.getByLabelText(name, HIDDEN) as unknown as Inst;
  while (n && !n.props.testGesture) n = n.parent;
  if (!n) throw new Error('kein GestureDetector über dem Kasterl');
  const g = n.props.testGesture as { toGestureArray(): { handlerName: string; handlers: { onEnd?: (e: object, ok: boolean) => void } }[] };
  const tap = g.toGestureArray().find((p) => p.handlerName === 'TapGestureHandler' && p.handlers.onEnd);
  if (!tap) throw new Error('kein Tipp am Kasterl');
  await act(async () => tap.handlers.onEnd!({ absoluteX: 300, absoluteY: 400, x: 12, y: 10, numberOfPointers: 1, pointerType: 0, handlerTag: 1, state: 5, duration: 80 }, true));
  await settle();
}

let appt: Item;
let task: Item;
let loose: Item;
let routineTitle: string;

beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('dayplan-zeitstrahl')));
  await act(async () => {
    await state().init();
    await state().loadSeed({ seed: 7, weeks: 1, cols: 3, perCell: 0 });
    await writesSettled();
  });
  const ranges = [...state().timeRanges].sort((a, b) => a.from.localeCompare(b.from));
  const morning = ranges[0];
  appt = await make({ title: 'TP3 Kundentermin', kind: 'event', start: addMinutes(morning.from, 60), end: addMinutes(morning.from, 120) });
  task = await make({ title: 'TP3 Angebot schreiben', timeRangeId: ranges[1].id, durationMin: 30 });
  loose = await make({ title: 'TP3 Zahnarzt anrufen' });
  // a routine every day with a clock time: its day today (checkable) and tomorrow stand in the timeline
  const seed = await make({ title: 'TP3 Laufen', date: TODAY, week: isoWeekOf(TODAY), start: addMinutes(ranges[ranges.length - 1].from, 30), end: addMinutes(ranges[ranges.length - 1].from, 60) });
  routineTitle = seed.title;
  await act(async () => {
    await state().createRecurrence(seed.id, templatePattern('daily', TODAY));
    await writesSettled();
  });
});

beforeEach(async () => {
  await cleanup();
  push.mockClear();
  await act(async () => state().select(undefined));
});

afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const t = Math.min(23 * 60 + 50, h * 60 + m + minutes);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

describe('r14-tp3: the timeline natively', () => {
  it('a day with appointment, task, routine and free time: the rows in time order, the list without a clock time, no doubled text', async () => {
    await act(async () => showDay(DAY));
    await show(IPAD);
    const names = cardNames();
    // the appointment of the morning, the task of the second range, the routine of the last range; the list's card stands first
    const order = [loose.title, appt.title, task.title, routineTitle].map((t) => names.findIndex((n) => n.startsWith(t)));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // free time between the rows (TP-E6), the ranges as headings with their times, the list with its count
    expect(screen.getAllByText(/^frei · /, HIDDEN).length).toBeGreaterThan(0);
    const ranges = [...state().timeRanges].sort((a, b) => a.from.localeCompare(b.from));
    for (const r of ranges) expect(screen.getByLabelText(new RegExp(`^${r.name}, ${r.from} bis ${r.to}`), HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText('Ohne Uhrzeit, 1', HIDDEN)).toBeTruthy();
    // no doubled text: the cards draw no clock time and no day – the timeline draws the time once, the spoken name keeps both
    expect(screen.getAllByText(appt.start!, HIDDEN)).toHaveLength(1);
    expect(screen.queryAllByText(new RegExp(`${appt.start}–${appt.end}`), HIDDEN)).toHaveLength(0);
    expect(names.find((n) => n.startsWith(appt.title))).toMatch(new RegExp(`${appt.start}`));
  });

  it('ticking takes effect at once: a task’s circle and today’s routine day', async () => {
    await act(async () => showDay(TODAY));
    await show(IPAD);
    const before = routineDaysOf(state(), [isoWeekOf(TODAY)]).byDate.get(TODAY)?.find((d) => d.title === routineTitle);
    expect(before?.routineDay.state).not.toBe('done');
    await act(async () => fireEvent.press(circleOf(routineTitle)));
    await settle(60);
    const after = routineDaysOf(state(), [isoWeekOf(TODAY)]).byDate.get(TODAY)?.find((d) => d.title === routineTitle);
    expect(after?.routineDay.state).toBe('done');
    await cleanup();
    await act(async () => showDay(DAY));
    await show(IPAD);
    await act(async () => fireEvent.press(circleOf(task.title)));
    await settle(60);
    expect(state().items[task.id].doneAt).toBeDefined();
    // „Wieder offen“: the same circle opens it again
    await act(async () => fireEvent.press(circleOf(task.title)));
    await settle(60);
    expect(state().items[task.id].doneAt).toBeUndefined();
  });

  it('a tap from 768 px: chosen, the title open in the card – typed there it writes through the title session, the details read it', async () => {
    await act(async () => showDay(DAY));
    await show(IPAD);
    await tapCard(new RegExp(`^${task.title}`));
    expect(state().selectedItemId).toBe(task.id);
    const field = screen.getByLabelText('Titel bearbeiten', HIDDEN);
    await fireEvent.changeText(field, `${task.title} A`);
    await settle();
    expect(useTitleSession.getState().session?.itemId).toBe(task.id);
    expect(useTitleSession.getState().session?.text).toBe(`${task.title} A`);
    expect(screen.queryAllByLabelText(`Titel ändern: ${task.title} A`, HIDDEN).length).toBeGreaterThan(0);
    await fireEvent.changeText(screen.getByLabelText('Titel bearbeiten', HIDDEN), `${task.title} AB`);
    await settle();
    expect(screen.queryAllByLabelText(`Titel ändern: ${task.title} AB`, HIDDEN).length).toBeGreaterThan(0);
    // nothing is stored while it writes
    expect(state().items[task.id].title).toBe(task.title);
  });

  it('a tap on the phone opens the element’s page (no field in the card)', async () => {
    await act(async () => showDay(DAY));
    await show(PHONE);
    await tapCard(new RegExp(`^${appt.title}`));
    expect(screen.queryAllByLabelText('Titel bearbeiten', HIDDEN)).toHaveLength(0);
    expect(push).toHaveBeenCalledWith({ pathname: '/item/[id]', params: { id: appt.id } });
  });
});
