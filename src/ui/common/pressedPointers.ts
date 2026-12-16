// Which element the pointers pressed now went down on (web; r14-tz, R14-TZ-B1). A view that leaves the page while its pointer is
// still down takes the release with it: Gesture Handler's web manager never sees that pointerup, counts the next press as a second
// pointer, and the element is dead – no click, no pull (measured: a drag cancelled by Esc whose title field went away before the
// button was let go). Whoever takes a pressed view away therefore asks here and waits for the release. Natively nothing is watched
// (the touch belongs to the recognizers of the element) and nobody waits.

import { Platform } from 'react-native';

import type { Id } from '@/core/domain/types';

/** The pointers down now: their kind and the element (data-itemid, '' = none) each went down on. */
const down = new Map<number, { type: string; itemId: string }>();
const waiting = new Set<{ id: Id; run: () => void }>();
let watched = false;

/** `whenReleased`: waits for every pointer, wherever it went down. */
const ANY = '\u0000any';

const pressedOn = (id: Id): boolean => (id === ANY ? down.size > 0 : [...down.values()].some((p) => p.itemId === id));

/** Watches the window's presses, once for the app's life (web). Call it before the press that matters, e.g. when a title opens. */
export function watchPressedPointers(): void {
  if (watched || Platform.OS !== 'web' || typeof window === 'undefined') return;
  watched = true;
  const onDown = (e: PointerEvent) => {
    // a primary pointer is the first of its kind: whatever is still listed of that kind lost its release
    if (e.isPrimary) for (const [id, p] of down) if (p.type === e.pointerType) down.delete(id);
    const t = e.target instanceof Element ? e.target.closest('[data-itemid]') : null;
    down.set(e.pointerId, { type: e.pointerType, itemId: t?.getAttribute('data-itemid') ?? '' });
  };
  const onUp = (e: PointerEvent) => {
    if (!down.delete(e.pointerId) || waiting.size === 0) return;
    // a task later: the rest of this release (pointerup on the views, mouseup, click) still finds the view where it was pressed
    setTimeout(() => {
      for (const w of [...waiting]) {
        if (pressedOn(w.id)) continue;
        waiting.delete(w);
        w.run();
      }
    }, 0);
  };
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  window.addEventListener('pointerup', onUp, { capture: true, passive: true });
  window.addEventListener('pointercancel', onUp, { capture: true, passive: true });
}

/**
 * Runs `run` as soon as no pointer that went down on the element `id` is pressed any more – at once when there is none (always
 * natively). Returns its cancel.
 */
export function whenNotPressed(id: Id, run: () => void): () => void {
  if (!pressedOn(id)) {
    run();
    return () => {};
  }
  const entry = { id, run };
  waiting.add(entry);
  return () => {
    waiting.delete(entry);
  };
}

/**
 * r14-gl4: runs `run` once no pointer is pressed anywhere – a task after the last release, when that release's pointerup, mouseup
 * and click have reached their views (a click that moves a title's caret to another place has run then); at once when none is
 * pressed (always natively). Watches the presses from the first call on. Returns its cancel.
 */
export function whenReleased(run: () => void): () => void {
  watchPressedPointers();
  return whenNotPressed(ANY, run);
}
