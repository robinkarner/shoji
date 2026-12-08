// Column motion of the board's edit mode (r12s/p12, Robin N024/V049: „Spaltenkopf greifen, waagrecht ziehen, die anderen Köpfe
// und Lanes weichen per Feder aus“). Each column id owns two SharedValues – `shift` (px, translateX of everything that belongs to
// the column: head, lane strip, cells, „+ Element“ fields, cards) and `lift` (1 while the column is the dragged one) – created once
// with makeMutable and stable for the board's life. Each view captures only the two values of its own column (CLAUDE.md rule 3):
// while a column is dragged only that column's mappers run per frame; the others run while their spring settles. No React render
// per frame – React learns the start and the end of a drag, and the new order when it is committed.
//
// `from`/`to`: slot of the dragged column among the shown ones and its current target (−1 = no drag); each head reacts to them and
// springs its own column out of the way (ColumnHeader). `cancelled`: Esc during the drag – the pan ignores the rest of the gesture.
//
// The drop: the dragged column springs into its target slot; when it has settled, the board commits the new order and, in the
// same frame, sets every shift back to 0 (Board: cards without a spring, the CSS glides of left/width off for that one commit) –
// the columns are where they stood, now by layout instead of by offset. Nothing moves in that frame.

import { makeMutable, type SharedValue } from 'react-native-reanimated';

import type { Id } from '@/core/domain/types';

export interface ColumnMotionValues {
  /** Offset of the column in px (translateX). */
  shift: SharedValue<number>;
  /** 1 while the column is lifted (raised above its neighbours, opaque), else 0. */
  lift: SharedValue<number>;
}

export interface ColumnMotion {
  /** The two values of a column – the same objects for the same id, for the board's life. */
  of(id: Id): ColumnMotionValues;
  /** Slot of the dragged column among the shown columns, −1 = no drag. */
  from: SharedValue<number>;
  /** Its current target slot (the last hit of the gesture), −1 = no drag. */
  to: SharedValue<number>;
  /** 1 after Esc: the running gesture is ignored until the next lift. */
  cancelled: SharedValue<number>;
  /** Every column back at rest at once (after the commit of a new order): shifts and lifts 0, no drag. JS only. */
  reset(): void;
}

export function createColumnMotion(): ColumnMotion {
  const values = new Map<Id, ColumnMotionValues>();
  const from = makeMutable(-1);
  const to = makeMutable(-1);
  const cancelled = makeMutable(0);
  return {
    of(id) {
      let v = values.get(id);
      if (!v) {
        v = { shift: makeMutable(0), lift: makeMutable(0) };
        values.set(id, v);
      }
      return v;
    },
    from,
    to,
    cancelled,
    reset() {
      // assigning stops a running spring; the views read the new values in the next mapper pass (web: a microtask, before the paint)
      for (const v of values.values()) {
        v.shift.value = 0;
        v.lift.value = 0;
      }
      from.value = -1;
      to.value = -1;
    },
  };
}

/**
 * A column drag in progress (from the lift until the column has landed) and when the hand let go: the click that the release
 * itself produces on the colour dot, the X or the name field – the mouse's at once, the touch's compatibility click a moment
 * later – is the end of the drag, not a click (r12s/p12). Module state like `markDismissPress`.
 */
let releasedAt = 0;
let dragging = false;

/** 'lift': a drag starts · 'release': the hand let go (the column still lands) · 'rest': it has landed or sprung back. */
export function noteColumnDrag(step: 'lift' | 'release' | 'rest'): void {
  if (step === 'release') releasedAt = Date.now();
  dragging = step !== 'rest';
}

/** RELEASE_CLICK_MS: how long after letting go a click still belongs to the drag. */
const RELEASE_CLICK_MS = 200;

/** true while a column drag runs (until it has landed) or within RELEASE_CLICK_MS after the hand let go. */
export function columnDragBusy(): boolean {
  return dragging || Date.now() - releasedAt < RELEASE_CLICK_MS;
}
