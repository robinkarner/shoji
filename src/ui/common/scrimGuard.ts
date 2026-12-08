// Scrim guard on all platforms (decision D1, review 11): overlays, menus and scrims take no tap as „close“ during the first
// SCRIM_ARM_MS after opening – the second tap of a fast double tap, or a ghost click after a delayed open, must not close a
// menu that has just opened. Both variants of ghostClickShield re-export it, so importers keep their path.
// R13-G29-B1: the moment from which every scrim opened so far takes a press is kept in `globalThis.__appScrimArmedAt`
// (performance.now() time, a plain number: no render, no DOM write), so a web test waits on that state instead of a fixed time.

import { useCallback, useLayoutEffect, useRef } from 'react';

/** For this long after opening, a tap on the scrim does not close yet. */
export const SCRIM_ARM_MS = 300;

/** The latest arming moment so far (performance.now() time); tests wait until `performance.now()` reaches it. */
function noteArming(at: number): void {
  const g = globalThis as unknown as { __appScrimArmedAt?: number };
  g.__appScrimArmedAt = Math.max(g.__appScrimArmedAt ?? 0, at);
}

/**
 * Close handler of an overlay/scrim that does nothing during the first `armMs` after opening. `open` is the visibility
 * state; the window starts when it turns true.
 */
export function useScrimGuard(open: boolean, onClose: () => void, armMs: number = SCRIM_ARM_MS): () => void {
  const openedAt = useRef(-Infinity);
  const closeRef = useRef(onClose);
  // Layout effect: runs right after the commit, before the next event – even a click 3 ms later sees the new window
  useLayoutEffect(() => {
    closeRef.current = onClose;
  });
  useLayoutEffect(() => {
    if (!open) return;
    openedAt.current = performance.now();
    noteArming(openedAt.current + armMs);
  }, [open, armMs]);
  return useCallback(() => {
    if (performance.now() - openedAt.current < armMs) return;
    closeRef.current();
  }, [armMs]);
}
