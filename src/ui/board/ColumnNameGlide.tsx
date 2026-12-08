// Native variant of ColumnNameGlide.web.tsx (r13-kb1, KB1-E2, P12-B4 rest, Robin V024 „oft ruckig“): the content of a column's
// head – colour square or dot, name or name field, X – glides into place when the name's start changes (the edit mode begins or
// ends at the touch) instead of jumping 16 px; what follows it (the count) fades in with the same curve while the content glides
// back. Reanimated on the UI thread, transform and opacity only, no render per frame; the system's „reduce motion“ ends it at
// once (withTiming's default ReduceMotion.System). Nachbesserung (R13-KB1-B1): the head re-keys its content when the mode
// switches on a sideways board, so the name's last start and the running glide live in the head (`memoRef`), not here.

import { type ReactNode, type RefObject, useLayoutEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { GLIDE_CURVE, GLIDE_MS } from '@/core/layout/boardScroll';
import { nameGlideFrom, nameGlideStartAt } from '@/core/layout/columnEditor';

/** What a head keeps across a remount of its content (R13-KB1-B1): the name's last start and the glide that may still run. */
export interface NameGlideMemo {
  start: number;
  glide: { from: number; elapsedMs: () => number; stop: () => void } | null;
}

export interface ColumnNameGlideProps {
  /** Where the name text begins now, px from the head's inner left edge (HEAD_NAME_START, editNameStart). */
  start: number;
  touch: boolean;
  /** Owned by the head (useRef, created with the first start): survives a remount of this component. */
  memoRef: RefObject<NameGlideMemo>;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
  /** Shown after the gliding row (the count); fades in while the row glides back from the right. */
  trailing?: ReactNode;
}

const EASING = Easing.bezier(GLIDE_CURVE[0], GLIDE_CURVE[1], GLIDE_CURVE[2], GLIDE_CURVE[3]);

export function ColumnNameGlide({ start, touch, memoRef, style, children, trailing }: ColumnNameGlideProps) {
  const shift = useSharedValue(0);
  // the offset the current glide started from (its sign tells the direction; 0 = none)
  const from = useSharedValue(0);
  useLayoutEffect(() => {
    const m = memoRef.current;
    const before = m.start;
    m.start = start;
    if (nameGlideFrom(touch, before, start) === 0) return;
    // a glide still running goes on from where the content stands, also after a remount
    const g = m.glide;
    const at = nameGlideStartAt(touch, before, start, g ? { from: g.from, elapsedMs: g.elapsedMs(), durationMs: GLIDE_MS } : null);
    g?.stop();
    const t0 = performance.now();
    from.value = at;
    shift.value = at;
    shift.value = withTiming(0, { duration: GLIDE_MS, easing: EASING });
    m.glide = { from: at, elapsedMs: () => performance.now() - t0, stop: () => cancelAnimation(shift) };
  }, [start, touch, memoRef, shift, from]);
  const glide = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }] }));
  const fade = useAnimatedStyle(() => ({ opacity: from.value > 0 ? 1 - shift.value / from.value : 1 }));
  return (
    <>
      <Animated.View style={[style, glide]}>{children}</Animated.View>
      {trailing ? <Animated.View style={fade}>{trailing}</Animated.View> : null}
    </>
  );
}
