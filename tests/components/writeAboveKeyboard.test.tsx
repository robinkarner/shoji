// r14-gf16 (Auftrag runde14-1.0.1 Paket GF16 „Schreiben über der Tastatur: Wochenboard und Markdown-Editor“, Systemanalyse Z-3):
// natively (jest-expo, iOS) the place being written stays above an on-screen keyboard that covers more than 40 % of the screen –
// Chrome never shows it. The week board (iPad held landscape) scrolls the card whose title is being written above the keys, also
// when it grows by a line, from its box in the layout (the band it hands the rule is the card's place in the published geometry),
// with a room as tall as the keyboard below the content (the shared building block keyboardInset.ts, as the calendar's card since
// GF6); the keys going down take the room back. The building block itself: cover, room and the call to the host after the room
// stands. The files' editor: tests/components/writeAboveKeyboardEditor.test.tsx.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { useEffect, useRef } from 'react';
import { Dimensions, Keyboard, ScrollView, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';

import type { Column, Item } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import type { BoardGeometry } from '@/core/layout/geometry';
import { type AboveKeyboard, type ContentBand, KEYBOARD_GAP, scrollAboveKeyboard } from '@/core/layout/keyboardReveal';
import { Board } from '@/ui/board/Board';
import { COLUMN_HEADER_H } from '@/ui/board/ColumnHeader';
import { type KeyboardCoverChange, type KeyboardRoom, useKeyboardCover } from '@/ui/common/keyboardInset';
import { DragProvider, type DragShared, useDragShared } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';
import { resetTitleSessionForTests, useTitleSession as useTitleDraft } from '@/ui/state/titleSession';

const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});
// the rule itself (Vitest: tests/unit/keyboardReveal.test.ts), recorded: the band the board hands it and what it knows
jest.mock('@/core/layout/keyboardReveal', () => {
  const actual = jest.requireActual<typeof import('@/core/layout/keyboardReveal')>('@/core/layout/keyboardReveal');
  return { ...actual, scrollAboveKeyboard: jest.fn(actual.scrollAboveKeyboard) };
});
const rule = scrollAboveKeyboard as unknown as { mock: { calls: [ContentBand, AboveKeyboard][] }; mockClear: () => void };

/** iPad held landscape (pt), as Robin's iPad 13 runs the app. */
const SCREEN = { width: 1180, height: 820 };
/** The board's vertical scroll view in the window: below the top bar (61) and the column heads, down to the window's foot. */
const SCROLL_TOP = 61 + COLUMN_HEADER_H;
const SCROLL_H = SCREEN.height - SCROLL_TOP;
/** The software keyboard with its shortcut bar, landscape: 42 % of the screen's height (more than 40 %). */
const KEYS = Math.round(SCREEN.height * 0.42);
/** What can be seen above the keys, the gap kept on both sides. */
const ABOVE = SCROLL_H - KEYS - KEYBOARD_GAP;

/** The keyboard's listeners as the building block registers them (iOS in jest-expo: keyboardWillShow / keyboardWillHide). */
let keyboard: Record<string, (e: unknown) => void> = {};
type ScrollCall = { x?: number; y?: number; animated?: boolean };
const scrollTo = (ScrollView.prototype as unknown as { scrollTo: { mock: { calls: [ScrollCall][] }; mockClear: () => void } }).scrollTo;
type Measure = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

const original = Dimensions.get('window');
beforeAll(() => {
  Dimensions.set({ window: { ...SCREEN, scale: 2, fontScale: 1 }, screen: { ...SCREEN, scale: 2, fontScale: 1 } });
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});
beforeEach(() => {
  keyboard = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    keyboard[name] = fn;
    return { remove: () => undefined };
  }) as never);
  // the scroll view's frame in the window (natively measureInWindow)
  jest.spyOn(ScrollView.prototype as unknown as Measure, 'measureInWindow').mockImplementation((cb) => cb(0, SCROLL_TOP, SCREEN.width, SCROLL_H));
  scrollTo.mockClear();
  rule.mockClear();
});
afterEach(async () => {
  await act(async () => useTitleEdit.getState().stop());
  resetTitleSessionForTests();
  jest.restoreAllMocks();
});

/** Two animation frames and the effects after them (the room is laid out before the host hears of it). */
const frames = () => act(async () => new Promise<void>((r) => setTimeout(r, 40)));
const showKeyboard = async (height: number) => {
  await act(async () => keyboard.keyboardWillShow?.({ endCoordinates: { height, screenY: SCREEN.height - height, screenX: 0, width: SCREEN.width } }));
  await frames();
};
const hideKeyboard = async () => {
  await act(async () => keyboard.keyboardWillHide?.({ endCoordinates: { height: 0, screenY: SCREEN.height, screenX: 0, width: SCREEN.width } }));
  await frames();
};

const COLUMNS: Column[] = ['Arbeit', 'Haushalt', 'Projekte'].map((name, i) => ({ id: `col-${i + 1}`, name, colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 }));

/** The current week's first cell full: nine cards, the last far down – under a keyboard of 42 %. */
function fillBoard(): string {
  const week = useAppStore.getState().currentWeek;
  const items: Record<string, Item> = {};
  for (let i = 1; i <= 9; i++) {
    const id = `it-${i}`;
    items[id] = { id, title: `Aufgabe ${i} mit einem Titel`, columnId: 'col-1', week, sortKey: `a${i}`, createdAt: 1, updatedAt: 1 };
  }
  useAppStore.setState({ columns: COLUMNS, items, selectedItemId: undefined, settings: { ...DEFAULT_SETTINGS, theme: 'lite', density: 'comfortable', hiddenColumnIds: [] } });
  return 'it-9';
}

/** The drag context's values the board publishes (geometry, scroll offset, content height), read by the tests. */
const seen: { shared: DragShared | null } = { shared: null };
function Probe() {
  const d = useDragShared();
  useEffect(() => {
    seen.shared = d;
  }, [d]);
  return null;
}

/** The card's middle in the board's scroll content, from the geometry the board published (the drag's hit test reads the same). */
function cardMiddle(id: string): number {
  const g = seen.shared?.geometry.value as BoardGeometry | null | undefined;
  const cell = g?.cells.find((c) => c.itemIds.includes(id));
  expect(cell).toBeTruthy();
  return cell!.midYs[cell!.itemIds.indexOf(id)];
}

/** The band the board handed the rule last, with what it knew. */
function lastBand(): { band: ContentBand; known: AboveKeyboard } {
  const call = rule.mock.calls.at(-1);
  expect(call).toBeTruthy();
  return { band: call![0], known: call![1] };
}

/** The vertical view's last scroll the board asked for (the horizontal one gets y 0 and its own x). */
function lastY(): number | undefined {
  return scrollTo.mock.calls
    .map((c) => c[0])
    .filter((c) => c.x === 0 && typeof c.y === 'number')
    .at(-1)?.y;
}

async function renderBoard(): Promise<void> {
  await render(
    <DragProvider>
      <Probe />
      <Board inspectorWidth={0} />
    </DragProvider>,
  );
  await act(async () => {});
}

describe('week board natively: the card being written stays above the keyboard (requirement 1)', () => {
  it('a title opened low on the board is scrolled above a keyboard of 42 % – whole, 16 px from the keys and below the heads', async () => {
    const id = fillBoard();
    await renderBoard();
    await act(async () => useTitleEdit.getState().start(id));
    const scrollBefore = seen.shared?.scrollY.value ?? 0;
    // no keyboard yet: the rule is not asked
    expect(rule.mock.calls).toHaveLength(0);
    await showKeyboard(KEYS);
    const { band, known } = lastBand();
    // the band is the card: its box around the middle the board published, as tall as a card
    expect(Math.abs((band.top + band.bottom) / 2 - cardMiddle(id))).toBeLessThan(1);
    expect(band.bottom - band.top).toBeGreaterThanOrEqual(44);
    // what the board knew: the keyboard covers its scroll view by the keys' height, the view's height, the room below the content
    expect(known.covered).toBe(KEYS);
    expect(known.viewportH).toBe(SCROLL_H);
    expect(known.scrollY).toBe(scrollBefore);
    // the card lay under the keys
    expect(band.bottom - scrollBefore).toBeGreaterThan(SCROLL_H - KEYS);
    const y = lastY();
    expect(y).toBeDefined();
    // now seen above them: the whole card between the heads and the keyboard, the gap kept; reachable with the room
    expect(band.top - (y ?? 0)).toBeGreaterThanOrEqual(KEYBOARD_GAP - 0.5);
    expect(band.bottom - (y ?? 0)).toBeLessThanOrEqual(ABOVE + 0.5);
    expect(y).toBeLessThanOrEqual(known.maxScrollY);
    // the scroll the board set itself: animated with the keys
    expect(scrollTo.mock.calls.at(-1)?.[0].animated).toBe(true);
  });

  it('the card grows by a line while it is written: the board follows it, never per keystroke', async () => {
    const id = fillBoard();
    await renderBoard();
    await act(async () => useTitleEdit.getState().start(id));
    await showKeyboard(KEYS);
    const first = lastBand().band;
    const firstY = lastY() ?? 0;
    rule.mockClear();
    scrollTo.mockClear();
    // a character that changes no line count: the box stays, nothing is asked, nothing scrolls
    await act(async () => useTitleDraft.setState({ id, text: 'Aufgabe 9 mit einem Titel!' }));
    await frames();
    expect(rule.mock.calls).toHaveLength(0);
    expect(lastY()).toBeUndefined();
    // a long title: the card grows downward (K-E1) – the board scrolls with it
    await act(async () => useTitleDraft.setState({ id, text: 'Aufgabe neun mit einem sehr langen Titel, der in diesem Kasterl über mehrere Zeilen umbricht und immer weiter wächst' }));
    await frames();
    const { band } = lastBand();
    expect(band.top).toBe(first.top);
    expect(band.bottom).toBeGreaterThan(first.bottom);
    const y = lastY();
    expect(y).toBeGreaterThan(firstY);
    expect(band.bottom - (y ?? 0)).toBeLessThanOrEqual(ABOVE + 0.5);
  });

  it('without a title being written the keyboard moves nothing; a title opened with the keys up goes above them; the keys going down give the room back', async () => {
    const id = fillBoard();
    await renderBoard();
    await showKeyboard(KEYS);
    expect(rule.mock.calls).toHaveLength(0);
    expect(lastY()).toBeUndefined();
    await act(async () => useTitleEdit.getState().start(id));
    await frames();
    const { band } = lastBand();
    const y = lastY() ?? 0;
    expect(band.bottom - y).toBeLessThanOrEqual(ABOVE + 0.5);
    // a scroll that stood in the keyboard's room (the last row's card was written; natively the scroll handler reports it): the keys
    // going down bring it back to the end of the content – the rows' height and the touch's reserve below them (under 200 px)
    const total = seen.shared?.totalHeight.value ?? 0;
    expect(total).toBeGreaterThan(SCROLL_H);
    if (seen.shared) seen.shared.scrollY.value = total + 300;
    scrollTo.mockClear();
    await hideKeyboard();
    const back = lastY();
    expect(back).toBeDefined();
    expect(back).toBeGreaterThanOrEqual(total - SCROLL_H);
    expect(back).toBeLessThan(total - SCROLL_H + 200);
  });

  it('a scroll within the content stays when the keys go down', async () => {
    const id = fillBoard();
    await renderBoard();
    await act(async () => useTitleEdit.getState().start(id));
    await showKeyboard(KEYS);
    if (seen.shared) seen.shared.scrollY.value = lastY() ?? 0;
    scrollTo.mockClear();
    await hideKeyboard();
    expect(lastY()).toBeUndefined();
  });
});

describe('the building block (keyboardInset.ts useKeyboardCover)', () => {
  const host: { room: KeyboardRoom | null } = { room: null };
  function Host({ heard }: { heard: KeyboardCoverChange[] }) {
    const ref = useRef<ScrollView>(null);
    const room = useKeyboardCover(ref);
    const { cover } = room;
    useEffect(() => {
      host.room = room;
    });
    useEffect(() => cover.listen((c) => heard.push(c)), [cover, heard]);
    return (
      <ScrollView ref={ref}>
        <Animated.View testID="room" style={room.roomStyle} />
      </ScrollView>
    );
  }

  it('covers the measured view from below, draws a room as tall, tells the host once it stands, and takes it back', async () => {
    const heard: KeyboardCoverChange[] = [];
    const view = await render(<Host heard={heard} />);
    await showKeyboard(KEYS);
    expect(host.room?.cover.shown()).toBe(true);
    expect(host.room?.cover.covered()).toBe(KEYS);
    expect(heard.at(-1)).toEqual({ shown: true, covered: KEYS, before: 0, viewH: SCROLL_H });
    // the room's height (laid out on the UI thread natively; the mock evaluates the style when the host renders)
    await view.rerender(<Host heard={heard} />);
    expect(StyleSheet.flatten(screen.getByTestId('room').props.style)).toMatchObject({ height: KEYS });
    await hideKeyboard();
    expect(host.room?.cover.shown()).toBe(false);
    expect(heard.at(-1)).toEqual({ shown: false, covered: 0, before: KEYS, viewH: 0 });
    await view.rerender(<Host heard={heard} />);
    expect(StyleSheet.flatten(screen.getByTestId('room').props.style)).toMatchObject({ height: 0 });
  });

  it('a view that ends above the keyboard (Android resized the window) is not covered and gets no room', async () => {
    const heard: KeyboardCoverChange[] = [];
    jest.spyOn(ScrollView.prototype as unknown as Measure, 'measureInWindow').mockImplementation((cb) => cb(0, SCROLL_TOP, SCREEN.width, SCROLL_H - KEYS));
    await render(<Host heard={heard} />);
    await showKeyboard(KEYS);
    expect(host.room?.cover.covered()).toBe(0);
    expect(heard.at(-1)).toMatchObject({ shown: true, covered: 0 });
  });
});
