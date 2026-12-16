// Where a note written in place takes the caret (r13-u1, U-E1 on the pinboard: the double click that writes a note puts the
// caret near its point, as a click on the read text does in the details and in „Editor & Dateien“). Web: the card's rendered
// text around the point (caretPositionFromPoint, markdownCaret); otherwise – no text there, natively – the point in the reader's
// text box (caretFromPoint). Undefined while the note's text is not loaded: the caret then goes to the end.
// r13-u3 (U-E4, U-E8): the same for a document written in its card, and for the second click on the chosen card (
//) – the reader of a document card shows its text without the title line; the
// rendered context is found in the whole Markdown all the same.
// r14-gl6 (G-E15; N378, PW-2/PW-3): the reference is the reader's text box, not the card – a point below the drawn text
// writes at the end and is never „exact“ (a double press there marks no word), a point above it at the start, a point in it at
// least at the end of the line hit (caretFromPoint; before: the paragraph's start by the share of the card's height).
// The caret is taken at the FIRST tap of the double tap: that tap chooses the card and opens its details, the camera may then move
// the card beside them (or the details cover the point) before the second press arrives (the second-tap guard hands it over).

import { Platform } from 'react-native';

import { ESTIMATE } from '@/core/canvas/autoSize';
import { caretFromPoint, caretFromRendered } from '@/core/domain/markdownCaret';
import { withoutTitleLine } from '@/core/domain/markdownPreview';
import type { Id } from '@/core/domain/types';
import { renderedPointAt } from '@/ui/markdown/tapToWrite';
import { useAppStore } from '@/ui/state/appStore';

/** Where a press on a card's text puts the caret; `exact`: the press hit the drawn text (web) – a double click marks its word (U-E8). */
export interface NoteHit {
  caret: number | undefined;
  exact: boolean;
}

/** The reader's text box of a card, in the card's own units (natively: its layout; the face as high as the card). */
export interface ReaderBoxInCard {
  top: number;
  height: number;
  width: number;
  /** The face's height (= the card's), for the tap's share of it. */
  face: number;
}

const readerBoxes = new Map<Id, Partial<ReaderBoxInCard>>();

/** The card's face reports its reader's box or its own height (natively, from their layout); null: the reader is gone. */
export function noteReaderBox(cardId: Id, part: Partial<ReaderBoxInCard> | null): void {
  if (part === null) {
    readerBoxes.delete(cardId);
    return;
  }
  readerBoxes.set(cardId, { ...readerBoxes.get(cardId), ...part });
}

/** The text the reader shows and where it begins in the Markdown (a document's reader without its title line). */
function readerText(refId: Id, markdown: string): { text: string; from: number } {
  const meta = useAppStore.getState().docIndex.get(refId);
  if (!meta || meta.kind !== 'document') return { text: markdown, from: 0 };
  const text = withoutTitleLine(markdown, meta);
  return markdown.endsWith(text) ? { text, from: markdown.length - text.length } : { text: markdown, from: 0 };
}

/** The caret for a point `y` of the reader's box (`top`, `height`, `width` in one unit): caretFromPoint on the shown text. */
function caretInBox(refId: Id, markdown: string, y: number, top: number, height: number, width: number): number {
  const shown = readerText(refId, markdown);
  const perLine = width > 0 ? Math.max(1, Math.floor(width / ESTIMATE.charWidth)) : Number.POSITIVE_INFINITY;
  // above a document's reader (its head): the start of the text it shows
  return shown.from + caretFromPoint(shown.text, y - top, height, perLine);
}

/** `fraction`: the point's share of the card's height as the gesture saw it (natively in the card's own units). */
export function noteHitAt(cardId: Id, refId: Id, x: number, y: number, fraction: number): NoteHit {
  const markdown = useAppStore.getState().peekDocument(refId)?.markdown;
  if (markdown === undefined) return { caret: undefined, exact: false };
  if (Platform.OS === 'web' && typeof document !== 'undefined' && Number.isFinite(x) && Number.isFinite(y)) {
    const card = document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-canvascard="${CSS.escape(cardId)}"]`);
    const reader = card?.querySelector<HTMLElement>('[data-reader]');
    const box = reader?.getBoundingClientRect();
    if (reader && box && box.height > 0) {
      // only a point within the drawn text's box is the text's own (G-E15): below it the end, above it the start, never a word
      if (y >= box.top && y <= box.bottom) {
        const point = renderedPointAt(reader, x, y);
        const at = point ? caretFromRendered(markdown, point) : undefined;
        if (at !== undefined) return { caret: at, exact: true };
      }
      return { caret: caretInBox(refId, markdown, y, box.top, box.height, box.width), exact: false };
    }
    const rect = card?.getBoundingClientRect();
    if (rect && rect.height > 0) return { caret: caretInBox(refId, markdown, y, rect.top + ESTIMATE.padding, rect.height - 2 * ESTIMATE.padding, rect.width - 2 * ESTIMATE.padding), exact: false };
  }
  // natively (and without a reader): the reader's box the face reported, the point at the share of the face's height
  const b = readerBoxes.get(cardId);
  if (b && b.top !== undefined && b.height !== undefined && b.face !== undefined && b.face > 0 && Number.isFinite(fraction)) {
    return { caret: caretInBox(refId, markdown, fraction * b.face, b.top, b.height, b.width ?? 0), exact: false };
  }
  return { caret: fraction >= 1 ? markdown.length : caretFromPoint(markdown, fraction, 1), exact: false };
}

export function noteCaretAt(cardId: Id, refId: Id, x: number, y: number, fraction: number): number | undefined {
  return noteHitAt(cardId, refId, x, y, fraction).caret;
}

/** The first tap on a note: its caret while the card still lies under the pointer. */
let firstTap: { cardId: Id; hit: NoteHit; at: number } | undefined;
/** The first tap counts this long for the double action (the double-tap window plus the guard's slack). */
const FIRST_TAP_KEEP_MS = 1000;

export function rememberNoteTap(cardId: Id, refId: Id, x: number, y: number, fraction: number): void {
  firstTap = { cardId, hit: noteHitAt(cardId, refId, x, y, fraction), at: Date.now() };
}

/** The caret for the double action on a note (r13-u3: whether it hit the text exactly): the first tap's, else taken at this point. */
export function noteHitForDouble(cardId: Id, refId: Id, x: number, y: number, fraction: number): NoteHit {
  const first = firstTap;
  firstTap = undefined;
  if (first && first.cardId === cardId && Date.now() - first.at < FIRST_TAP_KEEP_MS) return first.hit;
  return noteHitAt(cardId, refId, x, y, fraction);
}
