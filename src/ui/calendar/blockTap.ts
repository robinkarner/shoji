// A tap on a calendar item (r13-kd3, Auftrag runde13-los-m Paket KD3; KD-E3 A, V429; Robin N098 „vl auch bearbeitung des textes
// mehr wie bei wochenboard (wenn kompatibel)“, N111 „würde eher wie board vorschlagen“): a block in the hour grid, an item in a
// section or the all-day row, a tray chip – the board's rule (cardTap.handleCardTap). ONE click selects it, shows the detail card
// (the panel closed; with the panel open the panel follows) and opens its title in the item itself, caret at the end – „gewählt“
// (U-E8): every pull still drags the item, Entf asks; a character, a further click into the text or a double click writes. A
// double click marks the word: the item's field lies under the pointer and marks it itself; where the second press reaches the
// item's tap first (its field not yet listening), editFirstTapped writes. With the panel open over the item (the overlay, G6-E2,
// KD3-E3) the details' title edits instead (writeBlockTitle; the side as the device chose it at the moment of the tap, r13-kl1).
// Routine days open their own card, their title only as text (W5). Below 768 px (the details as a route) nothing changes: the
// first tap on a timed block shows its grips (Plan §6.4), else it opens the details page; a double tap writes in the block.
// Requirement 2 (KD-E4 B, V461): at the touch from 768 px (iPad) the first tap does the same as the mouse's click, as on the board
// (handleCardTap → startTapEdit): selected, the card open, the caret in the item's title; a timed block shows its grips meanwhile
// (DayColumn Block: the end grip over the sheet on the real time edge, requirement 4). The browser's compatibility mousedown after
// the tap does not move the caret (InlineTitle, L-41).

import type { Id } from '@/core/domain/types';
import { consumeDismissTap, detailsAsRoute, editFirstTapped } from '@/ui/board/cardTap';
import { selectInlineTitle } from '@/ui/board/InlineTitle';
import { peekSecondTap, registerTap, takeSecondTap } from '@/ui/common/tapSequence';
import { useAppStore } from '@/ui/state/appStore';
import { takeDismissKind, useHandlesOnly, useTitleEdit } from '@/ui/state/itemUi';

import { writeBlockTitle } from './detailCardState';

export interface BlockTapOptions {
  /** A routine day (W5): its own card, no title editing. */
  routine?: boolean;
  /** Phone (details as a route): the first tap on a timed block only shows its grips (Plan §6.4). */
  gripsFirst?: boolean;
  /** A tray chip: on the phone a double tap opens the details page like a tap (as before; no title in the chip there). */
  chip?: boolean;
}

/** Below 768 px, unchanged by r13-kd3: a tap ends a running edit only (D6), a double tap writes in the block. */
function phoneTap(id: Id, x: number, y: number, onSelect: (id: Id) => void, o: BlockTapOptions): void {
  if (consumeDismissTap()) return;
  const t = registerTap(id, x, y);
  if (t.double && !o.routine && !o.chip) writeBlockTitle(t.id, x, y);
  else if (o.gripsFirst) {
    useHandlesOnly.getState().set(id);
    useAppStore.getState().select(id);
  } else {
    useHandlesOnly.getState().set(undefined);
    onSelect(id);
  }
}

/**
 * A recognised tap (release without movement, any duration – D4) on the calendar item `id` at window point (x, y); `onSelect`
 * selects it (the calendar's selection: card or panel, a routine day's card).
 */
export function handleBlockTap(id: Id, x: number, y: number, onSelect: (id: Id) => void, o: BlockTapOptions = {}): void {
  if (detailsAsRoute()) return phoneTap(id, x, y, onSelect, o);
  // the second tap of a double tap whose first tap opened a title that still runs (no blur came first): it continues that edit
  const continued = peekSecondTap(x, y);
  if (continued !== undefined && useTitleEdit.getState().editingId === continued) {
    takeSecondTap(x, y);
    takeDismissKind();
    editFirstTapped(continued);
    return;
  }
  // another item's running title is saved and the tap acts at once (board, r12s/p10); leaving a column edit only ends that (D6)
  if (consumeDismissTap(true)) return;
  useHandlesOnly.getState().set(undefined);
  if (o.routine) {
    onSelect(id);
    return;
  }
  const tap = registerTap(id, x, y);
  if (tap.double) {
    // the first tap opened its title: the second writes – in the details' title where the overlay lies over the item (the first
    // tap decided that, editFirstTapped keeps it), else in the item (its title ended meanwhile: it opens again, writing)
    const edit = useTitleEdit.getState();
    if (edit.editingId === tap.id || edit.panelId === tap.id) editFirstTapped(tap.id);
    else writeBlockTitle(tap.id, x, y);
    return;
  }
  onSelect(id);
  writeBlockTitle(id, x, y, false);
}

/**
 * r13-kd3 (requirement 5): a click on the detail card's reading title writes it in the item (the card has no title field of its
 * own, KD3-E3) – the caret where the click hit, else at the end.
 */
export function writeTitleInItem(id: Id, at?: number): void {
  const title = useAppStore.getState().items[id]?.title;
  if (title === undefined) return;
  useTitleEdit.getState().start(id, false, true);
  const caret = Math.min(at ?? title.length, title.length);
  selectInlineTitle(id, caret, caret);
}
