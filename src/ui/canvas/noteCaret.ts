// Where a note written in place takes the caret (r13-u1, U-E1 on the pinboard: the double click that writes a note puts the
// caret near its point, as a click on the read text does in the details and in „Editor & Dateien“). Web: the card's rendered
// text around the point (caretPositionFromPoint, markdownCaret); otherwise – no text there yet, natively – the share of the
// card's height gives that paragraph's start. Undefined while the note's text is not loaded: the caret then goes to the end.
// r13-u3 (U-E4, U-E8): the same for a document written in its card, and for the second click on the chosen card („trifft der
// zweite Klick genau Text, steht der Cursor dort“) – the reader of a document card shows its text without the title line; the
// rendered context is found in the whole Markdown all the same.
// The caret is taken at the FIRST tap of the double tap: that tap chooses the card and opens its details, the camera may then move
// the card beside them (or the details cover the point) before the second press arrives (the second-tap guard hands it over).

import { Platform } from 'react-native';

import { caretFromFraction, caretFromRendered } from '@/core/domain/markdownCaret';
import type { Id } from '@/core/domain/types';
import { renderedPointAt } from '@/ui/markdown/tapToWrite';
import { useAppStore } from '@/ui/state/appStore';

/** Where a press on a card's text puts the caret; `exact`: the press hit the drawn text (web) – a double click marks its word (U-E8). */
export interface NoteHit {
  caret: number | undefined;
  exact: boolean;
}

/** `fraction`: the point's share of the card's height as the gesture saw it (natively in the card's own units). */
export function noteHitAt(cardId: Id, refId: Id, x: number, y: number, fraction: number): NoteHit {
  const markdown = useAppStore.getState().peekDocument(refId)?.markdown;
  if (markdown === undefined) return { caret: undefined, exact: false };
  if (Platform.OS === 'web' && typeof document !== 'undefined' && Number.isFinite(x) && Number.isFinite(y)) {
    const card = document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-canvascard="${CSS.escape(cardId)}"]`);
    const reader = card?.querySelector<HTMLElement>('[data-reader]');
    const point = reader ? renderedPointAt(reader, x, y) : undefined;
    const at = point ? caretFromRendered(markdown, point) : undefined;
    if (at !== undefined) return { caret: at, exact: true };
    const rect = card?.getBoundingClientRect();
    if (rect && rect.height > 0) return { caret: caretFromFraction(markdown, (y - rect.top) / rect.height), exact: false };
  }
  return { caret: caretFromFraction(markdown, fraction), exact: false };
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
