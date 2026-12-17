// Abstand des Toasts nach unten als Modul-Speicher (bis r13-u0 in Toast.tsx): wer ihn setzt, rendert nicht mit; nur der ToastHost
// hört zu. Eigene Datei ohne Router, damit auch das Board (Touch, CreateFab) ihn setzen kann, ohne expo-router zu laden
// (tests/components/BoardNative.test.tsx rendert das Board ohne Router).

import type { ToastClear } from '@/core/layout/toastClear';

let bottomInset: number | null = null;
const listeners = new Set<() => void>();

/**
 * Abstand des Toasts über der Safe-Area in px setzen (Handy-Board: über FAB bzw. FAB-Menü; Kalender: 24). `null` = Standard
 * (Handy-Board über dem FAB, sonst 24). Wer setzt, setzt beim Verlassen bzw. Verbergen (Fokus weg) wieder `null`.
 */
export function setToastBottomInset(px: number | null): void {
  const next = px === null ? null : Math.max(0, Math.round(px));
  if (next === bottomInset) return;
  bottomInset = next;
  for (const l of listeners) l();
}

/** Gesetzter Abstand oder `null` (für Tests und Aufrufer, die ihn vorübergehend ändern und zurücksetzen wollen). */
export function getToastBottomInset(): number | null {
  return bottomInset;
}

/** Für den ToastHost (useSyncExternalStore). */
export function subscribeToastBottomInset(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// GP3 (Gebrauchsprobe 1.1-GL): what the NEXT toast keeps clear of (core/layout/toastClear) – set right before an action whose toast
// must not cover what it changed (the pinboard's resize: the card), taken by the store's showToast into that toast (`clearOf`)
// and cleared by the caller once the action has answered (an action that wrote nothing shows no toast)
let nextClear: ToastClear | null = null;

/** The next toast keeps clear of `clear` (null: forget it). */
export function setNextToastClear(clear: ToastClear | null): void {
  nextClear = clear;
}

/** The rectangle for the toast shown now, once (appStore showToast). */
export function takeNextToastClear(): ToastClear | null {
  const c = nextClear;
  nextClear = null;
  return c;
}

// R13-U11-B2: open windows that draw the toast themselves (ToastCard.tsx WindowToast) – the root's host draws nothing meanwhile
let windows = 0;
const windowListeners = new Set<() => void>();
function setWindows(n: number): void {
  windows = n;
  for (const l of windowListeners) l();
}

/** A window draws the toast from now on (in a layout effect); the returned function ends that (its cleanup). */
export function holdToastInWindow(): () => void {
  setWindows(windows + 1);
  return () => setWindows(Math.max(0, windows - 1));
}

/** Number of open windows drawing the toast (ToastHost, useSyncExternalStore). */
export function getToastWindows(): number {
  return windows;
}

export function subscribeToastWindows(listener: () => void): () => void {
  windowListeners.add(listener);
  return () => windowListeners.delete(listener);
}
