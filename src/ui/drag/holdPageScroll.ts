// Web touch: the page holds still while a drag that began on an element runs (Paket r13-zh1, ZH1-E1; before: Runde 11 D4 in
// DragContext.tsx with one listener on the document).
//
// A surface a drag can begin at keeps a touch-action that lets the browser scroll (`pan-y`, `pan-x pan-y`): a swipe there scrolls
// as everywhere, the hold lifts. From the lift on, the browser must not take the finger's vertical moves – it would scroll and
// cancel the pointer (pointercancel), and the drag would break off. Only a blocking touchmove listener can stop that
// (preventDefault; a passive one is ignored). Such a listener makes every touch that STARTS in its area wait for the JS thread
// before the browser may scroll – on the document that was every touch of the page. So it hangs on the element the drag begins
// at: a touch keeps its first target for its whole sequence, so the listener sees all moves of a drag that started there, and a
// touch elsewhere scrolls without waiting. It is attached once with the element, never only at the lift: whether a touch's moves
// may be cancelled is decided when it starts (Chrome sends a touch that began outside every blocking area without waiting).
// Users (r14-ks: every element lifts at its body, no grip): the board card, MobileCard, the calendar's block and tray chip, the
// calendar's create layer. Same pattern without this hook: RangeAxis (RangeBand).

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * Web: while `holding()` is true, the moves of a touch that began on `ref`'s element do not scroll the page. `holding` is read on
 * every touchmove of such a touch (SharedValues may be read there with `.value`: in the web they live on the JS thread). Natively
 * and with `enabled` false a no-op.
 */
export function useHoldPageScroll(ref: RefObject<unknown>, holding: () => boolean, enabled = true): void {
  // the latest `holding` without attaching the listener anew on every render (a render mid-drag – the lift – keeps it)
  const holdingRef = useRef(holding);
  useLayoutEffect(() => {
    holdingRef.current = holding;
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || !enabled) return;
    const el = ref.current as HTMLElement | null;
    if (!el?.addEventListener) return;
    const onMove = (e: TouchEvent) => {
      if (e.cancelable && holdingRef.current()) e.preventDefault();
    };
    el.addEventListener('touchmove', onMove, { passive: false });
    return () => el.removeEventListener('touchmove', onMove);
  }, [ref, enabled]);
}
