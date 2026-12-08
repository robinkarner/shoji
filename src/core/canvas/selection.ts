// Choosing cards on a pinboard (r12c/p17b requirements 4, 6, 7, 8): the rectangle a drag on free space draws (marquee), the
// reading order the keys and the list follow (y, then x – also cards that are not mounted), stepping through it with Tab, adding
// or removing a card with Shift or in the touch mode „Auswählen“, the keys' moves, the guide lines a drag shows (one per axis)
// and what the cards and the surface say to assistive tech. r13-pw1 (PW1-E2 to PW1-E4): an empty marquee becomes a note of its
// size (noteFromMarquee). Pure TypeScript, deterministic; pickGuides, marqueeTouches and noteFromMarquee are worklets (a drag and
// the marquee's preview ask per move).

import { CARD_MAX_HEIGHT, CARD_SIZES } from './autoSize';
import { type Point, type Rect, rectsMeet } from './geometry';
import type { SnapGuide } from './snapping';
import type { CanvasCardKind, Id } from '../domain/types';

/** A card as the selection sees it: its id and rectangle (world units). */
export interface SelectableCard extends Rect {
  id: Id;
}

/** The rectangle between two corners of a drag, whichever way it went. */
export function rectBetween(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** The cards a marquee touches (Freeform and Miro: touching is enough), in the order of `cards`. */
export function cardsInRect(cards: readonly SelectableCard[], rect: Rect): Id[] {
  if (rect.width <= 0 && rect.height <= 0) return [];
  return cards.filter((c) => rectsMeet(c, rect)).map((c) => c.id);
}

/**
 * Whether the marquee from (x0, y0) to (x1, y1) touches one of `cards` – the rule of cardsInRect (touching is enough; a point
 * touches nothing) as a worklet: the surface's preview asks it per frame against the mounted cards (r13-pw1, PW1-E4).
 */
export function marqueeTouches(cards: readonly Rect[], x0: number, y0: number, x1: number, y1: number): boolean {
  'worklet';
  const left = Math.min(x0, x1);
  const top = Math.min(y0, y1);
  const width = Math.abs(x1 - x0);
  const height = Math.abs(y1 - y0);
  if (width <= 0 && height <= 0) return false;
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (c.x < left + width && left < c.x + c.width && c.y < top + height && top < c.y + c.height) return true;
  }
  return false;
}

/** r13-pw1 (PW1-E3): a marquee narrower or lower than this on the screen (px) makes no note – an accidental pull. */
export const MARQUEE_NOTE_MIN_PX = 24;

/**
 * The note an empty marquee becomes (r13-pw1, PW1-E2 and PW1-E3; Robin N148 V498 „feld aufziehen … wird zu neuem feld mit genau
 * dieser größe“): its top-left corner and its size from the marquee in world units, each rounded with Math.round (never onto the
 * grid), then at least a note's least size (160 × 48) and at most `maxWidth` wide (r14-pw, E28 (2): the write limit of a note,
 * cardWriteMaxWidth – 640 or 4000; before, always 640) and CARD_MAX_HEIGHT high, both from the top-left corner. undefined when
 * the marquee is narrower or lower than MARQUEE_NOTE_MIN_PX on the screen (screen = world × `zoom`).
 */
export function noteFromMarquee(x0: number, y0: number, x1: number, y1: number, zoom: number, maxWidth: number): Rect | undefined {
  'worklet';
  const w = Math.abs(x1 - x0);
  const h = Math.abs(y1 - y0);
  if (!(w * zoom >= MARQUEE_NOTE_MIN_PX) || !(h * zoom >= MARQUEE_NOTE_MIN_PX)) return undefined;
  const size = CARD_SIZES.note;
  // + 0: never -0 (a corner rounded up from just below 0)
  return {
    x: Math.round(Math.min(x0, x1)) + 0,
    y: Math.round(Math.min(y0, y1)) + 0,
    width: Math.min(maxWidth, Math.max(size.minWidth, Math.round(w))),
    height: Math.min(CARD_MAX_HEIGHT, Math.max(size.minHeight, Math.round(h))),
  };
}

/** Reading order (requirement 7 „Lesereihenfolge (y, dann x)“): top first, then left, ties by id. */
export function readingOrder(cards: readonly Pick<SelectableCard, 'id' | 'x' | 'y'>[]): Id[] {
  return [...cards].sort((a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((c) => c.id);
}

/**
 * The card after (`dir` 1) or before (−1) `current` in `order`; undefined past the end (the focus leaves the surface). Without
 * a current card (or one that is not in the order) Tab starts at the first, Shift+Tab at the last.
 */
export function stepInOrder(order: readonly Id[], current: Id | undefined, dir: 1 | -1): Id | undefined {
  if (order.length === 0) return undefined;
  const i = current ? order.indexOf(current) : -1;
  if (i < 0) return dir > 0 ? order[0] : order[order.length - 1];
  return order[i + dir];
}

/** The selection with `id` added, or taken out when it is in already (Shift+click, the mode „Auswählen“). */
export function toggledSelection(selected: readonly Id[], id: Id): Id[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
}

/** The keys' move (requirement 7): 8 world units per arrow, 64 with Shift; undefined for another key. */
export function arrowDelta(key: string, shift: boolean): Point | undefined {
  const step = shift ? 64 : 8;
  switch (key) {
    case 'ArrowLeft':
      return { x: -step, y: 0 };
    case 'ArrowRight':
      return { x: step, y: 0 };
    case 'ArrowUp':
      return { x: 0, y: -step };
    case 'ArrowDown':
      return { x: 0, y: step };
    default:
      return undefined;
  }
}

/** The guide lines a drag shows: the first caught guide per axis (one thin line each, requirement 4). */
export function pickGuides(list: readonly SnapGuide[]): { v: SnapGuide | undefined; h: SnapGuide | undefined } {
  'worklet';
  let v: SnapGuide | undefined;
  let h: SnapGuide | undefined;
  for (let i = 0; i < list.length; i++) {
    if (list[i].axis === 'x' && v === undefined) v = list[i];
    if (list[i].axis === 'y' && h === undefined) h = list[i];
  }
  return { v, h };
}

/** What a kind is called (requirement 7: „Notiz: …“, „Dokument: …“, „Element: …“). */
export const KIND_LABEL: Readonly<Record<CanvasCardKind, string>> = { note: 'Notiz', document: 'Dokument', item: 'Element', image: 'Bild' };

/** The card's accessible name: „Notiz: Einkauf“, „Dokument: Plan“, „Element: Zahnarzt, KW 43“; a lost target says so. */
export function cardAccessibleName(kind: CanvasCardKind, title: string | undefined, week?: string): string {
  if (title === undefined) return `${KIND_LABEL[kind]}: Ziel gelöscht`;
  return kind === 'item' && week ? `${KIND_LABEL[kind]}: ${title}, ${week}` : `${KIND_LABEL[kind]}: ${title}`;
}

/** The surface's live line (requirement 7): „Notiz „Einkauf“ ausgewählt, 3 von 12“; several: „3 Karten ausgewählt“. */
export function selectionAnnouncement(kind: CanvasCardKind | undefined, title: string | undefined, index: number, total: number, count = 1): string {
  if (count === 0) return 'Keine Karte ausgewählt';
  if (count > 1) return `${count} Karten ausgewählt`;
  const name = title === undefined ? 'Karte' : `${kind ? KIND_LABEL[kind] : 'Karte'} „${title}“`;
  return index >= 0 ? `${name} ausgewählt, ${index + 1} von ${total}` : `${name} ausgewählt`;
}
