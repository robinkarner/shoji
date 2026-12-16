// Wheel and trackpad on the pinboard (web; r12c/p17b requirement 2, Muster useHourZoom.web.ts): a non-passive `wheel` listener
// on the surface, only while its scene is the visible one – the plain wheel moves the view (Shift: sideways), Ctrl/Cmd+wheel
// zooms about the pointer (a trackpad pinch reports itself the same way, as a wheel with ctrlKey). Every event writes the three
// camera SharedValues directly: no React render, the world's transform follows in the next frame. The arithmetic lives in the
// core (src/core/canvas/gestures.ts). While a card is lifted the wheel does nothing (the card would slide under the pointer).
// The middle mouse button pans (Gesture.Pan in the surface); its press is kept from the browser here, which would otherwise
// start its own auto-scroll. r13-u3: over the field of a document written in its card that has more text than it shows, the plain
// wheel scrolls that field (wheelScrollsField).
// Native counterpart: useCanvasWheel.ts (nothing – a pinch zooms there).

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import type { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { wheelPanCamera, wheelScrollsField, wheelZoomCamera } from '@/core/canvas/gestures';
import { wheelDeltaPx } from '@/core/layout/hourZoom';

import { activeCanvasDrag } from './canvasDrag';

export interface CanvasWheelOptions {
  /** Only in the visible scene. */
  active: boolean;
  targetRef: RefObject<View | null>;
  camX: SharedValue<number>;
  camY: SharedValue<number>;
  camZ: SharedValue<number>;
  /** Every handled event: the surface starts or extends its wheel gesture (and ends it WHEEL_SETTLE_MS after the last). */
  onWheel: (kind: 'wheel-pan' | 'wheel-zoom') => void;
}

export function useCanvasWheel({ active, targetRef, camX, camY, camZ, onWheel }: CanvasWheelOptions): void {
  const onWheelRef = useRef(onWheel);
  useLayoutEffect(() => {
    onWheelRef.current = onWheel;
  });
  useEffect(() => {
    if (!active) return;
    const el = targetRef.current as unknown as HTMLElement | null;
    if (!el || typeof el.addEventListener !== 'function') return;
    const handle = (e: WheelEvent) => {
      const zoom = e.ctrlKey || e.metaKey;
      // r13-u3: the field of a document written in its card scrolls its own text (the browser's scroll, contained in it);
      // r13-g10 (R13-G1-B2): the same for the plain textarea fallback (STYLED_FIELD_KEY = textfeld)
      const field = (e.target as Element | null)?.closest?.('[data-cardediting] .cm-scroller, [data-cardediting] textarea') ?? undefined;
      if (wheelScrollsField(field, zoom)) return;
      // never the browser's page zoom or scroll over the surface
      e.preventDefault();
      if (activeCanvasDrag()) return;
      const page = el.clientHeight;
      const cam = { x: camX.value, y: camY.value, zoom: camZ.value };
      let next;
      if (zoom) {
        const r = el.getBoundingClientRect();
        next = wheelZoomCamera(cam, { x: e.clientX - r.left, y: e.clientY - r.top }, wheelDeltaPx(e.deltaY, e.deltaMode, page));
      } else {
        next = wheelPanCamera(cam, wheelDeltaPx(e.deltaX, e.deltaMode, el.clientWidth), wheelDeltaPx(e.deltaY, e.deltaMode, page), e.shiftKey);
      }
      onWheelRef.current(zoom ? 'wheel-zoom' : 'wheel-pan');
      if (next.x !== cam.x) camX.value = next.x;
      if (next.y !== cam.y) camY.value = next.y;
      if (next.zoom !== cam.zoom) camZ.value = next.zoom;
    };
    const keepMiddle = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };
    el.addEventListener('wheel', handle, { passive: false });
    el.addEventListener('mousedown', keepMiddle);
    return () => {
      el.removeEventListener('wheel', handle);
      el.removeEventListener('mousedown', keepMiddle);
    };
  }, [active, targetRef, camX, camY, camZ]);
}
