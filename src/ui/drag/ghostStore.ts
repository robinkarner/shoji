// Darstellung des Ghosts (Plan §5.6/§6.4): Board und Handy zeigen das Kasterl ('card'), der Kalender einen kompakten Chip
// mit Ziel-Label darüber ('chip', „Do 8. · 09:30–10:30“). Eigener Mini-Store, damit ein Zielwechsel nur den Ghost-Layer
// neu zeichnet – nicht den Kalender (vorher lag das Label im Kalender-State und löste dort je Rasterschritt einen Render aus).
// r12s/p05: `vanishing` is the item whose ghost is vanishing into a delete zone. The deletion takes it out of the store while
// the ghost still shrinks and fades; the ghost layer shows this copy until the drag is cleaned up.
// r13-w5: `standIn` is a lifted item that is not in the store – a routine day of the calendar (computed, never stored); the
// calendar sets it at the lift, the reset at the end of the drag clears it.

import { create } from 'zustand';

import type { Item } from '@/core/domain/types';

export type GhostKind = 'card' | 'chip';

interface GhostState {
  kind: GhostKind;
  meta: string;
  vanishing: Item | undefined;
  standIn: Item | undefined;
  setKind: (kind: GhostKind) => void;
  setMeta: (meta: string) => void;
  setVanishing: (item: Item | undefined) => void;
  setStandIn: (item: Item | undefined) => void;
  reset: () => void;
}

export const useGhostStore = create<GhostState>((set) => ({
  kind: 'card',
  meta: '',
  vanishing: undefined,
  standIn: undefined,
  setKind: (kind) => set({ kind }),
  setMeta: (meta) => set({ meta }),
  setVanishing: (item) => set((s) => (s.vanishing === item ? s : { vanishing: item })),
  setStandIn: (item) => set((s) => (s.standIn === item ? s : { standIn: item })),
  reset: () => set({ kind: 'card', meta: '', standIn: undefined }),
}));
