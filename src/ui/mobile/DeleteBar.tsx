// Delete bar of the phone board (r12s/p05, Robin N038 point 2: „nach + Element verwandelt sich zu löschen, dann lösch animation
// wenn du es reinziehst“). On the phone the „+ Element“ is the floating „+“ button (MobileBoard): while a card is lifted it fades
// out and this bar fades in at its height – bin and „Löschen“ in `bad`, dashed edge as the board's delete zones, on an opaque
// surface because it floats over the page. It spans the width between the two week edges that rise at the screen's sides
// during a drag (left and right turn the week, the bottom deletes) and never takes a pointer: it is only a drop target, hit in
// useMobileDrag (fixedZoneHit) against the rectangle measured at the lift. Nothing moves it during a drag.
// Driven by single SharedValues (owner of the phone drag, deleteCell, deleteHover): no render per frame – the mappers run on
// lift, release and when the bar is entered or left; in the web the browser fades (CSS transition, as the board's zones).
// Under the finger it fills with `bad` and shows a solid edge, bin and „Löschen“ in `badContrast` – the same hover as the board's
// delete zones (P05-B6; badSoft was hardly visible).
// r14-kl (Robin N224 question 7, E3): the calendar shows the same bar while a block or a tray chip is lifted – in its day body,
// between the two day edges that page (`left`, `right`), at the height of the floating „+“; its controller is useCalendarDrag.

import { Trash2 } from 'lucide-react-native';
import { memo } from 'react';
import { Platform, StyleSheet } from 'react-native';
import Animated, { type AnimatedRef, type SharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { DELETE_ZONE_FADE_MS } from '@/core/layout/cellColumns';
import { EDGE } from '@/core/physics/edgePaging';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { useDragShared } from '@/ui/drag/DragContext';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';
import { webTransition } from '@/ui/theme/webTransition';

const WEB = Platform.OS === 'web';
/** Gap between the bar and a raised week edge (r14-kl: and the calendar's day edges). */
export const EDGE_GUTTER = 8;
/** Left and right inset of the bar: clear of the week edges (44 px each side while a card is lifted). */
export const DELETE_BAR_INSET = EDGE.activeWidth + EDGE_GUTTER;
const FADE = webTransition('opacity, background-color', DELETE_ZONE_FADE_MS);
const HOVER_FADE = webTransition('opacity', DELETE_ZONE_FADE_MS);
/** Decoration only: hidden from assistive tech (the deletion is announced by the toast, role=alert). */
const A11Y = (WEB ? { 'aria-hidden': true } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' }) as object;
/** Web mark for the tests and the measurement (as the board's `data-deletezone`). */
const MARK = (WEB ? { dataSet: { deletebar: '1' } } : {}) as object;

export interface DeleteBarProps {
  theme: Theme;
  /** 1 = the running drag belongs to the bar's view (the phone board's or the calendar's controller, `owner`). */
  owner: SharedValue<number>;
  /** Measured by the phone controller at the lift (screen rectangle of the drop target). */
  barRef: AnimatedRef<Animated.View>;
  /** Distance from the bottom: the floating button's (core/layout/fabCorner fabBottom, r14-gf7). */
  bottom: number;
  /** Height: the floating button's. */
  height: number;
  /** r14-kl: distance from the parent's left and right edge – the calendar's day edges; default clear of the phone's week edges. */
  left?: number;
  right?: number;
  /**
   * Nachbesserung r14-ka2 (R14-KA2-G6): 1 = something lies over the bar's place (the calendar's open drawer while a chip lifted in
   * it still sorts there) – the bar waits and shows once it is 0 (the drawer glided away). Absent: never hidden.
   */
  covered?: SharedValue<number>;
}

function DeleteBarImpl({ theme, owner, barRef, bottom, height, left = DELETE_BAR_INSET, right = DELETE_BAR_INSET, covered }: DeleteBarProps) {
  useRenderProbe('DeleteBar');
  // single SharedValues from the drag context – never the whole object in a worklet (rule 3)
  const { deleteCell, deleteHover } = useDragShared();
  // colours as strings into the worklet, not the theme object
  const rest = theme.c.surface;
  const fill = theme.c.bad;
  const style = useAnimatedStyle(() => {
    const target = owner.value === 1 && deleteCell.value >= 0 && (covered === undefined || covered.value === 0) ? 1 : 0;
    return {
      opacity: WEB ? target : withTiming(target, { duration: DELETE_ZONE_FADE_MS }),
      backgroundColor: owner.value === 1 && deleteHover.value >= 0 ? fill : rest,
    };
  });
  const hoverStyle = useAnimatedStyle(() => ({ opacity: owner.value === 1 && deleteHover.value >= 0 ? 1 : 0 }));
  return (
    <>
    <Animated.View
      ref={barRef}
      collapsable={false}
      style={[styles.bar, { bottom, height, left, right, borderColor: theme.c.bad, boxShadow: theme.c.shadow2 }, FADE, style]}
      {...A11Y}
      {...MARK}
    >
      <Trash2 size={18} color={theme.c.bad} strokeWidth={2.2} />
      <Text style={[styles.label, { fontFamily: FONT.uiMedium, color: theme.c.bad }]}>Löschen</Text>
    </Animated.View>
    {/* the hovered face lies exactly over the bar (a sibling: the bar keeps its own label and edge) */}
    <Animated.View style={[styles.bar, styles.hover, { bottom, height, left, right, borderColor: theme.c.bad, backgroundColor: theme.c.bad }, HOVER_FADE, hoverStyle]} {...A11Y}>
      <Trash2 size={18} color={theme.c.badContrast} strokeWidth={2.2} />
      <Text style={[styles.label, { fontFamily: FONT.uiMedium, color: theme.c.badContrast }]}>Löschen</Text>
    </Animated.View>
    </>
  );
}

/** Memoised: its props are stable – the phone board renders on lift, release and deletion, the bar need not. */
export const DeleteBar = memo(DeleteBarImpl);

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    // r14-fm1: a delete zone (a surface, 6) – no longer tied to the „+“ whose place it takes (RADIUS.fab)
    borderRadius: RADIUS.surface,
    pointerEvents: 'none',
  },
  // the hovered face over the bar (P05-B6): the same box, a solid edge
  hover: { borderStyle: 'solid' },
  label: { fontSize: TYPE.control, lineHeight: LINE.control },
});
