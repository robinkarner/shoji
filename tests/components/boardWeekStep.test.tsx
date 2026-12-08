// r14-ws (Robin N266, E36): the chosen card's week step on the native board (jest-expo renders as iOS, iPad held landscape). The
// card mounts in its new row where it was drawn – its place is a transform (translateX/Y of the card's animated view), above its
// new row by the way it has to go – and glides from there on the UI thread: after the step's own render no card, row or board
// renders again while the frames pass (render probe; the counter case: choosing another card renders cards). The real store and
// board; only the database and the scene's context are replaced (as BoardNative.test.tsx).

import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';

import { addWeeks } from '@/core/domain/isoWeek';
import type { Column, Item } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import { setPerfEnabled } from '@/dev/perfProbe';
import { probeWindowStart, probeWindowStop } from '@/dev/renderProbe';
import { Board } from '@/ui/board/Board';
import { DragProvider } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';

const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});

const NAMES = ['Projekte', 'Termine', 'Haushalt'];
const column = (i: number): Column => ({ id: `col-${i + 1}`, name: NAMES[i], colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });

/** Three columns; in the current week and the next two each column holds one card, the chosen one („Wanderer“) is a second in column 1. */
function setBoard(): { week: string; next: string } {
  const week = useAppStore.getState().currentWeek;
  const next = addWeeks(week, 1);
  const items: Record<string, Item> = {};
  for (const w of [week, next, addWeeks(week, 2)])
    for (let i = 0; i < 3; i++) {
      const id = `it-${w}-${i}`;
      items[id] = { id, title: `${NAMES[i]} ${w}`, columnId: `col-${i + 1}`, week: w, sortKey: 'a1', createdAt: 1, updatedAt: 1 };
    }
  items.chosen = { id: 'chosen', title: 'Wanderer', columnId: 'col-1', week, sortKey: 'a2', createdAt: 1, updatedAt: 1 };
  useAppStore.setState({
    columns: NAMES.map((_, i) => column(i)),
    items,
    selectedItemId: 'chosen',
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', hiddenColumnIds: [] },
  });
  return { week, next };
}

const original = Dimensions.get('window');
beforeAll(() => {
  Dimensions.set({ window: { width: 1024, height: 768, scale: 2, fontScale: 1 }, screen: { width: 1024, height: 768, scale: 2, fontScale: 1 } });
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
  setPerfEnabled(false);
});

type Node = { props: Record<string, unknown>; parent: Node | null };

/** The transform of the card's animated view: the first box around its title with a translate. */
function cardTransform(title: string): { translateX?: number; translateY?: number } | undefined {
  let node = screen.getByText(title) as unknown as Node | null;
  while (node) {
    const style = (StyleSheet.flatten(node.props.style as never) ?? {}) as { transform?: Record<string, number>[]; top?: unknown; left?: unknown };
    if (Array.isArray(style.transform) && style.transform.some((t) => 'translateY' in t)) {
      // the place is a transform, not top
      expect(style.top === undefined || style.top === 0).toBe(true);
      return Object.assign({}, ...style.transform) as { translateX?: number; translateY?: number };
    }
    node = node.parent;
  }
  return undefined;
}

/** The stacking order of the card's animated view (the box around its title with a translate). */
function cardZ(title: string): unknown {
  let node = screen.getByText(title) as unknown as Node | null;
  while (node) {
    const style = (StyleSheet.flatten(node.props.style as never) ?? {}) as { transform?: Record<string, number>[]; zIndex?: unknown };
    if (Array.isArray(style.transform) && style.transform.some((t) => 'translateY' in t)) return style.zIndex;
    node = node.parent;
  }
  return undefined;
}

describe('native board (iPad app): the chosen card steps into the next week (r14-ws, E36)', () => {
  it('the chosen card lies above the other cards of its row – it glides over them (Nachbesserung, R14-WS-G1)', async () => {
    const { week } = setBoard();
    await render(
      <DragProvider>
        <Board inspectorWidth={0} />
      </DragProvider>,
    );
    expect(cardZ('Wanderer')).toBe(1);
    expect(cardZ(`${NAMES[0]} ${week}`)).toBe(0);
  });

  it('it mounts in its new row where it was drawn (a transform above that row), and no frame renders anything after the step', async () => {
    jest.useFakeTimers();
    const { next } = setBoard();
    await render(
      <DragProvider>
        <Board inspectorWidth={0} />
      </DragProvider>,
    );
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    const before = cardTransform('Wanderer');
    // at rest: its place below the first card of its cell
    expect(before?.translateY).toBeGreaterThan(0);
    setPerfEnabled(true);
    // the step: the store moves the chosen card one week on (as ‹ › in the details, the sheet, a key)
    probeWindowStart('step');
    await act(async () => {
      const s = useAppStore.getState();
      useAppStore.setState({ items: { ...s.items, chosen: { ...s.items.chosen!, week: next, sortKey: 'a2' } } });
    });
    const step = probeWindowStop();
    // it mounted in the next week's row above that row's top – the old place, one row up (E36 1: it glides from there)
    const mounted = cardTransform('Wanderer');
    expect(mounted?.translateY).toBeLessThan(0);
    expect(mounted?.translateX).toBe(before?.translateX);
    // the step's own render: the moved card mounts (one), the others keep their render (memo)
    expect(step.Card ?? 0).toBe(1);
    // the frames of the glide (the start runs on the UI thread in a frame callback): nothing renders
    probeWindowStart('frames');
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    const frames = probeWindowStop();
    expect(frames.Card ?? 0).toBe(0);
    expect(frames.WeekRow ?? 0).toBe(0);
    expect(frames.Board ?? 0).toBe(0);
    // counter case in the same run and window kind: choosing another card renders cards (a 0 counts only beside a > 0)
    probeWindowStart('choose');
    await act(async () => {
      useAppStore.setState({ selectedItemId: `it-${next}-1` });
    });
    const chose = probeWindowStop();
    expect(chose.Card ?? 0).toBeGreaterThan(0);
    jest.useRealTimers();
  });
});
