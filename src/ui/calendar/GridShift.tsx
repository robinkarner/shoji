// The grid steps aside for the details over the calendar (r14-ka2, Auftrag runde14-1.0.2-teil-b Paket KA2 requirement 6, E16;
// Attrappe A `kalender-A-Z2-820x1180`, `-780x820`): from 768 to 1327 px the details stand over the calendar; when the selected
// item's day lies under them, the days move by whole days (core/layout/gridShift) until it stands beside the panel, and a shadow
// at the strip's edge (stickyShadowX, as the board's frozen column) shows that days lie behind it – with the details on the left
// the mirror, the shadow at the right edge. Closing the details takes the shift back. Only transform: the calendar adds `shiftX` to
// its track (pagerStyle), a critically damped spring (SPRINGS.drawer); the shadows fade by opacity.
// Its own component: it reads what the overlay covers (sideCover) and the selection – opening, switching and closing the details
// render this, never the calendar (Fallstrick „WideHead liest den Kontext, nicht Calendar“).

import { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, withSpring } from 'react-native-reanimated';

import type { IsoDate } from '@/core/domain/types';
import { gridShiftDays } from '@/core/layout/gridShift';
import { SPRINGS } from '@/core/physics/springs';
import { useSideCoverLeft, useSideCoverRight } from '@/ui/inspector/sideCover';
import { useAppStore } from '@/ui/state/appStore';
import type { Theme } from '@/ui/theme/useTheme';

/** Width of the transparent box that casts the edge's shadow (more than twice the shadow's spread, as the board's EDGE_STRIP). */
const EDGE_STRIP = 24;

export interface GridShiftProps {
  theme: Theme;
  /** The shown days (the current page). */
  days: readonly IsoDate[];
  columnWidth: number;
  /** Left edge of the first day column in the calendar's coordinates (the bar's width and the strip). */
  gridLeft: number;
  /** The strip's width (the shadow stands at its right edge). */
  axisWidth: number;
  /** The day body's scroll bar on the right (the mirrored shadow stands left of it). */
  barWidth: number;
  /** The calendar's width (the view under the overlay). */
  viewWidth: number;
  /** The track's shift in px (the calendar's pagerStyle adds it). */
  shiftX: SharedValue<number>;
  /** The shift changed (px, negative = left): the calendar publishes its hit geometry anew. */
  onShift: (px: number) => void;
}

export function GridShift({ theme, days, columnWidth, gridLeft, axisWidth, barWidth, viewWidth, shiftX, onShift }: GridShiftProps) {
  const coverRight = useSideCoverRight();
  const coverLeft = useSideCoverLeft();
  const date = useAppStore((s) => (s.selectedItemId ? s.items[s.selectedItemId]?.date : undefined));
  const dayIndex = date ? days.indexOf(date) : -1;
  const shift = gridShiftDays({ dayIndex, dayCount: days.length, columnWidth, gridLeft, viewWidth, coverRight, coverLeft });
  const px = -shift * columnWidth;
  useEffect(() => {
    if (shiftX.value === px) return;
    shiftX.value = withSpring(px, { ...SPRINGS.drawer, velocity: 0 });
    onShift(px);
  }, [px, shiftX, onShift]);
  const leftShade = useAnimatedStyle(() => ({ opacity: shiftX.value < -0.5 ? 1 : 0 }));
  const rightShade = useAnimatedStyle(() => ({ opacity: shiftX.value > 0.5 ? 1 : 0 }));
  // Nachbesserung r14-ka2 (R14-KA2-B5; E16 „ein Schatten an der Kante des Streifens zeigt die verdeckten Tage“): in the dark the
  // shadow alone hardly showed (6/255 over 12 px) – the edge itself turns to the stronger line (borderStrong) while days lie behind
  // it, the shadow falls from it; both by opacity only
  return (
    <View style={styles.layer}>
      <Animated.View style={[styles.shade, { left: axisWidth - EDGE_STRIP, boxShadow: theme.c.stickyShadowX }, leftShade]} />
      <Animated.View style={[styles.edge, { left: axisWidth - 1, backgroundColor: theme.c.borderStrong }, leftShade]} {...EDGE_MARK} />
      <Animated.View style={[styles.shade, { right: barWidth - EDGE_STRIP, boxShadow: theme.c.stickyShadowXEnd }, rightShade]} />
      <Animated.View style={[styles.edge, { right: barWidth, backgroundColor: theme.c.borderStrong }, rightShade]} {...EDGE_MARK} />
    </View>
  );
}

/** Web: `data-shiftedge` on the two edge lines (tests read their opacity). */
const EDGE_MARK = (Platform.OS === 'web' ? { dataSet: { shiftedge: '1' } } : {}) as object;

const styles = StyleSheet.create({
  // over the whole grid area (date bar, all-day row, body), below nothing that takes a press
  layer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none' },
  shade: { position: 'absolute', top: 0, bottom: 0, width: EDGE_STRIP },
  edge: { position: 'absolute', top: 0, bottom: 0, width: 1 },
});
