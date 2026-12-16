// How far the on-screen keyboard covers the window from below (r13-g27, G27-E4: the date picker's sheet stands above it while
// its text field has the focus). Natively from the keyboard's own events – iOS before it moves (Will…), Android once it is
// there (Did…, Android sends no Will events); 0 while `active` is false. The hook lives only while its window is open, so it
// listens all that time and `active` only says whether the inset counts. Web variant: keyboardInset.web.ts.
// r14-gf16 (Auftrag runde14-1.0.1 Paket GF16 „Schreiben über der Tastatur“, Systemanalyse Z-3; requirement 3 „ein gemeinsamer
// Baustein“): the one place that hears the keyboard (listenKeyboard) for the calendar's card (GF6, useKeyboardInset) and for the
// scroll views one writes in – the week board and the files' editor (useKeyboardCover): how far the keyboard covers the measured
// view, a room as tall at the end of its content (a SharedValue, laid out on the UI thread: no render of the host), and a call to
// the host once that room stands, so it can scroll the place being written above the keys (core/layout/keyboardReveal).

import { type RefObject, useEffect, useState } from 'react';
import { Keyboard, type KeyboardEvent, Platform, type ViewStyle } from 'react-native';
import { type AnimatedStyle, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { coveredBelow } from '@/core/layout/keyboardReveal';

/** The keyboard as it stands (window y of its top edge, its height); null while it is down. */
export interface KeyboardFrame {
  top: number;
  height: number;
}

/** Hears the keyboard come, change and go – iOS before it moves, Android once it is there. Returns the unsubscribe. */
export function listenKeyboard(fn: (kb: KeyboardFrame | null) => void): () => void {
  const ios = Platform.OS === 'ios';
  const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e: KeyboardEvent) => {
    const end = e.endCoordinates;
    fn(end && end.height > 0 ? { top: end.screenY, height: Math.round(end.height) } : null);
  });
  const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => fn(null));
  return () => {
    show.remove();
    hide.remove();
  };
}

/** The keyboard already up (it may be when a view mounts), else null. */
function keyboardNow(): KeyboardFrame | null {
  const m = Keyboard.metrics?.();
  return m && m.height > 0 ? { top: m.screenY, height: Math.round(m.height) } : null;
}

export function useKeyboardInset(active: boolean): number {
  // the keyboard may already be up when the window opens
  const [inset, setInset] = useState(() => keyboardNow()?.height ?? 0);
  useEffect(() => listenKeyboard((kb) => setInset(Math.max(0, kb?.height ?? 0))), []);
  return active ? inset : 0;
}

/** A change of the keyboard over a measured scroll view (useKeyboardCover). */
export interface KeyboardCoverChange {
  /** The keyboard is up. */
  shown: boolean;
  /** How far it covers the view from below now (px). */
  covered: number;
  /** How far it covered it before this change (the room that stood until now). */
  before: number;
  /** The view's height as measured with this change (px; 0 before the first measure). */
  viewH: number;
}

export interface KeyboardCover {
  /** The keyboard is up (natively; never on the web). */
  shown(): boolean;
  /** How far it covers the view from below now (px; 0 while it is down and on the web). */
  covered(): number;
  /** Hears each change – a room that grew is laid out by then. Returns the unsubscribe. */
  listen(fn: (change: KeyboardCoverChange) => void): () => void;
}

export interface KeyboardRoom {
  /** The keyboard over the view; the same object as long as the host lives. */
  cover: KeyboardCover;
  /** The room at the end of the scroll content, as tall as the covered part (natively; undefined on the web: nothing to draw). */
  roomStyle: AnimatedStyle<ViewStyle> | undefined;
}

type Measurable = { measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void };

/** The cover's state and its stable reader (one per host). */
function makeCover(): { s: { shown: boolean; covered: number; listeners: Set<(change: KeyboardCoverChange) => void> }; cover: KeyboardCover } {
  const s = { shown: false, covered: 0, listeners: new Set<(change: KeyboardCoverChange) => void>() };
  const cover: KeyboardCover = {
    shown: () => s.shown,
    covered: () => s.covered,
    listen: (fn) => {
      s.listeners.add(fn);
      return () => void s.listeners.delete(fn);
    },
  };
  return { s, cover };
}

/**
 * r14-gf16: the keyboard over the scroll view `view` (its frame in the window, measured with each change). The host draws a view
 * with `roomStyle` at the end of its content – everything that could be scrolled into view without the keyboard can be scrolled
 * above it – and scrolls the place being written above the keys when it hears a change (listen). The room changes on the UI thread
 * only (no render of the host); a room that grows is laid out before the listeners hear of it (two frames), so their scroll is not
 * clamped at the old end of the content.
 */
export function useKeyboardCover(view: RefObject<unknown>): KeyboardRoom {
  const room = useSharedValue(0);
  const roomStyle = useAnimatedStyle(() => ({ height: room.value }));
  const [{ s, cover }] = useState(makeCover);
  useEffect(() => {
    let frame = 0;
    const settle = (shown: boolean, covered: number, viewH: number) => {
      const before = s.covered;
      s.shown = shown;
      s.covered = covered;
      room.value = covered;
      cancelAnimationFrame(frame);
      const change: KeyboardCoverChange = { shown, covered, before, viewH };
      const tell = () => {
        for (const fn of s.listeners) fn(change);
      };
      if (covered > before) frame = requestAnimationFrame(() => (frame = requestAnimationFrame(tell)));
      else tell();
    };
    const measure = (kb: KeyboardFrame | null) => {
      if (!kb) {
        settle(false, 0, 0);
        return;
      }
      const node = view.current as Measurable | null;
      if (typeof node?.measureInWindow !== 'function') return;
      node.measureInWindow((_x, y, _w, h) => settle(true, coveredBelow(y + h, kb.top, kb.height), h));
    };
    // the keyboard already up when the view mounts (a document opened from the library's search): measured once laid out
    const now = keyboardNow();
    if (now) frame = requestAnimationFrame(() => measure(now));
    const stop = listenKeyboard(measure);
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [view, room, s]);
  return { cover, roomStyle };
}
