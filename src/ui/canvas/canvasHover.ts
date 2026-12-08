// Which pinboard card the mouse is over: one listener on the surface (pointerover, web, mouse only) instead of a hover gesture per
// card – a card and its controls (points and grip at its edge) count as one. A tiny store: only the card entered and the card left
// render; nothing renders while the pointer moves within a card. While a pan, a zoom or a drag of the surface runs, cards pass
// under a resting pointer: the hover then waits for the gesture's end (the last card under the pointer wins) – a hover render in
// the middle of the culling's transition would restart it.
// r13-gk4 (Robin N187, SPEZ §6.4): read only while the tool „Pfeil“ is on – the card under the mouse shows its four points
// (core/canvas/arrowTool pointsCard). r13-pw1's points zone of the chosen card is gone with it (N187: the choice alone never shows
// points). r14-pw (E27; überholt: SPEZ §6.3 „the corner grip belongs to the chosen card“): the size pills show on the hovered card
// too, as before GK4 (CanvasCardControls reads this store for them).

import { create } from 'zustand';

import type { Id } from '@/core/domain/types';

import { runningCanvasGesture } from './canvasProbe';

export const useCanvasHover = create<{ id: Id | undefined }>(() => ({ id: undefined }));

/** Web: follows the mouse over the surface element; the result removes the listeners. */
export function watchCanvasHover(surface: HTMLElement): () => void {
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let wanted: Id | undefined;
  const apply = () => {
    waitTimer = undefined;
    if (runningCanvasGesture()) {
      waitTimer = setTimeout(apply, 100);
      return;
    }
    if (useCanvasHover.getState().id !== wanted) useCanvasHover.setState({ id: wanted });
  };
  const set = (id: Id | undefined) => {
    if (leaveTimer) clearTimeout(leaveTimer);
    leaveTimer = undefined;
    wanted = id;
    if (!waitTimer) apply();
  };
  const onOver = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const el = (e.target as Element | null)?.closest?.('[data-canvascard],[data-cardcontrols]') as HTMLElement | null;
    const id = el?.dataset.canvascard ?? el?.dataset.cardcontrols;
    if (id) set(id);
    // free space: a short grace, so moving from the card onto a point outside its edge does not blink the points
    else if (useCanvasHover.getState().id && !leaveTimer) leaveTimer = setTimeout(() => set(undefined), 120);
  };
  const onLeave = () => set(undefined);
  surface.addEventListener('pointerover', onOver, { passive: true });
  surface.addEventListener('pointerleave', onLeave, { passive: true });
  return () => {
    if (leaveTimer) clearTimeout(leaveTimer);
    if (waitTimer) clearTimeout(waitTimer);
    surface.removeEventListener('pointerover', onOver);
    surface.removeEventListener('pointerleave', onLeave);
  };
}
