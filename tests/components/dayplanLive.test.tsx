// r14-tp2 (Auftrag runde14-1.1-tagesplan Paket TP2 requirement 1 and 3, TP-E2): the way back of the day plan. DAYPLAN_LIVE switches
// the route (the day plan of 1.1 with a usable menu „Ansicht“ – with false the page of 1.0 with its disabled menu) and the row
// „Details im Tagesplan“ in Einstellungen › Darstellung (with false hidden). Both values in the iOS app (jest-expo), real store on
// Dexie over fake-indexeddb, at iPad upright, iPad across and iPhone. TP8 adds its ways here.

import 'fake-indexeddb/auto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Dimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import DayPlanRoute from '@/app/(tabs)/tagesplan';
import SettingsRoute from '@/app/settings';
import { CARD_NOTES_LABEL } from '@/core/layout/cardNote';
import { DAYPLAN_TEXT } from '@/ui/app/DayPlanPage';
import { ViewMenuHost } from '@/ui/app/ViewMenu';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { DragProvider } from '@/ui/drag/DragContext';
import { setRepositoryForTests, useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

const { createRepository } = jest.requireActual<typeof import('@/core/store/createRepository')>('../../src/core/store/createRepository.ts');
const { createDb } = jest.requireActual<typeof import('@/core/store/db')>('../../src/core/store/db.ts');

// the constant as every reader asks it at render time; `mock…` so the hoisted factory may read it
let mockLive = true;
jest.mock('@/core/dayplan/stage', () => ({
  get DAYPLAN_LIVE() {
    return mockLive;
  },
}));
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

const DEVICES = [
  { name: 'iPad hoch', width: 820, height: 1180 },
  { name: 'iPad quer', width: 1180, height: 820 },
  { name: 'iPhone', width: 390, height: 844 },
];
const original = Dimensions.get('window');

async function show(d: { width: number; height: number }, element: ReactElement): Promise<void> {
  Dimensions.set({ window: { width: d.width, height: d.height, scale: 2, fontScale: 1 }, screen: { width: d.width, height: d.height, scale: 2, fontScale: 1 } });
  const metrics = { frame: { x: 0, y: 0, width: d.width, height: d.height }, insets: { top: 24, left: 0, right: 0, bottom: 20 } };
  await render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={metrics}>
        <DragProvider>
          <ThemeProvider>{element}</ThemeProvider>
        </DragProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}

const dayPlan = () => (
  <ViewKeyContext.Provider value="dayplan">
    <DayPlanRoute />
  </ViewKeyContext.Provider>
);

/** The topbar's menu button „Ansicht“ (its name says what is hidden after a dash, viewMenuName; not the phone's „Ansicht wechseln: …“). */
const menuButton = () => screen.getByRole('button', { name: /^Ansicht( – .*)?$/ });
const disabled = (node: ReturnType<typeof screen.getByRole>) => !!(node.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled;

beforeAll(async () => {
  setRepositoryForTests(createRepository(createDb('dayplan-live')));
  await act(async () => {
    await useAppStore.getState().init();
    await useAppStore.getState().loadSeed();
  });
});

beforeEach(async () => {
  await cleanup();
});

afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});

describe('DAYPLAN_LIVE = true: the day plan of 1.1', () => {
  beforeEach(() => {
    mockLive = true;
  });

  for (const d of DEVICES) {
    it(`the route shows the head of today with the week strip, the menu „Ansicht“ can be pressed: ${d.name}`, async () => {
      await show(d, dayPlan());
      expect(screen.getByRole('button', { name: /^Tag wählen: / })).toBeTruthy();
      expect(screen.getAllByRole('radio')).toHaveLength(7);
      expect(screen.getAllByRole('radio').filter((r) => (r.props.accessibilityState as { checked?: boolean }).checked)).toHaveLength(1);
      expect(screen.getByRole('progressbar', { name: 'Fortschritt des Tages' })).toBeTruthy();
      expect(screen.queryByText(DAYPLAN_TEXT)).toBeNull();
      expect(disabled(menuButton())).toBe(false);
    });
  }

  it('the menu „Ansicht · Tagesplan“ opens: done items, short notes, the side of the details, the columns of every view', async () => {
    // the button's window rectangle: Jest has no layout (natively measureInWindow answers after the frame)
    const measure = jest.spyOn(View.prototype as unknown as { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void }, 'measureInWindow').mockImplementation((cb) => cb(760, 24, 44, 44));
    await show(DEVICES[0], (
      <>
        {dayPlan()}
        <ViewMenuHost />
      </>
    ));
    await act(async () => {
      fireEvent.press(menuButton());
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(screen.getByText('Ansicht · Tagesplan')).toBeTruthy();
    for (const row of ['Erledigte anzeigen', CARD_NOTES_LABEL, 'Details-Seite', 'Spalten · alle Ansichten']) expect(screen.getByText(row)).toBeTruthy();
    measure.mockRestore();
  });

  it('Einstellungen › Darstellung: the row „Details im Tagesplan“ stands', async () => {
    await show(DEVICES[0], <SettingsRoute />);
    expect(screen.getByText('Details im Tagesplan')).toBeTruthy();
    expect(screen.getByText('Details im Wochenboard')).toBeTruthy();
  });
});

describe('DAYPLAN_LIVE = false: the page of 1.0 (the way back, TP-E2)', () => {
  beforeEach(() => {
    mockLive = false;
  });

  for (const d of DEVICES) {
    it(`the route shows the page „kommt später“ with its disabled menu „Ansicht“: ${d.name}`, async () => {
      await show(d, dayPlan());
      expect(screen.getByText(DAYPLAN_TEXT)).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Tag wählen: / })).toBeNull();
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      expect(disabled(menuButton())).toBe(true);
    });
  }

  it('Einstellungen › Darstellung: no row „Details im Tagesplan“, the other three stay', async () => {
    await show(DEVICES[0], <SettingsRoute />);
    expect(screen.queryByText('Details im Tagesplan')).toBeNull();
    for (const row of ['Details im Wochenboard', 'Details im Kalender', 'Details auf der Pinnwand']) expect(screen.getByText(row)).toBeTruthy();
  });
});
