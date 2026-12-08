// Gentle snap after the mouse wheel, web (r13-g14, Robin V395 N088, V418 N097; Auftrag runde13-gestaltung Paket G14, G14-E1 to
// E7; the target rule in src/core/layout/wheelSnap.ts, natively nothing: wheelSnap.ts).
//
// A run starts with a wheel event on the board's scroll node that counts (vertical, no Ctrl/Shift/Alt/Meta, no button held:
// wheelCounts) while nothing is dragged. It ends WHEEL_SNAP_IDLE_MS after its last wheel or scroll event (the browser glides after
// a notch, a touchpad's swing sends further wheel events), or at `scrollend` where the browser reports it – but only once
// WHEEL_SNAP_SCROLLEND_QUIET_MS have passed since the run's last wheel (R13-G14-B1: a browser that scrolls a notch at once reports
// it after every notch). Then, if the device's choice allows it (Einstellungen › Board, wheelSnapPref.ts), the board glides to
// the target of wheelSnapTarget – its own short glide in requestAnimationFrame on the node's scrollTop with the board's GLIDE_CURVE
// (scrollBackAt), 120 ms + 1 ms per px, at most 200 ms – or stays. Every input wins at once: a wheel, a pointer press, a key, a
// finger, a new layout (cancel, called by Board on every publish) or a drag stop the run and the glide where they are. Keyboard,
// scroll bar, finger and the app's own scrolls never start a run (no wheel). Nothing here renders: refs and the DOM only.
//
// Test state (G14-E7, L-42): only while the switch `__APP_WHEEL_SNAP__` is set (src/dev/wheelSnapSwitch.ts), the global
// `__appWheelSnap` tells the specs and the measuring tools what was decided – they wait for it instead of a time.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { scrollBackAt } from '@/core/layout/boardScroll';
import { scrollEndEndsRun, WHEEL_SNAP_IDLE_MS, wheelCounts, wheelRunStart, wheelSnapGlideMs, wheelSnapTarget } from '@/core/layout/wheelSnap';
import { wheelSnapSwitch } from '@/dev/wheelSnapSwitch';

export interface WheelSnapHost {
  /** The board's scroll node. */
  node: () => HTMLElement | null;
  /** Resting tops of the rows of the shown layout (content px = the offset that shows the row flush under the heads), or null. */
  rowTops: () => readonly number[] | null;
  /** Height of the column heads inside the scroll node (the rows' view is the node's client height minus it). */
  insetTop: number;
  /** false while a card or a column is dragged: no run starts, a glide stops. */
  idle: () => boolean;
  /** The device's choice (Einstellungen › Board): false = a run ends without a glide. Read when a run ends. */
  allowed: () => boolean;
  /** The glide is about to start towards `target` (Board: expectedY – an offset the board sets itself). */
  onGlide?: (target: number) => void;
}

export interface WheelSnapControl {
  /** Stops a run and a glide where they are (a new layout, a drag). */
  cancel: (reason: string) => void;
}

/** What the specs read (only while the switch is set). */
export interface WheelSnapState {
  phase: 'idle' | 'run' | 'glide';
  /** Counting wheel events seen (in runs), runs started, decisions taken, glides started, glides landed, runs or glides stopped by an input. */
  wheels: number;
  runs: number;
  decided: number;
  glides: number;
  landed: number;
  aborted: number;
  /** The value of `wheels` when the last decision was taken (a spec waits for the decision after its last notch). */
  decidedAt: number;
  /** The last decision was taken with the snap switched off in the settings (target null). */
  off: boolean;
  /** The last decision: where the run began and came to rest, the target (null = stays), and why it ended. */
  start: number | null;
  rest: number | null;
  target: number | null;
  endedBy: string | null;
  /** The input that stopped the last run or glide. */
  abortedBy: string | null;
  /** Duration of the last glide (ms, planned). */
  glideMs: number | null;
}

const STATE_GLOBAL = '__appWheelSnap';
/** An offset this far from the one the glide set last: something else moved the board – the glide gives way. */
const FOREIGN_MOVE_PX = 2;

/** A run of wheel events: where it began, its last wheel or scroll event, its last wheel, the idle timer, whether it has scrolled. */
type Run = { start: number; lastAt: number; wheelAt: number; timer: ReturnType<typeof setTimeout> | null; scrolled: boolean };
type Glide = { from: number; to: number; t0: number; ms: number; last: number; raf: number };

export function useWheelSnap(enabled: boolean, host: WheelSnapHost): WheelSnapControl {
  // the latest host: its getters read refs and SharedValues of the board at the moment of the event
  const latest = useRef(host);
  useLayoutEffect(() => {
    latest.current = host;
  });
  const cancelNow = useRef<(reason: string) => void>(() => {});
  const [control] = useState<WheelSnapControl>(() => ({ cancel: (reason) => cancelNow.current(reason) }));
  useEffect(() => {
    const sw = wheelSnapSwitch();
    if (!enabled || !sw.on) return;
    const node = latest.current.node();
    if (!node) return;
    const g = globalThis as unknown as Record<string, unknown>;
    const state: WheelSnapState | null = sw.set ? { phase: 'idle', wheels: 0, runs: 0, decided: 0, glides: 0, landed: 0, aborted: 0, decidedAt: 0, off: false, start: null, rest: null, target: null, endedBy: null, abortedBy: null, glideMs: null } : null;
    if (state) g[STATE_GLOBAL] = state;
    let run: Run | null = null;
    let glide: Glide | null = null;
    // the offset at the node's last scroll event or the glide's last write: where a busy page let the browser scroll the first
    // notch before the passive listener ran, the run began there (wheelRunStart, Nacharbeit Los 1.0.2-C)
    let seen: number = node.scrollTop;

    const stopGlide = (): boolean => {
      if (!glide) return false;
      cancelAnimationFrame(glide.raf);
      glide = null;
      return true;
    };
    const stopRun = (): boolean => {
      if (!run) return false;
      if (run.timer) clearTimeout(run.timer);
      run = null;
      return true;
    };
    /** An input or a layout: run and glide stop where they are. */
    const abort = (reason: string) => {
      const hadRun = stopRun();
      const hadGlide = stopGlide();
      if ((hadRun || hadGlide) && state) {
        state.aborted++;
        state.abortedBy = reason;
        state.phase = 'idle';
      }
    };

    const step = (now: number) => {
      const gl = glide;
      if (!gl) return;
      if (!latest.current.idle()) return abort('drag');
      // something else moved the board meanwhile (the app's own scroll): it wins
      if (Math.abs(node.scrollTop - gl.last) > FOREIGN_MOVE_PX) return abort('scroll');
      const y = scrollBackAt(gl.from, gl.to, now - gl.t0, gl.ms);
      node.scrollTop = y;
      gl.last = y;
      seen = node.scrollTop;
      if (now - gl.t0 >= gl.ms) {
        glide = null;
        if (state) {
          state.landed++;
          state.phase = 'idle';
        }
        return;
      }
      gl.raf = requestAnimationFrame(step);
    };

    const decide = (endedBy: string) => {
      const r = run;
      if (!r) return;
      stopRun();
      const h = latest.current;
      const rest = node.scrollTop;
      seen = rest;
      const tops = h.rowTops();
      const allowed = h.allowed();
      const target = allowed && tops && h.idle() ? wheelSnapTarget({ start: r.start, rest, rowTops: tops, maxScroll: node.scrollHeight - node.clientHeight, viewportH: Math.max(0, node.clientHeight - h.insetTop) }) : null;
      if (state) {
        state.decided++;
        state.decidedAt = state.wheels;
        state.off = !allowed;
        state.start = r.start;
        state.rest = rest;
        state.target = target;
        state.endedBy = endedBy;
        state.glideMs = null;
        state.phase = target === null ? 'idle' : 'glide';
      }
      if (target === null) return;
      const ms = wheelSnapGlideMs(target - rest);
      h.onGlide?.(target);
      glide = { from: rest, to: target, t0: performance.now(), ms, last: rest, raf: 0 };
      glide.raf = requestAnimationFrame(step);
      if (state) {
        state.glides++;
        state.glideMs = ms;
      }
    };

    const check = () => {
      const r = run;
      if (!r) return;
      r.timer = null;
      const quiet = performance.now() - r.lastAt;
      if (quiet >= WHEEL_SNAP_IDLE_MS - 1) decide('ruhe');
      else r.timer = setTimeout(check, WHEEL_SNAP_IDLE_MS - quiet);
    };
    const touchRun = () => {
      const r = run;
      if (!r) return;
      r.lastAt = performance.now();
      if (!r.timer) r.timer = setTimeout(check, WHEEL_SNAP_IDLE_MS);
    };

    const onWheel = (e: WheelEvent) => {
      // any wheel stops a glide: the hand wins
      if (stopGlide() && state) {
        state.aborted++;
        state.abortedBy = 'wheel';
      }
      if (!wheelCounts(e) || !latest.current.idle()) {
        // zoom, sideways, a button held or a drag: no snap for this run
        if (stopRun() && state) {
          state.aborted++;
          state.abortedBy = 'wheel-other';
        }
        if (state) state.phase = 'idle';
        return;
      }
      const now = performance.now();
      if (!run) {
        // usually fired before the browser scrolls; on a busy page the browser may have scrolled this notch already (wheelRunStart)
        const start = wheelRunStart(node.scrollTop, seen, e.deltaMode === 0 ? e.deltaY : null);
        run = { start, lastAt: now, wheelAt: now, timer: null, scrolled: false };
        if (state) state.runs++;
      }
      run.wheelAt = now;
      if (state) {
        state.wheels++;
        state.phase = 'run';
      }
      touchRun();
    };
    const onScroll = () => {
      // a scroll event comes after the wheel events of its frame: until the next one, the offset before a notch not seen yet
      seen = node.scrollTop;
      const r = run;
      if (!r) return;
      if (Math.abs(node.scrollTop - r.start) >= 0.5) r.scrolled = true;
      touchRun();
    };
    // `scrollend` decides early only for a scroll this run made, only once WHEEL_SNAP_SCROLLEND_QUIET_MS have passed since the run's
    // last wheel (R13-G14-B1: where the browser scrolls a notch at once, a `scrollend` follows every notch – taken, one run fell
    // apart into a run per notch, with glides between the notches against the hand; the idle timer decides there), and only when
    // no scroll event follows within two frames: the end of an earlier scroll (a glide this wheel just stopped, an offset the app
    // set) can arrive while the wheel moves the board – taken at once, it ended the run at its start (measured: rest = start)
    const onScrollEnd = () => {
      const r = run;
      if (!r || !r.scrolled) return;
      const at = performance.now();
      if (!scrollEndEndsRun(at - r.wheelAt)) return;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (run === r && r.lastAt <= at) decide('scrollend');
        }),
      );
    };
    const onPointer = () => abort('pointer');
    const onKey = () => abort('key');
    const onTouch = () => abort('touch');

    node.addEventListener('wheel', onWheel, { passive: true });
    node.addEventListener('scroll', onScroll, { passive: true });
    node.addEventListener('scrollend', onScrollEnd, { passive: true });
    // a press, a key or a finger anywhere (the corner's buttons, the keyboard's shortcuts lie outside the node)
    window.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
    window.addEventListener('keydown', onKey, { capture: true, passive: true });
    window.addEventListener('touchstart', onTouch, { capture: true, passive: true });
    cancelNow.current = abort;
    return () => {
      cancelNow.current = () => {};
      stopRun();
      stopGlide();
      node.removeEventListener('wheel', onWheel);
      node.removeEventListener('scroll', onScroll);
      node.removeEventListener('scrollend', onScrollEnd);
      window.removeEventListener('pointerdown', onPointer, { capture: true });
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener('touchstart', onTouch, { capture: true });
      if (state && g[STATE_GLOBAL] === state) delete g[STATE_GLOBAL];
    };
  }, [enabled]);
  return control;
}
