// r14-al1 (Auftrag runde14-1.0.2-teil-d Paket AL1, E48, E49; Robin N215-8 „Du hast in einem leeren Zustand, hast du Aufgabe,
// Termin und dann in der Ecke nochmal plus Aufgabe, Termin“, N283 „weiter über das Plus unten im Eck zu bleiben“): the phone's board
// as the iPhone app renders it (jest-expo, iOS, the seed data, 390 × 844) – one way to create: no create button in a section's head or
// an empty list, one „+“ in the corner; its press opens the sheet „Neu“ with the columns and „Aufgabe“ and „Termin“, a button
// creates in the chosen column and closes the sheet.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import BoardRoute from '@/app/(tabs)/index';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// as tests/components/detailsTapBeside.test.tsx: the router, the crypto module and the tab layout's scene context replaced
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

const PHONE = { width: 390, height: 844 };
const INSETS = { top: 47, left: 0, right: 0, bottom: 34 };

type Inst = { type: unknown; props: Record<string, unknown>; parent: Inst | null; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const isHost = (i: Inst) => typeof i.type === 'string';
const named = (label: string | RegExp) => root().queryAll((n) => isHost(n) && (typeof label === 'string' ? n.props.accessibilityLabel === label : label.test(String(n.props.accessibilityLabel ?? ''))));

async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

const original = Dimensions.get('window');
beforeAll(async () => {
  Dimensions.set({ window: { ...PHONE, scale: 3, fontScale: 1 }, screen: { ...PHONE, scale: 3, fontScale: 1 } });
  setRepositoryForTests(createRepository(createDb('handy-anlegen')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});

async function showPhone(): Promise<void> {
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...PHONE }, insets: INSETS }}>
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
  await settle(60);
}

describe('Handy: ein Weg zum Anlegen (r14-al1, E49, iOS)', () => {
  it('no create button in a section’s head or an empty list; one „+“, no „Termin“ beside it', async () => {
    await showPhone();
    // the sections are there (their heads: „<Spalte>, ausgeklappt“)
    expect(named(/, (aus|ein)geklappt$/).length).toBeGreaterThan(1);
    // until r14-al1 each head carried „Aufgabe anlegen“ and „Termin anlegen“, an empty list two such areas, the corner a pair
    expect(named('Aufgabe anlegen')).toHaveLength(0);
    expect(named('Termin anlegen')).toHaveLength(0);
    expect(named(/ohne Fach anlegen$/)).toHaveLength(0);
    expect(named('Neu anlegen')).toHaveLength(1);
    await screen.unmount();
  });

  it('the „+“ opens the sheet „Neu“ with the columns; „Aufgabe“ creates in the chosen column of the shown week and closes it', async () => {
    await showPhone();
    const before = Object.keys(useAppStore.getState().items).length;
    await fireEvent.press(named('Neu anlegen')[0] as never);
    await settle(30);
    expect(screen.getByText('Neu')).toBeOnTheScreen();
    const columns = useAppStore.getState().columns.filter((c) => !useAppStore.getState().settings.hiddenColumnIds.includes(c.id));
    for (const c of columns) expect(screen.getByRole('button', { name: c.name })).toBeOnTheScreen();
    // the second column chosen, then „Aufgabe“
    await fireEvent.press(screen.getByRole('button', { name: columns[1].name }));
    const add = named(new RegExp(`^Aufgabe in ${columns[1].name}, KW \\d+ anlegen$`))[0];
    expect(add).toBeDefined();
    await fireEvent.press(add as never);
    await settle(60);
    const s = useAppStore.getState();
    expect(Object.keys(s.items).length).toBe(before + 1);
    const made = Object.values(s.items).find((i) => i.title === 'Neue Aufgabe' && i.columnId === columns[1].id);
    expect(made?.week).toBe(s.currentWeek);
    expect(screen.queryByText('Neu')).toBeNull();
    await screen.unmount();
  });
});
