// Side panel of a view (r12s/p08, N038 Punkt 8 and N037): ONE mechanism for every view. Placement follows the window width
// (in-flow from 1328 px, overlay 768–1327 px – r12s/p10, before from 1024 –, full-screen route below). The content mounts in the same commit as the selection
// (N046: the panel opens with the tap – no delay); the hull's width (in-flow) and the overlay's slide-in reach the DOM one
// painted frame later (useValueAfterPaint, L-28: the mount commit is painted first, the glide then starts in a small commit of
// its own – otherwise the mount swallowed the first frame of the glide). While the hull or overlay glides shut, the last item
// stays mounted, so nothing goes blank mid-glide. Only two states exist: closed (no selection) and open – no collapsed strip.
// r12c/p15a (Anf. 3, C-E3): generalized for every view of the shell (ViewShell). `mode: 'selection'` is the details panel of
// board, calendar and pinboard (closed without a selection); the placement comes only from inspectorPlacement – the shell sets
// no second boundary – and `overlayOnly` keeps the pinboard's panel an overlay at every width. `mode: 'persistent'` is the
// library of „Editor & Dateien“ (16a): always open in flow with its own width (libraryWidthFor), below 1024 px a page. The
// glide-out keeps the last shown id for items, cards and documents alike: `exists` says whether it is still there.
// r13-g5 (N083, N095, V408): `edge` says which side the panel stands at (sideEdge from the view and the mode) – the board's
// element panel on the right (the calendar's too since r13-g6, the pinboard's since r13-g7), the library on the left.
// r13-g5 (R13-G5-B1): `deferWidth` – a view that lays out for a new width in a deferred render (the board) gets the hull's width
// as a transition one painted frame after the commit: one interruptible render carries the hull's width and the view's relayout,
// one commit starts both glides in the same frame (on the right a hull ahead of the view covered its last column). – Überholt durch
// r14-gl1 (G-E8, Weg a; N367): the hull waited for the board's relayout (0.73 s at the iPad with four columns
// at CPU ×4); now every hull takes its width one painted frame after the commit, the board lays out once the hull stands (G-E8 Weg b,
// index.tsx useValueAfterGlide) and runs under it until then.
// The content of a hull gliding shut lingers from the commit that starts the glide (the width 0), not from the close itself.
// r13-kl1 (N125 V481, KL1-E1): the element panel's side is the device's choice per view (panelSidePref.ts; default board
// left, calendar and pinboard right) – `edge` subscribes to it, a switch renders this view's shell only.
// r14-sl1 (Auftrag runde14-1.0.2-teil-b Paket SL1, E17, E19, E20; N214, N218, N222, N235 Wahl B): the element panel's width
// in stages per class (core/layout/panelWidth panelWidthFor, überholt: inspectorWidthFor), clamped to the most the view allows beside
// it (board, pinboard) or over it (calendar 768–1327 px), stored per device, view and class (panelWidthPref.ts, subscribed – one
// value); the switch in the panel's head (`toggle`) changes narrow ↔ wide. The board's panel stands beside it from 768 px on
// (selectionPlacement, E19). Compact „wide“ (`full`) fills the view: the board keeps laying out for the narrow width beside it
// (`targetWidth`), the hull lies over it (DetailsSide) – one relayout when it opens, none when it widens.
// r14-sz (Auftrag runde14-1.0.2-teil-b Paket SZ, E17, E20): `resize` – the snap points of the panel's edge where it stands
// (core/layout/panelSnap panelSnaps: narrow, wide, the most and on the board every Spaltenfuge for its shown columns, else 48-px
// steps) and the store of a snapped width (narrow/wide as the stage, else px) – DetailsSide draws the edge with them (PanelEdge).

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Dimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Id, ViewKey } from '@/core/domain/types';
import { flowMoved } from '@/dev/deviceLog';
import { isPanelSideView, libraryWidthFor, type PanelSideView, type SideEdge, sideEdge, type SideMode, sidePlacement } from '@/core/layout/breakpoints';
import { type PanelSnap, panelSnaps, panelValueOf } from '@/core/layout/panelSnap';
import { panelClassFor, panelMaxFor, type PanelStage, panelStageToggled, type PanelWidth, panelWidthAt, wideStageFills } from '@/core/layout/panelWidth';
import { isTouchPointer } from '@/ui/common/IconButton';
import { scrollBarLane } from '@/ui/common/scrollArea';
import { selectVisibleColumns, useAppStore } from '@/ui/state/appStore';
import { useSelectionEdge } from '@/ui/state/panelSidePref';
import { panelWidthValueNow, setPanelWidth, usePanelWidthValue } from '@/ui/state/panelWidthPref';
import { useValueAfterPaint, WEB_TRANSITION_MS } from '@/ui/theme/webTransition';

import { useInflowPanelItem } from './useInflowPanel';

export type SidePlacement = 'inflow' | 'overlay' | 'route';

export interface SidePanel {
  placement: SidePlacement;
  mode: SideMode;
  /** The window edge the panel stands at (sideEdge: the device's choice for the view, r13-kl1; the library on the left). */
  edge: SideEdge;
  /** The panel shows something (in-flow hull or overlay); false while it glides shut. Persistent: always while not a page. */
  open: boolean;
  /** Width the in-flow hull shows now: 0 when closed, the target one painted frame after the opening commit. Views lay out for it. */
  width: number;
  /** Target width of the in-flow hull (0 when closed or not in-flow); equal to `width` from the second frame on. */
  targetWidth: number;
  /** Id shown in the in-flow hull: the selected one, or the last one while the hull glides shut. */
  itemId: Id | undefined;
  /** Id shown in the overlay: the selected one, or the last one while the overlay glides out. */
  overlayItemId: Id | undefined;
  /** Overlay: slid in (true one painted frame after it mounted; false again while it glides out). */
  overlayIn: boolean;
  /**
   * r14-sl1: the width the panel shows (in the flow and over the view) – its stage clamped to the most where it stands, the whole
   * view at compact „wide“; also while it is closed (an overlay glides out in it). The library: its own width.
   */
  panelWidth: number;
  /** r14-sl1 (E17 c, e): compact „wide“ – the panel fills the view under the topbar; the view lays out for `targetWidth` beside it. */
  full: boolean;
  /** r14-sl1: the stage the switch shows (narrow at the library). */
  stage: PanelStage;
  /** 1.1-WN-GP1: the class's wide stage fills the whole view (compact) – the switch is „Vollbild“ there. */
  wideFull?: boolean;
  /** r14-sl1: the switch narrow ↔ wide (stored per device, view and class); absent at the library and on the phone. */
  toggle?: () => void;
  /** r14-sz: the edge's snap points and the store of a snapped width; absent at the library and on the phone. */
  resize?: PanelResize;
  /**
   * GP1 (writeOver.ts): in the flow the hull lies over the view while a new card's title is written – the view keeps its width (the
   * board route sets it; DetailsSide's spacer stays 0 until the writing ends).
   */
  writeOver?: boolean;
  /**
   * 1.1-WN-GP1: the panel's own width while the board route holds the hull (and `width`, `panelWidth`) at the width the board is laid
   * out for (index.tsx useHullBesideBoard) – the edge shows and steps from it, a second key press never from the held one.
   */
  edgeWidth?: number;
}

/** r14-sz: what the dragged edge needs (PanelEdge). */
export interface PanelResize {
  /** The snap points where the panel stands, narrowest first. */
  snaps: readonly PanelSnap[];
  /** Stores a snapped width (E20): narrow/wide as the stage, else whole px. */
  commit: (width: number) => void;
}

export interface SidePanelOptions {
  windowWidth: number;
  /** r14-fo (E11): with the width it says the phone's operation (below 500 px high the panel is a page as well). */
  windowHeight: number;
  /** The view the panel belongs to: with the mode and the device's choice it says the edge (sideEdge, r13-g5, r13-kl1). */
  view: ViewKey;
  /** 'selection' (default): open with a selection; 'persistent': always there (the library, 16a). */
  mode?: SideMode;
  /** The view's own selection (undefined while another tab owns it); persistent: what the library highlights, if anything. */
  selectedId: Id | undefined;
  /** Is the id still there? Read on every store change while the hull glides shut (deleted: blank at once). Items by default. */
  exists?: (id: Id) => boolean;
  /** The selection points at something that no longer exists. */
  selectionStale: boolean;
  /** Pinboard (C-E3): the selection panel is an overlay at every width, never in flow. */
  overlayOnly?: boolean;
}

/** Items: the default `exists`. */
export function itemExists(id: Id): boolean {
  return !!useAppStore.getState().items[id];
}

/** No stage: the library and the phone. */
const NO_WIDTH: PanelWidth = { width: 0, stage: 'narrow', full: false };

/** The width a view's element panel shows now (event readers: cover, tap beside, the pinboard's camera) – the window as it is. */
export function panelWidthNow(view: PanelSideView): number {
  const { width, height } = Dimensions.get('window');
  return panelWidthAt(view, width, height, width, panelWidthValueNow(view, panelClassFor(width, height)), isTouchPointer()).shown.width;
}

/** State of a view's side panel. */
export function useSidePanel({ windowWidth, windowHeight, view, mode = 'selection', selectedId, exists = itemExists, selectionStale, overlayOnly = false }: SidePanelOptions): SidePanel {
  const persistent = mode === 'persistent';
  // r14-sl1 (E19): the element panel's rule of its view – the board's beside it from 768 px on
  const placement = sidePlacement(mode, windowWidth, windowHeight, overlayOnly, persistent ? undefined : view);
  // r14-sl1 (E17, E20): the stage of the view in the window's class – one stored value subscribed
  const insets = useSafeAreaInsets();
  const cls = panelClassFor(windowWidth, windowHeight);
  const widthView = !persistent && isPanelSideView(view) ? view : undefined;
  const stored = usePanelWidthValue(widthView ?? 'board', widthView ? cls : undefined);
  const viewWidth = Math.max(0, windowWidth - insets.left - insets.right);
  const { shown, beside: besideWidth } = widthView ? panelWidthAt(widthView, windowWidth, windowHeight, viewWidth, stored, isTouchPointer()) : { shown: NO_WIDTH, beside: 0 };
  const toggle = useCallback(() => {
    if (widthView && cls) setPanelWidth(widthView, cls, panelStageToggled(shown.stage));
  }, [widthView, cls, shown.stage]);
  // r14-sz: the edge's snap points (the board's from its shown columns – one number subscribed) and the store of a snapped width
  const touch = isTouchPointer();
  const columnCount = useAppStore((s) => (widthView === 'board' ? selectVisibleColumns(s).length : 0));
  const resizePlace = placement === 'inflow' || placement === 'overlay' ? placement : undefined;
  const snaps = useMemo(
    () =>
      widthView && cls && resizePlace
        ? panelSnaps({ view: widthView, cls, windowWidth, maxWidth: panelMaxFor(widthView, resizePlace, windowWidth, touch), columnCount, touch, lane: widthView === 'board' ? scrollBarLane() : 0 })
        : undefined,
    [widthView, cls, resizePlace, windowWidth, touch, columnCount],
  );
  const commitWidth = useCallback(
    (w: number) => {
      if (widthView && cls) setPanelWidth(widthView, cls, panelValueOf(w, cls));
    },
    [widthView, cls],
  );
  const resize = useMemo<PanelResize | undefined>(() => (snaps ? { snaps, commit: commitWidth } : undefined), [snaps, commitWidth]);
  // r13-kl1: the view's side (subscribed; a persistent panel – the library – stays on the left)
  const selectionEdge = useSelectionEdge(view);
  // the overlay and the hull open at once; the route (the phone's operation, isPhoneLayout) is a screen of its own
  const panelItemId = useInflowPanelItem(placement, selectedId, selectionStale);
  const open = persistent ? placement === 'inflow' : !!panelItemId;
  const inflow = placement === 'inflow';
  // target width: the view lays out for it once (one relayout, the cards spring); the hull itself glides per CSS transition
  const targetWidth = open && inflow ? (persistent ? libraryWidthFor(windowWidth) : besideWidth) : 0;
  // one painted frame after the commit (L-28: the mount is painted first), urgent and small – r14-gl1 (G-E8): no longer as a
  // transition with the board's relayout (deferWidth, r13-g5); the board takes the width once the hull stands (index.tsx)
  const width = useValueAfterPaint(targetWidth);
  // the overlay slides in one painted frame after its mount (same reason as the hull width)
  const overlayIn = useValueAfterPaint(open && placement === 'overlay');
  // the content stays until hull or overlay have glided shut (otherwise they would be blank at once)
  const [lastId, setLastId] = useState<Id | undefined>(undefined);
  const shut = width === 0;
  // r14-gl5 (requirement 5, KP-5 a): the commit that starts the hull's or the overlay's glide (a painted frame after the open) – its
  // next frame is the panel flow's first movement (nothing while the log is off)
  useLayoutEffect(() => {
    if (!persistent && (width > 0 || overlayIn)) flowMoved('leiste', view);
  }, [width, overlayIn, persistent, view]);
  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- remembers the id shown last for the glide shut
      setLastId(panelItemId);
      return;
    }
    // the hull's glide shut starts with the commit of its width 0 (one painted frame after the close; the overlay has no width – at
    // once) and takes WEB_TRANSITION_MS
    if (!shut) return;
    const t = setTimeout(() => setLastId(undefined), WEB_TRANSITION_MS + 60);
    return () => clearTimeout(t);
  }, [open, panelItemId, shut]);
  // deleted: blank at once instead of „Kein Element ausgewählt“ while gliding shut (re-read on every store change)
  const lastExists = useAppStore(() => (lastId ? exists(lastId) : false));
  const shownId = open ? panelItemId : lastExists ? lastId : undefined;
  return {
    placement,
    mode,
    edge: persistent ? sideEdge(mode, view) : selectionEdge,
    open,
    width,
    targetWidth,
    itemId: inflow ? shownId : undefined,
    overlayItemId: placement === 'overlay' ? shownId : undefined,
    overlayIn,
    panelWidth: persistent ? libraryWidthFor(windowWidth) : shown.width,
    full: shown.full,
    stage: shown.stage,
    wideFull: !persistent && wideStageFills(cls),
    toggle: widthView && cls && placement !== 'route' ? toggle : undefined,
    resize,
  };
}
