// Nativ: keine globalen Tastaturkürzel (Web-Variante in useKeyboardShortcuts.web.ts; Belegung: keyboardCommand im appStore,
// im Kalender zusätzlich calendarKeyboardCommand in src/ui/calendar/calendarCommands.ts). Esc-Ebenen und Menü-Tastatur gibt es
// nur im Web; nativ schließen Menüs und Dialoge über onRequestClose (Android-Zurück). Der Kalender meldet sich auch nativ am
// Befehlsweg an (calendarCommands) – ohne Hörer kommt dort nur kein Befehl an.

import type { RefObject } from 'react';

export function useKeyboardShortcuts(): void {}

/** Nativ gibt es kein DOM: nie in einer verborgenen Szene. */
export function inHiddenScene(_el: unknown): boolean {
  return false;
}

export function visibleItemElement(_id: string): HTMLElement | null {
  return null;
}

export function useEscapeLayer(_active: boolean, _onEscape: () => void, _opts: EscapeLayerOptions = {}): void {}

/** Options of an Esc layer (web: useKeyboardShortcuts.web.ts). */
export interface EscapeLayerOptions {
  passive?: boolean;
  place?: boolean;
}

/**
 * Native: the app hears no keys (r14-gl9; the web holds the keys typed until a title field has the focus). A hardware keyboard
 * types into a focused field only; nothing is typed before it.
 */
export function holdTypedKeys(_first = ''): void {}

/** Native: no Esc layers (web: a menu, dialog or question lies open over the calendar's detail card). */
export function blockingLayerOpen(): boolean {
  return false;
}

export function useGestureKeyLock(_active: boolean, _onCancel: () => void): void {}

export function currentInputOrigin(): 'pointer' | 'key' | undefined {
  return undefined;
}

/** Native: no window listeners – the board's start phase ends with the first scroll only, as before (web: P07N-B4). */
export function userHasActed(): boolean {
  return false;
}

/** Native: no keyboard shortcuts at all (web: a key has been pressed since the page loaded). */
export function keyboardSeen(): boolean {
  return false;
}

export function returnFocus(_target: unknown, _openedBy: 'pointer' | 'key' | undefined): void {}

/** Native: no DOM focus to keep (web: after a keyboard toggle on a checkbox whose card disappears, r12s/p04 P04-B4). */
export function keepItemFocus(_id: string): () => void {
  return () => {};
}

/** Native: no DOM focus to hand on (web: the neighbour's card after the details' bin deleted an item, r12fs/fs8). */
export function focusNeighbourAfterDelete(_id: string): () => void {
  return () => {};
}

export function useMenuKeyboard(_open: boolean, _menuRef: RefObject<unknown>, _opts: { returnTo?: RefObject<unknown>; skipReturn?: () => boolean; focusFirst?: boolean } = {}): void {}
