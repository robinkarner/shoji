// The content of a column's head glides into place instead of jumping (r13-kb1, KB1-E2, P12-B4 rest, Robin V024 „oft ruckig“):
// at the touch the first 16 px of a head belong to the „+“ field in the edit mode, so the name stands 16 px further right there
// than outside it. When the name's start changes (the mode begins or ends), the row – colour square or dot, name or name field,
// X – starts where the name stood and glides to its place with BM-09 (260 ms, cubic-bezier(0.2, 0, 0, 1)); what follows it (the
// count) fades in while the row glides back from the right, so the name never lies over it. Web Animations on the row's own
// node, started in the layout effect of the commit that moves it (the first painted frame shows the old place): transform and
// opacity only, the browser computes the frames – no render per frame. Off with „reduce motion“ (WEB_TRANSITION_MS 0). The
// layout itself is final at once: the spans of dot, field and X (onLayout) and the press points ignore the transform.
// Nachbesserung (R13-KB1-B1): while the board scrolls sideways the head re-keys its content when the mode switches (the touch
// action of its GestureDetector), so this component mounts anew in that commit. The name's last start and the running glide live
// in the head (`memoRef`, it stays mounted), not here – else the new mount began at the new place and the name jumped as before.
// Native: ColumnNameGlide.tsx (Reanimated).

import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';

import { GLIDE_CURVE } from '@/core/layout/boardScroll';
import { nameGlideFrom, nameGlideStartAt } from '@/core/layout/columnEditor';
import { WEB_TRANSITION_MS } from '@/ui/theme/webTransition';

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

const EASING = `cubic-bezier(${GLIDE_CURVE.join(', ')})`;

export function ColumnNameGlide({ start, touch, memoRef, style, children, trailing }: ColumnNameGlideProps) {
  const row = useRef<View>(null);
  const tail = useRef<View>(null);
  useLayoutEffect(() => {
    const m = memoRef.current;
    const before = m.start;
    m.start = start;
    if (nameGlideFrom(touch, before, start) === 0) return;
    // a glide still running goes on from where the row stands (a quick second switch), also on a new node
    const g = m.glide;
    const at = nameGlideStartAt(touch, before, start, g ? { from: g.from, elapsedMs: g.elapsedMs(), durationMs: WEB_TRANSITION_MS } : null);
    g?.stop();
    m.glide = null;
    const el = row.current as unknown as HTMLElement | null;
    if (WEB_TRANSITION_MS === 0 || Math.abs(at) < 0.5 || !el || typeof el.animate !== 'function') return;
    const timing = { duration: WEB_TRANSITION_MS, easing: EASING };
    const slide = el.animate([{ transform: `translateX(${at}px)` }, { transform: 'translateX(0px)' }], timing);
    const after = tail.current as unknown as HTMLElement | null;
    const fade = at > 0 && after && typeof after.animate === 'function' ? after.animate([{ opacity: 0 }, { opacity: 1 }], timing) : null;
    m.glide = {
      from: at,
      // a cancelled glide has no time: it counts as ended
      elapsedMs: () => (slide.currentTime === null ? WEB_TRANSITION_MS : Number(slide.currentTime)),
      stop: () => {
        slide.cancel();
        fade?.cancel();
      },
    };
  }, [start, touch, memoRef]);
  return (
    <>
      <View ref={row} style={style}>
        {children}
      </View>
      {trailing ? <View ref={tail}>{trailing}</View> : null}
    </>
  );
}
