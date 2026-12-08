// Drawing a connection by pulling it from a card (r13-z0 requirement 4; Auftrag runde13-zeichnen Z-E3 „Anlegen“; Robin N069),
// since r13-gk4 only with the tool „Pfeil“ (Robin N187 „Die Pfeile sind eher als optionales Tool irgendwo aufzufinden, aber nicht
// ständig bei jeder Pinwand die 4 Punkte da. Das ergibt keinen Sinn.“; docs/runde13/n187/SPEZ.md §6.2, §6.4):
//
// - EdgePoints: four points at the middles of a card's sides, just outside it (their middle 9 screen px beyond the edge; 16 px
//   outside – a face of 12 in `surface` and a 2-px ring in `accent` around it, as the attrappe, R13-GK4-G3; 20 px to hit with a
//   mouse, 44 at the touch). Without the tool NO card has points – not
//   mounted, no gestures (A12), whatever is chosen or hovered. With the tool exactly ONE card has them: the card under the mouse,
//   at the touch the card touched last, during a pull its source (core/canvas/arrowTool pointsCard; CanvasCardControls mounts them).
//   Lesson (r12-p17b, kept): points mounted on the pointer's way onto a card attached their gestures between the two presses of a
//   double click on it and broke its writing (a note written in the card and ticked in the panel). Therefore writing by a double
//   click is OFF in the tool (CanvasSurface onTap), and without the tool the points are not mounted at all – their mounting never
//   meets a double click that writes. A point's pull blocks the surface's pan, tap and marquee like the grips
//   (blocksExternalGesture, R13-S6-B6); it is a sibling of the card's gestures (CanvasCardControls), so a press on it is never the
//   card's tap.
// - The pull (pullGesture, one builder for a point and – in the tool – the card's body, PullPad): it starts at the side
//   of the press (a point's side; on the body the side nearest to the press, arrowTool nearestSide), and that point is filled while
//   it runs. Over free space a dashed line runs from that side to the pointer; over another card it is the connection as it will be
//   drawn (facing sides, edgeGeometry), the card gets a ring and ONE snap point at the side the line ends at – where that side's
//   point would stand, the line ending before it with its open head (arrowTool snapDraft, R13-GK4-B3/G2). The release on a card
//   connects them, on free space puts a new note there and connects it (ONE undo entry), on the card itself or after Esc nothing
//   happens. Per frame only the draft's SharedValues change (each taken one by one into the worklets, Projektteil „Technik“ rule
//   3): no React render; the drop takes the last hit of onUpdate / onTouchesMove / onTouchesUp (never e.absoluteX/Y in onEnd,
//   Projektteil „Grenzen“).
// - The same draft shows the line of the target mode on a computer (CanvasSurface: „⋯ › Verbinden mit …“, the line follows the
//   pointer).

import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, type PanGesture, PointerType, type TapGesture } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { endSide, nearestSide, POINT_OUT, SNAP_DOT, SNAP_HALO, sideDraftGeometry, snapDraft } from '@/core/canvas/arrowTool';
import type { CullCard } from '@/core/canvas/culling';
import { EDGE_STROKE, edgeGeometry, rectIndexAt } from '@/core/canvas/edges';
import type { Id } from '@/core/domain/types';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

const WEB = Platform.OS === 'web';

/**
 * The line being drawn (one per surface): on, both ends (world units), whether it ends on a card (and that card's rectangle for
 * its ring), the side the pull started from (its point is filled; -1 = none), plus what a pull needs to turn the pointer into world
 * units – the camera, the surface's place on the page and the mounted cards (the targets). Callbacks of the JS side: the pull
 * starts, ends, and drops at a point (`target` the card there: '' = free space, the source itself = nothing).
 */
export interface EdgeDraft {
  on: SharedValue<number>;
  x1: SharedValue<number>;
  y1: SharedValue<number>;
  x2: SharedValue<number>;
  y2: SharedValue<number>;
  target: SharedValue<number>;
  tx: SharedValue<number>;
  ty: SharedValue<number>;
  tw: SharedValue<number>;
  th: SharedValue<number>;
  side: SharedValue<number>;
  camX: SharedValue<number>;
  camY: SharedValue<number>;
  zoom: SharedValue<number>;
  zLeft: SharedValue<number>;
  zTop: SharedValue<number>;
  others: SharedValue<CullCard[]>;
  onStart: (fromId: Id, cancel: () => void) => void;
  onEnd: (fromId: Id) => void;
  onDrop: (fromId: Id, x: number, y: number, target: Id) => void;
  /** A tap on a point (no pull): it belongs to what lies under it – a neighbour card's tap (page point, touch or not). */
  onTapThrough: (x: number, y: number, touch: boolean) => void;
}

/** The draft's own values (the surface adds the camera, its place, the cards and the callbacks). */
export function useDraftValues(): Pick<EdgeDraft, 'on' | 'x1' | 'y1' | 'x2' | 'y2' | 'target' | 'tx' | 'ty' | 'tw' | 'th' | 'side'> {
  const on = useSharedValue(0);
  const x1 = useSharedValue(0);
  const y1 = useSharedValue(0);
  const x2 = useSharedValue(0);
  const y2 = useSharedValue(0);
  const target = useSharedValue(0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const tw = useSharedValue(0);
  const th = useSharedValue(0);
  const side = useSharedValue(-1);
  return useMemo(() => ({ on, x1, y1, x2, y2, target, tx, ty, tw, th, side }), [on, x1, y1, x2, y2, target, tx, ty, tw, th, side]);
}

/** A pull's own values: began, the last hit (world units and the card there) and the side it starts from. */
export interface PullState {
  began: SharedValue<number>;
  lastX: SharedValue<number>;
  lastY: SharedValue<number>;
  hit: SharedValue<string>;
  from: SharedValue<number>;
}

export function usePullState(): PullState {
  const began = useSharedValue(0);
  const lastX = useSharedValue(0);
  const lastY = useSharedValue(0);
  const hit = useSharedValue('');
  const from = useSharedValue(0);
  return useMemo(() => ({ began, lastX, lastY, hit, from }), [began, lastX, lastY, hit, from]);
}

/** The card a pull runs from: its id and its own place and size (world units). */
export interface PullSource {
  cardId: Id;
  px: SharedValue<number>;
  py: SharedValue<number>;
  w: SharedValue<number>;
  h: SharedValue<number>;
}

/**
 * The pull of a connection (see the head of this file): a point's (`fixedSide` its side) or the card body's in the tool
 * (`fixedSide` -1: the side nearest to the press). The caller adds what differs (distance, pointers, buttons, enabled).
 */
export function pullGesture(src: PullSource, draft: EdgeDraft, state: PullState, fixedSide: number, blocks: { surfacePan: PanGesture; surfaceTap: TapGesture; surfaceMarquee: PanGesture }): PanGesture {
  // rule 3: each SharedValue on its own
  const { cardId, px, py, w, h } = src;
  const { on, x1, y1, x2, y2, target, tx, ty, tw, th, side, camX, camY, zoom, zLeft, zTop, others, onStart, onEnd, onDrop } = draft;
  const { began, lastX, lastY, hit, from } = state;
  const cancel = () => {
    on.set(0);
    target.set(0);
    side.set(-1);
    hit.set('');
  };
  const startJs = () => onStart(cardId, cancel);
  const endJs = () => onEnd(cardId);
  const update = (absX: number, absY: number) => {
    'worklet';
    if (on.value !== 1) return;
    const z = zoom.value;
    const wx = camX.value + (absX - zLeft.value) / z;
    const wy = camY.value + (absY - zTop.value) / z;
    lastX.set(wx);
    lastY.set(wy);
    const list = others.value;
    const i = rectIndexAt(list, wx, wy);
    const sx = px.value;
    const sy = py.value;
    const sw = w.value;
    const sh = h.value;
    if (i >= 0 && list[i].id !== cardId) {
      // over another card: the connection as it will be drawn (facing sides), its ring and snap point
      const t = list[i];
      const g = edgeGeometry(sx, sy, sw, sh, t.x, t.y, t.width, t.height);
      x1.set(g.x1);
      y1.set(g.y1);
      x2.set(g.x2);
      y2.set(g.y2);
      tx.set(t.x);
      ty.set(t.y);
      tw.set(t.width);
      th.set(t.height);
      target.set(1);
      hit.set(t.id);
      return;
    }
    const g = sideDraftGeometry(sx, sy, sw, sh, from.value as 0 | 1 | 2 | 3, wx, wy);
    x1.set(g.x1);
    y1.set(g.y1);
    x2.set(g.x2);
    y2.set(g.y2);
    target.set(0);
    // over the card itself: the release does nothing (Z-E3 „auf der eigenen Karte … bricht ab“)
    hit.set(i >= 0 ? cardId : '');
  };
  return Gesture.Pan()
    .onTouchesDown((e, manager) => {
      'worklet';
      // a key's press (Gesture Handler's web keyboard manager) never draws
      if (e.pointerType === PointerType.KEY) manager.fail();
    })
    .blocksExternalGesture(blocks.surfacePan, blocks.surfaceTap, blocks.surfaceMarquee)
    .onBegin((e) => {
      'worklet';
      if (fixedSide >= 0) {
        from.set(fixedSide);
        return;
      }
      const z = zoom.value;
      const wx = camX.value + (e.absoluteX - zLeft.value) / z;
      const wy = camY.value + (e.absoluteY - zTop.value) / z;
      from.set(nearestSide(px.value, py.value, w.value, h.value, wx, wy));
    })
    .onStart((e) => {
      'worklet';
      began.set(1);
      on.set(1);
      side.set(from.value);
      target.set(0);
      hit.set('');
      update(e.absoluteX, e.absoluteY);
      scheduleOnRN(startJs);
    })
    .onUpdate((e) => {
      'worklet';
      update(e.absoluteX, e.absoluteY);
    })
    .onTouchesMove((e) => {
      'worklet';
      const t = e.changedTouches[0] ?? e.allTouches[0];
      if (t) update(t.absoluteX, t.absoluteY);
    })
    .onTouchesUp((e) => {
      'worklet';
      const t = e.changedTouches[0];
      if (t) update(t.absoluteX, t.absoluteY);
    })
    .onEnd((_e, success) => {
      'worklet';
      if (success && on.value === 1) scheduleOnRN(onDrop, cardId, lastX.value, lastY.value, hit.value);
    })
    .onFinalize(() => {
      'worklet';
      on.set(0);
      target.set(0);
      side.set(-1);
      if (began.value === 1) {
        began.set(0);
        scheduleOnRN(endJs);
      }
    });
}

/**
 * The body of a card in the tool, as a pad over it (r13-gk4, SPEZ §6.4 „Ziehen beginnt am Punkt oder irgendwo auf der Karte (im
 * Werkzeug verschiebt der Pan der Karte nicht, er zieht einen Pfeil; am Touch der Hauptweg)“): its pull starts at the side nearest
 * to the press. Mounted over every mounted card when the tool comes on (a finger has no hover, and a pad mounted on the mouse's
 * way took a quick press half-way), never without the tool. A view of its own beside the card's gestures, like
 * the points: the same pull on the card's own gesture detector took the next press of that card only every second time in Gesture
 * Handler's web build (probe r13-gk4: after a pull the next press was given up; the pad and the points pull every time). A tap
 * on it is the card's tap (at the touch it makes the card the one touched: its points show).
 */
export const PullPad = memo(function PullPad({ cardId, px, py, w, h, draft, surfacePan, surfaceTap, surfaceMarquee }: Omit<EdgePointsProps, 'zoom' | 'touch' | 'theme'>) {
  const state = usePullState();
  const { onTapThrough } = draft;
  const gesture = useMemo(() => {
    const pull = pullGesture({ cardId, px, py, w, h }, draft, state, -1, { surfacePan, surfaceTap, surfaceMarquee }).minDistance(4).maxPointers(1);
    // r14-gf5 (requirement 8): no time limit – the pull starts by its way, no hold competes
    const tap = Gesture.Tap()
      .maxDuration(TAP_ANY_DURATION_MS)
      .maxDistance(10)
      .blocksExternalGesture(surfaceTap)
      .onEnd((e, success) => {
        'worklet';
        if (success && e.pointerType !== PointerType.KEY) scheduleOnRN(onTapThrough, e.absoluteX, e.absoluteY, e.pointerType !== PointerType.MOUSE);
      });
    return Gesture.Race(pull, tap);
  }, [cardId, px, py, w, h, draft, state, surfacePan, surfaceTap, surfaceMarquee, onTapThrough]);
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={styles.pad} {...(WEB ? { dataSet: { pullpad: cardId } } : {})} />
    </GestureDetector>
  );
});

/**
 * A point's place and size, screen px (SPEZ §6.4): its middle POINT_OUT outside the card's edge; its hit; its dot 16 outside – a
 * face of 12 with the 2-px ring around it (attrappe pinnwand-pfeil-1440; R13-GK4-G3: 12 outside looked thin beside the snap point).
 */
const POINT = { mouse: { out: POINT_OUT, hit: 20, dot: 16 }, touch: { out: POINT_OUT, hit: 44, dot: 16 } } as const;
/** The sides in the core's numbers (0 top, 1 right, 2 bottom, 3 left). */
type Side = 0 | 1 | 2 | 3;

export interface EdgePointsProps {
  cardId: Id;
  px: SharedValue<number>;
  py: SharedValue<number>;
  w: SharedValue<number>;
  h: SharedValue<number>;
  zoom: SharedValue<number>;
  draft: EdgeDraft;
  touch: boolean;
  theme: Theme;
  surfacePan: PanGesture;
  surfaceTap: TapGesture;
  surfaceMarquee: PanGesture;
}

/** The four connection points of the one card in the tool (see the head of this file). */
export const EdgePoints = memo(function EdgePoints(props: EdgePointsProps) {
  const { zoom, touch, theme } = props;
  const size = touch ? POINT.touch : POINT.mouse;
  // one mapper for the four dots' scale: drawn at screen size (scaled by 1 / zoom about their centre)
  const dot = useAnimatedStyle(() => ({ transform: [{ scale: 1 / zoom.value }] }));
  const look = { width: size.dot, height: size.dot, borderRadius: size.dot / 2, borderColor: theme.c.accent, boxShadow: theme.c.shadow1 };
  return (
    <>
      <Point {...props} side={0} dot={dot} look={look} />
      <Point {...props} side={1} dot={dot} look={look} />
      <Point {...props} side={2} dot={dot} look={look} />
      <Point {...props} side={3} dot={dot} look={look} />
    </>
  );
});

interface PointProps extends EdgePointsProps {
  side: Side;
  dot: ReturnType<typeof useAnimatedStyle>;
  look: object;
}

function Point({ cardId, side, px, py, w, h, zoom, draft, touch, theme, dot, look, surfacePan, surfaceTap, surfaceMarquee }: PointProps) {
  const size = touch ? POINT.touch : POINT.mouse;
  const state = usePullState();
  const { on, side: pulled, onTapThrough } = draft;
  const gesture = useMemo(() => {
    const pull = pullGesture({ cardId, px, py, w, h }, draft, state, side, { surfacePan, surfaceTap, surfaceMarquee }).minDistance(2);
    // a tap on the point (no pull) passes on: the points lie outside the card, often over a neighbour; r14-gf5 (requirement 8): no
    // time limit – the pull starts by its way, no hold competes
    const tap = Gesture.Tap()
      .maxDuration(TAP_ANY_DURATION_MS)
      .maxDistance(10)
      .blocksExternalGesture(surfaceTap)
      .onEnd((e, success) => {
        'worklet';
        if (success && e.pointerType !== PointerType.KEY) scheduleOnRN(onTapThrough, e.absoluteX, e.absoluteY, e.pointerType !== PointerType.MOUSE);
      });
    return Gesture.Race(pull, tap);
  }, [cardId, side, px, py, w, h, draft, state, surfacePan, surfaceTap, surfaceMarquee, onTapThrough]);
  const out = size.out;
  const half = size.hit / 2;
  const box = useAnimatedStyle(() => {
    const z = zoom.value;
    const cx = side === 1 ? w.value + out / z : side === 3 ? -out / z : w.value / 2;
    const cy = side === 0 ? -out / z : side === 2 ? h.value + out / z : h.value / 2;
    return { left: cx - half / z, top: cy - half / z, width: (2 * half) / z, height: (2 * half) / z };
  });
  // the point being pulled is filled (SPEZ §6.4)
  const fill = theme.c.accent;
  const ground = theme.c.surface;
  const filled = useAnimatedStyle(() => ({ backgroundColor: on.value === 1 && pulled.value === side ? fill : ground }));
  const mark = WEB ? ({ dataSet: { edgepoint: String(side) }, 'aria-hidden': true } as object) : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.point, box]} {...mark}>
        <Animated.View style={[styles.dot, look, filled, dot]} {...(WEB ? { dataSet: { edgedot: '1' } } : {})} />
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * The draft's open arrow head („Spitze als Winkel“, SPEZ §6.4), as the attrappe draws it (pinnwand-pfeil-1440; R13-GK4-G2: the
 * square corner of 8 was about 6 px deep, the attrappe's about 10): two arms of 12 world units, 35° off the line on either side.
 */
const HEAD_ARM = 12;
const HEAD_TURN = (35 * Math.PI) / 180;
/** The snap point on the target (SPEZ §6.4): 14 px filled in `accent`, a 4-px ring in `accentSoft` around it (screen px). */
const SNAP_SIZE = SNAP_DOT + 2 * SNAP_HALO;
/** The dashes of the draft (SPEZ §6.4 „gestrichelt 6/5“, world units: they scale with the zoom like the line). */
const DASH = 6;
const GAP = 5;

/**
 * Where the draft ends and where its snap point stands (world units), and whether it has room for its head: over a target card
 * before the point at that side's point (arrowTool snapDraft); where the cards stand too close for a head before the point (the
 * default gap of 24 px leaves 9), the line runs into the point and the head rests – the line never vanishes. Over free space at
 * the pointer (no point).
 */
function draftEnd(x1: number, y1: number, x2: number, y2: number, onTarget: number, tx: number, ty: number, tw: number, th: number, zoom: number): { ex: number; ey: number; sx: number; sy: number; head: number } {
  'worklet';
  if (onTarget !== 1) return { ex: x2, ey: y2, sx: x2, sy: y2, head: 1 };
  const s = snapDraft(x1, y1, tx, ty, tw, th, endSide(tx, ty, tw, th, x2, y2), zoom);
  if (s.length < HEAD_ARM) return { ex: s.sx, ey: s.sy, sx: s.sx, sy: s.sy, head: 0 };
  return { ex: s.ex, ey: s.ey, sx: s.sx, sy: s.sy, head: 1 };
}

/** One arm of the head (`turn` +1 or −1): a bar of HEAD_ARM from the tip backwards, HEAD_TURN off the line. */
function useHeadArm(draft: EdgeDraft, turn: 1 | -1) {
  const { x1, y1, x2, y2, target, tx, ty, tw, th, zoom } = draft;
  return useAnimatedStyle(() => {
    const e = draftEnd(x1.value, y1.value, x2.value, y2.value, target.value, tx.value, ty.value, tw.value, th.value, zoom.value);
    const a = Math.atan2(e.ey - y1.value, e.ex - x1.value) + Math.PI + turn * HEAD_TURN;
    const cx = e.ex + (Math.cos(a) * HEAD_ARM) / 2;
    const cy = e.ey + (Math.sin(a) * HEAD_ARM) / 2;
    return { transform: [{ translateX: cx - HEAD_ARM / 2 }, { translateY: cy - EDGE_STROKE / 2 }, { rotateZ: `${a}rad` }] };
  });
}

/**
 * The line being drawn, the ring of its target card and the snap point (world units, above the cards): only transform, opacity,
 * the line's length and the ring's size follow the draft's values – no render while it is drawn. The line is dashed and ends in an
 * open arrow head; over a target it ends before the snap point, which stands where that side's point would (R13-GK4-B3, -G2).
 */
export const EdgeDraftLayer = memo(function EdgeDraftLayer({ draft, theme }: { draft: EdgeDraft; theme: Theme }) {
  const { on, x1, y1, x2, y2, target, tx, ty, tw, th, zoom } = draft;
  const line = useAnimatedStyle(() => {
    const e = draftEnd(x1.value, y1.value, x2.value, y2.value, target.value, tx.value, ty.value, tw.value, th.value, zoom.value);
    const dx = e.ex - x1.value;
    const dy = e.ey - y1.value;
    const len = Math.sqrt(dx * dx + dy * dy);
    const a = Math.atan2(dy, dx);
    const cx = (x1.value + e.ex) / 2;
    const cy = (y1.value + e.ey) / 2;
    return { opacity: on.value === 1 && len > 0 ? 1 : 0, width: Math.max(1, len), transform: [{ translateX: cx - Math.max(1, len) / 2 }, { translateY: cy - EDGE_STROKE / 2 }, { rotateZ: `${a}rad` }] };
  });
  // the head: two arms meeting at the tip (shown once the line is longer than an arm)
  const head = useAnimatedStyle(() => {
    const e = draftEnd(x1.value, y1.value, x2.value, y2.value, target.value, tx.value, ty.value, tw.value, th.value, zoom.value);
    const len = Math.sqrt((e.ex - x1.value) * (e.ex - x1.value) + (e.ey - y1.value) * (e.ey - y1.value));
    return { opacity: on.value === 1 && e.head === 1 && len > HEAD_ARM ? 1 : 0 };
  });
  const armA = useHeadArm(draft, 1);
  const armB = useHeadArm(draft, -1);
  // the target's ring: 2 screen px, 3 outside the card (like the choice ring)
  const ring = useAnimatedStyle(() => {
    const z = zoom.value;
    const r = 3 / z;
    return { opacity: on.value * target.value, borderWidth: 2 / z, borderRadius: RADIUS.card + r, width: tw.value + 2 * r, height: th.value + 2 * r, transform: [{ translateX: tx.value - r }, { translateY: ty.value - r }] };
  });
  // ONE snap point where the point of the side the line ends at stands (9 screen px outside its middle), drawn at screen size
  const snap = useAnimatedStyle(() => {
    const e = draftEnd(x1.value, y1.value, x2.value, y2.value, target.value, tx.value, ty.value, tw.value, th.value, zoom.value);
    return { opacity: on.value * target.value, transform: [{ translateX: e.sx - SNAP_SIZE / 2 }, { translateY: e.sy - SNAP_SIZE / 2 }, { scale: 1 / zoom.value }] };
  });
  // web: the dashes as a repeating gradient along the line (no style prop of RN-Web carries one); natively a dashed edge
  const lineRef = useRef<View>(null);
  const accent = theme.c.accent;
  useLayoutEffect(() => {
    const el = lineRef.current as unknown as HTMLElement | null;
    if (!WEB || !el?.style) return;
    el.style.backgroundImage = `repeating-linear-gradient(90deg, ${accent} 0 ${DASH}px, transparent ${DASH}px ${DASH + GAP}px)`;
  }, [accent]);
  const mark = (part: string) => (WEB ? { dataSet: { edgedraft: part } } : {}) as object;
  return (
    <>
      <Animated.View style={[styles.ring, { borderColor: theme.c.accent }, ring]} {...mark('ring')} />
      <Animated.View style={[styles.snap, { backgroundColor: theme.c.accent, borderColor: theme.c.accentSoft }, snap]} {...mark('snap')} />
      <Animated.View ref={lineRef} style={[styles.line, WEB ? null : { borderColor: theme.c.accent }, line]} {...mark('line')} />
      <Animated.View style={[styles.head, head]} {...mark('head')}>
        <Animated.View style={[styles.arm, { backgroundColor: theme.c.accent }, armA]} />
        <Animated.View style={[styles.arm, { backgroundColor: theme.c.accent }, armB]} />
      </Animated.View>
    </>
  );
});

const styles = StyleSheet.create({
  // the point's hit box (placed by its animated style); the dot in its middle
  point: { position: 'absolute', alignItems: 'center', justifyContent: 'center', ...((WEB ? { cursor: 'crosshair' } : {}) as object) },
  // the pad: the card's whole face (the controls' frame has its size), below the points
  pad: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, ...((WEB ? { cursor: 'crosshair' } : {}) as object) },
  dot: { borderWidth: 2 },
  line: {
    position: 'absolute',
    left: 0,
    top: 0,
    height: EDGE_STROKE,
    opacity: 0,
    zIndex: 4,
    pointerEvents: 'none',
    // natively the dashes are the edge of a view as high as the stroke (iOS draws a dashed edge only on all four sides alike)
    ...((WEB ? {} : { borderWidth: EDGE_STROKE / 2, borderStyle: 'dashed' }) as object),
  },
  // the head's two arms (placed by their animated styles) in a holder without a size of its own at the layer's origin
  head: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, opacity: 0, zIndex: 4, pointerEvents: 'none' },
  arm: { position: 'absolute', left: 0, top: 0, width: HEAD_ARM, height: EDGE_STROKE, borderRadius: EDGE_STROKE / 2 },
  ring: { position: 'absolute', left: 0, top: 0, opacity: 0, zIndex: 4, pointerEvents: 'none' },
  snap: { position: 'absolute', left: 0, top: 0, width: SNAP_SIZE, height: SNAP_SIZE, borderRadius: SNAP_SIZE / 2, borderWidth: SNAP_HALO, opacity: 0, zIndex: 4, pointerEvents: 'none' },
});
