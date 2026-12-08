// View register (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 1; C-E1): the one table of the app's views – key, route
// name, address and label – and everything derived from it. Data only: no UI, router or store imports, so the store, itemUi
// and the Vitests (environment node, no mocks) read it directly. The symbols live in ViewIcons.tsx (VIEW_ICONS), the React side
// of a scene (contexts, leaving a view, browser back/forward, the view switch) in viewScene.ts.
// Besides the table this module keeps the small navigation state the store needs without importing the router: which view is
// visible (noteActiveView, set by the tab scene), when a view switch came from the browser history (selectionFromUrlAllowed),
// and the view navigator the app injects (setViewNavigator in src/app/(tabs)/_layout.tsx, like setSelectionSync) – undo and
// redo switch to the entry's view through it (C-E2, Anf. 5).
// A new view: one row in VIEW_TABLE (the compiler asks for it once ViewKey has the key), its symbol in VIEW_ICONS, its route
// file in src/app/(tabs) and its <Tabs.Screen> (CODEKARTE, recipe 7.7).

// r13-gk3 (Robin N187; SPEZ N187 §5): the day plan first (/tagesplan; `/` stays the week board, R5-E2), the names from the core's
// one source (core/domain/viewNames: „Tagesplan“, „Markdown“ since r14-ze – the address /dateien stays).

import { VIEW_KEYS, type ViewKey } from '@/core/domain/types';
import { VIEW_NAMES } from '@/core/domain/viewNames';

export { VIEW_KEYS, type ViewKey };

/** Route file names in src/app/(tabs): Expo Router makes the file name the address, so they stay German (C-E1). */
type ViewRouteName = 'tagesplan' | 'index' | 'calendar' | 'pinnwand' | 'dateien' | 'fotos';
/** Addresses of the views – literals, so they are typed routes (no `as Href`, L-12). */
export type ViewPath = '/tagesplan' | '/' | '/calendar' | '/pinnwand' | '/dateien' | '/fotos';

export interface ViewDef {
  key: ViewKey;
  routeName: ViewRouteName;
  path: ViewPath;
  /** Name in the topbar, in tooltips and in the undo toast („Rückgängig: … (Wochenboard)“). */
  label: string;
}

// rows in topbar order (r14-ro, N262: Kalender · Wochenboard · Tagesplan; überholt: r14-gf7, N214-9); the order itself is VIEW_KEYS'
const VIEW_TABLE: Record<ViewKey, Omit<ViewDef, 'key'>> = {
  calendar: { routeName: 'calendar', path: '/calendar', label: VIEW_NAMES.calendar },
  board: { routeName: 'index', path: '/', label: VIEW_NAMES.board },
  dayplan: { routeName: 'tagesplan', path: '/tagesplan', label: VIEW_NAMES.dayplan },
  canvas: { routeName: 'pinnwand', path: '/pinnwand', label: VIEW_NAMES.canvas },
  library: { routeName: 'dateien', path: '/dateien', label: VIEW_NAMES.library },
  // r14-ph (ME20, ADR 0025): the photos page at the end; the address stays /fotos should its working name change
  photos: { routeName: 'fotos', path: '/fotos', label: VIEW_NAMES.photos },
};

/** The views in topbar order (the order of VIEW_KEYS). */
export const VIEWS: readonly ViewDef[] = VIEW_KEYS.map((key) => ({ key, ...VIEW_TABLE[key] }));

/** Address of each view. */
export const VIEW_PATH = Object.fromEntries(VIEWS.map((v) => [v.key, v.path])) as Readonly<Record<ViewKey, ViewPath>>;
/** Label of each view. */
export const VIEW_LABEL = Object.fromEntries(VIEWS.map((v) => [v.key, v.label])) as Readonly<Record<ViewKey, string>>;

/** A lookup table without prototype keys: `table['constructor']` is undefined, not a function. */
function lookup(pairs: [string, ViewKey][]): Readonly<Record<string, ViewKey | undefined>> {
  return Object.freeze(Object.assign(Object.create(null) as Record<string, ViewKey | undefined>, Object.fromEntries(pairs)));
}

/** View of an address (pathname without query); routes on top (/settings, /item/<id>) have none. */
export const VIEW_OF_PATH = lookup(VIEWS.map((v) => [v.path, v.key]));
/** View of a route name in src/app/(tabs). */
export const VIEW_OF_ROUTE = lookup(VIEWS.map((v) => [v.routeName, v.key]));

/** View shown at a pathname, undefined for every other address. */
export function viewOfPath(pathname: string): ViewKey | undefined {
  return VIEW_OF_PATH[pathname];
}

// ── Visible view ──

/** Last visible view, set by its tab scene ((tabs)/_layout.tsx); routes on top do not count. null before the first scene. */
let activeView: ViewKey | null = null;

/** Waiting view switches (showView): resolved once the target scene has become visible. */
const sceneWaiters = new Set<{ view: ViewKey; done: () => void }>();

/** The tab scene of `view` became the visible one (layout effect, before its first paint). */
export function noteActiveView(view: ViewKey): void {
  activeView = view;
  for (const w of [...sceneWaiters]) if (w.view === view) w.done();
}

/**
 * The view an action on columns, compartments or time ranges belongs to (P15A-B5): only the board and the calendar show them.
 * Made in the settings while the pinboard or the files lie below, it belongs to the board – an undo there would switch to a
 * view that shows none of it.
 */
export function timeViewOf(view: ViewKey): ViewKey {
  return view === 'board' || view === 'calendar' ? view : 'board';
}

/** The visible view; null while no scene has shown yet (and in the Vitests). */
export function currentView(): ViewKey | null {
  return activeView;
}

// ── Browser back/forward ──

/**
 * After a view switch through the browser history the address still carries that history entry's old selection (?item=);
 * for this long a view does not take its selection from the address (the selection drops as with a tab switch). Long enough
 * for Expo Router to apply the history state and the scene to render, short enough that a link opened right after works.
 */
export const HISTORY_SELECTION_GRACE_MS = 500;

/** Time of the last view switch through the browser history (popstate, viewScene.ts). */
let historySwitchAt = -Infinity;

export function noteHistorySwitch(at: number = performance.now()): void {
  historySwitchAt = at;
}

/**
 * May a view take its selection from the address? Not right after a view switch through browser back/forward (the history
 * entry carries the selection of back then; before, forward restored it and back did not). Direct calls, shared links and the
 * hand-over from /item/<id> are unaffected.
 */
export function selectionFromUrlAllowed(at: number = performance.now()): boolean {
  return at - historySwitchAt > HISTORY_SELECTION_GRACE_MS;
}

// ── View navigator (undo and redo across views, C-E2) ──

type ViewNavigator = (view: ViewKey) => void;

/** Injected by the app ((tabs)/_layout.tsx): switches the visible view like the topbar (router.navigate). */
let viewNavigator: ViewNavigator | undefined;

export function setViewNavigator(fn: ViewNavigator | undefined): void {
  viewNavigator = fn;
}

/**
 * Longest wait for the target scene after a switch: the first visit mounts a view (lazy tabs) – the board with its weeks takes
 * the longest (measured in the dev build well below 2 s). After that the caller goes on anyway (the undo still happens).
 */
export const VIEW_SWITCH_TIMEOUT_MS = 3000;

/** After the commit that showed the scene: one painted frame, so what follows happens in front of the user. */
function afterPaint(run: () => void): void {
  const raf = (globalThis as { requestAnimationFrame?: (cb: () => void) => number }).requestAnimationFrame;
  if (raf) raf(() => setTimeout(run, 0));
  else run();
}

/**
 * Shows `view` before something happens there (undo/redo of an entry of another view, C-E2): switches through the injected
 * navigator and resolves once the scene stands painted (or after VIEW_SWITCH_TIMEOUT_MS). Resolves false at once – nothing
 * switched – when `view` is visible already, no scene has shown yet or no navigator is set (Vitest).
 */
export function showView(view: ViewKey, timeoutMs: number = VIEW_SWITCH_TIMEOUT_MS): Promise<boolean> {
  const nav = viewNavigator;
  if (!nav || activeView === null || activeView === view) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const waiter = {
      view,
      done: () => {
        if (settled) return;
        settled = true;
        sceneWaiters.delete(waiter);
        clearTimeout(timer);
        afterPaint(() => resolve(true));
      },
    };
    const timer = setTimeout(waiter.done, timeoutMs);
    sceneWaiters.add(waiter);
    nav(view);
  });
}
