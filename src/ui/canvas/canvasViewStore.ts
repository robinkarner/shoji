// The pinboard's remembered view (r12c/p17b requirement 2): per pinboard where its camera stood – `{ x, y, zoom }` – and which
// pinboard is chosen, kept on this device only. Its own small store, NOT in Settings and not in DEVICE_LOCAL_SETTINGS: hidden
// views subscribe the whole settings object, and a pan would render them (L-04, CODEKARTE 7.7 no. 5). Persisted in the
// repository's flag store (`canvas.viewport.<canvasId>`, `canvas.active`), written 300 ms after a gesture or flight ended (a
// burst of wheel events writes once), read on the first visit of a pinboard. No export, no sync. After an import, „Alles
// löschen“ or test data (a rebuild of the data set clears the flags with it) every remembered view is dropped and the pinboard
// falls back to „Einpassen“ (fit everything): `resets` counts those drops, the surface fits again when it changes.

import { create } from 'zustand';

import { DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import type { Camera } from '@/core/canvas/geometry';
import type { Id } from '@/core/domain/types';
import { getRepository, onDatasetRebuilt } from '@/ui/state/appStore';

/** Flag key of a pinboard's view. */
export const viewportFlag = (canvasId: Id) => `canvas.viewport.${canvasId}`;
/** Flag key of the chosen pinboard. */
export const ACTIVE_CANVAS_FLAG = 'canvas.active';
/** A view is written this long after the last gesture end (requirement 2: „gedrosselt 300 ms nach Gesten-Ende“). */
export const VIEW_SAVE_MS = 300;

interface CanvasViewState {
  /** Remembered views per pinboard (memory; the flag store holds the same once written). */
  views: Readonly<Record<Id, Camera>>;
  /** The chosen pinboard. */
  activeCanvasId: Id;
  /** Rises when every remembered view was dropped (a rebuild of the data set): the surface fits everything again. */
  resets: number;
}

export const useCanvasView = create<CanvasViewState>(() => ({ views: {}, activeCanvasId: DEFAULT_CANVAS_ID, resets: 0 }));

/** A camera as stored: three finite numbers, the zoom within its limits. */
export function parseStoredView(raw: string | undefined): Camera | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as Partial<Camera>;
    if (typeof v.x !== 'number' || typeof v.y !== 'number' || typeof v.zoom !== 'number') return undefined;
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !(v.zoom >= 0.25 && v.zoom <= 4)) return undefined;
    return { x: v.x, y: v.y, zoom: v.zoom };
  } catch {
    return undefined;
  }
}

const read = new Set<Id>();
const timers = new Map<Id, ReturnType<typeof setTimeout>>();
let activeRead = false;

/**
 * The remembered view of a pinboard: from memory, else (first visit) from the flag store; undefined = none (the surface fits
 * everything). Read once per pinboard and app session.
 */
export async function loadCanvasView(canvasId: Id): Promise<Camera | undefined> {
  const mem = useCanvasView.getState().views[canvasId];
  if (mem || read.has(canvasId)) return mem;
  read.add(canvasId);
  const resets = useCanvasView.getState().resets;
  let stored: Camera | undefined;
  try {
    stored = parseStoredView(await getRepository().readFlag(viewportFlag(canvasId)));
  } catch {
    stored = undefined;
  }
  // a rebuild while reading: the old view no longer belongs to the data
  if (!stored || useCanvasView.getState().resets !== resets) return useCanvasView.getState().views[canvasId];
  useCanvasView.setState((s) => (s.views[canvasId] ? s : { views: { ...s.views, [canvasId]: stored } }));
  return useCanvasView.getState().views[canvasId];
}

/** Remembers the view of a pinboard now and writes it to the flag store VIEW_SAVE_MS later (the last one of a burst wins). */
export function saveCanvasView(canvasId: Id, camera: Camera): void {
  const view = { x: camera.x, y: camera.y, zoom: camera.zoom };
  useCanvasView.setState((s) => ({ views: { ...s.views, [canvasId]: view } }));
  read.add(canvasId);
  const pending = timers.get(canvasId);
  if (pending) clearTimeout(pending);
  const resets = useCanvasView.getState().resets;
  timers.set(
    canvasId,
    setTimeout(() => {
      timers.delete(canvasId);
      if (useCanvasView.getState().resets !== resets) return;
      void getRepository()
        .writeFlag(viewportFlag(canvasId), JSON.stringify(view))
        .catch(() => undefined);
    }, VIEW_SAVE_MS),
  );
}

/** The chosen pinboard from the flag store (once per session); the default pinboard when none is stored. */
export async function loadActiveCanvas(): Promise<Id> {
  if (activeRead) return useCanvasView.getState().activeCanvasId;
  activeRead = true;
  try {
    const stored = await getRepository().readFlag(ACTIVE_CANVAS_FLAG);
    if (stored) useCanvasView.setState({ activeCanvasId: stored });
  } catch {
    // keep the default
  }
  return useCanvasView.getState().activeCanvasId;
}

/** Chooses a pinboard (the pinboard chip's list) and remembers it on this device. */
export function chooseCanvas(canvasId: Id): void {
  if (useCanvasView.getState().activeCanvasId === canvasId) return;
  useCanvasView.setState({ activeCanvasId: canvasId });
  activeRead = true;
  void getRepository()
    .writeFlag(ACTIVE_CANVAS_FLAG, canvasId)
    .catch(() => undefined);
}

/** Forgets every remembered view (a rebuild cleared the flags already): the surfaces fit everything again. */
export function dropCanvasViews(): void {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  read.clear();
  activeRead = false;
  useCanvasView.setState((s) => ({ views: {}, activeCanvasId: DEFAULT_CANVAS_ID, resets: s.resets + 1 }));
}

onDatasetRebuilt(dropCanvasViews);
