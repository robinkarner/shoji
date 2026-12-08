// r12s/p11 Nachbesserung (P11-B9; the Leitung's decision 4 (a) „Überall gleich, auch in der iPad-App … das Ausblenden ab Überlauf
// (D8) samt Hinweis „Zu wenig Platz“ entfällt auf allen Plattformen. Nachweis ohne Gerät über Jest/Komponenten-Tests,
// `npm run export:native` und die Logik im Kern“): the native board (jest-expo renders as iOS) at an iPad held landscape shows
// every column – none hidden for lack of space – and scrolls sideways in a horizontal scroll view inside its vertical one, with the
// widths of decision 4 (c). The real store and the real board; only the database and the top bar's router context are replaced.

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, ScrollView, StyleSheet } from 'react-native';

import type { Column, Item } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import { Board } from '@/ui/board/Board';
import { DragProvider } from '@/ui/drag/DragContext';
import { SPLIT_AXES } from '@/ui/drag/useBoardDrag';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, PALETTES } from '@/ui/theme/tokens';

import { dotViews, HIDDEN } from './helpers';

// Reanimated's official mock (tests/components/jest.setup.ts) leaves out useFrameCallback („ADD ME IF NEEDED“): the drag's edge
// band and a lifted head use one – here an inactive frame callback (nothing is dragged in these tests). Set on the mocked module,
// which the setup file has loaded already; the board reads it when it renders.
const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
// no database in Jest: the store's repository is created lazily and never reached here
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
// the scene module pulls in expo-router; the board needs only whether its scene is the shown one, the cards their scene's context
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});

const NAMES = ['Interessen', 'Projekte', 'Arbeit', 'Termine', 'Haushalt', 'Sport', 'Medizin', 'Lernen'];
const column = (i: number): Column => ({ id: `col-${i + 1}`, name: NAMES[i], colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });

function setBoard(columns: number): void {
  const week = useAppStore.getState().currentWeek;
  const items: Record<string, Item> = {};
  for (let i = 0; i < columns; i++) {
    const id = `it-${i + 1}`;
    items[id] = { id, title: `Aufgabe in ${NAMES[i]}`, columnId: `col-${i + 1}`, week, sortKey: 'a0', createdAt: 1, updatedAt: 1 };
  }
  useAppStore.setState({
    columns: Array.from({ length: columns }, (_, i) => column(i)),
    items,
    settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', hiddenColumnIds: [] },
  });
}

const original = Dimensions.get('window');
beforeAll(() => {
  // iPad held landscape (1024 × 768 pt), as the iPad app runs it
  Dimensions.set({ window: { width: 1024, height: 768, scale: 2, fontScale: 1 }, screen: { width: 1024, height: 768, scale: 2, fontScale: 1 } });
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});

type JsonNode = { type: string; props: Record<string, unknown>; children: (JsonNode | string)[] | null };
interface ScrollInfo {
  props: Record<string, unknown>;
  /** Width of the content container (contentContainerStyle), 0 = none set. */
  contentWidth: number;
  /** The scroll views inside this one. */
  inner: ScrollInfo[];
}

/** The rendered scroll views (host RCTScrollView) as a tree: their props and their content container's width. */
function scrollTree(node: JsonNode | JsonNode[] | string | null): ScrollInfo[] {
  if (!node || typeof node === 'string') return [];
  if (Array.isArray(node)) return node.flatMap(scrollTree);
  const kids = (node.children ?? []).flatMap(scrollTree);
  if (node.type !== 'RCTScrollView') return kids;
  // the mocked RCTScrollView keeps contentContainerStyle as a prop (natively it styles the content view)
  const style = (StyleSheet.flatten(node.props.contentContainerStyle as never) ?? {}) as { width?: number };
  return [{ props: node.props, contentWidth: typeof style.width === 'number' ? style.width : 0, inner: kids }];
}

/** r14-gp: the boxes of the corner dots (6 × 6, absolute) in the rendered tree. */
function dotPlaces(node: JsonNode | JsonNode[] | string | null): JsonNode[] {
  if (!node || typeof node === 'string') return [];
  if (Array.isArray(node)) return node.flatMap(dotPlaces);
  const s = (StyleSheet.flatten(node.props.style as never) ?? {}) as { width?: unknown; height?: unknown; position?: unknown };
  const own = node.type === 'View' && s.width === 6 && s.height === 6 && s.position === 'absolute' ? [node] : [];
  return [...own, ...(node.children ?? []).flatMap(dotPlaces)];
}

/** The board's two scroll views: the vertical one and the horizontal one inside it. */
function scrollViews(): { vertical: ScrollInfo; horizontal: ScrollInfo } {
  const roots = scrollTree(screen.toJSON() as unknown as JsonNode);
  expect(roots).toHaveLength(1);
  const vertical = roots[0];
  expect(vertical.props.horizontal).not.toBe(true);
  expect(vertical.inner).toHaveLength(1);
  const horizontal = vertical.inner[0];
  expect(horizontal.props.horizontal).toBe(true);
  return { vertical, horizontal };
}

async function renderBoard(): Promise<void> {
  await render(
    <DragProvider>
      <Board inspectorWidth={0} />
    </DragProvider>,
  );
  await act(async () => {});
}

// r13-w2 (W2 requirements 2, 3, 5 and 7): the week item of a routine with points on the native board – its points are a display
// (no role, no target at the touch), the today row has the circle with a 44-pt target; the card is as tall as its rows need.
describe('native board (iPad app): a routine with points (r13-w2)', () => {
  it('the points are a display, the circle of today switches it with a 44-pt target', async () => {
    setBoard(4);
    const s = useAppStore.getState();
    const week = s.currentWeek;
    const monday = s.today; // a daily routine from today on: today is due in this week
    const id = `rt-1~${week}`;
    useAppStore.setState({
      items: { ...s.items, [id]: { id, title: 'Meditieren', columnId: 'col-1', week, sortKey: 'a1', recurrenceId: 'rt-1', createdAt: 1, updatedAt: 1 } },
      seriesSections: new Map([['rt-1', [{ id: 'rt-1', seriesId: 'rt-1', title: 'Meditieren', columnId: 'col-1', counts: true, unit: 'day', every: 1, from: monday, createdAt: 1, updatedAt: 1 }]]]),
      seriesDays: new Map(),
    });
    await renderBoard();
    // r14-gf9 (Robin N220): the today row says „heute“ without the weekday (before: „heute Mo“)
    expect(screen.getByText(/^heute$/)).toBeOnTheScreen();
    // one circle with the routine's description (the plain cards have their own, with their titles)
    const circle = screen.getAllByRole('checkbox', { name: 'Erledigt' }).find((el) => el.props.accessibilityHint === 'Meditieren, heute');
    expect(circle).toBeDefined();
    // its target: the first box around the circle with a size of its own – 44 pt at the touch (controlSize)
    type Node = { props: { style?: unknown }; parent: Node | null };
    let node = (circle ?? null) as unknown as Node | null;
    let size: { width?: unknown; height?: unknown } = {};
    while (node && typeof size.width !== 'number') {
      size = (StyleSheet.flatten(node.props.style as never) ?? {}) as { width?: unknown; height?: unknown };
      node = node.parent;
    }
    expect(size).toMatchObject({ width: 44, height: 44 });
    // the seven points take no press: none of them is a checkbox
    expect(screen.getAllByRole('checkbox').length).toBe(5);
    useAppStore.setState({ seriesSections: new Map(), seriesDays: new Map() });
  });
});

describe('native board (iPad app): sideways scroll instead of hiding columns (P11-B9, decision 4 (a))', () => {
  beforeEach(() => {
    useAppStore.setState({ selectedItemId: undefined });
  });

  it('renders as the iOS app: the axes scroll in two nested views (SPLIT_AXES)', () => {
    expect(SPLIT_AXES).toBe(true);
  });

  it('eight columns at 1024: every head and every column\'s card is mounted, no column is reported as hidden for lack of space', async () => {
    setBoard(8);
    await renderBoard();
    for (const name of NAMES) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    for (const name of NAMES) expect(screen.getByText(`Aufgabe in ${name}`)).toBeOnTheScreen();
    // D8 is gone: the store no longer carries a report of columns missing for lack of space, the board writes none
    const state = useAppStore.getState() as unknown as Record<string, unknown>;
    expect('boardOverflow' in state).toBe(false);
    expect('boardSpaceHidden' in state).toBe(false);
    expect(screen.queryByText(/Zu wenig Platz/)).toBeNull();
  });

  // r14-ks (E21, L-78): at the touch columns from 208 px – four whole columns of 218 px at 1024 (before five of 172)
  it('the matrix lies in a horizontal scroll view inside the vertical one, as wide as four whole columns of 218 px give eight (decision 4 (c), E21)', async () => {
    setBoard(8);
    await renderBoard();
    const { vertical, horizontal } = scrollViews();
    const h = horizontal.props;
    expect(h.scrollEnabled).toBe(true);
    // no bounce at the ends (the lanes would come off the frozen KW column); r14-ks: the indicator on, so the flash can draw it
    expect(h.bounces).toBe(false);
    expect(h.showsHorizontalScrollIndicator).toBe(true);
    // 88 + 2·16 + 8·218 + 7·12: four whole columns of 218 px between the KW column and the edge (overflowColumnWidth)
    expect(horizontal.contentWidth).toBe(88 + 32 + 8 * 218 + 7 * 12);
    // the vertical view keeps the screen's width: its content is not widened (that is the horizontal view's job)
    expect(vertical.contentWidth).toBe(0);
  });

  it('a board that fits (four columns) does not scroll sideways and keeps its widths', async () => {
    setBoard(4);
    await renderBoard();
    const { horizontal } = scrollViews();
    expect(horizontal.props.scrollEnabled).toBe(false);
    expect(horizontal.contentWidth).toBe(1024);
    for (const name of NAMES.slice(0, 4)) expect(screen.getByText(`Aufgabe in ${name}`)).toBeOnTheScreen();
  });
});

// r14-ks (E21, E22; Robin N236, N222): the cards carry no grip natively either (r14-gp, E35: the corner dots at 35 % again), and the
// horizontal view flashes its indicator when the board appears scrolling sideways and after a change of the number of columns
// (the details open or close, the iPad turns) – never while nothing changes, never on a board that fits
describe('native board (iPad app): no grip, the sideways hint (r14-ks)', () => {
  const flash = jest.spyOn((ScrollView as unknown as { prototype: { flashScrollIndicators: () => void } }).prototype, 'flashScrollIndicators');
  beforeEach(() => {
    useAppStore.setState({ selectedItemId: undefined });
    flash.mockClear();
  });

  // r14-gp (E35, Robin N265; L-78): no grip, but every card carries the corner dots again – quiet (0.35), no target, nothing for
  // VoiceOver (before r14-gp: no dots at all)
  it('no card shows a grip; every card carries the corner dots at 0.35 without a target and says it is held to move', async () => {
    setBoard(8);
    await renderBoard();
    // 2 × 2 dots on each of the eight cards
    expect(dotViews(screen.toJSON())).toBe(8 * 4);
    const places = dotPlaces(screen.toJSON());
    expect(places).toHaveLength(8);
    for (const p of places) {
      expect(StyleSheet.flatten(p.props.style as never)).toMatchObject({ top: 6, right: 6, opacity: 0.35, pointerEvents: 'none' });
      expect(p.props.accessibilityElementsHidden).toBe(true);
    }
    expect(screen.queryAllByLabelText('Griff zum Verschieben', HIDDEN)).toHaveLength(0);
    // the cards, not the cells' buttons „Aufgabe in Sport, KW 41 anlegen“ (R14-AL1-B3, Anforderung 6; L-78)
    const cards = screen.getAllByRole('button').filter((b) => String(b.props.accessibilityLabel ?? '').startsWith('Aufgabe in ') && !/, KW \d+ anlegen$/.test(String(b.props.accessibilityLabel)));
    expect(cards.length).toBe(8);
    for (const c of cards) expect(c.props.accessibilityHint).toBe('Halten zum Verschieben');
  });

  it('flashScrollIndicators when the board appears scrolling sideways and after the details open and close – not on a re-render', async () => {
    setBoard(8);
    await render(
      <DragProvider>
        <Board inspectorWidth={0} />
      </DragProvider>,
    );
    await act(async () => {});
    expect(flash).toHaveBeenCalledTimes(1);
    // the same board again (a store change that keeps the columns): no flash
    await act(async () => useAppStore.setState({ selectedItemId: 'it-1' }));
    expect(flash).toHaveBeenCalledTimes(1);
    // the details open beside the board (natively the board's own layout gets narrower: fewer whole columns in view): a flash;
    // closed again: another one
    const layoutBoard = (width: number) => act(async () => fireEvent(screen.root!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 700 } } }));
    await screen.rerender(
      <DragProvider>
        <Board inspectorWidth={360} />
      </DragProvider>,
    );
    await layoutBoard(1024 - 360);
    expect(flash).toHaveBeenCalledTimes(2);
    await screen.rerender(
      <DragProvider>
        <Board inspectorWidth={0} />
      </DragProvider>,
    );
    await layoutBoard(1024);
    expect(flash).toHaveBeenCalledTimes(3);
  });

  it('a board that fits never flashes (counter-check: one that scrolls does)', async () => {
    setBoard(4);
    await renderBoard();
    expect(flash).not.toHaveBeenCalled();
    await act(async () => setBoard(8));
    expect(flash).toHaveBeenCalledTimes(1);
  });
});

// r14-wt (Auftrag runde14-1.0.2-teil-d Paket WT, E37; Robin N267 „die Trennungslinien von den Kalenderwochen im Wochenboard, die
// sind zu dezent noch“, N271 „A mit großer KW-Nummer“): natively the board draws the same line between two weeks – 2 pt in weekLine
// at each row's foot, at the frozen KW pane's foot too while the board scrolls sideways – and the KW number of every week in the mono
// semibold face, 16 pt in the wide KW column (iPad across), at the 13 pt of before in the narrow one (iPad upright); its line 18 pt
type Flat = Record<string, unknown>;
const flat = (node: JsonNode): Flat => (StyleSheet.flatten(node.props.style as never) ?? {}) as Flat;
/** Every host node of the tree. */
function hostNodes(node: JsonNode | JsonNode[] | string | null): JsonNode[] {
  if (!node || typeof node === 'string') return [];
  if (Array.isArray(node)) return node.flatMap(hostNodes);
  return [node, ...(node.children ?? []).flatMap(hostNodes)];
}

describe('native board (iPad app): weeks apart – a 2-pt line and a large KW number (r14-wt, E37)', () => {
  const line = PALETTES.lite.weekLine;
  beforeEach(() => {
    useAppStore.setState({ selectedItemId: undefined });
  });

  it('iPad across (1024): one 2-pt line in weekLine at the foot of every row; every KW number 16 pt semibold on its 18-pt line', async () => {
    setBoard(4);
    await renderBoard();
    const labels = screen.getAllByText(/^KW \d+$/);
    expect(labels.length).toBeGreaterThan(2);
    for (const l of labels) expect(StyleSheet.flatten(l.props.style as never)).toMatchObject({ fontSize: 16, lineHeight: 18, fontFamily: FONT.monoSemibold });
    const joints = hostNodes(screen.toJSON() as unknown as JsonNode).filter((n) => {
      const s = flat(n);
      return n.type === 'View' && s.position === 'absolute' && s.bottom === 0 && s.left === 0 && s.right === 0 && s.height === 2 && s.backgroundColor === line;
    });
    expect(joints).toHaveLength(labels.length);
  });

  it('sideways (eight columns): the frozen KW pane carries the line at its foot, 2 pt in weekLine', async () => {
    setBoard(8);
    await renderBoard();
    const labels = screen.getAllByText(/^KW \d+$/);
    const paneFeet = hostNodes(screen.toJSON() as unknown as JsonNode).filter((n) => {
      const s = flat(n);
      return n.type === 'View' && s.borderBottomWidth === 2 && s.borderBottomColor === line;
    });
    expect(paneFeet).toHaveLength(labels.length);
  });

  it('iPad upright (820): the narrow KW column keeps the 13 pt of before, semibold too – „KW 41 •“ is not cut', async () => {
    Dimensions.set({ window: { width: 820, height: 1180, scale: 2, fontScale: 1 }, screen: { width: 820, height: 1180, scale: 2, fontScale: 1 } });
    try {
      setBoard(4);
      await renderBoard();
      await act(async () => fireEvent(screen.root!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 820, height: 1100 } } }));
      const labels = screen.getAllByText(/^KW \d+$/);
      expect(labels.length).toBeGreaterThan(2);
      for (const l of labels) expect(StyleSheet.flatten(l.props.style as never)).toMatchObject({ fontSize: 13, lineHeight: 18, fontFamily: FONT.monoSemibold });
    } finally {
      Dimensions.set({ window: { width: 1024, height: 768, scale: 2, fontScale: 1 }, screen: { width: 1024, height: 768, scale: 2, fontScale: 1 } });
    }
  });
});
