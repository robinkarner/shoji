// The phone's sheets inside the safe area (r14-fo, R14-FO-B1; Auftrag runde14-1.0.2-teil-b Paket FO requirement 5, E11): since
// FO the iPhone across (844 × 390) has the phone's operation, so the date and a time range open as sheets there as well. The notch
// takes 47 px on each side and the home indicator 21 px below (Ansatz A); the sheet stands 8 px beyond each – before, it began 8 px
// from the screen's edge and the field, the buttons and the X lay under the notch, the time range's sheet 8 px above the bottom.
// Upright (no side insets) the sheet is the one of before. The parts of a column: tests/components/ColumnManager.test.tsx (r14-fo).

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { render, screen, userEvent } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Dimensions, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { TimeRange } from '@/core/domain/types';
import { RangeEditPopover } from '@/ui/calendar/RangePopover';
import { DateButton } from '@/ui/common/DateButton';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
jest.mock('@/platform/haptics', () => ({ haptics: { tick: () => undefined } }));
jest.mock('@/ui/board/popupFocus', () => ({
  ...jest.requireActual<object>('@/ui/board/popupFocus'),
  anchorOf: (_view: unknown, done: (rect: { x: number; y: number; width: number; height: number }, el: null) => void) => done({ x: 60, y: 120, width: 160, height: 40 }, null),
}));

const RANGE: TimeRange = { id: 'r1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0, createdAt: 1, updatedAt: 1 } as TimeRange;
const mockStore = { state: { timeRanges: [RANGE], settings: { snapMinutes: 15 }, updateTimeRanges: async () => true } };
jest.mock('@/ui/state/appStore', () => ({ useAppStore: Object.assign((sel: (s: unknown) => unknown) => sel(mockStore.state), { getState: () => mockStore.state }) }));
jest.mock('@/ui/state/itemCommands', () => ({ removeTimeRange: () => undefined }));

const ACROSS = { width: 844, height: 390 };
const INSETS = { top: 0, left: 47, right: 47, bottom: 21 };
const original = Dimensions.get('window');

function windowOf(size: { width: number; height: number }) {
  Dimensions.set({ window: { ...size, scale: 3, fontScale: 1 }, screen: { ...size, scale: 3, fontScale: 1 } });
}

function inSafeArea(node: ReactNode, size: { width: number; height: number }, insets: typeof INSETS) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...size }, insets }}>{node}</SafeAreaProvider>;
}

/** The frame of the open sheet (the panel with role dialog). */
function sheetFrame(): { left: number; width: number; bottom?: number } {
  const panel = screen.container.queryAll((i) => typeof i.type === 'string' && i.props.role === 'dialog')[0];
  return StyleSheet.flatten(panel.props.style) as { left: number; width: number; bottom?: number };
}

afterEach(() => {
  Dimensions.set({ window: original, screen: original });
});

describe('R14-FO-B1: the phone`s sheets across stand inside the safe area (844 × 390, 47/47/21)', () => {
  it('the date: between the notch`s sides, 8 px beyond each, above the home indicator', async () => {
    windowOf(ACROSS);
    await render(inSafeArea(<DateButton theme={mockTheme} label="Beginn" value="2026-10-09" today="2026-10-09" onPick={() => undefined} />, ACROSS, INSETS));
    await userEvent.setup().press(screen.getByRole('button', { name: /^Beginn: / }));
    const f = sheetFrame();
    expect(f.left).toBe(INSETS.left + 8);
    expect(f.left + f.width).toBe(ACROSS.width - INSETS.right - 8);
    expect(f.bottom).toBe(INSETS.bottom + 8);
    await screen.unmount();
  });

  it('a time range: between the notch`s sides and 8 px above the home indicator (before: 8 px from each edge)', async () => {
    windowOf(ACROSS);
    await render(inSafeArea(<RangeEditPopover rangeId="r1" x={300} y={200} onClose={() => undefined} />, ACROSS, INSETS));
    const f = sheetFrame();
    expect(f.left).toBe(INSETS.left + 8);
    expect(f.left + f.width).toBe(ACROSS.width - INSETS.right - 8);
    expect(f.bottom).toBe(INSETS.bottom + 8);
    await screen.unmount();
  });

  it('upright (no side insets): the sheets of before, 8 px from each side', async () => {
    const upright = { width: 390, height: 844 };
    windowOf(upright);
    await render(inSafeArea(<RangeEditPopover rangeId="r1" x={100} y={200} onClose={() => undefined} />, upright, { top: 47, left: 0, right: 0, bottom: 34 }));
    const f = sheetFrame();
    expect(f.left).toBe(8);
    expect(f.width).toBe(390 - 16);
    await screen.unmount();
  });
});
