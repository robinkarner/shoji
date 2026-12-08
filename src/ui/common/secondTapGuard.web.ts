// Second-tap guard (r12s/p08, Robin N046): the details open WITH the first tap on a card or block, and the view glides under
// the pointer (in-flow panel, 260 ms). A second tap within DOUBLE_TAP_MS and DOUBLE_TAP_DIST is the second half of a double tap
// on the FIRST element (tapSequence) – whatever lies there by then: a neighbouring card's checkbox (measured: it toggled „Erledigt“
// with a toast), a chip in the details, free space. One capture-phase listener at the window – before Gesture Handler, RN-Web's
// responder system and every React handler – takes that pointerdown and everything of the same press (compat mouse events are
// prevented by the pointerdown's preventDefault; pointerup and click are swallowed) and starts the title edit of the first-tapped
// element on the release. Not on the phone (details as a route: the first tap opens the route, no double tap exists there).
// Native: no DOM – see secondTapGuard.ts; there the free-space tap (WeekRow) and the shield in the details (Inspector) catch it.
//
// Nachbesserung P08-B10 (Prüfung 1): the guard leaves alone what the first element handles itself – a press on the first card
// or block itself (its own tap registers the double tap, its pan drags from 4 px: „Tipp = Loslassen ohne Bewegung“, Plan §13
// D4, holds right after a click too) and on its own checkbox (it toggles done). While a press is taken, pointermove is watched:
// a release after more than TAP_SLOP_PX of travel is no tap and starts no title edit.
// P08-B16 (follow-up review): only the FIRST element is left alone (`secondTapTakes`, tapSequence.ts) – a neighbour's card is
// taken like free space: at 1440 the board glides with the click, and in the double-tap window a neighbour lies where the first
// card was; left alone, its pan won from 4 px (a quick „click, then drag“ moved the neighbour, a double click with 6–9 px of
// jitter selected it). P08-B10 rest: a taken press does not expire while it is held – only the trailing events after its
// release are bounded by TRAIL_MS (before: held longer than 700 ms, its pointerup and click reached the page without their
// pointerdown, and the calendar cleared the selection).
// r12s/p10 (Robin N024): the first tap opens the title edit already; the taken second tap keeps it running and marks the word the
// first tap hit (cardTap.editFirstTapped – the PC variant of the double click where the board glided away under the pointer).
// Because the pointerdown is prevented, no mousedown moves the focus: the card's field stays focused.
// r12c/p15a (Anf. 3): what the taken second tap does is the visible view's double action (secondTapAction.ts, registered by the
// shell): board and calendar edit the title as built, the pinboard brings its own (17b) – the guard no longer imports the board.
// r13-u4 (R13-U4-B2, U-E8 „Dreifachklick markiert den ganzen Titel“): the guard notes every second press (tapSequence
// noteSecondPress, whoever handles it) and takes the third press of a triple click the same way – wherever the board glided, except
// on the first element's own text field (there the browser's third click marks the whole title in the field itself) and its own
// checkbox; on the release the view's action marks the whole title (`presses` 3). A second press on the first element's own body
// while its title is open in it is watched, not taken: the element's tap is blocked then and its pan drags from 4 px – the
// release without travel runs the double action (the word), everything of the press passes.
// r13-g5 (R13-G5-B2): the own checkbox passes only when the pointer went there (secondTapTakes with the travel from the first
// tap) – with the panel on the right the card shrinks under a pointer that stands still, and its checkbox may come to lie there.

import { useEffect } from 'react';
import { Dimensions } from 'react-native';

import { inspectorPlacement } from '@/core/layout/breakpoints';
import { GESTURE } from '@/core/physics/springs';
import { TAP_SLOP_PX } from '@/ui/drag/useBoardDrag';

import { runSecondTapAction } from './secondTapAction';
import { noteSecondPress, peekSecondTap, secondTapTakes, takeSecondTap, takeThirdTap, thirdTapTakes, travelFromFirstTap } from './tapSequence';

/** After the release the press's trailing events (click) are swallowed for at most this long. */
const TRAIL_MS = 700;

interface GuardState {
  installed: boolean;
  /** Element whose second tap is in progress (undefined: nothing swallowed). */
  firstId: string | undefined;
  /** Release seen: the edit has started, only trailing events are swallowed until `until` (set at the release). */
  released: boolean;
  until: number;
  /** Where the taken press went down, and whether it travelled beyond the tap slop since (then it is no tap). */
  downX: number;
  downY: number;
  moved: boolean;
  /** The taken press is the second (double action) or the third (whole title) of the sequence. */
  presses: 2 | 3;
  /**
   * Watched, not taken (r13-u4): the second press on the first element's own body while its title is open in it – its tap is
   * blocked then, its pan still drags; nothing is swallowed, the release without travel runs the double action.
   */
  watched: boolean;
  /** How far a watched press may travel and still be a tap: the mouse drags the element from 4 px (GESTURE.mouseMinDistance). */
  slop: number;
}

/** One guard per page (also across Fast Refresh): the state hangs on the global object. */
function guardState(): GuardState {
  const g = globalThis as unknown as { __appSecondTapGuard?: GuardState };
  if (!g.__appSecondTapGuard) g.__appSecondTapGuard = { installed: false, firstId: undefined, released: false, until: 0, downX: 0, downY: 0, moved: false, presses: 2, watched: false, slop: TAP_SLOP_PX };
  return g.__appSecondTapGuard;
}

function pointOf(e: Event): { x: number; y: number } | null {
  if (e instanceof MouseEvent) return { x: e.clientX, y: e.clientY };
  if (typeof TouchEvent !== 'undefined' && e instanceof TouchEvent) {
    const t = e.touches[0] ?? e.changedTouches[0];
    return t ? { x: t.clientX, y: t.clientY } : null;
  }
  return null;
}

function swallow(e: Event): void {
  // touchstart is heard passively (r13-zh1, see install): there it only stops the event – the taken press's pointerdown is
  // prevented already, and its compat mouse events and click are swallowed here
  if (e.cancelable && e.type !== 'touchstart') e.preventDefault();
  e.stopImmediatePropagation();
}

/**
 * Whether the guard takes a press at `target` while `first` awaits its second tap (secondTapTakes): not on the first card or
 * block itself (its own tap and pan gestures decide), not on its own checkbox (it toggles done); yes on a neighbour's card or
 * checkbox, the details panel and free space.
 */
function guardTakesPress(target: EventTarget | null, first: string, travel: number): boolean {
  const el = target instanceof Element ? target : null;
  if (!el) return true;
  const checkbox = el.closest('[data-checkfor]');
  // r12c/p17b: a pinboard card counts as the element it is (its own tap registers the double tap)
  const item = el.closest('[data-itemid], [data-canvascard]');
  const id = item ? (item.getAttribute('data-itemid') ?? item.getAttribute('data-canvascard')) : null;
  return secondTapTakes(first, id, checkbox ? checkbox.getAttribute('data-checkfor') : null, travel);
}

/**
 * The second press of a double tap on the own body of `first` while its title is open in it (r13-u4, the field of the card or
 * block): its tap is blocked then (U-E8), so nothing would mark the word – the guard watches it. On the field the browser marks it.
 */
function ownTitleOpenBeside(target: EventTarget | null, first: string): boolean {
  const el = target instanceof Element ? target : null;
  const host = el?.closest('[data-itemid]');
  if (!el || !host || host.getAttribute('data-itemid') !== first) return false;
  const field = host.querySelector('textarea');
  return !!field && !field.contains(el);
}

/** Whether the guard takes the third press of `first`'s triple tap at `target` (thirdTapTakes): not on its own text field or checkbox. */
function guardTakesThirdPress(target: EventTarget | null, first: string): boolean {
  const el = target instanceof Element ? target : null;
  if (!el) return true;
  const checkbox = el.closest('[data-checkfor]');
  const field = el.closest('textarea, input, [contenteditable="true"]');
  const host = field?.closest('[data-itemid], [data-canvascard]');
  const ownField = !!host && (host.getAttribute('data-itemid') ?? host.getAttribute('data-canvascard')) === first;
  return thirdTapTakes(first, checkbox ? checkbox.getAttribute('data-checkfor') : null, ownField);
}

function install(): void {
  const state = guardState();
  if (state.installed || typeof window === 'undefined') return;
  state.installed = true;
  const onDown = (e: Event) => {
    const now = performance.now();
    if (state.firstId) {
      if (state.watched) {
        // a watched press is the element's own: its events pass; a new pointerdown means its release was never seen
        if (e.type !== 'pointerdown') return;
        state.firstId = undefined;
      } else if (!state.released) {
        // the taken press is still down: its own touchstart and mousedown belong to it; a NEW pointerdown means its release was
        // never seen (cancelled, lost outside the page) – forget it and look at this press afresh
        if (e.type !== 'pointerdown') {
          swallow(e);
          return;
        }
        state.firstId = undefined;
      } else if (now <= state.until) {
        swallow(e);
        return;
      } else state.firstId = undefined;
    }
    if (e.type !== 'pointerdown') return;
    const win = Dimensions.get('window');
    if (inspectorPlacement(win.width, win.height) === 'route') return;
    const p = pointOf(e);
    if (!p) return;
    // when the press happened, not when it is handled (r12s/p10): the first tap's commit – details, the board's relayout – can keep
    // the main thread busy for a while, and the second press waits in the queue meanwhile (measured with two test workers: the
    // double click came out as two single clicks)
    const at = Date.now() - Math.max(0, performance.now() - e.timeStamp);
    // the third press of a triple tap first (R13-U4-B2): a second press the element left unregistered (its tap is blocked while
    // its title is open) keeps the first tap pending, which would take this press for a second one
    const third = takeThirdTap(p.x, p.y, at);
    let first: string | undefined;
    let watch = false;
    if (third !== undefined) {
      if (!guardTakesThirdPress(e.target, third)) return;
      first = third;
      state.presses = 3;
    } else {
      first = peekSecondTap(p.x, p.y, at);
      if (!first) return;
      const travel = travelFromFirstTap(p.x, p.y);
      noteSecondPress(first, p.x, p.y, at);
      if (!guardTakesPress(e.target, first, travel)) {
        if (!ownTitleOpenBeside(e.target, first)) return;
        watch = true;
      }
      takeSecondTap(p.x, p.y, at);
      state.presses = 2;
    }
    state.watched = watch;
    state.slop = watch && (e as PointerEvent).pointerType === 'mouse' ? GESTURE.mouseMinDistance : TAP_SLOP_PX;
    state.firstId = first;
    state.released = false;
    state.moved = false;
    state.downX = p.x;
    state.downY = p.y;
    // no expiry while the press is held (P08-B10 rest): `until` is set at the release
    state.until = Number.POSITIVE_INFINITY;
    if (!watch) swallow(e);
  };
  const onMove = (e: Event) => {
    if (!state.firstId || state.released || state.moved) return;
    const p = pointOf(e);
    if (p && Math.hypot(p.x - state.downX, p.y - state.downY) >= state.slop) state.moved = true;
  };
  const onUp = (e: Event) => {
    const now = performance.now();
    if (!state.firstId) return;
    if (state.watched) {
      // the element's own press: nothing swallowed; its release without travel marks the word the first tap hit
      if (e.type !== 'pointerup' && e.type !== 'touchend') return;
      const id = state.firstId;
      state.firstId = undefined;
      state.watched = false;
      if (!state.moved) runSecondTapAction(id, { x: state.downX, y: state.downY });
      return;
    }
    // only the trailing events after the release expire; the release of a held press always belongs to it
    if (state.released && now > state.until) {
      state.firstId = undefined;
      return;
    }
    swallow(e);
    if (!state.released && (e.type === 'pointerup' || e.type === 'touchend')) {
      state.released = true;
      state.until = now + TRAIL_MS;
      // a release after travel is no tap (D4): the press is swallowed, but it edits nothing
      if (!state.moved) {
        if (state.presses === 3) runSecondTapAction(state.firstId, { x: state.downX, y: state.downY }, 3);
        else runSecondTapAction(state.firstId, { x: state.downX, y: state.downY });
      }
      // the trailing events of this press (touchend after pointerup, mouseup, click) arrive in the same task; the next task
      // belongs to the next press – a touch tap cancelled at touchend gets no click at all, so the trail must not wait for one
      setTimeout(() => {
        if (state.released) state.firstId = undefined;
      }, 0);
    }
    if (e.type === 'click') state.firstId = undefined;
  };
  // a cancelled press (the browser took over, e.g. a touch scroll) gets no release and no click: nothing to edit
  const onCancel = () => {
    if (state.firstId && !state.released) state.firstId = undefined;
  };
  for (const type of ['pointerdown', 'mousedown']) window.addEventListener(type, onDown, { capture: true, passive: false });
  // r13-zh1 (ZH1-E1): touchstart passively – a blocking touchstart listener on the window made every touch of the page wait for the
  // JS thread before the browser could scroll. A taken press is decided at its pointerdown (prevented: no compat mousedown/up);
  // its touchstart is only kept from the app (stopImmediatePropagation works in a passive listener too). A taken touch that then
  // moves may scroll the page: that cancels the press (pointercancel), which is no tap anyway (D4)
  window.addEventListener('touchstart', onDown, { capture: true, passive: true });
  window.addEventListener('pointermove', onMove, { capture: true, passive: true });
  window.addEventListener('pointercancel', onCancel, { capture: true, passive: true });
  for (const type of ['pointerup', 'mouseup', 'touchend', 'click']) window.addEventListener(type, onUp, { capture: true, passive: false });
}

/** Call once at the app root (src/app/_layout.tsx). The guard stays for the lifetime of the page. */
export function useSecondTapGuard(): void {
  useEffect(() => {
    install();
  }, []);
}
