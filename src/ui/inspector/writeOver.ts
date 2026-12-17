// The details over the board while a new card's title is written (Gebrauchsprobe 1.1-GL, GP1, GP-01; N148
// N046):
// the first character typed into a card just created opens its details (r13-ts1, TS1-E1). In the flow the hull pushed the board
// aside at that character – at the PC 1440 with the panel on the left the card being written slid 290 px to the right in mid-word
// (+384 with the hull, −96 as the columns narrowed) and the pointer stood over another column's buttons. Now the hull lies over the
// board (the compact „wide“ way, DetailsSide `over`) while that title is written, wherever the card stays clear of it
// (core/layout/writeOver cardClearOfPanel): the board keeps its width and nothing under the caret moves; once the writing ends
// (Enter, Esc, the field left, another card) the board makes room as before. A card the panel would cover is written where the board
// puts it beside the panel, as before – never under the panel. Whether the board narrows or the panel lies over it in general is
// Robin's choice R1 (Los 1.1-GL); this holds only while that one title is written.

import { create } from 'zustand';

import type { Id } from '@/core/domain/types';

interface WriteOverState {
  /** The card whose title is written while the details lie over the board (undefined: none, the board makes room). */
  id: Id | undefined;
  hold(id: Id): void;
  release(): void;
}

export const useWriteOver = create<WriteOverState>((set, get) => ({
  id: undefined,
  hold(id) {
    if (get().id !== id) set({ id });
  },
  release() {
    if (get().id !== undefined) set({ id: undefined });
  },
}));
