// Weiche Breitenwechsel im Web (Design-Runde 8): Seitenleisten, Lanes, Spaltenköpfe und Tagesspalten gleiten per CSS-Übergang
// in ihre neue Lage, statt zu springen. React rendert dabei genau einmal (Zielmaß); den Zwischenstand rechnet der Browser.
// Nativ ohne Wirkung (dort gibt es keine CSS-Übergänge; die Kasterl federn über Reanimated). Bei „Bewegung reduzieren“ aus.

import { startTransition, useEffect, useRef, useState } from 'react';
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
  useEffect(() => {
    if (!enabled || Object.is(shown, value)) return;
    const t = setTimeout(() => startTransition(() => setShown(value)), DURATION_MS);
    return () => clearTimeout(t);
  }, [value, shown]);
  return enabled ? shown : value;
}

/** What glidesFromWhereDrawn reads and sets of a running animation (a CSSTransition names its property, its effect its target). */
interface Glide {
  transitionProperty?: unknown;
  effect: { target?: { closest?(selector: string): unknown } | null } | null;
  playState: string;
  currentTime: number | null;
  startTime: number | null;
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
export function glidesFromWhereDrawn(root: { getAnimations?: (o?: { subtree?: boolean }) => readonly unknown[] } | null, skip: string): () => void {
  if (!enabled || !root || typeof root.getAnimations !== 'function' || typeof requestAnimationFrame !== 'function') return () => undefined;
  let held: Glide[] = [];
  let raf = requestAnimationFrame(() => {
    held = (root.getAnimations!({ subtree: true }) as Glide[]).filter((a) => (a.transitionProperty === 'left' || a.transitionProperty === 'width') && !a.effect?.target?.closest?.(skip));
    for (const a of held) {
      a.pause();
      a.currentTime = 0;
    }
    raf = requestAnimationFrame((t) => {
      raf = 0;
      // a start time puts a paused glide back to playing, at its start in this frame
      for (const a of held) if (a.playState === 'paused') a.startTime = t;
      held = [];
    });
  });
  return () => {
    if (raf) cancelAnimationFrame(raf);
    for (const a of held) if (a.playState === 'paused') a.play();
    held = [];
  };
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
