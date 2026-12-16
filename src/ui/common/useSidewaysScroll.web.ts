// A sideways scroll row with the mouse (P16A-B2: the library's filter chips – „Lose“ stood outside the 317 px panel at 1440, and
// the wheel did not move the row): over the row the vertical wheel scrolls it sideways, until its end – there the wheel goes on to
// the page (no trap). Edges that hide more chips fade out (a mask on the scroll box, set on the DOM node at each scroll: no React
// render), so the row shows that it goes on. A horizontal wheel or trackpad swipe and Strg+wheel (zoom) stay the browser's.

import { type RefObject, useEffect } from 'react';

/** Width of a fading edge (px); r13-gk1 (N187, SPEZ §8.3: 24–56 px): 40, at 24 a cut chip read as cut, not as „more“. */
const EDGE_FADE_PX = 40;
/** Pixels per line for a wheel that reports lines (Firefox). */
const LINE_PX = 16;

type ScrollHost = { getScrollableNode?: () => HTMLElement | null };

/** The mask of the row: an edge fades where more content lies beyond it (black/transparent = alpha only, no colour). */
function edgeMask(left: boolean, right: boolean): string {
  if (!left && !right) return '';
  return `linear-gradient(to right, ${left ? 'transparent' : 'black'} 0, black ${EDGE_FADE_PX}px, black calc(100% - ${EDGE_FADE_PX}px), ${right ? 'transparent' : 'black'} 100%)`;
}

export function useSidewaysScroll(ref: RefObject<unknown>): void {
  useEffect(() => {
    const node = (ref.current as ScrollHost | null)?.getScrollableNode?.();
    if (!node) return;
    let shown = '';
    const fade = () => {
      const max = node.scrollWidth - node.clientWidth;
      const mask = edgeMask(node.scrollLeft > 1, node.scrollLeft < max - 1);
      if (mask === shown) return;
      shown = mask;
      node.style.setProperty('mask-image', mask);
      node.style.setProperty('-webkit-mask-image', mask);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const max = node.scrollWidth - node.clientWidth;
      if (max <= 0) return;
      const step = e.deltaMode === 1 ? e.deltaY * LINE_PX : e.deltaMode === 2 ? e.deltaY * node.clientWidth : e.deltaY;
      const next = Math.max(0, Math.min(max, node.scrollLeft + step));
      if (Math.abs(next - node.scrollLeft) < 0.5) return; // at its end: the page scrolls on
      e.preventDefault();
      node.scrollLeft = next;
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    node.addEventListener('scroll', fade, { passive: true });
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(fade);
    // the box (panel width) and the content (chip widths once the fonts stand)
    resize?.observe(node);
    if (node.firstElementChild) resize?.observe(node.firstElementChild);
    fade();
    return () => {
      node.removeEventListener('wheel', onWheel);
      node.removeEventListener('scroll', fade);
      resize?.disconnect();
    };
  }, [ref]);
}
