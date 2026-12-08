// Web: reports an element's height on every change of its size, in the frame of the change (r13-u10, R13-U10-B1; native variant
// useHeightChange.ts). A ResizeObserver runs after layout and before paint; the state change is flushed right there (flushSync, as
// in useRevealOnContent.web.ts), so a window placed by its measured height is placed again before the grown or shrunk window is
// painted – also when the change comes from a child's own state (the introduction's pictures in the SlotEditor), which a layout
// effect of the window's own renders never sees. Its first report comes with the first layout after `onHeight` is set.

import { type RefObject, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';

export function useHeightChange(ref: RefObject<unknown>, onHeight: ((height: number) => void) | undefined): void {
  useLayoutEffect(() => {
    if (!onHeight || typeof ResizeObserver === 'undefined') return;
    const node = ref.current;
    if (!(node instanceof Element)) return;
    const observer = new ResizeObserver(() => {
      // the border box, as the placement uses it (the entry's contentRect leaves out padding and border)
      const height = node.getBoundingClientRect().height;
      if (height > 0) flushSync(() => onHeight(height));
    });
    observer.observe(node, { box: 'border-box' });
    return () => observer.disconnect();
  }, [ref, onHeight]);
}
