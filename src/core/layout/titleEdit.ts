// Rules of the title edit that a tap on a card starts (r12s/p10, Robin N024: „Sobald er auf uns klickt mit einem Klick, dann öffnet
// sich das Menü nicht ruckartig, entspannt, und gleichzeitig geht er in dem Feld auch in den Bearbeitungsmodus“). Pure functions:
// where the edit happens – in the card, or in the details title when the overlay will lie over the card – and what a double click
// on the text selects (the „PC-Variante“: the word at the click, or the caret there).

import type { SideEdge } from './breakpoints';

/** Where a tap's title edit runs: in the card itself, in the title of the details panel, or nowhere (details as a route). */
type TitleEditPlace = 'card' | 'panel' | 'none';

/** A card's horizontal extent in window x coordinates. */
export interface CardSpan {
  left: number;
  right: number;
}

/** The overlay a tap's details open in: the window edge it stands at (sideEdge) and its inner edge – the one towards the view. */
export interface OverlaySpan {
  edge: SideEdge;
  /** Window x of the overlay's inner edge: its width at the left edge, the window width minus its width at the right edge. */
  inner: number;
}

/**
 * Where the edit started by a tap on a card runs. In-flow the board makes room beside the panel, so the card stays in view and is
 * edited in place (Robin: „Bearbeitet wird im Kasterl“). The overlay (768–1327 px) lies over one side of the board: a card it
 * would cover is edited in the panel's title instead – typing into a field nobody sees helps nobody, and the panel title is
 * Robin's other place to edit („erst wenn er seitlich oben in das Feld drückt, dann bearbeitet er dort“). As a route (the phone)
 * the tap only opens the details.
 * Covered means (r13-g5, G5-E4, mirrored for the panel on the right, Robin N083/V408): on the left the card's left edge lies left
 * of the overlay's inner edge (the first column, at 820 px also the second – as before); on the right the card's right edge lies
 * right of it (the last column, a half-covered card included). Without the card's place the edit stays in the card.
 */
export function titleEditPlace(placement: 'inflow' | 'overlay' | 'route', card: CardSpan | undefined, overlay: OverlaySpan): TitleEditPlace {
  if (placement === 'route') return 'none';
  if (placement !== 'overlay' || card === undefined) return 'card';
  const covered = overlay.edge === 'left' ? card.left < overlay.inner : card.right > overlay.inner;
  return covered ? 'panel' : 'card';
}

/** The overlay's span for a window of `windowWidth` with an overlay `width` wide at `edge` (titleEditPlace). */
export function overlaySpan(edge: SideEdge, windowWidth: number, width: number): OverlaySpan {
  return { edge, inner: edge === 'left' ? width : windowWidth - width };
}

/** A letter, digit or underscore (any script) – what a double click takes as part of a word, like the browser does. */
const WORD_CHAR = /[\p{L}\p{N}_]/u;

/**
 * What a double click at UTF-16 offset `offset` of `text` selects: the word around it (letters, digits, underscore; a hyphen or a
 * space ends it, like in a browser's text field), or – on a space, on punctuation, past the end – just the caret there („setzt den
 * Cursor an die Klickstelle bzw. markiert das Wort“). A click right behind a word's last letter belongs to that word.
 */
export function wordRangeAt(text: string, offset: number): { start: number; end: number } {
  const at = Math.max(0, Math.min(text.length, Math.round(offset)));
  let probe = at;
  if (probe >= text.length || !WORD_CHAR.test(text[probe])) {
    if (probe > 0 && WORD_CHAR.test(text[probe - 1])) probe -= 1;
    else return { start: at, end: at };
  }
  let start = probe;
  let end = probe + 1;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start -= 1;
  while (end < text.length && WORD_CHAR.test(text[end])) end += 1;
  return { start, end };
}
