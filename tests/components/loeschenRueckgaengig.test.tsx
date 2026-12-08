// The bin without a question in the iOS app (r14-ru, E30; Robin N237 to VARIANTEN-2 question 3 – V293 overruled for a single
// element; jest-expo, iOS, the seed with routines on the real store over fake-indexeddb). The element's page of the app (the route
// item/[id], the Inspector's bin – the same DeleteButton as in the details of board, calendar and pinboard) at the iPhone:
// - a single item (no series): the bin deletes it at once through the store's deleteItem with one undo entry „Element gelöscht“
//   and „Rückgängig“ in the toast, no question opens (useItemDeleteAsk stays empty); undo brings it back;
// - a week item of a series: the bin asks (useItemDeleteAsk holds the item), nothing is deleted.
// What Jest cannot show – the finger on the device, the toast's look – is in the Handliste (docs/nachweise/runde14/los-1.0.2-c,
// RU 3 and 4).

import 'fake-indexeddb/auto';

import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ItemRoute from '@/app/item/[id]';
import type { Item } from '@/core/domain/types';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { useItemDeleteAsk } from '@/ui/state/itemUi';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// as tests/components/draftsOnLeave.test.tsx: the router, the crypto module and the tab layout's scene context replaced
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
// the bin's window rectangle: Jest has no layout (natively measureInWindow answers after the frame), as RoutineHistory.test.tsx
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 300, y: 60, width: 44, height: 44 }, null),
}));

const IPHONE = { width: 390, height: 844 };
const INSETS = { top: 47, left: 0, right: 0, bottom: 34 };
type Inst = { props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const original = Dimensions.get('window');

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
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

/** A week item of a series (its rule is known: the bin asks there). */
function seriesItem(): Item {
  const s = useAppStore.getState();
  const it = Object.values(s.items)
    .filter((i) => !!i.recurrenceId && s.seriesSections.has(i.recurrenceId))
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!it) throw new Error('kein Element einer Serie');
  return it;
}

/** A single item of the current week (no series). */
function singleItem(): Item {
  const s = useAppStore.getState();
  const it = Object.values(s.items)
    .filter((i) => i.week === s.currentWeek && !i.recurrenceId)
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!it) throw new Error('kein einzelnes Element in der aktuellen Woche');
  return it;
}

beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('loeschen-rueckgaengig')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed({ seed: 42, weeks: 6, cols: 2, perCell: 3, routines: 3 });
    // the week items of the routines (the app makes them in an idle moment after loading)
    await useAppStore.getState().ensureRecurringWeeks();
  });
});

afterEach(() => {
  cleanup();
  useItemDeleteAsk.setState({ ask: undefined });
});

afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('the bin without a question in the iOS app (r14-ru, E30)', () => {
  it('a single item: deleted at once through deleteItem, one undo entry „Element gelöscht“ with „Rückgängig“, no question; undo brings it back', async () => {
    const item = singleItem();
    await showPage(item.id);
    const deleteItem = jest.spyOn(useAppStore.getState(), 'deleteItem');
    await fireEvent.press(screen.getByLabelText('Element löschen'));
    for (let i = 0; i < 30 && (useAppStore.getState().items[item.id] || !useAppStore.getState().undoTop); i++) await settle(50);
    expect(deleteItem).toHaveBeenCalledWith(item.id);
    expect(useItemDeleteAsk.getState().ask).toBeUndefined();
    expect(useAppStore.getState().items[item.id]).toBeUndefined();
    expect(useAppStore.getState().undoTop?.label).toBe('Element gelöscht');
    expect(useAppStore.getState().toast?.canUndo).toBe(true);
    deleteItem.mockRestore();
    await act(async () => {
      await useAppStore.getState().undo();
      await writesSettled();
    });
    expect(['back after undo', !!useAppStore.getState().items[item.id]]).toEqual(['back after undo', true]);
  });

  it('a week item of a series: the bin asks (the question holds the item), nothing is deleted', async () => {
    const item = seriesItem();
    await showPage(item.id);
    const deleteItem = jest.spyOn(useAppStore.getState(), 'deleteItem');
    await fireEvent.press(screen.getByLabelText('Element löschen'));
    await settle();
    expect(useItemDeleteAsk.getState().ask?.itemId).toBe(item.id);
    expect(deleteItem).not.toHaveBeenCalled();
    expect(useAppStore.getState().items[item.id]).toBeDefined();
    deleteItem.mockRestore();
  });
});
