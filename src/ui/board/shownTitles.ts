// The title a board card draws (r13-si1, SI-E1/SI-E2): the board measures each title at its width (Board layout: titleLinesFor,
// with the soft hyphens of words that do not fit a line alone) – the card draws exactly that text. The widths come from the
// board's layout: it sets them while it computes (setBoardTitleWidths, no render) and announces them once the geometry is
// published (notifyBoardTitleWidths); each card reads ITS shown title (a string) – only a card whose shown text changes renders
// (a title with an overlong word when the width crosses its threshold, or when the patterns arrive), never per frame.

// r13-kh1 (KH1-E1, KH1-E3): with the widths the board publishes what a card draws from its layout and nothing more – the title
// lines of a routine card without points (`Repeat` keeps its reserve in the meta line only beside one title line: repeatReserves)
// and whether the layout has a rest height at all (core/layout/restHeight: a card there centres its content in any room above it,
// by flex). R13-F1S-B1: a face of every card with its line count and „raised“ made every card whose title wrapped anew render when
// the columns changed width (61 cards while the details opened in the flow) – the lines touch no other card's drawing, and the
// centring needs no per-card flag: two growing spacers centre the content where the place is taller and give way where it is not.

import { useSyncExternalStore } from 'react';

import type { Id } from '@/core/domain/types';
import { shownTitle } from '@/ui/common/measureText';

// r13-gk1 (N187 R9, SPEZ §8.1 c): and the title lines the layout gave each card – read only by the card whose title is open in its
// field (the field is exactly that tall); every other card asks for nothing (id undefined: a constant 0, no render).
// R13-AB-B1: those lines are set when a layout COMMITS (setBoardFieldLines from a layout effect), not while it computes. A layout
// computed in a render React threw away (the deferred width of the details closing, interrupted by the click that opens them
// again) had left its lines here; the committed layout was not computed again (same inputs), so the field took the lines of the
// wide card – „Kurzer Titel ohne langes Wort“ 1 line for its 2 at 161 px.

let widths: ReadonlyMap<Id, number> = new Map();
let routineLines: ReadonlyMap<Id, number> = new Map();
let cardLines: ReadonlyMap<Id, number> = new Map();
let restLayout = false;
const listeners = new Set<() => void>();
/** Every card subscribes here (useFieldLines), but only the card with the open field reads a value other than 0 and renders again. */
const fieldListeners = new Set<() => void>();

/** The title widths of the board's last layout (called while it computes; nothing renders here). */
export function setBoardTitleWidths(next: ReadonlyMap<Id, number>): void {
  widths = next;
}

/**
 * The board's last layout (called while it computes, like the widths; the board clears it when it unmounts): the title lines of
 * each routine card without points, and whether the layout has a rest height.
 */
export function setBoardCardFaces(lines: ReadonlyMap<Id, number>, rest: boolean): void {
  routineLines = lines;
  restLayout = rest;
}

/**
 * Every card's title lines in the layout the board has just committed (R13-AB-B1: called from a layout effect, never while the
 * layout computes; the board clears it when it unmounts). The open field's card renders before the paint when its lines change.
 */
export function setBoardFieldLines(all: ReadonlyMap<Id, number>): void {
  if (all === cardLines) return;
  cardLines = all;
  for (const fn of fieldListeners) fn();
}

/**
 * The title lines the board's committed layout gave the card `id` (r13-gk1: its open title field takes exactly this height); 0
 * where the board has none or for `undefined` – only the card that edits its title passes its id.
 */
export function useFieldLines(id: Id | undefined): number {
  const read = () => (id === undefined ? 0 : (cardLines.get(id) ?? 0));
  return useSyncExternalStore(subscribeField, read, read);
}

function subscribeField(fn: () => void): () => void {
  fieldListeners.add(fn);
  return () => fieldListeners.delete(fn);
}

/** A routine card's title lines in the board's layout (the drag ghost reads the lifted card's): 0 where the board has none. */
export function useBoardTitleLines(id: Id | undefined): number {
  const read = () => (id === undefined ? 0 : (routineLines.get(id) ?? 0));
  return useSyncExternalStore(subscribe, read, read);
}

/** Does the board's layout have a rest height (KH1-E2)? Changes with the density, the pointer or the window crossing 1024 px only. */
export function useBoardRestLayout(): boolean {
  const read = () => restLayout;
  return useSyncExternalStore(subscribe, read, read);
}

/** The layout is published: each card compares its shown title (a string – unchanged ones do not render). */
export function notifyBoardTitleWidths(): void {
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * What a board card's second line shows at the width the board's layout gave the card (r14-zz, core/layout/secondLine): `choose` turns
 * the title width into a primitive (how many steps the line gives way) – the card renders only when that changes, never per frame and
 * not at every width the columns take. `id` undefined: the card is not the board's (a constant 0). `fallback`: before the first layout.
 */
export function useBoardLineLevel(id: Id | undefined, fallback: number, choose: (titleWidth: number) => number): number {
  const read = () => (id === undefined ? 0 : choose(widths.get(id) ?? fallback));
  return useSyncExternalStore(subscribe, read, read);
}

/** The text a board card draws: its title at the width the board measured it with (`fallbackWidth` before the first layout). */
export function useShownTitle(id: Id, title: string, fallbackWidth: number): string {
  const read = () => shownTitle(title, widths.get(id) ?? fallbackWidth);
  return useSyncExternalStore(subscribe, read, read);
}
