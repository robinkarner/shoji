// The one pointer move Gesture Handler drops in the web (r14-pr1, R14-PR1-B1; Robin N017 „scrollt hin und her“; V146).
// Gesture Handler 2.32 (web, PointerEventManager) turns the move that crosses the box of the lifted element into „enter“ or „leave“
// and sends neither an update nor a touch for it. The next move mends that. But when it is the last one – a quick flick, a resting
// mouse – the drag keeps the old place: in the calendar the body scrolled on although the pointer rested in its middle, or it did
// not scroll although the pointer rested in the band at its edge. The box may even scroll away under the resting pointer, so the
// first move out of the band is the one that gets lost.
// So the window listens as well while a drag runs: in the bubble phase, after Gesture Handler's own listener on the element. A move
// the drag already has is left out by the caller, so only the dropped one does any work. A drop still takes the last hit, never a
// place from onEnd (CLAUDE.md, „Grenzen“).
// Only the pointer that carries the drag counts: it is picked when the drag starts, by the place where it went down. A second
// finger never leads the drag. Only the calendar's block drag uses it so far; the board has the same gap, and it is larger than
// KE9 in runde14-1.1-marke-1 says (R14-PR1-B3): after one big jump of the pointer the whole lifted element stays at its old place
// until the next move, not only the delete area's red (V1048; the phone is not checked yet). The pointer stops leading the drag when
// it is lifted, so a drag that never gets its end can not follow a mouse whose button is up (R14-PR1-B4).

import { useCallback, useEffect, useRef } from 'react';
import type { SharedValue } from 'react-native-reanimated';

export interface LostMoveOptions {
  /** Where the pointer of the running drag went down (DragContext) – it tells which pointer carries the drag. */
  downX: SharedValue<number>;
  downY: SharedValue<number>;
  /** Every move of that pointer while the drag runs; the caller leaves out a place it already has. */
  onMove: (x: number, y: number) => void;
}

/** The same place (px): the press as the app and as the listener saw it. */
const SAME_PLACE = 0.5;

/** Returns a stable function that says whether a drag runs. */
export function useLostMove({ downX, downY, onMove }: LostMoveOptions): (running: boolean) => void {
  const onMoveRef = useRef(onMove);
  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);
  /** Every pointer that is down now, with the place of its press. */
  const downs = useRef(new Map<number, { x: number; y: number }>());
  const carrier = useRef<number | null>(null);

  const move = useCallback((e: PointerEvent) => {
    if (e.pointerId === carrier.current) onMoveRef.current(e.clientX, e.clientY);
  }, []);

  useEffect(() => {
    const pressed = downs.current;
    const down = (e: PointerEvent) => void pressed.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const gone = (e: PointerEvent) => {
      pressed.delete(e.pointerId);
      // R14-PR1-B4: the lifted pointer leads no more, even when the drag never hears of its end
      if (e.pointerId !== carrier.current) return;
      carrier.current = null;
      window.removeEventListener('pointermove', move);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', gone, true);
    window.addEventListener('pointercancel', gone, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', gone, true);
      window.removeEventListener('pointercancel', gone, true);
      window.removeEventListener('pointermove', move);
      pressed.clear();
    };
  }, [move]);

  return useCallback(
    (running: boolean) => {
      carrier.current = null;
      window.removeEventListener('pointermove', move);
      if (!running) return;
      for (const [id, at] of downs.current) {
        if (Math.abs(at.x - downX.value) <= SAME_PLACE && Math.abs(at.y - downY.value) <= SAME_PLACE) carrier.current = id;
      }
      if (carrier.current !== null) window.addEventListener('pointermove', move);
    },
    [downX, downY, move],
  );
}
