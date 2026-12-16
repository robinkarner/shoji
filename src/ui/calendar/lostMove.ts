// The one pointer move Gesture Handler drops in the web (r14-pr1; lostMove.web.ts) – natively there is no such code path, so this
// is a no-op with the same shape (CLAUDE.md rule 6).

import { useCallback } from 'react';
import type { SharedValue } from 'react-native-reanimated';

export interface LostMoveOptions {
  /** Where the pointer of the running drag went down (DragContext) – it tells which pointer carries the drag. */
  downX: SharedValue<number>;
  downY: SharedValue<number>;
  /** Every move of that pointer while the drag runs; the caller leaves out a place it already has. */
  onMove: (x: number, y: number) => void;
}

/** Returns a stable function that says whether a drag runs. */
export function useLostMove(_opts: LostMoveOptions): (running: boolean) => void {
  return useCallback(() => {}, []);
}
