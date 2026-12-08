// Shared state of a pinboard card drag beside the cards' own SharedValues (r12c/p17b requirement 4): which card is lifted (the
// culling keeps it mounted, the wheel stays still meanwhile), how Esc cancels it (the key lock, CanvasDragLock), and whether
// Alt is held (snapping off, snapping.ts). Its own small store, never the board's DragShared (the order: „lokale SharedValues
// (nicht DragShared)“) – a card drag never touches the board's phase, delete zones or shortcuts.

import { Platform } from 'react-native';
import { makeMutable } from 'react-native-reanimated';
import { create } from 'zustand';

import type { Id } from '@/core/domain/types';

interface DragLockState {
  /** Cancels the running card drag (Esc); null = no card is lifted. */
  cancel: (() => void) | null;
}

/** Read by CanvasDragLock only: the lock renders once at the lift and once at the release, nothing else does. */
export const useCanvasDragLock = create<DragLockState>(() => ({ cancel: null }));

let activeId: Id | null = null;

/** The lifted card (from the lift up to the end of its landing), or null. */
export function activeCanvasDrag(): Id | null {
  return activeId;
}

export function beginCanvasDrag(id: Id, cancel: () => void): void {
  activeId = id;
  useCanvasDragLock.setState({ cancel });
}

/** The release (or the cancel) happened: Esc no longer belongs to the drag. */
export function releaseCanvasDrag(): void {
  if (useCanvasDragLock.getState().cancel) useCanvasDragLock.setState({ cancel: null });
}

/** The landing (or the way back) has settled. */
export function endCanvasDrag(id: Id): void {
  if (activeId === id) activeId = null;
  releaseCanvasDrag();
}

/** Alt held (1): a dragged card catches no edges, only the grid (KONZEPT-LEINWAND §4). Set by the window's key events (web). */
export const canvasAltHeld = makeMutable(0);

let altWatched = false;

/** Watches Alt on the window once for the app's life (web): a press and a release set canvasAltHeld, a blur clears it. */
export function watchCanvasAlt(): void {
  if (altWatched || Platform.OS !== 'web' || typeof window === 'undefined') return;
  altWatched = true;
  const onKey = (e: KeyboardEvent) => {
    const held = e.altKey ? 1 : 0;
    if (canvasAltHeld.value !== held) canvasAltHeld.value = held;
    // alone, Alt moves the focus to the browser's menu on Windows; while a card is lifted it belongs to the drag
    if (e.key === 'Alt' && activeId) e.preventDefault();
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('blur', () => {
    canvasAltHeld.value = 0;
  });
}
