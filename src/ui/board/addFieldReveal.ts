// Which cell's „+ Element“ shows (r13-u0, Robin N065; rules in core/layout/addReveal.ts). One value for the one board: the key of
// the revealed cell (`<week>/<column id>`, '' = none). Every field's style mapper compares it with its own key, so a change of the
// revealed cell runs the mappers once – no React render, and nothing per mouse move: the value only changes when the pointer goes
// over another cell (web: delegated `pointerover`, which fires at element boundaries, not per move) or when a finger taps one.
// The fade itself is a CSS transition in the web (WeekRow AddField), withTiming natively.
// Mouse (fine pointer, web): pointerover on the board's scroll area reads the cell under the pointer from the DOM – a cell
// background or a field carries `data-addcell`, a card its item id (its cell from the store); anything else (KW column, gaps
// between the lanes, the heads) is no cell. Leaving the scroll area clears it. While the board scrolls (wheel, keys), the cells
// passing under the resting pointer change nothing; the cell under it is read once the scroll has settled (useMouseAddReveal).
// Touch (web): a finger down anywhere but on the revealed cell (its background or field; a card counts as elsewhere – its tap
// selects it, and the floating „+“ then creates beside it) clears it (document, capture phase – before any handler), as does a
// pointercancel (the browser took the touch over for a scroll); the cell's own tap reveals it again (WeekRow CellBackground).
// Natively the cell's tap reveals, a tap on the table, on a card, the start of a scroll and a lift clear it (WeekRow, cardTap, Board).
// A screen reader (natively; the web cannot tell) keeps every field visible.
// r14-al1 (E40, E47; Robin N283 „Immer wenn ich es ausgewählt habe, habe ich eben Aufgaben und Termin angezeigt. Und ein weiterer
// Klick macht dann das, was es ist“): the chosen area – the free area of a cell or compartment a first tap OR click chose
// (core/layout/addArea.ts) – is a value of its own: `chosenArea` for the mappers (the cell's tone and ring, the frame's, the buttons'
// face), `useChosenArea` for the two fields whose buttons change their look (they render, nothing else). With the mouse the
// pointing above still shows the quiet buttons (addRevealKey, E40 (4) „durch das Hovern ergibt sich das Feld dann eh“); at the touch
// nothing writes addRevealKey any more – the tapped cell is the chosen area. A press elsewhere (web: finger or mouse down, capture
// phase), a scroll the browser takes over (pointercancel), Esc, a lift and a chosen item let it go (E47 „Ein Tipp daneben, auf ein
// Element oder Esc hebt die Wahl auf; die Wahl der Fläche und die Auswahl eines Elements schließen sich aus“).

import { useCallback, useEffect } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { makeMutable, type SharedValue, useAnimatedReaction } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { create } from 'zustand';

import { areaInCell } from '@/core/layout/addArea';
import { addCellKey } from '@/core/layout/addReveal';
import { useAppStore } from '@/ui/state/appStore';
import { selectingShared } from '@/ui/state/boardSelection';

/** The pointed cell's key ('' = none; the mouse only since r14-al1). Written only when it changes. */
export const addRevealKey = makeMutable('');

/** r14-al1: the chosen area's key (core/layout/addArea addAreaKey; '' = none) – for the mappers. Written only when it changes. */
export const chosenArea = makeMutable('');
/** The same for React: only a field whose cell gains or loses the area renders (its buttons' look). */
export const useChosenArea = create<{ area: string }>(() => ({ area: '' }));

/**
 * Chooses a free area (E47) – in the mode „Auswählen“ creating rests and nothing is chosen (r13-u12). The two values change
 * together; nothing happens when the area is chosen already.
 */
export function chooseArea(area: string): void {
  if (area !== '' && selectingShared.value === 1) return;
  if (chosenArea.value !== area) chosenArea.value = area;
  if (useChosenArea.getState().area !== area) useChosenArea.setState({ area });
}

/** Lets the chosen area go (a press elsewhere, Esc, a lift, a chosen item, a created one). */
export function clearArea(): void {
  chooseArea('');
}

/** The chosen area lies in the cell `cellKey` (its own area or one of its compartments) – read now, from JS. */
export function areaChosenIn(cellKey: string): boolean {
  return areaInCell(chosenArea.value, cellKey);
}
/**
 * Stands in for addRevealKey where the reveal must not count (r14-gf5: a cell with the mouse keeps its tone – the key follows the
 * pointer there): never written, so a mapper that reads it never runs for it.
 */
export const neverRevealed = makeMutable('');
/** 1 while a screen reader runs (natively): every field stays visible. */
export const screenReaderOn = makeMutable(0);

/** The cell whose field has the keyboard focus ('' = none; one focus at a time): its face shows too. */
export const addFocusKey = makeMutable('');

/** A field took the focus – `visible`: from the keyboard (web `:focus-visible`), not from the click or tap that pressed it. */
export function focusAddField(key: string, visible: boolean): void {
  const next = visible ? key : '';
  if (addFocusKey.value !== next) addFocusKey.value = next;
}

/** The field of `key` lost the focus. */
export function blurAddField(key: string): void {
  if (addFocusKey.value === key) addFocusKey.value = '';
}

export function revealAddField(key: string): void {
  // r13-u12: in the mode „Auswählen“ creating rests – no field shows
  if (selectingShared.value === 1) return;
  if (addRevealKey.value !== key) addRevealKey.value = key;
}

export function hideAddField(): void {
  if (addRevealKey.value !== '') addRevealKey.value = '';
}

/** Web data entries of a cell background and of a field: the cell's key (pointerover and the touch dismissal read it). */
export function addCellData(week: string, columnId: string): Record<string, string> {
  return Platform.OS === 'web' ? { addcell: addCellKey(week, columnId) } : {};
}

/**
 * The cell key of the element under a pointer: a cell background or field (`data-addcell`), with `cards` also a card's cell (from
 * the store), else ''.
 */
function cellKeyOf(target: EventTarget | null, cards: boolean): string {
  const el = target as Element | null;
  if (!el || typeof el.closest !== 'function') return '';
  const marked = el.closest(cards ? '[data-addcell],[data-itemid]' : '[data-addcell]');
  if (!marked) return '';
  const key = marked.getAttribute('data-addcell');
  if (key !== null) return key;
  const item = useAppStore.getState().items[marked.getAttribute('data-itemid') ?? ''];
  return item?.week ? addCellKey(item.week, item.columnId) : '';
}

let screenReaderWatched = false;
/** Natively: follow the screen reader (once per app; the web's AccessibilityInfo always answers „on“, so it is not asked there). */
export function watchScreenReader(): void {
  if (screenReaderWatched || Platform.OS === 'web') return;
  screenReaderWatched = true;
  const apply = (on: boolean) => {
    screenReaderOn.value = on ? 1 : 0;
  };
  void AccessibilityInfo.isScreenReaderEnabled().then(apply, () => undefined);
  AccessibilityInfo.addEventListener('screenReaderChanged', apply);
}

/** The values of the drag context the mouse reveal reads (single SharedValues – rule 3). */
/** Quiet time after the last scroll event before the cell under the pointer is read (a wheel notch scrolls for ≈ 100 ms). */
const SCROLL_SETTLE_MS = 120;

export interface RevealDragValues {
  deleteCell: SharedValue<number>;
  pointerX: SharedValue<number>;
  pointerY: SharedValue<number>;
}

/**
 * Web, mouse: the cell under the pointer reveals its field. `node` is the board's scroll area. Touch pointers are left to the tap
 * (their pointerover comes with the finger down and the pointerleave right after it is lifted). While a card is lifted its ghost
 * lies under the pointer (outside the scroll area): going onto the ghost is no leaving, and when the drag ends the cell at the
 * pointer is read once from the elements there, a frame later (after the boundary events of the released pointer capture; the
 * ghost may still be landing above it) – the field shows without waiting for the next move.
 * While the board scrolls (wheel, keys) the cells passing under the resting pointer change nothing; the cell under it is read
 * once when the scroll has settled (SCROLL_SETTLE_MS). Measured at the measuring export (r13-u0): with a change per passing cell,
 * 3 to 4 of 10 wheel passes had one frame of about 35 ms; without them none.
 */
export function useMouseAddReveal(node: () => HTMLElement | null | undefined, enabled: boolean, drag: RevealDragValues): void {
  const { deleteCell, pointerX, pointerY } = drag;
  const afterDrag = useCallback(() => {
    if (!enabled || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const el = node();
    if (!el) return;
    requestAnimationFrame(() => {
      const under = document.elementsFromPoint(pointerX.value, pointerY.value).find((e) => el.contains(e));
      revealAddField(under ? cellKeyOf(under, true) : '');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `node` reads the board's scroll ref; the SharedValues are stable
  }, [enabled]);
  useAnimatedReaction(
    () => deleteCell.value >= 0,
    (lifted, prev) => {
      if (prev === true && !lifted) scheduleOnRN(afterDrag);
    },
    [afterDrag],
  );
  useEffect(() => {
    if (!enabled || Platform.OS !== 'web') return;
    const el = node();
    if (!el) return;
    // where the mouse is (client coordinates; two numbers per move, nothing else) and whether it is over the board
    let x = -1;
    let y = -1;
    let inside = false;
    let scrolling = false;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      x = e.clientX;
      y = e.clientY;
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      inside = true;
      x = e.clientX;
      y = e.clientY;
      if (!scrolling) revealAddField(cellKeyOf(e.target, true));
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      // onto the lifted card's ghost (DragLayer, outside the scroll area): the pointer is still over the board
      const to = e.relatedTarget as Element | null;
      if (to && typeof to.closest === 'function' && to.closest('[data-dragghost]')) return;
      inside = false;
      hideAddField();
    };
    const settled = () => {
      scrolling = false;
      if (!inside || x < 0) return;
      const under = document.elementsFromPoint(x, y).find((e) => el.contains(e));
      revealAddField(under ? cellKeyOf(under, true) : '');
    };
    const onScroll = () => {
      scrolling = true;
      if (settle !== undefined) clearTimeout(settle);
      settle = setTimeout(settled, SCROLL_SETTLE_MS);
    };
    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerover', onOver, { passive: true });
    el.addEventListener('pointerleave', onLeave, { passive: true });
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerover', onOver);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('scroll', onScroll);
      if (settle !== undefined) clearTimeout(settle);
      hideAddField();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `node` reads the board's scroll ref; it is there once `enabled` is
  }, [enabled]);
}

/**
 * r14-al1 (E47 „die Wahl der Fläche und die Auswahl eines Elements schließen sich aus“; before R13-U0-B2, at the touch only and only
 * for an item elsewhere): an item chosen – on the board, in the details, in the calendar, by key – lets the chosen area go. Natively
 * this covers what the web's press anywhere does for the details; a tap on the top bar natively still leaves it (H-21). A store
 * subscription: no render.
 */
export function useSelectionClearsArea(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    return useAppStore.subscribe((s, prev) => {
      if (s.selectedItemId !== prev.selectedItemId && s.selectedItemId !== undefined && chosenArea.value !== '') clearArea();
    });
  }, [enabled]);
}

/**
 * Web (r14-al1; at the touch since r13-u0 for the revealed field): a press anywhere but on the chosen area's cell – its background,
 * a compartment's free part, its field (`data-addcell`; a card counts as elsewhere, E47 „auf ein Element“) – lets the area go, with
 * the mouse and at the touch (capture phase, before any handler: the press that lands on another cell chooses that one when it
 * ends); so does a scroll the browser takes over (pointercancel, the touch).
 */
export function useAreaDismiss(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onDown = (e: PointerEvent) => {
      const area = chosenArea.value;
      if (area === '') return;
      const cell = cellKeyOf(e.target, false);
      if (!areaInCell(area, cell)) clearArea();
    };
    const onCancel = () => clearArea();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointercancel', onCancel, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointercancel', onCancel, true);
      clearArea();
    };
  }, [enabled]);
}
