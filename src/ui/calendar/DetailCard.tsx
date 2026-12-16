// The calendar's detail card (r13-u2, Auftrag runde13-oberflaeche U-E7, requirements 3 to 6; N069 question 1 with two
// pictures from Google Calendar
//). Its own layer over the calendar (not the details panel): the whole title, day and
// time, column and compartment, the short note, the documents and „Erledigt“; in its head „Details“ (opens the panel), „Löschen“
// (asks like the bin) and close. r14-kl (N224 question 9, E4; V293): no „⋯“ any more – its ways stand below as the details'
// sections „Wiederholen“ and „Aktionen“ (CardSections.tsx, inspector/ActionChips.tsx). r13-u6 (U-E10): „Als Termin“ / „Als Aufgabe“ beside „Details“; an
// appointment shows the quiet calendar sign and „Termin“ instead of „Erledigt“. The rows below keep room for the label (U11) and
// the routine (Los W).
// - What it shows is the calendar's selection while its panel is closed (detailCardState.ts): ONE React render on open, switch
//   and close, never per frame – the layer and the card subscribe themselves, the calendar and its day columns do not render.
// - r13-kd3 (requirements 7 and 8, KV-04, KD3-E1): the head is „Aufgabe · Termin“ (ItemKindSwitch, as in the details), „Details“,
//   „Löschen“ and close (r14-kl: „⋯“ gone); the body title (reading), short note, then chips that change the item – Wann (day or week, the
//   stage), Spalte · Fach and Kategorie (CardChips.tsx, LabelChips; the details' rules, one undo entry each) – the documents and
//   „Erledigt“ or „Termin“.
// - Where it stands comes from detailCardPlacement (below the event, else beside it, else in the middle). Web: measured and placed
//   in a layout effect straight on the element (no second render), it unfolds with opacity and scaleY (below) or translateX
//   (beside) in the glide's duration and curve (BM-09), without motion when „reduce motion“ is set; a change of its content keeps
//   its side (it never jumps). Native: measured on layout against the event's view (cardAnchor); r14-gf6: its height is its
//   content's (the head's layout, the body's content size), it grows on its side, capped by the area above the keyboard; it keeps
//   its side only where all of it fits there (R14-GF6-B3), and another item or a move chooses anew (R14-GF6-B2). The foot band of
//   the undo toast stays free (R14-GF6-G3, DETAIL_CARD_FOOT).
// - r13-kd3 (KD3-E3, requirement 5; V429): the title is written in the item (block, chip – one click opens it
//   there, blockTap.ts) or in the panel. r14-gl4 (G-E9, N372): the card always shows it – while another place writes, the
//   title session's draft live; a click on it writes there, in the card's head, at the clicked character (a move of the caret,
//   nothing saved; before, it wrote in the item and the card's title stepped aside). R14-GF6-G1/G2/B1 (N214-5 „im
//   Vortag“): where the block's own day at the touch cannot give a readable field (120 px, every word whole), the title is written
//   in the card's head instead (useCardTitleHost, core titleWritePlace) – nothing reaches over the day before. Requirement 6: the card stands
//   at the item WITH its open sheet (anchorWithSheet) and follows it as it opens, grows line by line and closes – written on the
//   element (a MutationObserver finds the sheet, a ResizeObserver its size), no render, its side kept.
// - The short note is written in the card (U-E1): a click without movement into the text writes there, a drag marks it; Enter,
//   Esc and a click away save and read again. r13-g9 (G9-E3): the shared NoteText of the details (variant „card“).
// - It closes (clearing the selection, closeDetailCard) on Esc (focus back to the event), a press beside it (the calendar's free
//   area clears the selection itself and creates nothing, D6), scrolling by the user (wheel; a finger that really moves – not a
//   scroll by the app such as „Heute“), paging, the hour zoom, a drag and a view switch (registerTransientLayer); a press on
//   another event switches it. While a menu or the delete question lies open over it (R13-U2-B1), presses and scrolls belong
//   to that – the card stays.

import { Trash2, X } from 'lucide-react-native';
import { type ReactNode, type RefObject, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Dimensions, type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { useShallow } from 'zustand/react/shallow';

import { shownDone } from '@/core/domain/doneFilter';
import { dayLongLabel, weekLabel } from '@/core/domain/isoWeek';
import { isEvent, kindOf } from '@/core/domain/itemKind';
import { shownNote, shownNoteKind } from '@/core/domain/shortNote';
import type { Id, Item, TimeRange } from '@/core/domain/types';
import { GLIDE_CURVE } from '@/core/layout/boardScroll';
import { anchorWithSheet, areaAboveKeyboard, type CardPlacement, type CardRect, type CardSide, DETAIL_CARD_FOOT, detailCardMaxHeight, detailCardPlacement, detailCardWidth, nativeCardContentHeight } from '@/core/layout/detailCardPlacement';
import { useRenderProbe } from '@/dev/renderProbe';
import { switchKindOf } from '@/ui/app/kindMenu';
import { registerTransientLayer } from '@/ui/app/transientLayers';
import { toggleDoneFromView } from '@/ui/board/cardTap';
import { InlineTitle } from '@/ui/board/InlineTitle';
import { anchorOf } from '@/ui/board/popupFocus';
import { Checkbox } from '@/ui/common/Checkbox';
import { caretAtPress, type ReadFace, useClickToWrite } from '@/ui/common/clickToWrite';
import { EVENT_MARK_LABEL, EventMark } from '@/ui/common/EventMark';
import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { ItemKindSwitch } from '@/ui/common/ItemKindSwitch';
import { useKeyboardInset } from '@/ui/common/keyboardInset';
import { NoteText } from '@/ui/common/NoteText';
import { struckStyle } from '@/ui/common/struckText';
import { blockingLayerOpen, currentInputOrigin, inHiddenScene, returnFocus, useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { setWebTitle } from '@/ui/common/webTitle';
import { isDragBusy, useDragSharedOptional } from '@/ui/drag/DragContext';
import { mayAddDocument } from '@/ui/library/libraryActions';
import { useAppStore } from '@/ui/state/appStore';
import { askDeleteItem } from '@/ui/state/itemCommands';
import { useTitleEdit } from '@/ui/state/itemUi';
import { claimTitle, titleSessionOf, useTitleSession } from '@/ui/state/titleSession';
import { registerOpenDraft } from '@/ui/state/openDrafts';
import { noteDraftDiffers, useOtherNotes, useSeriesNote } from '@/ui/state/seriesNotes';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { writeTitleInCard } from './blockTap';
import { CardForm } from './CardForm';
import { cardAnchorOf, closeDetailCard, openCalendarPanel, useCardTitleHost, useDetailCardId, useDetailCardVeil } from './detailCardState';

/** Duration of the unfolding (BM-09: the glide's 260 ms and curve). */
const UNFOLD_MS = 260;
const UNFOLD_EASING = `cubic-bezier(${GLIDE_CURVE.join(', ')})`;
/** Head buttons: 32 px with the mouse, 44 px at the touch (controlSize). */
export const HEAD_BUTTON = 32;
/** How far the switch's track lies inside its 44-px target at the touch (ItemKindSwitch `inset`). */
const HEAD_TOUCH_INSET = 3;
/** Web: the sheet of an item's open title (r13-k1, DayColumn EDIT_SHEET_MARK) – the card stands below it (r13-kd3). */
const SHEET = '[data-blockedit]';
/** The gap between the body's rows (cardStyles.bodyInner). */
const BODY_GAP = 8;
/** R14-KL-G1, web: the fading edge of a card that scrolls (useSidewaysScroll's 40 px – at 24 a cut chip read as cut, not as more). */
const CUT_FADE_PX = 40;

/** Web: the card body's scroll node (RN-Web's ScrollView: scroll node > content container > the body's rows). */
function scrollerOf(card: HTMLElement): HTMLElement | null {
  return (card.querySelector('[data-cardbody]') as HTMLElement | null)?.parentElement?.parentElement ?? null;
}

/**
 * R14-KL-G1 (no hard cut): where the card fits nowhere whole and scrolls, an edge that hides more fades out – a mask on the scroll
 * node (alpha only, no colour), set on the element at each place and scroll, no render. `data-cutfade`: which edges (top, bottom).
 */
function fadeCut(scroller: HTMLElement | null): void {
  if (!scroller) return;
  const max = scroller.scrollHeight - scroller.clientHeight;
  const top = max > 1 && scroller.scrollTop > 1;
  const bottom = max > 1 && scroller.scrollTop < max - 1;
  const key = `${top ? 1 : 0}${bottom ? 1 : 0}`;
  if (scroller.dataset.cutfade === key) return;
  scroller.dataset.cutfade = key;
  const mask = top || bottom ? `linear-gradient(to bottom, ${top ? 'transparent' : 'black'} 0, black ${CUT_FADE_PX}px, black calc(100% - ${CUT_FADE_PX}px), ${bottom ? 'transparent' : 'black'} 100%)` : '';
  scroller.style.setProperty('mask-image', mask);
  scroller.style.setProperty('-webkit-mask-image', mask);
}

/** A finger that travels more than this scrolls (the card closes); less is a tap (TAP_SLOP_PX of the calendar). */
const FINGER_SLOP = 10;

/**
 * Presses that are no „beside“: events (their tap switches the card, their drag closes it), their checkbox and grips, the free
 * area of the day columns (its click clears the selection and creates nothing – D6), menus, dialogs and the toast.
 */
const KEEP_OPEN = '[data-itemid], [data-checkfor], [data-calhandle], [data-calfree], [data-createfab], [role="menu"], [role="menuitem"], [role="dialog"], [role="alertdialog"], [data-toast], [role="alert"]';
/** Layers over the calendar whose own scrolling never closes the card (a long menu, the question, a dialog, the toast). */
const OVER_LAYERS = '[role="menu"], [role="menuitem"], [role="dialog"], [role="alertdialog"], [data-toast], [role="alert"]';

const TEXT_CURSOR = (Platform.OS === 'web' ? { cursor: 'text' } : {}) as object;

/** Web: the card's mark for tests and the keyboard (`data-detailcard`, the side it took). */
export function cardMark(itemId: Id): object {
  return Platform.OS === 'web' ? { dataSet: { detailcard: itemId }, tabIndex: -1 } : {};
}

/** Day and time as one line: „Mittwoch, 28. Oktober · 15:30–16:30“, a time range by its name, „ganztägig“, the week alone. */
export function cardWhenLabel(item: Pick<Item, 'week' | 'date' | 'start' | 'end' | 'timeRangeId'>, timeRanges: readonly TimeRange[]): string {
  if (!item.date) return `${weekLabel(item.week)} · ohne Tag`;
  const day = dayLongLabel(item.date);
  if (item.start && item.end) return `${day} · ${item.start}–${item.end}`;
  const range = item.timeRangeId ? timeRanges.find((r) => r.id === item.timeRangeId) : undefined;
  return range ? `${day} · ${range.name}` : `${day} · ganztägig`;
}

/** The event's element on the visible calendar page (not a neighbour page, not the card itself). */
function anchorElement(root: HTMLElement | null, itemId: Id): HTMLElement | null {
  if (!root) return null;
  const sel = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(itemId) : itemId;
  for (const el of root.querySelectorAll<HTMLElement>(`[data-itemid="${sel}"]`)) if (!el.closest('[data-calpage="near"]') && !el.closest('[data-detailcard]')) return el;
  return null;
}

function rectOf(el: Element): CardRect {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

/**
 * r13-kd3 (requirement 6): the item's rectangle with the sheet of its open title (the card stands below the sheet); R14-GF6-G4: and
 * clear of the touch's end grip on its time edge (`data-endclear`, endGripClearance).
 */
function anchorRect(el: HTMLElement): CardRect {
  const sheet = el.querySelector(SHEET);
  return anchorWithSheet(rectOf(el), sheet ? rectOf(sheet) : null, Number(el.dataset.endclear ?? 0));
}

/**
 * R14-GF6-G3: the card's area without the foot band of the undo toast (web: the window's height; natively with the safe area below).
 */
function areaOfLayer(area: CardRect, windowHeight: number, bottomInset = 0, keyboard = 0): CardRect {
  return areaAboveKeyboard(area, windowHeight, Math.max(keyboard, DETAIL_CARD_FOOT + bottomInset));
}

const NO_ANCHOR: CardRect = { x: 0, y: -1e6, width: 0, height: 0 };

/**
 * r13-kd3 (web): while a press inside the card runs, the card's place waits for its release (useCardFrame's `held`) – the release
 * must not miss the chip or the note it pressed. r14-gl4: the reading title no longer steps aside, nothing else waits for it.
 * Without a click after the release (a drag, a cancel) the press ends this late: the touch's ghost window (GHOST_WINDOW_MS).
 */
const PRESS_RELEASE_MS = 700;

function reducedMotion(): boolean {
  const w = globalThis as unknown as {
    matchMedia?: (q: string) => { matches: boolean };
  };
  return !!w.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Unfolds the placed card (web): opacity with scaleY from its top (below) or a short slide from the event's side. */
function unfold(card: HTMLElement, side: CardPlacement['side']): void {
  if (reducedMotion() || typeof card.animate !== 'function') return;
  // R14-KL-G1: above the event it unfolds upwards from its foot
  const from = side === 'below' || side === 'above' ? 'scaleY(0.92)' : side === 'right' ? 'translateX(-8px)' : side === 'left' ? 'translateX(8px)' : 'scale(0.98)';
  card.style.transformOrigin = side === 'below' ? 'top left' : side === 'above' ? 'bottom left' : side === 'left' ? 'right top' : 'left top';
  card.animate(
    [
      { opacity: 0, transform: from },
      { opacity: 1, transform: 'none' },
    ],
    { duration: UNFOLD_MS, easing: UNFOLD_EASING },
  );
}

/** The layer over the calendar that holds the detail card; renders on its own for open, switch and close. */
export function DetailCardLayer() {
  useRenderProbe('DetailCardLayer');
  const itemId = useDetailCardId();
  const exists = useAppStore((s) => !!itemId && !!s.items[itemId]);
  // R13-KD2-B2: out of sight (and out of reach) while a block is dragged at its grip; the card stays open until the drag ends
  const veiled = useDetailCardVeil((s) => s.veiled);
  const layerRef = useRef<View>(null);
  return (
    <View ref={layerRef} style={[cardStyles.layer, veiled ? cardStyles.veiled : null]}>
      {itemId && exists ? <DetailCard itemId={itemId} layerRef={layerRef} /> : null}
    </View>
  );
}

interface DetailCardProps {
  itemId: Id;
  layerRef: RefObject<View | null>;
}

/** What a card's frame gives its content (useCardFrame). */
export interface CardFrame {
  cardRef: RefObject<View | null>;
  /** Native: the place after the layout (web: written onto the element); null before. */
  nativeStyle: object | null;
  onNativeLayout: () => void;
  /** Native (r14-gf6): the head's layout and the body's content size – the card's height is theirs (web: undefined). */
  onNativeHead: ((e: LayoutChangeEvent) => void) | undefined;
  onNativeBody: ((width: number, height: number) => void) | undefined;
  /** Native (Nachbesserung r14-kl, R14-KL-G1): the card fits nowhere whole and scrolls – its foot fades (web: a mask on the element). */
  nativeCut?: boolean;
  /** The focus to the card itself (after Enter or Esc in one of its fields). */
  focusCard: () => void;
}

/**
 * The frame of a calendar card (r13-u2; r13-w5 shared with the routine day's card): where it stands at the element `anchorId`
 * (web: measured and written in a layout effect, unfolding; native: after the layout at the registered view), what closes it
 * (a press beside, the user's scroll, a view switch, Esc with the focus back to the element). `close` ends the card.
 */
export function useCardFrame(anchorId: Id, layerRef: RefObject<View | null>, close: () => void, follow?: string): CardFrame {
  const cardRef = useRef<View>(null);
  const itemId = anchorId;
  const closeDetailCard = close;
  // r14-ks: whether an element is dragged right now (a finger's move then is the drag's, not a scroll – the close below)
  const phase = useDragSharedOptional()?.phase;
  // native: the placement comes after the layout (web: written straight onto the element)
  const [nativePlace, setNativePlace] = useState<(CardPlacement & { cut: boolean }) | null>(null);
  // web: the anchor again after the item moved (its day, stage or column changed in the card) – set by the placing effect
  const refollow = useRef<(() => void) | null>(null);

  // opened by a pointer or a key: the focus goes back to the event with that origin (no ring after a click)
  const openedBy = useRef(currentInputOrigin());

  // ── place (web): measure the area, the card and the event, write the place, unfold – before the first paint ──
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const card = cardRef.current as unknown as HTMLElement | null;
    const layer = layerRef.current as unknown as HTMLElement | null;
    if (!card || !layer) return;
    let side: CardSide | undefined;
    // r13-kd3: a press in the card (a chip) blurs the item's title, its sheet closes – the card stays where it is until the press
    // ends, so the release lands on what was pressed; then it moves once
    let held = false;
    let pending = false;
    const place = (mode: 'open' | 'content' | 'window') => {
      if (held && mode === 'content') {
        pending = true;
        return;
      }
      const area = areaOfLayer(rectOf(layer), window.innerHeight);
      card.style.width = `${detailCardWidth(area.width)}px`;
      // the content's own height: measured without the last clamp (no paint in between)
      card.style.maxHeight = `${detailCardMaxHeight(area.height)}px`;
      const anchor = anchorElement(layer.parentElement, itemId);
      // r14-kl: the whole content, also beyond the cap (the body's scroll height; RN-Web's ScrollView: scroll node > content
      // container > the body's rows)
      const scroller = scrollerOf(card);
      const whole = scroller ? card.offsetHeight - scroller.clientHeight + scroller.scrollHeight : card.offsetHeight;
      // r14-gl4 (G-E9): the reading title never steps aside any more – no title still to come (before: R14-KL-G1, G2 `grow`)
      const p = detailCardPlacement({
        anchor: anchor ? anchorRect(anchor) : NO_ANCHOR,
        area,
        contentHeight: whole,
        // its content changed (a note typed, „Erledigt“, the item's title saved): the card keeps its side – R14-GF6-B3 (N214-7
        //): only where all of it still fits there, else it chooses anew instead of scrolling
        keep: mode === 'content' ? side : undefined,
        keepWhole: true,
      });
      side = p.side;
      card.style.maxHeight = `${p.height}px`;
      card.style.left = `${p.x - area.x}px`;
      card.style.top = `${p.y - area.y}px`;
      card.dataset.side = p.side;
      card.style.visibility = 'visible';
      fadeCut(scroller);
      if (mode === 'open') unfold(card, p.side);
    };
    place('open');
    // the content changes its height: stay on the side, inside the area, without unfolding again
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => place('content'));
    const body = card.querySelector('[data-cardbody]');
    if (body) ro?.observe(body);
    // r13-kd3 (requirement 6): the item and the sheet of its open title – the sheet comes and goes with the edit (a child of the
    // item: the MutationObserver sees it before the paint), it grows with every new line (the ResizeObserver); both keep the side
    const watched = new Set<Element>();
    const watch = () => {
      const anchor = anchorElement(layer.parentElement, itemId);
      for (const el of [anchor, anchor?.querySelector(SHEET)]) {
        if (!el || watched.has(el)) continue;
        watched.add(el);
        ro?.observe(el);
      }
    };
    watch();
    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            watch();
            place('content');
          })
        : null;
    let observed: Element | null = null;
    const observe = () => {
      const anchor = anchorElement(layer.parentElement, itemId);
      if (!anchor || anchor === observed || !mo) return;
      mo.disconnect();
      mo.observe(anchor, { childList: true, subtree: true });
      observed = anchor;
    };
    observe();
    // the item moved (another day, stage or column from the card's chips): the new element, the place chosen anew
    refollow.current = () => {
      observe();
      watch();
      place('window');
    };
    const onResize = () => place('window');
    window.addEventListener('resize', onResize);
    // R14-KL-G1: the faded edges follow the body's scroll (on the element, no render)
    const scroller = scrollerOf(card);
    const onBodyScroll = () => fadeCut(scroller);
    scroller?.addEventListener('scroll', onBodyScroll, { passive: true });
    const onCardDown = () => {
      held = true;
      // R14-KL-G2: a menu opened by this press anchors at its chip after the release and the layout it brings (popupFocus anchorOf)
      card.dataset.pressheld = '1';
    };
    // the press ends with its click: at the touch the browser's compatibility mousedown – which moves the focus and closes the
    // item's title – comes only after pointerup, the click after it; without a click (a drag, a cancel) the ghost window ends it
    let release: ReturnType<typeof setTimeout> | undefined;
    function releasePress(): void {
      if (release === undefined) return;
      clearTimeout(release);
      release = undefined;
      document.removeEventListener('click', onPressClick, true);
      held = false;
      const moved = pending;
      pending = false;
      if (moved && card?.isConnected) place('content');
      if (card) delete card.dataset.pressheld;
    }
    // after the click of this press (its target acts first)
    function onPressClick(): void {
      setTimeout(releasePress, 0);
    }
    const onUp = () => {
      if (!held || release !== undefined) return;
      release = setTimeout(releasePress, PRESS_RELEASE_MS);
      document.addEventListener('click', onPressClick, true);
    };
    card.addEventListener('pointerdown', onCardDown);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onUp, true);
    // focus into the card (role dialog), without scrolling anything – the item's title field takes it right after (its effect);
    // r13-kd4: never away from the item's own title already focused (a new item's marked title, createFlow)
    const active = document.activeElement;
    if (!card.contains(active) && !anchorElement(layer.parentElement, itemId)?.contains(active)) card.focus({ preventScroll: true });
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      refollow.current = null;
      if (release !== undefined) clearTimeout(release);
      document.removeEventListener('click', onPressClick, true);
      delete card.dataset.pressheld;
      scroller?.removeEventListener('scroll', onBodyScroll);
      window.removeEventListener('resize', onResize);
      card.removeEventListener('pointerdown', onCardDown);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onUp, true);
    };
  }, [itemId, layerRef]);

  // r13-kd3: the item's place changed while the card is open – after the commit that moved its element (layout effect: before the
  // paint, the old and the new place never both show)
  const followed = useRef(follow);
  useLayoutEffect(() => {
    if (followed.current === follow) return;
    followed.current = follow;
    refollow.current?.();
  }, [follow]);

  // ── close: a press beside it, the user scrolling (web: the wheel, a finger that really moves) ──
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const card = cardRef.current as unknown as HTMLElement | null;
    // a menu, the delete question or a dialog lies open over the card (R13-U2-B1): presses and scrolls belong to it
    const covered = () => blockingLayerOpen();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!card || inHiddenScene(card) || covered()) return;
      if (!target || card.contains(target) || target.closest?.(KEEP_OPEN)) return;
      closeDetailCard();
    };
    // the user's scroll, never one of the app (the smooth scroll of „Heute“ runs on after the press), never inside the card or a
    // layer over the calendar
    const scrollsAway = (target: EventTarget | null) => {
      const el = target instanceof Element ? target : null;
      return !!card && !covered() && !(el && (card.contains(el) || el.closest(OVER_LAYERS)));
    };
    const onWheel = (e: WheelEvent) => {
      if (scrollsAway(e.target)) closeDetailCard();
    };
    // touch: only a finger that travels beyond the tap's slop scrolls – a tap's jitter (on „Löschen“ in the question) does not
    let finger: { x: number; y: number; target: EventTarget | null } | null = null;
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      // a finger on an edge handle drags (the drag closes the card itself, in the mobile web at its end) – no scroll; on a block or
      // chip it drags only once the hold lifted it (onTouchMove asks the drag then; r14-ks: no grip any more)
      const el = e.target instanceof Element ? e.target : null;
      const dragging = !!el?.closest('[data-calhandle]');
      finger = t && e.touches.length === 1 && !dragging ? { x: t.clientX, y: t.clientY, target: e.target } : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!finger || !t) return;
      if (Math.hypot(t.clientX - finger.x, t.clientY - finger.y) <= FINGER_SLOP) return;
      const from = finger.target;
      finger = null;
      // r14-ks (E22): a finger held on a block or chip until it lifted drags it (no grip any more to tell it from a scroll) – the
      // drag veils the card and closes it at its end (Calendar onGestureStart); a move before the hold is a scroll and closes it
      if (phase && isDragBusy(phase.value)) return;
      if (scrollsAway(from)) closeDetailCard();
    };
    const opts = { capture: true, passive: true } as const;
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('wheel', onWheel, opts);
    document.addEventListener('touchstart', onTouchStart, opts);
    document.addEventListener('touchmove', onTouchMove, opts);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('wheel', onWheel, { capture: true } as EventListenerOptions);
      document.removeEventListener('touchstart', onTouchStart, { capture: true } as EventListenerOptions);
      document.removeEventListener('touchmove', onTouchMove, { capture: true } as EventListenerOptions);
    };
  }, [closeDetailCard, phase]);

  // a view switch closes it (W10)
  useEffect(() => registerTransientLayer(closeDetailCard), [closeDetailCard]);

  // Esc closes and gives the focus back to the event (a passive layer: the item keys D, Entf, N, ← → keep working; a field in
  // the card takes its own Esc first – it saves and reads)
  const onEscape = useCallback(() => {
    const layer = layerRef.current as unknown as HTMLElement | null;
    const back = Platform.OS === 'web' ? anchorElement(layer?.parentElement ?? null, itemId) : null;
    closeDetailCard();
    // r13-kd4: only while nothing else took the focus meanwhile (Esc, then at once N: the new item's title keeps it)
    const free = () => !document.activeElement || document.activeElement === document.body || !!back?.contains(document.activeElement);
    if (back) requestAnimationFrame(() => back.isConnected && free() && returnFocus(back, openedBy.current ?? 'key'));
  }, [itemId, layerRef, closeDetailCard]);
  useEscapeLayer(true, onEscape, { passive: true });

  // the focus after Enter or Esc in a field of the card: the card itself (the keys then act on the event, the next Esc closes)
  const focusCard = useCallback(() => {
    if (Platform.OS !== 'web') return;
    const card = cardRef.current as unknown as HTMLElement | null;
    requestAnimationFrame(() => card?.isConnected && card.focus({ preventScroll: true }));
  }, []);

  // native: placed after the layout, at the event's view (registered by the block or chip as the selection's anchor). r14-gf6
  // (N214-7, Robin's picture 6): the height is the content's – the head's frame and the body's content size – so the card grows
  // when its content does (the title row back after the sheet closed, a note), re-placed on the side it took; its cap is the area
  // above the on-screen keyboard (requirement 4), never its own clamped frame
  const keyboard = useKeyboardInset(Platform.OS !== 'web');
  // R14-GF6-G3: the toast's foot band above the safe area (the toast stands there: Toast, 24 px above it)
  const bottomInset = useSafeAreaInsets().bottom;
  const nativeSize = useRef({ head: 0, body: 0 });
  // the side this item's card took; R14-GF6-B2: none after another item or a move (follow) – the place is chosen anew there
  const nativeSide = useRef<CardSide | undefined>(undefined);
  const placeNative = useCallback(() => {
    if (Platform.OS === 'web') return;
    const layer = layerRef.current;
    const card = cardRef.current;
    if (!layer || !card) return;
    layer.measureInWindow((ax, ay, aw, ah) => {
      card.measureInWindow((_cx, _cy, _cw, ch) => {
        const area = areaOfLayer({ x: ax, y: ay, width: aw, height: ah }, Dimensions.get('window').height, bottomInset, keyboard);
        const { head, body } = nativeSize.current;
        const contentHeight = head > 0 && body > 0 ? nativeCardContentHeight(head, body) : ch;
        const settle = (anchor: CardRect) => {
          // R14-GF6-B3 (N214-7): the side is kept only where the whole content fits there – else chosen anew, never a scrolling card;
          // Nachbesserung r14-kl (R14-KL-G1): the whole card with its sections chooses (below, beside, above, the middle)
          const p = detailCardPlacement({ anchor, area, contentHeight, keep: nativeSide.current, keepWhole: true });
          nativeSide.current = p.side;
          // R14-KL-G1: where it fits nowhere it scrolls – its foot fades (CardFade), so it shows that it goes on
          const cut = contentHeight > p.height + 0.5;
          // in the layer's own coordinates; the same place again renders nothing
          setNativePlace((prev) => (prev && prev.x === p.x - ax && prev.y === p.y - ay && prev.height === p.height && prev.cut === cut ? prev : { ...p, x: p.x - ax, y: p.y - ay, cut }));
        };
        const view = cardAnchorOf(itemId);
        if (view && typeof view.measureInWindow === 'function') view.measureInWindow((x, y, w, h) => settle({ x, y, width: w, height: h }));
        else settle(NO_ANCHOR);
      });
    });
  }, [layerRef, itemId, keyboard, bottomInset]);
  const onNativeLayout = placeNative;
  const onNativeHead = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      if (Platform.OS === 'web' || h === nativeSize.current.head) return;
      nativeSize.current.head = h;
      placeNative();
    },
    [placeNative],
  );
  const onNativeBody = useCallback(
    (_w: number, h: number) => {
      if (Platform.OS === 'web' || h === nativeSize.current.body) return;
      nativeSize.current.body = h;
      placeNative();
    },
    [placeNative],
  );
  // the keyboard came or went: the same side where the whole card fits there, inside the area it leaves (only once placed – the
  // first place comes from the layout). R14-GF6-B2: another item (the card is not keyed by it) or the item moved by the card's chips
  // (follow, another day): the side is chosen anew, after the frame in which the new element registered and laid out
  const placedFor = useRef<{ id: Id; keyboard: number; follow?: string } | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const prev = placedFor.current;
    placedFor.current = { id: itemId, keyboard, follow };
    if (!prev) return;
    if (prev.id !== itemId || prev.follow !== follow) {
      nativeSide.current = undefined;
      const frame = requestAnimationFrame(placeNative);
      return () => cancelAnimationFrame(frame);
    }
    if (prev.keyboard !== keyboard && nativeSide.current !== undefined) placeNative();
  }, [itemId, keyboard, follow, placeNative]);

  const nativeStyle =
    Platform.OS === 'web'
      ? null
      : nativePlace
        ? {
            left: nativePlace.x,
            top: nativePlace.y,
            width: nativePlace.width,
            maxHeight: nativePlace.height,
          }
        : { opacity: 0 };
  // the web measures with its observers (no layout callbacks there)
  const web = Platform.OS === 'web';
  return { cardRef, nativeStyle, nativeCut: !web && !!nativePlace?.cut, onNativeLayout, onNativeHead: web ? undefined : onNativeHead, onNativeBody: web ? undefined : onNativeBody, focusCard };
}

function DetailCard({ itemId, layerRef }: DetailCardProps) {
  useRenderProbe('DetailCard');
  const theme = useTheme();
  const touch = isTouchPointer();
  const item = useAppStore((s) => s.items[itemId]);
  const column = useAppStore((s) => s.columns.find((c) => c.id === s.items[itemId]?.columnId));
  const timeRanges = useAppStore((s) => s.timeRanges);
  const docTitles = useAppStore(useShallow((s) => (s.docLinks.get(itemId) ?? []).map((l) => s.docIndex.get(l.documentId)?.title ?? '').filter((t) => t)));
  // r13-kd3: what moves the item's element (the card's chips change it) – the card follows it
  const follow = item ? [item.week, item.date, item.start, item.end, item.timeRangeId, item.columnId, item.slotId, item.sortKey].join('|') : '';
  const { cardRef, nativeStyle, nativeCut, onNativeLayout, onNativeHead, onNativeBody, focusCard } = useCardFrame(itemId, layerRef, closeDetailCard, follow);

  if (!item) return null;
  const done = shownDone(item);
  return (
    <View
      ref={cardRef}
      role="dialog"
      aria-label={`Details: ${item.title}`}
      {...cardMark(itemId)}
      onLayout={onNativeLayout}
      style={[
        cardStyles.card,
        {
          backgroundColor: theme.c.surface2,
          borderColor: theme.c.border,
          boxShadow: theme.c.shadow2,
        },
        Platform.OS === 'web' ? cardStyles.cardWeb : null,
        nativeStyle,
      ]}
    >
      <View style={cardStyles.head} onLayout={onNativeHead}>
        {/* r13-kd3 (requirement 7, V409): „Aufgabe · Termin“ in front as in the details' head (r13-g8) – instead of the button „Als
            Termin“ / „Als Aufgabe“ (r13-u6); the same store action as the menus and K, the toast when the check goes with it */}
        {/* r14-bf (P07): as high as „Details“ beside it (32, the details' head), 8 px apart, its left edge the content's */}
        <View style={[cardStyles.headLead, touch && cardStyles.headLeadTouch]}>
          <ItemKindSwitch theme={theme} touch={touch} height={HEAD_BUTTON} value={kindOf(item)} onChange={(choice) => void switchKindOf(item, choice, 'card')} />
          <HeadTextButton theme={theme} label="Details" hint="Details in der Seitenleiste öffnen" onPress={() => detailsWriting(itemId)} touch={touch} />
        </View>
        <View style={cardStyles.headGap} />
        <DeleteButton theme={theme} itemId={itemId} />
        <IconButton onPress={closeDetailCard} label="Detailkarte schließen" title="Schließen" theme={theme} surface="surface" rest="ink2" size={HEAD_BUTTON}>
          {(color) => <X size={18} color={color} />}
        </IconButton>
      </View>
      <ScrollView style={cardStyles.body} contentContainerStyle={[cardStyles.bodyContent, cardStyles.bodyEndsInSection, nativeCut ? cardStyles.bodyEndsInFade : null]} keyboardShouldPersistTaps="handled" onContentSizeChange={onNativeBody} {...SCROLL_AREA}>
        <View style={cardStyles.bodyInner} {...(Platform.OS === 'web' ? { dataSet: { cardbody: '' } } : null)}>
          {/* r14-kg2 (ME14, N319): left the title (reading) and under it the short note; right of them „Erledigt“ with its circle or
              „Termin“ with its sign – circle and sign on the right edge, on the first line one sees (the title, else the note) */}
          <View style={cardStyles.topRow}>
            <View style={cardStyles.topText}>
              <CardTitle key={itemId} item={item} theme={theme} done={done} />
              <CardNote key={`note-${itemId}`} item={item} theme={theme} onKeyEnd={focusCard} />
            </View>
            <CardState item={item} theme={theme} touch={touch} done={done} />
          </View>
          {/* r14-kg2 (ME14): the details' form – Spalte, Stufe, KATEGORIE, Tag, Zeitangabe, Dauer, Wiederholen, Dokumente, Aktionen,
              with the same lines; each choice changes the item with one undo entry (CardChips, PlaceRows: the details' rules). The
              whole card with them chooses its place (R14-KL-G1: it scrolls only where it fits nowhere) */}
          {column ? <CardForm item={item} column={column} theme={theme} timeRanges={timeRanges} touch={touch} panel={cardRef} docTitles={docTitles} /> : null}
        </View>
      </ScrollView>
      {nativeCut ? <CardFade theme={theme} /> : null}
    </View>
  );
}

/**
 * Native (Nachbesserung r14-kl, R14-KL-G1 „unten einen weichen Verlauf statt eines harten Schnitts“): the foot of a card that fits
 * nowhere whole and scrolls fades into the card's surface (the web: a mask on the scroll node, fadeCut). The body keeps as much room
 * below its last row (bodyEndsInFade), so at the end nothing of it lies under the fade. It takes no press.
 */
function CardFade({ theme }: { theme: Theme }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '_');
  return (
    <View style={cardStyles.fade}>
      <Svg width="100%" height={CUT_FADE_PX}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={theme.c.surface2} stopOpacity={0} />
            <Stop offset="1" stopColor={theme.c.surface2} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height={CUT_FADE_PX} fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

/**
 * r14-kg2 (ME14 requirement 4; ANFORDERUNGEN 27): „Erledigt“ with its circle, at an appointment „Termin“ with its sign (r13-u6: never
 * done – the quiet calendar sign where the circle stands) – right in the top row, the word before the sign, the sign on the card's
 * right edge, both on the first line one sees: the 28-px box (44 at the touch) centred on a line of 24 (the title's, the note's).
 * Web: `data-cardstate` = done | open | event.
 */
function CardState({ item, theme, touch, done }: { item: Item; theme: Theme; touch: boolean; done: boolean }) {
  const box = controlSize(28, touch);
  const event = isEvent(item);
  return (
    <View
      style={[cardStyles.topState, { marginVertical: -(box - LINE.h3) / 2, marginRight: -(box - STATE_SIGN) / 2 }]}
      {...(Platform.OS === 'web' ? { dataSet: { cardstate: event ? 'event' : done ? 'done' : 'open', ...(event ? { cardkind: 'event' } : null) } } : null)}
    >
      <Text style={[cardStyles.meta, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{event ? EVENT_MARK_LABEL : 'Erledigt'}</Text>
      {event ? (
        <View style={[cardStyles.markBox, { width: box, height: box }]}>
          <EventMark theme={theme} size={STATE_SIGN} />
        </View>
      ) : (
        <Checkbox checked={done} theme={theme} size={STATE_SIGN} tone="panel" onToggle={() => toggleDoneFromView(item.id)} hitStyle={{ width: box, height: box }} tabStop description={item.title} />
      )}
    </View>
  );
}

/** The circle's and the appointment sign's size. */
const STATE_SIGN = 18;

/**
 * „Details“ in the card (r14-gl4 requirement 4, GPV3): while the item's title is written (block or card), it is a move of the caret,
 * no end – the session goes into the details' title, the caret at its end, no toast; block and card keep showing the same text.
 */
function detailsWriting(id: Id): void {
  if (titleSessionOf(id)) {
    claimTitle(id, 'panel');
    useTitleEdit.getState().startInPanel(id);
  }
  openCalendarPanel();
}

// ── title (reading, r13-kd3) and short note (read, a click into the text writes there, U-E1) ──

/**
 * The card's title (r13-kd3, requirement 5; r14-gl4, G-E9 – N372
 *): always shown.
 * While another place writes (the block's sheet, the details' title) it reads the title session's draft live; a click without
 * movement on it moves the caret here, at the clicked character (natively a tap at the end), a drag marks text – nothing is saved
 * by the move. Its field writes where the day cannot hold a readable one (R14-GF6-G1) or after such a click. Before (KD3-E3) it
 * stepped aside while the block wrote, and a click wrote in the block. It subscribes to the edit itself: the card around it does not
 * render when the writing moves.
 */
/** The card head's title face (cardStyles.title, FONT.uiMedium): natively the caret a tap on the read title sets. */
const CARD_TITLE_FACE: ReadFace = { weight: 'medium', size: TYPE.h3, lineHeight: LINE.h3 };

function CardTitle({ item, theme, done }: { item: Item; theme: Theme; done: boolean }) {
  useRenderProbe('CardTitle');
  const textRef = useRef<Text>(null);
  // natively the read title's width (the caret a tap on it sets)
  const readWidth = useRef(0);
  const editing = useTitleEdit((st) => st.editingId === item.id);
  const stop = useTitleEdit((st) => st.stop);
  // R14-GF6-G1/G2/B1 (N214-5 „im Vortag“): the block's own day cannot hold a readable field – the title is written here, in the
  // card's head right below the block (as Apple's calendar on the iPad), the block stays a marked block in its column
  const inCard = useCardTitleHost((s) => editing && s.id === item.id);
  // r14-gl4: a click into this title moved the item's title session here
  const moved = useTitleSession((s) => editing && s.session?.itemId === item.id && s.session.place === 'card');
  const field = inCard || moved;
  const draft = useTitleSession((s) => (!field && s.id === item.id ? s.text : undefined));
  const write = useCallback((at: number | undefined) => writeTitleInCard(item.id, at), [item.id]);
  useClickToWrite(textRef, write, !field);
  if (field) {
    return (
      <View {...(Platform.OS === 'web' ? { dataSet: { cardtitle: 'field' } } : null)}>
        <InlineTitle item={item} theme={theme} lineHeight={LINE.h3} fontSize={TYPE.h3} onDone={stop} grow place="card" />
      </View>
    );
  }
  const title = draft ?? item.title;
  return (
    <Text
      ref={textRef}
      selectable
      // r14-gl4 (requirement 7): natively the caret where the tap hit the read title – GL2's caretAtPoint on the title's lines
      // (caretAtTextPoint, the text's own width); the web: useClickToWrite above
      onLayout={
        Platform.OS === 'web'
          ? undefined
          : (e: LayoutChangeEvent) => {
              readWidth.current = e.nativeEvent.layout.width;
            }
      }
      onPress={Platform.OS === 'web' ? undefined : (e) => write(caretAtPress(e, title, readWidth.current, CARD_TITLE_FACE))}
      accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
      accessibilityHint="Titel in der Karte bearbeiten"
      style={[cardStyles.title, TEXT_CURSOR, { fontFamily: FONT.uiMedium, color: done ? theme.c.ink2 : theme.c.ink }, done ? struckStyle(title) : null]}
      {...(Platform.OS === 'web' ? { dataSet: { cardtitle: 'full' } } : null)}
    >
      {title}
    </Text>
  );
}

/**
 * The short note of the card: the shared NoteText (r13-g9, G9-E3) as it looked before (variant „card“). The draft lives here only
 * while writing (at rest the stored note shows – an undo or a sync changes it in place); Enter, Esc and a click away save and read
 * (U-E1: in the card Esc saves, in the details it discards).
 */
function CardNote({ item, theme, onKeyEnd }: { item: Item; theme: Theme; onKeyEnd: () => void }) {
  // r13-g24 (G24-E1 to E5): the week's own note, else the series'; at a week item of an existing series the switch „Für alle
  // Wochen“ and the answer of G24-E5 live here while writing, like the draft – taken over through setItemNote
  const seriesNote = useSeriesNote(item);
  const note = shownNote(item, seriesNote.note);
  const shownSeries = seriesNote.switchable && shownNoteKind(item, seriesNote.note) === 'series';
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const [on, setOn] = useState(false);
  const [replace, setReplace] = useState(false);
  const others = useOtherNotes(item.id, item.recurrenceId, draft !== undefined && seriesNote.switchable && on);
  // r14-gf14 (GF14 requirement 1, Z-2): leaving the app saves the note being written, the card keeps writing – only what still
  // differs from the store (noteDraftDiffers), so the save at Enter or a click away writes nothing twice
  const latest = useRef({ draft, on: seriesNote.switchable && on, replace });
  useLayoutEffect(() => {
    latest.current = { draft, on: seriesNote.switchable && on, replace };
  });
  const writing = draft !== undefined;
  useEffect(() => {
    if (!writing) return;
    return registerOpenDraft(() => {
      const l = latest.current;
      const cur = useAppStore.getState().items[item.id];
      if (l.draft === undefined || !cur || !noteDraftDiffers(cur, l.draft, l.on, l.replace)) return;
      void useAppStore.getState().setItemNote(item.id, l.draft, { series: l.on, others: l.replace ? 'replace' : 'keep' });
    });
  }, [writing, item.id]);
  // Sammelrunde Los 1.0.2-D (R14-KR1-B4, N079): the wheel and a press on ‹ › close the card before its field loses the focus –
  // a removed field gets no blur on the web, what was typed was lost. The card going takes the open draft over like a click beside
  // (with „Rückgängig“); an end before it (Enter, Esc, a click beside: `save`) leaves nothing to take over
  useEffect(
    () => () => {
      const l = latest.current;
      const cur = useAppStore.getState().items[item.id];
      if (l.draft === undefined || !cur || !noteDraftDiffers(cur, l.draft, l.on, l.replace)) return;
      void useAppStore.getState().setItemNote(item.id, l.draft, { series: l.on, others: l.replace ? 'replace' : 'keep', toast: true });
    },
    [item.id],
  );
  const save = () => {
    void useAppStore.getState().setItemNote(item.id, draft ?? note, { series: seriesNote.switchable && on, others: replace ? 'replace' : 'keep', toast: true });
    latest.current = { ...latest.current, draft: undefined };
    setDraft(undefined);
    setReplace(false);
  };
  const asDocument = () => {
    if (!mayAddDocument(item.id)) return;
    void useAppStore
      .getState()
      .createDocument({ kind: 'document', linkTo: item.id })
      .then((id) => {
        // the new document shows in the panel's documents
        if (id) openCalendarPanel();
      });
  };
  const start = () => {
    setDraft(note);
    setOn(shownSeries);
    setReplace(false);
  };
  const series = seriesNote.switchable ? { shown: shownSeries, on: draft === undefined ? shownSeries : on, onToggle: setOn, others, replace, onReplace: setReplace } : undefined;
  return <NoteText theme={theme} variant="card" value={draft ?? note} onStart={start} onChange={setDraft} onCommit={save} onCancel={save} onAsDocument={asDocument} onKeyEnd={onKeyEnd} series={series} />;
}

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** A quiet text button in the card's head („Details“, „Als Termin“ / „Als Aufgabe“); `title`: the web tooltip (a key). */
export function HeadTextButton({ theme, label, hint, onPress, touch, title, icon }: { theme: Theme; label: string; hint: string; onPress: () => void; touch: boolean; title?: string; icon?: ReactNode }) {
  const ref = useCallback((node: View | null) => setWebTitle(node, title), [title]);
  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={[cardStyles.textHit, { minHeight: controlSize(HEAD_BUTTON, touch) }]}
    >
      {({ hovered, pressed }: HoverState) => (
        // r14-bf (P07): in the head at the touch the face is as high as the switch's track beside it (38) in its 44-px target; the
        // routine day's actions in the body (with a sign) keep the target's height
        <View
          style={[
            cardStyles.textButton,
            {
              minHeight: controlSize(HEAD_BUTTON, touch) - (touch && !icon ? 2 * HEAD_TOUCH_INSET : 0),
              borderColor: theme.c.border,
              backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent',
            },
          ]}
        >
          {icon ? (
            // r13-w5: a sign before the word (the routine day's actions)
            <View style={cardStyles.textButtonRow}>
              {icon}
              <Text style={[cardStyles.textButtonLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{label}</Text>
            </View>
          ) : (
            <Text style={[cardStyles.textButtonLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{label}</Text>
          )}
        </View>
      )}
    </Pressable>
  );
}

/**
 * „Löschen“: the details' bin (askDeleteItem) – r14-ru (E30, N237): a single item goes at once with „Rückgängig“ in the toast
 * and the card closes with it; a week item of a series asks (ItemDeleteQuestion below the button). The question is not tied to the
 * card's lifetime (R13-U2-B1): while it is open the card stays (presses and scrolls belong to the question), and should the card
 * go all the same, the question stays answerable.
 */
function DeleteButton({ theme, itemId }: { theme: Theme; itemId: Id }) {
  const ref = useRef<View>(null);
  const owner = useId();
  return (
    <IconButton
      ref={ref}
      onPress={() => anchorOf(ref.current, (rect, el) => askDeleteItem(itemId, { rect, el }, owner))}
      label="Element löschen"
      title="Löschen"
      theme={theme}
      surface="surface"
      rest="ink2"
      size={HEAD_BUTTON}
    >
      {(color) => <Trash2 size={17} color={color} />}
    </IconButton>
  );
}

export const cardStyles = StyleSheet.create({
  // pointerEvents as a style (Plan §6.7 Nr. 9): the layer lets every press through, the card takes its own
  layer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 20, pointerEvents: 'box-none' },
  // R13-KD2-B2: a grip drag runs – the card steps out of sight and lets every press through
  veiled: { opacity: 0, pointerEvents: 'none' },
  card: {
    position: 'absolute',
    borderWidth: 1,
    borderRadius: RADIUS.surface,
    overflow: 'hidden',
  },
  // web: placed by the layout effect before the first paint (left, top, width, max height written on the element)
  cardWeb: { visibility: 'hidden', outlineStyle: 'none' } as object,
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    // r14-bf (P07): the head begins where the content does (bodyContent)
    paddingLeft: 16,
    paddingRight: 6,
    paddingTop: 6,
  },
  headLead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, minWidth: 0 },
  // at the touch the switch's track lies 3 px inside its 44-px target (ItemKindSwitch): its edge on the content's, 8 px of sight beside it
  headLeadTouch: { marginLeft: -HEAD_TOUCH_INSET, gap: 8 - HEAD_TOUCH_INSET },
  headGap: { flex: 1 },
  textHit: { justifyContent: 'center', borderRadius: RADIUS.control },
  textButton: {
    borderWidth: 1,
    borderRadius: RADIUS.control,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  textButtonLabel: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  textButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  body: { flexShrink: 1 },
  bodyContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
  },
  // r14-kl: the card ends in the section „Aktionen“ – its own 12 px below plus 4 make the 16 of the card's foot (not 26)
  bodyEndsInSection: { paddingBottom: 4 },
  // R14-KL-G1, native: a card that scrolls keeps the fade's height below its last row (16 of its foot are there already)
  bodyEndsInFade: { paddingBottom: 4 + CUT_FADE_PX - 16 },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: CUT_FADE_PX, pointerEvents: 'none' },
  // R14-KL-G1, G2, web: the reading title's stand-in while the item's sheet hides it – measured (its height is the placement's
  // `grow`), never seen, never read out, never pressed
  bodyInner: { gap: BODY_GAP },
  // r14-kg2 (ME14): title and note left; right of them „Erledigt“ with its circle or „Termin“ with its sign, the signs on the right edge
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  topText: { flex: 1, minWidth: 0, gap: BODY_GAP },
  topState: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  title: { fontSize: TYPE.h3, lineHeight: LINE.h3 },
  meta: { fontSize: TYPE.control, lineHeight: LINE.control },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  shrink: { flexShrink: 1 },
  swatch: { width: 10, height: 10, borderRadius: RADIUS.part },
  doneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: -5,
  },
  // the appointment's sign in the checkbox's hit box (the row keeps its height and the text its place)
  markBox: { alignItems: 'center', justifyContent: 'center' },
});
