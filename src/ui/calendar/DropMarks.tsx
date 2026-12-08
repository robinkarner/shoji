// The drop marks of a calendar day column (moved out of DayColumn.tsx with r13-kd3, Auftrag runde13-los-m „Kalender-Dateien“:
// DayColumn does not grow): the hour grid's time window (SnapGhost), the target section's outline and the landing place below its
// blocks (TargetMarks) or over them (DockOver), the target day's wash (HoverWash). Each reads single SharedValues of the drag
// controller (Regel 3), written on a target change only – never a React render while dragging, never a pointer.

import { Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { CAL_NONE, CAL_RANGE, CAL_TIME } from '@/core/physics/calendarHit';
import { useMountProbe } from '@/dev/renderProbe';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import type { CalendarDragController } from './useCalendarDrag';

/** Fill of the hour grid's time window: the accent this thin (as the document ring's wash) – a block below stays legible. */
const SNAP_WASH = 0.12;

/**
 * Hour grid: the time window of the drop (start and duration). r12fs/fs3 Anf. 4 (FS-E8, G5/G6): translucent – a fill of `accent`
 * at 12 % as a layer of its own, the dashed accent edge on top; a block it overlaps stays legible (before: opaque accentSoft over
 * it). Web mark for tests: data-calsnap.
 */
export function SnapGhost({ dayIndex, drag, theme }: { dayIndex: number; drag: CalendarDragController; theme: Theme }) {
  useMountProbe('SnapGhost');
  // nur SharedValues ins Worklet nehmen (das Controller-Objekt ist nicht kopierbar)
  const { snapKind, snapDay, snapTop, snapHeight } = drag;
  // Lage als transform; die Höhe ändert sich nur beim Zielwechsel (Dauer), nie je Frame
  const style = useAnimatedStyle(() => ({
    opacity: snapKind.value === CAL_TIME && snapDay.value === dayIndex ? 1 : 0,
    height: Math.max(16, snapHeight.value),
    transform: [{ translateY: snapTop.value }],
  }));
  return (
    <Animated.View aria-hidden {...(Platform.OS === 'web' ? { dataSet: { calsnap: String(dayIndex) } } : null)} style={[styles.snap, { left: 2, right: 2, borderColor: theme.c.accent }, style]}>
      <View style={[styles.snapFill, { backgroundColor: theme.c.accent }]} />
    </Animated.View>
  );
}

/** The section's outline lies 1 px inside the day column and the section: clear of the blocks (x ≥ 4, y ≥ 6 in the section). */
const SECTION_MARK_INSET = 1;

/**
 * Time ranges (r12fs/fs3 Anf. 2, Robin N056 point 9, FS-E8, G5/G6): the target section only as an outline (1 px accent, no fill)
 * and the landing place – a dashed place of one compact block below the section's last block, where the item will stand after the
 * drop (rangeDockRect). Both lie below the blocks and the „+ n weitere“ line (drawn before them), cover nothing and take no
 * pointer; position and size come from SharedValues written on a target change only (applyTarget), never per frame and never by
 * a React render. Mounted for the columns of the visible page only. Web marks for tests: data-calsection, data-caldock.
 */
export function TargetMarks({ dayIndex, drag, theme }: { dayIndex: number; drag: CalendarDragController; theme: Theme }) {
  useMountProbe('TargetMarks');
  // single SharedValues into the worklets (Regel 3), never the controller object
  const { snapKind, snapDay, snapTop, snapHeight, dockShown, dockTop, dockLeft, dockWidth, dockHeight, dockOver } = drag;
  const outline = useAnimatedStyle(() => ({
    opacity: snapKind.value === CAL_RANGE && snapDay.value === dayIndex ? 1 : 0,
    height: Math.max(16, snapHeight.value - 2 * SECTION_MARK_INSET),
    transform: [{ translateY: snapTop.value + SECTION_MARK_INSET }],
  }));
  // a place over blocks is drawn above them (DockOver), this one only on free room
  const dock = useAnimatedStyle(() => ({
    opacity: snapKind.value === CAL_RANGE && snapDay.value === dayIndex && dockShown.value === 1 && dockOver.value === 0 ? 1 : 0,
    left: dockLeft.value,
    width: dockWidth.value,
    height: dockHeight.value,
    transform: [{ translateY: dockTop.value }],
  }));
  const web = Platform.OS === 'web';
  return (
    <>
      <Animated.View
        aria-hidden
        {...(web ? { dataSet: { calsection: String(dayIndex) } } : null)}
        style={[styles.sectionMark, { left: SECTION_MARK_INSET, right: SECTION_MARK_INSET, borderColor: theme.c.accent }, outline]}
      />
      <Animated.View aria-hidden {...(web ? { dataSet: { caldock: String(dayIndex) } } : null)} style={[styles.snap, { borderColor: theme.c.accent, backgroundColor: theme.c.accentWash }, dock]} />
    </>
  );
}

/**
 * r13-kd2 (CAL-02 reading C, KV-10): a landing place over blocks – at the bottom of a full section (one block high over its last
 * row and „+ n weitere“), or where a clock time puts the item among the timed ones above. Drawn ABOVE the blocks like the hour
 * grid's time window (SnapGhost): a dashed accent edge and a fill of the accent at 12 %, so every block and the line below stay
 * legible and take their presses (no pointer); nothing moves, the sections keep their size. Written on a target change only.
 * Web mark for tests: data-caldock (the place shown is the one with opacity), data-caldockover.
 */
export function DockOver({ dayIndex, drag, theme }: { dayIndex: number; drag: CalendarDragController; theme: Theme }) {
  useMountProbe('DockOver');
  const { snapKind, snapDay, dockShown, dockTop, dockLeft, dockWidth, dockHeight, dockOver } = drag;
  const style = useAnimatedStyle(() => ({
    opacity: snapKind.value === CAL_RANGE && snapDay.value === dayIndex && dockShown.value === 1 && dockOver.value === 1 ? 1 : 0,
    left: dockLeft.value,
    width: dockWidth.value,
    height: dockHeight.value,
    transform: [{ translateY: dockTop.value }],
  }));
  return (
    <Animated.View aria-hidden {...(Platform.OS === 'web' ? { dataSet: { caldock: String(dayIndex), caldockover: '1' } } : null)} style={[styles.snap, styles.over, { borderColor: theme.c.accent }, style]}>
      <View style={[styles.snapFill, { backgroundColor: theme.c.accent }]} />
    </Animated.View>
  );
}

/** Zieltag: leiser Akzent-Wash über die ganze Spalte (wie die Zielzelle im Board); die Form trägt das Rasterziel. */
export function HoverWash({ dayIndex, drag, theme }: { dayIndex: number; drag: CalendarDragController; theme: Theme }) {
  useMountProbe('HoverWash');
  const { snapKind, snapDay } = drag;
  const style = useAnimatedStyle(() => ({ opacity: snapDay.value === dayIndex && snapKind.value !== CAL_NONE ? 0.45 : 0 }));
  return <Animated.View style={[styles.wash, { backgroundColor: theme.c.accentWash }, style]} />;
}

const styles = StyleSheet.create({
  wash: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' },
  snap: { position: 'absolute', top: 0, borderWidth: 1.5, borderStyle: 'dashed', borderRadius: RADIUS.block, pointerEvents: 'none' },
  // R13-KD6B-B4: above a section open over the bands (DayColumn sectionOpen, zIndex 5) – a place in its card is drawn on it
  over: { zIndex: 6 },
  // the hour grid's time window (r12fs/fs3 Anf. 4): its translucent fill inside the dashed edge
  snapFill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderRadius: RADIUS.block - 1.5, opacity: SNAP_WASH },
  // target section in the band mode (r12fs/fs3): outline only, no fill (G5: a target section is a solid outline)
  sectionMark: { position: 'absolute', top: 0, borderWidth: 1, borderRadius: RADIUS.block, pointerEvents: 'none' },
});
