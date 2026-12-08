// The column head's menu in the iOS app (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME15; Robin N319 „krasser Unterschied
// zwischen Handy und normal“; jest-expo, iOS, the seed on the real store over fake-indexeddb):
// - the menu shows „Fächer bearbeiten“ and „Kategorien bearbeiten“ between two lines; on the phone without „Spalten bearbeiten“;
// - a row opens the column's window only once the menu is gone (two modals at once fail on iOS): in the commit of the press the menu
//   goes and no window stands yet, one frame later the window stands – in the phone's layout as the sheet with „Schließen“;
// - „Schließen“ closes only the window; the edit mode stays off.
// What Jest cannot show – the finger's hold, two real modals on iOS – is in the hand test H-170.

import 'fake-indexeddb/auto';

import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ColumnMenuHost } from '@/ui/app/ItemMenu';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { useColumnMenu, useColumnsEditor } from '@/ui/state/itemUi';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), dismiss: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const original = Dimensions.get('window');
const state = () => useAppStore.getState();

async function settle(ms = 40): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function showHost(size: { width: number; height: number }): Promise<void> {
  Dimensions.set({ window: { ...size, scale: 3, fontScale: 1 }, screen: { ...size, scale: 3, fontScale: 1 } });
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...size }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
        <ThemeProvider>
          <ColumnMenuHost />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await settle();
}

beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('spaltenkopf-menue')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed({ seed: 42, weeks: 2, cols: 2, perCell: 1 });
  });
});

afterEach(async () => {
  await act(async () => useColumnMenu.getState().hide());
  cleanup();
});

afterAll(() => Dimensions.set({ window: original, screen: original }));

describe('the column head menu in the iOS app (r14-kg1, ME15)', () => {
  it('iPhone: the rows without „Spalten bearbeiten“; „Kategorien bearbeiten“ opens the sheet only after the menu is gone', async () => {
    const column = state().columns[0];
    await showHost({ width: 390, height: 844 });
    await act(async () => useColumnMenu.getState().show({ columnId: column.id, x: 40, y: 200 }));
    await settle();
    expect(screen.getByLabelText(`Spalte: ${column.name}`)).toBeOnTheScreen();
    for (const row of ['Umbenennen', 'Spalte ausblenden', 'Fächer bearbeiten', 'Kategorien bearbeiten', 'Spalten verwalten']) expect(screen.getByText(row)).toBeOnTheScreen();
    expect(screen.queryByText('Spalten bearbeiten')).toBeNull();

    // the frames held (requestAnimationFrame runs on the timers): the commit of the press – the menu is gone, no window yet
    jest.useFakeTimers();
    try {
      await act(async () => {
        fireEvent.press(screen.getByText('Kategorien bearbeiten'));
      });
      expect(screen.queryByLabelText(`Spalte: ${column.name}`)).toBeNull();
      expect(screen.queryByText(/^Kategorien · /)).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(20);
      });
    } finally {
      jest.useRealTimers();
    }
    // one frame later: the window, as the phone's sheet with „Schließen“ (the title breaks a name with „/“: a soft break after it)
    await settle();
    expect(screen.getByText(/^Kategorien · /)).toBeOnTheScreen();
    const close = screen.getByLabelText(`Kategorien von „${column.name}“ schließen`);
    expect(useColumnsEditor.getState().active).toBe(false);
    await fireEvent.press(close);
    await settle();
    expect(screen.queryByText(/^Kategorien · /)).toBeNull();
    expect(useColumnsEditor.getState().active).toBe(false);
  });

  it('iPad: with „Spalten bearbeiten“; „Fächer bearbeiten“ opens the compartments’ window after the menu, the edit mode stays off', async () => {
    const column = state().columns[1];
    await showHost({ width: 820, height: 1180 });
    await act(async () => useColumnMenu.getState().show({ columnId: column.id, x: 300, y: 120 }));
    await settle();
    for (const row of ['Umbenennen', 'Spalte ausblenden', 'Fächer bearbeiten', 'Kategorien bearbeiten', 'Spalten bearbeiten', 'Spalten verwalten']) expect(screen.getByText(row)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Fächer bearbeiten'));
    expect(screen.queryByText(/^Fächer · /)).toBeNull();
    await settle();
    expect(screen.getByText(/^Fächer · /)).toBeOnTheScreen();
    expect(useColumnsEditor.getState().active).toBe(false);
  });
});
