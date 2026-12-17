// The controls at a pinboard card's gesture area (r12c/p17b requirements 3, 5, 6; since r13-gk4 after N187 and
// docs/runde13/n187/SPEZ.md §6.3, §6.4): they lie over the card in the same world place (its SharedValues), as a sibling of the
// card's gesture detector – a press on them is never a tap, a drag or a double tap of the card (as the board's card checkbox,
// r12s/p04). Mounted only where there is something to show; the mappers read the card's own values only.
// - The chosen card, calm (§6.3): a ring 2 px in `accent`, 3 px outside the card, radius 11; its „⋯“ ABOVE its top-right corner
//   for every kind (Entscheid der Leitung 2026-11-15 nach N043, R13-GK4-B2: inside it covered a note's text at 80 % and 67 % and
//   under a long first line – SPEZ §6.3 „innen“ is overholt): the face 28 × 28 (corner 4 since r14-fm1, before 6; `surface` with a 1-px edge) flush with
//   the card's right edge, 4 px above the ring (CARD_ROW); at the touch its hit of 44 reaches 8 px beyond the edge and 16 px up,
//   the face flush as with a mouse (R13-GK4-B7). The card shows the same text chosen as at rest. Never points without the tool.
// - r14-pw (Auftrag runde14-1.0.2-teil-c Paket PW, E27; N214
// GK4's corner grip is gone): the size pills of before GK4 (4e6d649^) – one on the right edge (width),
//   one on the bottom edge (height: a note and a document always, an item or image card only with a fixed height), 6 × 24, at the
//   touch on the chosen card 6 × 28, `surface` with 1 px `accent` (a hovered card's `controlEdge`) and `shadow1`, filled while
//   pulled (the bottom one also while the height is fixed), 32 long under the mouse (CSS); on the ring's middle line. In the middle
//   of the edge; where a connection begins or ends there (`arrows`, edges.ts edgeSidesOf) the middle ± 16 stays free for its head
//   and the pill begins 4 px after it towards the corner, shortened to the ring's straight part, left out below 10 px
//   (cardTap.ts pillPlace). The band to pull is the whole edge (12 with a mouse, 44 at the
//   touch, gripBands; the right one also over the square below the corner, R14-PW-B3) but that free middle – a press there is the
//   arrow's (R13-GK4-B2); on an item card the right band lies above its checkbox's hit up to the drawn circle (R14-PW-B1). The
//   width clamps at the write limit of now (E28: cardWidthLimit.ts, at least the
//   width at the start – „nie schmaler“); ONE resizeCard with undo; a double click on the bottom pill gives the height back to
//   the content. With a mouse on the chosen and the hovered card, at the touch from 768 px on the chosen card, on the phone
//   after „Größe ändern“.
// - An item card's field chip (r13-u3 requirement 3, U-E4: the day or week, it opens the card's small window – Erledigt, Woche,
//   Tag, Zeitbereich, Spalte, Dokumente; CanvasCardMenu `fields`) stands on the same row over its top-LEFT corner, flush with the
//   left edge (R13-GK4-G1, Leitung): the middle of the top edge stays free (± 16 px), so an arrow arriving there shows its head;
//   where the card is too narrow for that the chip drops its chevron, and then stands below the card at the left (fieldChipPlace).
//   As high as the „⋯“ (28, at the touch the face of 28 in a hit of 44): one row, one height.
// - The tool „Pfeil“ (§6.4): only the ONE card under the pointer (touch: touched last; during a pull its source) shows a ring
//   1.5 px in `accentLine`, 3 px out, and its four points (CanvasEdgeTools, EdgePoints); no „⋯“, grip or chip meanwhile. A pad
//   over the body of every card takes the pull from it (PullPad), mounted when the tool comes on.
// - A card whose target is gone (a placeholder) carries its „Entfernen“ here too (P17C-B1): inside the face a finger's tap was the
//   card's tap (the gesture handler takes the touch), and at 46 % its text button was 12 px high.
// While a note's or a document's text is written in its card, its controls lie above it (R13-U3-B2) and its height pill rests.

import { CalendarDays, ChevronDown, Ellipsis } from 'lucide-react-native';
import { memo, type MutableRefObject, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { PixelRatio, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, type LongPressGesture, type PanGesture, PointerType, type TapGesture } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { pointsCard } from '@/core/canvas/arrowTool';
import { CARD_MAX_HEIGHT, CARD_SIZES, cardResizeMax, ESTIMATE, imageAspect, imageCardHeight } from '@/core/canvas/autoSize';
import { ARROW_BOTTOM, ARROW_RIGHT, bandInnerMax, CARD_CORNER, CARD_RING_OUT, CARD_ROW, type CardControlsBeside, fieldChipPlace, freeMiddle, GRIP_BAND, GRIP_LEAST, GRIP_PILL, gripBands, hasHeightPill, onCardControls, pillPlace, pixelSnap, RING_MIDDLE, sizeChanged, writeBandInset } from '@/core/canvas/cardTap';
import type { Rect } from '@/core/canvas/geometry';
import { shownDone } from '@/core/domain/doneFilter';
import { dayLabel, weekdayLabel, weekLabel } from '@/core/domain/isoWeek';
import { isEvent } from '@/core/domain/itemKind';
import type { CanvasCard, Id } from '@/core/domain/types';
import type { Density } from '@/core/layout/density';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { CardCheckbox } from '@/ui/board/CardCheckbox';
import { Text } from '@/ui/common/AppText';
import { elementAnchorOf, type MenuAnchor } from '@/ui/common/ContextMenu';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import type { MarkdownFieldHandle } from '@/ui/markdown/MarkdownField';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { openItemFields } from './canvasActions';
import { useCardWriteMax } from './cardWidthLimit';
import { type EdgeDraft, EdgePoints, PullPad } from './CanvasEdgeTools';
import { useCanvasHover } from './canvasHover';
import { type CardEditKind, useCanvasUi, writesText } from './canvasUi';
import { FLOATING_TOOLBAR, type ToolbarPlace, WriteToolbar } from './CanvasWriteToolbar';
import { useWholeSlots } from './wholeSlots';

export interface CanvasCardControlsProps {
  card: CanvasCard;
  theme: Theme;
  density: Density;
  px: SharedValue<number>;
  py: SharedValue<number>;
  w: SharedValue<number>;
  h: SharedValue<number>;
  phase: SharedValue<number>;
  resizing: SharedValue<number>;
  zoom: SharedValue<number>;
  selected: boolean;
  primary: boolean;
  grips: boolean;
  /** r14-pw (E27): the right and bottom side with a connection (ARROW_RIGHT, ARROW_BOTTOM) – the pill steps beside the middle. */
  arrows: number;
  touch: boolean;
  editing: CardEditKind | undefined;
  /** A long document's preview cuts its text off (at the full level): „Ganz zeigen“ at its bottom left (P17C-F1). */
  cut: boolean;
  surfacePan: PanGesture;
  surfaceTap: TapGesture;
  /** The surface's marquee: a press on a grip never starts one (R13-S6-B6). */
  surfaceMarquee: PanGesture;
  /**
   * r14-gl6 (R14-GL6-B1): the surface's hold on free space (its menu, r14-pt) – a finger resting on a grip's band beyond the card
   * never opens it; the grip keeps the press (before, a rest of 450 ms on the bottom pill took the pull away).
   */
  surfaceHold?: LongPressGesture;
  /** One resize with undo; r14-gl6 (PW-7): the answer says whether it wrote (false: the card view puts the store's size back). */
  onResize: (id: Id, size: { width?: number; height?: number | null }) => Promise<boolean> | void;
  /** r14-gl6 (PW-8): a single tap on a grip's band of the chosen card is the card's (as a tap on the card at that point). */
  onBandTap?: (id: Id, x: number, y: number, touch: boolean, fraction: number) => void;
  /** r13-z0: a size grip starts (true) or is given up without a size (false) – the card's connections follow it meanwhile. */
  onResizing?: (id: Id, on: boolean) => void;
  /** r13-z0 (Z-E3): the line drawn from the card's connection points; absent = no points. */
  draft?: EdgeDraft;
  /** r14-mf (E24): the card menu's anchor – the card with its „⋯“ (the menu stands under, over or beside it, never on it). */
  onMenu: (id: Id, anchor: MenuAnchor) => void;
  /**
   * r14-gl6 Nachbesserung (R14-GL6-G2): the floating toolbar of the text written in the card is the controls' last layer – above
   * the ring and the pills –; its place (the card's, the camera's, the area's width) and the field's handle it runs.
   */
  place?: ToolbarPlace;
  fieldHandle?: MutableRefObject<MarkdownFieldHandle | null>;
}

const WEB = Platform.OS === 'web';
/** Web mark for tests: „Ganz zeigen“. */
const WHOLE_MARK = (WEB ? { dataSet: { cardwhole: '1' } } : {}) as object;
/** Web: the „⋯“ opens a menu (for assistive technology, as IconButton's). */
const HAS_POPUP_MENU = (WEB ? { 'aria-haspopup': 'menu' } : {}) as object;

function CanvasCardControlsImpl(props: CanvasCardControlsProps) {
  const { card, theme, px, py, w, h, phase, zoom, selected, primary, touch, editing } = props;
  // r13-gk4 (SPEZ §6.4): the tool „Pfeil“ – the hover counts only while it is on (no render of a card on hover without it)
  const arrow = useCanvasUi((s) => s.tool === 'arrow');
  // r14-mf (E24): the controls' node is as large as the card on the screen – the card menu stands beside it, never on it
  const overlayRef = useRef<View>(null);
  // r14-pw (E27): the mouse over the card shows its pills (as before GK4) – only the card entered and the card left render
  const overCard = useCanvasHover((s) => !touch && s.id === card.id);
  const hovered = arrow && overCard;
  const showGrips = !card.collapsed && !arrow && (props.grips || (!touch && (overCard || primary)));
  // also while an item card's title is written in the card: every tap on an item card puts the caret there (17b requirement 6),
  // so at touch its menu („Öffnen“ …) would otherwise never show (P17C-B1); a note or document written in place keeps its card clear
  const showMenu = primary && !arrow && !writesText(editing);
  const isItem = card.kind === 'item';
  // requirement 3: the field chip of the chosen item card (from 768 px; the phone opens the item's route)
  const wide = !usePhoneLayout();
  const showFields = isItem && primary && wide && !arrow && !card.collapsed;
  const orphan = useAppStore((s) => s.ready && (card.kind === 'item' ? !s.items[card.refId] : card.kind === 'image' ? !s.assets.has(card.refId) : !s.docIndex.has(card.refId)));
  // r13-gk4 (N187, SPEZ §6.2, §6.4, A12): points ONLY in the tool, at ONE card – a selector on one boolean per card (the tool's
  // card changes render the card it leaves and the card it enters, nothing per frame); never while its text is written in it
  const here = useCanvasUi((s) => pointsCard({ tool: s.tool, pulling: s.pulling, touched: s.touched, hovered: hovered ? card.id : undefined, touch }) === card.id);
  const showPoints = !!props.draft && here && !writesText(editing) && !orphan;
  // the pad of the card's body in the tool (PullPad) over every card: a finger has no hover, and a quick mouse presses before the
  // hover has mounted anything (a pad mounted on the pointer's way took the press half-way – the draft ran to the surface's edge;
  // picture sheet r13-gk4) – mounted once when the tool comes on, never on the pointer's way
  const showPad = !!props.draft && arrow && !writesText(editing) && !orphan;
  // r13-z0 (R13-Z0-B5): what this card shows at or beside it, for the surface's tap – a line below its controls never takes them
  const heightGrip = hasHeightGrip(card);
  const band = showGrips ? (touch ? GRIP_BAND.touch : GRIP_BAND.mouse) : 0;
  const arrows = props.arrows;
  // an item card's circle at its right (W20): the right band ends where it begins (bandInnerMax, R14-PW-B1)
  const circle = isItem && !card.collapsed;
  const fields = showFields && !orphan;
  const menu = showMenu ? (touch ? CARD_ROW.hit.touch : CARD_ROW.hit.mouse) : 0;
  // r14-gl6 (G-E16): its text written in it – at the touch the bands reach in only its padding (writeBandInset)
  const writing = writesText(editing);
  useEffect(() => {
    if (band === 0 && menu === 0) return;
    shownBeside.set(card.id, { band, heightGrip, arrows, circle, menu, fields, writing });
    return () => {
      shownBeside.delete(card.id);
    };
  }, [card.id, band, heightGrip, arrows, circle, menu, fields, writing]);
  const pos = useAnimatedStyle(() => ({
    width: w.value,
    height: h.value,
    // hidden while the card is lifted or lands (its own lift shadow and scale belong to the card)
    opacity: phase.value === 0 ? 1 : 0,
    transform: [{ translateX: px.value }, { translateY: py.value }],
  }));
  const showWhole = props.cut && !orphan && !card.collapsed;
  // r14-gl6 Nachbesserung (R14-GL6-G2): the floating toolbar of its text written in it, the last layer (above the ring and pills)
  const toolbar = writing && FLOATING_TOOLBAR && !!props.fieldHandle;
  useKeepFieldFocus(overlayRef, writing);
  const checkbox = circle ? <ItemCheckbox itemId={card.refId} theme={theme} density={props.density} touch={touch} /> : null;
  if (!selected && !showGrips && !showMenu && !isItem && !orphan && !showWhole && !showPoints && !showPad && !toolbar) return null;
  return (
    // above its card while the card is edited – its text or, R13-K1-B2, an item's title (CanvasCardView raises the card then)
    // r14-gf13: natively the controls keep the open details overlay (keepOpen) – the web's data-cardcontrols
    <Animated.View ref={overlayRef} style={[styles.overlay, editing !== undefined ? styles.overlayWriting : null, pos]} {...(WEB ? { dataSet: { cardcontrols: card.id } } : KEEP_OPEN_TOUCH)}>
      {selected && !arrow ? <Ring zoom={zoom} theme={theme} /> : null}
      {showPoints ? <Ring zoom={zoom} theme={theme} hot /> : null}
      {showPad && props.draft ? <PullPad cardId={card.id} px={px} py={py} w={w} h={h} draft={props.draft} surfacePan={props.surfacePan} surfaceTap={props.surfaceTap} surfaceMarquee={props.surfaceMarquee} /> : null}
      {showPoints && props.draft ? (
        <EdgePoints
          cardId={card.id}
          px={px}
          py={py}
          w={w}
          h={h}
          zoom={zoom}
          draft={props.draft}
          touch={touch}
          theme={theme}
          surfacePan={props.surfacePan}
          surfaceTap={props.surfaceTap}
          surfaceMarquee={props.surfaceMarquee}
        />
      ) : null}
      {/* the checkbox lies above the bottom band (W20, G9 – a control in a card goes before a grip band); the right band lies above
          the checkbox's hit but ends where its circle begins (R14-PW-B1: a finger on the right pill pulls, a tap on the circle ticks) */}
      {showGrips ? <Grips {...props} heightGrip={heightGrip} circle={circle} writing={writing} checkbox={checkbox} /> : checkbox}
      {showWhole ? <WholeButton cardId={card.id} theme={theme} zoom={zoom} h={h} touch={touch} /> : null}
      {orphan ? <OrphanRemove cardId={card.id} theme={theme} zoom={zoom} w={w} h={h} touch={touch} /> : null}
      {showMenu ? <MenuAbove card={card} cardRef={overlayRef} theme={theme} zoom={zoom} touch={touch} onMenu={props.onMenu} /> : null}
      {fields ? <FieldsButton card={card} theme={theme} zoom={zoom} w={w} h={h} touch={touch} /> : null}
      {toolbar && props.fieldHandle ? <WriteToolbar cardId={card.id} theme={theme} zoom={zoom} place={props.place} handle={props.fieldHandle} /> : null}
    </Animated.View>
  );
}

export const CanvasCardControls = memo(CanvasCardControlsImpl);

/**
 * R14-GL6-B4 (r14-gl6 Nachbesserung; GP-20 „ich schreibe weiter“): web – while the card's text is written in it, a mouse press on
 * its controls (a pill's band, the floating toolbar) keeps the field's focus, as a press on the card's own face does (FaceFrame):
 * they belong to the card, no „Wegklicken“. Before, the browser moved the focus to the surface on the mousedown – the pull worked,
 * the writing ended and the next keys went nowhere (the touch sends no such focus change). The gestures read pointer events and
 * stay untouched.
 */
function useKeepFieldFocus(ref: RefObject<View | null>, writing: boolean): void {
  useLayoutEffect(() => {
    const el = writing && WEB ? (ref.current as unknown as HTMLElement | null) : null;
    if (!el || typeof el.addEventListener !== 'function') return;
    // the main button only (a pull, a tap on a band or a tool): a right click there keeps the browser's own way, as before
    // (r13-z0 R13-Z0-B9 and B5: it ends the writing, a press in the free middle of a side then chooses the line there)
    const keep = (e: MouseEvent) => {
      if (e.button === 0) e.preventDefault();
    };
    el.addEventListener('mousedown', keep, true);
    return () => el.removeEventListener('mousedown', keep, true);
  }, [ref, writing]);
}

/**
 * r13-z0 (R13-Z0-B5, Anf. 4 „Griffe und ‚⋯‘ bleiben treffbar“): the controls each card shows at or beside it now – its grips' band
 * (r14-pw: without the free middle of a side with a connection), its „⋯“ and an item card's field chip (its measured width) –
 * written when they mount or change, never per frame. The surface's tap asks controlsAt before a connection's line: on a card's own
 * control the line never takes the press (the control keeps it, as it did before Z0, when no tap beside a card reached the surface).
 */
const shownBeside = new Map<Id, { band: number; heightGrip: boolean; arrows: number; circle: boolean; menu: number; fields: boolean; writing: boolean }>();
const chipWidths = new Map<Id, number>();

/** Whether a press at (x, y) – world units – lies on the controls a card shows beside it (`rectOf`: the card as drawn). */
export function controlsAt(x: number, y: number, zoom: number, rectOf: (id: Id) => Rect | undefined): boolean {
  for (const [id, s] of shownBeside) {
    const r = rectOf(id);
    if (!r) continue;
    const c: CardControlsBeside = { band: s.band, heightGrip: s.heightGrip, arrows: s.arrows, circle: s.circle, menu: s.menu, chip: s.fields ? (chipWidths.get(id) ?? 0) : 0, writing: s.writing };
    if (onCardControls(x, y, r, zoom, c)) return true;
  }
  return false;
}

/** The bottom pill (cardTap hasHeightPill): a note, a document – also while written (r14-gl6, E27) –, an item or image card only with a fixed height. */
function hasHeightGrip(card: CanvasCard): boolean {
  return hasHeightPill(card.kind, card.height !== undefined);
}

/**
 * The ring around a card, drawn at screen size outside it whatever the zoom (SPEZ §6.3, §6.4): chosen 2 px in `accent`, the card
 * of the tool („hot“) 1.5 px in `accentLine`; both 3 px out (the outer edge), radius 11 there.
 */
function Ring({ zoom, theme, hot }: { zoom: SharedValue<number>; theme: Theme; hot?: boolean }) {
  const width = hot ? 1.5 : 2;
  const style = useAnimatedStyle(() => {
    const r = RING_OUT / zoom.value;
    return { top: -r, left: -r, right: -r, bottom: -r, borderWidth: width / zoom.value, borderRadius: RADIUS.card + r };
  });
  return <Animated.View style={[styles.ring, { borderColor: hot ? theme.c.accentLine : theme.c.accent }, style]} {...(WEB ? { dataSet: { cardring: hot ? 'tool' : 'chosen' } } : {})} />;
}

/** The ring's outer edge outside the card, screen px (radius RADIUS.card + 3 = 11 there, SPEZ §6.3). */
const RING_OUT = CARD_RING_OUT;

function ItemCheckbox({ itemId, theme, density, touch }: { itemId: Id; theme: Theme; density: Density; touch: boolean }) {
  const item = useAppStore((s) => s.items[itemId]);
  if (!item) return null;
  return <CardCheckbox itemId={item.id} title={item.title} done={shownDone(item)} event={isEvent(item)} theme={theme} density={density} touch={touch} />;
}

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/**
 * „Entfernen“ of a placeholder (requirement 1b, 17c requirement 3): just below the middle of the card, under its „Ziel gelöscht“,
 * drawn at screen size (scaled by 1 / zoom about its top centre) – 44 px to hit at touch, 28 with a mouse.
 * P17C-F2: drawing and hit area stay inside the card at every zoom – a short card at a small zoom (an item card at 46 %: 35 px)
 * has no 44 px below its middle, and the button reached into the card under it. There the button is as high as the card allows
 * (its height less 2 px), stands at the card's bottom and covers the small „Ziel gelöscht“ in the placeholder's own ground; it is
 * never wider than the card. Read per frame from the card's own values and the zoom (single SharedValues), no render.
 */
function OrphanRemove({ cardId, theme, zoom, w, h, touch }: { cardId: Id; theme: Theme; zoom: SharedValue<number>; w: SharedValue<number>; h: SharedValue<number>; touch: boolean }) {
  const target = touch ? 44 : 28;
  const ground = theme.c.ground;
  const style = useAnimatedStyle(() => {
    const z = zoom.value;
    const card = h.value * z;
    // below the middle when the button fits there; else as high as the card allows, at its bottom (1 px inside)
    const fits = card / 2 >= target;
    const height = fits ? target : Math.max(0, Math.min(target, card - 2));
    return {
      top: fits ? h.value / 2 : Math.max(0, h.value - (height + 1) / z),
      height,
      maxWidth: Math.max(0, w.value * z - 2),
      backgroundColor: fits ? 'transparent' : ground,
      transform: [{ scale: 1 / z }],
    };
  });
  return (
    <Animated.View style={[styles.orphanRow, style]}>
      <Pressable
        onPress={() => void useAppStore.getState().removeCards([cardId])}
        accessibilityRole="button"
        accessibilityLabel="Karte ohne Ziel entfernen"
        style={({ hovered, pressed }: HoverState) => [styles.orphanBtn, { backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}
      >
        <Text numberOfLines={1} style={[styles.orphanText, { color: theme.c.accentInk, fontFamily: FONT.uiMedium }]}>
          Entfernen
        </Text>
      </Pressable>
    </Animated.View>
  );
}

/**
 * „Ganz zeigen“ of a long document (KONZEPT-LEINWAND §3): at the card's bottom left over the face's fade, drawn at screen size
 * (scaled by 1 / zoom about its bottom left corner) – 44 px to hit at touch, 28 with a mouse. Beside the card's gesture area like
 * „Entfernen“ (P17C-F1: inside the face a finger's tap went to the card, and the text button was 26 px high).
 */
function WholeButton({ cardId, theme, zoom, h, touch }: { cardId: Id; theme: Theme; zoom: SharedValue<number>; h: SharedValue<number>; touch: boolean }) {
  // r14-gl5 Sammelrunde (R14-GL6-G6): on the slot of the line it replaces (the face measured it, web) – its middle on that line's
  // middle: its bottom (scaled about it) half its screen height below; else on the bottom edge. The button stays on the card (the
  // 44 px touch target reached below it near the bottom edge): what the edge holds back moves the text alone, in screen pixels
  // (at 820t it sat 2 px above the line)
  const center = useWholeSlots((s) => s.slots[cardId]?.center);
  const height = touch ? 44 : 28;
  const style = useAnimatedStyle(() => ({
    bottom: center === undefined ? 0 : Math.max(0, h.value - center - height / 2 / zoom.value),
    transform: [{ scale: 1 / zoom.value }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: center === undefined ? 0 : Math.max(0, center + height / 2 / zoom.value - h.value) * zoom.value }],
  }));
  return (
    <Animated.View style={[styles.whole, style]}>
      <Pressable
        onPress={() => useCanvasUi.getState().toggleWhole(cardId)}
        accessibilityRole="button"
        accessibilityLabel="Ganz zeigen"
        style={({ hovered, pressed }: HoverState) => [styles.wholeBtn, { height, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}
        {...WHOLE_MARK}
      >
        <Animated.View style={textStyle}>
          <Text numberOfLines={1} style={[styles.orphanText, { color: theme.c.accentInk, fontFamily: FONT.uiMedium }]}>
            Ganz zeigen
          </Text>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

/**
 * Opens the card menu at the pressed „⋯“: r14-mf (E24) under, over or beside the card with its ring and its „⋯“ (`card`: the
 * controls' node, as large as the card on the screen), never on it.
 */
function menuAt(node: View | null, card: View | null, cardId: Id, onMenu: CanvasCardControlsProps['onMenu']): void {
  elementAnchorOf(node, card, (anchor) => onMenu(cardId, anchor), { ring: RING_OUT });
}

/** The „⋯“'s face (SPEZ §6.3: 28 × 28) and its hit (28 with a mouse, 44 at the touch), screen px. */
const MENU_FACE = CARD_ROW.face;
const MENU_BOX = CARD_ROW.hit.touch;

/**
 * „⋯“ of a chosen card, every kind (R13-GK4-B2, -G1, -B7; Leitung 2026-11-15): above its top-right corner, drawn at screen size
 * whatever the zoom (scaled about the box's bottom-right corner) – the face flush with the card's right edge, its bottom CARD_ROW
 * `lift` (4 px above the ring) above the card; at the touch the box of 44 reaches 8 px beyond the edge and 16 px up, the face at
 * its bottom. Never over the card's text, at no zoom and no length of line.
 */
function MenuAbove({ card, cardRef, theme, zoom, touch, onMenu }: { card: CanvasCard; cardRef: RefObject<View | null>; theme: Theme; zoom: SharedValue<number>; touch: boolean; onMenu: CanvasCardControlsProps['onMenu'] }) {
  const box = touch ? MENU_BOX : MENU_FACE;
  const pad = (box - MENU_FACE) / 2;
  const style = useAnimatedStyle(() => {
    const z = zoom.value;
    return { right: -pad / z, marginBottom: CARD_ROW.lift / z, transform: [{ scale: 1 / z }] };
  });
  return (
    <Animated.View style={[styles.menu, { width: box, height: box }, style]} {...(WEB ? { dataSet: { cardmenu: card.id } } : {})}>
      <MenuButton cardId={card.id} cardRef={cardRef} theme={theme} touch={touch} onMenu={onMenu} />
    </Animated.View>
  );
}

/**
 * The „⋯“ button: its box is the hit (the face of 28 with a mouse, 44 at the touch), the face – corner RADIUS.control (4; überholt: 6), `surface` with a 1-px
 * edge, `Ellipsis` 16 in `ink2` – at the box's bottom, in the middle across.
 */
function MenuButton({ cardId, cardRef, theme, touch, onMenu }: { cardId: Id; cardRef: RefObject<View | null>; theme: Theme; touch: boolean; onMenu: CanvasCardControlsProps['onMenu'] }) {
  const ref = useRef<View>(null);
  const box = touch ? MENU_BOX : MENU_FACE;
  const pad = (box - MENU_FACE) / 2;
  return (
    <Pressable
      ref={ref}
      onPress={() => menuAt(ref.current, cardRef.current, cardId, onMenu)}
      accessibilityRole="button"
      accessibilityLabel="Kartenmenü"
      aria-expanded={false}
      {...HAS_POPUP_MENU}
      style={[styles.menuHit, { width: box, height: box }]}
    >
      {({ hovered, pressed }: HoverState) => (
        <View style={[styles.menuFace, { left: pad, top: box - MENU_FACE, backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : theme.c.surface, borderColor: theme.c.border }]}>
          <Ellipsis size={16} color={hovered ? theme.c.ink : theme.c.ink2} />
        </View>
      )}
    </Pressable>
  );
}

/** The field chip's padding and edge across (8 + 1 on each side), screen px: its width = its label's + this + the chevron's. */
const CHIP_FRAME = 2 * (8 + 1);

/**
 * The field chip of a chosen item card (r13-u3 requirement 3): on the row of its „⋯“ over its top-LEFT corner, flush with the left
 * edge (R13-GK4-G1, Leitung 2026-11-15: the middle of the top edge stays free for an arriving arrow's head) – drawn at screen size
 * (scaled by 1 / zoom about its top-left corner) – its day („Di 13. Okt.“) or else its week, a chevron: a press opens the card's
 * small window under it. Where the card is too narrow on the screen it drops its chevron, then stands below the card at the left
 * (fieldChipPlace; read per zoom frame from single SharedValues, no render). 28 px high like the „⋯“, 44 to hit at the touch (the
 * face at the hit's bottom above the card, at its top below it).
 */
function FieldsButton({ card, theme, zoom, w, h, touch }: { card: CanvasCard; theme: Theme; zoom: SharedValue<number>; w: SharedValue<number>; h: SharedValue<number>; touch: boolean }) {
  const item = useAppStore((s) => s.items[card.refId]);
  const ref = useRef<View>(null);
  const box = touch ? MENU_BOX : MENU_FACE;
  // the chip with its chevron, screen px (0 until its label is measured)
  const full = useSharedValue(0);
  const style = useAnimatedStyle(() => {
    const z = zoom.value;
    const below = fieldChipPlace(w.value * z, full.value) === 'below';
    return { top: below ? h.value + CARD_ROW.lift / z : -(CARD_ROW.lift + box) / z, transform: [{ scale: 1 / z }] };
  });
  // the face at the hit's bottom above the card (on the „⋯“'s line), at its top below it
  const facePad = useAnimatedStyle(() => ({ paddingTop: fieldChipPlace(w.value * zoom.value, full.value) === 'below' ? 0 : box - MENU_FACE }));
  const chevron = useAnimatedStyle(() => {
    const shown = fieldChipPlace(w.value * zoom.value, full.value) === 'full';
    return { width: shown ? CARD_ROW.chevron : 0, opacity: shown ? 1 : 0 };
  });
  useEffect(
    () => () => {
      chipWidths.delete(card.id);
    },
    [card.id],
  );
  if (!item) return null;
  const when = item.date ? `${weekdayLabel(item.date)} ${dayLabel(item.date)}` : weekLabel(item.week);
  const press = () => {
    const node = ref.current;
    if (!node) return;
    if (WEB) {
      const r = (node as unknown as HTMLElement).getBoundingClientRect?.();
      if (r) openItemFields(card.id, { x: r.left, y: r.top, width: r.width, height: r.height });
      return;
    }
    node.measureInWindow((x, y, width, height) => openItemFields(card.id, { x, y, width, height }));
  };
  return (
    <Animated.View style={[styles.fields, style]} {...(WEB ? { dataSet: { cardfields: card.id } } : {})}>
      <Pressable ref={ref} onPress={press} accessibilityRole="button" accessibilityLabel={`Felder: ${when} – Erledigt, Woche, Tag, Spalte, Dokumente`} style={[styles.fieldsBtn, { height: box }]}>
        {({ hovered, pressed }: HoverState) => (
          <Animated.View style={facePad}>
            <View style={[styles.fieldsChip, { borderColor: theme.c.controlBorder, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : theme.c.surface }]}>
              <View
                style={styles.fieldsLabel}
                onLayout={(e) => {
                  const width = e.nativeEvent.layout.width + CHIP_FRAME + CARD_ROW.chevron;
                  full.value = width;
                  chipWidths.set(card.id, width);
                }}
              >
                <CalendarDays size={14} color={theme.c.ink2} />
                <Text numberOfLines={1} style={[styles.orphanText, { color: theme.c.ink2, fontFamily: FONT.uiMedium }]}>
                  {when}
                </Text>
              </View>
              <Animated.View style={[styles.fieldsChevron, chevron]} {...(WEB ? { dataSet: { cardfieldschevron: '1' } } : {})}>
                <ChevronDown size={14} color={theme.c.muted} />
              </Animated.View>
            </View>
          </Animated.View>
        )}
      </Pressable>
    </Animated.View>
  );
}

/** Which grip is being pulled (its pill filled with `accent`). */
const GRIP_NONE = 0;
const GRIP_WIDTH = 1;
const GRIP_HEIGHT = 2;
/**
 * r14-gl6: how much farther out a band reaches while its pull runs, screen px. Gesture Handler on the web drops the move that
 * leaves its view and the one that comes back (ENTER/LEAVE carry no move); with the least way (GRIP_LEAST) the band stood still
 * at the pull's start, the pointer left it, and a slow pull caught only every third move (232 instead of 240). The pointer is
 * captured meanwhile, so the wider band takes nothing from other cards.
 */
const PULL_REACH = 64;

/**
 * The size grips (r12c/p17b requirement 5, r12fs/fs10 requirement 6; back with r14-pw, E27). The band to pull is 12 screen px with
 * a mouse and 44 at the touch, whatever the zoom, along the whole right and bottom edge (gripBands: the right one runs on over the
 * square below the bottom-right corner, R14-PW-B3, the bottom one ends before it; each reaches half its width into the card, at
 * most a quarter of the card); where a connection begins or ends at that edge its middle ± 16 is left to the arrow – the band is
 * two pieces then, each with its own pull (a gesture belongs to one view). The visible pill (pillPlace) on the ring's middle line,
 * in the middle of the edge or beside it, drawn at screen size (scaled by 1 / zoom about its middle); size and place from the
 * card's own values and the zoom (single SharedValues), no render per frame. The width pull clamps between the kind's least width and cardResizeMax(write limit
 * of now, width at the start) – E28 „nie schmaler“; while it runs a note or a document keeps its height (r14-gl5 Sammelrunde,
 * PW-10; measured at the new width after the release), an image keeps its aspect (r13-s6). The bottom pill sets a fixed height; a double
 * click on it gives the height back to the content. Each release is ONE resizeCard with undo; a lost pointer puts the size back.
 * r14-gl6: a pull starts after GRIP_LEAST (5 px since GP4, at the touch 8), a release without a net change (sizeChanged) and a pull the
 * system cancelled write nothing, a single tap on a band is the card's (onBandTap); while the card is written at the touch the
 * bands reach into it only its padding (writeBandInset) and the bottom pill stays (E27).
 * An item card's checkbox (`checkbox`, W20) lies between the bands: above the bottom band, below the right band – which reaches
 * into the card only up to the drawn circle (bandInnerMax, R14-PW-B1): a finger on the right pill pulls, a tap on the circle ticks.
 */
function Grips({ card, theme, px, py, w, h, zoom, resizing, touch, selected, arrows, heightGrip, circle, writing, checkbox, surfacePan, surfaceTap, surfaceMarquee, surfaceHold, onResize, onResizing, onBandTap }: CanvasCardControlsProps & { heightGrip: boolean; circle: boolean; writing: boolean; checkbox: ReactNode }) {
  // R14-PW-G2: device pixels per px for the pills' snap (a number for the worklets)
  const dpr = PixelRatio.get();
  const id = card.id;
  const kind = card.kind;
  const size = CARD_SIZES[kind];
  const fixedHeight = card.height !== undefined;
  // r13-s6: an image card keeps its picture's aspect – the width grip only, its height follows (a number, not an object, for the worklet)
  const aspect = useAppStore((s) => (kind === 'image' ? imageAspect(s.assets.get(card.refId)) : 0));
  // r14-pw (E28 (2)): the write limit of now in a single SharedValue for the pull's worklet (it changes with a sync run's answer,
  // never per frame; the gestures need no new build for it)
  const writeMax = useCardWriteMax(kind);
  const limit = useSharedValue(writeMax);
  useEffect(() => {
    limit.value = writeMax;
  }, [limit, writeMax]);
  const band = touch ? GRIP_BAND.touch : GRIP_BAND.mouse;
  const long = touch && selected ? GRIP_PILL.longTouch : GRIP_PILL.long;
  const startW = useSharedValue(0);
  const startH = useSharedValue(0);
  const downX = useSharedValue(0);
  const downY = useSharedValue(0);
  const active = useSharedValue(GRIP_NONE);
  const resizeJs = (width: number | undefined, height: number | null | undefined) => {
    resizing.value = 0;
    if (width !== undefined) onResize(id, { width });
    else onResize(id, { height });
  };
  // r13-z0: the connections of the card follow its size while a grip is held (edgeMotion)
  const resizingJs = (on: boolean) => onResizing?.(id, on);
  const bandTapJs = (x: number, y: number, byTouch: boolean, fraction: number) => onBandTap?.(id, x, y, byTouch, fraction);
  const gestures = useMemo(() => {
    // a key's press (Gesture Handler's web keyboard manager) never resizes
    const noKey = (e: { pointerType: PointerType }, manager: { fail: () => void }) => {
      'worklet';
      if (e.pointerType === PointerType.KEY) manager.fail();
    };
    // r14-gl6 (PW-8, N378): the least way of a pull – 5 px with a mouse (GP4), 8 at the touch (a finger's jiggle on a tap is no
    // pull); a single tap on a band is the card's (onBandTap: as a tap on the card there – the chosen card writes), at the bottom
    // band after the double tap's window
    const least = touch ? GRIP_LEAST.touch : GRIP_LEAST.mouse;
    const bandTap = (bottom: boolean) =>
      Gesture.Tap()
        .maxDuration(TAP_ANY_DURATION_MS)
        .maxDistance(GRIP_LEAST.resetSlop)
        .blocksExternalGesture(surfaceTap)
        .onEnd((e, success) => {
          'worklet';
          if (!success || e.pointerType === PointerType.KEY) return;
          // natively the share of the card's height: the bottom band at its end, the right band from its top
          const fraction = bottom ? 1 : Math.min(1, Math.max(0, e.y / Math.max(1, h.value)));
          scheduleOnRN(bandTapJs, e.absoluteX, e.absoluteY, e.pointerType !== PointerType.MOUSE, fraction);
        });
    // R13-S6-B6: the grips block the surface's marquee too – a first move that leaves the 12-px band is not counted (Gesture
    // Handler on the web tracks a pointer leaving its view only from the next move), and the marquee (4 px) took the press;
    // r14-gl6 (R14-GL6-B1): and its hold – a finger resting on a band beyond the card opened the menu of the free area
    const blocked = surfaceHold ? [surfacePan, surfaceTap, surfaceMarquee, surfaceHold] : [surfacePan, surfaceTap, surfaceMarquee];
    // the width at the pointer's x (absolute): from the start's width, by the zoom
    const pullWidth = (absoluteX: number) => {
      'worklet';
      // E28 (2): never past the write limit, never below the width at the start where that is wider
      const most = cardResizeMax(limit.value, startW.value);
      const next = Math.min(most, Math.max(size.minWidth, startW.value + (absoluteX - downX.value) / zoom.value));
      w.value = next;
      // an image keeps its aspect (r13-s6 requirement 5)
      if (aspect > 0) h.value = imageCardHeight(next, aspect);
      // r14-gl5 Sammelrunde (PW-10, N378): a note or a document keeps its height while its width is pulled –
      // the estimate from characters per line (bytes, at most the preview's rows) jumped under the pointer; its text is measured
      // at the new width after the release, and the surface holds the height until then (one change, CanvasSurface resizeHold)
    };
    // the height at the pointer's y (absolute)
    const pullHeight = (absoluteY: number) => {
      'worklet';
      h.value = Math.min(CARD_MAX_HEIGHT, Math.max(size.minHeight, startH.value + (absoluteY - downY.value) / zoom.value));
    };
    // `piece`: the band's piece – its test id (Jest; Gesture Handler keeps test ids only in tests)
    const widthPan = (piece: string) =>
      Gesture.Pan()
        .withTestId(`grip-width-${piece}`)
        .minDistance(least)
        .onTouchesDown(noKey)
        // the release's place counts (on the web the last moves can be dropped at the band's edge; see PULL_REACH)
        .onTouchesUp((e) => {
          'worklet';
          const t = e.changedTouches[0];
          if (t && resizing.value === 1 && active.value === GRIP_WIDTH) pullWidth(t.absoluteX);
        })
        .blocksExternalGesture(...blocked)
        .onBegin((e) => {
          'worklet';
          startW.value = w.value;
          startH.value = h.value;
          downX.value = e.absoluteX;
        })
        .onStart((e) => {
          'worklet';
          resizing.value = 1;
          active.value = GRIP_WIDTH;
          scheduleOnRN(resizingJs, true);
          // r14-gl6: the move that started the pull counts (Gesture Handler sends no update for it) – with the least way the
          // band stood still for it, the pointer left the band, and on the web it caught the following moves only in part
          pullWidth(e.absoluteX);
        })
        .onUpdate((e) => {
          'worklet';
          pullWidth(e.absoluteX);
        })
        .onEnd((_e, success) => {
          'worklet';
          // r14-gl6 (PW-11): only a pull that ended writes – one the system cancelled is put back in onFinalize
          if (!success) return;
          // r14-gl6 (PW-7): back on the start's grid width – the start's size back (the height it drew meanwhile was an estimate),
          // nothing written
          if (!sizeChanged(startW.value, startH.value, w.value, startH.value, least / zoom.value)) {
            w.value = startW.value;
            h.value = startH.value;
            resizing.value = 0;
            scheduleOnRN(resizingJs, false);
            return;
          }
          // on the grid; a width off the grid read wider stays where the pull left it (resizeCardEdit clamps at the start's width)
          scheduleOnRN(resizeJs, Math.round(w.value / 8) * 8, undefined);
        })
        .onFinalize((_e, success) => {
          'worklet';
          active.value = GRIP_NONE;
          if (!success && resizing.value === 1) {
            w.value = startW.value;
            h.value = startH.value;
            resizing.value = 0;
            scheduleOnRN(resizingJs, false);
          }
        });
    const heightGesture = (piece: string) => {
      const pan = Gesture.Pan()
        .withTestId(`grip-height-${piece}`)
        .minDistance(least)
        .onTouchesDown(noKey)
        .onTouchesUp((e) => {
          'worklet';
          const t = e.changedTouches[0];
          if (t && resizing.value === 1 && active.value === GRIP_HEIGHT) pullHeight(t.absoluteY);
        })
        .blocksExternalGesture(...blocked)
        .onBegin((e) => {
          'worklet';
          startH.value = h.value;
          downY.value = e.absoluteY;
        })
        .onStart((e) => {
          'worklet';
          resizing.value = 1;
          active.value = GRIP_HEIGHT;
          scheduleOnRN(resizingJs, true);
          // the move that started the pull counts (as at the width)
          pullHeight(e.absoluteY);
        })
        .onUpdate((e) => {
          'worklet';
          pullHeight(e.absoluteY);
        })
        .onEnd((_e, success) => {
          'worklet';
          // r14-gl6 (PW-11): a cancelled pull writes nothing (onFinalize puts it back)
          if (!success) return;
          // r14-gl6 (PW-7): less than 2 world px (or the least way, GP4) away from the start: the start's height back, nothing written
          if (!sizeChanged(w.value, startH.value, w.value, h.value, least / zoom.value)) {
            h.value = startH.value;
            resizing.value = 0;
            scheduleOnRN(resizingJs, false);
            return;
          }
          scheduleOnRN(resizeJs, undefined, Math.round(h.value));
        })
        .onFinalize((_e, success) => {
          'worklet';
          active.value = GRIP_NONE;
          if (!success && resizing.value === 1) {
            h.value = startH.value;
            resizing.value = 0;
            scheduleOnRN(resizingJs, false);
          }
        });
      // a double click (double tap) on the bottom grip: the height comes from the content again; r14-gf5 (requirement 8): no time
      // limit – the grip's pull starts by its way, no hold competes
      // r14-gl6 (PW-8): the double tap takes a jiggle up to GRIP_LEAST.resetSlop (the pull starts only after `least`)
      const reset = Gesture.Tap()
        .maxDuration(TAP_ANY_DURATION_MS)
        .maxDistance(GRIP_LEAST.resetSlop)
        .numberOfTaps(2)
        .blocksExternalGesture(surfaceTap)
        .onEnd((e, success) => {
          'worklet';
          if (success && e.pointerType !== PointerType.KEY) scheduleOnRN(resizeJs, undefined, null);
        });
      return Gesture.Race(pan, Gesture.Exclusive(reset, bandTap(true)));
    };
    const widthGesture = (piece: string) => Gesture.Race(widthPan(piece), bandTap(false));
    // each piece of a band its own gestures (a gesture belongs to one view); without a connection the second piece is 0 long
    return { widthA: widthGesture('a'), widthB: widthGesture('b'), heightA: heightGesture('a'), heightB: heightGesture('b') };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resizeJs and bandTapJs read only stable values and props captured here
  }, [id, kind, aspect, limit, surfacePan, surfaceTap, surfaceMarquee, surfaceHold, w, h, zoom, resizing, startW, startH, downX, downY, active, size, touch, onResize, onResizing, onBandTap]);
  // the band pieces, world units (screen px / zoom): the right ones `insetR` inside the right edge, the bottom ones `insetB` inside
  // the bottom edge (gripBands, the same rule as the surface's tap)
  const rightA = useAnimatedStyle(() => {
    const z = zoom.value;
    const g = gripBands(w.value * z, h.value * z, band, heightGrip, arrows, bandInnerMax(circle, z), CARD_CORNER * z, writeBandInset(writing, touch, z));
    const reach = active.value === GRIP_WIDTH ? PULL_REACH : 0;
    return { left: w.value - g.insetR / z, top: 0, width: (g.thickR + reach) / z, height: g.right.a / z };
  });
  const rightB = useAnimatedStyle(() => {
    const z = zoom.value;
    const g = gripBands(w.value * z, h.value * z, band, heightGrip, arrows, bandInnerMax(circle, z), CARD_CORNER * z, writeBandInset(writing, touch, z));
    const reach = active.value === GRIP_WIDTH ? PULL_REACH : 0;
    return { left: w.value - g.insetR / z, top: g.right.bFrom / z, width: (g.thickR + reach) / z, height: Math.max(0, g.right.bTo - g.right.bFrom) / z };
  });
  const bottomA = useAnimatedStyle(() => {
    const z = zoom.value;
    const g = gripBands(w.value * z, h.value * z, band, heightGrip, arrows, bandInnerMax(circle, z), CARD_CORNER * z, writeBandInset(writing, touch, z));
    const reach = active.value === GRIP_HEIGHT ? PULL_REACH : 0;
    return { top: h.value - g.insetB / z, left: 0, height: (g.thickB + reach) / z, width: g.bottom.a / z };
  });
  const bottomB = useAnimatedStyle(() => {
    const z = zoom.value;
    const g = gripBands(w.value * z, h.value * z, band, heightGrip, arrows, bandInnerMax(circle, z), CARD_CORNER * z, writeBandInset(writing, touch, z));
    const reach = active.value === GRIP_HEIGHT ? PULL_REACH : 0;
    return { top: h.value - g.insetB / z, left: g.bottom.bFrom / z, height: (g.thickB + reach) / z, width: Math.max(0, g.bottom.bTo - g.bottom.bFrom) / z };
  });
  const edge = selected ? theme.c.accent : theme.c.controlEdge;
  const fill = theme.c.surface;
  const accent = theme.c.accent;
  const corner = RADIUS.card;
  const besideR = (arrows & ARROW_RIGHT) !== 0;
  const besideB = (arrows & ARROW_BOTTOM) !== 0;
  // the pills: drawn at screen size (scaled by 1 / zoom about their middle), the middle on the ring's middle line (RING_MIDDLE outside
  // the edge), along the edge where pillPlace puts them; left out (0 long, transparent) where it finds no room
  // each pill is a child of the band piece it lies on (a press on it is the band's; a mouse on that piece grows it, CSS) – its place
  // relative to that piece: beside the middle the piece after it (from bFrom), else the first one (from 0)
  const pillV = useAnimatedStyle(() => {
    const z = zoom.value;
    const p = pillPlace(h.value * z, z, corner, besideR, long, freeMiddle(h.value * z, CARD_CORNER * z, touch));
    const g = gripBands(w.value * z, h.value * z, band, heightGrip, arrows, bandInnerMax(circle, z), CARD_CORNER * z, writeBandInset(writing, touch, z));
    const length = p.length;
    const from = besideR ? g.right.bFrom : 0;
    // R14-PW-G2: its middle (and with it its 1-px frame) on a whole device pixel across the edge – in the world layer, which stands
    // on whole device pixels itself at 100 % (CanvasSurface worldStyle)
    const snap = pixelSnap((px.value + w.value) * z + RING_MIDDLE, dpr) / z;
    return {
      left: (g.insetR + RING_MIDDLE) / z - GRIP_PILL.thick / 2 + snap,
      top: (p.start - from + length / 2) / z - length / 2,
      height: length,
      // under the mouse 32 (CSS) – never past the ring's straight part: beside the middle towards the corner, in it both ways
      maxHeight: Math.min(GRIP_PILL.hover, p.room),
      opacity: length > 0 ? 1 : 0,
      backgroundColor: active.value === GRIP_WIDTH ? accent : fill,
      transform: [{ scale: 1 / z }],
    };
  });
  const pillH = useAnimatedStyle(() => {
    const z = zoom.value;
    const p = pillPlace(w.value * z, z, corner, besideB, long, freeMiddle(w.value * z, CARD_CORNER * z, touch));
    const g = gripBands(w.value * z, h.value * z, band, heightGrip, arrows, bandInnerMax(circle, z), CARD_CORNER * z, writeBandInset(writing, touch, z));
    const length = p.length;
    const from = besideB ? g.bottom.bFrom : 0;
    // R14-PW-G2: its middle on a whole device pixel across the edge, whatever the card's (half-pixel) height
    const snap = pixelSnap((py.value + h.value) * z + RING_MIDDLE, dpr) / z;
    return {
      top: (g.insetB + RING_MIDDLE) / z - GRIP_PILL.thick / 2 + snap,
      left: (p.start - from + length / 2) / z - length / 2,
      width: length,
      maxWidth: Math.min(GRIP_PILL.hover, p.room),
      opacity: length > 0 ? 1 : 0,
      backgroundColor: fixedHeight || active.value === GRIP_HEIGHT ? accent : fill,
      transform: [{ scale: 1 / z }],
    };
  });
  const look = { borderColor: edge, boxShadow: theme.c.shadow1 };
  const widthMark = WEB ? { dataSet: { grip: 'width' } } : {};
  const heightMark = WEB ? { dataSet: { grip: 'height' } } : {};
  const right = <Animated.View style={[styles.pill, { width: GRIP_PILL.thick }, look, pillV]} {...(WEB ? { dataSet: { grippill: 'width', pillat: besideR ? 'beside' : 'middle' } } : {})} />;
  const below = heightGrip ? <Animated.View style={[styles.pill, { height: GRIP_PILL.thick }, look, pillH]} {...(WEB ? { dataSet: { grippill: 'height', pillat: besideB ? 'beside' : 'middle' } } : {})} /> : null;
  return (
    <>
      {heightGrip ? (
        <GestureDetector gesture={gestures.heightA}>
          <Animated.View style={[styles.gripH, bottomA]} accessibilityLabel="Höhe ändern" {...heightMark}>
            {besideB ? null : below}
          </Animated.View>
        </GestureDetector>
      ) : null}
      {/* the piece after the free middle only where a connection is at that side (`arrows` changes by render, never per frame) */}
      {heightGrip && besideB ? (
        <GestureDetector gesture={gestures.heightB}>
          <Animated.View style={[styles.gripH, bottomB]} accessibilityLabel="Höhe ändern" {...heightMark}>
            {below}
          </Animated.View>
        </GestureDetector>
      ) : null}
      {/* an item card's checkbox: above the bottom band, below the right band (which ends where the circle begins) */}
      {checkbox}
      <GestureDetector gesture={gestures.widthA}>
        <Animated.View style={[styles.gripV, rightA]} accessibilityLabel="Breite ändern" {...widthMark}>
          {besideR ? null : right}
        </Animated.View>
      </GestureDetector>
      {besideR ? (
        <GestureDetector gesture={gestures.widthB}>
          <Animated.View style={[styles.gripV, rightB]} accessibilityLabel="Breite ändern" {...widthMark}>
            {right}
          </Animated.View>
        </GestureDetector>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', left: 0, top: 0, zIndex: 3, pointerEvents: 'box-none' },
  // R13-U3-B2: the controls of the card written in lie above it (CanvasCardView WRITING_Z 4)
  overlayWriting: { zIndex: 5 },
  ring: { position: 'absolute', pointerEvents: 'none' },
  // a card's „⋯“: above its top-right corner (the animated style sets `right` and `marginBottom` and scales it about that corner)
  menu: { position: 'absolute', bottom: '100%', right: 0, transformOrigin: 'right bottom', pointerEvents: 'box-none' },
  // its own pointer events: the overlay's box-none reaches it only as an inherited none in RN-Web
  menuHit: { borderRadius: RADIUS.control, pointerEvents: 'auto' },
  menuFace: { position: 'absolute', width: MENU_FACE, height: MENU_FACE, borderRadius: RADIUS.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  // an item card's field chip at its left edge, above or below it (the animated style sets `top` and scales it about its top left)
  fields: { position: 'absolute', left: 0, top: 0, transformOrigin: 'left top' },
  // its hit (28 with a mouse, 44 at the touch) with its own pointer events (the overlay's box-none reaches it only as an inherited
  // none in RN-Web, as for „Entfernen“); the chip in it 28 high like the „⋯“ (R13-GK4-G1: one row, one height)
  fieldsBtn: { justifyContent: 'flex-start', alignItems: 'flex-start', pointerEvents: 'auto' },
  fieldsChip: { height: MENU_FACE, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, borderWidth: 1, borderRadius: RADIUS.control },
  fieldsLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // the chevron with the gap before it (CARD_ROW.chevron); 0 wide where the card is too narrow (fieldChipPlace)
  fieldsChevron: { flexDirection: 'row', justifyContent: 'flex-end', overflow: 'hidden' },
  // the grips' band pieces (placed by the animated styles; r14-pw E27, the form before GK4)
  gripV: { position: 'absolute', ...((WEB ? { cursor: 'ew-resize' } : {}) as object) },
  gripH: { position: 'absolute', ...((WEB ? { cursor: 'ns-resize' } : {}) as object) },
  // a grip pill (r12fs/fs10 requirement 6): placed and sized by the animated style, scaled about its middle; it takes no press
  pill: { position: 'absolute', left: 0, top: 0, borderRadius: GRIP_PILL.thick / 2, borderWidth: 1, pointerEvents: 'none' },
  // the row: centred on the card, as wide as its button and clipped to the card (P17C-F2: top, height, maxWidth from the values);
  // it lets presses through but on its button
  orphanRow: { position: 'absolute', alignSelf: 'center', overflow: 'hidden', borderRadius: RADIUS.control, transformOrigin: 'center top', pointerEvents: 'box-none' },
  // „Ganz zeigen“: its text where the face's text starts, on the card's bottom edge; scaled about that corner
  whole: { position: 'absolute', left: ESTIMATE.padding - 1, bottom: 0, transformOrigin: 'left bottom', pointerEvents: 'box-none' },
  wholeBtn: { justifyContent: 'center', marginLeft: -6, paddingHorizontal: 6, borderRadius: RADIUS.control, pointerEvents: 'auto' },
  // its own pointer events: the row's box-none reaches the button only as an inherited none in RN-Web (measured)
  orphanBtn: { flex: 1, justifyContent: 'center', paddingHorizontal: 12, borderRadius: RADIUS.control, pointerEvents: 'auto' },
  orphanText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
