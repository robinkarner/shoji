// A block's slot in a calendar list (r12fs/fs3; moved from DayColumn with r13-kd6b, Auftrag runde13-los-m Paket KD6b requirements
// 3 and 4): the view around each block of a time-range section and of an all-day cell – its width, its narrowing beside a landing
// place and, r13-kd6b, its offset and insertion mark while its list sorts. All on the UI thread, written on a target or slot change
// only, never a React render per frame.
// - Split (r12fs/fs3, Frühprüfung FS3-ZIEHEN-KALENDER-B1, G6 „Landung genau auf die Vorschau“): where two blocks fit side by side
//   (`half` > 0, the day view), the section's only block narrows to the left cell while a dragged item's landing place stands in the
//   right one (dockSplit, rangeDockRect `split`) – the item lands on the preview and the commit lays out the two exactly there,
//   nothing jumps. The board's reflow spring (Plan §5.5).
// - Sorting (r13-kd6b): a block with a place in its list's pack (`pack`, `slot`; sectionReflow.ts) springs to the offset of its
//   slot whenever the controller writes new ones (drag.trayShift) – translateX and translateY, as the tray's chips (listShift.ts);
//   an item from elsewhere opens a gap the same way (useSortDrag insert). The source shows the insertion mark beside its landing
//   place like the tray's chip: 2 px in its column's colour, in the gap before it (one column: above, two side by side: left) or,
//   MARK_TRAIL, after it.
// - r13-k1: the edited block's overlay lies over the blocks after it (r13-kd3: the slot subscribes itself, not its day).

import type { ReactNode } from 'react';
import { Platform, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import type { Id } from '@/core/domain/types';
import { MARK_NONE, MARK_TRAIL, type TrayShift } from '@/core/layout/trayReflow';
import { CAL_RANGE } from '@/core/physics/calendarHit';
import { SPRINGS } from '@/core/physics/springs';
import { useTitleEdit } from '@/ui/state/itemUi';

import { useShiftStyle } from './listShift';
import type { CalendarDragController } from './useCalendarDrag';

/** The slot's narrowing beside a landing place: the board's reflow spring (Plan §5.5). */
const SLOT_SPRING = { ...SPRINGS.reflow, velocity: 0 };
/** The insertion mark: 2 px (KV-12, as the board cell's and the tray's). */
const MARK_PX = 2;
/** The room between two blocks of a section and of an all-day cell (DayColumn SECTION_GAP, ALL_DAY_GAP). */
const LIST_GAP = 4;

export interface SectionSlotProps {
  drag: CalendarDragController;
  dayIndex: number;
  sectionIndex: number;
  /** The slot's width at rest (two columns; undefined in one column: the block takes the row). */
  full?: number;
  /** Beside a landing place (0 = it never narrows: two blocks or more, or a column too narrow for two). */
  half: number;
  itemId: Id;
  /** r13-kd6b: the block's pack ('' = it does not sort) and its slot there; `flow` = its blocks stand side by side (the mark left). */
  pack: string;
  slot: number;
  flow?: boolean;
  /** The column's colour (the mark). */
  markColor?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * The insertion mark at the source of a sort shown away from its slot (r13-kd6a TrayChip, the same rule: trayMark). At rest it is
 * transparent, not only invisible: a 2-px line in the column's colour there would read as one more line of the day (the now line).
 */
function SortMark({ shift, pack, slot, flow, color }: { shift: SharedValue<TrayShift>; pack: string; slot: number; flow: boolean; color: string }) {
  const style = useAnimatedStyle(() => {
    const s = shift.value;
    const on = s.pack === pack && s.src === slot && s.mark !== MARK_NONE;
    const step = on && s.mark === MARK_TRAIL ? s.markShift : 0;
    return { opacity: on ? 1 : 0, backgroundColor: on ? color : 'transparent', transform: flow ? [{ translateX: step }] : [{ translateY: step }] };
  });
  return <Animated.View aria-hidden {...(Platform.OS === 'web' ? { dataSet: { listmark: pack } } : null)} style={[flow ? styles.markFlow : styles.markList, style]} />;
}

export function SectionSlot({ drag, dayIndex, sectionIndex, full, half, itemId, pack, slot, flow = false, markColor, style, children }: SectionSlotProps) {
  // single SharedValues into the worklets (Regel 3)
  const { snapKind, snapDay, dockShown, dockSplit } = drag;
  const lift = useTitleEdit((st) => st.editingId === itemId);
  const narrow = useSharedValue(0);
  useAnimatedReaction(
    () => (half > 0 && snapKind.value === CAL_RANGE && snapDay.value === dayIndex && dockShown.value === 1 && dockSplit.value === sectionIndex ? 1 : 0),
    (next, prev) => {
      if (next === prev) return;
      // a new reaction (other props: the commit laid out two blocks, or the width changed) takes its state at once
      narrow.value = prev === null ? next : withSpring(next, SLOT_SPRING);
    },
    [half, dayIndex, sectionIndex],
  );
  const rest = full ?? 0;
  const own = full !== undefined;
  // without a split (two blocks after the commit) the rest width holds at once, whatever `narrow` still says in that frame. The style
  // stays attached in one column too and says „auto“ there: taken off, Reanimated leaves its last width on the view – after „Tag“ a
  // block kept the day view's width in „Woche“ and „3 Tage“ (R14-KR3-B2)
  const width = useAnimatedStyle(() => ({ width: !own ? ('auto' as const) : half > 0 ? rest + narrow.value * (half - rest) : rest }), [own, rest, half]);
  const shift = useShiftStyle(drag.trayShift, pack, slot);
  return (
    <Animated.View style={[style, width, shift, lift ? styles.editing : null]}>
      {children}
      {pack !== '' && markColor ? <SortMark shift={drag.trayShift} pack={pack} slot={slot} flow={flow} color={markColor} /> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // the edited block's overlay over the blocks after it (DayColumn itemEditing)
  editing: { zIndex: 3 },
  // the mark centred in the gap before the block; MARK_TRAIL moves it past the block by its size plus the gap (trayMark)
  markList: { position: 'absolute', left: 0, right: 0, top: -(LIST_GAP + MARK_PX) / 2, height: MARK_PX, borderRadius: MARK_PX / 2, pointerEvents: 'none' },
  markFlow: { position: 'absolute', top: 0, bottom: 0, left: -(LIST_GAP + MARK_PX) / 2, width: MARK_PX, borderRadius: MARK_PX / 2, pointerEvents: 'none' },
});
