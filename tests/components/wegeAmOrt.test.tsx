// Ways at the place in the iOS app (r14-ko, Auftrag runde14-1.1-marke-1 Paket KO Abnahme (b), KE3, KE4; Robin N257; jest-expo, iOS, the
// seed on the real store over fake-indexeddb):
// - „Wiederholen“: the toast „Rückgängig: …“ has exactly one button, at least 44 × 44; a press brings the step back, the toast
//   „Wiederholt: …“ has none;
// - „+“ beside „Zeitbereich“ on the element's page at the iPhone: a press makes a range, the item takes it, the editor of the ranges
//   opens as the sheet from below with the new range's name ready for typing; what was typed is saved by „Schließen“; no „+“ while the
//   item has no range; without any range „Noch keine Zeitbereiche.“ with the same „+“;
// - the sheet „Verschieben nach“ at the iPhone: its last row „Neuer Zeitbereich“ opens the editor in the sheet's own Modal and in its
//   place (never two sheets), closed the sheet stands again.
// What Jest cannot show – the finger, the keyboard, the look – is in the Handliste (docs/nachweise/runde14/los-1.1-marke-1, KO).

import 'fake-indexeddb/auto';

import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { Dimensions, StyleSheet, type ViewStyle } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ItemRoute from '@/app/item/[id]';
import { weekDays } from '@/core/domain/isoWeek';
import type { Item, TimeRange } from '@/core/domain/types';
import { MoveSheetHost } from '@/ui/app/MoveSheet';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { ToastHost } from '@/ui/common/Toast';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { useMoveSheet } from '@/ui/state/itemUi';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { HIDDEN } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// as tests/components/detailsZeitAktionen.test.tsx: the router, the crypto module and the tab layout's scene context replaced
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
jest.mock('@/ui/app/viewScene', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/ui/app/viewScene');
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { ...actual, useViewSceneActive: () => true, ViewActiveContext: createContext(true), switchView: () => undefined, goToItem: () => undefined };
});

const IPHONE = { width: 390, height: 844 };
const INSETS = { top: 47, left: 0, right: 0, bottom: 34 };
const ADD = 'Zeitbereich hinzufügen';
type Inst = { type: unknown; props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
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

async function show(children: React.ReactNode): Promise<void> {
  Dimensions.set({ window: { ...IPHONE, scale: 3, fontScale: 1 }, screen: { ...IPHONE, scale: 3, fontScale: 1 } });
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...IPHONE }, insets: INSETS }}>
        <DragProvider>
          <ThemeProvider>{children}</ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await settle();
}

/** The element's page of `id` at the iPhone, laid out and armed (the route takes taps after a double tap's time, D12). */
async function showPage(id: string): Promise<void> {
  mockParams = { id };
  await show(<ItemRoute />);
  for (let round = 0; round < 3; round++) {
    const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
    await act(async () => {
      for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: IPHONE.width, height: IPHONE.height - INSETS.top - INSETS.bottom } } });
    });
    await settle();
  }
  await settle(DOUBLE_TAP_MS + 50);
}

/** A task on the first day of a seeded item's week, in `range` or on the day only. */
async function task(title: string, range?: TimeRange): Promise<Item> {
  const s = state();
  const base = Object.values(s.items)
    .filter((i) => !i.recurrenceId)
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  let made: Item | undefined;
  await act(async () => {
    made = await s.createItem({ title, columnId: base.columnId, week: base.week, date: weekDays(base.week)[0], timeRangeId: range?.id });
    await writesSettled();
  });
  return state().items[made!.id];
}

/** Open Modals (RN's host of a visible Modal). */
const modals = () => root().queryAll((i) => i.type === 'Modal');

beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('wege-am-ort')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed({ seed: 42, weeks: 2, cols: 2, perCell: 2 });
  });
});

afterEach(async () => {
  useMoveSheet.getState().close();
  await cleanup();
});

afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('„Wiederholen“ in the toast (KE3)', () => {
  it('„Rückgängig: …“ has exactly one button, at least 44 × 44; it brings the step back, „Wiederholt: …“ has none', async () => {
    const item = await task('Laufen');
    await act(async () => {
      await state().applyAction('Titel geändert', [{ itemId: item.id, before: { title: 'Laufen' }, after: { title: 'Joggen' } }]);
      await writesSettled();
    });
    await show(<ToastHost />);
    const user = userEvent.setup();
    // the toast of the action: „Rückgängig“ – a press undoes
    await user.press(screen.getByRole('button', { name: 'Rückgängig' }));
    await written();
    expect(state().items[item.id].title).toBe('Laufen');
    expect(screen.getByText('Rückgängig: Titel geändert')).toBeOnTheScreen();
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.props.accessibilityLabel)).toEqual(['Wiederholen']);
    expect(StyleSheet.flatten(buttons[0].props.style as ViewStyle)).toMatchObject({ minHeight: 44, minWidth: 44 });
    await user.press(buttons[0]);
    await written();
    expect(state().items[item.id].title).toBe('Joggen');
    expect(screen.getByText('Wiederholt: Titel geändert')).toBeOnTheScreen();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

describe('„+“ beside „Zeitbereich“ on the element’s page at the iPhone (KE4)', () => {
  it('no „+“ without a range; with one it makes a range, the item takes it, the editor opens as the sheet with its name; „Schließen“ keeps what was typed', async () => {
    const plain = await task('Nur Tag');
    await showPage(plain.id);
    expect(screen.queryByRole('button', { name: ADD })).toBeNull();
    await cleanup();

    const item = await task('Arzt anrufen', state().timeRanges[0]);
    const before = state().timeRanges.map((r) => r.id);
    await showPage(item.id);
    // no link with three dots in the row (Robin N314)
    expect(screen.queryByText('Zeitbereiche …')).toBeNull();
    const user = userEvent.setup();
    await user.press(screen.getByRole('button', { name: ADD }));
    await written();
    const made = state().timeRanges.find((r) => !before.includes(r.id));
    expect(made).toBeDefined();
    expect(state().items[item.id].timeRangeId).toBe(made!.id);
    // the choice shows it, chosen
    expect(screen.getByRole('button', { name: `${made!.name} ${made!.from}–${made!.to}`, ...HIDDEN }).props.accessibilityState).toMatchObject({ selected: true });
    // the editor: the settings' list as the sheet („Schließen“, no „Fertig“), the new range's name with the focus
    expect(screen.getByText('Zeitbereiche')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Zeitbereiche schließen' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Fertig' })).toBeNull();
    const names = screen.getAllByLabelText('Name des Zeitbereichs');
    expect(names).toHaveLength(state().timeRanges.length);
    const field = names.find((f) => f.props.autoFocus === true);
    expect(field?.props.value).toBe(made!.name);
    expect(field?.props.selectTextOnFocus).toBe(true);
    await fireEvent(field!, 'focus');
    await fireEvent.changeText(field!, 'Mittagspause');
    await user.press(screen.getByRole('button', { name: 'Zeitbereiche schließen' }));
    await written();
    expect(screen.queryByRole('button', { name: 'Zeitbereiche schließen' })).toBeNull();
    expect(state().timeRanges.find((r) => r.id === made!.id)?.name).toBe('Mittagspause');
    expect(state().items[item.id].timeRangeId).toBe(made!.id);
    // two steps back: the name, then the choice, then the range itself
    await act(async () => {
      await state().undo();
      await state().undo();
    });
    expect(state().items[item.id].timeRangeId).toBe(before[0]);
    await act(async () => state().undo());
    expect(state().timeRanges.map((r) => r.id)).toEqual(before);
  });

  it('without any range: „Zeitbereich“ says „Noch keine Zeitbereiche.“ with the same „+“; the first range is chosen at once', async () => {
    const item = await task('Ohne Bereiche');
    const ranges = [...state().timeRanges];
    await act(async () => {
      for (const r of ranges) await state().deleteTimeRange(r.id);
      await writesSettled();
    });
    await showPage(item.id);
    const user = userEvent.setup();
    expect(screen.queryByText('Noch keine Zeitbereiche.')).toBeNull();
    await user.press(screen.getByText('Zeitbereich'));
    expect(screen.getByText('Noch keine Zeitbereiche.')).toBeOnTheScreen();
    expect(screen.queryByText(/Einstellungen/)).toBeNull();
    // another stage takes the row away again, nothing was written
    await user.press(screen.getByText('Nur Tag'));
    expect(screen.queryByText('Noch keine Zeitbereiche.')).toBeNull();
    expect(state().items[item.id].timeRangeId).toBeUndefined();
    await user.press(screen.getByText('Zeitbereich'));
    await user.press(screen.getByRole('button', { name: ADD }));
    await written();
    expect(state().timeRanges).toHaveLength(1);
    expect(state().items[item.id].timeRangeId).toBe(state().timeRanges[0].id);
    expect(screen.queryByText('Noch keine Zeitbereiche.', HIDDEN)).toBeNull();
    await act(async () => {
      for (let i = 0; i < 2 + ranges.length; i++) await state().undo();
      await writesSettled();
    });
    expect(state().timeRanges.map((r) => r.id).sort()).toEqual(ranges.map((r) => r.id).sort());
  });
});

describe('the sheet „Verschieben nach“ at the iPhone (KE4)', () => {
  it('„Neuer Zeitbereich“ is the list’s last row; it opens the editor in the sheet’s place, in the same Modal; closed, the sheet stands again', async () => {
    const item = await task('Paket abholen', state().timeRanges[0]);
    const before = state().timeRanges.map((r) => r.id);
    await show(<MoveSheetHost />);
    await act(async () => useMoveSheet.getState().open({ itemId: item.id }));
    await settle();
    const sheet = () => StyleSheet.flatten(screen.getByTestId('movesheet-bottom', HIDDEN).props.style as ViewStyle);
    expect(sheet().opacity ?? 1).toBe(0); // not placed yet (Jest has no layout) …
    await fireEvent(screen.getByTestId('movesheet-content'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 700 } } });
    expect(sheet().opacity ?? 1).toBe(1);
    expect(modals()).toHaveLength(1);
    const user = userEvent.setup();
    const rows = screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel ?? ''));
    expect(rows.filter((r) => /\d\d:\d\d–\d\d:\d\d$/.test(r))).toHaveLength(before.length);
    await user.press(screen.getByText('Neuer Zeitbereich'));
    await written();
    const made = state().timeRanges.find((r) => !before.includes(r.id));
    expect(state().items[item.id].timeRangeId).toBe(made!.id);
    // the editor stands, the sheet steps aside: not seen, not pressed, not read out – and no second Modal
    expect(screen.getByRole('button', { name: 'Zeitbereiche schließen' })).toBeOnTheScreen();
    expect(sheet()).toMatchObject({ opacity: 0, pointerEvents: 'none' });
    expect(screen.getByTestId('movesheet-bottom', HIDDEN).props.accessibilityElementsHidden).toBe(true);
    expect(modals()).toHaveLength(1);
    await user.press(screen.getByRole('button', { name: 'Zeitbereiche schließen' }));
    await settle();
    expect(screen.queryByRole('button', { name: 'Zeitbereiche schließen' })).toBeNull();
    expect(sheet().opacity ?? 1).toBe(1);
    expect(useMoveSheet.getState().request?.itemId).toBe(item.id);
  });
});
