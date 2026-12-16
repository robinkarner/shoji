// Where „Ganz zeigen“ of each cut card goes (r14-gl5 Sammelrunde, R14-GL6-G6): the face measures its drawn lines and puts the
// slot here (wholeSlot); the face's fade ends its quiet foot there, the card's controls set the button on it. Web only – the
// reader draws natively in one view without its lines; there the button stays on the bottom edge (no slot). A slot changes only
// when the button moves to another line (a pull of the card's height renders at those steps, not in every frame).

import { create } from 'zustand';

import type { WholeSlot } from '@/core/canvas/wholeSlot';
import type { Id } from '@/core/domain/types';

interface WholeSlots {
  slots: Readonly<Record<Id, WholeSlot>>;
  /** Sets or (undefined) forgets a card's slot; an unchanged slot changes nothing (no render). */
  put: (cardId: Id, slot: WholeSlot | undefined) => void;
}

const near = (a: WholeSlot, b: WholeSlot) => Math.abs(a.center - b.center) < 0.5 && Math.abs(a.footTop - b.footTop) < 0.5;

export const useWholeSlots = create<WholeSlots>((set) => ({
  slots: {},
  put: (cardId, slot) =>
    set((s) => {
      const old = s.slots[cardId];
      if (slot ? old && near(old, slot) : !old) return s;
      const slots = { ...s.slots };
      if (slot) slots[cardId] = slot;
      else delete slots[cardId];
      return { slots };
    }),
}));
