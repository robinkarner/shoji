// The small scene of a kind's card (r13-u10, U10 requirement 2; Robin N061 V355 „mit kleiner schönen animation“): rows of
// compartments as in the board (U9: a name across a quiet row) and one card of the column's colour that shows what the kind does –
// „Projekt“ walks it by its arrow from „Plan“ to „Done“ and checks it, „Wochentage“ drops it into Wednesday of this week („Mi 28.“),
// „Eigene“ lifts it from the free area into a compartment of its own, „Heute“ (r13-g23) lifts it into „Heute · Mo“, the day turns to
// „Di“ and the card stays with „seit Mo“ (names and the card's day cross-fade). The keyframes live in the core (`KIND_SCENES`, kindLoops.ts);
// here every moving part reads ONE clock (a single SharedValue of the kind cards, 0…1 every KIND_LOOP_MS) in its own animated
// style – transform and opacity only, no React render per frame (the closures hold the clock and constant tables, nothing else).
// `still` (the system asks for reduced motion) draws the moment `KIND_LOOP_STILL` and never moves. Decorative: hidden from
// assistive technology (the card's name and hint say the same), never a target (the press goes to the card around it).

import { ArrowDown, Check } from 'lucide-react-native';
import { Fragment, memo, useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { WEEKDAYS_SHORT } from '@/core/domain/isoWeek';
import { daySlot, type SlotModeView, slotFrameLabel } from '@/core/domain/slots';
import type { CategoryColorKey, IsoWeek } from '@/core/domain/types';
import { KIND_LOOP_STILL, KIND_SCENE, KIND_SCENES, keyAt, sceneCardW, sceneRowHeight, sceneRowTop } from '@/core/layout/kindLoops';
import { useRenderProbe } from '@/dev/renderProbe';
import { AnimatedText, Text } from '@/ui/common/AppText';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** The ring of the card (a small copy of the card's checkbox). */
const RING = 11;
const GLYPH = 7;
/** Hidden from assistive technology on every platform. */
const HIDDEN = {
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants' as const,
  ...(Platform.OS === 'web' ? ({ 'aria-hidden': true } as object) : {}),
};

function webReducedMotion(): boolean {
  const w = globalThis as unknown as { matchMedia?: (q: string) => { matches: boolean } };
  return !!w.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The system's „Bewegung reduzieren“, live: web – the media query at once and on change (so a page that loaded with motion
 * respects a later switch); natively – AccessibilityInfo, still until it has answered (never a moving frame before it is known).
 */
export function useReducedMotionLive(): boolean {
  const [reduced, setReduced] = useState(() => (Platform.OS === 'web' ? webReducedMotion() : true));
  useEffect(() => {
    if (Platform.OS === 'web') {
      const w = globalThis as unknown as { matchMedia?: (q: string) => MediaQueryList };
      const mq = w.matchMedia?.('(prefers-reduced-motion: reduce)');
      if (!mq?.addEventListener) return;
      const on = () => setReduced(mq.matches);
      mq.addEventListener('change', on);
      return () => mq.removeEventListener('change', on);
    }
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (on) => {
        if (live) setReduced(on);
      },
      () => {},
    );
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => setReduced(on));
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

export interface KindLoopProps {
  kind: SlotModeView;
  /** The kind cards' clock 0…1 (one for all scenes). */
  clock: SharedValue<number>;
  /** Reduced motion: the still image. */
  still: boolean;
  theme: Theme;
  /** The column's colour (the card in the scene is one of its own). */
  colorKey: CategoryColorKey;
  /** The current week (Wochentage: the days with their dates); without one the days' short names. */
  week?: IsoWeek;
}

/** Web marks for tests: the scene with its kind and whether it stands still, its card, its rows. */
function mark(data: Record<string, string>): object {
  return Platform.OS === 'web' ? { dataSet: data } : {};
}

function KindLoopImpl({ kind, clock, still, theme, colorKey, week }: KindLoopProps) {
  useRenderProbe('KindLoop');
  const scene = KIND_SCENES[kind];
  const tr = scene.tracks;
  const fixed = KIND_LOOP_STILL[kind];
  const cardStyle = useAnimatedStyle(() => {
    const t = still ? fixed : clock.value;
    return {
      opacity: keyAt(t, tr.opacity),
      transform: [{ translateX: keyAt(t, tr.x) }, { translateY: keyAt(t, tr.y) }, { scale: keyAt(t, tr.scale) }],
    };
  });
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ scale: keyAt(still ? fixed : clock.value, tr.press) }] }));
  const arrowStyle = useAnimatedStyle(() => ({ opacity: keyAt(still ? fixed : clock.value, tr.arrow) }));
  const doneStyle = useAnimatedStyle(() => ({ opacity: keyAt(still ? fixed : clock.value, tr.done) }));
  const targetStyle = useAnimatedStyle(() => ({ opacity: keyAt(still ? fixed : clock.value, tr.target) }));
  // r13-g23: the day turns – the first names fade out as the next fade in; the card's day shows (meta), then turns („seit Mo“)
  const firstStyle = useAnimatedStyle(() => ({ opacity: 1 - keyAt(still ? fixed : clock.value, tr.swap) }));
  const nextStyle = useAnimatedStyle(() => ({ opacity: keyAt(still ? fixed : clock.value, tr.swap) }));
  const dayStyle = useAnimatedStyle(() => {
    const t = still ? fixed : clock.value;
    return { opacity: keyAt(t, tr.meta) * (1 - keyAt(t, tr.swap)) };
  });
  const S = KIND_SCENE;
  const rowStyle = (i: number) => ({ left: S.pad, top: sceneRowTop(i), width: S.width - 2 * S.pad, height: sceneRowHeight(scene.rows[i]?.span) });
  const label = (i: number): string => {
    const row = scene.rows[i];
    if (row.weekday === undefined) return row.label;
    return week ? slotFrameLabel(daySlot('', row.weekday), 'weekdays', week) : WEEKDAYS_SHORT[row.weekday - 1];
  };
  const labelStyle = (i: number) => [styles.label, { top: sceneRowTop(i) + (S.rowH - LINE.eyebrow) / 2, left: S.labelLeft, fontFamily: FONT.ui, color: theme.c.muted }];
  const days = scene.cardDays;
  return (
    <View {...HIDDEN} {...mark({ kindloop: kind, kindloopstill: still ? '1' : '0' })} style={[styles.scene, { width: S.width, height: S.height, backgroundColor: theme.c.lane, borderColor: theme.c.border }]}>
      {scene.rows.map((row, i) => (row.free ? null : <View key={`f${i}`} {...mark({ kindlooprow: String(i) })} style={[styles.row, rowStyle(i), { backgroundColor: theme.c.slotFill }]} />))}
      {/* the target's accent edge, as the board marks a drop target; under the names, over the fill */}
      <Animated.View style={[styles.row, styles.target, rowStyle(scene.target), { borderColor: theme.c.accent }, targetStyle]} />
      {scene.rows.map((row, i) =>
        row.free ? null : row.next === undefined ? (
          <Text key={`l${i}`} numberOfLines={1} style={labelStyle(i)}>
            {label(i)}
          </Text>
        ) : (
          // r13-g23: a name that turns – two names in one place, cross-fading
          <Fragment key={`l${i}`}>
            <AnimatedText numberOfLines={1} style={[labelStyle(i), firstStyle]}>
              {label(i)}
            </AnimatedText>
            <AnimatedText numberOfLines={1} style={[labelStyle(i), nextStyle]}>
              {row.next}
            </AnimatedText>
          </Fragment>
        ),
      )}
      <Animated.View {...mark({ kindloopcard: kind })} style={[styles.card, { width: sceneCardW(scene), height: S.cardH, backgroundColor: theme.catSoft(colorKey), borderLeftColor: theme.cat(colorKey), boxShadow: theme.c.shadow1 }, cardStyle]}>
        <View style={[styles.line, { backgroundColor: theme.c.muted }]} />
        {days ? (
          <>
            <AnimatedText numberOfLines={1} style={[styles.day, { fontFamily: FONT.ui, color: theme.c.muted }, dayStyle]}>
              {days[0]}
            </AnimatedText>
            <AnimatedText numberOfLines={1} style={[styles.day, { fontFamily: FONT.ui, color: theme.c.muted }, nextStyle]}>
              {days[1]}
            </AnimatedText>
          </>
        ) : null}
        <Animated.View style={[styles.ring, { borderColor: theme.c.muted }, ringStyle]}>
          <Animated.View style={[styles.layer, arrowStyle]}>
            <ArrowDown size={GLYPH} color={theme.c.muted} strokeWidth={3} />
          </Animated.View>
          <Animated.View style={[styles.layer, styles.fill, { backgroundColor: theme.c.good }, doneStyle]}>
            <Check size={GLYPH} color={theme.c.goodContrast} strokeWidth={3.5} />
          </Animated.View>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

export const KindLoop = memo(KindLoopImpl);

const styles = StyleSheet.create({
  // pointerEvents as a style (RN-Web deprecation, Plan §6.7 Nr. 9): the press belongs to the kind card around the scene
  // r14-fm1 (DURCHSICHT §3 Widerspruch 7): the scene in a choice of 4 is 4, and so is the small compartment in it – inner never
  // rounder than outer; the small card in it stays a card at half size
  scene: { borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.control, overflow: 'hidden', pointerEvents: 'none', flexShrink: 0 },
  row: { position: 'absolute', borderRadius: RADIUS.control },
  target: { borderWidth: 1.5 },
  label: { position: 'absolute', fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  card: { position: 'absolute', left: 0, top: 0, borderRadius: 4, borderLeftWidth: 3, justifyContent: 'center' },
  line: { position: 'absolute', left: 6, top: 6.5, width: 34, height: 3, borderRadius: 1.5, opacity: 0.55 },
  // r13-g23: the card's day („Mo“, „seit Mo“) right of its title line, in the card's meta place
  day: { position: 'absolute', left: 46, top: (KIND_SCENE.cardH - 12) / 2, fontSize: 10, lineHeight: 12 },
  ring: { position: 'absolute', right: 3, top: (KIND_SCENE.cardH - RING) / 2, width: RING, height: RING, borderRadius: RING / 2, borderWidth: 1.5 },
  layer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  fill: { borderRadius: RING / 2, margin: -1.5 },
});
