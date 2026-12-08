// Wochen-Kanten (Plan §6.3): beim Lift 44 px / 100 %; Füllung läuft in 350 ms von unten nach oben.
// Vorschau (R21): je Element der Nachbarwoche ein 2 × 10-px-Strich in Spaltenfarbe, untereinander, max. 12.
// Optik (Design-Runde 2 §6): Papier (surface2) mit tragender 1-px-Kante borderStrong, Label mono 12 ink2.
// r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E38; Robin N215-7 „… dass das permanent hier angezeigt wird … ist beim Scrollen
// ständig im Weg“, N273 „diese hässliche vertikale Linie KW 97, und KW 49 auf der rechten Seite“): at rest no strip – before, 20 px
// of it stood at 30 % over each edge of the page. It slides in over the page's edge once the lifted element is dragged
// (core/physics/liftRelease liftShowsWeekStrips: beyond HOLD_SLOP from the lift point, or an edge counting – a hold let go without a
// move opens the menu without strips) and out again at the drop or the cancel: the edge spring (SPRINGS.edge, ζ 1, 95 % of the way
// in ≈ 160 ms), its place from core/layout/mobileGeometry weekStripPlace. It lies over the edge, never beside the elements: nothing
// on the page moves. The form while dragging as before (KW upright, preview strokes, the fill of the dwell).
// Je Frame nur transform und opacity (Plan §4.2). Das Label wechselt auf der Akzent-Füllung nach accentContrast (Text ≥ 4,5:1).
// Nur der eigene Drag des Handy-Boards hebt und füllt die Kanten (`owner`): Kanten-Werte und Phase im Drag-Kontext teilt
// es mit dem Kalender (Rand-Blättern), der im Stack darüber liegen kann. Die Mapper lesen einzelne SharedValues, nie das
// ganze Drag-Objekt (sonst liefen sie bei jedem Drag-Wert an, also in jedem Frame). The strips are decoration of the drag: hidden
// from assistive technology (the week changes through the head), and memo – a render of the board (the lift) does not reach them.

import { memo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import type { CategoryColorKey } from '@/core/domain/types';
import { weekStripPlace } from '@/core/layout/mobileGeometry';
import { EDGE } from '@/core/physics/edgePaging';
import { liftShowsWeekStrips } from '@/core/physics/liftRelease';
import { SPRINGS } from '@/core/physics/springs';
import { useRenderProbe } from '@/dev/renderProbe';
import { AnimatedText } from '@/ui/common/AppText';
import { isDragActive, useDragShared } from '@/ui/drag/DragContext';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export const EDGE_PREVIEW_MAX = 12;

/** r14-hw: the strip reaches full opacity halfway in – it fades in while it slides, without a washed-out half. */
const FADE_IN_SHARE = 0.5;

/** Hidden from assistive technology: the strips only accompany a drag (web: aria-hidden; natively the RN equivalents). */
const A11Y_HIDDEN = (Platform.OS === 'web' ? { 'aria-hidden': true } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const }) as object;

/** Web: marks the strip for tests and the picture sheet (`data-weekstrip="left|right"`). */
function webMark(side: 'left' | 'right'): object {
  return Platform.OS === 'web' ? { dataSet: { weekstrip: side } } : {};
}

export interface WeekEdgeProps {
  side: 'left' | 'right';
  label: string;
  theme: Theme;
  preview?: CategoryColorKey[];
  /** 1 = der laufende Drag gehört dem Handy-Board (MobileDragController.owner). */
  owner: SharedValue<number>;
}

function WeekEdgeImpl({ side, label, theme, preview = [], owner }: WeekEdgeProps) {
  useRenderProbe('WeekEdge');
  const { phase, edgeSide, edgeProgress, liftTravel } = useDragShared();
  const sideValue = side === 'left' ? -1 : 1;
  // 0 = beyond the edge (rest, a hold that has not moved), 1 = slid in (the element is dragged)
  const shown = useSharedValue(0);
  useAnimatedReaction(
    () => owner.value === 1 && isDragActive(phase.value) && liftShowsWeekStrips(liftTravel.value, edgeSide.value),
    (on, prev) => {
      if (on !== (prev ?? false)) shown.value = withSpring(on ? 1 : 0, { ...SPRINGS.edge, velocity: 0 });
    },
  );
  const wrap = useAnimatedStyle(() => {
    const s = shown.value;
    return { opacity: Math.min(1, Math.max(0, s / FADE_IN_SHARE)), transform: [{ translateX: weekStripPlace(sideValue, s, EDGE.activeWidth).shift }] };
  });
  const fill = useAnimatedStyle(() => {
    const p = owner.value === 1 && edgeSide.value === sideValue ? edgeProgress.value : 0;
    return { transform: [{ scaleY: p }] };
  });
  const ink = theme.c.ink2;
  const onAccent = theme.c.accentContrast;
  const labelColor = useAnimatedStyle(() => ({ color: owner.value === 1 && edgeSide.value === sideValue && edgeProgress.value > 0.5 ? onAccent : ink }));
  const strokes = preview.slice(0, EDGE_PREVIEW_MAX);
  return (
    <Animated.View {...A11Y_HIDDEN} {...webMark(side)} testID={`weekstrip-${side}`} style={[styles.edge, side === 'left' ? styles.left : styles.right, wrap]}>
      <View style={[StyleSheet.absoluteFill, side === 'left' ? styles.borderLeftEdge : styles.borderRightEdge, { backgroundColor: theme.c.surface2, borderColor: theme.c.borderStrong }]} />
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.c.accentFill, transformOrigin: 'bottom' }, fill]} />
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        {strokes.length > 0 ? (
          <View style={styles.preview}>
            {strokes.map((key, i) => (
              <View key={`${key}-${i}`} style={[styles.stroke, { backgroundColor: theme.cat(key) }]} />
            ))}
          </View>
        ) : null}
        <AnimatedText style={[styles.label, { fontFamily: FONT.mono, transform: [{ rotate: side === 'left' ? '-90deg' : '90deg' }] }, labelColor]}>{label}</AnimatedText>
      </View>
    </Animated.View>
  );
}

export const WeekEdge = memo(WeekEdgeImpl);

const styles = StyleSheet.create({
  // pointerEvents als Style (RNW-Deprecation, Plan §6.7 Nr. 9)
  edge: { position: 'absolute', top: 0, bottom: 0, width: EDGE.activeWidth, overflow: 'hidden', pointerEvents: 'none' },
  left: { left: 0 },
  right: { right: 0 },
  borderLeftEdge: { borderRightWidth: 1 },
  borderRightEdge: { borderLeftWidth: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  preview: { position: 'absolute', top: 16, left: 0, right: 0, alignItems: 'center', gap: 2 },
  stroke: { width: 10, height: 2, borderRadius: 1 },
  label: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, width: 60, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
