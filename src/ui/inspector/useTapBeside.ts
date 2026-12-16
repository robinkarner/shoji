// Natively: a tap beside the open details overlay closes it and acts at its target, as in the web (Paket r14-gf13, Auftrag
// runde14-1.0.1 Paket GF13 requirements 1 to 3; Runde 11 D11). The props go on the panel's row (DetailsSide), the ancestor of the
// view and the overlay: React Native's touch events bubble through it from every touch inside, without taking the responder – the
// view's own press, gesture, scroll or zoom goes on unchanged. The rule itself (what counts as a tap beside) is core's tapBeside;
// what keeps the details open is keepOpen. No render per touch: the state lives in a ref, the handlers are made once.

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { type GestureResponderEvent, Platform } from 'react-native';

import { type TapBeside, tapBesideCloses, tapBesideMove, tapBesideStart, type TouchPoint } from '@/core/physics/tapBeside';

import { OVERLAY_ARM_MS } from './InspectorOverlay';
import { keptOpen } from './keepOpen';

const NONE: object = {};

function pointOf(e: GestureResponderEvent): TouchPoint {
  const n = e.nativeEvent;
  // at a touch start and move `touches` holds every finger down (the new one included); missing, it is one finger
  return { x: n.pageX, y: n.pageY, fingers: n.touches?.length || 1 };
}

/**
 * The row's touch props while the overlay stands open (`open`), natively; nothing in the web (the overlay listens at the document
 * there) and nothing while it is closed. `onClose` closes the details (clears the selection, as X and Esc).
 */
export function useTapBeside(open: boolean, onClose: () => void): object {
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });
  const openedAt = useRef(0);
  const touch = useRef<TapBeside>(null);
  useEffect(() => {
    touch.current = null;
    if (open) openedAt.current = Date.now();
  }, [open]);
  const props = useMemo<object>(
    () =>
      Platform.OS === 'web'
        ? NONE
        : {
            onTouchStart: (e: GestureResponderEvent) => {
              // within OVERLAY_ARM_MS after opening a press is the rest of the opening gesture (D1), as in the web
              touch.current = tapBesideStart(pointOf(e), keptOpen(e), Date.now() - openedAt.current >= OVERLAY_ARM_MS);
            },
            onTouchMove: (e: GestureResponderEvent) => {
              if (touch.current) touch.current = tapBesideMove(touch.current, pointOf(e));
            },
            onTouchEnd: (e: GestureResponderEvent) => {
              const closes = tapBesideCloses(touch.current, pointOf(e));
              touch.current = null;
              if (closes) onCloseRef.current();
            },
            // a native gesture took the touch (a pan, a zoom, a lift): no tap – a tap of the view's own that took it (the board's
            // cell and table, the pinboard's surface) clears the selection itself
            onTouchCancel: () => {
              touch.current = null;
            },
          },
    [],
  );
  return open ? props : NONE;
}
