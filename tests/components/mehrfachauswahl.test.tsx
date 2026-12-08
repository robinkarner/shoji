// The multiple choice as the iPad app shows it (Paket r14-ma1, Auftrag runde14-1.0.2-teil-d Paket MA1, E52, E53; Robin N283 „auf der
// linken Seite von einem Element bisschen was, dass es ausgewählt ist. So ein bisschen ein dickerer Rahmen“, N217-1). jest-expo
// renders as iOS; the real board with the item menu's host. A card held and let go opens its menu; „Auswählen“ there starts the mode
// with this element alone; every element chosen together with others carries the strong left edge (4 px in the accent, over the
// stripe), one chosen alone only the ring; the ghost and the landing place carry no edge. The iPhone app: the same row, the same edge.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { type ComposedGesture, GestureHandlerRootView } from 'react-native-gesture-handler';

import { ACTION_NAMES } from '@/core/domain/menuText';
import { type Column, DEFAULT_SETTINGS, type Item } from '@/core/domain/types';
import { CHOICE_EDGE, CHOICE_EDGE_GAP, SELECT_RING } from '@/core/layout/choiceSign';
import { ItemMenuHost } from '@/ui/app/ItemMenu';
import { noteActiveView } from '@/ui/app/views';
import { Board } from '@/ui/board/Board';
import { CardView } from '@/ui/board/CardView';
import { DragProvider } from '@/ui/drag/DragContext';
import type { BoardDragController } from '@/ui/drag/useBoardDrag';
import { MobileBoard } from '@/ui/mobile/MobileBoard';
import { useAppStore } from '@/ui/state/appStore';
import { selectingShared, useBoardSelection } from '@/ui/state/boardSelection';
import { requestHoldMenu, useItemMenu } from '@/ui/state/itemUi';
import { ChoiceEdge } from '@/ui/common/selectionSign';
import { PALETTES, RADIUS } from '@/ui/theme/tokens';
import { ThemeProvider } from '@/ui/theme/useTheme';

import { makeTheme, HIDDEN } from './helpers';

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
const mockBoard: { controller?: BoardDragController } = {};
jest.mock('@/ui/drag/useBoardDrag', () => {
  const actual = jest.requireActual<typeof import('@/ui/drag/useBoardDrag')>('@/ui/drag/useBoardDrag');
  return {
    ...actual,
    useBoardDrag: (...args: Parameters<typeof actual.useBoardDrag>) => {
      const controller = actual.useBoardDrag(...args);
      mockBoard.controller = controller;
      return controller;
    },
  };
});

const IDS = ['it-1', 'it-2', 'it-3', 'it-4'];
const column = (i: number): Column => ({ id: `col-${i + 1}`, name: `Spalte ${i + 1}`, colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });

function setStore(): string {
  const week = useAppStore.getState().currentWeek;
  const items: Record<string, Item> = Object.fromEntries(IDS.map((id, i) => [id, { id, title: `Aufgabe ${i + 1}`, columnId: `col-${(i % 2) + 1}`, week, sortKey: `a${i}`, createdAt: 1, updatedAt: 1 }]));
  useAppStore.setState({ columns: [column(0), column(1)], items, selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', hiddenColumnIds: [] } });
  return week;
}

const ev = (x: number, y: number) => ({ absoluteX: x, absoluteY: y, x: 10, y: 10, velocityX: 0, velocityY: 0, translationX: 0, translationY: 0, numberOfPointers: 1, handlerTag: 1, state: 4, pointerType: 0, duration: 300 });
const touch = (x: number, y: number) => {
  const t = { id: 0, x: 10, y: 10, absoluteX: x, absoluteY: y };
  return { eventType: 1, allTouches: [t], changedTouches: [t], numberOfTouches: 1, handlerTag: 1, state: 2, pointerType: 0 };
};
const manager = () => ({ fail: jest.fn(), activate: jest.fn(), begin: jest.fn(), end: jest.fn(), handlerTag: 1 });
type H = Record<string, (...a: unknown[]) => void>;
const dispatch = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

const window0 = Dimensions.get('window');
function setWindow(width: number, height: number): void {
  Dimensions.set({ window: { width, height, scale: 2, fontScale: 1 }, screen: { width, height, scale: 2, fontScale: 1 } });
}
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
  noteActiveView('board');
});
afterEach(async () => {
  await act(async () => {
    useItemMenu.getState().hide();
    useBoardSelection.getState().clear();
    useBoardSelection.getState().setMode(false);
    useAppStore.setState({ selectedItemId: undefined });
  });
  selectingShared.value = 0;
  mockBoard.controller = undefined;
  jest.useRealTimers();
});
afterAll(() => {
  Dimensions.set({ window: window0, screen: window0 });
});

const flat = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
const edges = () => screen.queryAllByTestId('choice-edge', HIDDEN);
/** The style of the edge's bar (the layer's only child). */
const barOf = (layer: ReturnType<typeof edges>[number]) => flat(layer.children[0] as unknown as { props: Record<string, unknown> });
const cardOf = (n: number) => screen.getByRole('button', { name: new RegExp(`^Aufgabe ${n}`), hidden: true });
/** Is the card's ring drawn: the outline of 2 px on its edge? */
const ringed = (n: number) => {
  const s = flat(cardOf(n));
  return s.outlineWidth === SELECT_RING.width && s.outlineOffset === SELECT_RING.offset && s.outlineStyle === 'solid' && s.outlineColor === PALETTES.lite.accent;
};

describe('iPad app: „Auswählen“ in the element’s menu, the ring and the strong left edge', () => {
  beforeAll(() => setWindow(1024, 768));

  async function renderBoard(): Promise<string> {
    const week = setStore();
    await render(
      <GestureHandlerRootView>
        <ThemeProvider>
          <DragProvider>
            <Board inspectorWidth={0} />
          </DragProvider>
          <ItemMenuHost />
        </ThemeProvider>
      </GestureHandlerRootView>,
    );
    await act(async () => {});
    return week;
  }

  it('held and let go: „Auswählen“ starts the mode with this element – also beside another one chosen alone, whose details close', async () => {
    const week = await renderBoard();
    await act(async () => useAppStore.setState({ selectedItemId: 'it-2' }));
    expect(ringed(2)).toBe(true);
    expect(edges()).toHaveLength(0);
    const g = mockBoard.controller!.makeCardGesture('it-1', week, 'col-1') as ComposedGesture;
    const [hold, pan] = g.toGestureArray().map((p) => p.handlers as unknown as H);
    const mp = manager();
    await dispatch(() => {
      pan.onTouchesDown(touch(100, 200), mp);
      hold.onTouchesDown(touch(100, 200), manager());
      pan.onBegin(ev(100, 200));
    });
    await dispatch(() => hold.onStart(ev(100, 200)));
    await dispatch(() => {
      pan.onTouchesUp(touch(100, 200), mp);
      pan.onFinalize(ev(100, 200), false);
      hold.onFinalize(ev(100, 200), true);
    });
    expect(useItemMenu.getState().request).toMatchObject({ itemId: 'it-1' });
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    const row = screen.getByRole('menuitem', { name: ACTION_NAMES.choose, hidden: true });
    await act(async () => {
      fireEvent.press(row);
      jest.advanceTimersByTime(600);
    });
    const sel = useBoardSelection.getState();
    expect(sel.mode).toBe(true);
    expect(sel.chosen).toEqual(['it-1']);
    expect(selectingShared.value).toBe(1);
    expect(useAppStore.getState().selectedItemId).toBeUndefined();
    // in the mode the first one already carries the edge
    expect(edges()).toHaveLength(1);
    expect(ringed(1)).toBe(true);
    expect(ringed(2)).toBe(false);
    expect(screen.getByText('1 ausgewählt', HIDDEN)).toBeOnTheScreen();
    expect(useItemMenu.getState().request).toBeUndefined();
  });

  it('three chosen: ring and edge at each; chosen alone: the ring without the edge; „Fertig“ ends both', async () => {
    await renderBoard();
    await act(async () => useBoardSelection.getState().setMode(true, 'it-1'));
    await act(async () => {
      useBoardSelection.getState().toggle('it-2');
      useBoardSelection.getState().toggle('it-3');
    });
    expect(edges()).toHaveLength(3);
    expect([1, 2, 3, 4].map(ringed)).toEqual([true, true, true, false]);
    // a layer over the whole card, as round as it, no target, no room – of which only the 4 px at its left show
    expect(flat(edges()[0])).toMatchObject({ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: RADIUS.card, overflow: 'hidden', pointerEvents: 'none' });
    const bar = barOf(edges()[0]);
    // Sammelrunde Los 1.0.2-D (R14-MA1-G1, L-78: until then no line at this tone): 4 px in the accent, then the line in surface
    expect(bar).toMatchObject({ position: 'absolute', left: 0, top: 0, bottom: 0, width: CHOICE_EDGE + CHOICE_EDGE_GAP.lite, backgroundColor: PALETTES.lite.accent, borderRightWidth: CHOICE_EDGE_GAP.lite, borderRightColor: PALETTES.lite.surface, pointerEvents: 'none' });
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Fertig', hidden: true })));
    expect(edges()).toHaveLength(0);
    expect(useBoardSelection.getState().mode).toBe(false);
    await act(async () => useAppStore.setState({ selectedItemId: 'it-1' }));
    expect(ringed(1)).toBe(true);
    expect(edges()).toHaveLength(0);
  });

  it('with the mouse’s choice (no mode) the edge comes with the second element', async () => {
    await renderBoard();
    await act(async () => useBoardSelection.getState().toggle('it-1'));
    expect(ringed(1)).toBe(true);
    expect(edges()).toHaveLength(0);
    await act(async () => useBoardSelection.getState().toggle('it-2'));
    expect(edges()).toHaveLength(2);
    await act(async () => useBoardSelection.getState().toggle('it-2'));
    expect(edges()).toHaveLength(0);
  });

  it('the calendar’s menu has no such row yet (r14-ma2)', async () => {
    await renderBoard();
    noteActiveView('calendar');
    await act(async () => {
      requestHoldMenu('it-1', { x: 100, y: 200, width: 120, height: 40 }, false);
      jest.advanceTimersByTime(600);
    });
    expect(screen.getByRole('menuitem', { name: 'Titel bearbeiten', hidden: true })).toBeOnTheScreen();
    expect(screen.queryByRole('menuitem', { name: ACTION_NAMES.choose, hidden: true })).not.toBeOnTheScreen();
  });
});

describe('iPhone app: the same menu row and the same edge', () => {
  beforeAll(() => setWindow(390, 844));

  it('„Auswählen“ after holding starts the mode with the element; three chosen carry ring and edge', async () => {
    setStore();
    await render(
      <GestureHandlerRootView>
        <ThemeProvider>
          <DragProvider>
            <MobileBoard onAddItem={() => undefined} onSelect={() => undefined} />
          </DragProvider>
          <ItemMenuHost />
        </ThemeProvider>
      </GestureHandlerRootView>,
    );
    await act(async () => {
      requestHoldMenu('it-1', { x: 16, y: 200, width: 358, height: 60 }, false);
      jest.advanceTimersByTime(600);
    });
    const names = screen.getAllByRole('menuitem', { hidden: true }).map((r) => String(r.props.accessibilityLabel ?? ''));
    expect(names.slice(0, 3)).toEqual(['Öffnen', 'Titel bearbeiten', ACTION_NAMES.choose]);
    await act(async () => {
      fireEvent.press(screen.getByRole('menuitem', { name: ACTION_NAMES.choose, hidden: true }));
      jest.advanceTimersByTime(600);
    });
    expect(useBoardSelection.getState()).toMatchObject({ mode: true, chosen: ['it-1'] });
    await act(async () => {
      useBoardSelection.getState().toggle('it-2');
      useBoardSelection.getState().toggle('it-3');
    });
    expect(edges()).toHaveLength(3);
    expect([1, 2, 3, 4].map(ringed)).toEqual([true, true, true, false]);
  });
});

describe('the edge on the card itself', () => {
  const theme = makeTheme('lite');
  const item: Item = { id: 'x', title: 'Aufgabe 1', columnId: 'col-1', week: '2026-W41', sortKey: 'a', createdAt: 1, updatedAt: 1 };

  it('not in the card’s own drawing – the ghost, which draws it, carries none while the element is chosen', async () => {
    useBoardSelection.getState().setMode(true, 'x');
    await render(<CardView item={item} colorKey="pink" timeRanges={[]} theme={theme} density="comfortable" lifted />);
    expect(edges()).toHaveLength(0);
    // the ghost has no ring either
    expect(flat(cardOf(1)).outlineWidth).toBeUndefined();
  });

  // Sammelrunde Los 1.0.2-D (R14-MA1-G1, L-78: until then only beside a tone it would not stand out from)
  it.each(['lite', 'deep'] as const)('%s: beside its 4 px always the line in surface, whatever the tone', async (name) => {
    await render(<ChoiceEdge theme={makeTheme(name)} radius={RADIUS.card} />);
    expect(barOf(edges()[0])).toMatchObject({ width: CHOICE_EDGE + CHOICE_EDGE_GAP[name], borderRightWidth: CHOICE_EDGE_GAP[name], borderRightColor: PALETTES[name].surface, backgroundColor: PALETTES[name].accent });
  });
});
