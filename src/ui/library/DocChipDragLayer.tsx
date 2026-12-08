// The ghost layer of a dragged document chip (r12c/p16b2, Auftrag runde12-los-c Paket 16b Anf. 3; docChipDrag.ts): its own small
// layer at the app's root beside DragLayer, with the chip drag's own phase and values – never DragLayer or DragShared (the board's
// delete zones, gesture locks, CurrentWeekButton and shortcuts hang on those). While a chip is lifted it shows
// - the ghost: the chip's face (the active chip's look: accent edge on accentSoft), lifted (scale 1.03, shadowLift), following
//   the pointer through transforms only; r12fs/fs3 Anf. 5 (FS-E9, Leitung 16b2: ghost and pill covered the target): at the lift
//   it springs from the chip's place to a badge right below the pointer's tip (+16/+16, at most 200 × 28 px), so the target
//   under the pointer stays legible; at the window's lower edge the group folds above the pointer – above the target's ring
//   while the pointer is in the target's upper part, so the badge never lies on its title line (FS3-ZIEHEN-KALENDER-B3) –, at
//   its right edge left of it (springs on the UI thread, no render); return and landing take the badge back (docChipDrag `badge`);
// - the target mark round the card, block or chip under the pointer (TargetRing): a 2-px accent ring 3 px outside it and a soft
//   accent wash over it, clipped to what the surface shows of it (the board's rows right of the frozen KW pane, without the
//   details lying over them, P16B2-B3); it fades with the release (P16B2-B4) – transform and opacity from the values, no render.
//   r12fs/fs3 Anf. 6 (P16B2-B1, W17: ring and the selection's edge looked alike): a round paperclip badge on the ring's top
//   right corner says „hangs on here“ – part of the ring's view, it moves and fades with it;
// - the pill below the ghost (r12fs/fs3; above it before), „An „<Titel>“ anhängen“ or with Alt „Nach „<Titel>“ verschieben“
//   (the calendar ghost's pill: inverse toast tone), the only part that renders while dragging – once per change of the card
//   under the pointer or of Alt.
// Esc cancels (useGestureKeyLock: the topmost Esc layer, the other shortcuts rest while the chip is lifted, as during a card
// drag). The render window of the drag opens in the ghost's mount commit (after the lift: docChipDrag.openDragWindow).
// DocTakeLayer (r12c/p16b2 Anf. 5, docTake.ts) draws the same mark and a pill „Dokumente an „<Titel>“ übernehmen“ for a card
// dragged with Shift onto another – mounted below DragLayer, so the lifted card stays above the mark; the pill stands below the
// lifted card (r12fs/fs3, the same order as the chip's).

import { useEffect, useLayoutEffect } from 'react';
import { type LayoutChangeEvent, Platform, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { FileText, Paperclip, StickyNote } from 'lucide-react-native';
import Animated, { type AnimatedStyle, type DerivedValue, type SharedValue, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { ringClip } from '@/core/layout/geometry';
import { SPRINGS } from '@/core/physics/springs';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { useGestureKeyLock } from '@/ui/common/useKeyboardShortcuts';
import { PHASE_IDLE, useDragShared } from '@/ui/drag/DragContext';
import { docTakeValues, useDocTake } from '@/ui/drag/docTake';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { cancelDocChipDrag, DOC_GHOST_FACE_H, docDragValues, type DocDragSession, noteBoardPhase, openDragWindow, registerBoardPhase, RING_BOARD, useDocChipDrag } from './docChipDrag';

/** The ring stands this far outside the card (px) and is this thick. */
const RING_OUT = 3;
const RING_W = 2;
/** The accent wash over the target: the accent itself, thin – it warms the card without paling its text (accentSoft paled it). */
const WASH = 0.12;
/** Least distance of the pill (and the badge) from the window's edges. */
const PILL_EDGE = 8;
/** r12fs/fs3 Anf. 5 (FS-E9): the badge's top left from the pointer's tip (beside the grabbing hand, not under it), its widest. */
const BADGE_OFF = 16;
const BADGE_MAX_W = 200;
/** Gap between the ghost (or the lifted card) and its pill. */
const PILL_GAP = 6;
/** The pill's height before its first layout: padding 5 + line + 5 and the 1-px border twice. */
const PILL_H_GUESS = 10 + LINE.eyebrow + 2;
/** A fold flips back only with this much room more than it needs (no flicker at the edge). */
const FOLD_HYSTERESIS = 12;
/**
 * FS3-ZIEHEN-KALENDER-B3: the folded badge (28 px, 16 px above the pointer) covers a target's title line (its top ≈ 34 px: ring 3,
 * padding, one line) while the pointer is less than this far below the ring's top; there it stands TARGET_GAP above the ring.
 */
const LIFT_BAND = BADGE_OFF + DOC_GHOST_FACE_H + 34;
const TARGET_GAP = 6;
/** No ring shown (worklet constant). */
const NO_RING = -1e9;
/** r12fs/fs3 Anf. 6 (P16B2-B1): the paperclip badge on the ring's top right corner – circle, symbol, its edge. */
const CLIP_BADGE = 18;
const CLIP_ICON = 11;
const CLIP_EDGE = 1.5;
/** Web marks for tests: the ghost, the ring, the pills, the ring's paperclip badge. */
const GHOST_MARK = (Platform.OS === 'web' ? { dataSet: { docghost: '1' } } : {}) as object;
const RING_MARK = (Platform.OS === 'web' ? { dataSet: { docring: '1' } } : {}) as object;
const PILL_MARK = (Platform.OS === 'web' ? { dataSet: { docpill: '1' } } : {}) as object;
const TAKE_RING_MARK = (Platform.OS === 'web' ? { dataSet: { docring: 'take' } } : {}) as object;
const TAKE_PILL_MARK = (Platform.OS === 'web' ? { dataSet: { docpill: 'take' } } : {}) as object;
const CLIP_BADGE_MARK = (Platform.OS === 'web' ? { dataSet: { docringclip: '1' } } : {}) as object;

/** Estimated pill width before its layout (Inter 12 px ≈ 0.55 em per character plus 2 × 10 px padding). */
function estimatePillWidth(label: string): number {
  return label.length * TYPE.eyebrow * 0.55 + 20;
}

/**
 * The pill below the ghost (r12fs/fs3; folded above it with the ghost at the window's lower edge): renders once per change of the
 * card under the pointer, never per frame. `x` = the ghost's left on screen, `pillH` its measured height, `foldY` the fold.
 */
function DocChipPill({ theme, x, pillH, foldY }: { theme: Theme; x: DerivedValue<number>; pillH: SharedValue<number>; foldY: SharedValue<number> }) {
  useRenderProbe('DocChipPill');
  const target = useDocChipDrag((s) => s.target);
  const slotStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -foldY.value * (DOC_GHOST_FACE_H + 2 * PILL_GAP + pillH.value) }] }));
  return target ? (
    <Animated.View style={[styles.pillSlot, slotStyle]}>
      <PillFace label={target.label} ok={target.ok} theme={theme} x={x} mark={PILL_MARK} height={pillH} />
    </Animated.View>
  ) : null;
}

/**
 * A pill's face, kept inside the window by a transform on the UI thread (the ghost may stand at the right edge); `x` = the left of
 * what it hangs under, `height` (optional) receives its measured height.
 */
function PillFace({ label, ok, theme, x, mark, height }: { label: string; ok: boolean; theme: Theme; x: DerivedValue<number>; mark: object; height?: SharedValue<number> }) {
  const { width: winW } = useWindowDimensions();
  // width estimated from the first frame, onLayout sets the exact one (as DragLayer's TargetPill)
  const pillW = useSharedValue(estimatePillWidth(label));
  useLayoutEffect(() => {
    pillW.set(estimatePillWidth(label));
  }, [label, pillW]);
  const hi = winW - PILL_EDGE;
  const clampStyle = useAnimatedStyle(() => ({ transform: [{ translateX: Math.max(PILL_EDGE - x.value, Math.min(0, hi - x.value - pillW.value)) }] }));
  const onPillLayout = (e: LayoutChangeEvent) => {
    pillW.set(e.nativeEvent.layout.width);
    height?.set(e.nativeEvent.layout.height);
  };
  return (
    <Animated.View style={[styles.pillWrap, clampStyle]}>
      <View
        onLayout={onPillLayout}
        style={[styles.pill, { backgroundColor: ok ? theme.c.toastBg : theme.c.surface, borderColor: ok ? theme.c.toastBg : theme.c.border, boxShadow: theme.c.shadow2 }]}
        accessibilityLiveRegion="polite"
        {...mark}
      >
        <Text numberOfLines={1} style={[styles.pillText, { fontFamily: FONT.uiMedium, color: ok ? theme.c.toastInk : theme.c.ink2 }]}>
          {label}
        </Text>
      </View>
    </Animated.View>
  );
}

/**
 * The target mark: ring and wash inside a clip, both from animated styles (no render while they move). r12fs/fs3 Anf. 6
 * (P16B2-B1, design-hell §7): its own round sign on the ring's top right corner – a paperclip on accent, ringed in `surface` so
 * it stands off the ring; the same symbol as the card's paperclip („Anhang“), for linking, Alt-moving and the Shift-drop alike.
 * Part of the ring's view (moves and fades with it), hidden from assistive tech (the pill names the target, aria-live).
 */
function TargetRing({ theme, clipStyle, ringStyle, mark }: { theme: Theme; clipStyle: AnimatedStyle<ViewStyle>; ringStyle: AnimatedStyle<ViewStyle>; mark: object }) {
  return (
    <Animated.View style={[styles.clip, clipStyle]}>
      <Animated.View style={[styles.ring, ringStyle]} {...mark}>
        <View style={[styles.wash, { backgroundColor: theme.c.accent, borderRadius: RADIUS.card }]} />
        <View style={[StyleSheet.absoluteFill, { borderWidth: RING_W, borderColor: theme.c.accent, borderRadius: RADIUS.card + RING_OUT }]} />
        <View aria-hidden style={[styles.clipBadge, { backgroundColor: theme.c.accentFill, borderColor: theme.c.surface }]} {...CLIP_BADGE_MARK}>
          <Paperclip size={CLIP_ICON} color={theme.c.accentContrast} strokeWidth={2.5} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

/** Ghost, ring and pill of one drag – mounted at the lift, gone at the end. */
function DocChipGhost({ session, theme }: { session: DocDragSession; theme: Theme }) {
  useRenderProbe('DocChipGhost');
  const { x, y, grabX, grabY, faceDy, badge, pointerX, pointerY, ghostW, scale, shadow, opacity, ring, ringArea, ringClipRect, ringFade, hitOk, view, scrollX, scrollY, areaScrolls } = docDragValues();
  const { phase: boardPhase } = useDragShared();
  const { width: winW, height: winH } = useWindowDimensions();
  // r12fs/fs3 Anf. 5: the badge right below the pointer; with too little room below (badge, gap, pill) the group folds above the
  // pointer, with too little room on the right it goes left of it – each a spring on the UI thread, decided per pointer move in a
  // worklet, never a render (the pill's height comes from its layout)
  const pillH = useSharedValue(PILL_H_GUESS);
  const foldY = useSharedValue(0);
  const foldX = useSharedValue(0);
  const foldYTo = useSharedValue(-1);
  const foldXTo = useSharedValue(-1);
  useAnimatedReaction(
    () => winH - PILL_EDGE - (pointerY.value + BADGE_OFF + DOC_GHOST_FACE_H + PILL_GAP + pillH.value),
    (room) => {
      const was = foldYTo.value;
      const next = room < (was === 1 ? FOLD_HYSTERESIS : 0) ? 1 : 0;
      if (next === was) return;
      foldYTo.value = next;
      foldY.value = was < 0 ? next : withSpring(next, SPRINGS.lift);
    },
    [winH],
  );
  useAnimatedReaction(
    () => winW - PILL_EDGE - (pointerX.value + BADGE_OFF + Math.min(ghostW.value, BADGE_MAX_W)),
    (room) => {
      const was = foldXTo.value;
      const next = room < (was === 1 ? FOLD_HYSTERESIS : 0) ? 1 : 0;
      if (next === was) return;
      foldXTo.value = next;
      foldX.value = was < 0 ? next : withSpring(next, SPRINGS.lift);
    },
    [winW],
  );
  // FS3-ZIEHEN-KALENDER-B3 (G6 „Ziel lesbar“): folded above the pointer over the upper part of a target, the badge would lie on
  // the target's title line – then it stands above the target's ring instead (its bottom TARGET_GAP above the ring's visible top).
  // A target whose top lies more than LIFT_BAND above the pointer keeps the plain fold (the badge clears its title there); the
  // switch between the two springs like the folds. Single values only, no render.
  const ringTop = useDerivedValue(() => {
    if (hitOk.value !== 1) return NO_RING;
    const area = ringArea.value;
    let top = 0;
    if (area === RING_BOARD) {
      const vw = view.value;
      if (!vw) return NO_RING;
      top = vw.y + ring.value.y - scrollY.value;
    } else {
      const s = areaScrolls.value[area];
      top = ring.value.y - (s ? s.y : 0);
    }
    return Math.max(ringClipRect.value.y, top - RING_OUT);
  });
  const liftOn = useSharedValue(0);
  const liftTo = useSharedValue(-1);
  useAnimatedReaction(
    () => (ringTop.value !== NO_RING && pointerY.value - ringTop.value < LIFT_BAND ? 1 : 0),
    (next) => {
      const was = liftTo.value;
      if (next === was) return;
      liftTo.value = next;
      liftOn.value = was < 0 ? next : withSpring(next, SPRINGS.lift);
    },
  );
  // how far the folded badge goes up beyond its place above the pointer – never past the window's top (the pill stands above it)
  const lift = useDerivedValue(() => {
    const top = ringTop.value;
    if (top === NO_RING) return 0;
    const bottom = pointerY.value - BADGE_OFF;
    const over = bottom - (top - TARGET_GAP);
    const room = bottom - DOC_GHOST_FACE_H - PILL_GAP - pillH.value - PILL_EDGE;
    return foldY.value * liftOn.value * Math.max(0, Math.min(over, room));
  });
  // the ghost's top left on screen: x/y keep the grab point; `badge` moves it to the pointer + offset (left/above when folded)
  const ghostLeft = useDerivedValue(() => x.value + badge.value * (grabX.value + BADGE_OFF - foldX.value * (2 * BADGE_OFF + Math.min(ghostW.value, BADGE_MAX_W))));
  const ghostTop = useDerivedValue(() => y.value + badge.value * (grabY.value - faceDy.value + BADGE_OFF - foldY.value * (2 * BADGE_OFF + DOC_GHOST_FACE_H) - lift.value));
  // criterion (d): the board's drag phase never leaves PHASE_IDLE while a chip is dragged – noted for the tests (read only; the
  // reaction runs only when that phase changes)
  useAnimatedReaction(
    () => boardPhase.value,
    (p) => {
      if (p !== PHASE_IDLE) scheduleOnRN(noteBoardPhase, p);
    },
  );
  // the lift's commit stands (ghost mounted): the drag's render window opens
  useLayoutEffect(() => {
    openDragWindow();
  }, []);
  useGestureKeyLock(true, cancelDocChipDrag);

  const ghostStyle = useAnimatedStyle(() => {
    const w = ghostW.value;
    return {
      opacity: opacity.value,
      // the chip's width at its place, at most 200 px as the badge (the title ends in „…“)
      width: w + badge.value * (Math.min(w, BADGE_MAX_W) - w),
      transform: [{ translateX: ghostLeft.value }, { translateY: ghostTop.value }, { scale: scale.value }],
    };
  });
  const shadowStyle = useAnimatedStyle(() => ({ opacity: shadow.value }));
  const clipStyle = useAnimatedStyle(() => {
    const c = ringClipRect.value;
    return { width: c.w, height: c.h, transform: [{ translateX: c.x }, { translateY: c.y }] };
  });
  const ringStyle = useAnimatedStyle(() => {
    if (hitOk.value !== 1) return { opacity: 0 };
    const box = ring.value;
    const area = ringArea.value;
    let sx = 0;
    let sy = 0;
    if (area === RING_BOARD) {
      const vw = view.value;
      if (!vw) return { opacity: 0 };
      sx = vw.x + box.x - scrollX.value;
      sy = vw.y + box.y - scrollY.value;
    } else {
      const s = areaScrolls.value[area];
      sx = box.x - (s ? s.x : 0);
      sy = box.y - (s ? s.y : 0);
    }
    const c = ringClipRect.value;
    return {
      opacity: ringFade.value,
      width: box.w + 2 * RING_OUT,
      height: box.h + 2 * RING_OUT,
      transform: [{ translateX: sx - RING_OUT - c.x }, { translateY: sy - RING_OUT - c.y }],
    };
  });
  const Icon = session.kind === 'note' ? StickyNote : FileText;
  return (
    <>
      <TargetRing theme={theme} clipStyle={clipStyle} ringStyle={ringStyle} mark={RING_MARK} />
      <Animated.View style={[styles.ghost, ghostStyle]} {...GHOST_MARK}>
        <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: RADIUS.control, boxShadow: theme.c.shadowLift }, shadowStyle]} />
        <View style={[styles.face, { borderColor: theme.c.accent, backgroundColor: theme.c.accentSoft }]}>
          <Icon size={13} color={theme.c.ink} style={styles.icon} />
          <Text numberOfLines={1} style={[styles.faceText, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
            {session.title}
          </Text>
        </View>
        <DocChipPill theme={theme} x={ghostLeft} pillH={pillH} foldY={foldY} />
      </Animated.View>
    </>
  );
}

/** At the app's root, beside DragLayer: empty until a document chip is lifted. */
export function DocChipDragLayer() {
  useRenderProbe('DocChipDragLayer');
  const session = useDocChipDrag((s) => s.session);
  const theme = useTheme();
  const { phase } = useDragShared();
  useEffect(() => {
    registerBoardPhase(phase);
    return () => registerBoardPhase(null);
  }, [phase]);
  if (!session) return null;
  return (
    <View style={styles.layer}>
      <DocChipGhost session={session} theme={theme} />
    </View>
  );
}

/** Mark and pill of a Shift-drop (docTake.ts) – mounted while a target is named, one render per change of the target. */
function DocTakeMark({ theme, label, ok }: { theme: Theme; label: string; ok: boolean }) {
  const { containerX, containerY, scrollX, scrollY, viewportW, viewportH, sideScroll, ghostX, ghostY, ghostH } = useDragShared();
  const { ring, ok: takeOk, blocked } = docTakeValues();
  const clipStyle = useAnimatedStyle(() => {
    const side = sideScroll.value;
    const c = ringClip({ x: containerX.value, y: containerY.value, w: viewportW.value, h: viewportH.value }, side ? side.frozenLeft : 0, blocked.value);
    return { width: c.w, height: c.h, transform: [{ translateX: c.x }, { translateY: c.y }] };
  });
  const ringStyle = useAnimatedStyle(() => {
    if (takeOk.value !== 1) return { opacity: 0 };
    const side = sideScroll.value;
    const c = ringClip({ x: containerX.value, y: containerY.value, w: viewportW.value, h: viewportH.value }, side ? side.frozenLeft : 0, blocked.value);
    const box = ring.value;
    return {
      opacity: 1,
      width: box.w + 2 * RING_OUT,
      height: box.h + 2 * RING_OUT,
      transform: [{ translateX: containerX.value + box.x - scrollX.value - RING_OUT - c.x }, { translateY: containerY.value + box.y - scrollY.value - RING_OUT - c.y }],
    };
  });
  // the pill below the lifted card (r12fs/fs3, W17: the chip's order – the pill under what is carried; before above it, over the
  // row above the target), from the drag context's ghostX/ghostY/ghostH (read only)
  const anchorStyle = useAnimatedStyle(() => ({ transform: [{ translateX: ghostX.value }, { translateY: ghostY.value + ghostH.value + PILL_GAP }] }));
  return (
    <>
      <TargetRing theme={theme} clipStyle={clipStyle} ringStyle={ringStyle} mark={TAKE_RING_MARK} />
      <Animated.View style={[styles.anchor, anchorStyle]}>
        <PillFace label={label} ok={ok} theme={theme} x={ghostX} mark={TAKE_PILL_MARK} />
      </Animated.View>
    </>
  );
}

/** At the app's root, below DragLayer: empty until a card dragged with Shift names a target (r12c/p16b2 Anf. 5). */
export function DocTakeLayer() {
  useRenderProbe('DocTakeLayer');
  const target = useDocTake((s) => s.target);
  const theme = useTheme();
  if (!target) return null;
  return (
    <View style={styles.layer}>
      <DocTakeMark theme={theme} label={target.label} ok={target.ok} />
    </View>
  );
}

const styles = StyleSheet.create({
  // the layer never takes a pointer (pointerEvents as a style, the prop is deprecated in RN)
  layer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' },
  clip: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  ring: { position: 'absolute', left: 0, top: 0 },
  wash: { position: 'absolute', left: RING_OUT, top: RING_OUT, right: RING_OUT, bottom: RING_OUT, opacity: WASH },
  ghost: { position: 'absolute', left: 0, top: 0, height: DOC_GHOST_FACE_H },
  // the dragged document chip is the chip of the details (DocumentChips face): a control's corner, shadow and face together
  face: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, borderWidth: 1, borderRadius: RADIUS.control },
  // the symbol keeps its 13 px beside a long title (FS3-ZIEHEN-KALENDER-B4: it shrank to about 5 px)
  icon: { flexShrink: 0 },
  faceText: { flexShrink: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  anchor: { position: 'absolute', left: 0, top: 0, width: 360, height: 0 },
  // the chip's pill below the ghost (r12fs/fs3); its fold above is a transform (DocChipPill)
  pillSlot: { position: 'absolute', left: 0, top: DOC_GHOST_FACE_H + PILL_GAP, width: 360, height: 0 },
  pillWrap: { position: 'absolute', left: 0, top: 0, width: 360, alignItems: 'flex-start' },
  // the ring's paperclip badge (r12fs/fs3 Anf. 6): its middle on the ring line's top right corner
  clipBadge: {
    position: 'absolute',
    top: RING_W / 2 - CLIP_BADGE / 2,
    right: RING_W / 2 - CLIP_BADGE / 2,
    width: CLIP_BADGE,
    height: CLIP_BADGE,
    borderRadius: CLIP_BADGE / 2,
    borderWidth: CLIP_EDGE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: RADIUS.surface, borderWidth: 1 },
  pillText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
});
