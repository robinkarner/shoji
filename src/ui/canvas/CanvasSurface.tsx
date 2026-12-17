// The pinboard's surface (r12c/p17b requirements 1, 1b, 2, 4 to 7; KONZEPT-LEINWAND §4–§6): the table (`ground`) with a quiet
// dot grid and a world view inside whose transform – translateX, translateY, scale – comes from three SharedValues of the camera
// (core geometry: screen = (world − camera) × zoom; the world view is 0 × 0 at the top left, so its scale works about the
// world's origin). The cards lie in world units inside it. Moving and zooming the view writes only those three values: no React
// render per frame.
//
// Culling (requirement 1, culling.ts): only the cards within the visible part ± one screen are mounted, at most 150 (the dragged,
// chosen, focused and edited cards always). A reaction on the camera values (each taken one by one, rule 3) asks needsRecull in
// the worklet per frame – a few comparisons – and only when the view left the reserve it hands the camera to the JS side
// (scheduleOnRN), which computes the cards and mounts them in a transition: at most one render of the surface per change of the
// buffer, never one per frame. The semantic zoom level (autoSize cardDetail) changes only at the end of a zoom gesture or camera
// move; the cards then switch their faces staged (faceQueue: in view first, at most 8 ms of work per task).
//
// Gestures: touch – one finger pans (also when it starts on a card: the card's hold decides, CanvasCardView), two fingers zoom
// about their focal point (Gesture.Simultaneous of pan and pinch; a second finger cancels a lifted card, P17B-B1); mouse – the
// wheel pans (Shift sideways), Ctrl/Cmd+wheel zooms about the pointer (useCanvasWheel), the middle button and Space+drag pan, a
// drag on free space draws a marquee that chooses the cards it touches (Shift adds). A tap on free space lets go of the choice,
// a double tap there (and N) puts a new note at the pointer, in writing; a finger held there opens the menu of the free area, held on
// a card and let go without moving the card's menu (r14-pt, E61, E26). Every gesture reports its measuring window (canvasProbe).
// Camera moves (requirement 2 „Kamerafahrten“): fit, the zoom menu, the keys, goToCard, an undone card outside the view, a focus
// change by Tab and freeing a chosen card from under the details panel fly as ONE spring (SPRINGS.camera) of a parameter t that
// interpolates the view's centre linearly and the zoom geometrically – a zoom about the centre keeps its centre in every frame;
// Reduced Motion: 120 ms linear. A click or tap never moves the camera.
// The view is remembered per pinboard on this device (canvasViewStore, 300 ms after a gesture or move ended); a pinboard without
// one, and every pinboard after an import, „Alles löschen“ or test data, starts fitted to all its cards (P17B-B3).
// r12c/p17c: „Anzeigen“ in the toast of „Auf Pinnwand legen …“ (another view) asks for a card (requestCardShow); once this surface
// stands on that pinboard – visible, laid out, its remembered view placed – the camera flies to it (goToCard) and frees it from
// under the panel like a chosen card. The surface's size is remembered for placements from other views (rememberSurfaceSize).
// Element-Leiste rechts (N083 V389, N095 V408; r13-g7, G7-E1 to E3): the details panel stands over the surface's right edge
// like the board's and the calendar's – the freeing after a click and „Anzeigen“ use the one rule (cameraBesidePanel with the
// panel's end place, panelNow): a card more than half under it ends with its right edge 24 px left of it.
// r13-kl1 (KL1-E1): the side is the device's choice (right by default); panelNow reads it at the moment of the call – on the left the
// rule of 17b (cameraBesidePanel mirrored).

import { memo, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, PixelRatio, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, MouseButton, PointerType } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, Easing, type SharedValue, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { Trash2 } from 'lucide-react-native';
import Svg, { Circle, Defs, Pattern, Rect as SvgRect } from 'react-native-svg';

import { CARD_SIZES, type CardDetail, cardDetail, cardHeight, textCut } from '@/core/canvas/autoSize';
import { cameraBesidePanel, cameraShowing, PANEL_GAP, type PanelSpan, startCamera } from '@/core/canvas/camera';
import { ARROW_BOTTOM, ARROW_RIGHT, cardTapAction, pixelSnap, writesInCard } from '@/core/canvas/cardTap';
import { CULL_MAX, cullBasis, type CullCard, cullCards, cullRect, needsRecull } from '@/core/canvas/culling';
import { deleteZoneRect } from '@/core/canvas/deleteZone';
import { freeAreaCentre } from '@/core/canvas/imageDrop';
import { draftGeometry, EDGE_HIT_MOUSE, EDGE_HIT_TOUCH, edgeAccessibleName, edgeGeometry, edgeSidesOf, rectIndexAt } from '@/core/canvas/edges';
import { type Camera, panBy, type Rect, rectsMeet, screenToWorld, worldToScreen } from '@/core/canvas/geometry';
import { pinchCamera, WHEEL_SETTLE_MS } from '@/core/canvas/gestures';
import { cardsInRect, marqueeTouches, noteFromMarquee, readingOrder, rectBetween, selectionAnnouncement, toggledSelection } from '@/core/canvas/selection';
import { byZ } from '@/core/canvas/zOrder';
import type { CanvasCard, Id } from '@/core/domain/types';
import { HOLD_SLOP } from '@/core/physics/holdPress';
import { MENU_HOLD_MS, SPRINGS } from '@/core/physics/springs';
import { useRenderProbe } from '@/dev/renderProbe';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { PLUS_SIGN_PX, plusGlyph } from '@/ui/common/PlusSign';
import type { MenuAnchor } from '@/ui/common/ContextMenu';
import { isTouchPointer } from '@/ui/common/IconButton';
import { phoneLayoutNow, usePhoneLayout, useSafeInsets } from '@/ui/common/usePhoneLayout';
import { bottomIslandsReach } from '@/core/canvas/islands';
import { menuRoomOf } from '@/core/layout/menuPlacement';
import { subscribeTitleMetrics } from '@/ui/common/measureText';
import { NO_OUTLINE } from '@/ui/common/platformProps';
import { DOUBLE_TAP_MS, registerTap } from '@/ui/common/tapSequence';
import { setNextToastClear } from '@/ui/common/toastInset';
import { currentInputOrigin, useGestureKeyLock } from '@/ui/common/useKeyboardShortcuts';
import { modifiersAtPress, shiftKeyAtPress } from '@/ui/drag/modifierKeys';
import { panelWidthNow } from '@/ui/inspector/useSidePanel';
import { useAppStore } from '@/ui/state/appStore';
import { onCanvasHistory } from '@/ui/state/canvasSlice';
import { useDensity } from '@/ui/state/density';
import { selectionEdgeNow } from '@/ui/state/panelSidePref';
import { usePanelWidthPref } from '@/ui/state/panelWidthPref';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { clearEstimates, estimatedHeight, heightKey, measuredHeight, useCardHeights } from './cardHeights';
import { contentVersion, estimateOf } from './cardRects';
import { cardWriteMaxNow, useCardWriteMax } from './cardWidthLimit';
import { imageTitle } from './CanvasCardFace';
import { type CanvasGroup, type CanvasGuides, CanvasCardView, type CanvasZone, type ReleaseOutcome } from './CanvasCardView';
import {
  canvasHost,
  cardShowPending,
  cardTitleOf,
  chooseEdge,
  chooseNone,
  connectCards,
  connectModeTap,
  connectToNewNoteAt,
  createNoteAt,
  doubleAction,
  EDGE_TAP_PREFIX,
  FREE_TAP_ID,
  onCardShowRequest,
  openFreeMenu,
  removeFromCanvas,
  runCanvasCommand,
  setCanvasHost,
  takeCardShow,
} from './canvasActions';
import { controlsAt } from './CanvasCardControls';
import { ConnectHint, EDGE_FIELD_HALF, EdgeChoice, edgeChoiceHit, edgeFieldAt, finishLabelEdit } from './CanvasEdgeChoice';
import { type EdgeDraft, EdgeDraftLayer, useDraftValues } from './CanvasEdgeTools';
import { subscribeCanvasCommands } from './canvasCommands';
import { openCanvasPicker } from './canvasPicker';
import { CanvasIslands } from './CanvasToolbar';
import { activeCanvasDrag, beginCanvasDrag, endCanvasDrag, releaseCanvasDrag, useCanvasDragLock, watchCanvasAlt } from './canvasDrag';
import { CanvasEdgeLayer, CanvasEdgeLive, edgeAtWorld } from './CanvasEdges';
import { CanvasImagePlaceholders } from './CanvasImagePlaceholders';
import { useImagePlaceholders } from './imagePlaceholders';
import { clearMovingCards, setEdgeScene, setMovingCards, settleMovingCard } from './edgeMotion';
import { pressByMouse, touchesDown, watchCanvasPointers } from './canvasPointer';
import { useCanvasDom } from './useCanvasDom';
import {
  canvasGestureEnd,
  type CanvasGestureKind,
  canvasGestureSettled,
  canvasGestureStart,
  noteCanvasCommit,
  noteMountChange,
  noteRecull,
  noteStageChange,
  registerCanvasSurface,
  runningCanvasGesture,
} from './canvasProbe';
import { primaryCard, useCanvasUi, writesText } from './canvasUi';
import { loadCanvasView, saveCanvasView, useCanvasView } from './canvasViewStore';
import { rememberSurfaceSize } from './placeOnCanvas';
import { noteHitAt, noteHitForDouble, rememberNoteTap } from './noteCaret';
import { useCanvasWheel } from './useCanvasWheel';
import { useWritingCamera } from './useWritingCamera';

const NO_CARDS: ReadonlyMap<Id, CanvasCard> = new Map();
const FREE = FREE_TAP_ID;
const WEB = Platform.OS === 'web';

/**
 * r13-u3: the content version of the card written in place – its writer's height stays under one key while it is written; r13-g1:
 * one key per writing (`writing-<session>`), so the writer of an earlier writing (another height, another field) is never read.
 */
const WRITING = 'writing';

/**
 * Web: animated views get their style inline (Reanimated), where RN-Web drops `pointerEvents` – the layers that must not take a
 * press (the controls' frame over a card, the guides, the marquee, the grid, the delete zone) say so in one style rule by their
 * data attributes; the controls' grips and „⋯“ take presses again (the checkbox's own box-none frame does that for itself).
 */
let canvasCssAdded = false;
function ensureCanvasCss(): void {
  if (canvasCssAdded || !WEB || typeof document === 'undefined') return;
  canvasCssAdded = true;
  const style = document.createElement('style');
  style.textContent =
    '[data-cardcontrols], [data-canvasguide], [data-canvasmarquee], [data-marqueenote], [data-canvasgrid], [data-canvaszone], [data-canvassketch], [data-edgedraft] { pointer-events: none !important; }\n' +
    '[data-cardcontrols] [data-grip], [data-cardcontrols] [data-cardmenu], [data-cardcontrols] [data-edgepoint], [data-cardcontrols] [data-pullpad], [data-cardcontrols] [data-cardtoolbar] { pointer-events: auto !important; }\n' +
    // R14-PW-B1, -G1: Chrome's touch adjustment hands a finger's press to the nearest node that „responds to a tap“ (a listener of
    // its own for clicks, focusable, or a style for :active or :hover) – a grip band is none of them (Gesture Handler's pointer
    // listeners do not count), so a
    // finger on an item card's right pill went to its checkbox 6 px away and the card did not widen (measured at 820 and 1180 touch).
    // An :active style makes the band such a node: a press inside it stays its own. Nothing to see; no text is marked while pulled.
    '[data-cardcontrols] [data-grip]:active { user-select: none; -webkit-user-select: none; }\n' +
    // r14-pw (E27, the rule of r12fs/fs10 requirement 6): a size pill grows from 24 to 32 screen px while the mouse is on its band
    // piece (the pill is its child) – CSS, no render. In the middle of the edge it grows both ways (the margin keeps its middle),
    // beside the middle towards the corner; its max size (inline) keeps it on the ring's straight part
    '[data-grippill] { transition: height 120ms ease-out, width 120ms ease-out, margin 120ms ease-out; }\n' +
    '@media (hover: hover) { [data-grip="width"]:hover > [data-grippill="width"] { height: 32px !important; } [data-grip="width"]:hover > [data-grippill="width"][data-pillat="middle"] { margin-top: -4px; } [data-grip="height"]:hover > [data-grippill="height"] { width: 32px !important; } [data-grip="height"]:hover > [data-grippill="height"][data-pillat="middle"] { margin-left: -4px; } }\n' +
    '@media (prefers-reduced-motion: reduce) { [data-grippill] { transition: none; } }\n' +
    // r13-z0: a connection point's dot grows from 12 to 14 screen px under the mouse (CSS, no render; scaled about its middle)
    '[data-edgedot] { transition: width 120ms ease-out, height 120ms ease-out, border-radius 120ms ease-out; }\n' +
    '@media (hover: hover) { [data-edgepoint]:hover > [data-edgedot] { width: 14px !important; height: 14px !important; border-radius: 7px !important; } }\n' +
    '@media (prefers-reduced-motion: reduce) { [data-edgedot] { transition: none; } }\n' +
    // r13-gk4 (SPEZ §6.4 „Zeiger: Fadenkreuz“): in the tool „Pfeil“ the crosshair over the cards too (the surface carries the mark)
    '[data-canvastool="arrow"] [data-canvascard], [data-canvastool="arrow"] [data-canvascard] * { cursor: crosshair !important; }';
  document.head.appendChild(style);
}

const sameIds = (a: readonly Id[], b: readonly Id[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * r13-u3 (U-E1 „Kästchen und Links behalten ihren Tipp“): the tap lands on a checkbox or a link in a card's text (web, read from
 * the page at the tap's point) – it ticks or follows, it does not start the writing.
 */
function pressOnControl(x: number, y: number): boolean {
  if (!WEB || typeof document === 'undefined' || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const el = document.elementFromPoint(x, y);
  return !!el?.closest('input, a[href], [role="checkbox"], [role="link"]');
}

/**
 * r14-gl6 Nachbesserung: the tap lands on the floating toolbar of a card written in (CanvasWriteToolbar, web) – its buttons, never
 * a tap on free space that would end the writing (the touch's toolbar is wider than a note and reaches past the band beside it).
 */
function pressOnWriteToolbar(x: number, y: number): boolean {
  if (!WEB || typeof document === 'undefined' || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  return !!document.elementFromPoint(x, y)?.closest('[data-cardtoolbar]');
}

/**
 * Esc during a card drag cancels it; every other key rests meanwhile (as for the board's drag). Memo without props: it renders
 * for the lift and the release only, never with the surface.
 */
const CanvasDragLock = memo(function CanvasDragLock() {
  useRenderProbe('CanvasDragLock');
  const cancel = useCanvasDragLock((s) => s.cancel);
  useGestureKeyLock(cancel !== null, () => cancel?.());
  return null;
});

export interface CanvasSurfaceProps {
  canvasId: Id;
  /** The routed selection (?card=, the panel; below 768 px the route of the card's target). */
  select: (id?: Id) => void;
}

interface Mounted {
  ids: readonly Id[];
  /** The world rectangle of the last culling (the dot grid covers it). */
  area: Rect;
}

/**
 * The cards of the culling's rectangle that are not mounted (P17B-B2: at 25 % more than 150 cards lie in view; and the cards a
 * culling mounts anew until their transition has committed): drawn as plain shapes in one layer below the cards, so no place
 * where the store has a card stays empty (V144). Its own small store: set at once with each culling (not in the transition), it
 * renders only the layer, never the surface.
 */
const useSketch = create<{ cards: readonly CullCard[] }>(() => ({ cards: [] }));

const NO_AREA: Rect = { x: 0, y: 0, width: 0, height: 0 };
const GUIDE_MARK = (WEB ? { dataSet: { canvasguide: '1' } } : {}) as object;
const MARQUEE_MARK = (WEB ? { dataSet: { canvasmarquee: '1' } } : {}) as object;
/** r13-pw1: web mark of the outline of the note an empty marquee becomes (tests). */
const MARQUEE_NOTE_MARK = (WEB ? { dataSet: { marqueenote: '1' } } : {}) as object;
/** The selection frame's line (px); R13-PW1-V2: the note's preview stands inside it. */
const MARQUEE_EDGE = 1;

export function CanvasSurface({ canvasId, select }: CanvasSurfaceProps) {
  useRenderProbe('CanvasSurface');
  // U-ABN-1: the gesture record counts the surface's commits beside its renders (canvasProbe.ts)
  useLayoutEffect(() => {
    noteCanvasCommit('CanvasSurface');
  });
  const theme = useTheme();
  const density = useDensity();
  const sceneActive = useViewSceneActive();
  const { width: windowWidth } = useWindowDimensions();
  // r14-fo (E11): the phone's operation (no panel, a tap opens the page) also across below 500 px high
  const phone = usePhoneLayout();
  const touch = isTouchPointer();
  // R14-MF-B1: the islands at the bottom stand this far above the safe area (a card menu that fits above them stays above them)
  const safeBottom = useSafeInsets().bottom;
  const reducedMotion = useReducedMotion();
  const ready = useAppStore((s) => s.ready);
  const cardsMap = useAppStore((s) => s.canvasCards.get(canvasId)) ?? NO_CARDS;
  const sorted = useMemo(() => [...cardsMap.values()].sort(byZ), [cardsMap]);
  // r13-u3: the card whose text is written in it (a note or a document): it is as high as its writer – one height key for the whole
  // writing (WRITING), so an autosave (a new revision) never drops the writer's measurement for an estimate in between
  const writingId = useCanvasUi((s) => (writesText(s.editing?.kind) ? s.editing?.id : undefined));
  // r13-g1 (G1-E1): the writing's own height key and the card's height before it began (it never gets lower meanwhile)
  const writingKey = useCanvasUi((s) => (writesText(s.editing?.kind) ? `${WRITING}-${s.editing?.session ?? 0}` : WRITING));
  const writeFrom = useCanvasUi((s) => (writesText(s.editing?.kind) ? s.editing?.from : undefined));
  // P17B-B4: per store change only a version string per card (a title, a revision); heights are computed when one changes, and
  // each estimate once per content version and width (cardHeights)
  const versions = useAppStore(useShallow((s) => sorted.map((c) => (c.id === writingId ? writingKey : contentVersion(c, s)))));
  const measuredVersion = useCardHeights((s) => s.version);
  const shownWhole = useCanvasUi((s) => s.shownWhole);
  // r14-gl5 Sammelrunde (PW-10): the content height each card was drawn with last, and the cards whose width a pull just changed –
  // until the text is measured at the new width such a card keeps that height (never the estimate in between): one change after
  // the release instead of two (estimate, then measurement)
  const drawnContent = useRef(new Map<Id, number>());
  const resizeHold = useRef(new Map<Id, number>());
  const { rects, keys, overflows } = useMemo(() => {
    const s = useAppStore.getState();
    const keyList: string[] = [];
    const overflowList: boolean[] = [];
    const list = sorted.map((c, i) => {
      const key = heightKey(c.id, versions[i] ?? '', c.width, density);
      keyList.push(key);
      const measured = measuredHeight(key);
      const whole = shownWhole.has(c.id);
      const writing = c.id === writingId;
      const held = resizeHold.current.get(c.id);
      const holding = held !== undefined && measured === undefined && !writing;
      if (held !== undefined && !holding) resizeHold.current.delete(c.id);
      // r13-g1: until its writer is measured, the card written in keeps its height from before (never the text's estimate)
      const content = measured ?? (writing && writeFrom !== undefined ? writeFrom : holding ? held : estimatedHeight(key, () => estimateOf(c, s)));
      drawnContent.current.set(c.id, content);
      const height = cardHeight(c, content, { density, full: whole, writing, start: writing ? writeFrom : undefined });
      // a document whose measured text runs past the height it shows (r13-g1 N1: a fixed height above the text shows it all): the
      // fade and „Ganz zeigen“ – one source for the face's fade and the button beside the gesture area (P17C-F1); never while
      // it is written (its field scrolls)
      overflowList.push(textCut(c, measured, height, { whole, writing }));
      return { id: c.id, x: c.x, y: c.y, width: c.width, height };
    });
    return { rects: list, keys: keyList, overflows: overflowList };
    // measuredVersion: a measurement arrived (the maps behind measuredHeight changed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, versions, density, measuredVersion, shownWhole, writingId, writeFrom]);
  const indexOf = useMemo(() => new Map(rects.map((r, i) => [r.id, i])), [rects]);
  // r14-pw (E27, requirement 1): the sides of each card where a connection begins or ends as drawn – its size pills leave their
  // middles free. Computed when cards, their heights or the connections change (a drop, a measurement), never per drag frame; a card
  // gets a number, so only a card whose sides changed renders
  const edgesHere = useAppStore((s) => s.canvasEdges.get(canvasId));
  const edgeSides = useMemo(() => edgeSidesOf(edgesHere?.values() ?? [], (id) => rects[indexOf.get(id) ?? -1]), [edgesHere, rects, indexOf]);
  // r14-pw (E28 (2)): a note drawn as a marquee is at most the write limit of a note wide
  const noteMax = useCardWriteMax('note');

  // camera: the world point at the top left and the zoom; the area's size; the view of the last culling
  const camX = useSharedValue(0);
  const camY = useSharedValue(0);
  const camZ = useSharedValue(1);
  const vw = useSharedValue(0);
  const vh = useSharedValue(0);
  const basisX = useSharedValue(0);
  const basisY = useSharedValue(0);
  const basisW = useSharedValue(0);
  const basisH = useSharedValue(0);
  const others = useSharedValue<CullCard[]>([]);
  const vAt = useSharedValue(0);
  const vFrom = useSharedValue(0);
  const vTo = useSharedValue(0);
  const vOn = useSharedValue(0);
  const hAt = useSharedValue(0);
  const hFrom = useSharedValue(0);
  const hTo = useSharedValue(0);
  const hOn = useSharedValue(0);
  const guides = useMemo<CanvasGuides>(() => ({ vAt, vFrom, vTo, vOn, hAt, hFrom, hTo, hOn }), [vAt, vFrom, vTo, vOn, hAt, hFrom, hTo, hOn]);
  const gLead = useSharedValue('');
  const gPhase = useSharedValue(0);
  const gDx = useSharedValue(0);
  const gDy = useSharedValue(0);
  const gTx = useSharedValue(0);
  const gTy = useSharedValue(0);
  const group = useMemo<CanvasGroup>(() => ({ lead: gLead, phase: gPhase, dx: gDx, dy: gDy, tx: gTx, ty: gTy }), [gLead, gPhase, gDx, gDy, gTx, gTy]);
  const zOn = useSharedValue(0);
  const zHover = useSharedValue(0);
  const zLeft = useSharedValue(0);
  const zTop = useSharedValue(0);
  const zone = useMemo<CanvasZone>(() => ({ on: zOn, hover: zHover, left: zLeft, top: zTop, width: vw, height: vh }), [zOn, zHover, zLeft, zTop, vw, vh]);
  const cancelLift = useSharedValue(0);
  const spaceHeld = useSharedValue(0);
  // the marquee (world units)
  const mOn = useSharedValue(0);
  const mX0 = useSharedValue(0);
  const mY0 = useSharedValue(0);
  const mX1 = useSharedValue(0);
  const mY1 = useSharedValue(0);
  // r13-pw1 (PW1-E4): 1 = an empty marquee makes no note now (the target mode of „Verbinden mit …“, the mode „Auswählen“)
  const mNoteOff = useSharedValue(0);
  // r13-gk4: 1 = the tool „Pfeil“ is on – the left button on free space moves the view (no marquee: in the tool nothing is chosen)
  const arrowOn = useSharedValue(0);
  // a camera move: t from 0 to 1, the view's centre and zoom at both ends
  const flight = useSharedValue(0);
  const flying = useSharedValue(0);
  const fCx0 = useSharedValue(0);
  const fCy0 = useSharedValue(0);
  const fZ0 = useSharedValue(1);
  const fCx1 = useSharedValue(0);
  const fCy1 = useSharedValue(0);
  const fZ1 = useSharedValue(1);

  const [mounted, setMounted] = useState<Mounted>({ ids: [], area: NO_AREA });
  const [detail, setDetail] = useState<CardDetail>('full');
  const [viewReady, setViewReady] = useState(false);
  const mountedRef = useRef<readonly Id[]>([]);
  const areaRef = useRef<Rect>(NO_AREA);
  const rectsRef = useRef(rects);
  /** The height keys in the order of rectsRef (the test hook asks which cards are measured). */
  const keysRef = useRef(keys);
  const detailRef = useRef<CardDetail>('full');
  const stagePending = useRef(false);
  const surfaceRef = useRef<View>(null);
  const canvasRef = useRef(canvasId);
  const resets = useCanvasView((s) => s.resets);
  const fitPending = useRef(true);
  const shownCanvas = useRef<Id | null>(null);
  const userMoved = useRef(false);

  // the choice (canvasUi): what the cards show; the culling keeps them mounted
  const selected = useCanvasUi((s) => s.selected);
  const editing = useCanvasUi((s) => s.editing);
  const focusId = useCanvasUi((s) => s.focusId);
  const selectMode = useCanvasUi((s) => s.selectMode);
  const sizing = useCanvasUi((s) => s.sizing);
  const primary = primaryCard(selected);
  const keep = useMemo(() => {
    const k = [...selected];
    if (focusId) k.push(focusId);
    if (editing) k.push(editing.id);
    return k;
  }, [selected, focusId, editing]);
  const keepRef = useRef(keep);

  const persist = useCallback(() => {
    saveCanvasView(canvasRef.current, { x: camX.value, y: camY.value, zoom: camZ.value });
  }, [camX, camY, camZ]);

  /** The zoom level after a gesture or move (one render of every mounted card, staged by faceQueue). */
  const applyLevel = useCallback((zoom: number): boolean => {
    const level = cardDetail(zoom);
    if (level === detailRef.current) return false;
    detailRef.current = level;
    stagePending.current = true;
    startTransition(() => setDetail(level));
    return true;
  }, []);

  /** Places the camera at once (no move): a remembered view or the fit. */
  const place = useCallback(
    (cam: Camera) => {
      flying.value = 0;
      cancelAnimation(flight);
      camX.value = cam.x;
      camY.value = cam.y;
      camZ.value = cam.zoom;
      applyLevel(cam.zoom);
    },
    [camX, camY, camZ, flight, flying, applyLevel],
  );

  /**
   * The view of a pinboard shown for the first time or after a rebuild (no remembered view): the start view (r12fs/fs10
   * requirement 5 – „Einpassen“ while it stays readable, else 100 % on the phone, 80 % from 768 px at the top-left card corner).
   */
  const startNow = useCallback(() => {
    const width = vw.value;
    const height = vh.value;
    if (width <= 0 || height <= 0) return;
    fitPending.current = false;
    // R14-FO-B2: the margins of the phone's operation (no island at the top-left corner across either) – read now, so a turn of
    // the window does not renew this callback (its effects would place the start view again)
    place(startCamera(rectsRef.current, { width, height }, phoneLayoutNow()));
    persist();
  }, [vw, vh, place, persist]);

  /** The JS side of the culling: the cards for this view; a transition mounts them when the set changed. */
  const recull = useCallback((x: number, y: number, zoom: number, width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    noteRecull();
    const keepNow = [...keepRef.current];
    const dragged = activeCanvasDrag();
    if (dragged) keepNow.push(dragged);
    const ids = cullCards(rectsRef.current, { x, y, zoom }, { width, height }, CULL_MAX, keepNow);
    const area = cullRect({ x, y, zoom }, { width, height });
    // drawn at once (P17B-B2): every card of the area that is not mounted now and stays mounted – the cards over the budget and
    // the ones mounted anew by this culling until their transition commits (below the real cards they are hidden)
    const before = new Set(mountedRef.current);
    const stays = new Set(ids.filter((id) => before.has(id)));
    const sketch = rectsRef.current.filter((c) => !stays.has(c.id) && rectsMeet(c, area));
    const prev = useSketch.getState().cards;
    if (sketch.length !== prev.length || sketch.some((c, i) => c !== prev[i])) useSketch.setState({ cards: sketch });
    if (sameIds(ids, mountedRef.current)) {
      // the grid follows the reserve even when the cards stay the same: a change of the buffer as well (one render, no card)
      if (areaRef.current.x === area.x && areaRef.current.y === area.y && areaRef.current.width === area.width) return;
      areaRef.current = area;
      noteMountChange(0);
      startTransition(() => setMounted((m) => ({ ids: m.ids, area })));
      return;
    }
    noteMountChange(ids.filter((id) => !before.has(id)).length);
    mountedRef.current = ids;
    areaRef.current = area;
    startTransition(() => setMounted({ ids, area }));
  }, []);

  // per frame in the worklet: only the question whether the view left the reserve; the culling itself runs on the JS side
  useAnimatedReaction(
    () => {
      const w = vw.value;
      const h = vh.value;
      if (w <= 0 || h <= 0) return 0;
      const prev = basisW.value > 0 ? { cx: basisX.value, cy: basisY.value, width: basisW.value, height: basisH.value } : undefined;
      return needsRecull(prev, { x: camX.value, y: camY.value, zoom: camZ.value }, { width: w, height: h }) ? 1 : 0;
    },
    (need) => {
      if (need !== 1) return;
      const cam = { x: camX.value, y: camY.value, zoom: camZ.value };
      const size = { width: vw.value, height: vh.value };
      const b = cullBasis(cam, size);
      basisX.value = b.cx;
      basisY.value = b.cy;
      basisW.value = b.width;
      basisH.value = b.height;
      scheduleOnRN(recull, cam.x, cam.y, cam.zoom, size.width, size.height);
    },
  );

  // a camera move: t drives the view's centre (linear) and the zoom (geometric) – every frame of a zoom about the centre keeps it
  useAnimatedReaction(
    () => flight.value,
    (t) => {
      if (flying.value !== 1) return;
      const z = fZ0.value * Math.pow(fZ1.value / fZ0.value, t);
      const cx = fCx0.value + (fCx1.value - fCx0.value) * t;
      const cy = fCy0.value + (fCy1.value - fCy0.value) * t;
      camZ.value = z;
      camX.value = cx - vw.value / 2 / z;
      camY.value = cy - vh.value / 2 / z;
    },
  );

  const flightEnded = useCallback(() => {
    persist();
    applyLevel(camZ.value);
  }, [persist, applyLevel, camZ]);

  /** A programmatic camera move (requirement 2): one spring, Reduced Motion 120 ms linear; a gesture stops it. */
  const flyTo = useCallback(
    (target: Camera) => {
      const w = vw.value;
      const h = vh.value;
      if (w <= 0 || h <= 0) return;
      cancelAnimation(flight);
      const z0 = camZ.value;
      fZ0.value = z0;
      fCx0.value = camX.value + w / 2 / z0;
      fCy0.value = camY.value + h / 2 / z0;
      fZ1.value = target.zoom;
      fCx1.value = target.x + w / 2 / target.zoom;
      fCy1.value = target.y + h / 2 / target.zoom;
      flying.value = 1;
      flight.value = 0;
      const done = (finished?: boolean) => {
        'worklet';
        if (!finished) return;
        // the end stands exactly on the target (the reaction may not see the spring's last value: flying ends in the same frame)
        const z = fZ1.value;
        camZ.value = z;
        camX.value = fCx1.value - vw.value / 2 / z;
        camY.value = fCy1.value - vh.value / 2 / z;
        flying.value = 0;
        scheduleOnRN(flightEnded);
      };
      flight.value = reducedMotion ? withTiming(1, { duration: 120, easing: Easing.linear }, done) : withSpring(1, SPRINGS.camera, done);
    },
    [vw, vh, camX, camY, camZ, flight, flying, fZ0, fCx0, fCy0, fZ1, fCx1, fCy1, reducedMotion, flightEnded],
  );

  // r13-z0: what the resting layer of the connections draws from – set in the commit (the web draws it right there, outside React)
  useLayoutEffect(() => {
    setEdgeScene({ canvasId, rects });
  }, [canvasId, rects]);
  useLayoutEffect(() => {
    setEdgeScene({ area: mounted.area });
  }, [mounted.area]);
  useLayoutEffect(() => {
    setEdgeScene({ labels: detail !== 'title' });
  }, [detail]);

  // the cards changed (a move, a new card, another data set): cull again for the current view
  useLayoutEffect(() => {
    rectsRef.current = rects;
    keysRef.current = keys;
    keepRef.current = keep;
    const width = vw.value;
    const height = vh.value;
    if (width <= 0 || height <= 0) return;
    if (fitPending.current && rects.length > 0 && shownCanvas.current === canvasId) startNow();
    recull(camX.value, camY.value, camZ.value, width, height);
  }, [rects, keys, keep, recull, startNow, camX, camY, camZ, vw, vh, canvasId]);

  // a rebuild of the data set (import, „Alles löschen“, test data): every remembered view is gone – the start view again (P17B-B3, r12fs/fs10)
  useLayoutEffect(() => {
    if (resets === 0) return;
    fitPending.current = true;
    userMoved.current = false;
    if (rectsRef.current.length > 0) startNow();
  }, [resets, startNow]);

  // the pinboard shown (first visit, another pinboard chosen): its remembered view, else the start view
  useEffect(() => {
    canvasRef.current = canvasId;
    let alive = true;
    void loadCanvasView(canvasId).then((view) => {
      if (!alive) return;
      shownCanvas.current = canvasId;
      if (view && !userMoved.current) {
        fitPending.current = false;
        place(view);
      } else if (!view) {
        fitPending.current = true;
        if (rectsRef.current.length > 0 || ready) startNow();
      }
      setViewReady(true);
      const width = vw.value;
      const height = vh.value;
      if (width > 0 && height > 0) recull(camX.value, camY.value, camZ.value, width, height);
      showPendingRef.current();
    });
    return () => {
      alive = false;
    };
  }, [canvasId, place, startNow, recull, ready, camX, camY, camZ, vw, vh]);

  // the mounted cards' rectangles: what a dragged card catches (the cards in view, snapping.ts) and what a tap hits
  useEffect(() => {
    const set = new Set(mounted.ids);
    others.value = rects.filter((r) => set.has(r.id));
  }, [mounted, rects, others]);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      // a hidden scene reports nothing useful: keep the last size
      if (width <= 0 || height <= 0) return;
      vw.value = width;
      vh.value = height;
      rememberSurfaceSize({ width, height });
      // the surface's place on the page: the delete zone's hit compares the pointer's page position with it
      const node = surfaceRef.current;
      if (node && WEB) {
        const r = (node as unknown as HTMLElement).getBoundingClientRect?.();
        if (r) {
          zLeft.value = r.left;
          zTop.value = r.top;
        }
      } else node?.measureInWindow((x, y) => {
        zLeft.value = x;
        zTop.value = y;
      });
      if (fitPending.current && shownCanvas.current === canvasRef.current && rectsRef.current.length > 0) startNow();
      recull(camX.value, camY.value, camZ.value, width, height);
      showPendingRef.current();
    },
    [vw, vh, zLeft, zTop, startNow, recull, camX, camY, camZ],
  );

  // ── gestures: measuring windows, the zoom level at the end of a zoom ──

  const gestureBegin = useCallback(
    (kind: CanvasGestureKind) => {
      userMoved.current = true;
      if (flying.value === 1) {
        flying.value = 0;
        cancelAnimation(flight);
      }
      canvasGestureStart(kind);
    },
    [flight, flying],
  );
  const gestureFinish = useCallback(
    (kind: CanvasGestureKind) => {
      if (runningCanvasGesture() !== kind) return;
      persist();
      if (kind !== 'pinch' && kind !== 'wheel-zoom') {
        canvasGestureEnd();
        return;
      }
      if (cardDetail(camZ.value) === detailRef.current) {
        canvasGestureEnd();
        return;
      }
      canvasGestureEnd({ endWindow: true });
      noteStageChange();
      applyLevel(camZ.value);
    },
    [camZ, persist, applyLevel],
  );
  // the new zoom level has committed (every mounted card rendered with it): the zoom's end window closes
  useEffect(() => {
    if (!stagePending.current) return;
    stagePending.current = false;
    canvasGestureSettled();
  }, [detail]);

  const wheelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onWheel = useCallback(
    (kind: 'wheel-pan' | 'wheel-zoom') => {
      if (runningCanvasGesture() !== kind) gestureBegin(kind);
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => {
        wheelTimer.current = null;
        gestureFinish(kind);
      }, WHEEL_SETTLE_MS);
    },
    [gestureBegin, gestureFinish],
  );
  useEffect(
    () => () => {
      if (wheelTimer.current) clearTimeout(wheelTimer.current);
    },
    [],
  );
  useCanvasWheel({ active: sceneActive, targetRef: surfaceRef, camX, camY, camZ, onWheel });
  // r13-u3 requirement 4: the camera follows the line written (above the iPad's keyboard, the view's bottom)
  const gestureRuns = useCallback(() => runningCanvasGesture() !== null || activeCanvasDrag() !== null, []);
  const cardRectOf = useCallback((id: Id) => rectsRef.current.find((r) => r.id === id), []);
  useWritingCamera({ active: sceneActive, writingId, surfaceRef, camX, camY, camZ, flying, busy: gestureRuns, flyTo, cardRect: cardRectOf });

  // ── taps ──

  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * The details panel over this surface where it stands once open (r13-g7, G7-E2): its edge (the device's choice at the moment of
   * the call, r13-kl1 – right by default) and its inner edge in screen px of the surface – on the right its left edge. Web: the
   * overlay's own layout place (offsetLeft/offsetWidth ignore its transform – a panel still gliding in counts at its end); before
   * it is mounted, and natively, its width rule at the edge.
   */
  const panelNow = useCallback((): PanelSpan => {
    const edge = selectionEdgeNow('canvas');
    // r14-sl1 (E17): the pinboard's stage in the window's class (at most half the window)
    const width = panelWidthNow('canvas');
    let inner = edge === 'right' ? vw.value - width : width;
    if (WEB && typeof document !== 'undefined') {
      const el = document.querySelector<HTMLElement>('[data-tabscene="active"] [data-overlay="details"]');
      const surface = surfaceRef.current as unknown as HTMLElement | null;
      if (el && surface?.getBoundingClientRect) {
        const left = el.offsetLeft + (el.offsetParent?.getBoundingClientRect().left ?? 0) - surface.getBoundingClientRect().left;
        inner = edge === 'right' ? left : left + el.offsetWidth;
      }
    }
    return { edge, inner };
    // the panel's width follows the window (panelWidthNow reads it at the call): a new window size renews the callback and its readers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowWidth, vw]);
  /** Requirement 6 „Kamera und Leiste“: after the double-click window, a chosen card more than half under the panel is freed. */
  const scheduleReveal = useCallback(
    (id: Id) => {
      if (revealTimer.current) clearTimeout(revealTimer.current);
      revealTimer.current = setTimeout(() => {
        revealTimer.current = null;
        if (primaryCard(useCanvasUi.getState().selected) !== id) return;
        const rect = rectsRef.current.find((r) => r.id === id);
        if (!rect) return;
        const next = cameraBesidePanel({ x: camX.value, y: camY.value, zoom: camZ.value }, rect, panelNow());
        if (next) flyTo(next);
      }, DOUBLE_TAP_MS);
    },
    [camX, camY, camZ, flyTo, panelNow],
  );
  useEffect(
    () => () => {
      if (revealTimer.current) clearTimeout(revealTimer.current);
    },
    [],
  );
  // Nachbesserung r14-sl1 (R14-SL1-G3; G5 „kontextfest“): the open panel takes a new stage („Leiste breiter / schmaler“) – the chosen
  // card that stood beside it stands wholly beside it again, as the board brings its column back (revealItem). One flight that starts
  // with the panel's glide: the panel's end place from its new width at its window edge (the overlay's DOM width still glides); a
  // panel filling the view (compact „breit“) leaves no room beside it – the camera stays. Read on a change of the stored stage only.
  useEffect(() => {
    if (!sceneActive || phone) return;
    let shown = panelWidthNow('canvas');
    return usePanelWidthPref.subscribe(() => {
      const width = panelWidthNow('canvas');
      if (width === shown) return;
      shown = width;
      const ui = useCanvasUi.getState();
      const id = primaryCard(ui.selected);
      const rect = id ? rectsRef.current.find((r) => r.id === id) : undefined;
      if (!ui.panelOpen || !rect || width >= vw.value - 2 * PANEL_GAP) return;
      const edge = selectionEdgeNow('canvas');
      let inner = edge === 'right' ? vw.value - width : width;
      if (WEB && typeof document !== 'undefined') {
        // the overlay's window edge stays while its width glides: its right edge on the right, its left edge on the left
        const el = document.querySelector<HTMLElement>('[data-tabscene="active"] [data-overlay="details"]');
        const surface = surfaceRef.current as unknown as HTMLElement | null;
        if (el && surface?.getBoundingClientRect) {
          const left = el.offsetLeft + (el.offsetParent?.getBoundingClientRect().left ?? 0) - surface.getBoundingClientRect().left;
          inner = edge === 'right' ? left + el.offsetWidth - width : left + width;
        }
      }
      const next = cameraBesidePanel({ x: camX.value, y: camY.value, zoom: camZ.value }, rect, { edge, inner }, PANEL_GAP, 0);
      if (next) flyTo(next);
    });
  }, [sceneActive, phone, vw, camX, camY, camZ, flyTo]);

  /**
   * „Anzeigen“ (r12c/p17c, goToCard from another view): once this surface is visible, laid out and stands on the asked pinboard
   * with its view placed, the camera flies to the card (the least move that shows it) and frees it from under the panel.
   */
  const showPending = useCallback(() => {
    const id = canvasRef.current;
    if (!sceneActive || shownCanvas.current !== id || vw.value <= 0 || vh.value <= 0 || !cardShowPending(id)) return;
    const cardId = takeCardShow(id);
    const card = cardId ? useAppStore.getState().canvasCards.get(id)?.get(cardId) : undefined;
    if (!cardId || !card) return;
    const drawn = rectsRef.current.find((r) => r.id === cardId);
    const rect = drawn ?? { x: card.x, y: card.y, width: card.width, height: card.height ?? CARD_SIZES[card.kind].minHeight };
    const cam = { x: camX.value, y: camY.value, zoom: camZ.value };
    // R14-PT-B6: above the islands at the bottom (the tools, the zoom), never under them – for „Öffnen“ and „Anzeigen“ alike
    const shown = cameraShowing(cam, { width: vw.value, height: Math.max(1, vh.value - bottomIslandsReach(touch, safeBottom)) }, rect);
    // the panel opens with the choice (from 768 px): the card lies beside it, not under it – one flight to where it ends (G7-E3:
    // the same rule as the freeing after a click)
    const panel = !phone ? panelNow() : undefined;
    const next = cameraBesidePanel(shown, rect, panel) ?? shown;
    if (next !== cam) flyTo(next);
  }, [sceneActive, vw, vh, camX, camY, camZ, flyTo, panelNow, phone, touch, safeBottom]);
  const showPendingRef = useRef(showPending);
  useLayoutEffect(() => {
    showPendingRef.current = showPending;
  }, [showPending]);
  useEffect(() => {
    if (!sceneActive) return;
    showPending();
    return onCardShowRequest(showPending);
  }, [sceneActive, showPending]);

  /**
   * A tap on a card (requirement 6; r13-u3 requirement 1, U-E4): from 768 px it chooses WITHOUT the details panel, a second tap on
   * the card chosen alone (or a double tap) writes a note or a document in the card – the caret where the text was hit (U-E8);
   * an item card's title gets the caret; below 768 px the route; Shift and „Auswählen“ add or take out (core/canvas/cardTap.ts).
   */
  const onTap = useCallback(
    (id: Id, x: number, y: number, touchTap: boolean, fraction: number) => {
      // r13-z0 (Z-E3): in the target mode of „Verbinden mit …“ a tap on a card connects it (the phone: instead of its route)
      if (connectModeTap(id)) return;
      const ui = useCanvasUi.getState();
      // r13-gk4 (SPEZ §6.4): in the tool „Pfeil“ a tap chooses nothing and writes nothing (no double click either – the lesson
      // in the head of CanvasEdgeTools); at the touch it shows the card's points (no hover there)
      if (ui.tool === 'arrow') {
        if (touchTap) ui.setTouched(id);
        return;
      }
      const card = useAppStore.getState().canvasCards.get(canvasRef.current)?.get(id);
      if (!card) return;
      const narrow = phone;
      if (ui.editing && ui.editing.id !== id) ui.stopEdit();
      const toggle = ui.selectMode || (!touchTap && modifiersAtPress().shift);
      const action = cardTapAction({ kind: card.kind, toggle, narrow, sizing: ui.sizing === id, chosenAlone: ui.selected.length === 1 && ui.selected[0] === id, editing: ui.editing?.id === id, level: detailRef.current });
      if (action === 'toggle') {
        const next = toggledSelection(ui.selected, id);
        ui.select(next);
        select(primaryCard(next));
        return;
      }
      const tap = registerTap(id, x, y);
      if (tap.double) {
        // r13-u1: a note (r13-u3: a document too) written in place takes the caret near the point (U-E1); r13-u3: a double click
        // on its text marks the word there (U-E8)
        const hit = writesInCard(card.kind) && tap.id === id ? noteHitForDouble(id, card.refId, x, y, fraction) : undefined;
        if (tap.id !== FREE && (!narrow || ui.sizing === tap.id)) doubleAction(tap.id, hit?.caret, { word: hit?.exact, exact: hit?.exact });
        return;
      }
      // r13-u3: the second tap on the chosen card writes in it, the caret where the text was hit (else by the reader's box, r14-gl6
      // G-E15); the tap is noted – a press right after it is the second half of a double click and marks the word (CanvasCardFace,
      // R13-U3-B1), only where the tap hit the drawn text (`exact`, PW-2)
      if (action === 'write') {
        if (pressOnControl(x, y)) return;
        const hit = noteHitAt(id, card.refId, x, y, fraction);
        doubleAction(id, hit.caret, { tap: { x, y, at: Date.now() }, exact: hit.exact });
        return;
      }
      // r13-u1: the caret for a double tap, taken now – the card may move before the second press (a panel open beside it)
      if (writesInCard(card.kind)) rememberNoteTap(id, card.refId, x, y, fraction);
      // the phone: a tap opens the card's route – after „Größe ändern“ it chooses instead (ring, grips)
      if (action === 'route') {
        select(id);
        return;
      }
      if (!ui.selected.includes(id) || ui.selected.length > 1) ui.select([id]);
      select(id);
      // an item card is a Kasterl: the caret into its title in the card (not below 40 %: only choose)
      if (action === 'title') ui.startEdit(id, 'title');
      // the open panel follows the choice: a card under it is freed beside it (requirement 6 „Kamera und Leiste“)
      if (!narrow && useCanvasUi.getState().panelOpen) scheduleReveal(id);
    },
    [select, scheduleReveal, phone],
  );

  /**
   * A tap on free space: lets go of the choice (and ends an edit); a double tap there puts a new note at the pointer. r13-z0
   * (Z-E4): a tap on a connection's line (8 screen px with the mouse, 22 at touch; cards lie above and win) chooses it, a double
   * tap writes its label; the chosen one's „⋯“ and label field keep their presses; a press beside the field saves it (U-E1); in
   * the target mode free space does nothing. `near`: the tap lies just beside a card (its grips, its „⋯“) – only a line takes it,
   * and never on the card's own controls there (R13-Z0-B5: the grips and the „⋯“ keep their presses, as before Z0).
   */
  const onSurfaceTap = useCallback(
    (x: number, y: number, sx: number, sy: number, near: number, touchTap: number) => {
      const ui = useCanvasUi.getState();
      if (pressOnWriteToolbar(x, y)) return;
      const cam = { x: camX.value, y: camY.value, zoom: camZ.value };
      const world = screenToWorld(cam, { x: sx, y: sy });
      if (edgeChoiceHit(world, cam.zoom, touchTap === 1)) return;
      if (ui.labelEdit) {
        finishLabelEdit();
        return;
      }
      if (ui.connecting) return;
      const own = controlsAt(world.x, world.y, cam.zoom, cardRectOf);
      const edge = own ? undefined : edgeAtWorld(world.x, world.y, (touchTap === 1 ? EDGE_HIT_TOUCH : EDGE_HIT_MOUSE) / cam.zoom);
      if (edge) {
        const key = `${EDGE_TAP_PREFIX}${edge.id}`;
        const tap = registerTap(key, x, y);
        chooseEdge(edge.id);
        if (tap.double && tap.id === key) ui.editEdgeLabel(edge.id);
        return;
      }
      if (near === 1 || own) return;
      // r13-gk4: in the tool a tap on free space lets go of the touched card and a chosen connection – no note on a double tap
      if (ui.tool === 'arrow') {
        ui.setTouched(undefined);
        chooseNone();
        return;
      }
      const tap = registerTap(FREE, x, y);
      if (tap.double) {
        if (tap.id === FREE) void createNoteAt(screenToWorld({ x: camX.value, y: camY.value, zoom: camZ.value }, { x: sx, y: sy }));
        else doubleAction(tap.id);
        return;
      }
      if (ui.editing) {
        ui.stopEdit();
        return;
      }
      if (ui.selectMode) return;
      chooseNone();
    },
    [camX, camY, camZ, cardRectOf],
  );

  /** r14-pt (E61): 1 = the finger now on the surface opened the menu of the free area – its release is no tap, its move no pan. */
  const heldFree = useSharedValue(0);
  /**
   * r14-pt (E61): a finger held on free space (MENU_HOLD_MS) – the menu of the free area at the finger, the one a right click opens
   * there. Not on a connection's line, beside a card on its controls, in the tool „Pfeil“, in the target mode nor while a text is
   * written: there the press stays what it was.
   */
  const onSurfaceHold = useCallback(
    (x: number, y: number, sx: number, sy: number) => {
      // r14-gl6 Nachbesserung: a finger resting on the floating toolbar of a card written in is no hold on free space
      if (pressOnWriteToolbar(x, y)) return;
      const cam = { x: camX.value, y: camY.value, zoom: camZ.value };
      const world = screenToWorld(cam, { x: sx, y: sy });
      if (edgeChoiceHit(world, cam.zoom, true) || controlsAt(world.x, world.y, cam.zoom, cardRectOf) || edgeAtWorld(world.x, world.y, EDGE_HIT_TOUCH / cam.zoom)) return;
      if (openFreeMenu({ x, y }, true)) heldFree.set(1);
    },
    [camX, camY, camZ, cardRectOf, heldFree],
  );

  /**
   * The marquee is let go (world units, the zoom and Umschalt as its preview saw them): it chooses the cards it touches (Umschalt
   * adds). r13-pw1 (PW1-E2, PW1-E3): touching none without Umschalt, it becomes a new note of its size – chosen and written in, ONE
   * undo entry – unless it is under 24 screen px (then it lets go of the choice as before); not in the target mode of „Verbinden
   * mit …“ nor in the mode „Auswählen“.
   */
  const finishMarquee = useCallback(
    (x0: number, y0: number, x1: number, y1: number, zoom: number, shift: number) => {
      // Shift adds to the choice
      const add = shift === 1;
      const hit = cardsInRect(rectsRef.current, rectBetween({ x: x0, y: y0 }, { x: x1, y: y1 }));
      const ui = useCanvasUi.getState();
      if (hit.length === 0 && !add && !ui.connecting && !ui.selectMode) {
        // r14-pw (E28 (2)): at most the write limit of a note now
        const note = noteFromMarquee(x0, y0, x1, y1, zoom, cardWriteMaxNow('note'));
        if (note) {
          void createNoteAt({ x: note.x, y: note.y }, { width: note.width, height: note.height });
          return;
        }
      }
      const base = add ? ui.selected.filter((id) => !hit.includes(id)) : [];
      const next = [...base, ...hit];
      ui.select(next);
      select(primaryCard(next));
    },
    [select],
  );
  const startMarquee = useCallback(() => {
    userMoved.current = true;
  }, []);

  // one finger (touch, pen) or the middle mouse button moves the view; the world under the pointer follows it exactly
  const panDownX = useSharedValue(0);
  const panDownY = useSharedValue(0);
  const panFromX = useSharedValue(0);
  const panFromY = useSharedValue(0);
  const pinchFromX = useSharedValue(0);
  const pinchFromY = useSharedValue(0);
  const pinchFromZ = useSharedValue(1);
  const pinchFocalX = useSharedValue(0);
  const pinchFocalY = useSharedValue(0);
  const pinchSpan = useSharedValue(0);
  const pinching = useSharedValue(0);
  const leftPan = useSharedValue(0);
  const surfacePan = useMemo(
    () =>
      Gesture.Pan()
        .maxPointers(1)
        .onTouchesDown((e, manager) => {
          'worklet';
          const mouse = WEB ? pressByMouse.value === 1 : e.pointerType === PointerType.MOUSE;
          if (mouse || e.pointerType === PointerType.KEY || e.numberOfTouches > 1 || (WEB && touchesDown.value > 1)) {
            manager.fail();
            return;
          }
          const t = e.allTouches[0];
          if (!t) return;
          panDownX.value = t.absoluteX;
          panDownY.value = t.absoluteY;
          panFromX.value = camX.value;
          panFromY.value = camY.value;
        })
        .onStart(() => {
          'worklet';
          // r14-pt: under the open menu of the free area the view stays
          if (heldFree.value === 1) return;
          scheduleOnRN(gestureBegin, 'pan');
        })
        .onUpdate((e) => {
          'worklet';
          if (heldFree.value === 1) return;
          const c = panBy({ x: panFromX.value, y: panFromY.value, zoom: camZ.value }, e.absoluteX - panDownX.value, e.absoluteY - panDownY.value);
          camX.value = c.x;
          camY.value = c.y;
        })
        .onEnd(() => {
          'worklet';
          if (heldFree.value === 1) return;
          scheduleOnRN(gestureFinish, 'pan');
        }),
    [camX, camY, camZ, panDownX, panDownY, panFromX, panFromY, heldFree, gestureBegin, gestureFinish],
  );
  // r14-pt (E61): a finger held on free space opens the menu of the free area; beyond HOLD_SLOP the press is the pan's
  const surfaceHold = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(MENU_HOLD_MS)
        .maxDistance(HOLD_SLOP)
        .onTouchesDown((e, manager) => {
          'worklet';
          if (e.numberOfTouches === 1) heldFree.set(0);
          const mouse = WEB ? pressByMouse.value === 1 : e.pointerType === PointerType.MOUSE;
          const t = e.allTouches[0];
          if (mouse || e.pointerType === PointerType.KEY || e.numberOfTouches > 1 || (WEB && touchesDown.value > 1) || !t) {
            manager.fail();
            return;
          }
          // on a card its own hold lifts it
          const z = camZ.value;
          if (rectIndexAt(others.value, camX.value + t.x / z, camY.value + t.y / z) >= 0) manager.fail();
        })
        .onStart((e) => {
          'worklet';
          scheduleOnRN(onSurfaceHold, e.absoluteX, e.absoluteY, e.x, e.y);
        }),
    [camX, camY, camZ, others, heldFree, onSurfaceHold],
  );
  const surfaceTap = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(60_000)
        .maxDistance(10)
        .onEnd((e, success) => {
          'worklet';
          // a key's press (Gesture Handler's web keyboard manager: Enter or Space in a card's field) is no tap on the surface
          if (!success || e.pointerType === PointerType.KEY) return;
          // r14-pt: the release of the hold that opened the menu of the free area
          if (heldFree.value === 1) return;
          // on a card or its controls: the card handles it (a safety beside blocksExternalGesture)
          const z = camZ.value;
          const wx = camX.value + e.x / z;
          const wy = camY.value + e.y / z;
          // the grips reach 12 px beyond a card's edges (22 at touch), its „⋯“ stands up to 48 px above its top – there only a
          // connection's line takes the tap (r13-z0: lines lie below the cards, a card itself always wins)
          const m = 22 / z;
          const top = 52 / z;
          const list = others.value;
          let near = 0;
          for (let i = 0; i < list.length; i++) {
            const r = list[i];
            if (wx >= r.x && wx <= r.x + r.width && wy >= r.y && wy <= r.y + r.height) return;
            if (wx >= r.x - m && wx <= r.x + r.width + m && wy >= r.y - top && wy <= r.y + r.height + m) near = 1;
          }
          scheduleOnRN(onSurfaceTap, e.absoluteX, e.absoluteY, e.x, e.y, near, e.pointerType === PointerType.MOUSE ? 0 : 1);
        }),
    [camX, camY, camZ, others, heldFree, onSurfaceTap],
  );
  const surfacePinch = useMemo(() => {
    // the pinch from the two fingers' own positions since the second one touched (Gesture Handler's web pinch measures its scale
    // only from its activation, 15 px of spread later – the content would slip from under the fingers by that much)
    return Gesture.Pinch()
      .onTouchesDown((e) => {
        'worklet';
        const a = e.allTouches[0];
        const b = e.allTouches[1];
        if (e.numberOfTouches !== 2 || !a || !b) return;
        // P17B-B1: a second finger anywhere cancels a lifted card; the pinch takes over
        cancelLift.value = cancelLift.value + 1;
        pinchFromX.value = camX.value;
        pinchFromY.value = camY.value;
        pinchFromZ.value = camZ.value;
        pinchFocalX.value = (a.x + b.x) / 2;
        pinchFocalY.value = (a.y + b.y) / 2;
        pinchSpan.value = Math.hypot(a.x - b.x, a.y - b.y);
      })
      .onStart(() => {
        'worklet';
        pinching.value = 1;
        scheduleOnRN(gestureBegin, 'pinch');
      })
      .onTouchesMove((e) => {
        'worklet';
        const a = e.allTouches[0];
        const b = e.allTouches[1];
        if (pinching.value !== 1 || !a || !b || pinchSpan.value <= 0) return;
        const focal = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const c = pinchCamera({ x: pinchFromX.value, y: pinchFromY.value, zoom: pinchFromZ.value }, { x: pinchFocalX.value, y: pinchFocalY.value }, focal, Math.hypot(a.x - b.x, a.y - b.y) / pinchSpan.value);
        camX.value = c.x;
        camY.value = c.y;
        camZ.value = c.zoom;
      })
      .onEnd(() => {
        'worklet';
        scheduleOnRN(gestureFinish, 'pinch');
      })
      .onFinalize(() => {
        'worklet';
        pinching.value = 0;
      });
  }, [camX, camY, camZ, pinchFromX, pinchFromY, pinchFromZ, pinchFocalX, pinchFocalY, pinchSpan, pinching, cancelLift, gestureBegin, gestureFinish]);
  // the left mouse button on free space: a marquee, with Space held a pan (requirement 2). Its own object: the size grips block it
  // (R13-S6-B6 – a grip's band is 12 px; a first move out of it is not counted by Gesture Handler, and the marquee, 4 px, took the
  // press and cancelled the grip)
  const surfaceMarquee = useMemo(
    () =>
      Gesture.Pan()
        .mouseButton(MouseButton.LEFT)
        .minDistance(4)
        .onTouchesDown((e, manager) => {
          'worklet';
          const mouse = WEB ? pressByMouse.value === 1 : e.pointerType === PointerType.MOUSE;
          if (!mouse) {
            manager.fail();
            return;
          }
          // r13-z0: a press on the open label field of a connection marks its text, it draws no marquee
          const f = edgeFieldAt.value;
          const t = e.allTouches[0];
          if (f[0] === 1 && t) {
            const z = camZ.value;
            if (Math.abs(camX.value + t.x / z - f[1]) <= EDGE_FIELD_HALF.x / z && Math.abs(camY.value + t.y / z - f[2]) <= EDGE_FIELD_HALF.y / z) manager.fail();
          }
        })
        .onBegin((e) => {
          'worklet';
          panDownX.value = e.absoluteX;
          panDownY.value = e.absoluteY;
          panFromX.value = camX.value;
          panFromY.value = camY.value;
          const z = camZ.value;
          mX0.value = camX.value + e.x / z;
          mY0.value = camY.value + e.y / z;
          mX1.value = mX0.value;
          mY1.value = mY0.value;
        })
        .onStart(() => {
          'worklet';
          leftPan.value = spaceHeld.value === 1 || arrowOn.value === 1 ? 1 : 0;
          if (leftPan.value === 1) scheduleOnRN(gestureBegin, 'pan');
          else {
            mOn.value = 1;
            scheduleOnRN(startMarquee);
          }
        })
        .onUpdate((e) => {
          'worklet';
          if (leftPan.value === 1) {
            const c = panBy({ x: panFromX.value, y: panFromY.value, zoom: camZ.value }, e.absoluteX - panDownX.value, e.absoluteY - panDownY.value);
            camX.value = c.x;
            camY.value = c.y;
            return;
          }
          const z = camZ.value;
          mX1.value = camX.value + e.x / z;
          mY1.value = camY.value + e.y / z;
        })
        .onEnd(() => {
          'worklet';
          if (leftPan.value === 1) {
            scheduleOnRN(gestureFinish, 'pan');
            return;
          }
          // the last values of onUpdate (never e.absoluteX/Y here), the zoom and Umschalt as the preview read them
          scheduleOnRN(finishMarquee, mX0.value, mY0.value, mX1.value, mY1.value, camZ.value, shiftKeyAtPress.value);
        })
        .onFinalize(() => {
          'worklet';
          mOn.value = 0;
          leftPan.value = 0;
        }),
    [camX, camY, camZ, panDownX, panDownY, panFromX, panFromY, spaceHeld, arrowOn, leftPan, mOn, mX0, mY0, mX1, mY1, gestureBegin, gestureFinish, finishMarquee, startMarquee],
  );
  const surfaceGesture = useMemo(() => Gesture.Simultaneous(surfacePan, surfaceMarquee, surfacePinch, surfaceTap, surfaceHold), [surfacePan, surfaceMarquee, surfacePinch, surfaceTap, surfaceHold]);

  // ── a card drag: its window, the key lock, the commit at the release ──

  const onLift = useCallback((id: Id, cancel: () => void) => {
    userMoved.current = true;
    canvasGestureStart('drag');
    beginCanvasDrag(id, cancel);
    // r13-z0 (Z-E6): the connections of the lifted card and the cards it carries move to the live layer – one render of the two
    // connection layers now (in this microtask, before the frame is painted), none per frame
    const ui = useCanvasUi.getState();
    setMovingCards(ui.selected.includes(id) && ui.selected.length > 1 ? ui.selected : [id]);
  }, []);
  /** The room a menu on the surface may take: under the head bar, where it fits above the tools island (R14-MF-G1, -B1). */
  const menuRoom = useCallback(() => menuRoomOf({ x: zLeft.value, y: zTop.value, width: vw.value, height: vh.value }, bottomIslandsReach(touch, safeBottom)), [zLeft, zTop, vw, vh, touch, safeBottom]);
  /**
   * r14-pt (E26, E61; N222): a card held at the touch and let go without moving – its menu at the card, the one its „⋯“ and a
   * right click open; a card chosen with others: the menu of all of them. Nothing is chosen by it. While a text is written in the
   * card, holding stays as it was (an element card's title that was only tapped is not written in: its menu opens); in „Mehrere
   * auswählen“ a card that is not chosen keeps its menu closed (the choice stays as it is).
   */
  const holdMenu = useCallback(
    (id: Id) => {
      const ui = useCanvasUi.getState();
      const chosen = ui.selected.includes(id);
      if ((ui.editing?.id === id && writesText(ui.editing.kind)) || ui.connecting || (ui.selectMode && !chosen)) return;
      const r = rectsRef.current.find((c) => c.id === id);
      if (!r || vh.value <= 0) return;
      const z = camZ.value;
      const element = { x: zLeft.value + (r.x - camX.value) * z, y: zTop.value + (r.y - camY.value) * z, width: r.width * z, height: r.height * z };
      ui.showMenu({ cardIds: chosen ? [...ui.selected] : [id], anchor: { element, room: menuRoom() }, from: 'card', held: true });
    },
    [camX, camY, camZ, zLeft, zTop, vh, menuRoom],
  );
  const onRelease = useCallback(
    (id: Id, dx: number, dy: number, outcome: ReleaseOutcome) => {
      releaseCanvasDrag();
      const ui = useCanvasUi.getState();
      const carried = ui.selected.includes(id) && ui.selected.length > 1 ? [...ui.selected] : [id];
      canvasGestureEnd({ endWindow: true, outcome: outcome === 'removed' ? 'moved' : outcome === 'held' ? 'unchanged' : outcome, delta: { x: dx, y: dy } });
      if (outcome === 'held') holdMenu(id);
      else if (outcome === 'moved') void useAppStore.getState().moveCards(carried, { x: dx, y: dy });
      else if (outcome === 'removed') {
        void removeFromCanvas(carried).then(() => {
          gPhase.value = 0;
          endCanvasDrag(id);
          clearMovingCards();
        });
      }
      // r14-gf3 (E1, N215-3
      // R14-GF3-B1): a card lifted by the hold and let go in place is a cancel – it glided back
      // (release), nothing is chosen, the phone opens no route; as on the board (core/physics/liftRelease.ts); r14-pt (E61): its menu
      // opens. A press that never lifted stays a tap however long (the card's Tap, Plan §13); the mouse never tapped here (its long
      // click is that Tap too).
      // the store changed synchronously; two frames later the commit has rendered and painted
      requestAnimationFrame(() => requestAnimationFrame(() => canvasGestureSettled()));
    },
    [gPhase, holdMenu],
  );
  const onSettled = useCallback(
    (id: Id) => {
      endCanvasDrag(id);
      if (gLead.value === id) gPhase.value = 0;
      // r13-z0: landed or back – once the last carried card is, its connections rest again (one render of the layers)
      settleMovingCard(id);
    },
    [gLead, gPhase],
  );
  const onResize = useCallback((id: Id, size: { width?: number; height?: number | null }) => {
    // r13-g1 (G1-E3): a pull at the height grip sets that height – it ends „Ganz zeigen“
    const ui = useCanvasUi.getState();
    if (typeof size.height === 'number' && ui.shownWhole.has(id)) ui.toggleWhole(id);
    // r14-gl5 Sammelrunde (PW-10): a note's or a document's new width keeps the drawn height until its text is measured at it (the
    // rects above; an image's height is its aspect, exact)
    const kind = useAppStore.getState().canvasCards.get(canvasId)?.get(id)?.kind;
    const drawn = drawnContent.current.get(id);
    if (size.width !== undefined && drawn !== undefined && (kind === 'note' || kind === 'document')) resizeHold.current.set(id, drawn);
    // GP3 (Gebrauchsprobe 1.1-GL, GP-19): the toast „Kartengröße geändert“ keeps clear of the card at its new size (window px) – at
    // the iPad across a note pulled down to the toolbar lay under it, and the tap to write on in the note took „Rückgängig“
    const r = rectsRef.current.find((c) => c.id === id);
    if (r) {
      const zoom = camZ.value;
      const at = worldToScreen({ x: camX.value, y: camY.value, zoom }, { x: r.x, y: r.y });
      const h = typeof size.height === 'number' ? size.height : r.height;
      setNextToastClear({ rect: { left: zLeft.value + at.x, top: zTop.value + at.y, width: (size.width ?? r.width) * zoom, height: h * zoom }, minTop: zTop.value });
    }
    // r13-z0: the connections follow the grip until the new size is in the store (the resting layer then draws it); r14-gl6
    // (PW-7): the answer – whether it wrote – goes back to the card (false: it takes the store's size again)
    const answer = useAppStore.getState().resizeCard(id, size);
    // an answer without a toast (nothing written) leaves the rectangle to no other toast
    void answer.finally(() => setNextToastClear(null));
    // r14-gl5 Sammelrunde (R14-GL6-B9): a pull while the card's text is written – the next Strg+Z takes the size back
    const editing = ui.editing;
    if (WEB && editing?.id === id && writesText(editing.kind)) {
      void answer.then((wrote) => {
        if (wrote) resizeUndo.current = { id, session: editing.session, top: useAppStore.getState().undoTop?.label };
      });
    }
    return answer.finally(() => settleMovingCard(id));
  }, [canvasId, camX, camY, camZ, zLeft, zTop]);
  // R14-GL6-B9 (web): since GL6 a pull at a pill keeps the writing (R14-GL6-B4), and Strg+Z went to the field – the typed text
  // went, the size stayed. Now the Strg+Z right after such a pull is the app's: it takes the size back while the writing is the same,
  // the pull's entry is still the top of the undo and nothing was typed, pressed or keyed since; any of those lets the field have
  // its Strg+Z again („beim Schreiben gehört Strg+Z dem Text“).
  const resizeUndo = useRef<{ id: Id; session: number; top: string | undefined } | null>(null);
  useEffect(() => {
    if (!WEB || !sceneActive || typeof window === 'undefined') return;
    const forget = () => {
      resizeUndo.current = null;
    };
    const onKey = (e: KeyboardEvent) => {
      const r = resizeUndo.current;
      if (!r || e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift' || e.key === 'Alt') return;
      resizeUndo.current = null;
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      const ed = useCanvasUi.getState().editing;
      if (ed?.id !== r.id || ed.session !== r.session || r.top === undefined || useAppStore.getState().undoTop?.label !== r.top) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void useAppStore.getState().undo();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('beforeinput', forget, true);
    window.addEventListener('pointerdown', forget, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('beforeinput', forget, true);
      window.removeEventListener('pointerdown', forget, true);
    };
  }, [sceneActive]);
  const onResizing = useCallback((id: Id, on: boolean) => {
    if (on) setMovingCards([id]);
    else settleMovingCard(id);
  }, []);
  // R13-Z0-B1 (native): a press on a card hands its connections to the live layer before the UI thread lifts it; a press that
  // lifted nothing gives them back
  const onPress = useCallback((id: Id, down: boolean) => {
    if (down) {
      const ui = useCanvasUi.getState();
      setMovingCards(ui.selected.includes(id) && ui.selected.length > 1 ? ui.selected : [id]);
    } else if (!activeCanvasDrag()) clearMovingCards();
  }, []);

  // r13-z0 (Z-E3): the line drawn from a card's connection points – its values, and what the pull does at its start, end and drop
  const draftValues = useDraftValues();
  // r13-gk4: the source of a pull keeps its points until the release (one render at its start and one at its end, none per frame)
  const onDraftStart = useCallback((fromId: Id, cancel: () => void) => {
    userMoved.current = true;
    beginCanvasDrag(fromId, cancel);
    useCanvasUi.getState().setPulling(fromId);
  }, []);
  // at the touch the source stays the card touched: the next pull from it goes through its pad (CanvasEdgeTools PullPad)
  const onDraftEnd = useCallback((fromId: Id) => {
    endCanvasDrag(fromId);
    useCanvasUi.getState().setPulling(undefined);
  }, []);
  const onDraftDrop = useCallback((fromId: Id, x: number, y: number, target: Id) => {
    if (target === fromId) return;
    if (target) void connectCards(fromId, target);
    else void connectToNewNoteAt(fromId, { x, y });
  }, []);
  // a tap on a point (no pull) is the tap of the card under it – the points lie outside their card, often over a neighbour
  const onDraftTap = useCallback(
    (x: number, y: number, touchTap: boolean) => {
      const z = camZ.value;
      const wx = camX.value + (x - zLeft.value) / z;
      const wy = camY.value + (y - zTop.value) / z;
      const list = rectsRef.current;
      const i = rectIndexAt(list, wx, wy);
      if (i >= 0) onTap(list[i].id, x, y, touchTap, (wy - list[i].y) / Math.max(1, list[i].height));
    },
    [camX, camY, camZ, zLeft, zTop, onTap],
  );
  const draft = useMemo<EdgeDraft>(
    () => ({ ...draftValues, camX, camY, zoom: camZ, zLeft, zTop, others, onStart: onDraftStart, onEnd: onDraftEnd, onDrop: onDraftDrop, onTapThrough: onDraftTap }),
    [draftValues, camX, camY, camZ, zLeft, zTop, others, onDraftStart, onDraftEnd, onDraftDrop, onDraftTap],
  );
  // r14-mf (E24): the anchor is the card with its „⋯“ – the menu stands under, over or beside it, never on it; Nachbesserung
  // (R14-MF-G1, -B1): in the surface's room – under the head bar, where it fits above the tools island
  const onMenu = useCallback(
    (id: Id, anchor: MenuAnchor) => {
      const ui = useCanvasUi.getState();
      const ids = ui.selected.includes(id) ? [...ui.selected] : [id];
      ui.showMenu({ cardIds: ids, anchor: 'element' in anchor && vh.value > 0 ? { ...anchor, room: menuRoom() } : anchor, from: 'card' });
    },
    [vh, menuRoom],
  );
  const onFocusCard = useCallback(
    (id: Id) => {
      // focus means choice (requirement 7) – a focus by key; a press of the mouse focuses the card as well, but chooses only by its
      // tap (a drag chooses nothing, the details stay shut, and nothing renders at the press)
      if (WEB && currentInputOrigin() !== 'key') return;
      const ui = useCanvasUi.getState();
      ui.setFocusId(id);
      if (!ui.selected.includes(id)) {
        ui.select([id]);
        select(id);
      }
      const rect = rectsRef.current.find((r) => r.id === id);
      if (rect) {
        const cam = { x: camX.value, y: camY.value, zoom: camZ.value };
        const shown = cameraShowing(cam, { width: vw.value, height: vh.value }, rect);
        // r13-g10 (R13-G7-B2): the open panel (from 768 px) follows the choice – a card reached by Tab lies beside it, not more
        // than half under it (the same rule as the freeing after a click and „Anzeigen“, G7-E3), in one flight
        const besidePanel = !phone && useCanvasUi.getState().panelOpen;
        const next = (besidePanel ? cameraBesidePanel(shown, rect, panelNow()) : undefined) ?? shown;
        if (next !== cam) flyTo(next);
      }
    },
    [select, camX, camY, camZ, vw, vh, flyTo, phone, panelNow],
  );

  // an undo or redo that puts a card back outside the view brings it into view (15a Anf. 5)
  useEffect(
    () =>
      onCanvasHistory((ids) => {
        if (!sceneActive) return;
        const rect = rectsRef.current.find((r) => ids.includes(r.id)) ?? undefined;
        const cards = useAppStore.getState().canvasCards.get(canvasRef.current);
        const id = ids.find((i) => cards?.has(i));
        if (!id) return;
        // the rectangle as it is after the undo (the store changed in this commit; rects follow one render later)
        const card = cards!.get(id)!;
        const r = { x: card.x, y: card.y, width: card.width, height: rect?.height ?? CARD_SIZES[card.kind].minHeight };
        const cam = { x: camX.value, y: camY.value, zoom: camZ.value };
        const next = cameraShowing(cam, { width: vw.value, height: vh.value }, r);
        if (next !== cam) flyTo(next);
      }),
    [sceneActive, camX, camY, camZ, vw, vh, flyTo],
  );

  // the host of the actions (keys, tab actions, menu): this surface while it is the visible one
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);
  useEffect(() => {
    if (!sceneActive) return;
    setCanvasHost({
      canvasId,
      camera: () => ({ x: camX.value, y: camY.value, zoom: camZ.value }),
      size: () => ({ width: vw.value, height: vh.value }),
      // the pointer's page place less the surface's place on the page (zLeft/zTop, measured with the layout)
      pointerWorld: () => (pointer.current ? screenToWorld({ x: camX.value, y: camY.value, zoom: camZ.value }, { x: pointer.current.x - zLeft.value, y: pointer.current.y - zTop.value }) : undefined),
      rects: () => rectsRef.current,
      flyTo,
      select,
      focusCard: (id) => focusCardRef.current(id),
      worldAt: (x, y) => screenToWorld({ x: camX.value, y: camY.value, zoom: camZ.value }, { x: x - zLeft.value, y: y - zTop.value }),
      pageAt: (p) => {
        const s = worldToScreen({ x: camX.value, y: camY.value, zoom: camZ.value }, p);
        return { x: s.x + zLeft.value, y: s.y + zTop.value };
      },
      // r13-g15 (G15-E7): the camera stays – an empty pinboard's start view still pending would otherwise fit the first cards
      // when they arrive (the pictures would jump away from where they were dropped)
      holdView: () => {
        if (!fitPending.current || shownCanvas.current !== canvasId) return;
        fitPending.current = false;
        persist();
      },
      // r13-g15 (G15-E1): the middle of the free area – beside the open details panel (from 768 px), else of the view
      freeCentre: () => {
        const ui = useCanvasUi.getState();
        const panel = !phone && ui.panelOpen && ui.selected.length > 0 ? panelNow() : undefined;
        return screenToWorld({ x: camX.value, y: camY.value, zoom: camZ.value }, freeAreaCentre({ width: vw.value, height: vh.value }, panel));
      },
    });
    return () => {
      if (canvasHost()?.canvasId === canvasId) setCanvasHost(undefined);
    };
  }, [sceneActive, canvasId, camX, camY, camZ, vw, vh, zLeft, zTop, flyTo, select, phone, panelNow, persist]);

  // r13-z0 (web, mouse): over a connection's line the pointer becomes the hand (Z-E4); in the target mode of „Verbinden mit …“ a
  // line follows it from the card the mode began at (Z-E3 „am PC folgt eine Linie dem Zeiger“), ending at a card under it with its
  // ring – the draft's values only, no render. One listener; the mode is read from its store (no render of the surface for it)
  useEffect(() => {
    const el = surfaceRef.current as unknown as HTMLElement | null;
    if (!WEB || !sceneActive || !el) return;
    const { on, x1, y1, x2, y2, target, tx, ty, tw, th } = draftValues;
    let hand = false;
    // r13-gk4 (SPEZ §6.4 „Zeiger: Fadenkreuz“): in the tool „Pfeil“ the crosshair too, over the cards as well (a CSS rule by the
    // surface's mark `data-canvastool`, ensureCanvasCss)
    const cursorOf = (s: { connecting: Id | undefined; tool: string }) => (s.connecting || s.tool === 'arrow' ? 'crosshair' : '');
    const setHand = (next: boolean) => {
      if (next === hand) return;
      hand = next;
      el.style.cursor = next ? 'pointer' : cursorOf(useCanvasUi.getState());
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const ui = useCanvasUi.getState();
      const cam = { x: camX.value, y: camY.value, zoom: camZ.value };
      const r = el.getBoundingClientRect();
      const w = screenToWorld(cam, { x: e.clientX - r.left, y: e.clientY - r.top });
      if (ui.connecting) {
        setHand(false);
        const src = rectsRef.current.find((c) => c.id === ui.connecting);
        if (!src) return;
        const list = others.value;
        const i = rectIndexAt(list, w.x, w.y);
        const t = i >= 0 && list[i].id !== ui.connecting ? list[i] : undefined;
        const g = t ? edgeGeometry(src.x, src.y, src.width, src.height, t.x, t.y, t.width, t.height) : draftGeometry(src.x, src.y, src.width, src.height, w.x, w.y);
        x1.set(g.x1);
        y1.set(g.y1);
        x2.set(g.x2);
        y2.set(g.y2);
        if (t) {
          tx.set(t.x);
          ty.set(t.y);
          tw.set(t.width);
          th.set(t.height);
        }
        target.set(t ? 1 : 0);
        on.set(1);
        return;
      }
      if (e.buttons !== 0 || runningCanvasGesture() || activeCanvasDrag()) return;
      const over = (e.target as Element | null)?.closest?.('[data-canvascard],[data-edgemenu],[data-edgefield],[data-edgepoint],[data-grip],[data-cardmenu],[data-cardfields]');
      setHand(!over && !!edgeAtWorld(w.x, w.y, EDGE_HIT_MOUSE / cam.zoom));
    };
    el.dataset.canvastool = useCanvasUi.getState().tool;
    el.style.cursor = cursorOf(useCanvasUi.getState());
    const offMode = useCanvasUi.subscribe((s, prev) => {
      if (s.tool !== prev.tool) el.dataset.canvastool = s.tool;
      if (s.connecting === prev.connecting && s.tool === prev.tool) return;
      el.style.cursor = cursorOf(s);
      hand = false;
      if (!s.connecting && prev.connecting) {
        on.set(0);
        target.set(0);
      }
    });
    el.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      offMode();
      el.removeEventListener('pointermove', onMove);
      el.style.cursor = '';
    };
  }, [sceneActive, draftValues, camX, camY, camZ, others]);

  // r13-pw1 (PW1-E4): the marquee's preview knows the modes in which an empty marquee makes no note (written when they change);
  // r13-gk4: in the tool „Pfeil“ the left button on free space moves the view instead of drawing a marquee
  useEffect(() => {
    const apply = (s: { connecting: Id | undefined; selectMode: boolean; tool: string }) => {
      const off = s.connecting !== undefined || s.selectMode || s.tool === 'arrow' ? 1 : 0;
      if (mNoteOff.value !== off) mNoteOff.value = off;
      const arrow = s.tool === 'arrow' ? 1 : 0;
      if (arrowOn.value !== arrow) arrowOn.value = arrow;
    };
    apply(useCanvasUi.getState());
    return useCanvasUi.subscribe(apply);
  }, [mNoteOff, arrowOn]);

  const focusCardRef = useRef<(id: Id) => void>(() => undefined);
  const focusCard = useCallback(
    (id: Id) => {
      onFocusCard(id);
      if (!WEB || typeof document === 'undefined') return;
      // mounted by the culling's keep (focusId) a commit later at the latest
      let tries = 0;
      const tick = () => {
        const el = document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-canvascard="${CSS.escape(id)}"]`);
        if (el) el.focus({ preventScroll: true });
        else if (tries++ < 12) requestAnimationFrame(tick);
      };
      tick();
    },
    [onFocusCard],
  );
  useEffect(() => {
    focusCardRef.current = focusCard;
  }, [focusCard]);
  // the keys of the visible pinboard (canvasCommands)
  useEffect(() => (sceneActive ? subscribeCanvasCommands(runCanvasCommand) : undefined), [sceneActive]);
  // the middle mouse button pans (web, DOM: Gesture Handler's middle-button pan also answered fingers)
  const middlePan = useMemo(
    () => ({
      begin: () => {
        panFromX.value = camX.value;
        panFromY.value = camY.value;
        gestureBegin('pan');
      },
      move: (dx: number, dy: number) => {
        const c = panBy({ x: panFromX.value, y: panFromY.value, zoom: camZ.value }, dx, dy);
        camX.value = c.x;
        camY.value = c.y;
      },
      end: () => gestureFinish('pan'),
    }),
    [camX, camY, camZ, panFromX, panFromY, gestureBegin, gestureFinish],
  );
  // stable: the DOM hook keeps its listeners over renders (a pan with the middle button must not lose them on a culling)
  const orderNow = useCallback(() => readingOrder(rectsRef.current), []);
  useCanvasDom({ surfaceRef, active: sceneActive && !phone, pointer, spaceHeld, focusCardRef, order: orderNow, middlePan });

  useEffect(() => {
    ensureCanvasCss();
    watchCanvasPointers();
    watchCanvasAlt();
    registerCanvasSurface({
      camera: () => ({ x: camX.value, y: camY.value, zoom: camZ.value }),
      mounted: () => mountedRef.current.length,
      rects: () => rectsRef.current,
      sketched: () => useSketch.getState().cards.map((c) => c.id),
      measured: () => rectsRef.current.filter((_, i) => measuredHeight(keysRef.current[i] ?? '') !== undefined).map((r) => r.id),
      // r13-z0: the connections of the shown pinboard (the tests and the measurement find the knot card by them)
      edges: () => [...(useAppStore.getState().canvasEdges.get(canvasRef.current)?.values() ?? [])].map((e) => ({ id: e.id, from: e.fromCardId, to: e.toCardId, ends: e.ends })),
    });
    return () => {
      registerCanvasSurface(null);
      clearMovingCards();
      // r13-z0: the target mode belongs to this surface
      useCanvasUi.getState().setConnecting(undefined);
    };
  }, [camX, camY, camZ]);

  // the web's text face arrived after a provisional count: the estimates are counted again (FS10-PINNWAND-B4)
  useEffect(() => subscribeTitleMetrics(clearEstimates), []);

  // Sammelrunde Los 1.0.2-C (R14-PW-G2): at 100 % the layer's translation on whole device pixels – Chrome paints the layer's
  // content from there, and a camera on a half pixel smeared every 1-px line that stands on a whole pixel inside it (the bottom
  // pill's frame over two rows, brownish beside the sharp right one). At most half a pixel from the camera, the cards' hit tests
  // unchanged; at any other zoom the content is resampled anyway and the camera stays exact (the zoom about the pointer, r12-p17b)
  const dpr = PixelRatio.get();
  const worldStyle = useAnimatedStyle(() => {
    const z = camZ.value;
    const tx = -camX.value * z;
    const ty = -camY.value * z;
    const whole = z === 1;
    return { transform: [{ translateX: whole ? tx + pixelSnap(tx, dpr) : tx }, { translateY: whole ? ty + pixelSnap(ty, dpr) : ty }, { scale: z }] };
  });
  // guides: 1 × 1 views stretched along the guide and thinned to one screen px (scale about their centre, hence the half px)
  const vGuide = useAnimatedStyle(() => {
    const z = camZ.value;
    const len = Math.max(0, vTo.value - vFrom.value);
    return { opacity: vOn.value, transform: [{ translateX: vAt.value - 0.5 }, { translateY: vFrom.value - 0.5 + len / 2 }, { scaleX: 1 / z }, { scaleY: len }] };
  });
  const hGuide = useAnimatedStyle(() => {
    const z = camZ.value;
    const len = Math.max(0, hTo.value - hFrom.value);
    return { opacity: hOn.value, transform: [{ translateX: hFrom.value - 0.5 + len / 2 }, { translateY: hAt.value - 0.5 }, { scaleX: len }, { scaleY: 1 / z }] };
  });
  // r13-g1 (G1-E5): the marquee in the surface's screen px above the world – its frame exactly 1 px at every zoom (a 1 / zoom border
  // in the scaled world was rounded up to one layout px by the browser: 2 px on the screen at 200 %)
  const marqueeStyle = useAnimatedStyle(() => {
    // hidden: the same values every frame, so a pan or a zoom without a marquee writes nothing to it
    if (mOn.value === 0) return { opacity: 0, width: 0, height: 0, transform: [{ translateX: 0 }, { translateY: 0 }] };
    const z = camZ.value;
    const x = (Math.min(mX0.value, mX1.value) - camX.value) * z;
    const y = (Math.min(mY0.value, mY1.value) - camY.value) * z;
    return { opacity: mOn.value, width: Math.abs(mX1.value - mX0.value) * z, height: Math.abs(mY1.value - mY0.value) * z, transform: [{ translateX: x }, { translateY: y }] };
  });
  // r13-pw1 (PW1-E4): the outline of the note an empty marquee becomes, above the marquee's frame – its size after PW1-E3 (least and
  // largest size from the top-left corner), the card's shape in screen px; none while the marquee touches a mounted card (what is in
  // view: the release asks every card, cardsInRect), with Umschalt, in a mode without notes or under 24 px. Per frame only the
  // marquee's, the camera's and the mounted cards' SharedValues (each on its own): no render. r14-pw (E28 (2)): at most the write
  // limit of a note (`noteMax`, a number – it changes with a sync run's answer, never per frame)
  const marqueeNoteStyle = useAnimatedStyle(() => {
    const none = { opacity: 0, width: 0, height: 0, borderRadius: 0, transform: [{ translateX: 0 }, { translateY: 0 }] };
    if (mOn.value === 0 || mNoteOff.value === 1 || shiftKeyAtPress.value === 1) return none;
    const x0 = mX0.value;
    const y0 = mY0.value;
    const x1 = mX1.value;
    const y1 = mY1.value;
    const z = camZ.value;
    if (marqueeTouches(others.value, x0, y0, x1, y1)) return none;
    const note = noteFromMarquee(x0, y0, x1, y1, z, noteMax);
    if (!note) return none;
    // R13-PW1-V2: the dashed edge wholly inside the selection's frame (inset by its width) – on it, each covered the other by half and
    // the edge read in two colours
    const e = MARQUEE_EDGE;
    return { opacity: 1, width: note.width * z - 2 * e, height: note.height * z - 2 * e, borderRadius: Math.max(0, RADIUS.card * z - e), transform: [{ translateX: (note.x - camX.value) * z + e }, { translateY: (note.y - camY.value) * z + e }] };
  });

  const shown = useMemo(() => {
    const set = new Set(mounted.ids);
    // paint order by z (sorted), only what the culling mounted
    return sorted.filter((c) => set.has(c.id));
  }, [sorted, mounted]);
  const order = useMemo(() => readingOrder(rects), [rects]);
  const carriedKey = selected.length > 1 ? `|${selected.join('|')}|` : '';
  const empty = ready && sorted.length === 0;

  return (
    <View style={styles.fill} onLayout={onLayout}>
      <GestureDetector gesture={surfaceGesture}>
        <View ref={surfaceRef} style={styles.surface} {...surfaceMark(focusId === undefined || !shown.some((c) => c.id === focusId))}>
          <Animated.View style={[styles.world, worldStyle, !viewReady && styles.hidden]}>
            <DotGrid area={mounted.area} zoom={camZ} theme={theme} />
            {/* r13-z0: the connections below the card shapes and every card (Z-E2) */}
            <CanvasEdgeLayer theme={theme} />
            <CanvasEdgeLive canvasId={canvasId} rectOf={cardRectOf} zoom={camZ} theme={theme} />
            <SketchLayer theme={theme} mounted={mounted.ids} />
            {shown.map((c) => {
              const i = indexOf.get(c.id) ?? 0;
              const chosen = selected.includes(c.id);
              const r = rects[i];
              return (
                <CanvasCardView
                  key={c.id}
                  card={c}
                  height={r?.height ?? CARD_SIZES[c.kind].minHeight}
                  detail={detail}
                  theme={theme}
                  density={density}
                  camX={camX}
                  camY={camY}
                  zoom={camZ}
                  areaWidth={vw}
                  others={others}
                  guides={guides}
                  group={group}
                  zone={zone}
                  surfacePan={surfacePan}
                  surfaceTap={surfaceTap}
                  surfaceMarquee={surfaceMarquee}
                  surfaceHold={surfaceHold}
                  surfacePinch={surfacePinch}
                  selected={chosen}
                  primary={c.id === primary}
                  inGroup={chosen && selected.length > 1}
                  carried={chosen ? carriedKey : ''}
                  editing={editing?.id === c.id ? editing.kind : undefined}
                  editRequest={editing?.id === c.id ? editing.request : 0}
                  editCaret={editing?.id === c.id ? editing.caret : undefined}
                  editWord={editing?.id === c.id ? !!editing.word : false}
                  whole={shownWhole.has(c.id)}
                  overflows={overflows[i] ?? false}
                  grips={(touch && !phone && c.id === primary) || sizing === c.id || (selectMode && chosen && !phone)}
                  arrows={(edgeSides.get(c.id) ?? 0) & (ARROW_RIGHT | ARROW_BOTTOM)}
                  measureKey={keys[i] ?? c.id}
                  focused={focusId === c.id}
                  touch={touch}
                  cancelLift={cancelLift}
                  onLift={onLift}
                  onRelease={onRelease}
                  onSettled={onSettled}
                  onTap={onTap}
                  onResize={onResize}
                  onResizing={onResizing}
                  onPress={WEB ? undefined : onPress}
                  draft={draft}
                  onMenu={onMenu}
                  onFocusCard={onFocusCard}
                />
              );
            })}
            {/* r13-g15 (G15-E2): pictures on their way, above the cards at their cards' final rectangles */}
            <CanvasImagePlaceholders canvasId={canvasId} theme={theme} />
            {/* r13-z0: the line drawn from a point (above the cards), the chosen connection's „⋯“ or label field */}
            <EdgeDraftLayer draft={draft} theme={theme} />
            <EdgeChoice canvasId={canvasId} zoom={camZ} theme={theme} touch={touch} />
            <Animated.View style={[styles.guide, { backgroundColor: theme.c.accent }, vGuide]} {...GUIDE_MARK} />
            <Animated.View style={[styles.guide, { backgroundColor: theme.c.accent }, hGuide]} {...GUIDE_MARK} />
          </Animated.View>
          {/* r13-g1 (G1-E5, N098 V423): no fill – what lies below stays fully visible */}
          <Animated.View style={[styles.marquee, { borderColor: theme.c.accent }, marqueeStyle]} {...MARQUEE_MARK} />
          {/* r13-pw1 (PW1-E4): the note an empty marquee becomes – a card's shape dashed in the frames' `controlEdge` above the
              selection's `accent` frame, its face a light `surface` (it shows only where the marquee touches no card: nothing it
              could hide; the selection over cards stays transparent, V423) */}
          <Animated.View style={[styles.marqueeNote, { borderColor: theme.c.controlEdge }, marqueeNoteStyle]} {...MARQUEE_NOTE_MARK}>
            <View style={[styles.marqueeNoteFace, { backgroundColor: theme.c.surface }]} />
          </Animated.View>
          <DeleteZoneView zone={zone} theme={theme} />
          {empty ? <EmptyState canvasId={canvasId} theme={theme} touch={touch} /> : null}
          <LiveLine selected={selected} order={order} canvasId={canvasId} theme={theme} />
        </View>
      </GestureDetector>
      {/* r13-gk2 (N187, SPEZ §6.1): the islands – the pinboard's name, the tools, the zoom – beside the surface's gestures, so a
          press on them is never a tap of the surface; on the phone the tools replace the floating „+“ (R5-E7) */}
      <CanvasIslands canvasId={canvasId} lifted={zone.on} />
      {/* r13-z0 (Z-E3): the target mode's bar – beside the surface's gestures, so its „Abbrechen“ is never a tap of the surface */}
      <ConnectHint theme={theme} compact={phone} />
      <CanvasDragLock />
    </View>
  );
}

/** Web: the surface is one tab stop (roving focus: while a card holds the focus, that card is the stop). */
function surfaceMark(tabStop: boolean): object {
  if (!WEB) return {};
  return { dataSet: { canvas: '1' }, tabIndex: tabStop ? 0 : -1, role: 'application', 'aria-label': 'Pinnwand', 'aria-roledescription': 'Pinnwand' };
}

/**
 * The quiet dot grid (requirement 1: „Punkte in `border`, 24 px, ab 60 % Zoom sichtbar, im Web als wiederholtes Hintergrundbild,
 * nativ react-native-svg-Pattern“): a layer in world units over the culling's area (it moves with the world, nothing per frame),
 * re-drawn with the area; its opacity follows the zoom (one mapper).
 */
const DotGrid = memo(function DotGrid({ area, zoom, theme }: { area: Rect; zoom: SharedValueNumber; theme: Theme }) {
  const fade = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, (zoom.value - 0.55) / 0.05)) }));
  const ref = useRef<View>(null);
  const x = Math.floor(area.x / 24) * 24;
  const y = Math.floor(area.y / 24) * 24;
  const width = Math.ceil((area.x + area.width - x) / 24) * 24;
  const height = Math.ceil((area.y + area.height - y) / 24) * 24;
  const shown = width > 0 && height > 0;
  // web: the dots as a repeated background on the layer's node – set again whenever the node appears (P17B-B5: the first render
  // has no culling area yet and no node, an effect bound to the colour alone never ran again)
  useLayoutEffect(() => {
    if (!WEB || !shown) return;
    const el = ref.current as unknown as HTMLElement | null;
    if (!el) return;
    el.style.backgroundImage = `radial-gradient(circle at 12px 12px, ${theme.c.border} 1.2px, transparent 1.7px)`;
    el.style.backgroundSize = '24px 24px';
  }, [theme.c.border, shown]);
  if (!shown) return null;
  return (
    <Animated.View ref={ref} style={[styles.grid, { left: x, top: y, width, height }, fade]} {...(WEB ? { dataSet: { canvasgrid: '1' } } : {})}>
      {WEB ? null : (
        <Svg width={width} height={height}>
          <Defs>
            <Pattern id="canvas-dots" x="0" y="0" width="24" height="24" patternUnits="userSpaceOnUse">
              <Circle cx="12" cy="12" r="1.2" fill={theme.c.border} />
            </Pattern>
          </Defs>
          <SvgRect x="0" y="0" width={width} height={height} fill="url(#canvas-dots)" />
        </Svg>
      )}
    </Animated.View>
  );
});

type SharedValueNumber = SharedValue<number>;

/**
 * The cards over the mounting budget (P17B-B2) as plain shapes in ONE drawing: the card's rectangle on `surface` with its edge,
 * radius 8 – at the zoom where this happens (about 25 %) a card shows only its title and colour anyway. Re-drawn with the culling.
 */
const SketchLayer = memo(function SketchLayer({ theme, mounted }: { theme: Theme; mounted: readonly Id[] }) {
  return WEB ? <SketchLayerWeb theme={theme} /> : <SketchLayerNative theme={theme} mounted={mounted} />;
});

/** The rectangle around the shapes (world units). */
function sketchBounds(cards: readonly CullCard[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of cards) {
    x0 = Math.min(x0, c.x);
    y0 = Math.min(y0, c.y);
    x1 = Math.max(x1, c.x + c.width);
    y1 = Math.max(y1, c.y + c.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * Web: the shapes are written into the layer's element directly (one SVG string), outside React – an update at each culling must
 * not interrupt the transition that mounts the cards (a restarted render of the surface would count twice). Cards mounted
 * meanwhile lie above their shape and hide it.
 */
function SketchLayerWeb({ theme }: { theme: Theme }) {
  const ref = useRef<View>(null);
  useEffect(() => {
    const el = ref.current as unknown as HTMLElement | null;
    if (!el) return;
    const draw = (cards: readonly CullCard[]) => {
      el.dataset.canvassketch = String(cards.length);
      if (cards.length === 0) {
        el.innerHTML = '';
        return;
      }
      const b = sketchBounds(cards);
      el.style.left = `${b.x}px`;
      el.style.top = `${b.y}px`;
      el.style.width = `${b.width}px`;
      el.style.height = `${b.height}px`;
      const rects = cards
        .map((c) => `<rect x="${c.x - b.x + 0.5}" y="${c.y - b.y + 0.5}" width="${Math.max(0, c.width - 1)}" height="${Math.max(0, c.height - 1)}" rx="${RADIUS.card}" ry="${RADIUS.card}"/>`)
        .join('');
      el.innerHTML = `<svg width="${b.width}" height="${b.height}" fill="${theme.c.surface}" stroke="${theme.c.border}" stroke-width="1">${rects}</svg>`;
    };
    draw(useSketch.getState().cards);
    return useSketch.subscribe((st) => draw(st.cards));
  }, [theme]);
  return <View ref={ref} style={styles.sketch} {...(WEB ? { dataSet: { canvassketch: '0' } } : {})} />;
}

/** Native: the same shapes as react-native-svg rects (no transition to interrupt there in the same way). */
function SketchLayerNative({ theme, mounted }: { theme: Theme; mounted: readonly Id[] }) {
  const all = useSketch((st) => st.cards);
  const cards = useMemo(() => {
    const on = new Set(mounted);
    return all.filter((c) => !on.has(c.id));
  }, [all, mounted]);
  if (cards.length === 0) return null;
  const b = sketchBounds(cards);
  return (
    <View style={[styles.sketch, { left: b.x, top: b.y, width: b.width, height: b.height }]}>
      <Svg width={b.width} height={b.height}>
        {cards.map((c) => (
          <SvgRect key={c.id} x={c.x - b.x + 0.5} y={c.y - b.y + 0.5} width={Math.max(0, c.width - 1)} height={Math.max(0, c.height - 1)} rx={RADIUS.card} ry={RADIUS.card} fill={theme.c.surface} stroke={theme.c.border} strokeWidth={1} />
        ))}
      </Svg>
    </View>
  );
}

/**
 * „Von der Pinnwand entfernen“ at the bottom of the surface while a card is lifted (requirement 4; the look of Paket 5's delete
 * zones: bin and text in `bad`, dashed edge, fills with `bad` under the pointer) – its own instance with the pinboard's own phase,
 * never DragShared.phase. Fades in within 160 ms; never takes a pointer (the card's drag hits it, deleteZone.ts).
 */
const DeleteZoneView = memo(function DeleteZoneView({ zone, theme }: { zone: CanvasZone; theme: Theme }) {
  const { on, hover, width, height } = zone;
  const box = useAnimatedStyle(() => {
    const r = deleteZoneRect({ width: width.value, height: height.value });
    return { left: r.x, top: r.y, width: r.width, height: r.height, opacity: withTiming(on.value, { duration: 160 }) };
  });
  const fill = useAnimatedStyle(() => ({ opacity: withTiming(hover.value, { duration: 120 }) }));
  return (
    <Animated.View style={[styles.zone, { borderColor: theme.c.bad, backgroundColor: theme.c.surface }, box]} {...(WEB ? { dataSet: { canvaszone: '1' }, 'aria-hidden': true } : {})}>
      {/* the fill inside the 1.5-px dashed edge: the zone's corner less the edge, or a corner would show (as DropMarks' snapFill) */}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.c.bad, borderRadius: RADIUS.surface - ZONE_EDGE }, fill]} />
      <ZoneLabel theme={theme} hover={hover} />
    </Animated.View>
  );
});

function ZoneLabel({ theme, hover }: { theme: Theme; hover: SharedValueNumber }) {
  const off = useAnimatedStyle(() => ({ opacity: 1 - hover.value }));
  const onStyle = useAnimatedStyle(() => ({ opacity: hover.value }));
  const row = (color: string) => (
    <>
      <Trash2 size={18} color={color} />
      <Text style={[styles.zoneText, { color, fontFamily: FONT.uiMedium }]}>Von der Pinnwand entfernen</Text>
    </>
  );
  return (
    <>
      <Animated.View style={[styles.zoneRow, off]}>{row(theme.c.bad)}</Animated.View>
      <Animated.View style={[styles.zoneRow, styles.zoneRowOver, onStyle]}>{row(theme.c.badContrast)}</Animated.View>
    </>
  );
}

/** Requirement 1b: an empty pinboard says how to begin, with „+ Notiz“ and „+ Dokument“. */
function EmptyState({ canvasId, theme, touch }: { canvasId: Id; theme: Theme; touch: boolean }) {
  // r13-g15: a picture on its way is the board's first card – the hint steps aside for it
  const arriving = useImagePlaceholders((s) => s.list.some((p) => p.canvasId === canvasId));
  if (arriving) return null;
  return (
    <View style={styles.empty} {...(WEB ? { dataSet: { canvasempty: '1' } } : {})}>
      <Text style={[styles.emptyText, { color: theme.c.ink2, fontFamily: FONT.ui }]}>
        {touch ? 'Doppeltipp oder „Notiz“ unten legt eine Notiz an' : 'Doppelklick oder N legt eine Notiz an · „Dokument“ unten fügt ein vorhandenes ein'}
      </Text>
      <View style={styles.emptyButtons}>
        {/* r14-kg2 (ME17): the plus sign before the word, what is read out stays „+ Notiz“, „+ Dokument“ */}
        <Chip theme={theme} label="Notiz" glyph={plusGlyph()} glyphSize={PLUS_SIGN_PX} accessibilityLabel="+ Notiz" onPress={() => void createNoteAt()} />
        <Chip theme={theme} label="Dokument" glyph={plusGlyph()} glyphSize={PLUS_SIGN_PX} accessibilityLabel="+ Dokument" onPress={() => openCanvasPicker()} />
      </View>
    </View>
  );
}

/** The live line of the surface (requirement 7: „Notiz „Einkauf“ ausgewählt, 3 von 12“). */
function LiveLine({ selected, order, canvasId, theme }: { selected: readonly Id[]; order: readonly Id[]; canvasId: Id; theme: Theme }) {
  const id = primaryCard(selected);
  const card = useAppStore((s) => (id ? s.canvasCards.get(canvasId)?.get(id) : undefined));
  const title = useAppStore((s) => (!card ? undefined : card.kind === 'item' ? s.items[card.refId]?.title : card.kind === 'image' ? (s.assets.has(card.refId) ? imageTitle(s.assets.get(card.refId)) : undefined) : s.docIndex.get(card.refId)?.title));
  // r13-z0 (Z-E4): a chosen connection says „Verbindung von „A“ nach „B“ ausgewählt“ (with its label)
  const chosenEdge = useCanvasUi((s) => s.edge);
  const edgeText = useAppStore((s) => {
    const edge = chosenEdge ? s.canvasEdges.get(canvasId)?.get(chosenEdge) : undefined;
    return edge ? `${edgeAccessibleName(cardTitleOf(s, edge.fromCardId), cardTitleOf(s, edge.toCardId), edge.label)} ausgewählt` : '';
  });
  const text = selected.length === 0 ? (chosenEdge ? edgeText : '') : selectionAnnouncement(card?.kind, title, id ? order.indexOf(id) : -1, order.length, selected.length);
  return (
    <Text style={[styles.live, { color: theme.c.ink }]} accessibilityLiveRegion="polite" {...(WEB ? { 'aria-live': 'polite', dataSet: { canvaslive: '1' } } : {})}>
      {text}
    </Text>
  );
}

/** The delete zone's dashed edge, px; its fill takes the zone's corner less this (r14-fm1, DURCHSICHT §4.1). */
const ZONE_EDGE = 1.5;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  surface: { flex: 1, overflow: 'hidden', ...(NO_OUTLINE as object) },
  // 0 × 0 at the top left: the transform's origin is the world's origin
  world: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
  hidden: { opacity: 0 },
  grid: { position: 'absolute', pointerEvents: 'none' },
  sketch: { position: 'absolute', pointerEvents: 'none' },
  guide: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0, pointerEvents: 'none', zIndex: 4 },
  marquee: { position: 'absolute', left: 0, top: 0, opacity: 0, borderWidth: MARQUEE_EDGE, pointerEvents: 'none', zIndex: 4 },
  // r13-pw1 (PW1-E4): 1.5 px dashed (colour `controlEdge`) around a face of 60 % `surface` (the dot grid shows through); placed
  // and rounded by its style, the face clipped to the rounding
  marqueeNote: { position: 'absolute', left: 0, top: 0, opacity: 0, borderWidth: 1.5, borderStyle: 'dashed', overflow: 'hidden', pointerEvents: 'none', zIndex: 4 },
  marqueeNoteFace: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, opacity: 0.6 },
  zone: { position: 'absolute', borderWidth: ZONE_EDGE, borderStyle: 'dashed', borderRadius: RADIUS.surface, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
  zoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  zoneRowOver: { position: 'absolute' },
  zoneText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  empty: { position: 'absolute', left: 24, right: 24, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 16, pointerEvents: 'box-none' },
  emptyText: { maxWidth: 440, fontSize: TYPE.body, lineHeight: LINE.body, textAlign: 'center' },
  emptyButtons: { flexDirection: 'row', gap: 8 },
  live: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none' },
});

