// One card on the pinboard (r12c/p17b requirements 3 to 6; KONZEPT-LEINWAND §4, §5). It lies in world units inside the
// surface's world view (which carries the camera's transform); its place and size are SharedValues of its own – seeded from the
// store, written by its drag or its resize grips, never a style prop – so a drag, its landing and the commit afterwards render
// nothing per frame and the card never jumps between the store's new place and the spring's last frame.
//
// Drag (requirement 4): two pans in a race – the mouse lifts from 4 px (left button), touch and pen after holding 250 ms. The
// touch pan blocks the surface's one-finger pan (blocksExternalGesture): a finger that moves more than the slop (15 px in Gesture
// Handler's web pan) before 250 ms fails the card's pan, and the surface's pan moves the view – the card keeps its world place.
// A second finger cancels a hold or a lift: on the card itself (maxPointers 1, the press guard) and – P17B-B1 – anywhere on the
// surface (the surface's pinch asks the lifted card to cancel through `cancelLift`, then zooms). While lifted the card scales to
// 1.03 with the lift shadow and tilts with its speed (tilt.ts); it follows the pointer, and an edge or gap of a card in view
// catches it within 6 screen px (snapping.ts) with a thin accent guide (pickGuides: one per axis); Alt switches catching off. The
// release lands on the last hit – the snapped place of the last pointer position seen in onUpdate, onTouchesMove or onTouchesUp,
// never one read again in onEnd (CLAUDE.md, Grenzen) – with SPRINGS.drop, and commits ONE moveCards (front and place in one
// undo entry) at the release. Esc (CanvasDragLock) springs it back, nothing is written. Chosen together with others (Shift,
// marquee, „Auswählen“), the others follow the lifted card through the surface's group values (FollowGroup) and land with it.
// Over the delete zone at the bottom of the surface (deleteZone.ts) the card shrinks to 0.7 and fades a little; released there
// it vanishes into the zone (SPRINGS.vanish) and the cards are taken off the pinboard (removeCards with an undo toast).
// A tap (Gesture.Tap; a hold released without moving counts as one too, Plan §13) goes to the
// surface's tap policy (choose, details, edit, double tap). The checkbox of an item card, the „⋯“ and the size grips lie beside
// the card's gesture area (CanvasCardControls), so a press on them is never a tap or a drag of the card.
// r13-u3 (U-E8 „Ziehen oder Text“, requirement 5): while a note's or a document's text is written in the card its tap rests and its
// pans stay: the face reports its drag band (head band and edge band, `onWriteZone`), and each press asks cardPressOwner once in
// onTouchesDown – on the text the pans give up (the text's: a pull marks, holding shows the loupe), on the band the card drags as
// ever; its floating toolbar (outside the card's box) is neither. Two fingers stay the camera's. R13-U3-B2: the card written in
// lies above every other card and their controls (WRITING_Z). R13-U3-B6: at touch the band reaches on outside the card to 44
// screen px (WriteBandRing) – over free space only, below the other cards (R13-U3-B11).
// r13-gk4 (N187, SPEZ §6.4):
// with the tool „Pfeil“ the card's moving pans are left out of its gestures (the card never moves); a pull from its body belongs
// to the pad over it (CanvasEdgeTools PullPad, CanvasCardControls) – mouse and touch alike, at the touch without the hold. The
// switch happens when the tool changes (one render of each card then), never by a value read per frame.
// r14-pt (E26, E61): a card held at the touch until it lifted and let go without moving (HOLD_SLOP from where it lifted) lies at its
// place again and the surface opens its menu – as on the board (liftRelease.ts); held and dragged it moves as before.

import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { type ComposedGesture, Gesture, GestureDetector, type LongPressGesture, MouseButton, type PanGesture, type PinchGesture, PointerType, type TapGesture } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { type CardDetail, ESTIMATE } from '@/core/canvas/autoSize';
import { cardPressOwner, type CardWriteZone, TOOLBAR_IMAGE_WEIGHT } from '@/core/canvas/cardTap';
import type { CullCard } from '@/core/canvas/culling';
import { inDeleteZone } from '@/core/canvas/deleteZone';
import { liftedScale } from '@/core/canvas/edges';
import { dragPosition, heldPosition } from '@/core/canvas/gestures';
import { cardAccessibleName, pickGuides } from '@/core/canvas/selection';
import { snapPosition } from '@/core/canvas/snapping';
import { weekLabel } from '@/core/domain/isoWeek';
import type { CanvasCard, Id } from '@/core/domain/types';
import type { Density } from '@/core/layout/density';
import { type TitleZone, titlePressOwner } from '@/core/layout/titlePress';
import { farthestTravel, liftReleaseOpensMenu } from '@/core/physics/liftRelease';
import { tiltDeg } from '@/core/physics/tilt';
import { GESTURE, SPRINGS } from '@/core/physics/springs';
import { useRenderProbe } from '@/dev/renderProbe';
import { liftAfterHold } from '@/ui/drag/holdGesture';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import type { MarkdownFieldHandle } from '@/ui/markdown/MarkdownField';
import { useAppStore } from '@/ui/state/appStore';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { CanvasCardControls, type CanvasCardControlsProps } from './CanvasCardControls';
import { CanvasCardFace } from './CanvasCardFace';
import type { ToolbarPlace } from './CanvasWriteToolbar';
import { canvasAltHeld } from './canvasDrag';
import { noteCanvasCommit } from './canvasProbe';
import type { EdgeDraft } from './CanvasEdgeTools';
import { registerCardMotion } from './edgeMotion';
import { type CardEditKind, useCanvasUi, writesText } from './canvasUi';
import { pressByMouse, touchesDown } from './canvasPointer';
import { requestFace } from './faceQueue';
import { createToolGate } from './toolGate';

/** Phases of a card's own drag (worklet constants are read in the bodies, L-01). */
const IDLE = 0;
const LIFTED = 1;
const LANDING = 2;
const RETURNING = 3;
const GROUPED = 4;
const VANISHING = 5;
/** Web: the kind of a press comes from the window (canvasPointer.ts), natively from the event. */
const WEB_POINTERS = Platform.OS === 'web';
/** R13-U3-B2: the stacking of a card whose text is written in it – above every card and their controls (3), below its own (5). */
export const WRITING_Z = 4;
/** R13-K1-B2: that card while it is lifted or lands (an item card's title stays open then) – above its own controls, hidden meanwhile. */
const WRITING_LIFT_Z = 6;

/** The guide lines of the surface (one vertical, one horizontal), shared by every card; each worklet takes them one by one. */
export interface CanvasGuides {
  vAt: SharedValue<number>;
  vFrom: SharedValue<number>;
  vTo: SharedValue<number>;
  vOn: SharedValue<number>;
  hAt: SharedValue<number>;
  hFrom: SharedValue<number>;
  hTo: SharedValue<number>;
  hOn: SharedValue<number>;
}

/**
 * A drag of several chosen cards (requirement 4 „Mehrfachauswahl zieht gemeinsam“): the lifted card writes its move here, the
 * other chosen cards follow it (FollowGroup – only they read these values). `phase`: 0 rest, 1 dragging, 2 landing on (tx, ty)
 * more than the start, 3 back to the start, 4 vanishing into the delete zone at the world point (tx, ty).
 */
export interface CanvasGroup {
  lead: SharedValue<string>;
  phase: SharedValue<number>;
  dx: SharedValue<number>;
  dy: SharedValue<number>;
  tx: SharedValue<number>;
  ty: SharedValue<number>;
}

/** The delete zone: shown while a card is lifted; the pointer over it; the surface's place on the page and size (screen px). */
export interface CanvasZone {
  on: SharedValue<number>;
  hover: SharedValue<number>;
  left: SharedValue<number>;
  top: SharedValue<number>;
  width: SharedValue<number>;
  height: SharedValue<number>;
}

/** What the release did (the surface commits it). */
/** 'held' (r14-pt, E26): held at the touch until it lifted and let go without moving – it lies at its place, its menu opens. */
export type ReleaseOutcome = 'moved' | 'unchanged' | 'held' | 'cancelled' | 'removed';

export interface CanvasCardViewProps {
  card: CanvasCard;
  /** Height in world units (measured content, else the estimate; cardHeight). */
  height: number;
  detail: CardDetail;
  theme: Theme;
  density: Density;
  /** The camera (the drag divides the pointer's travel by the zoom; the delete zone's centre in world units). */
  camX: SharedValue<number>;
  camY: SharedValue<number>;
  zoom: SharedValue<number>;
  /** r14-gl6 (Teil L): the area's width, screen px – the floating toolbar of a card written in stays in it. */
  areaWidth?: SharedValue<number>;
  /** Rectangles of the mounted cards, for catching edges (the dragged card skips itself and the cards it carries). */
  others: SharedValue<CullCard[]>;
  guides: CanvasGuides;
  group: CanvasGroup;
  zone: CanvasZone;
  /** The surface's one-finger pan and its gestures on free space: the card's gestures block them. */
  surfacePan: PanGesture;
  surfaceTap: TapGesture;
  /** The surface's marquee (left mouse button on free space): the size grips block it (R13-S6-B6). */
  surfaceMarquee: PanGesture;
  /** r14-gl6 (R14-GL6-B1): the surface's hold on free space (its menu): the size grips block it too. */
  surfaceHold?: LongPressGesture;
  /** The surface's pinch: a card's touch pan runs alongside it, so a card held under one finger never cancels a pinch. */
  surfacePinch: PinchGesture;
  /** Chosen (ring), the primary choice („⋯“, grips at touch), chosen together with others (moves with them). */
  selected: boolean;
  primary: boolean;
  inGroup: boolean;
  /** Ids the drag of this card carries along (the chosen cards when it is one of them), for snapping only. */
  carried: string;
  /** Edited in place. */
  editing: CardEditKind | undefined;
  editRequest: number;
  editCaret: number | undefined;
  /** r13-u3: the word around the caret marked (a double click, U-E8). */
  editWord: boolean;
  /** A document shown whole. */
  whole: boolean;
  /** A document's measured text runs past its preview: at the full level the fade and „Ganz zeigen“ (P17C-F1). */
  overflows: boolean;
  /** Size grips visible without hover (touch: the chosen card; the phone after „Größe ändern“). */
  grips: boolean;
  /** r14-pw (E27): its right and bottom side with a connection (cardTap ARROW_RIGHT, ARROW_BOTTOM) – the pills leave the middle free. */
  arrows: number;
  /** Key of its height measurement. */
  measureKey: string;
  /** The roving focus of the surface is here (tabIndex 0). */
  focused: boolean;
  touch: boolean;
  /** The surface asks a lifted card to cancel (a second finger anywhere on the surface, P17B-B1). */
  cancelLift: SharedValue<number>;
  onLift: (id: Id, cancel: () => void) => void;
  /** The release: the move in world units (0, 0 = back at its place). */
  onRelease: (id: Id, dx: number, dy: number, outcome: ReleaseOutcome, touch: boolean, x: number, y: number) => void;
  /** The landing or the way back has settled. */
  onSettled: (id: Id) => void;
  /** A tap: its point on the screen and its share of the card's height (natively in the card's own units; r13-u1, the note's caret). */
  onTap: (id: Id, x: number, y: number, touch: boolean, fraction: number) => void;
  /** One resize with undo; r14-gl6 (PW-7): the answer says whether it wrote (false: the card takes the store's size again). */
  onResize: (id: Id, size: { width?: number; height?: number | null }) => Promise<boolean> | void;
  /** r13-z0: a size grip starts or is given up (the connections follow the card meanwhile). */
  onResizing?: (id: Id, on: boolean) => void;
  /**
   * r13-z0 (R13-Z0-B1), native only: a press on the card began (true) or ended without a lift (false) – its connections go to the
   * live layer at the press, so they are there before the gesture lifts the card on the UI thread (the web lifts on the JS thread
   * and switches in the same microtask, onLift).
   */
  onPress?: (id: Id, down: boolean) => void;
  /** r13-z0 (Z-E3): the line drawn from the card's connection points (CanvasEdgeTools); absent = no points (the phone). */
  draft?: EdgeDraft;
  /** r14-mf (E24): the card menu's anchor from the card's „⋯“ (CanvasCardControls). */
  onMenu: CanvasCardControlsProps['onMenu'];
  onFocusCard: (id: Id) => void;
}

function CanvasCardViewImpl(props: CanvasCardViewProps) {
  useRenderProbe('CanvasCard');
  // U-ABN-1: a gesture counts the cards' commits beside their renders (canvasProbe.ts)
  useLayoutEffect(() => {
    noteCanvasCommit('CanvasCard');
  });
  const { card, height, detail, theme, density, camX, camY, zoom, others, guides, group, zone, surfacePan, surfaceTap, surfacePinch, selected, inGroup, carried, editing, cancelLift, onLift, onRelease, onSettled, onTap } = props;
  const id = card.id;
  // a note's or a document's text written in the card (r13-u3): its tap rests; a press on the text belongs to the text, one on the
  // head band or the edge band drags the card (requirement 5, U-E8 – the face reports the band, cardPressOwner judges the press)
  const writing = writesText(editing);
  const writeZone = useSharedValue<CardWriteZone | null>(null);
  // R13-U3-B7: an item card's title while it writes (U-E8) – its drawn lines, published by CanvasItemTitle
  const titleZone = useSharedValue<TitleZone | null>(null);
  const onWriteZone = useCallback(
    (zone: CardWriteZone | null) => {
      writeZone.set(zone);
    },
    [writeZone],
  );
  // R13-U3-B2: the card written in lies above every other card and their controls (zIndex 3) – what is typed is never covered;
  // R13-K1-B2: so does an item card whose title is edited (it grows with its lines over the card below, K-E1 „ganz sichtbar“)
  const raised = useSharedValue(0);
  const lifted = editing !== undefined;
  useLayoutEffect(() => {
    raised.value = lifted ? 1 : 0;
  }, [lifted, raised]);
  const px = useSharedValue(card.x);
  const py = useSharedValue(card.y);
  const w = useSharedValue(card.width);
  const h = useSharedValue(height);
  const phase = useSharedValue(IDLE);
  const lift = useSharedValue(0);
  const tilt = useSharedValue(0);
  const settle = useSharedValue(0);
  const vanish = useSharedValue(0);
  const overZone = useSharedValue(0);
  const zoneLook = useSharedValue(0);
  const resizing = useSharedValue(0);
  // r14-gl6 (Teil L): the card's place, the camera and the area's width for the floating toolbar (one object per card, kept)
  const { camX: placeCamX, camY: placeCamY, areaWidth, others: placeOthers } = props;
  // r14-gl5 Sammelrunde (R14-GL6-B11): the card and its mounted neighbours for the toolbar's side (read once when it is laid out)
  const cardId = card.id;
  const canvasOf = card.canvasId;
  const neighbours = useCallback(() => {
    const all = placeOthers.value;
    const own = all.find((o) => o.id === cardId);
    if (!own) return undefined;
    const kinds = useAppStore.getState().canvasCards.get(canvasOf);
    const near = all.filter((o) => o.id !== cardId).map((o) => ({ x: o.x, y: o.y, width: o.width, height: o.height, weight: kinds?.get(o.id)?.kind === 'image' ? TOOLBAR_IMAGE_WEIGHT : 1 }));
    return { self: own, others: near };
  }, [placeOthers, cardId, canvasOf]);
  const place = useMemo<ToolbarPlace | undefined>(() => (areaWidth ? { px, py, w, camX: placeCamX, camY: placeCamY, areaWidth, neighbours } : undefined), [px, py, w, placeCamX, placeCamY, areaWidth, neighbours]);
  // r14-gl6 Nachbesserung (R14-GL6-G2): the handle of the field written in the card – the face fills it, the toolbar with the
  // card's controls (above its ring) runs the field's tools through it
  const fieldHandle = useRef<MarkdownFieldHandle | null>(null);
  const onFieldHandle = useCallback((handle: MarkdownFieldHandle | null) => {
    fieldHandle.current = handle;
  }, []);
  // the press: pointer (page px) and the card's world place there; the last hit (snapped landing place)
  const downX = useSharedValue(0);
  const downY = useSharedValue(0);
  const startX = useSharedValue(card.x);
  const startY = useSharedValue(card.y);
  const hitX = useSharedValue(card.x);
  const hitY = useSharedValue(card.y);
  const isTouch = useSharedValue(0);
  // r14-pt (E26): where the hold lifted the card (page px) and how far the finger ever went from there
  const liftX = useSharedValue(0);
  const liftY = useSharedValue(0);
  const liftTravel = useSharedValue(0);
  const { vAt, vFrom, vTo, vOn, hAt, hFrom, hTo, hOn } = guides;
  const { lead: gLead, phase: gPhase, dx: gDx, dy: gDy, tx: gTx, ty: gTy } = group;
  const { on: zOn, hover: zHover, left: zLeft, top: zTop, width: zWidth, height: zHeight } = zone;

  // the store's place and size (load, undo, a sync, the commit of a drop or resize) – only while no gesture of this card runs
  const latest = useRef(card);
  const latestHeight = useRef(height);
  useLayoutEffect(() => {
    latest.current = card;
    latestHeight.current = height;
    if (phase.value === IDLE) {
      if (px.value !== card.x) px.value = card.x;
      if (py.value !== card.y) py.value = card.y;
    }
    if (resizing.value === 0) {
      if (w.value !== card.width) w.value = card.width;
      if (h.value !== height) h.value = height;
    }
  }, [card, height, phase, px, py, w, h, resizing]);

  // r14-gl6 (PW-7): a resize the store did not write (the same size on the grid, refused) leaves no pulled size behind – the store's
  // size again (its layout effect above would not run: nothing changed there)
  const { onResize: resizeInStore } = props;
  const onResize = useCallback(
    (cardId: Id, size: { width?: number; height?: number | null }) => {
      const answer = resizeInStore(cardId, size);
      if (!answer) return answer;
      return answer.then((wrote) => {
        if (!wrote && resizing.value === 0) {
          w.value = latest.current.width;
          h.value = latestHeight.current;
        }
        return wrote;
      });
    },
    [resizeInStore, resizing, w, h],
  );

  // after the landing: the store's place wins (a refused commit puts the card back where the store has it)
  const settledJs = useCallback(() => {
    const c = latest.current;
    if (px.value !== c.x) px.value = c.x;
    if (py.value !== c.y) py.value = c.y;
    onSettled(id);
  }, [id, onSettled, px, py]);

  // Esc, a second finger, a lost pointer: back to the place of the lift, nothing is written
  const cancelOnUI = useCallback(() => {
    'worklet';
    if (phase.value !== LIFTED) return;
    phase.value = RETURNING;
    vOn.value = 0;
    hOn.value = 0;
    zOn.value = 0;
    zHover.value = 0;
    overZone.value = 0;
    zoneLook.value = withSpring(0, SPRINGS.lift);
    if (gLead.value === id && gPhase.value === 1) gPhase.value = 3;
    const done = (finished?: boolean) => {
      'worklet';
      if (!finished || phase.value !== RETURNING) return;
      phase.value = IDLE;
      if (gLead.value === id) gPhase.value = 0;
      scheduleOnRN(settledJs);
    };
    px.value = withSpring(startX.value, SPRINGS.drop);
    py.value = withSpring(startY.value, SPRINGS.drop);
    lift.value = withSpring(0, SPRINGS.lift);
    tilt.value = withSpring(0, SPRINGS.tilt);
    settle.value = 0;
    settle.value = withSpring(1, SPRINGS.drop, done);
    scheduleOnRN(onRelease, id, 0, 0, 'cancelled', isTouch.value === 1, 0, 0);
  }, [id, onRelease, settledJs, phase, px, py, lift, tilt, settle, startX, startY, vOn, hOn, zOn, zHover, overZone, zoneLook, gLead, gPhase, isTouch]);

  // web: at once (gestures run on the JS thread there; scheduleOnUI waits for the next frame, and a release in the same frame as
  // Esc would land the card instead of taking it back – seen with Esc and the release 0 ms apart)
  const cancelFromJs = useCallback(() => (Platform.OS === 'web' ? cancelOnUI() : scheduleOnUI(cancelOnUI)), [cancelOnUI]);
  const liftJs = useCallback(() => onLift(id, cancelFromJs), [id, onLift, cancelFromJs]);
  // R13-Z0-B1 (native): the press reaches the JS side before the UI thread lifts the card
  const onPress = props.onPress;
  const pressJs = useCallback((down: boolean) => onPress?.(id, down), [id, onPress]);

  // P17B-B1: a second finger anywhere on the surface (the surface's pinch) cancels the lift; the pinch then zooms
  useAnimatedReaction(
    () => cancelLift.value,
    (now, prev) => {
      if (prev !== null && now !== prev && phase.value === LIFTED) cancelOnUI();
    },
  );

  // r13-gk4: the tool „Pfeil“ – a boolean per card (it renders each card once when the tool changes, never per frame).
  // Sammelrunde Los 1.0.2-D (R14-PT-B2): a card that has just appeared changes its gestures a frame later (toolGate)
  const [gate] = useState(() => createToolGate(() => useCanvasUi.getState().tool === 'arrow', useCanvasUi.subscribe, requestAnimationFrame));
  const arrow = useSyncExternalStore(gate.subscribe, gate.get, gate.get);

  const gestures = useMemo(() => {
    const begin = (absX: number, absY: number, touchPointer: boolean) => {
      'worklet';
      if (phase.value !== IDLE) return;
      downX.value = absX;
      downY.value = absY;
      startX.value = px.value;
      startY.value = py.value;
      hitX.value = px.value;
      hitY.value = py.value;
      isTouch.value = touchPointer ? 1 : 0;
    };
    const move = (absX: number, absY: number) => {
      'worklet';
      if (phase.value !== LIFTED) return;
      liftTravel.set(farthestTravel(liftTravel.value, absX - liftX.value, absY - liftY.value));
      const z = zoom.value;
      const raw = dragPosition({ x: startX.value, y: startY.value }, { x: downX.value, y: downY.value }, { x: absX, y: absY }, z);
      const all = others.value;
      const rest: CullCard[] = [];
      for (let i = 0; i < all.length; i++) {
        const o = all[i];
        // neither itself nor a card it carries along (their edges move with it)
        if (o.id !== id && (carried === '' || carried.indexOf(`|${o.id}|`) < 0)) rest.push(o);
      }
      const snap = snapPosition({ x: raw.x, y: raw.y, width: w.value, height: h.value }, rest, z, canvasAltHeld.value === 1);
      hitX.value = snap.x;
      hitY.value = snap.y;
      const held = heldPosition(raw, snap);
      px.value = held.x;
      py.value = held.y;
      if (gLead.value === id && gPhase.value === 1) {
        gDx.value = held.x - startX.value;
        gDy.value = held.y - startY.value;
      }
      const g = pickGuides(snap.guides);
      if (g.v) {
        vAt.value = g.v.at;
        vFrom.value = g.v.from;
        vTo.value = g.v.to;
      }
      if (g.h) {
        hAt.value = g.h.at;
        hFrom.value = g.h.from;
        hTo.value = g.h.to;
      }
      vOn.value = g.v ? 1 : 0;
      hOn.value = g.h ? 1 : 0;
      // the delete zone: the pointer in the surface's screen px
      const over = inDeleteZone({ x: absX - zLeft.value, y: absY - zTop.value }, zWidth.value, zHeight.value) ? 1 : 0;
      if (over !== overZone.value) {
        overZone.value = over;
        zHover.value = over;
        zoneLook.value = withSpring(over, SPRINGS.lift);
      }
    };
    const start = (absX: number, absY: number) => {
      'worklet';
      // a second finger is down (anywhere on the surface): no lift – the fingers pinch (P17B-B1)
      if (phase.value !== IDLE || (WEB_POINTERS && touchesDown.value > 1)) return;
      phase.value = LIFTED;
      liftX.set(absX);
      liftY.set(absY);
      liftTravel.set(0);
      lift.value = withSpring(1, SPRINGS.lift);
      zOn.value = 1;
      if (inGroup) {
        gLead.value = id;
        gDx.value = 0;
        gDy.value = 0;
        gPhase.value = 1;
      }
      scheduleOnRN(liftJs);
    };
    const release = (success: boolean, upX: number, upY: number) => {
      'worklet';
      if (phase.value !== LIFTED) return;
      if (!success) {
        cancelOnUI();
        return;
      }
      vOn.value = 0;
      hOn.value = 0;
      zOn.value = 0;
      const lead = gLead.value === id && gPhase.value === 1;
      if (overZone.value === 1) {
        // into the delete zone: shrink towards its centre and fade (Paket 5's vanish), then the surface takes the cards off
        phase.value = VANISHING;
        overZone.value = 0;
        zHover.value = 0;
        const z = zoom.value;
        const cx = camX.value + (zWidth.value / 2) / z;
        const cy = camY.value + (zHeight.value - 24 - 28) / z;
        if (lead) {
          gTx.value = cx;
          gTy.value = cy;
          gPhase.value = 4;
        }
        const done = (finished?: boolean) => {
          'worklet';
          if (!finished || phase.value !== VANISHING) return;
          scheduleOnRN(onRelease, id, 0, 0, 'removed', isTouch.value === 1, upX, upY);
        };
        px.value = withSpring(cx - w.value / 2, SPRINGS.vanish);
        py.value = withSpring(cy - h.value / 2, SPRINGS.vanish);
        tilt.value = withSpring(0, SPRINGS.tilt);
        vanish.value = withSpring(1, SPRINGS.vanish, done);
        return;
      }
      phase.value = LANDING;
      // r14-pt (E26, E61): held until it lifted and let go without moving – back to its own place (a snap the finger's tremble caught
      // is none), no undo entry, and its menu opens (the surface, outcome 'held'); not while its text or title is being written
      const held = liftReleaseOpensMenu(isTouch.value === 1 && !writeZone.value && !titleZone.value, true, liftTravel.value);
      const tx = held ? startX.value : hitX.value;
      const ty = held ? startY.value : hitY.value;
      if (lead) {
        gTx.value = tx - startX.value;
        gTy.value = ty - startY.value;
        gPhase.value = 2;
      }
      const done = (finished?: boolean) => {
        'worklet';
        if (!finished || phase.value !== LANDING) return;
        phase.value = IDLE;
        if (gLead.value === id && gPhase.value === 2) gPhase.value = 0;
        scheduleOnRN(settledJs);
      };
      px.value = withSpring(tx, SPRINGS.drop);
      py.value = withSpring(ty, SPRINGS.drop);
      lift.value = withSpring(0, SPRINGS.lift);
      tilt.value = withSpring(0, SPRINGS.tilt);
      settle.value = 0;
      settle.value = withSpring(1, SPRINGS.drop, done);
      const dx = tx - startX.value;
      const dy = ty - startY.value;
      scheduleOnRN(onRelease, id, dx, dy, held ? 'held' : dx === 0 && dy === 0 ? 'unchanged' : 'moved', isTouch.value === 1, upX, upY);
    };
    // the press: only while the card rests (a press during its landing waits for the next one); a second finger ends a hold
    const pressGuard = (mouse: boolean, zoned = true) => (e: { pointerType: PointerType; numberOfTouches: number; allTouches: { x: number; y: number }[] }, manager: { fail: () => void }) => {
      'worklet';
      const isMouse = WEB_POINTERS ? pressByMouse.value === 1 : e.pointerType === PointerType.MOUSE;
      const fingers = WEB_POINTERS ? touchesDown.value : e.numberOfTouches;
      // Gesture Handler's web keyboard manager presses a focused view with Enter and Space (PointerType.KEY): typing in a card's
      // field must never lift, drag or tap the card – the pinboard's keys are its own (canvasCommands)
      if (isMouse !== mouse || e.pointerType === PointerType.KEY || phase.value !== IDLE || e.numberOfTouches > 1 || fingers > 1) {
        manager.fail();
        return;
      }
      // r13-u3 requirement 5 (U-E8): while the text is written in the card a press on the text is the text's (a pull marks), one on
      // its head or edge band drags; its floating toolbar is neither. The press in card-local world units (the web reports screen px)
      const zone = zoned ? writeZone.value : null;
      const title = zoned ? titleZone.value : null;
      const t = e.allTouches[0];
      const s = WEB_POINTERS ? zoom.value : 1;
      if (zone && t && cardPressOwner(zone, t.x / s, t.y / s, w.value, h.value) !== 'card') manager.fail();
      // an item card's title that writes: a press exactly on its drawn lines is the text's (U-E8, as on the board)
      else if (title && t && titlePressOwner('writing', t.x / s, t.y / s, title) === 'text') manager.fail();
    };
    const lastTouch = (e: { allTouches: { absoluteX: number; absoluteY: number }[]; numberOfTouches: number }) => {
      'worklet';
      // a second finger on the card while it is held or lifted: cancel (Plan §5.6)
      if (e.numberOfTouches > 1 || (WEB_POINTERS && touchesDown.value > 1)) {
        if (phase.value === LIFTED) cancelOnUI();
        return;
      }
      const t = e.allTouches[0];
      if (t) move(t.absoluteX, t.absoluteY);
    };
    const build = (pan: PanGesture, mouse: boolean, zoned = true) =>
      pan
        .maxPointers(1)
        .onTouchesDown(pressGuard(mouse, zoned))
        .onBegin((e) => {
          'worklet';
          if (!WEB_POINTERS && phase.value === IDLE) scheduleOnRN(pressJs, true);
          begin(e.absoluteX, e.absoluteY, !mouse);
        })
        .onStart((e) => {
          'worklet';
          start(e.absoluteX, e.absoluteY);
        })
        .onUpdate((e) => {
          'worklet';
          move(e.absoluteX, e.absoluteY);
          if (phase.value === LIFTED) tilt.value = withSpring(tiltDeg(e.velocityX), SPRINGS.tilt);
        })
        .onTouchesMove(lastTouch)
        .onTouchesUp((e) => {
          'worklet';
          const t = e.changedTouches[0];
          if (t) move(t.absoluteX, t.absoluteY);
        })
        .onEnd((_e, success) => {
          'worklet';
          release(success, downX.value, downY.value);
        })
        .onFinalize(() => {
          'worklet';
          if (phase.value === LIFTED) cancelOnUI();
          // R13-Z0-B1 (native): a press that lifted nothing gives its connections back to the resting layer
          else if (!WEB_POINTERS && phase.value === IDLE) scheduleOnRN(pressJs, false);
        });
    const mousePan = build(Gesture.Pan().minDistance(GESTURE.mouseMinDistance).mouseButton(MouseButton.LEFT).activeCursor('grabbing').blocksExternalGesture(surfaceTap), true);
    // r14-gf2 (GF2 requirement 2): the hold lifts – natively the shared hold gesture, in the web Gesture Handler's own
    const touchPan = liftAfterHold(build(Gesture.Pan().blocksExternalGesture(surfacePan, surfaceTap).simultaneousWithExternalGesture(surfacePinch), false), GESTURE.holdMs, 'pinboard-card');
    const tap = Gesture.Tap()
      .maxDuration(60_000)
      .maxDistance(10)
      .mouseButton(MouseButton.LEFT)
      .enabled(!writing)
      .blocksExternalGesture(surfaceTap)
      .onEnd((e, success) => {
        'worklet';
        if (success && e.pointerType !== PointerType.KEY) scheduleOnRN(onTap, id, e.absoluteX, e.absoluteY, e.pointerType !== PointerType.MOUSE, e.y / Math.max(1, h.value));
      });
    // R13-U3-B6: the outer part of the drag band at touch while the text is written (WriteBandRing) – its hold drags the card like
    // the band inside. R13-U3-B12: its tap does nothing of its own (it only keeps the surface's tap away): like any tap beside the
    // card the focus leaves the field, the text is saved and read (U-E1 „Klick daneben speichert“) – only the band inside the card
    // keeps the writing (FaceFrame keeps the focus there)
    const ringPan = liftAfterHold(build(Gesture.Pan().blocksExternalGesture(surfacePan, surfaceTap).simultaneousWithExternalGesture(surfacePinch), false, false), GESTURE.holdMs, 'pinboard-ring');
    // r14-gf5 (requirement 8): the hold is the limit – held GESTURE.holdMs the ring lifts the card (ringPan), a longer press is no tap
    const ringTap = Gesture.Tap().maxDuration(GESTURE.holdMs).maxDistance(10).blocksExternalGesture(surfaceTap);
    // r13-gk4: in the tool the card's moving pans are left out – the card never moves there; a pull from its body is its pad's
    // (CanvasEdgeTools PullPad, over the card); the tap stays (a press beside the pad)
    return { card: arrow ? tap : Gesture.Race(mousePan, touchPan, tap), ring: Gesture.Race(ringPan, ringTap) };
  }, [id, carried, inGroup, writing, arrow, surfacePan, surfaceTap, surfacePinch, camX, camY, zoom, others, phase, px, py, w, h, lift, tilt, settle, vanish, downX, downY, startX, startY, hitX, hitY, isTouch, liftX, liftY, liftTravel, overZone, zoneLook, vAt, vFrom, vTo, vOn, hAt, hFrom, hTo, hOn, gLead, gPhase, gDx, gDy, gTx, gTy, zOn, zHover, zLeft, zTop, zWidth, zHeight, liftJs, settledJs, cancelOnUI, onRelease, onTap, writeZone, titleZone, pressJs]);

  const style = useAnimatedStyle(() => {
    const over = zoneLook.value;
    // one function with the ends of its connections (r13-z0: they sit at the sides of the card as drawn)
    const scale = liftedScale(lift.value, over, vanish.value);
    return {
      // R13-U3-B2: written in (R13-K1-B2: or its title edited) → above the others and their controls (CanvasCardControls: 3; its
      // own controls 5, hidden while it is lifted or lands – then WRITING_LIFT_Z, so the resting values 0 and WRITING_Z say „idle“)
      zIndex: raised.value === 1 ? (phase.value === IDLE ? WRITING_Z : WRITING_LIFT_Z) : phase.value === IDLE ? 0 : 1,
      width: w.value,
      height: h.value,
      opacity: (1 - (1 - GESTURE.deleteHoverOpacity) * over) * (1 - vanish.value),
      transform: [{ translateX: px.value }, { translateY: py.value }, { scale }, { rotateZ: `${tilt.value}deg` }],
    };
    // r13-z0: started again when the card joins a group – after FollowGroup's reactions, which write px and py while the group is
    // dragged, so the card is drawn in the same frame as its lead and the ends of its connections (Reanimated runs the mappers in
    // the order they started; a reaction declares no outputs)
  }, [inGroup]);
  const shadowStyle = useAnimatedStyle(() => ({ opacity: lift.value }));

  // the staged switch of the zoom level (faceQueue): the face keeps the previous level until its turn
  const [faceDetail, setFaceDetail] = useState(detail);
  useLayoutEffect(() => {
    if (faceDetail === detail) return;
    // cards in the visible part first (read from the camera now – no prop that would render the card while the view moves)
    const z = zoom.value;
    const vx = camX.value;
    const vy = camY.value;
    const inView = card.x < vx + zone.width.value / z && card.x + card.width > vx && card.y < vy + zone.height.value / z && card.y + height > vy;
    return requestFace(inView ? 0 : 1, () => setFaceDetail(detail));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the place is read when the level changes, not followed
  }, [detail, faceDetail]);

  // the fade (face) and „Ganz zeigen“ (controls) only while the face shows the full text
  const cut = props.overflows && faceDetail === 'full';

  // „Notiz: <Titel>“, „Dokument: <Titel>“, „Element: <Titel>, KW n“ (requirement 7): its own subscription, a rename renders this card
  const accessibleName = useAppStore((s) => {
    if (card.kind === 'item') {
      const item = s.items[card.refId];
      return cardAccessibleName('item', item?.title, item ? weekLabel(item.week) : undefined);
    }
    // r13-s6: an image card by its description (its alt text)
    if (card.kind === 'image') {
      const asset = s.assets.get(card.refId);
      return cardAccessibleName('image', asset ? asset.alt?.trim() || 'ohne Beschreibung' : undefined);
    }
    return cardAccessibleName(card.kind, s.docIndex.get(card.refId)?.title);
  });
  // web: role=button set on the element itself – RN-Web would render the role as a <button>, and a card holds text fields and
  // checkboxes (an interactive control inside a <button> is invalid HTML and lost to screen readers, as the board's CardView says)
  // (found by its data attribute: the gesture detector owns the element's ref)
  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    for (const el of document.querySelectorAll(`[data-canvascard="${CSS.escape(id)}"]`)) {
      el.setAttribute('role', 'button');
      el.setAttribute('aria-roledescription', 'Karte');
    }
  }, [id]);
  // r13-z0 (Z-E6): the live layer of the connections follows these values while this card moves
  useLayoutEffect(() => registerCardMotion(id, { px, py, w, h, lift, over: zoneLook, vanish }), [id, px, py, w, h, lift, zoneLook, vanish]);
  const a11y = Platform.OS === 'web'
    ? ({ 'aria-label': accessibleName, 'aria-current': props.primary ? 'true' : undefined, tabIndex: props.focused ? 0 : -1, onFocus: () => props.onFocusCard(id), dataSet: { canvascard: id, cardkind: card.kind, chosen: selected ? '1' : '0' } } as object)
    : // r14-gf13: natively the card keeps the open details overlay (keepOpen; the web's data-canvascard)
      { accessible: true, accessibilityRole: 'button' as const, accessibilityLabel: accessibleName, accessibilityState: { selected }, ...KEEP_OPEN_TOUCH };

  return (
    <>
      {/* below every card (R13-U3-B11): only on free space does a press reach it; the card itself, its floating toolbar and every
          neighbour lie above it */}
      {writing && props.touch ? <WriteBandRing gesture={gestures.ring} px={px} py={py} w={w} h={h} zoom={zoom} /> : null}
      <GestureDetector gesture={gestures.card}>
        <Animated.View style={[styles.card, style]} {...a11y}>
          <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: RADIUS.card, boxShadow: theme.c.shadowLift, pointerEvents: 'none' }, shadowStyle]} />
          <CanvasCardFace card={card} detail={faceDetail} theme={theme} density={density} whole={props.whole} cut={cut} measureKey={props.measureKey} frameHeight={faceDetail === 'preview' ? props.height : 0} editing={editing} editRequest={props.editRequest} editCaret={props.editCaret} editWord={props.editWord} onFieldHandle={onFieldHandle} onWriteZone={onWriteZone} titleZone={titleZone} />
        </Animated.View>
      </GestureDetector>
      <CanvasCardControls
        card={card}
        theme={theme}
        density={density}
        px={px}
        py={py}
        w={w}
        h={h}
        phase={phase}
        resizing={resizing}
        zoom={zoom}
        selected={selected}
        primary={props.primary}
        grips={props.grips}
        arrows={props.arrows}
        touch={props.touch}
        editing={editing}
        cut={cut}
        surfacePan={surfacePan}
        surfaceTap={surfaceTap}
        surfaceMarquee={props.surfaceMarquee}
        surfaceHold={props.surfaceHold}
        onResize={onResize}
        onBandTap={onTap}
        onResizing={props.onResizing}
        draft={props.draft}
        onMenu={props.onMenu}
        place={place}
        fieldHandle={fieldHandle}
      />
      {inGroup ? <FollowGroup id={id} px={px} py={py} w={w} h={h} phase={phase} lift={lift} vanish={vanish} group={group} onSettled={settledJs} /> : null}
    </>
  );
}

/**
 * A chosen card that moves with the lifted one (requirement 4 „Mehrfachauswahl zieht gemeinsam“): mounted only for cards chosen
 * together with others, so only they read the group's values (rule 3: no mapper of every card runs per drag frame). It follows
 * the lead's move from its own start, lands with it, goes back with it or vanishes into the delete zone with it.
 */
function FollowGroup({ id, px, py, w, h, phase, lift, vanish, group, onSettled }: { id: Id; px: SharedValue<number>; py: SharedValue<number>; w: SharedValue<number>; h: SharedValue<number>; phase: SharedValue<number>; lift: SharedValue<number>; vanish: SharedValue<number>; group: CanvasGroup; onSettled: () => void }) {
  const { lead, phase: gPhase, dx, dy, tx, ty } = group;
  const fromX = useSharedValue(0);
  const fromY = useSharedValue(0);
  useAnimatedReaction(
    () => (lead.value === id ? -1 : gPhase.value),
    (now, prev) => {
      if (now === prev || now < 0) return;
      if (now === 1 && phase.value === IDLE) {
        phase.value = GROUPED;
        fromX.value = px.value;
        fromY.value = py.value;
        lift.value = withSpring(1, SPRINGS.lift);
        return;
      }
      if (phase.value !== GROUPED) return;
      const done = (finished?: boolean) => {
        'worklet';
        if (!finished || phase.value !== GROUPED) return;
        phase.value = IDLE;
        scheduleOnRN(onSettled);
      };
      if (now === 2) {
        px.value = withSpring(fromX.value + tx.value, SPRINGS.drop, done);
        py.value = withSpring(fromY.value + ty.value, SPRINGS.drop);
        lift.value = withSpring(0, SPRINGS.lift);
      } else if (now === 3) {
        px.value = withSpring(fromX.value, SPRINGS.drop, done);
        py.value = withSpring(fromY.value, SPRINGS.drop);
        lift.value = withSpring(0, SPRINGS.lift);
      } else if (now === 4) {
        px.value = withSpring(tx.value - w.value / 2, SPRINGS.vanish);
        py.value = withSpring(ty.value - h.value / 2, SPRINGS.vanish);
        vanish.value = withSpring(1, SPRINGS.vanish);
      }
    },
  );
  useAnimatedReaction(
    () => (lead.value !== id && gPhase.value === 1 && phase.value === GROUPED ? { x: dx.value, y: dy.value } : null),
    (now) => {
      if (now === null) return;
      px.value = fromX.value + now.x;
      py.value = fromY.value + now.y;
    },
  );
  return null;
}

/** Touch target of the drag band of a card written in at touch, screen px (Touch-Ziele mindestens 44 px). */
export const TOUCH_BAND = 44;

/**
 * R13-U3-B6 (requirement 5 at touch): while a note's or a document's text is written in its card, its drag band inside is the
 * padding (12 world px – never over the text, which stays where it was read); at touch the band reaches on outside the card to a
 * target of TOUCH_BAND screen px all around (`max(0, 44 − 12 · zoom)` screen px beyond the edge). R13-U3-B11: it lies below every
 * card (RING_Z) – the card, its floating toolbar and size grip, and a neighbour 16 or 24 px away with its edge stay above it – so
 * only the part over free space takes presses: a hold drags the card (the card's own drag, `gesture`); a tap there is a tap beside
 * the card (R13-U3-B12: the writing is saved and read). Its size per zoom frame from single values, no render.
 */
function WriteBandRing({ gesture, px, py, w, h, zoom }: { gesture: ComposedGesture; px: SharedValue<number>; py: SharedValue<number>; w: SharedValue<number>; h: SharedValue<number>; zoom: SharedValue<number> }) {
  const ring = useAnimatedStyle(() => {
    const z = zoom.value;
    const out = Math.max(0, TOUCH_BAND - ESTIMATE.padding * z) / z;
    return { width: w.value + 2 * out, height: h.value + 2 * out, transform: [{ translateX: px.value - out }, { translateY: py.value - out }] };
  });
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.ring, ring]} {...RING_MARK} />
    </GestureDetector>
  );
}

const RING_MARK = (Platform.OS === 'web' ? { dataSet: { cardband: 'ring' } } : {}) as object;
/** R13-U3-B11: the ring's stacking – below every card at rest (0), so a neighbour's edge under it stays the neighbour's. */
const RING_Z = -1;

export const CanvasCardView = memo(CanvasCardViewImpl);

const styles = StyleSheet.create({
  // world units: the surface's transform scales it; no left/top – the position is the transform
  card: { position: 'absolute', left: 0, top: 0, borderRadius: RADIUS.card },
  // the ring of the card written in: below every card (R13-U3-B11), over free space only
  ring: { position: 'absolute', left: 0, top: 0, zIndex: RING_Z },
});
