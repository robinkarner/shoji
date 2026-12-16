// Web: shows the read card in the frame its reader gets content (r12fs/fs9, V292b; native variant useRevealOnContent.ts).
// A ResizeObserver on the reader's box runs after layout and before paint; the state change is flushed right there, so the first
// text and the visible card share one frame. react-native-web's onLayout measures in a timeout – one frame later (measured:
// first text 35 → 51 ms in „Editor & Dateien“ before this hook). One observer per hidden card, gone with its first content.

import { type RefObject, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';

export function useRevealOnContent(ref: RefObject<unknown>, hidden: boolean, reveal: () => void): void {
  useLayoutEffect(() => {
    if (!hidden || typeof ResizeObserver === 'undefined') return;
    const node = ref.current;
    if (!(node instanceof Element)) return;
    const observer = new ResizeObserver((entries) => {
      if (!entries.some((e) => e.contentRect.height > 0)) return;
      observer.disconnect();
      flushSync(reveal);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, hidden, reveal]);
}
