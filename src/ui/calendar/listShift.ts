// The offset of one item of a sorting pack (r13-kd6a, moved here from TrayChip with r13-kd6b, Paket KD6b requirement 4): a tray chip
// and a block of a time-range section alike spring to the offset of their slot whenever the controller writes new ones
// (drag.trayShift, once per slot change; useCalendarDrag) – never a React render while the slot changes. The mapper closes over
// the one SharedValue and two plain numbers (L-02); the view moves by transform only.

import { type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import type { TrayShift } from '@/core/layout/trayReflow';
import { probeViewAnimEnd, probeViewAnimStart } from '@/dev/renderProbe';
import { tunedReflowSpring } from '@/dev/tuning';

/**
 * Spring one axis of an item to its slot's offset; the shown offset is `v + base`. The first value (the reaction's start, also when
 * its slot changed with the drop's render) and an equal one set nothing in motion. `rebase` (TrayShift.rebase, the drop's data has
 * rendered): the new rest layout already carries the previous offset `prev` – only the base moves by it, and a running spring goes
 * on with its speed towards the new rest (like the phone's reflowTo with REFLOW_REBASE: no jump by the spring's rest). The
 * neighbours' spring of the board (tunedReflowSpring: SPRINGS.reflow from springs.ts unless the HUD tunes it, so board cards, tray
 * chips and section blocks move alike); `axes` counts the view's running springs for the probe (Plan §10.1: springing views, first
 * neighbour move after a slot change).
 */
export function springShift(v: SharedValue<number>, base: SharedValue<number>, target: number, prev: number | null, rebase: boolean, axes: SharedValue<number>): void {
  'worklet';
  if (prev === null) return;
  const carried = rebase ? prev : 0;
  if (target === prev && carried === 0) return;
  if (carried !== 0) base.value = base.value - carried;
  probeViewAnimStart(axes);
  v.value = withSpring(target - base.value, tunedReflowSpring(), (finished) => {
    'worklet';
    probeViewAnimEnd(axes);
    if (finished && base.value !== 0) {
      v.value = v.value + base.value;
      base.value = 0;
    }
  });
}

/**
 * The animated transform of the item in `slot` of pack `pack` ('' or a slot < 0: it never moves): translateX/translateY by the
 * offsets of its slot while its pack sorts (`shift` = drag.trayShift), springing there.
 */
export function useShiftStyle(shift: SharedValue<TrayShift>, pack: string, slot: number) {
  const shiftX = useSharedValue(0);
  const shiftY = useSharedValue(0);
  const baseX = useSharedValue(0);
  const baseY = useSharedValue(0);
  const axes = useSharedValue(0);
  useAnimatedReaction(
    () => {
      const s = shift.value;
      return slot >= 0 && s.pack === pack && slot < s.dx.length ? s.dx[slot] : 0;
    },
    (target, prev) => springShift(shiftX, baseX, target, prev, shift.value.rebase, axes),
    [pack, slot],
  );
  useAnimatedReaction(
    () => {
      const s = shift.value;
      return slot >= 0 && s.pack === pack && slot < s.dy.length ? s.dy[slot] : 0;
    },
    (target, prev) => springShift(shiftY, baseY, target, prev, shift.value.rebase, axes),
    [pack, slot],
  );
  return useAnimatedStyle(() => ({ transform: [{ translateX: shiftX.value + baseX.value }, { translateY: shiftY.value + baseY.value }] }));
}
