// The details from „Zeit“ on in the iOS app (r14-dz, Auftrag runde14-1.0.2-teil-d Paket DZ Abnahme (b), E45, E46; Robin N283 „C,
// aber etwas noch krasser verbessert … Aktionen schon noch bitte in einem eigenen Bereich … so untereinander“; jest-expo, iOS, the
// seed on the real store over fake-indexeddb). The element's page of the app (the route item/[id], the same Inspector as the
// details of board, calendar and pinboard) at the iPhone:
// - an appointment with a clock time shows the rows „Zeitangabe“, „Uhrzeit“, „Dauer“, „Wiederholen“ (no headings „Zeit“ and
//   „Wiederholen“) and the section „Aktionen“ with three rows under each other, each with its whole name;
// - the duration's choice names its value („Dauer, 45 Minuten“), its menu chooses (one undo entry) and „Eigene …“ opens its field;
// - an action row does what it did (Kopie nächste Woche: one more item in the next week);
// - Nachbesserung (R14-DZ-G4, -G7): the clock fields in the form's value size, „ohne“ as the value without a duration.
// What Jest cannot show – the finger, the menu's place on the screen – is in the Handliste (docs/nachweise/runde14/los-1.0.2-d, DZ).

import 'fake-indexeddb/auto';

import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ItemRoute from '@/app/item/[id]';
import { addWeeks, weekDays } from '@/core/domain/isoWeek';
import type { Item } from '@/core/domain/types';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { TYPE } from '@/ui/theme/tokens';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// as tests/components/kategorieAmOrt.test.tsx: the router, the crypto module and the tab layout's scene context replaced
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => '/',
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]),
    useIsFocused: () => true,
    useNavigation: () => ({ addListener: () => () => undefined, setOptions: () => undefined }),
    Stack,
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
// a button's window rectangle: Jest has no layout (natively measureInWindow answers after the frame) – as RepeatSection.test.tsx
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 120, y: 500, width: 96, height: 44 }, null),
}));
jest.mock('@/ui/app/viewScene', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/ui/app/viewScene');
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { ...actual, useViewSceneActive: () => true, ViewActiveContext: createContext(true), switchView: () => undefined, goToItem: () => undefined };
});

const IPHONE = { width: 390, height: 844 };
const INSETS = { top: 47, left: 0, right: 0, bottom: 34 };
type Inst = { props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const original = Dimensions.get('window');
const state = () => useAppStore.getState();

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function written(): Promise<void> {
  await act(async () => {
    await writesSettled();
  });
  await settle();
}

/** The element's page of `id` at the iPhone, laid out and armed (the route takes taps after a double tap's time, D12). */
async function showPage(id: string): Promise<void> {
  mockParams = { id };
  Dimensions.set({ window: { ...IPHONE, scale: 3, fontScale: 1 }, screen: { ...IPHONE, scale: 3, fontScale: 1 } });
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...IPHONE }, insets: INSETS }}>
        <DragProvider>
          <ThemeProvider>
            <ItemRoute />
          </ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await settle();
  for (let round = 0; round < 3; round++) {
    const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
    await act(async () => {
      for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: IPHONE.width, height: IPHONE.height - INSETS.top - INSETS.bottom } } });
    });
    await settle();
  }
  await settle(DOUBLE_TAP_MS + 50);
}

/** An appointment 09:30–10:15 on the first day of a seeded item's week („Team-Runde“ of the mock-up). */
async function appointment(): Promise<Item> {
  const s = state();
  const base = Object.values(s.items)
    .filter((i) => !i.recurrenceId)
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  let made: Item | undefined;
  await act(async () => {
    made = await s.createItem({ title: 'Team-Runde', columnId: base.columnId, week: base.week, date: weekDays(base.week)[0], start: '09:30', end: '10:15', kind: 'event' });
    await writesSettled();
  });
  return state().items[made!.id];
}

beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('details-zeit-aktionen')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed({ seed: 42, weeks: 4, cols: 2, perCell: 2 });
  });
});

afterEach(() => cleanup());

afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('the details from „Zeit“ on in the iOS app (r14-dz, E45, E46)', () => {
  it('an appointment with a clock time: the rows Zeitangabe, Uhrzeit, Dauer, Wiederholen and the section „Aktionen“ with three rows', async () => {
    const item = await appointment();
    await showPage(item.id);
    for (const name of ['Zeitangabe', 'Dauer', 'Wiederholen']) expect(screen.getByText(name)).toBeOnTheScreen();
    // „Uhrzeit“: the row's name and the switch's cell
    expect(screen.getAllByText('Uhrzeit')).toHaveLength(2);
    // no headings „Zeit“ and „Wiederholen“ in capitals (the eyebrow) – the form's names stand instead
    expect(screen.queryByText('Zeit')).toBeNull();
    expect(screen.queryByText('ZEIT')).toBeNull();
    // the controls: the switch, the clock fields, the duration's choice with its value, the repeat choice
    expect(screen.getByText('Nur Tag')).toBeOnTheScreen();
    expect(screen.getByLabelText('Von').props.value).toBe('09:30');
    expect(screen.getByLabelText('Bis').props.value).toBe('10:15');
    expect(screen.getByLabelText('Dauer, 45 Minuten')).toBeOnTheScreen();
    expect(screen.getByLabelText('Wiederholen: nicht wiederholen')).toBeOnTheScreen();
    // „Aktionen“: three rows, each its whole name (ACTION_NAMES), as buttons
    expect(screen.getByText('AKTIONEN')).toBeOnTheScreen();
    for (const name of ['Duplizieren', 'Kopie nächste Woche', 'Auf Pinnwand legen …']) expect(screen.getByRole('button', { name })).toBeOnTheScreen();
    // at the touch no key beside them
    expect(screen.queryByText('⇧D')).toBeNull();
  });

  it('the duration’s choice chooses from its menu (one undo entry) and „Eigene …“ opens its field', async () => {
    const item = await appointment();
    await showPage(item.id);
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: 'Dauer, 45 Minuten' }));
    await settle();
    // the menu of one level: the durations, the chosen one checked, „Eigene …“ at its end; with a clock time no „Ohne Dauer“
    expect(screen.getAllByRole('menuitem').map((r) => r.props.accessibilityLabel)).toEqual(['15 Minuten', '30 Minuten', '45 Minuten', '1 Stunde', '1 Stunde 30 Minuten', '2 Stunden', 'Eigene …']);
    expect(screen.getByRole('menuitem', { name: '45 Minuten' }).props.accessibilityState?.checked).toBe(true);
    await user.press(screen.getByRole('menuitem', { name: '1 Stunde' }));
    await written();
    expect(state().items[item.id].end).toBe('10:30');
    expect(state().undoTop).toBeDefined();
    expect(screen.getByRole('button', { name: 'Dauer, 1 Stunde' })).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Dauer, 1 Stunde' }));
    await settle();
    await user.press(screen.getByRole('menuitem', { name: 'Eigene …' }));
    await settle(50);
    const field = screen.getByLabelText('Dauer eigene');
    await fireEvent.changeText(field, '1:30');
    await fireEvent(field, 'submitEditing');
    await written();
    expect(state().items[item.id].end).toBe('11:00');
    expect(screen.queryByLabelText('Dauer eigene')).toBeNull();
    expect(screen.getByLabelText('Dauer, 1 Stunde 30 Minuten')).toBeOnTheScreen();
  });

  it('Nachbesserung (R14-DZ-G4): the clock fields in the size of the form’s values', async () => {
    const item = await appointment();
    await showPage(item.id);
    // one size for „09:30“ and „45 min“ (TYPE.chip, mock-up C) – before 16 px beside 13
    expect(StyleSheet.flatten(screen.getByLabelText('Von').props.style).fontSize).toBe(TYPE.chip);
    expect(StyleSheet.flatten(screen.getByLabelText('Bis').props.style).fontSize).toBe(TYPE.chip);
  });

  it('Nachbesserung (R14-DZ-G7): without a duration the choice says „ohne“', async () => {
    const s = state();
    const base = Object.values(s.items)
      .filter((i) => !i.recurrenceId)
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    // a task with a day, without a clock time and an estimate
    let made: Item | undefined;
    await act(async () => {
      made = await s.createItem({ title: 'Ohne Dauer', columnId: base.columnId, week: base.week, date: weekDays(base.week)[0] });
      await writesSettled();
    });
    expect(state().items[made!.id].durationMin).toBeUndefined();
    await showPage(made!.id);
    expect(screen.getByLabelText('Dauer, ohne')).toBeOnTheScreen();
    expect(screen.getByText('ohne')).toBeOnTheScreen();
  });

  it('„Kopie nächste Woche“ as a row does what the chip did: one more item in the next week', async () => {
    const item = await appointment();
    await showPage(item.id);
    const next = addWeeks(item.week, 1);
    const before = Object.values(state().items).filter((i) => i.week === next && i.title === 'Team-Runde').length;
    await fireEvent.press(screen.getByRole('button', { name: 'Kopie nächste Woche' }));
    await written();
    expect(Object.values(state().items).filter((i) => i.week === next && i.title === 'Team-Runde')).toHaveLength(before + 1);
  });
});
