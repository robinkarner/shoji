// Weiche Breitenwechsel im Web (Design-Runde 8): Seitenleisten, Lanes, Spaltenköpfe und Tagesspalten gleiten per CSS-Übergang
// in ihre neue Lage, statt zu springen. React rendert dabei genau einmal (Zielmaß); den Zwischenstand rechnet der Browser.
// Nativ ohne Wirkung (dort gibt es keine CSS-Übergänge; die Kasterl federn über Reanimated). Bei „Bewegung reduzieren“ aus.

import { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { GLIDE_CURVE } from '@/core/layout/boardScroll';

/**
 * Dauer und Kurve: sanft auslaufend. 260 ms (r12s/p08, N037): die obere Kante von Konzept §2 (180–260 ms),
 * eine Dauer für die Details-Hülle und alles, was mitgleitet (Lanes, Köpfe, Zellen, Tagesspalten, Bänder); vorher 240 ms.
 */
const DURATION_MS = 260;
const EASING = `cubic-bezier(${GLIDE_CURVE.join(', ')})`;

function reducedMotion(): boolean {
  const w = globalThis as unknown as { matchMedia?: (q: string) => { matches: boolean } };
  return !!w.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

const enabled = Platform.OS === 'web' && !reducedMotion();

/**
 * Stil-Zusatz für einen weichen Übergang der genannten CSS-Eigenschaften (z. B. 'width' oder 'left, width'). `durationMs`: a
 * shorter step than the glide, e.g. the cross-fade of the „+ Element“ field into its delete zone (r12s/p05, ≤ 160 ms).
 */
export function webTransition(properties: string, durationMs: number = DURATION_MS): object {
  if (!enabled) return {};
  return { transitionProperty: properties, transitionDuration: `${durationMs}ms`, transitionTimingFunction: EASING };
}

/**
 * r14-kr3 (E60): with „Bewegung reduzieren“ the transition of a fade alone (opacity; a fade moves nothing), else null – the caller
 * takes its step (webTransition). Native: null.
 */
export function pageFade(durationMs: number): object | null {
  if (Platform.OS !== 'web' || enabled) return null;
  return { transitionProperty: 'opacity', transitionDuration: `${durationMs}ms`, transitionTimingFunction: EASING };
}

/** Wie lange ein Übergang läuft – danach stimmen gemessene Lagen wieder (z. B. für die Hit-Test-Geometrie). */
export const WEB_TRANSITION_MS = enabled ? DURATION_MS : 0;

/**
 * Zielwert eines Übergangs, übernommen erst einen gezeichneten Frame nach dem Commit, der ihn ändert (Runde 11e). Der Übergang
 * beginnt beim Stilwechsel; rechnet die Seite danach bis zum nächsten Bild weiter (Inhalt montieren, Folge-Render nach Esc), fehlt
 * dem ersten Bild der Anfang des Gleitens – gemessen am Board bei CPU ×4: erster Schritt 31–91 % des Wegs. Der eigene, kleine
 * Commit nur für den Zielwert lässt das Gleiten mit einem Frame-Schritt beginnen; die schwere Arbeit liegt davor und ist
 * gezeichnet. Kostet einen Frame Verzug und ein Rendern je Zielwechsel, keines je Frame. Nativ und bei „Bewegung reduzieren“ sofort.
 */
export function useValueAfterPaint<T>(value: T, transition = false): T {
  const [shown, setShown] = useState(value);
  // the value last handed to setShown – it may still be pending (a transition the page has not committed yet)
  const asked = useRef(value);
  useEffect(() => {
    if (!enabled) return;
    if (Object.is(shown, value)) {
      // back to the shown value while the value asked for in between is still pending (open, then Esc before the board's
      // relayout committed): queue the shown value after it – otherwise that update commits later and the hull glides open after
      // the close and shut again (R13-H2-N1). Nothing changes on screen: the pending render ends where it started.
      if (!Object.is(asked.current, value)) {
        asked.current = value;
        setShown(value);
      }
      return;
    }
    // rAF nach dem Commit: läuft im nächsten Frame vor dessen Bild; das Rendern danach liegt nach dem Zeichnen (React legt den
    // Commit als Task hinter das Bild dieses Frames – der Übergang beginnt also mit dem übernächsten Bild). Geprüft und verworfen
    // (r12s/p08): flushSync im rAF committet noch vor dem Bild und spart einen Frame (Leiste ab ≈ 33 statt 50 ms), macht aber den
    // Frame so lang wie den Commit der Ansicht – am Board billig (aufgeschobenes Relayout, erster Schritt 6 %), im Kalender nicht
    // (≈ 35 ms bei ×1: erster Schritt 30 % statt 6 %; ×4: 100 %). Der kleine Commit muss klein bleiben.
    // `transition` (r13-g5, R13-G5-B1): the new value as a transition – a view that lays out for it in a deferred render renders it
    // together with the hull in one interruptible render and one commit, without an urgent pass before. r14-gl1 (G-E8): the board's
    // hull no longer takes it (it waited for the board's relayout); no caller left, kept with its test (webTransition.test.tsx)
    const id = requestAnimationFrame(() => {
      asked.current = value;
      if (transition) startTransition(() => setShown(value));
      else setShown(value);
    });
    return () => cancelAnimationFrame(id);
  }, [value, shown, transition]);
  return enabled ? shown : value;
}

/**
 * r14-gl1 (Auftrag runde14-1.1-grundlagen G-E8, Weg b; N367): `value` one glide (DURATION_MS) after it last
 * changed, as a transition – a view lays out for its panel's new width only once the panel has glided there: first the panel
 * glides, then the view orders itself (in its own glide). Measured at the iPad profile with CPU ×4 (Nachweis r14-gl1): fewer
 * dropped frames than laying out while the panel glides (Weg a), the panel starts as early. A change back before the glide ended
 * keeps the old value (nothing to lay out). Native and reduced motion: at once (no glide).
 */
export function useValueAfterGlide<T>(value: T): T {
  const [shown, setShown] = useState(value);
  // r14-gl7 Nachbesserung (R14-GL7-B2): handed over and not committed yet – whenGlideValuesCommitted waits for it
  const handed = useRef(false);
  useEffect(() => {
    if (!enabled || Object.is(shown, value)) return;
    const t = setTimeout(() => {
      if (!handed.current) {
        handed.current = true;
        glideValuesPending++;
      }
      startTransition(() => setShown(value));
    }, DURATION_MS);
    return () => clearTimeout(t);
  }, [value, shown]);
  useLayoutEffect(() => {
    if (handed.current && Object.is(shown, value)) {
      handed.current = false;
      glideValueCommitted();
    }
  }, [shown, value]);
  useEffect(
    () => () => {
      if (handed.current) {
        handed.current = false;
        glideValueCommitted();
      }
    },
    [],
  );
  return enabled ? shown : value;
}

/**
 * Gebrauchsprobe 1.1-WN (GP1, GP2; N370, N367, N046):
 * `value` handed on at once as a transition – a view lays out for its panel's new width while the panel starts to glide, not one
 * glide later. Überholt: useValueAfterGlide at the board (G-E8 Weg b: the panel glided, stood, then the columns followed – two
 * movements, on the left the board ran 96 px right and 64 px back). The columns' glides end with the panel's
 * (glidesFromWhereDrawn `panel`); a new width while the panel stays open (stage, edge) waits for this commit (index.tsx). Pending until
 * committed, like useValueAfterGlide (whenGlideValuesCommitted). Native and reduced motion: at once.
 */
export function useValueAsTransition<T>(value: T): T {
  const [shown, setShown] = useState(value);
  const handed = useRef(false);
  // the value last handed to setShown – a transition may still be pending with it
  const asked = useRef(value);
  useEffect(() => {
    if (!enabled) return;
    if (Object.is(shown, value)) {
      // back to the shown value while another one is still pending (opened, closed before the board's layout committed): the
      // shown value after it, so the pending layout is superseded in the same transition instead of committed and undone
      if (!Object.is(asked.current, value)) {
        asked.current = value;
        startTransition(() => setShown(value));
      }
      return;
    }
    if (!handed.current) {
      handed.current = true;
      glideValuesPending++;
    }
    asked.current = value;
    startTransition(() => setShown(value));
  }, [value, shown]);
  useLayoutEffect(() => {
    if (handed.current && Object.is(shown, value)) {
      handed.current = false;
      glideValueCommitted();
    }
  }, [shown, value]);
  useEffect(
    () => () => {
      if (handed.current) {
        handed.current = false;
        glideValueCommitted();
      }
    },
    [],
  );
  return enabled ? shown : value;
}

// r14-gl7 Nachbesserung (R14-GL7-B2): the values useValueAfterGlide handed over as a transition and not committed yet. The details'
// heavy content settles one glide after the opening as well (Inspector useSettledAfterGlide, 40 ms after the board's width): as a
// transition of its own it fell into the board's render still running at CPU ×4 – both committed in one long frame (iPad hoch: the
// longest frame of the opening 88.6 → 105.6 ms). It waits for this commit now and renders in a task of its own.
let glideValuesPending = 0;
const glideValuesIdle = new Set<() => void>();

function glideValueCommitted(): void {
  glideValuesPending = Math.max(0, glideValuesPending - 1);
  if (glideValuesPending > 0) return;
  const waiting = [...glideValuesIdle];
  glideValuesIdle.clear();
  for (const fn of waiting) fn();
}

/**
 * Run `fn` once no value after a glide (useValueAfterGlide) waits for its commit any more: at once when none does, else in a task
 * after that commit (a frame of its own) – at the latest one glide later. Returns the cancel.
 */
export function whenGlideValuesCommitted(fn: () => void): () => void {
  if (glideValuesPending === 0) {
    fn();
    return () => undefined;
  }
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    glideValuesIdle.delete(afterCommit);
    clearTimeout(timer);
    fn();
  };
  // the commit's layout effect calls this: the content follows in the next task, not inside that commit
  const afterCommit = () => {
    clearTimeout(timer);
    timer = setTimeout(run, 0);
  };
  let timer = setTimeout(run, DURATION_MS);
  glideValuesIdle.add(afterCommit);
  return () => {
    done = true;
    glideValuesIdle.delete(afterCommit);
    clearTimeout(timer);
  };
}

/** What glidesFromWhereDrawn reads and sets of a running animation (a CSSTransition names its property, its effect its target). */
interface Glide {
  transitionProperty?: unknown;
  effect: { target?: { closest?(selector: string): unknown } | null } | null;
  playState: string;
  currentTime: number | null;
  startTime: number | null;
  playbackRate: number;
  pause(): void;
  play(): void;
}

/**
 * r14-gl1 Nachbesserung (R14-GL1-B3; G-E8 Weg b, N024): web – call right after a commit that
 * moved elements inside `root` by CSS glides of `left`/`width` (the board laid out for a new width). Such a glide is timed from the
 * frame that draws the commit; that frame is long (the new layout: ≈ 0.1 s at 1180 px, ≈ 0.3 s at the iPad ×4), so its next frame
 * showed the glide half done or done – the columns jumped. This holds those glides at their start through that frame (where the
 * columns are drawn) and starts them in the next. Glides inside `skip` (the cards) are left alone. Returns the cancel (a newer
 * commit, unmount): what is held then starts at once.
 */
export function glidesFromWhereDrawn(root: { getAnimations?: (o?: { subtree?: boolean }) => readonly unknown[] } | null, skip: string, panel?: PanelGlide): () => void {
  if (!enabled || !root || typeof root.getAnimations !== 'function' || typeof requestAnimationFrame !== 'function') return () => undefined;
  let held: Glide[] = [];
  // 1.1-WN-GP1: a movement of the same change (the reveal's scroll, Board glideBoard) waits for the start frame (heldGlideStart)
  heldWaiting++;
  let waiting = true;
  const started = (t?: number, ms: number = DURATION_MS): void => {
    if (!waiting) return;
    waiting = false;
    heldWaiting--;
    if (t !== undefined) {
      heldStartedAt = t;
      heldDurationMs = ms;
    }
    if (heldWaiting > 0) return;
    // what waited for this start (the board's publish of the new layout): in this frame, after the glides; cancelled glides hand
    // it to the next frame
    const waiters = heldStartWaiters.splice(0);
    for (const w of waiters) {
      if (t !== undefined) w(t);
      else requestAnimationFrame((now) => w(now));
    }
  };
  // the panel's glides: one that runs already (the opening's, started at the tap) – the view's glides end with it; one not started
  // yet (its new width in this very frame, index.tsx) is held with the view's and starts with them
  const hull = panel?.hull ?? null;
  let raf = requestAnimationFrame(() => {
    held = (root.getAnimations!({ subtree: true }) as Glide[]).filter((a) => (a.transitionProperty === 'left' || a.transitionProperty === 'width') && !a.effect?.target?.closest?.(skip));
    const hullGlides = hull && typeof hull.getAnimations === 'function' ? (hull.getAnimations() as Glide[]).filter((a) => a.transitionProperty === 'width' && a.playState === 'running') : [];
    const fresh = hullGlides.filter(notStarted);
    if (panel?.together) held.push(...fresh);
    for (const a of held) {
      a.pause();
      a.currentTime = 0;
    }
    raf = requestAnimationFrame((t) => {
      raf = 0;
      // 1.1-WN-GP2: the panel already glides (it started at the tap, G-E10) – the view's glides end with it, never faster than
      // CATCH_UP_MIN_MS; a panel that stands already leaves them their whole glide
      const running = hullGlides.filter((a) => !fresh.includes(a) && a.playState === 'running');
      const left = running.length > 0 ? Math.max(...running.map(remainingOf)) : 0;
      const rate = left > 0 ? DURATION_MS / Math.max(CATCH_UP_MIN_MS, Math.min(DURATION_MS, left)) : 1;
      // a start time puts a paused glide back to playing, at its start in this frame
      for (const a of held) {
        if (a.playState !== 'paused') continue;
        if (rate !== 1 && !hullGlides.includes(a)) a.playbackRate = rate;
        a.startTime = t;
      }
      held = [];
      started(t, DURATION_MS / rate);
    });
  });
  return () => {
    if (raf) cancelAnimationFrame(raf);
    for (const a of held) if (a.playState === 'paused') a.play();
    held = [];
    started();
  };
}

/** 1.1-WN-GP1: glidesFromWhereDrawn calls waiting for their start frame, and the frame time the last ones started in. */
let heldWaiting = 0;
let heldStartedAt = -Infinity;
/** How long the view's glides of the last held start take (shorter when they end with a panel already gliding). */
let heldDurationMs = DURATION_MS;

/** 1.1-WN-GP1: the duration of the view's glides that started last (the board's cards and scroll take it, Board). */
export function heldGlideDuration(): number {
  return heldDurationMs;
}
/** A movement that asks within this many ms of the held glides' start belongs to them (two frames). */
const HELD_START_WINDOW_MS = 40;

/**
 * 1.1-WN-GP1 (N370: the board ran one way, then back): the start time for a movement of the same change as the view's held
 * glides – the reveal's scroll after a new board width (Board glideBoard) – so it runs in their frames, curve and time: null while
 * they still wait for their start frame (hold the movement there), their start and duration if they started within
 * HELD_START_WINDOW_MS, else `now` and the whole glide.
 */
export function heldGlideStart(now: number): { at: number; ms: number; held: boolean } | null {
  if (heldWaiting > 0) return null;
  return now - heldStartedAt <= HELD_START_WINDOW_MS ? { at: heldStartedAt, ms: heldDurationMs, held: true } : { at: now, ms: WEB_TRANSITION_MS, held: false };
}

/** Callbacks waiting for the held glides' start frame (whenHeldGlidesStart). */
const heldStartWaiters: ((t: number) => void)[] = [];

/**
 * 1.1-WN-GP1: runs `fn` with the glides' start time in the frame the view's held glides start in (glidesFromWhereDrawn) – right
 * after they start. Returns undefined when nothing is held (the caller takes its own frame), else a cancel.
 */
export function whenHeldGlidesStart(fn: (t: number) => void): (() => void) | undefined {
  if (heldWaiting === 0) return undefined;
  heldStartWaiters.push(fn);
  return () => {
    const i = heldStartWaiters.indexOf(fn);
    if (i >= 0) heldStartWaiters.splice(i, 1);
  };
}

/** 1.1-WN-GP2: the shortest the view's glides take to catch up with a panel already gliding (a calm end, not a jump). */
const CATCH_UP_MIN_MS = 120;

/**
 * 1.1-WN-GP1/GP2: the panel's hull beside the view (`[data-side="details"]`) for glidesFromWhereDrawn – `together`: its new width came
 * in this very commit (a new stage while open: index.tsx held it for the view's layout), its glide starts with the view's; else the
 * view's glides end with the panel's running one (the opening and the closing, where the panel starts at once, G-E10).
 */
export interface PanelGlide {
  hull: { getAnimations?: () => readonly unknown[] } | null;
  together: boolean;
}

/** A glide created by the last style change and not yet started (no start time, pending). */
function notStarted(a: Glide): boolean {
  return a.startTime === null || (a as unknown as { pending?: boolean }).pending === true;
}

/** The ms a running glide still takes (its effect's end less its local time, at its playback rate). */
function remainingOf(a: Glide): number {
  const timing = (a as unknown as { effect?: { getComputedTiming?: () => { endTime?: number | string; localTime?: number | null } } }).effect?.getComputedTiming?.();
  const end = typeof timing?.endTime === 'number' ? timing.endTime : DURATION_MS;
  const local = typeof timing?.localTime === 'number' ? timing.localTime : (a.currentTime ?? 0);
  const rate = a.playbackRate > 0 ? a.playbackRate : 1;
  return Math.max(0, (end - local) / rate);
}

/**
 * true while `active`, and for the duration of a glide (WEB_TRANSITION_MS + 60) after it turned false: content of a hull that
 * glides shut stays mounted until the hull is closed (r12s/p08: the tray sidebar of the calendar; the details hull keeps its last
 * item the same way in useSidePanel). Native and reduced motion: 60 ms, invisible. r14-ka2: `ms` for a glide of another length
 * (the calendar's drawer moves by a spring on every platform).
 */
export function useLingerWhileGliding(active: boolean, ms: number = WEB_TRANSITION_MS + 60): boolean {
  const [lingering, setLingering] = useState(active);
  // active again: adjusted during the render (no second commit – the commit that opens the hull is the one before the glide
  // and must stay short); the glide shut ends the lingering after its duration
  if (active && !lingering) setLingering(true);
  useEffect(() => {
    if (active) return;
    const t = setTimeout(() => setLingering(false), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
  return active || lingering;
}

/**
 * r14-sl1 (Paket SL1 requirement 6): the width a gliding hull's content lays out for – a new wider width at once (the hull reveals
 * it while it grows), a narrower one only once the hull has glided there (until then the wider content is clipped; nothing relays
 * per frame). The element panel's stages and the calendar's tray. Native and reduced motion: at once.
 */
export function useWiderWhileGliding(width: number): number {
  const [held, setHeld] = useState(width);
  useEffect(() => {
    if (width === held) return;
    if (width > held || !enabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the wider width is shown already (returned below); remember it
      setHeld(width);
      return;
    }
    const t = setTimeout(() => setHeld(width), DURATION_MS + 60);
    return () => clearTimeout(t);
  }, [width, held]);
  return enabled ? Math.max(width, held) : width;
}

/**
 * false in the first painted frame after the mount, true from the next one on (web only; native and reduced motion: true at
 * once). For an entrance transition of a freshly mounted screen (r12s/p08, the details route): the first frame paints the start
 * state, the transition then runs from a commit of its own – the same reason as useValueAfterPaint. `alsoReduced` (r14-kr3): with
 * „Bewegung reduzieren“ too – for an entrance that then only fades (pageFade).
 */
export function useEnteredAfterPaint(alsoReduced = false): boolean {
  const [entered, setEntered] = useState(!enabled && !(alsoReduced && Platform.OS === 'web'));
  useEffect(() => {
    if (entered) return;
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [entered]);
  return entered;
}
