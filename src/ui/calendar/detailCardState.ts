// The calendar's selection without the panel (r13-u2, Auftrag runde13-oberflaeche U-E7, requirement 4; N069 question 1).
// From 768 px a click on an event selects it and shows the detail card; the details panel and the address ?item= belong only to
// the OPEN panel – it opens on „Details“ in the card or the key I and then follows the selection as before, without a card.
// - `panelOpen` is the calendar's wish for its panel; the panel shows while it holds AND something is selected. Clearing the
//   selection (X, Esc, a tap beside the overlay, deleting) ends the wish (calendar.tsx), so the next click opens the card again.
// - The card is no state of its own: it shows the calendar's selection while the panel is closed (useDetailCardId). Closing the
//   card clears the selection (closeDetailCard) – a click beside creates nothing then (D6), Entf hits nothing unseen.
// Small module store without React; the keyboard (key I), the drag controller (a gesture closes the card) and the view switch
// (registerTransientLayer) reach it from outside the calendar's tree.
// r13-w5 (W5 requirement 3): a routine day of the calendar is no stored item – it has no place in the selection, the details or
// the address. A tap on it opens its own card (useRoutineCard: the id of its day entry, `<seriesId>~<date>`) in the same layer,
// at every width; choosing an item closes it, and everything that closes the detail card closes it too (closeDetailCard).

import { router } from 'expo-router';
import { useContext } from 'react';
import { Dimensions, Platform } from 'react-native';
import { create } from 'zustand';

import type { Id } from '@/core/domain/types';
import { inspectorPlacement } from '@/core/layout/breakpoints';
import { type CardSpan, overlaySpan, titleEditPlace } from '@/core/layout/titleEdit';
import { useIsShownView, useOwnItemId, useViewMemory } from '@/ui/app/viewMemory';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { currentView } from '@/ui/app/views';
import { phoneLayoutNow, usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { panelWidthNow } from '@/ui/inspector/useSidePanel';
import { useAppStore } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';
import { selectionEdgeNow } from '@/ui/state/panelSidePref';

interface CalendarPanelState {
  /** The details panel is wanted (opened by „Details“, the key I or an address with ?item=). */
  open: boolean;
}

/** The calendar's panel wish (only read with a selection). */
export const useCalendarPanel = create<CalendarPanelState>(() => ({
  open: false,
}));

/**
 * Open the calendar's details panel for its selection („Details“ in the card, key I, a menu row). The address takes the selection
 * in the same batch as the panel – as the click that opened the panel before did: the details hull and the tray bar then glide
 * from one commit (P08-B9; with the address one frame later the bar glided two frames ahead of the hull).
 */
export function openCalendarPanel(): void {
  if (useCalendarPanel.getState().open) return;
  useCalendarPanel.setState({ open: true });
  const id = useAppStore.getState().selectedItemId;
  if (id && calendarShown() && !phoneLayoutNow()) router.setParams({ item: id });
}

/** An address with ?item= brought the selection (a link, back or forward): the panel opens with it, the address stands already. */
export function panelFromAddress(): void {
  if (!useCalendarPanel.getState().open) useCalendarPanel.setState({ open: true });
}

/**
 * The phone's details route hands its item over to the calendar it came from (the window grew past 768 px; R13-HALT-B1): the
 * details were open, so the panel opens – not the card (U-E7: below 768 px the tap opens the details page, the phone's form of the
 * panel; a grown window keeps what was shown, BM-11). Only while the calendar is the shown view under the route – a board below it
 * keeps its own panel and the calendar's wish untouched. The address follows on the return (useRoutedSelection, one frame later).
 */
export function keepPanelOnHandOver(): void {
  if (calendarShown()) panelFromAddress();
}

/** The panel wish ends (the selection is gone). */
export function endCalendarPanel(): void {
  if (useCalendarPanel.getState().open) useCalendarPanel.setState({ open: false });
}

/** Select `id` in the calendar and open its panel (key I, „Details“). The address follows once the panel is open. */
export function openCalendarDetails(id: Id): void {
  // the selection first, then the panel with the address (openCalendarPanel writes the selection into it)
  useAppStore.getState().selectSynced(id);
  openCalendarPanel();
}

/** The calendar is the shown view (also before the first switch, while it is the only scene). */
function calendarShown(): boolean {
  const shown = useViewMemory.getState().shown ?? currentView();
  return shown === 'calendar';
}

/** A menu row that leads into the details („Uhrzeit …“): in the shown calendar the panel opens with the selection. */
export function wantDetailsPanel(): void {
  if (calendarShown()) openCalendarPanel();
}

/** The details of `id` from the item menu („Öffnen“, „Titel bearbeiten“): select it; in the shown calendar with the panel. */
export function openDetailsFor(id: Id): void {
  useAppStore.getState().selectSynced(id);
  wantDetailsPanel();
}

interface RoutineCardState {
  /** The routine day whose card is open (its day entry's id), undefined: none. */
  id?: Id;
}

/** r13-w5: the card of a routine day (one at a time; never together with an item's card). */
export const useRoutineCard = create<RoutineCardState>(() => ({ id: undefined }));

/** Open the card of the routine day `id` – the item selection goes first (one card at a time; the panel wish ends with it). */
export function openRoutineCard(id: Id): void {
  if (useAppStore.getState().selectedItemId) useAppStore.getState().selectSynced(undefined);
  if (useRoutineCard.getState().id !== id) useRoutineCard.setState({ id });
}

export function closeRoutineCard(): void {
  if (useRoutineCard.getState().id !== undefined) useRoutineCard.setState({ id: undefined });
}

// choosing an item (a click, a key, the board) closes a routine day's card
useAppStore.subscribe((s, prev) => {
  if (s.selectedItemId && s.selectedItemId !== prev.selectedItemId) closeRoutineCard();
});

/** Hook: the routine day whose card this view shows (only while the view is shown). */
export function useRoutineCardId(): Id | undefined {
  const shown = useIsShownView(useContext(ViewKeyContext));
  const id = useRoutineCard((s) => s.id);
  return shown ? id : undefined;
}

/** The detail card is open now: the calendar is shown, from 768 px, panel closed, something selected – or (r13-w5) a routine day's card. */
export function detailCardOpen(): boolean {
  if (useRoutineCard.getState().id !== undefined && calendarShown()) return true;
  if (useCalendarPanel.getState().open || !calendarShown()) return false;
  if (phoneLayoutNow()) return false;
  const s = useAppStore.getState();
  return !!s.selectedItemId && !!s.items[s.selectedItemId];
}

/**
 * Closes the detail card – it clears the calendar's selection (address included); nothing when no card is open. r13-w5: a routine
 * day's card closes alike.
 */
export function closeDetailCard(): void {
  if (useRoutineCard.getState().id !== undefined) {
    closeRoutineCard();
    return;
  }
  if (detailCardOpen()) useAppStore.getState().selectSynced(undefined);
}

/**
 * r13-kd2 (R13-KD2-B2): while a block is dragged at its grip (touch), the open card steps out of sight – it lay over the target
 * and hid the landing place. It does not close then: the selection carries the grip under the finger (U-E7, Calendar
 * closeOnRelease); it closes when the drag ends. One render of the card's layer at the lift and at the end, never per frame.
 */
export const useDetailCardVeil = create<{ veiled: boolean }>(() => ({ veiled: false }));

export function veilDetailCard(on: boolean): void {
  if (useDetailCardVeil.getState().veiled !== on) useDetailCardVeil.setState({ veiled: on });
}

/**
 * The calendar shows a selection as its card now (from 768 px, the panel closed): nothing lies over a block then. r13-kd3 (KD3-E3):
 * the title writes in the item or in the panel, the card has no title field of its own any more (before: a double click wrote it in
 * the card, writeTitleInCard and useCardWrite – removed).
 */
export function cardMode(): boolean {
  return !useCalendarPanel.getState().open && !phoneLayoutNow();
}

/**
 * R14-GF6-G1, G2, B1 (N214-5): the item whose open title is
 * written in the detail card's head – its block's own day cannot hold a readable field (core titleWritePlace 'card'). Set by the
 * block while the edit runs there (a layout effect: the card shows the field before the paint), read by the card's title.
 */
export const useCardTitleHost = create<{ id?: Id }>(() => ({ id: undefined }));

/** The title of `id` is written in the card from now on; the returned function ends that (the block's effect cleanup). */
export function hostTitleInCard(id: Id): () => void {
  if (useCardTitleHost.getState().id !== id) useCardTitleHost.setState({ id });
  return () => {
    if (useCardTitleHost.getState().id === id) useCardTitleHost.setState({ id: undefined });
  };
}

/**
 * Where the calendar can write an item's title outside its block now (R14-GF6-G1): the detail card (from 768 px, the panel closed),
 * else the details – the open panel, below 768 px the details page (`page`: the block opens it, as a new item on the phone does).
 * `at` is only the caller's moment (the block's sheet as it opens), so the answer is read anew each time it changes.
 */
export function titleHostsNow(_at: object | null): { card: boolean; panel: boolean; page: boolean } {
  const wide = !phoneLayoutNow();
  const panel = useCalendarPanel.getState().open;
  return { card: wide && !panel, panel: !wide || panel, page: !wide };
}

/** A view that can be measured in the window (native: the block's or chip's view). */
export interface MeasurableView {
  measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void;
}

/**
 * r13-g6 (G6-E2, N083/V408; G5-E4 as on the board): a double tap writes a block's title while the panel is open – in the
 * block, or in the details' title when the overlay lies over the block (on the right – the default; r13-kl1: or on the left as the
 * device chose it, the same rule mirrored – its right edge right of the overlay's left
 * edge: Sunday under it, a half covered day too); typing into a field nobody fully sees helps nobody. In flow and on the phone
 * (route) it writes in the block as before. `x`/`y` are the tap in the window (web: the block under it is measured; native: the
 * selected block's view from registerCardAnchor – the first tap of the double tap selected it). Without a measurement it writes in
 * the block. r13-kd3 (KD-E3 A): the first click opens the title the same way, only „gewählt“ (`writing` false, U-E8); with the
 * panel closed (the card) always in the item.
 */
export function writeBlockTitle(id: Id, x: number, y: number, writing = true): void {
  const write = (inPanel: boolean) => {
    const edit = useTitleEdit.getState();
    if (inPanel) edit.startInPanel(id);
    else if (writing) edit.start(id, false, true); // r13-u4 (U-E8): a double tap writes
    else if (edit.editingId !== id) edit.start(id);
  };
  const now = blockWritesInPanelNow(id, x, y);
  if (now !== undefined) return write(now);
  const { width: windowWidth, height: windowHeight } = Dimensions.get('window');
  const v = anchors.get(id)?.();
  if (!v?.measureInWindow) return write(false);
  v.measureInWindow((left, _top, width) => write(inPanelFor(width > 0 ? { left, right: left + width } : undefined, windowWidth, windowHeight)));
}

/** titleEditPlace for the block's span in the window (undefined: unmeasured – it writes in the block). */
function inPanelFor(span: CardSpan | undefined, windowWidth: number, windowHeight: number): boolean {
  // r13-kl1: the side as the device chose it at the moment of the tap (the calendar's default is the right)
  // r14-sl1 (E17): the overlay in the calendar's stage of the window's class
  const overlay = overlaySpan(selectionEdgeNow('calendar'), windowWidth, panelWidthNow('calendar'));
  return titleEditPlace(inspectorPlacement(windowWidth, windowHeight), span, overlay) === 'panel';
}

/**
 * Does a tap at (x, y) on block `id` write its title in the details' title (writeBlockTitle)? Known at once in flow, with the card
 * and in the web (the block under the point is measured); undefined natively with the overlay – the block's view is measured
 * asynchronously. r14-gl4 (R14-GL4-B1): blockTap asks before the tap's rest can blur the details' title.
 */
export function blockWritesInPanelNow(id: Id, x: number, y: number): boolean | undefined {
  const { width: windowWidth, height: windowHeight } = Dimensions.get('window');
  const el = Platform.OS !== 'web' || typeof document === 'undefined' ? null : document.elementFromPoint(x, y)?.closest('[data-itemid]');
  const own = el?.getAttribute('data-itemid') === id ? el : null;
  // R14-GL2-B1: a block whose own day gives its title no field at the touch (DayColumn's mark, titleWritePlace) writes in the open
  // details' title, covered or not – before, the tap blurred that title, the block opened no field and the first keys went nowhere
  if (own?.getAttribute('data-titleaway') === '1' && !cardMode() && !phoneLayoutNow()) return true;
  if (inspectorPlacement(windowWidth, windowHeight) !== 'overlay' || cardMode()) return inPanelFor(undefined, windowWidth, windowHeight);
  if (Platform.OS !== 'web') return undefined;
  const r = own ? own.getBoundingClientRect() : undefined;
  return inPanelFor(r ? { left: r.left, right: r.right } : undefined, windowWidth, windowHeight);
}

/** Native: the view of the selected event, which the card stands at (the web finds it by data-itemid). */
const anchors = new Map<Id, () => MeasurableView | null>();

/**
 * Native (r13-u2, requirement 3 on the iPad): the selected block or chip registers its view; the card measures it after its
 * layout. Returns the unregistration.
 */
export function registerCardAnchor(id: Id, view: () => MeasurableView | null): () => void {
  anchors.set(id, view);
  return () => {
    if (anchors.get(id) === view) anchors.delete(id);
  };
}

/** The registered view of `id` (native), else null. */
export function cardAnchorOf(id: Id): MeasurableView | null {
  return anchors.get(id)?.() ?? null;
}

/** Hook: the item the detail card shows in this view (undefined: no card). One render per open, switch and close. */
export function useDetailCardId(): Id | undefined {
  const view = useContext(ViewKeyContext);
  const shown = useIsShownView(view);
  const own = useOwnItemId(view);
  const panel = useCalendarPanel((s) => s.open);
  const wide = !usePhoneLayout();
  return shown && wide && !panel ? own : undefined;
}
