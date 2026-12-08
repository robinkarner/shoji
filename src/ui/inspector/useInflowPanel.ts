// Which item the details panel shows (r12s/p08, Robin N046 „soll sich anfühlen wie bei google kalender“): the panel opens WITH
// the tap – no delay. Before, the in-flow panel waited PANEL_OPEN_DELAY_MS (380 ms, the double-tap window) so that a second tap
// (edit the title in the card) would not hit a card that had already glided away; that delay was 60 % of the time until the
// panel stood open. Now the double tap keeps the selection (cardTap, DayColumn) and tapSequence resolves the second tap to the
// first-tapped card even on free space – so nothing needs to wait. Derived synchronously: the item is shown in the same commit
// as the selection (content first, L-28); the hull takes its width one painted frame later (useSidePanel).
// Still not shown: „nur Griffe“ (touch, first tap on a time block in the calendar shows only the handles) and a stale selection.
// r12fs/fs5 (V284): „nur Griffe“ is the view's own (parked while another view is shown, viewMemory.ts) – a hidden calendar keeps
// its panel as left, and only the shown view ends „nur Griffe“ when it has no selection.

import { useContext, useEffect } from 'react';

import type { Id } from '@/core/domain/types';
import { useIsShownView, useOwnHandlesOnly } from '@/ui/app/viewMemory';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { useHandlesOnly } from '@/ui/state/itemUi';

/** Id of the item whose details the panel shows (undefined: no panel). */
export function useInflowPanelItem(placement: 'inflow' | 'overlay' | 'route', selectedItemId: Id | undefined, selectionStale: boolean): Id | undefined {
  const view = useContext(ViewKeyContext);
  const handlesOnly = useOwnHandlesOnly(view);
  const shown = useIsShownView(view);
  useEffect(() => {
    // without a selection „nur Griffe“ ends (else the panel would stay shut for the same item later) – only in the shown view:
    // the store level's „nur Griffe“ is the shown view's
    if (shown && !selectedItemId) useHandlesOnly.getState().set(undefined);
  }, [selectedItemId, shown]);
  if (selectionStale || placement === 'route') return undefined;
  if (handlesOnly && handlesOnly === selectedItemId) return undefined;
  return selectedItemId;
}
