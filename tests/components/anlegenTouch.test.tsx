// r14-gf5 (Auftrag runde14-1.0.1 Paket GF5 „Anlegen am Touch“; N214-2
// ; diagnosis anlegen-touch): the
// board's creating at the touch as the iOS app renders it (jest-expo, iOS) – what Chrome never showed:
// - the field's two buttons hit at rest (expectHitTestable: no ancestor below opacity 0.01, which UIKit leaves out of the hit test
//   with its subtree) and take the lower 44 px of an empty cell; only their faces rest at opacity 0;
// - a press on the hidden field reveals it, a press on the shown one creates, two in a row create two;
// - the tapped cell is one quiet step raised (laneRaised);
// - the cell's and the table's taps have no time limit (TAP_ANY_DURATION_MS; Gesture Handler's 500 ms failed a slow tap);
// - both scroll views of the board keep a tap on a button inside while the keyboard is up (keyboardShouldPersistTaps „handled“);
// - the mark „Tipp daneben“ lapses natively (requirement 6): after DISMISS_MARK_MS or at the next touch start at the root.
// r14-al1 (Auftrag runde14-1.0.2-teil-d Paket AL1, E40, E47, Abnahme (b) und (e); L-78 with N283): the first tap – on a cell's free
// area or on its hidden field – chooses the area (tone, ring, the two buttons framed), a tap on a button of the chosen area creates
// there and lets the area go, so a quick second tap only chooses again; a tap beside lets it go.
// r14-et (Auftrag runde14-1.1-marke-1 Paket ET; N310, L-78): the first tap on an element from 768 px writes – until then
// (r14-al1, E40 (2)) it only chose and the second wrote.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Dimensions, StyleSheet, View } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';

import type { Column, Item } from '@/core/domain/types';
import { DEFAULT_SETTINGS } from '@/core/domain/types';
import { ADD_FIELD_H, ADD_FIELD_HIT, CELL_PADDING } from '@/core/layout/cellColumns';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { chooseArea, chosenArea, clearArea, screenReaderOn } from '@/ui/board/addFieldReveal';
import { Board } from '@/ui/board/Board';
import { consumeDismissTap, handleCardTap, ROOT_TOUCH_PROPS } from '@/ui/board/cardTap';
import { handleBlockTap } from '@/ui/calendar/blockTap';
import { DragProvider } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';
import { emitCreateCommand } from '@/ui/state/createCommand';
import { DISMISS_MARK_MS, markDismissPress, noteRootTouchStart, useColumnsEditor, useTitleEdit } from '@/ui/state/itemUi';
import { PALETTES } from '@/ui/theme/tokens';

import { expectHitTestable, type HitNode } from './hitTestable';

// as tests/components/BoardNative.test.tsx: an inactive frame callback, no database, the scene module replaced
const reanimatedMock = jest.requireMock<Record<string, unknown>>('react-native-reanimated');
reanimatedMock.useFrameCallback ??= () => ({ setActive: () => undefined, isActive: false, callbackId: -1 });
jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
// r14-et: the calendar's tap (blockTap) brings the router with its detail card
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() } }));
jest.mock('@/ui/app/viewScene', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useViewSceneActive: () => true, ViewActiveContext: createContext(true), ViewKeyContext: createContext('board') };
});
// r14-al1: each Gesture Handler detector leaves its gesture on its child's view (`testGesture`, as detailsTapBeside.test.tsx) –
// a cell's or a card's own tap is the single Tap of the detector on it
jest.mock('react-native-gesture-handler', () => {
  const actual = jest.requireActual<Record<string, unknown>>('react-native-gesture-handler');
  const React = jest.requireActual<typeof import('react')>('react');
  const Detector = (props: { gesture: unknown; children: ReactElement }) =>
    React.createElement(actual.GestureDetector as never, { ...props, children: React.cloneElement(props.children, { testGesture: props.gesture } as never) } as never);
  return { ...actual, GestureDetector: Detector };
});

const NAMES = ['Arbeit', 'Sport', 'Zuhause'];
const column = (i: number): Column => ({ id: `col-${i + 1}`, name: NAMES[i], colorKey: 'blue', order: i, createdAt: 1, updatedAt: 1 });
const press = { nativeEvent: { pageX: 10, pageY: 10 } };
const addFresh = jest.fn(async (..._args: unknown[]) => undefined);

/** Three columns; one card in the first column's cell of the current week – the other cells are empty. */
function setBoard(theme: 'lite' | 'deep' = 'lite'): void {
  const week = useAppStore.getState().currentWeek;
  const items: Record<string, Item> = { 'it-1': { id: 'it-1', title: 'Angebot schreiben', columnId: 'col-1', week, sortKey: 'a0', createdAt: 1, updatedAt: 1 } };
  useAppStore.setState({
    columns: NAMES.map((_, i) => column(i)),
    items,
    selectedItemId: undefined,
    settings: { ...DEFAULT_SETTINGS, theme, density: 'comfortable', hiddenColumnIds: [] },
    addFreshItem: addFresh as never,
  });
}

async function renderBoard(): Promise<void> {
  await render(
    <DragProvider>
      <Board inspectorWidth={0} />
    </DragProvider>,
  );
  await act(async () => {});
}

type Inst = HitNode & { children?: unknown[]; queryAll(p: (n: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const flat = (n: { props: Record<string, unknown> }) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>;
/** A button of a cell's field (in its 44-px hit area) – the floating pair at the touch names its buttons alike. */
function inField(b: unknown): boolean {
  for (let n: HitNode | null = (b as HitNode).parent; n; n = n.parent) if (flat(n).height === ADD_FIELD_HIT && flat(n).bottom !== undefined) return true;
  return false;
}

/** Whether `n` lies below `outer` (its parent chain). */
function within(n: HitNode, outer: HitNode): boolean {
  for (let p = n.parent; p; p = p.parent) if (p === outer) return true;
  return false;
}

/** A board cell's background (its lane edges, the row's height). */
const isCell = (n: Inst) => typeof n.type === 'string' && flat(n).borderLeftWidth === 1 && flat(n).borderRightWidth === 1 && flat(n).top === 0 && flat(n).bottom === 0;
/** r14-al1: the chosen area's rings (2-px views in the accent). */
const rings = (accent: string) => root().queryAll((n) => typeof n.type === 'string' && flat(n).borderWidth === 2 && flat(n).borderColor === accent);

/** r14-al1: the single Tap of the detector on `host` (or its nearest ancestor with one) ran to its end at the row's `y`. */
async function gestureTap(host: Inst, y = 12): Promise<void> {
  let n: Inst | null = host;
  while (n && !n.props.testGesture) n = (n as unknown as { parent: Inst | null }).parent;
  if (!n) throw new Error('no GestureDetector on the target');
  const g = n.props.testGesture as { toGestureArray(): { handlerName: string; config: { numberOfTaps?: number }; handlers: { onEnd?: (e: object, ok: boolean) => void } }[] };
  const single = g.toGestureArray().find((p) => p.handlerName === 'TapGestureHandler' && (p.config.numberOfTaps ?? 1) === 1 && p.handlers.onEnd);
  if (!single) throw new Error('no single tap on the detector');
  await act(async () => single.handlers.onEnd!({ absoluteX: 300, absoluteY: 500, x: 12, y, numberOfPointers: 1, pointerType: 0, handlerTag: 1, state: 5, duration: 80 }, true));
}

/**
 * A cell's buttons by their names – kind, column and week since R14-AL1-B3 (Anforderung 6 „Aufgabe in Sport, KW 48 anlegen“; L-78:
 * until then „Aufgabe anlegen“ in every cell).
 */
const TASK_NAME = /^Aufgabe in .+, KW \d+ anlegen$/;
const EVENT_NAME = /^Termin in .+, KW \d+ anlegen$/;

/** The face of the chosen area's „Aufgabe“ (framed: controlEdge since R14-AL1-G5) and its button. */
function chosenTaskButton(theme: 'lite' | 'deep'): Inst | undefined {
  const face = root().queryAll((n) => n.props.testID === 'addface-task' && flat(n).borderColor === PALETTES[theme].controlEdge)[0];
  let b: Inst | null = face ?? null;
  while (b && b.props.accessibilityRole !== 'button') b = (b as unknown as { parent: Inst | null }).parent;
  return b ?? undefined;
}

const original = Dimensions.get('window');
beforeAll(() => {
  // the iPad held upright (820 × 1180 pt), the touch board
  Dimensions.set({ window: { width: 820, height: 1180, scale: 2, fontScale: 1 }, screen: { width: 820, height: 1180, scale: 2, fontScale: 1 } });
});
afterAll(() => {
  Dimensions.set({ window: original, screen: original });
});
beforeEach(() => {
  addFresh.mockClear();
  clearArea();
});

describe('Anlegen am Touch (r14-gf5, iOS)', () => {
  it('runs as the iOS app (no document: the native branch of the mark „Tipp daneben“)', () => {
    expect(typeof document).toBe('undefined');
  });

  it('the lower 44 px of an empty cell show the field: both buttons hit at rest, only their faces rest at opacity 0', async () => {
    setBoard();
    await renderBoard();
    // found without includeHiddenElements: neither a button nor an ancestor rests at opacity 0 any more
    const tasks = screen.getAllByRole('button', { name: TASK_NAME }).filter(inField);
    const events = screen.getAllByRole('button', { name: EVENT_NAME }).filter(inField);
    expect(tasks.length).toBeGreaterThan(3);
    expect(events).toHaveLength(tasks.length);
    for (const b of [...tasks, ...events]) {
      expectHitTestable(b as unknown as HitNode);
      // its face fades (opacity 0 at rest), never the button
      const inside = root().queryAll((n) => within(n, b as unknown as HitNode));
      expect({ reader: screenReaderOn.value, opacities: inside.map((n) => flat(n).opacity) }).toEqual({ reader: 0, opacities: expect.arrayContaining([0]) });
    }
    // the hit area: 44 px from 1 px below the cell's foot – the lower 43 px of the cell and the joint (diagnosis: before, only the
    // upper 29 px of a 72-px empty cell showed the field, the lower 43 were dead)
    let wrap: HitNode | null = tasks[0] as unknown as HitNode;
    while (wrap && flat(wrap).height !== ADD_FIELD_HIT) wrap = wrap.parent;
    expect(wrap).not.toBeNull();
    const box = flat(wrap as HitNode);
    expect(box.bottom).toBe(CELL_PADDING - (ADD_FIELD_HIT - ADD_FIELD_H) / 2);
    expect((box.bottom as number) + ADD_FIELD_HIT).toBeGreaterThanOrEqual(43);
  });

  // r14-al1 (E47, Abnahme (e); L-78: until then two presses in a row on the shown field created two items)
  it('a press on the hidden field only chooses its cell; on the chosen field „Aufgabe“ creates one item and lets the area go – a quick second press chooses again', async () => {
    setBoard();
    await renderBoard();
    const b = screen.getAllByRole('button', { name: TASK_NAME }).filter(inField)[0];
    expect(chosenArea.value).toBe('');
    await fireEvent(b, 'pressIn');
    await fireEvent.press(b, press);
    // its cell is the chosen area (the key „<week>/<column>“), nothing is created
    const key = chosenArea.value;
    expect(key).toMatch(/^\d{4}-W\d{2}\/col-\d$/);
    expect(addFresh).not.toHaveBeenCalled();
    const [week, col] = key.split('/');
    await fireEvent(b, 'pressIn');
    await fireEvent.press(b, press);
    expect(addFresh).toHaveBeenCalledTimes(1);
    expect(addFresh).toHaveBeenLastCalledWith(week, col, 'inline', undefined, 'task');
    expect(chosenArea.value).toBe('');
    await fireEvent(b, 'pressIn');
    await fireEvent.press(b, press);
    expect(addFresh).toHaveBeenCalledTimes(1);
    expect(chosenArea.value).toBe(key);
  });

  it('the chosen cell is one quiet step raised (laneRaised) with its ring in the accent; the others keep their lane', async () => {
    setBoard('deep');
    const week = useAppStore.getState().currentWeek;
    await renderBoard();
    const raised = PALETTES.deep.laneRaised;
    expect(root().queryAll((n) => isCell(n) && flat(n).backgroundColor === raised)).toHaveLength(0);
    expect(rings(PALETTES.deep.accent).filter((n) => flat(n).opacity === 1)).toHaveLength(0);
    await screen.unmount();
    chooseArea(`${week}/col-3`);
    await renderBoard();
    expect(root().queryAll((n) => isCell(n) && flat(n).backgroundColor === raised)).toHaveLength(1);
    // E47 „eine Akzentkante innen (keine Layoutänderung)“: one ring shows, 2 px inside the cell
    const shown = rings(PALETTES.deep.accent).filter((n) => flat(n).opacity === 1);
    expect(shown).toHaveLength(1);
    expect(flat(shown[0])).toMatchObject({ position: 'absolute', borderWidth: 2, left: 1, right: 1, top: 1, bottom: 1 });
    // in the current week the cell lay on laneCurrent before: the raised tone is lighter (tokens, contrast test „getippte Zelle“)
    expect(raised).not.toBe(PALETTES.deep.laneCurrent);
  });

  it('no tap of the native board keeps Gesture Handler’s 500 ms: each sets its limit, the cell and the table none (TAP_ANY_DURATION_MS)', async () => {
    setBoard();
    // every Tap the board builds, with its chain's configuration read after the render
    type G = { config: { maxDurationMs?: number; maxDist?: number; numberOfTaps?: number } };
    const created: G[] = [];
    const realTap = Gesture.Tap.bind(Gesture);
    const spy = jest.spyOn(Gesture, 'Tap').mockImplementation(() => {
      const g = realTap();
      created.push(g as unknown as G);
      return g;
    });
    try {
      await renderBoard();
    } finally {
      spy.mockRestore();
    }
    expect(created.length).toBeGreaterThan(10);
    // none without a limit of its own (the static guard's rule tap-max-duration, here at run time)
    expect(created.filter((g) => g.config.maxDurationMs === undefined)).toEqual([]);
    // the cell's tap (r14-al1: its double tap is gone) and the table's tap: no limit (the cards keep theirs, the heads' double tap the hold)
    expect(created.filter((g) => g.config.maxDurationMs === TAP_ANY_DURATION_MS).length).toBeGreaterThan(3);
  });

  // r14-al1 (E47, E40 (1); Abnahme (b) „Tipp auf freie Fläche zeigt „Aufgabe“ und „Termin“, zweiter Tipp legt an, Tipp daneben verwirft“)
  it('a tap on a cell’s free area chooses it – „Aufgabe“ and „Termin“ framed –, „Aufgabe“ creates there; a tap beside lets the area go', async () => {
    setBoard();
    await renderBoard();
    const cells = root().queryAll((n) => isCell(n) && !!n.props.testGesture);
    expect(cells.length).toBeGreaterThan(3);
    await gestureTap(cells[cells.length - 1], 60);
    const key = chosenArea.value;
    expect(key).toMatch(/^\d{4}-W\d{2}\/col-\d$/);
    expect(addFresh).not.toHaveBeenCalled();
    // its two buttons show framed (the face's mapper reads the area: opacity 1)
    const b = chosenTaskButton('lite');
    expect(b).toBeDefined();
    const face = root().queryAll((n) => n.props.testID === 'addface-task' && flat(n).borderColor === PALETTES.lite.controlEdge)[0];
    expect(flat(face).opacity).toBe(1);
    const [week, col] = key.split('/');
    await fireEvent(b as never, 'pressIn');
    await fireEvent.press(b as never, press);
    expect(addFresh).toHaveBeenCalledTimes(1);
    expect(addFresh).toHaveBeenLastCalledWith(week, col, 'inline', undefined, 'task');
    // chosen again, then a tap beside (the week column's table) lets it go without creating
    await gestureTap(cells[cells.length - 1], 60);
    expect(chosenArea.value).toBe(key);
    const table = root().queryAll((n) => typeof n.type === 'string' && !!n.props.testGesture && !isCell(n) && flat(n).position === 'absolute' && flat(n).left === 0 && flat(n).right === 0 && flat(n).top === 0 && flat(n).bottom === 0)[0];
    expect(table).toBeDefined();
    await gestureTap(table);
    expect(chosenArea.value).toBe('');
    expect(addFresh).toHaveBeenCalledTimes(1);
  });

  it('a quick double tap on free area creates nothing (E40 (4): the cell’s double tap that created a task is gone)', async () => {
    setBoard();
    await renderBoard();
    const cell = root().queryAll((n) => isCell(n) && !!n.props.testGesture)[1];
    const g = cell.props.testGesture as { toGestureArray(): { handlerName: string; config: { numberOfTaps?: number } }[] };
    expect(g.toGestureArray().filter((p) => p.handlerName === 'TapGestureHandler' && (p.config.numberOfTaps ?? 1) > 1)).toEqual([]);
    await gestureTap(cell, 60);
    await gestureTap(cell, 60);
    expect(addFresh).not.toHaveBeenCalled();
    expect(chosenArea.value).not.toBe('');
  });

  // r14-et (Auftrag runde14-1.1-marke-1 Paket ET, Abnahme (a); N310; L-78 with N310): from
  // r14-al1 until here (E40 (2)) the first tap only chose and a second one wrote
  it('the first tap on an element from 768 px writes: chosen, its title open in the card, no further tap', async () => {
    setBoard();
    await renderBoard();
    await act(async () => useTitleEdit.getState().stop());
    const card = root().queryAll((n) => typeof n.type === 'string' && String(n.props.accessibilityLabel ?? '').startsWith('Angebot schreiben'))[0];
    expect(card).toBeDefined();
    expect(useTitleEdit.getState().editingId).toBeUndefined();
    await gestureTap(card);
    expect(useAppStore.getState().selectedItemId).toBe('it-1');
    // in the card itself, not in the details' title; the caret stands at the end (only a new item's title opens marked), and nothing
    // is written yet – a pull still drags the card (U-E8)
    expect(useTitleEdit.getState()).toMatchObject({ editingId: 'it-1', panelId: undefined, freshId: undefined, writingId: undefined });
    // the field stands in the card – the native text input that brings the keyboard
    const inputs = root().queryAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Titel bearbeiten' && n.props.value === 'Angebot schreiben');
    expect(inputs).toHaveLength(1);
    await act(async () => useTitleEdit.getState().stop());
  });

  // r14-et (grobes Kriterium (a), V736): what one tap leaves behind is the same in the board and in the calendar
  it('a first tap on the card (handleCardTap) and on a calendar item (handleBlockTap) leave the same: chosen, title open, not yet written', async () => {
    const after = async (tap: () => void) => {
      setBoard();
      await act(async () => useTitleEdit.getState().stop());
      // past the double tap's window of the tap before
      await act(async () => {
        await new Promise((r) => setTimeout(r, 420));
      });
      await act(async () => tap());
      const { editingId, panelId, freshId, writingId } = useTitleEdit.getState();
      const state = { selected: useAppStore.getState().selectedItemId, editingId, panelId, freshId, writingId };
      await act(async () => useTitleEdit.getState().stop());
      return state;
    };
    const select = (id: string) => useAppStore.getState().select(id);
    const card = await after(() => handleCardTap('it-1', 300, 500, select, { left: 280, right: 420 }));
    const block = await after(() => handleBlockTap('it-1', 300, 500, select));
    expect(card).toEqual({ selected: 'it-1', editingId: 'it-1', panelId: undefined, freshId: undefined, writingId: undefined });
    expect(block).toEqual(card);
  });

  // Nachbesserung r14-al1 (R14-AL1-B7; Anforderung 1 „im Bearbeitungsmodus der Spalten nicht (dort wie heute)“)
  it('in the column edit mode a tap on free area chooses nothing; out of it the same tap chooses', async () => {
    setBoard();
    await renderBoard();
    const cell = root().queryAll((n) => isCell(n) && !!n.props.testGesture)[1];
    await act(async () => useColumnsEditor.getState().setActive(true));
    await gestureTap(cell, 60);
    expect(chosenArea.value).toBe('');
    expect(rings(PALETTES.lite.accent).filter((n) => flat(n).opacity === 1)).toHaveLength(0);
    await act(async () => useColumnsEditor.getState().setActive(false));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 420));
    });
    await gestureTap(cell, 60);
    expect(chosenArea.value).toMatch(/^\d{4}-W\d{2}\/col-\d$/);
  });

  // Nachbesserung r14-al1 (R14-AL1-G2; G5 „was ist, wenn das Seitenmenü offen ist“): the board took the panel's width back and the
  // chosen cell landed beside the finger
  it('with an element’s details open the first tap on free area only closes them; the next one chooses', async () => {
    setBoard();
    await renderBoard();
    await act(async () => useAppStore.setState({ selectedItemId: 'it-1' }));
    const cell = root().queryAll((n) => isCell(n) && !!n.props.testGesture)[1];
    // past the double tap's window of the case before (the last free tap is the module's)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 420));
    });
    await gestureTap(cell, 60);
    expect(useAppStore.getState().selectedItemId).toBeUndefined();
    expect(chosenArea.value).toBe('');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 420));
    });
    await gestureTap(cell, 60);
    expect(chosenArea.value).toMatch(/^\d{4}-W\d{2}\/col-\d$/);
  });

  // Nachbesserung r14-al1 (R14-AL1-G1: in the corner the „+“ covered the chosen cell's „Termin“; R14-AL1-B8, N222: natively the
  // sheet opened over a ring that stayed)
  it('the one „+“ gives way while an area is chosen (no press reaches it); the key N’s sheet lets the area go', async () => {
    setBoard();
    await renderBoard();
    const slot = () => flat(screen.getByRole('button', { name: 'Neu anlegen', includeHiddenElements: true }).parent as never);
    expect(slot()).toMatchObject({ opacity: 1, pointerEvents: 'auto' });
    const cell = root().queryAll((n) => isCell(n) && !!n.props.testGesture)[1];
    await gestureTap(cell, 60);
    expect(chosenArea.value).not.toBe('');
    expect(slot()).toMatchObject({ opacity: 0, pointerEvents: 'none' });
    // the key N at the touch opens the sheet „Neu“ (E48): the area goes, the „+“ is back
    await act(async () => {
      emitCreateCommand('board');
    });
    expect(chosenArea.value).toBe('');
    expect(screen.getByTestId('newsheet', { includeHiddenElements: true })).toBeTruthy();
    expect(slot()).toMatchObject({ opacity: 1, pointerEvents: 'auto' });
  });

  // Nachbesserung r14-al1 (R14-AL1-B4: the whole cell rose for a chosen compartment; R14-AL1-G4: a chosen cell's hollows lost their
  // surface – the stages' words stood loose)
  it('a chosen compartment rises alone; in a chosen cell the hollows sink one step below the raised tone (surface2)', async () => {
    setBoard('deep');
    const week = useAppStore.getState().currentWeek;
    const cols = useAppStore.getState().columns.map((c) => (c.id === 'col-2' ? { ...c, slots: [{ id: 's-a', label: 'Früh' }, { id: 's-b', label: 'Spät' }] } : c));
    await act(async () => useAppStore.setState({ columns: cols }));
    const deep = PALETTES.deep;
    const raisedCells = () => root().queryAll((n) => isCell(n) && flat(n).backgroundColor === deep.laneRaised);
    const fills = (bg: string) => root().queryAll((n) => typeof n.type === 'string' && !isCell(n) && flat(n).backgroundColor === bg && flat(n).borderRadius !== undefined && flat(n).top !== undefined);
    chooseArea(`${week}/col-2/s-a`);
    await renderBoard();
    // the cell keeps its tone, the chosen compartment rises
    expect(raisedCells()).toHaveLength(0);
    expect(fills(deep.laneRaised)).toHaveLength(1);
    expect(rings(deep.accent).filter((n) => flat(n).opacity === 1)).toHaveLength(1);
    await screen.unmount();
    chooseArea(`${week}/col-2`);
    await renderBoard();
    expect(raisedCells()).toHaveLength(1);
    // both hollows keep a surface of their own
    expect(fills(deep.surface2)).toHaveLength(2);
    expect(fills(deep.laneRaised)).toHaveLength(0);
  });

  it('both scroll views of the board keep a press on a button inside while the keyboard is up („handled“)', async () => {
    setBoard();
    await renderBoard();
    const views = root().queryAll((n) => n.type === 'RCTScrollView');
    expect(views.length).toBeGreaterThanOrEqual(2);
    for (const v of views) expect(v.props.keyboardShouldPersistTaps).toBe('handled');
  });
});

// requirement 6 (Systemanalyse zustand, probe probe-dismiss.mjs): natively nothing reset the mark – a blur without a tap of its
// own left it standing and the next tap much later was swallowed
describe('Marke „Tipp daneben“ verfällt nativ (r14-gf5)', () => {
  it('Blur ohne Tipp, dann Tipp ins leere Kalenderfeld legt an', async () => {
    // the title in a block ends by a blur without a tap (the iPad's key „hide keyboard“): the blur marks the press
    markDismissPress('title');
    // the tap that ended it would take the mark at once („ends only“) …
    expect(consumeDismissTap()).toBe(true);
    // … but none came: much later a tap into the empty calendar (createFlow pressAt: consumeDismissTap()) is no dismissal
    markDismissPress('title');
    await act(async () => {
      await new Promise((r) => setTimeout(r, DISMISS_MARK_MS + 50));
    });
    expect(consumeDismissTap()).toBe(false);
  });

  it('Spaltenname-Blur, dann Kasterl-Tipp wählt', () => {
    // a column name ends by a blur ('other': „ends only“ everywhere)
    markDismissPress();
    // the next touch starts at the root (src/app/_layout.tsx onTouchStartCapture): the mark of the earlier press lapses
    noteRootTouchStart();
    // the card's tap (consumeDismissTap(true)) chooses it
    expect(consumeDismissTap(true)).toBe(false);
    // counter case: within the same press the mark holds – the card's tap only ends the edit
    markDismissPress();
    expect(consumeDismissTap(true)).toBe(true);
  });

  // R14-GF5-B4: rendered – the root's props as the app wires them, a real press of the board after a blur without a tap
  it('rendered: a blur without a tap, then a touch at the root – the press on the shown „+ Aufgabe“ creates; without that touch it only ends', async () => {
    setBoard();
    await render(
      <View testID="app-root" style={{ flex: 1 }} {...ROOT_TOUCH_PROPS}>
        <DragProvider>
          <Board inspectorWidth={0} />
        </DragProvider>
      </View>,
    );
    await act(async () => {});
    const b = screen.getAllByRole('button', { name: TASK_NAME }).filter(inField)[0];
    // the first press shows the cell's field
    await fireEvent(b, 'pressIn');
    await fireEvent.press(b, press);
    expect(addFresh).not.toHaveBeenCalled();
    // a column name ends by a blur without a tap of its own ('other': „ends only“): the mark stands …
    markDismissPress();
    // … the next touch starts at the root (capture phase, before the button's own handlers): the mark lapses, the press creates
    await fireEvent(screen.getByTestId('app-root'), 'touchStartCapture');
    await fireEvent(b, 'pressIn');
    await fireEvent.press(b, press);
    expect(addFresh).toHaveBeenCalledTimes(1);
    // counter case: the same press as the blur (no touch start in between) only ends – nothing is created
    markDismissPress();
    await fireEvent(b, 'pressIn');
    await fireEvent.press(b, press);
    expect(addFresh).toHaveBeenCalledTimes(1);
  });

  it('the app’s root view carries these props (src/app/_layout.tsx, the view that holds every route)', () => {
    // r14-gl4 (R14-GL4-B1): the root's touch start also takes a title session no field writes any more – one handler that does both
    // (the mark's lapse: the case above through the same props)
    expect(Object.keys(ROOT_TOUCH_PROPS)).toEqual(['onTouchStartCapture']);
    expect(typeof (ROOT_TOUCH_PROPS as { onTouchStartCapture?: unknown }).onTouchStartCapture).toBe('function');
    const source = readFileSync(resolve(__dirname, '..', '..', 'src', 'app', '_layout.tsx'), 'utf8');
    expect(source).toMatch(/<View style=\{\[\{ flex: 1, backgroundColor: theme\.c\.bg \}, NO_SELECT\]\} \{\.\.\.ROOT_TOUCH_PROPS\}>/);
  });
});
