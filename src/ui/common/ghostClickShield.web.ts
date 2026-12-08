// Schild gegen Geisterklicks (Entscheidung D1, Prüfung 11): Nach einem Tipp erzeugt der Browser Kompatibilitäts-Ereignisse
// (mousedown, mouseup, click) – erst NACH touchend, an der Stelle des Fingers, auf das Element, das DANN dort liegt. Öffnet der
// Tipp synchron eine Route oder ein Overlay (RNGH-Tap löst schon in pointerup aus), trifft dieser Klick den neuen Schirm:
// Kategorie-Chip, Wochen-Stepper, Tag-Segment, Kurznotiz – Daten ändern sich ohne Zutun (gemessen: touchend → click 3 ms).
//
// Ein Capture-Hörer am window (läuft vor allen Hörern an document und am React-Root) merkt sich bei touchstart das Ziel.
// Kommt binnen GHOST_WINDOW_MS nach dem Loslassen ein mousedown/mouseup/click, dessen Ziel weder das gemerkte Element noch
// dessen Vorfahr oder Nachfahr ist – oder hängt das gemerkte Element nicht mehr im DOM –, wird es verschluckt
// (preventDefault + stopImmediatePropagation). Echte Tipps auf dasselbe Element (Knopf, Chip, Doppeltipp) bleiben unberührt:
// dort ist der Klick genau das, was RN-Webs Pressable als onPress erwartet. Maus und Stift ohne Touch sind nie betroffen.
//
// Dazu useScrimGuard: Overlays, Menüs und Scrims nehmen in den ersten SCRIM_ARM_MS nach dem Öffnen keinen Tipp als
// „Schließen“ an (zweiter Tipp eines schnellen Doppeltipps, Geisterklick nach einem verzögerten Öffnen).
// It lives in scrimGuard.ts (same on all platforms) and is re-exported here so importers keep their path.

import { useEffect } from 'react';

export { SCRIM_ARM_MS, useScrimGuard } from './scrimGuard';

/** Frist nach touchend, in der Kompatibilitäts-Mausereignisse noch zum Tipp gehören (Chrome/Safari: < 50 ms, Puffer für ×4). */
export const GHOST_WINDOW_MS = 700;

/** Minimale DOM-Sicht für die Entscheidung (in Vitest mit Attrappen prüfbar). */
export interface ShieldNode {
  readonly isConnected: boolean;
  contains(other: ShieldNode | null): boolean;
}

export interface TouchMemory {
  /** Ziel des letzten touchstart. */
  target: ShieldNode | null;
  /** Zeitpunkt des letzten touchend bzw. touchcancel (performance.now); solange ein Finger liegt: Infinity. */
  endedAt: number;
}

/**
 * Verschlucken? Nur innerhalb der Frist nach einem Tipp, und nur wenn das Ziel nichts mit dem berührten Element zu tun hat
 * (oder dieses inzwischen aus dem DOM verschwand – dann trifft der Klick zwangsläufig etwas Neues).
 */
export function shouldSwallow(memory: TouchMemory | null, eventTarget: ShieldNode | null, now: number, windowMs: number = GHOST_WINDOW_MS): boolean {
  if (!memory || !memory.target) return false;
  // Finger liegt noch (endedAt = Infinity) oder Frist abgelaufen: kein Kompatibilitätsereignis dieses Tipps
  if (!Number.isFinite(memory.endedAt) || now - memory.endedAt > windowMs) return false;
  const touched = memory.target;
  if (!touched.isConnected) return true;
  if (!eventTarget) return true;
  return !(touched === eventTarget || touched.contains(eventTarget) || eventTarget.contains(touched));
}

/**
 * Does the touch's pointerup end the tap (Nachbesserung r14-ka1, R14-KA1-B2; R14-KA1-B8)? Only while the touched node still hangs
 * in the DOM: a node the app replaces IN the pointerup (an RNGH tap, after this capture listener) is still there – the tap ends,
 * the compatibility click to the new node is swallowed. A node that went while the finger held (the checkbox's symbol path during
 * a 400-ms hold) is gone already: the tap stays open as before B2, its touchend never reaches the window, and the click goes
 * through to the Pressable under the finger (RN-Web's onPress comes from that click).
 */
export function endsTapAtPointerUp(memory: TouchMemory | null, pointerType: string): boolean {
  return pointerType === 'touch' && !!memory?.target?.isConnected;
}

const GHOST_TYPES = ['mousedown', 'mouseup', 'click'] as const;

interface ShieldState {
  memory: TouchMemory | null;
  installed: boolean;
}

/** Ein Schild je Seite (auch über Fast Refresh hinweg): der Zustand hängt am globalen Objekt. */
function shieldState(): ShieldState {
  const g = globalThis as unknown as { __appGhostShield?: ShieldState };
  if (!g.__appGhostShield) g.__appGhostShield = { memory: null, installed: false };
  return g.__appGhostShield;
}

function install(): void {
  const state = shieldState();
  if (state.installed || typeof window === 'undefined') return;
  state.installed = true;
  const onTouchStart = (e: TouchEvent) => {
    state.memory = { target: e.target instanceof Node ? (e.target as unknown as ShieldNode) : null, endedAt: Infinity };
  };
  const onTouchEnd = () => {
    if (state.memory) state.memory.endedAt = performance.now();
  };
  // Nachbesserung r14-ka1 (R14-KA1-B2, kalender-klick-karte „3 Tage“ at 820t): a tap that replaces the touched node in its
  // pointerup (an RNGH tap: the calendar block's first tap opens its title, its text node goes) never sees its touchend at the
  // window – the event goes to the detached node, its path ends there. The shield then took the finger for still lying and let the
  // compatibility mousedown through: it hit the detail card standing over the block and took the title's focus. The touch's
  // pointerup ends the tap as well (it comes before touchend; a touchend that arrives sets the same moment again).
  const onPointerEnd = (e: PointerEvent) => {
    if (endsTapAtPointerUp(state.memory, e.pointerType)) onTouchEnd();
  };
  const onMouse = (e: MouseEvent) => {
    const target = e.target instanceof Node ? (e.target as unknown as ShieldNode) : null;
    if (!shouldSwallow(state.memory, target, performance.now())) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  // passive: der Schild verhindert beim Berühren nichts (Scrollen bleibt flüssig); er liest nur das Ziel
  window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
  window.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
  window.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: true });
  window.addEventListener('pointerup', onPointerEnd, { capture: true, passive: true });
  window.addEventListener('pointercancel', onPointerEnd, { capture: true, passive: true });
  for (const type of GHOST_TYPES) window.addEventListener(type, onMouse, { capture: true });
}

/** Am App-Root einmal aufrufen (src/app/_layout.tsx). Der Schild bleibt für die Lebensdauer der Seite. */
export function useGhostClickShield(): void {
  useEffect(() => {
    install();
  }, []);
}
