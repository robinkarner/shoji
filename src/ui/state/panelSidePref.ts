// The device's choice „Seite der Details“ per view (r13-kl1, Auftrag runde13-los-m Paket KL1, KL1-E1 to E5; Robin N125 V481
// „standard positionierung detailansicht wochenboard bitte schon noch links. bzw finde ich die einstellung garnicht.“). Its own
// small store beside the app store, like cardNotesPref.ts: the value is no setting – one key per view in the repository's flag
// store (core/layout/panelSide panelSideFlag, absent = the default: board left, calendar and pinboard right), never exported, never
// synced, no field in Settings (that would lift the sync schema). PC and iPad choose apart (N083 „vorallem pc/ipad“).
// Read once at the start by StoreBoot, beside the store's init – StoreBoot shows the app only once it is read, so a view's panel
// stands at its side from the first frame (no jump at the start). Written when the menu „Ansicht“ (board, calendar) or
// Einstellungen › Darstellung (all three) switch it; it acts at once, without a reload. A rebuild of the data set (import, „Alles
// löschen“, test data) clears the flag store; the device's own choices are written again (a fact of the device, not of the data).
// Tests and measuring runs: the switch `__APP_PANEL_SIDE__` (src/dev/panelSideSwitch.ts) gives the start value of a view the
// device has not chosen (nothing is written for it); a choice made in the app wins and is stored.
// Without a repository (component tests) or when the read fails: the defaults.
// Readers: useSidePanel subscribes to its view's side (one string – a switch renders that view's shell only); the event readers
// (the board's tap edit, the calendar's double tap, the pinboard's camera) read selectionEdgeNow at the moment of the event.

import { create } from 'zustand';

import type { ViewKey } from '@/core/domain/types';
import { PANEL_SIDE_DEFAULTS, PANEL_SIDE_VIEWS, type PanelSideView, type SideEdge, sideEdge } from '@/core/layout/breakpoints';
import { panelSideFlag, panelSideFlagValue, panelSideStart } from '@/core/layout/panelSide';
import { panelSideSwitch } from '@/dev/panelSideSwitch';
import { getRepository, onDatasetRebuilt } from '@/ui/state/appStore';

interface PanelSidePrefState {
  /** The side of each view's element panel. */
  sides: Readonly<Record<PanelSideView, SideEdge>>;
  /** The flags have been read (or the defaults hold after a failed read). */
  loaded: boolean;
}

export const usePanelSidePref = create<PanelSidePrefState>(() => ({ sides: PANEL_SIDE_DEFAULTS, loaded: false }));

let reading: Promise<void> | null = null;
let rebuildHooked = false;
/** The views whose side is the device's own (read from the flag store or chosen in the app) – only those are written again. */
const stored = new Set<PanelSideView>();

function write(view: PanelSideView, edge: SideEdge): void {
  try {
    void getRepository()
      .writeFlag(panelSideFlag(view), panelSideFlagValue(edge))
      .catch(() => {});
  } catch {
    // no repository (component tests): the memory holds it for the session
  }
}

/** Keeps the device's choices over a rebuild of the data set (which clears the flag store). */
function hookRebuild(): void {
  if (rebuildHooked) return;
  rebuildHooked = true;
  try {
    onDatasetRebuilt(() => {
      const { sides } = usePanelSidePref.getState();
      for (const view of stored) write(view, sides[view]);
    });
  } catch {
    // no app store (component tests): nothing to keep
  }
}

/** Reads the three flags once per session (later calls return the same promise); `loaded` turns true however the read ends. */
export function loadPanelSidePref(): Promise<void> {
  if (reading) return reading;
  hookRebuild();
  const forced = panelSideSwitch();
  const done = (raws: readonly (string | undefined)[]) => {
    const s = usePanelSidePref.getState();
    const sides = { ...s.sides };
    PANEL_SIDE_VIEWS.forEach((view, i) => {
      // a choice made meanwhile (setPanelSide) stays
      if (stored.has(view)) return;
      const start = panelSideStart(raws[i], forced, view);
      sides[view] = start.edge;
      if (start.own) stored.add(view);
    });
    usePanelSidePref.setState({ sides, loaded: true });
  };
  let read: Promise<(string | undefined)[]>;
  try {
    const repo = getRepository();
    read = Promise.all(PANEL_SIDE_VIEWS.map((view) => repo.readFlag(panelSideFlag(view))));
  } catch {
    done([]);
    reading = Promise.resolve();
    return reading;
  }
  reading = read.then(
    (raws) => done(raws),
    () => done([]),
  );
  return reading;
}

/** The menu „Ansicht“ and Einstellungen › Darstellung: `view`'s side, at once in memory and written to the flag store. */
export function setPanelSide(view: PanelSideView, edge: SideEdge): void {
  hookRebuild();
  stored.add(view);
  const s = usePanelSidePref.getState();
  if (s.sides[view] !== edge) usePanelSidePref.setState({ sides: { ...s.sides, [view]: edge } });
  write(view, edge);
}

/** A view's subscription: the side its element panel stands at (one string; the library is always left). */
export function useSelectionEdge(view: ViewKey): SideEdge {
  return usePanelSidePref((s) => sideEdge('selection', view, s.sides));
}

/** The side of `view`'s element panel now – for readers at the moment of an event (no subscription). */
export function selectionEdgeNow(view: ViewKey): SideEdge {
  return sideEdge('selection', view, usePanelSidePref.getState().sides);
}

/** Tests only: forget the state of this session (the flag store is the test's own). */
export function resetPanelSidePrefForTests(): void {
  reading = null;
  stored.clear();
  usePanelSidePref.setState({ sides: PANEL_SIDE_DEFAULTS, loaded: false });
}
