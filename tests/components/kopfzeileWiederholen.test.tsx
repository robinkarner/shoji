// ↷ in the topbar in the iOS app (r14-ru, E29; N237 to VARIANTEN-2 question 1, N280; jest-expo, iOS):
// - 820 × 1180 at the touch (the iPad upright): no ↷, all six views with their names and without symbols (stage 8 since r14-gl3,
//   N377; before only the chosen view with its name, stage 8 since r14-ph, before 6);
// - at the smallest width with ↷ below 1024 px (topbarFit touchRedoFrom, 1004 since r14-ph with six views, 1005 since r14-ze,
//   before 996): ↷ stands, 44 px, the stage the same as without (7 since r14-ph: all six names, the mark alone); one pixel
//   narrower none;
// - holding ↶ opens the history with „Wiederholen: …“ – with and without ↷ beside it; its row redoes, the hold undoes nothing.

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { topbarStage, touchRedoFrom } from '@/core/layout/topbarFit';
import { Topbar } from '@/ui/app/Topbar';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { useAppStore } from '@/ui/state/appStore';
import { ThemeProvider } from '@/ui/theme/useTheme';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const original = Dimensions.get('window');
const redo = jest.fn(async () => undefined);
const undo = jest.fn(async () => undefined);

/** The bar at `width` × `height` (iOS: a touch pointer, isTouchPointer) on the board, with something to undo and to redo. */
async function showBar(width: number, height: number): Promise<void> {
  Dimensions.set({ window: { width, height, scale: 2, fontScale: 1 }, screen: { width, height, scale: 2, fontScale: 1 } });
  useAppStore.setState({
    canUndo: true,
    canRedo: true,
    undoTop: { label: 'Spalte ausgeblendet', view: 'board' },
    redoTop: { label: 'Spalte eingeblendet', view: 'board' },
    undo,
    redo,
  } as never);
  const metrics = { frame: { x: 0, y: 0, width, height }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <ViewKeyContext.Provider value="board">
          <Topbar />
        </ViewKeyContext.Provider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

const redoButton = () => screen.queryByRole('button', { name: /^Wiederholen/ });

/** Holds ↶; its window rectangle answers first (Jest has no layout; natively measureInWindow answers after the frame). */
async function holdUndo(): Promise<void> {
  const host = screen.getByRole('button', { name: /^Rückgängig/ });
  // the instance its ref holds: the mocked native view (a class component above the host, its measureInWindow a bare jest.fn)
  type Fiber = { stateNode: unknown; return: Fiber | null };
  for (let f: Fiber | null = (host as unknown as { unstable_fiber: Fiber }).unstable_fiber; f; f = f.return) {
    const node = f.stateNode as { measureInWindow?: unknown } | null;
    if (node && typeof node === 'object' && 'measureInWindow' in node) {
      node.measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) => cb(700, 8, 44, 44);
      break;
    }
  }
  // the hold: Pressable's onLongPress (after MENU_HOLD_MS, IconButton)
  await fireEvent(host, 'longPress');
}

afterEach(() => {
  // unmount before the window changes back (a mounted bar would follow it outside act)
  cleanup();
  Dimensions.set({ window: original, screen: original });
  jest.clearAllMocks();
});

describe('↷ in the topbar natively (r14-ru, E29)', () => {
  // r14-ph (N314): six views. r14-gl3 (G-E17, L-78 with N377 and N365): stage 8 is the new stage – every view says its name,
  // without its symbol (before: only the chosen one, now stage 9)
  it('820 × 1180 (the iPad upright): no ↷, stage 8 – every view says its name', async () => {
    expect(topbarStage({ width: 820, touch: true })).toBe(8);
    await showBar(820, 1180);
    expect(redoButton()).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(6);
    expect(screen.getByText('Wochenboard')).toBeTruthy();
    expect(screen.getByText('Kalender')).toBeTruthy();
  });

  it('820 × 1180: holding ↶ opens the history, its row redoes, the hold undid nothing', async () => {
    await showBar(820, 1180);
    await holdUndo();
    const row = await screen.findByText('Wiederholen: Spalte eingeblendet', { includeHiddenElements: true });
    expect(undo).not.toHaveBeenCalled();
    fireEvent.press(row);
    expect(redo).toHaveBeenCalledTimes(1);
  });

  it('the smallest width with ↷ (1004 since r14-ph): ↷ stands with 44 px, stage 7 as without it; a press redoes', async () => {
    const from = touchRedoFrom();
    expect(from).toBeLessThan(1024);
    expect(topbarStage({ width: from, touch: true })).toBe(7);
    await showBar(from, 820);
    const r = redoButton();
    expect(r).not.toBeNull();
    const box = StyleSheet.flatten(r!.props.style) as { width?: number; height?: number };
    expect(Math.min(box.width ?? 0, box.height ?? 0)).toBeGreaterThanOrEqual(44);
    // stage 7: every view says its name (r14-ph, N314: six with „Fotos“)
    for (const name of ['Kalender', 'Wochenboard', 'Tagesplan', 'Pinnwand', 'Markdown', 'Fotos']) expect(screen.getByText(name)).toBeTruthy();
    fireEvent.press(r!);
    expect(redo).toHaveBeenCalledTimes(1);
  });

  it('one pixel narrower than the smallest width with ↷: none, the same stage 7', async () => {
    const from = touchRedoFrom();
    expect(topbarStage({ width: from - 1, touch: true })).toBe(7);
    await showBar(from - 1, 820);
    expect(redoButton()).toBeNull();
    for (const name of ['Kalender', 'Wochenboard', 'Tagesplan', 'Pinnwand', 'Markdown', 'Fotos']) expect(screen.getByText(name)).toBeTruthy();
  });

  it('holding ↶ beside ↷ opens the history as well (E29 „Halten auf ↶ öffnet überall den Verlauf“)', async () => {
    await showBar(touchRedoFrom(), 820);
    expect(redoButton()).not.toBeNull();
    await holdUndo();
    const row = await screen.findByText('Wiederholen: Spalte eingeblendet', { includeHiddenElements: true });
    expect(undo).not.toHaveBeenCalled();
    fireEvent.press(row);
    expect(redo).toHaveBeenCalledTimes(1);
  });
});
