// The title session on the week board natively (r14-gl4, Auftrag runde14-1.1-grundlagen Paket GL4, G-E9 and KP-15; N372
// N024
//). jest-expo renders as iOS, the real store over fake-indexeddb, the iPad held across (1180 × 820), the
// board route with the details beside it:
// - card and details' title are on screen together and show the same text after every key, wherever it is typed;
// - a key typed in the details' title renders that field alone (render probe „PanelTitle“ at most 1, „Inspector“ 0) and the one card
//   that shows the draft (Card, CardView at most 1) – KP-15;
// - leaving the details after typing there (another item is chosen), without a render of the Inspector since, stores the typed
//   title – commitOnLeave reads it from the session, not from a render.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import BoardRoute from '@/app/(tabs)/index';
import type { Item } from '@/core/domain/types';
import { setPerfEnabled } from '@/dev/perfProbe';
import { probeWindowKeyed, probeWindowStart, probeWindowStop } from '@/dev/renderProbe';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore, writesSettled } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';
import { useTitleSession } from '@/ui/state/titleSession';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { HIDDEN } from './helpers';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// as tests/components/draftsOnLeave.test.tsx: the router, the crypto module and the tab layout's scene context replaced
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
    usePathname: () => '/',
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

const INSETS = { top: 24, left: 0, right: 0, bottom: 20 };
const IPAD = { width: 1180, height: 820 };
/** The card's field (InlineTitle) and the details' title field (TitleField). */
const ITEM_FIELD = 'Titel bearbeiten';
const PANEL_FIELD = 'Titel';
const original = Dimensions.get('window');
const state = () => useAppStore.getState();

type Inst = { type: unknown; props: Record<string, unknown>; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function show(): Promise<void> {
  const d = IPAD;
  Dimensions.set({ window: { ...d, scale: 2, fontScale: 1 }, screen: { ...d, scale: 2, fontScale: 1 } });
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...d }, insets: INSETS }}>
        <DragProvider>
          <ThemeProvider>
            <ViewKeyContext.Provider value="board">
              <BoardRoute />
            </ViewKeyContext.Provider>
          </ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await settle();
  for (let round = 0; round < 3; round++) {
    const views = root().queryAll((i) => typeof i.props.onLayout === 'function');
    await act(async () => {
      for (const v of views) (v.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: d.width, height: d.height - INSETS.top - INSETS.bottom } } });
    });
    await settle();
  }
}

beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('titel-sitzung-board')));
  await act(async () => {
    await state().init();
    await state().loadSeed();
    await writesSettled();
  });
  setPerfEnabled(true);
});

afterAll(() => {
  setPerfEnabled(false);
  Dimensions.set({ window: original, screen: original });
});

/** An item of the current week the board shows (no routine: its title belongs to the series), not done. */
function boardItem(): Item {
  const s = state();
  const it = Object.values(s.items)
    .filter((i) => i.week === s.currentWeek && !i.recurrenceId && i.doneAt === undefined && !s.settings.hiddenColumnIds.includes(i.columnId))
    .sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!it) throw new Error('kein Element in der aktuellen Woche');
  return it;
}

/** The details' title at rest shows `text` (its button). */
const panelReads = (text: string) => screen.queryAllByLabelText(`Titel ändern: ${text}`, HIDDEN).length > 0;
/** A text drawn somewhere (the card's title at rest draws the draft as its text). */
const drawnAnywhere = (text: string) => screen.queryAllByText(text, HIDDEN).length > 0;

describe('r14-gl4: card and details on the board (G-E9, KP-15)', () => {
  it('card and details together: the same text after every key, a key in the details renders only its field and the card', async () => {
    const item = boardItem();
    const start = item.title;
    await show();
    await act(async () => state().select(item.id));
    await settle(60);
    expect(panelReads(start)).toBe(true);
    const apply = jest.spyOn(state(), 'applyAction');

    // the card writes: the details' title shows every key live
    await act(async () => useTitleEdit.getState().start(item.id));
    await settle();
    expect(screen.getAllByLabelText(ITEM_FIELD, HIDDEN)).toHaveLength(1);
    for (const t of [`${start} A`, `${start} AB`]) {
      await fireEvent.changeText(screen.getByLabelText(ITEM_FIELD, HIDDEN), t);
      expect(screen.getByLabelText(ITEM_FIELD, HIDDEN).props.value).toBe(t);
      expect(panelReads(t)).toBe(true);
    }

    // a tap on the details' title: the caret goes there, the card reads the draft – nothing stored
    await fireEvent.press(screen.getByLabelText(`Titel ändern: ${start} AB`, HIDDEN));
    await settle();
    expect(screen.queryAllByLabelText(ITEM_FIELD, HIDDEN)).toHaveLength(0);
    expect(screen.getByLabelText(PANEL_FIELD, HIDDEN).props.value).toBe(`${start} AB`);
    expect(drawnAnywhere(`${start} AB`)).toBe(true);
    expect(apply).not.toHaveBeenCalled();

    // the opening's own renders lapse first (the details render once some 100 ms after their title opened – not a key's)
    await settle(300);
    // KP-15: one key in the details – the field and the card that shows the draft render, the details do not
    probeWindowStart('taste-leiste');
    await fireEvent.changeText(screen.getByLabelText(PANEL_FIELD, HIDDEN), `${start} ABC`);
    await settle();
    const renders = probeWindowStop();
    const keyed = probeWindowKeyed();
    expect(renders.PanelTitle ?? 0).toBeGreaterThan(0);
    expect(renders.PanelTitle ?? 0).toBeLessThanOrEqual(1);
    expect(renders.Inspector ?? 0).toBe(0);
    expect(keyed.Card?.[item.id] ?? 0).toBeLessThanOrEqual(1);
    expect(renders.Card ?? 0).toBeLessThanOrEqual(1);
    expect(renders.CardView ?? 0).toBeLessThanOrEqual(1);
    // no new line: the board and its rows do not render (requirement 6)
    expect(renders.Board ?? 0).toBe(0);
    expect(renders.WeekRow ?? 0).toBe(0);
    // the card shows the key, the field its own echo
    expect(drawnAnywhere(`${start} ABC`)).toBe(true);
    expect(screen.getByLabelText(PANEL_FIELD, HIDDEN).props.value).toBe(`${start} ABC`);
    expect(state().items[item.id].title).toBe(start);

    // the counter case in the same run: a key that wraps the draft into a new line lays the board out once
    const long = `${start} ABC und noch viel mehr Text, der in der Karte sicher eine neue Zeile braucht`;
    probeWindowStart('umbruch-leiste');
    await fireEvent.changeText(screen.getByLabelText(PANEL_FIELD, HIDDEN), long);
    await settle();
    const wrap = probeWindowStop();
    expect(wrap.Board ?? 0).toBe(1);
    expect(wrap.Inspector ?? 0).toBe(0);
    expect(drawnAnywhere(long)).toBe(true);

    // leaving the details (another item is chosen) without a render of the details since the key: the typed title is stored, once
    const other = Object.values(state().items).find((i) => i.id !== item.id && i.week === item.week && !i.recurrenceId);
    expect(other).toBeDefined();
    await act(async () => state().select(other!.id));
    await settle(60);
    expect(screen.queryAllByLabelText(PANEL_FIELD, HIDDEN)).toHaveLength(0);
    expect(state().items[item.id].title).toBe(long);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0][0]).toBe('Titel geändert');
    expect(useTitleSession.getState().session).toBeUndefined();
    apply.mockRestore();
    await screen.unmount();
    await settle(5);
  });
});
