// The width a row of cells is laid out for (r14-gf8, Robin N218-1): measured – on the web once before the first paint and then
// whenever the element changes its size (ResizeObserver), natively by onLayout – and until then the caller's hint (the details'
// content width), so the first frame already stands in its rows, natively too. A panel that glides open or a window that changes
// its size measures again. The caller owns the ref (on the measured element) and passes it in.
// r14-gf8 Nachbesserung (R14-GF8-B3): no reading of the layout after every render any more – a render of the switch (a chosen day,
// a theme) reads nothing; only a change of the element's size does, as onLayout natively.

import { type RefObject, useLayoutEffect, useState } from 'react';
import { type LayoutChangeEvent, Platform, type View } from 'react-native';

export interface RowWidth {
  /** On the measured element (native). */
  onLayout?: (e: LayoutChangeEvent) => void;
  /** The measured width, else the hint, else 0 (unknown). */
  width: number;
}

type Measurable = { getBoundingClientRect?: () => { width: number } };

/** `active` false: nothing is measured (width = hint). `ref` sits on the measured element. */
export function useRowWidth(ref: RefObject<View | null>, active: boolean, hint?: number): RowWidth {
  const [measured, setMeasured] = useState(0);
  // web: once before the first paint, then at every change of the element's size (the comparison drops sub-pixel noise)
  useLayoutEffect(() => {
    if (!active || Platform.OS !== 'web') return;
    const el = ref.current as unknown as (Measurable & Element) | null;
    if (!el?.getBoundingClientRect) return;
    const read = () => {
      const w = el.getBoundingClientRect?.().width ?? 0;
      setMeasured((m) => (w > 0 && Math.abs(w - m) >= 1 ? w : m));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active, ref]);
  const onLayout =
    active && Platform.OS !== 'web'
      ? (e: LayoutChangeEvent) => {
          const w = e.nativeEvent.layout.width;
          setMeasured((m) => (w > 0 && Math.abs(w - m) >= 1 ? w : m));
        }
      : undefined;
  return { onLayout, width: measured > 0 ? measured : (hint ?? 0) };
}
