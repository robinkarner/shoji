// React side of the view register (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 1): the scene contexts, the browser
// back/forward hook, the view switch of the topbar and of undo/redo, and the jump to an item from another view.
// Moved here from Topbar.tsx, which had carried the navigation state (app-inspector-common:F03). The register itself
// (views.ts) stays free of React, router and store; this module needs all three.
//
// Every switch keeps the state of the view left and brings back the target's (r12fs/fs5, Robin N056 point 2: „bei switch
// zwischen wochenboard, kalender etc wird der zustand nicht gespeichert, natürlich soll die seitenliste in wochenboard etc nicht
// geschließen wenn im menü hin und her“): enterView (viewMemory.ts) parks the selection, the columns edit mode and „nur Griffe“
// and restores the target's in the same step – on a tab switch, on browser back/forward and when undo switches to an entry's
// view. V061 still holds: each view has its own selection, the calendar never shows the board's details. Overruled by N056:
// „leaving a view drops what belongs to it“ (owner 2026-10-10, leaveView). A jump to an item (goToItem) replaces the target's
// memory with that item.

import { router } from 'expo-router';
import { createContext, useContext } from 'react';
import { Dimensions, Platform } from 'react-native';

import type { Id } from '@/core/domain/types';
import { inspectorPlacement } from '@/core/layout/breakpoints';

import { enterView } from './viewMemory';
import { currentView, noteHistorySwitch, VIEW_PATH, viewOfPath, type ViewKey } from './views';

/**
 * Scene of a view (set by src/app/(tabs)/_layout.tsx): which view (fixed per scene) and whether it is the chosen tab (also
 * while a route lies on top) – two contexts, so a tab switch does not re-render the topbars. Every view stays mounted and
 * carries its own topbar; the view therefore comes from the scene, not from the address (usePathname changed for all four
 * topbars on every switch).
 */
export const ViewKeyContext = createContext<ViewKey | null>(null);
export const ViewActiveContext = createContext(true);

/** Is the own view the chosen tab? Outside a scene (tests, routes) the answer is yes. */
export function useViewSceneActive(): boolean {
  return useContext(ViewActiveContext);
}

/**
 * Switch to `view` (topbar, undo/redo across views): hand the state over, then navigate – navigate, not replace (Prüfung 11,
 * D2): every switch is a history entry (tabs with backBehavior 'fullHistory'), browser back leads to the previous view instead
 * of out of the app. Board and calendar get their restored selection in the address at once (one history entry with the right
 * address, no setParams a frame later). The views stay mounted – nothing rebuilds. Below 768 px the details are a route that only
 * a tap opens (fs5 Anf. 9): a switch restores the selection (a ring, „nur Griffe“) and puts no item into the address.
 */
export function switchView(view: ViewKey): void {
  const restore = enterView(view);
  const win = Dimensions.get('window');
  // r14-fo (E11): the phone's operation by width and height; r14-tp2 (Paket TP2 requirement 2): the day plan keeps its selection too
  const withItem = (view === 'board' || view === 'calendar' || view === 'dayplan') && !!restore.itemId && inspectorPlacement(win.width, win.height) !== 'route';
  if (withItem) router.navigate({ pathname: VIEW_PATH[view], params: { item: restore.itemId } });
  else router.navigate(VIEW_PATH[view]);
}

/**
 * Jump to an item from another view („Editor & Dateien“, pinboard: „Zur Aufgabe“): the item replaces what the target view
 * remembered, so the target opens its details (and mirrors ?item= into the address on focus, useRoutedSelection).
 */
export function goToItem(id: Id, view: 'board' | 'calendar' = 'board'): void {
  enterView(view, id);
  router.navigate({ pathname: VIEW_PATH[view], params: { item: id } });
}

// When this module loads, on window: before Expo Router's popstate listener – the target's own state stands before the other
// view becomes visible (and the old ?item= of the history entry does not count, views.ts selectionFromUrlAllowed). Back from the
// settings or the details route into the same view changes nothing.
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  const g = globalThis as unknown as { __appViewPopstate?: boolean };
  if (!g.__appViewPopstate) {
    g.__appViewPopstate = true;
    window.addEventListener('popstate', () => {
      const target = viewOfPath(window.location.pathname);
      const active = currentView();
      if (!target || !active || target === active) return;
      noteHistorySwitch();
      enterView(target);
    });
  }
}
