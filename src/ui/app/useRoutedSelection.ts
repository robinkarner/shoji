// URL ↔ selection of a view (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 4): what the board and the calendar route each
// carried as about 60 equal lines, in one hook – with the sources of the pinboard (?card=, 17b) and „Editor & Dateien“ (?doc=).
// - Each view has its own selection (r12fs/fs5, Robin N056 point 2, V284): an item is the board's or the calendar's own one
//   (useOwnItemId – the store's selection while the view is shown, its parked one while another view is shown, viewMemory.ts),
//   so a hidden view keeps its panel open and unseen and V061 holds (the calendar never shows the board's details). A card
//   (pinboard) and a document (library) belong to one view each and are not gated by the tab at all. Overruled by N056: „the
//   selection belongs to the chosen tab: while another tab is chosen the view sees none“. While only a route lies on top
//   (settings) everything stays – after the return nothing moves.
// - Address → selection: a new ?item= selects, except right after a view switch through browser back/forward (the history
//   entry carries the selection of back then; views.ts, selectionFromUrlAllowed).
// - Selection → address with setParams, never push on the same route (Plan §6.5 deviation, measured 2026-10-09: a push on „/“
//   mounted a second board screen – scroll gone, back left the panel open). Without a selection the parameter disappears
//   (no empty ?item=). In the phone's operation (isPhoneLayout: below 768 px wide or 500 px high, r14-fo E11) a selected item
//   opens its details as a route of its own (item/[id]) – also when the window turns to it with an item shown (AS-47).
// - Esc, Enter and Delete set the selection in the store; while this route is focused it mirrors them into the address.
// - Return from item/[id] after the window grew past 768 px: the store holds the selection, the address gets it one frame
//   later (Prüfung 11: on browser back/forward Expo Router first applies its state change; an immediate setParams merged with
//   it and was read as one more step back – back from the calendar landed on about:blank). Compared with the store, not only
//   „parameter present?“: an old ?item= (another selection since) stayed otherwise.
// - A selection of something that no longer exists (deleted, unknown id in the address) is cleared – only by the visible view
//   (setParams would otherwise hit the foreign route).
// The glide-out (the panel keeps showing the last item while it closes) stays with the panel (useSidePanel, lastId): it
// depends on the panel's placement and transition, not on the address.
// r13-u2 (U-E7, requirement 4): a view may hold a selection WITHOUT its panel (the calendar's detail card). Its `gate` says
// whether the panel is open: only then the address carries the selection; an address that brings one opens the panel.

import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useContext, useEffect, useRef } from 'react';
import { useWindowDimensions } from 'react-native';

import type { Id } from '@/core/domain/types';
import { inspectorPlacement, sidePlacement } from '@/core/layout/breakpoints';
import { useIsShownView, useOwnItemId } from '@/ui/app/viewMemory';
import { selectionFromUrlAllowed } from '@/ui/app/views';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { useAppStore } from '@/ui/state/appStore';
import { handTitleToPage } from '@/ui/state/itemUi';
import { primaryCard, useCanvasUi } from '@/ui/canvas/canvasUi';
import { cardRoute, findCanvasCard } from '@/ui/canvas/cardRoute';
import { useLibraryUi } from '@/ui/state/libraryUi';

/** Address parameter of a view's selection: an item (board, calendar), a pinboard card, a document. */
export type RoutedParam = 'item' | 'card' | 'doc';

/** Where a kind of selection lives: the store fields behind one address parameter. */
interface SelectionSource {
  /** The view's selected id (hook: subscribes the screen; called inside its scene). */
  useSelectedId(): Id | undefined;
  /** The selection points at something that does not exist (hook). */
  useStale(): boolean;
  select(id: Id | undefined): void;
  /** The current selection if it exists, read now. */
  validId(): Id | undefined;
  /** Mirror selections made outside the view (keys) into the address while the view is focused. */
  setSync(fn: ((id?: Id) => void) | undefined): void;
  /** Below the panel breakpoint (placement 'route'): open the selection as a screen of its own; absent = stays in the view. */
  openRoute?(id: Id): void;
  /** Where the selection is shown at a window size; default the details' rule (inspectorPlacement). */
  placement?(width: number, height: number): 'inflow' | 'overlay' | 'route';
  /**
   * r14-fo (E11, AS-47): the window turns to the phone's operation while the view shows its selection – its page opens as a tap on
   * the phone would open it. Only items (board, calendar): the item route hands the item back to the view's panel once the window
   * leaves the phone's operation (item/[id]); a card or a document has no such way back.
   */
  pageOnPhone?: boolean;
}

/**
 * Items of the board and the calendar: the view's own selection (useOwnItemId, viewMemory.ts) – a hidden view does not render for
 * a selection made in the shown one. Stale is the shown view's matter: a hidden view's own item is undefined once it is gone.
 */
const itemSource: SelectionSource = {
  useSelectedId: () => useOwnItemId(useContext(ViewKeyContext)),
  useStale: () => {
    const shown = useIsShownView(useContext(ViewKeyContext));
    return useAppStore((s) => shown && !!s.selectedItemId && !s.items[s.selectedItemId]);
  },
  select: (id) => useAppStore.getState().select(id),
  validId: () => {
    const s = useAppStore.getState();
    return s.selectedItemId && s.items[s.selectedItemId] ? s.selectedItemId : undefined;
  },
  setSync: (fn) => useAppStore.getState().setSelectionSync(fn),
  openRoute: (id) => router.push({ pathname: '/item/[id]', params: { id } }),
  pageOnPhone: true,
};

/**
 * The open document of „Editor & Dateien“ (r12c/p16a): kept in libraryUi (it stays over a view switch – the library is a place),
 * shown beside the library from 1024 px on and as the route doc/[id] below (sidePlacement 'persistent', C-E3). Stale only once the
 * store has loaded (before, the index is empty). Keys are handled by the library itself (setSync is not needed).
 */
const docSource: SelectionSource = {
  useSelectedId: () => useLibraryUi((s) => s.selectedDocId),
  useStale: () => {
    const id = useLibraryUi((s) => s.selectedDocId);
    return useAppStore((s) => !!id && s.ready && !s.docIndex.has(id));
  },
  select: (id) => useLibraryUi.getState().select(id),
  validId: () => {
    const id = useLibraryUi.getState().selectedDocId;
    return id && useAppStore.getState().docIndex.has(id) ? id : undefined;
  },
  setSync: () => undefined,
  openRoute: (id) => router.push({ pathname: '/doc/[id]', params: { id } }),
  placement: (width, height) => sidePlacement('persistent', width, height),
};

/**
 * A pinboard card (r12c/p17b requirement 6): the primary chosen card of the pinboard (canvasUi) – further cards chosen with Shift
 * or „Auswählen“ stay chosen while the primary one is among them. The details are an overlay at every width from 768 px
 * (`overlayOnly`, C-E3); below 768 px a tap opens the card's target as the route doc/[id] or item/[id] (requirement 8).
 */
const cardSource: SelectionSource = {
  useSelectedId: () => useCanvasUi((s) => primaryCard(s.selected)),
  useStale: () => {
    const id = useCanvasUi((s) => primaryCard(s.selected));
    return useAppStore((s) => !!id && s.ready && !findCanvasCard(s.canvasCards, id));
  },
  select: (id) => {
    const ui = useCanvasUi.getState();
    if (!id) ui.select([]);
    // the primary among several chosen: it moves to the end, the others stay chosen
    else if (ui.selected.includes(id)) ui.select([...ui.selected.filter((s) => s !== id), id]);
    else ui.select([id]);
  },
  validId: () => {
    const id = primaryCard(useCanvasUi.getState().selected);
    return id && findCanvasCard(useAppStore.getState().canvasCards, id) ? id : undefined;
  },
  setSync: () => undefined,
  openRoute: (id) => {
    const route = cardRoute(id);
    if (route) router.push(route);
  },
  placement: (width, height) => sidePlacement('selection', width, height, true),
};

/** Selection sources per parameter. */
const SOURCES: Partial<Record<RoutedParam, SelectionSource>> = { item: itemSource, doc: docSource, card: cardSource };

function sourceOf(param: RoutedParam): SelectionSource {
  const source = SOURCES[param];
  if (!source) throw new Error(`useRoutedSelection: no selection source for ?${param}= yet`);
  return source;
}

export interface RoutedSelection {
  /** The view's own selection: an item from the view's memory (useOwnItemId), a card or document as stored. */
  selectedId: Id | undefined;
  /** The stored selection points at something that no longer exists. */
  stale: boolean;
  /** Select (or clear) and mirror it into the address; below 768 px an item opens its details route. Stable. */
  select(id?: Id): void;
  /** Clear the selection – closing the details (X, Esc) means exactly that (only open or closed, N038 point 8). Stable. */
  clear(): void;
}

/** A selection without its panel (r13-u2): the address carries the selection only while the panel is open. */
export interface AddressGate {
  /** The view's panel is open. */
  open: boolean;
  /** The address brought a selection (a link, back or forward): the panel opens with it. */
  onAddress(): void;
}

export function useRoutedSelection(param: RoutedParam, gate?: AddressGate): RoutedSelection {
  const source = sourceOf(param);
  const { width, height } = useWindowDimensions();
  const placement = source.placement ? source.placement(width, height) : inspectorPlacement(width, height);
  const params = useLocalSearchParams<{ item?: string; card?: string; doc?: string }>();
  const urlId = params[param];
  const focused = useIsFocused();
  // items: the view's own (parked while hidden); cards and documents belong to one view each – no gate (fs5 Anf. 4)
  const selectedId = source.useSelectedId();
  const stale = source.useStale();
  // the gate as of the last render, for the stable `select` (keys call it outside a render); the address of the last render
  const addressOpen = gate ? gate.open : true;
  const gated = !!gate;
  const gateRef = useRef({ gated, open: addressOpen, urlId });
  useEffect(() => {
    gateRef.current = { gated, open: addressOpen, urlId };
  });

  // address → selection (r13-u2: with a gate it opens the panel too)
  useEffect(() => {
    if (!urlId || !selectionFromUrlAllowed()) return;
    if (urlId !== selectedId) source.select(urlId);
    if (gate && !gate.open) gate.onAddress();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new address selects; the stored selection is read as it is
  }, [urlId]);

  const select = useCallback(
    (id?: Id) => {
      source.select(id);
      if (placement === 'route' && id && source.openRoute) source.openRoute(id);
      else if (!gateRef.current.gated) router.setParams({ [param]: id ?? undefined });
      else {
        // a closed panel keeps the address empty – and does not write the same empty address again (a re-render of the route)
        const want = gateRef.current.open ? (id ?? undefined) : undefined;
        if (want !== undefined || gateRef.current.urlId !== undefined) router.setParams({ [param]: want });
      }
    },
    [source, placement, param],
  );

  // keys (Esc, Enter, Delete) change the selection in the store; mirrored into the address while this route is focused
  useFocusEffect(
    useCallback(() => {
      source.setSync(select);
      return () => source.setSync(undefined);
    }, [source, select]),
  );

  // the address follows the stored selection one frame after focus (return from item/[id], selection cleared in the background)
  useFocusEffect(
    useCallback(() => {
      if (placement === 'route') {
        // R14-FO-B4 (r14-fo, AS-47): in the phone's operation the address carries no selection (a tap opens the page, never
        // ?item=) – the address of the wide window the page was opened from at the turn goes once its selection has ended (the
        // page closed with X, Esc or back); a link with ?item= keeps it while its item stays selected
        if (urlId === undefined) return;
        const raf = requestAnimationFrame(() => {
          if (!source.validId()) router.setParams({ [param]: undefined });
        });
        return () => cancelAnimationFrame(raf);
      }
      const raf = requestAnimationFrame(() => {
        // r13-u2: a selection without its open panel stays out of the address
        const want = addressOpen ? source.validId() : undefined;
        if (urlId !== want) router.setParams({ [param]: want });
      });
      return () => cancelAnimationFrame(raf);
    }, [source, placement, urlId, param, addressOpen]),
  );

  // r14-fo (E11, AS-47; Robin N222 „Funktionen überall gleich“): the window turns to the phone's operation (narrower, lower, a
  // turned device, a split screen) while this view shows its item – the item's page opens, as a tap on the phone would; the page
  // hands the item back to the panel once the window leaves the phone's operation (item/[id]). Only on the turn itself and only in
  // the focused view: a view under a route (settings) or behind another tab opens nothing, and without a selection nothing happens.
  // Not on the selection's change (select() opens the page itself) – one push per turn. An open title draft is saved by the
  // panel's Inspector as it goes (commitOnLeave), the page shows it.
  const phoneBefore = useRef(placement === 'route');
  useEffect(() => {
    const was = phoneBefore.current;
    phoneBefore.current = placement === 'route';
    if (was || placement !== 'route' || !focused || !source.pageOnPhone || !source.openRoute) return;
    const id = source.validId();
    if (!id || id !== selectedId) return;
    // R14-FO-G4: a title begun in the card goes on in the page's title, saved without a toast (as the details' title at the iPad)
    handTitleToPage(id);
    source.openRoute(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the turn of the placement acts; selection and focus are read as they are
  }, [placement]);

  // deleted or unknown: only the visible view clears it
  useEffect(() => {
    if (stale && focused) select(undefined);
  }, [stale, focused, select]);

  const clear = useCallback(() => select(undefined), [select]);
  return { selectedId, stale, select, clear };
}
