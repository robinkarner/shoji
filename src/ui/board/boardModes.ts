// The week board's two modes as the menu „Ansicht“ starts them (r13-gk3; SPEZ N187 §3.2, §3.3, R5-E3): „Spalten bearbeiten …“
// (the columns edit mode; „Fertig“ in the bar or Esc ends it) and, at the touch, „Mehrere auswählen“ (ends through „Fertig“ in
// the choice's bar at the bottom). The two exclude each other. Moved out of BoardTabActions (r13-u12, r13-u13), where they were
// buttons of the bar.

import type { Id } from '@/core/domain/types';
import { useAppStore } from '@/ui/state/appStore';
import { useBoardSelection } from '@/ui/state/boardSelection';
import { useColumnsEditor } from '@/ui/state/itemUi';

import { endEditForTap } from './cardTap';

/** The columns edit mode on or off (the multiple choice ends first). */
export function setColumnsEditMode(on: boolean): void {
  useBoardSelection.getState().setMode(false);
  useColumnsEditor.getState().setActive(on);
}

/**
 * „Mehrere auswählen“ on (r13-u12): the column edit mode and a running title edit end (the title saves); the card chosen alone so
 * far – ringed beside the open details from 768 px – becomes the first chosen and the details close (they show one item only). On
 * the phone the details are a route: nothing is taken along there. Off: the choice goes with the mode.
 */
export function setBoardSelectMode(on: boolean, phone: boolean): void {
  const sel = useBoardSelection.getState();
  if (!on) {
    sel.setMode(false);
    return;
  }
  useColumnsEditor.getState().setActive(false);
  endEditForTap();
  const s = useAppStore.getState();
  const single = !phone && s.selectedItemId && s.items[s.selectedItemId] ? s.selectedItemId : undefined;
  if (s.selectedItemId) s.selectSynced(undefined);
  sel.setMode(true, single);
}

/**
 * „Auswählen“ in the element's menu (r14-ma1, E53; Robin N283 „wie heute“, Durchsicht KF row 7): the multiple choice starts with this
 * element. At the touch the mode of „Mehrere auswählen“ begins with it alone – what the details showed is not taken along: the finger
 * named this one, and the other may stand out of sight. With the mouse it is a Strg-click: the element comes into the choice (the
 * one chosen alone so far with it) without a mode; a chosen one goes out of it („Abwählen“). The details close as with both.
 */
export function chooseFromMenu(id: Id, touch: boolean): void {
  useColumnsEditor.getState().setActive(false);
  endEditForTap();
  const sel = useBoardSelection.getState();
  const s = useAppStore.getState();
  const single = s.selectedItemId !== undefined && s.items[s.selectedItemId] ? s.selectedItemId : undefined;
  if (s.selectedItemId !== undefined) s.selectSynced(undefined);
  if (touch && !sel.mode) sel.setMode(true, id);
  else sel.choose(id, touch ? undefined : single);
}
