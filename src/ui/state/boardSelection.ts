// The board's multiple choice (r13-u12, Robin N061 V332, N073 Frage 17; U-E14): the cards chosen together and the touch mode
// „Auswählen“ (pattern: the pinboard's selectMode, canvasUi.ts). Device-local memory only (nothing stored, nothing synced). A small
// zustand store of its own: a card reads only whether IT is chosen (useChosen), so a change of the choice renders the cards that
// change and the bar – never the board, a row or the other cards. The single selection (appStore.selectedItemId, the details) and
// this choice exclude each other: the first choosing click takes the single selection along and closes the details.
// While the mode is on, the cards' drag gestures rest (they fail at the touch down, `selectingShared`: one SharedValue the board's
// and the phone's pans read), creating rests (Board, MobileBoard), scrolling goes on.

import { makeMutable } from 'react-native-reanimated';
import { create } from 'zustand';

import { chooseInto, choiceMarked, selectionEscape, toggleChosen } from '@/core/domain/multiSelect';
import type { Id } from '@/core/domain/types';

/** 1 while the mode „Auswählen“ is on: the cards' pans fail at the touch down (no lift, no hold), taps choose. */
export const selectingShared = makeMutable(0);

interface BoardSelectionState {
  /** Chosen cards in the order they were chosen. */
  chosen: readonly Id[];
  /** The same as a set (a card's selector asks it). */
  chosenSet: ReadonlySet<Id>;
  /** The touch mode „Auswählen“ (the topbar's mode button). */
  mode: boolean;
  /** A choosing click or tap on `id` (`single` = the card chosen alone so far, taken along). */
  toggle(id: Id, single?: Id): void;
  /** „Auswählen“ in the element's menu (r14-ma1, E53): `id` comes in (chosen already: out), `single` taken along as by toggle. */
  choose(id: Id, single?: Id): void;
  /** Leave only these chosen (an action took some away). */
  keep(ids: readonly Id[]): void;
  clear(): void;
  /** On: `seed` (the card chosen alone so far) becomes the first chosen; off: the choice goes too. */
  setMode(on: boolean, seed?: Id): void;
}

const NONE: readonly Id[] = [];
const EMPTY: ReadonlySet<Id> = new Set();

function chosenState(ids: readonly Id[]): Pick<BoardSelectionState, 'chosen' | 'chosenSet'> {
  return ids.length ? { chosen: ids, chosenSet: new Set(ids) } : { chosen: NONE, chosenSet: EMPTY };
}

export const useBoardSelection = create<BoardSelectionState>((set, get) => ({
  chosen: NONE,
  chosenSet: EMPTY,
  mode: false,
  toggle(id, single) {
    set(chosenState(toggleChosen(get().chosen, id, single)));
  },
  choose(id, single) {
    set(chosenState(chooseInto(get().chosen, id, single)));
  },
  keep(ids) {
    const next = get().chosen.filter((id) => ids.includes(id));
    if (next.length !== get().chosen.length) set(chosenState(next));
  },
  clear() {
    if (get().chosen.length) set(chosenState(NONE));
  },
  setMode(on, seed) {
    selectingShared.value = on ? 1 : 0;
    if (on === get().mode) return;
    set({ mode: on, ...chosenState(on && seed !== undefined ? [seed] : NONE) });
  },
}));

/** Is `id` chosen? One card's answer – a change renders only the cards whose answer changes. */
export function useChosen(id: Id): boolean {
  return useBoardSelection((s) => s.chosenSet.has(id));
}

/**
 * Does `id` carry the strong left edge of the multiple choice (r14-ma1, E52; choiceMarked)? One card's answer again: from one chosen
 * to two both cards render, later changes only the card that comes in or goes out.
 */
export function useChoiceMarked(id: Id): boolean {
  return useBoardSelection((s) => s.chosenSet.has(id) && choiceMarked(s.chosen.length, s.mode));
}

/** „Fertig“ of the bar and leaving the view (r14-ma1): the choice goes and the mode ends. */
export function endBoardSelection(): void {
  const sel = useBoardSelection.getState();
  sel.clear();
  sel.setMode(false);
}

/** Esc and Android's back on the board: first the choice goes, then the mode ends. true = it did one of them. */
export function escapeBoardSelection(): boolean {
  const sel = useBoardSelection.getState();
  const step = selectionEscape(sel.chosen.length, sel.mode);
  if (step === 'clear') sel.clear();
  else if (step === 'end') sel.setMode(false);
  return step !== undefined;
}
