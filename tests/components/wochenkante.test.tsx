// The phone's board natively (jest-expo renders as iOS): which week stands at which edge, and the ˅ of the week title (Paket r14-nf,
// Auftrag runde14-1.0.2-teil-d; Robin N305 „Ein vertikaler Rand ist natürlich links vorherige Woche, rechts nächste Woche“; E63).
// - With the default settings the right strip names the next week, the left one the previous; a device that stored „Links“ keeps it.
// - The week title carries the ˅ at 390 and at 360 px; beside „Aktuelle KW“ it stays at 390 and gives way at 360.

import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { addWeeks, weekLabel } from '@/core/domain/isoWeek';
import { type Column, DEFAULT_SETTINGS } from '@/core/domain/types';
import { DragProvider } from '@/ui/drag/DragContext';
import { MobileBoard } from '@/ui/mobile/MobileBoard';
import { useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { HIDDEN } from './helpers';

const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
}));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board'), switchView: () => undefined, goToItem: () => undefined };
});
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});

const column: Column = { id: 'col-1', name: 'Spalte 1', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1 };
const window0 = Dimensions.get('window');
function setWindow(width: number): void {
  const size = { width, height: 844, scale: 2, fontScale: 1 };
  Dimensions.set({ window: size, screen: size });
}

async function phoneBoard(width: number, settings: Partial<typeof DEFAULT_SETTINGS> = {}): Promise<string> {
  setWindow(width);
  useAppStore.setState({ columns: [column], items: {}, selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', ...settings } });
  await render(
    <GestureHandlerRootView>
      <ThemeProvider>
        <DragProvider>
          <MobileBoard onAddItem={() => undefined} onSelect={() => undefined} />
        </DragProvider>
      </ThemeProvider>
    </GestureHandlerRootView>,
  );
  return useAppStore.getState().currentWeek;
}

const strip = (side: 'left' | 'right') => screen.getByTestId(`weekstrip-${side}`, HIDDEN);
const chevron = () => screen.queryByTestId('weekchevron-title', HIDDEN);
const next = async () => {
  await act(async () => {
    (screen.getByRole('button', { name: 'Folgewoche' }).props as { onClick: (e: object) => void }).onClick({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined });
    jest.advanceTimersByTime(600);
  });
};

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
});
afterEach(() => {
  jest.useRealTimers();
});
afterAll(() => {
  Dimensions.set({ window: window0, screen: window0 });
});

describe('phone board: the week strips (Robin N305)', () => {
  it('default: the right strip names the next week, the left one the previous', async () => {
    const week = await phoneBoard(390);
    expect(strip('right')).toHaveTextContent(weekLabel(addWeeks(week, 1)));
    expect(strip('left')).toHaveTextContent(weekLabel(addWeeks(week, -1)));
  });

  it('a stored „Links“ keeps its meaning: the left strip names the next week', async () => {
    const week = await phoneBoard(390, { weekEdgeDirection: 'leftIsNext' });
    expect(strip('left')).toHaveTextContent(weekLabel(addWeeks(week, 1)));
    expect(strip('right')).toHaveTextContent(weekLabel(addWeeks(week, -1)));
  });
});

describe('phone board: the ˅ of the week title (E63)', () => {
  for (const [width, beside] of [
    [390, true],
    [360, false],
  ] as const) {
    it(`${width} px: it stands in the current week; beside „Aktuelle KW“ it ${beside ? 'stays' : 'gives way'}`, async () => {
      const week = await phoneBoard(width);
      expect(chevron()).not.toBeNull();
      await next();
      expect(screen.getByRole('button', { name: new RegExp(`^Woche wählen: ${weekLabel(addWeeks(week, 1))}`) })).toBeTruthy();
      expect(chevron() !== null).toBe(beside);
    });
  }
});
