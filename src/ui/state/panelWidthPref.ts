// The device's width of the element panels and of the calendar's tray per view and class (r14-sl1, Auftrag runde14-1.0.2-teil-b
// Paket SL1, E20; Robin N235 Frage 6 „Gemerkte Breite, je Gerät, eindeutig.“). Like panelSidePref.ts: its own small store beside
// the app store – the value is no setting, one key per view and class in the repository's flag store
// (core/layout/panelWidth panelWidthFlag: `view.panelWidth.<board|calendar|canvas|tray>.<compact|medium|large>`, value `narrow`,
// `wide` or whole px; absent = narrow), never exported, never synced, no field in Settings. PC and iPad keep their own.
// Read once at the start by StoreBoot beside the side's flags – StoreBoot shows the app only once it is read, so a panel stands in
// its width from the first frame (no jump at the start). Written when the switch in a panel's head (or later the edge, r14-sz)
// changes it; it acts at once. A rebuild of the data set (import, „Alles löschen“, test data) clears the flag store; the device's
// own values are written again (a fact of the device, not of the data).
// Without a repository (component tests) or when the read fails: narrow everywhere.
// Readers: useSidePanel and the calendar's tray subscribe to their view's value of the window's class (one value – a switch renders
// that view's shell only); event readers (cover, tap beside, camera) read panelWidthValueNow at the moment of the event.

import { create } from 'zustand';

import { PANEL_CLASSES, type PanelClass, panelWidthFlag, panelWidthFlagValue, panelWidthFromFlag, type PanelWidthValue, type PanelWidthView, PANEL_WIDTH_VIEWS } from '@/core/layout/panelWidth';
import { getRepository, onDatasetRebuilt } from '@/ui/state/appStore';

/** The stored values: `<view>.<class>` → value (absent: narrow). */
type Values = Readonly<Partial<Record<string, PanelWidthValue>>>;

interface PanelWidthPrefState {
  values: Values;
  /** The flags have been read (or nothing holds after a failed read). */
  loaded: boolean;
}

export const usePanelWidthPref = create<PanelWidthPrefState>(() => ({ values: {}, loaded: false }));

const keyOf = (view: PanelWidthView, cls: PanelClass) => `${view}.${cls}`;
/** Every view and class, in the order of the read. */
const KEYS: readonly [PanelWidthView, PanelClass][] = PANEL_WIDTH_VIEWS.flatMap((view) => PANEL_CLASSES.map((cls): [PanelWidthView, PanelClass] => [view, cls]));

let reading: Promise<void> | null = null;
let rebuildHooked = false;
/** The values chosen on this device (read from the flag store or chosen in the app) – only those are written again. */
const stored = new Set<string>();

function write(view: PanelWidthView, cls: PanelClass, value: PanelWidthValue): void {
  try {
    void getRepository()
      .writeFlag(panelWidthFlag(view, cls), panelWidthFlagValue(value))
      .catch(() => {});
  } catch {
    // no repository (component tests): the memory holds it for the session
  }
}

/** Keeps the device's values over a rebuild of the data set (which clears the flag store). */
function hookRebuild(): void {
  if (rebuildHooked) return;
  rebuildHooked = true;
  try {
    onDatasetRebuilt(() => {
      const { values } = usePanelWidthPref.getState();
      for (const [view, cls] of KEYS) {
        const v = values[keyOf(view, cls)];
        if (stored.has(keyOf(view, cls)) && v !== undefined) write(view, cls, v);
      }
    });
  } catch {
    // no app store (component tests): nothing to keep
  }
}

/** Reads the twelve flags once per session (later calls return the same promise); `loaded` turns true however the read ends. */
export function loadPanelWidthPref(): Promise<void> {
  if (reading) return reading;
  hookRebuild();
  const done = (raws: readonly (string | undefined)[]) => {
    const values: Record<string, PanelWidthValue> = { ...usePanelWidthPref.getState().values } as Record<string, PanelWidthValue>;
    KEYS.forEach(([view, cls], i) => {
      const key = keyOf(view, cls);
      // a value chosen meanwhile stays
      if (stored.has(key)) return;
      const value = panelWidthFromFlag(raws[i]);
      if (value === undefined) return;
      values[key] = value;
      stored.add(key);
    });
    usePanelWidthPref.setState({ values, loaded: true });
  };
  let read: Promise<(string | undefined)[]>;
  try {
    const repo = getRepository();
    read = Promise.all(KEYS.map(([view, cls]) => repo.readFlag(panelWidthFlag(view, cls))));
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

/** The switch (and the edge, r14-sz): the value of `view` in `cls`, at once in memory and written to the flag store. */
export function setPanelWidth(view: PanelWidthView, cls: PanelClass, value: PanelWidthValue): void {
  hookRebuild();
  const key = keyOf(view, cls);
  stored.add(key);
  const s = usePanelWidthPref.getState();
  if (s.values[key] !== value) usePanelWidthPref.setState({ values: { ...s.values, [key]: value } });
  write(view, cls, value);
}

/** A view's subscription: its stored value in the window's class (undefined: narrow, or no class – the phone). */
export function usePanelWidthValue(view: PanelWidthView, cls: PanelClass | undefined): PanelWidthValue | undefined {
  return usePanelWidthPref((s) => (cls ? s.values[keyOf(view, cls)] : undefined));
}

/** The stored value now – for readers at the moment of an event (no subscription). */
export function panelWidthValueNow(view: PanelWidthView, cls: PanelClass | undefined): PanelWidthValue | undefined {
  return cls ? usePanelWidthPref.getState().values[keyOf(view, cls)] : undefined;
}

/** Tests only: forget the state of this session (the flag store is the test's own). */
export function resetPanelWidthPrefForTests(): void {
  reading = null;
  stored.clear();
  usePanelWidthPref.setState({ values: {}, loaded: false });
}
