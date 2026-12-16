// A tap on a calendar item (r13-kd3, Auftrag runde13-los-m Paket KD3; KD-E3 A, V429; N098
// N111): a block in the hour grid, an item in a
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

import { Platform } from 'react-native';

import type { Id } from '@/core/domain/types';
import { stripSoftHyphens } from '@/core/layout/hyphenation';
import { blurFieldBeforeTitle, consumeDismissTap, detailsAsRoute, editFirstTapped } from '@/ui/board/cardTap';
import { selectInNextTitle } from '@/ui/board/InlineTitle';
import { caretAt } from '@/ui/common/clickToWrite';
import { peekSecondTap, registerTap, takeSecondTap } from '@/ui/common/tapSequence';
import { useAppStore } from '@/ui/state/appStore';
import { takeDismissKind, useHandlesOnly, useTitleEdit } from '@/ui/state/itemUi';
import { claimTitle, holdTitleCaret, titleDraftOf, titleSessionOf } from '@/ui/state/titleSession';

import { blockWritesInPanelNow, writeBlockTitle } from './detailCardState';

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
  // r14-gl4 (G-E9): the item's title is written at another place (the card's head, the details) – this tap moves the caret here
  const writesAt = titleSessionOf(id)?.place;
  const moving = writesAt !== undefined && writesAt !== 'item' ? blockTitleOffsetAt(id, x, y) : null;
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
  // r14-gl2 (requirement 4): the details' title still holding the focus gives it up before the block's title opens – r14-gl4: as a
  // move of the caret, nothing saved (blurFieldBeforeTitle). R14-GL4-B1: not while the details' title writes this item – where the
  // block opens no field (its day holds no readable one, the overlay lies over it: titleWritePlace, titleEditPlace say 'panel') the
  // details' title keeps the caret and every key; where it opens one, the details' title gives the caret up as before (holding it
  // there too had both fields fight for the focus, and the keys typed right after the tap went nowhere). Natively the place is
  // measured later: nothing is blurred, a field the block opens takes the focus as it mounts
  if (writesAt === 'panel' && blockWritesInPanelNow(id, x, y) !== false) holdTitleCaret(id);
  else blurFieldBeforeTitle(id);
  onSelect(id);
  if (moving !== null) {
    // writing on, the caret where the tap hit the block's text (else at the end)
    if (moving !== undefined) selectInNextTitle(id, moving, moving);
    writeBlockTitle(id, x, y, true);
    return;
  }
  writeBlockTitle(id, x, y, false);
}

/**
 * Web: the character of the block's title text under the window point (x, y) – undefined where none is hit or the text drawn there
 * is not the whole title (a block that draws its title in rows of their own, the native app: the caret goes to the end).
 */
function blockTitleOffsetAt(id: Id, x: number, y: number): number | undefined {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
  const el = document.elementFromPoint(x, y);
  if (!el || el.closest('[data-itemid]')?.getAttribute('data-itemid') !== id) return undefined;
  const text = titleDraftOf(id) ?? useAppStore.getState().items[id]?.title;
  if (text === undefined || stripSoftHyphens(el.textContent ?? '') !== text) return undefined;
  return caretAt(el, x, y);
}

/**
 * r14-gl4 (G-E9 requirement 3; N372): a click or tap on the detail
 * card's reading title writes there, in the card's head – the caret where it hit (`at`), else at the end. Before (r13-kd3, KD3-E3)
 * it wrote in the item and the card's title stepped aside. The item's title session moves to the card: nothing is saved, the block
 * shows the same text; the field that wrote before (the block's, the details') gives the caret up without an end of its own.
 */
export function writeTitleInCard(id: Id, at?: number): void {
  const title = useAppStore.getState().items[id]?.title;
  if (title === undefined) return;
  claimTitle(id, 'card');
  const text = titleDraftOf(id) ?? title;
  const caret = Math.min(at ?? text.length, text.length);
  selectInNextTitle(id, caret, caret);
  useTitleEdit.getState().start(id, false, true);
}
