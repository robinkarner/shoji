// Native side of „Klick in gelesenen Text = Schreiben an dieser Stelle“ (r13-u1, U-E1; web variant tapToWrite.web.ts): a tap
// without movement on the read card writes. The renderer reports no text positions, so the tap gives the share of the card's
// height – markdownCaret.caretFromFraction maps it to that paragraph's start (the read ↔ write switch's line/paragraph mapping).
// What stays the system's: a scroll (the scroll view takes the touch, the tap is cancelled), a long press (text selection with the
// loupe), a checkbox tap the renderer handles itself – the tap waits a moment and gives way when `blocked` says a task was ticked
// since its start. Touch-only responder props on the read area; checked on the device (Handtest).

import { type RefObject, useEffect, useRef } from 'react';
import type { GestureResponderEvent, View } from 'react-native';

import type { RenderedPoint } from '@/core/domain/markdownCaret';

import type { WriteTap } from './writeTap';

export type { WriteTap };

/** Movement up to this many px still counts as a tap (a finger moves a little). */
const TAP_SLOP = 10;
/** From this long on the press is the system's text selection, not a tap. */
const LONG_PRESS_MS = 450;
/** The tap waits this long for the renderer's own checkbox event (it comes through the bridge after the touch). */
const TASK_SETTLE_MS = 120;

/** How the read area is measured (its height and page top) – a seam for the component tests, whose views do not measure. */
export const readAreaMeasure = {
  of(view: View, done: (height: number, top: number) => void): void {
    view.measure((_x, _y, _w, height, _px, top) => done(height, top));
  },
};

/** Natively a blur comes with no press of its own to wait for: at once (and no pressed element to name). */
export function afterPress(f: (pressedOn: Element | null) => void): void {
  f(null);
}

/** The web names the rendered text at a point; natively there is none. */

export function renderedPointAt(_root: unknown, _x: number, _y: number): RenderedPoint | undefined {
  return undefined;
}

/** r13-g10: the web finds a source offset's line in the read text; natively the renderer reports no text positions. */
export function renderedLineY(_root: unknown, _markdown: string, _offset: number): number | undefined {
  return undefined;
}

export function useTapToWrite(ref: RefObject<unknown>, enabled: boolean, onTap: (tap: WriteTap) => void, blocked?: (since: number) => boolean): object {
  const start = useRef<{ x: number; y: number; at: number } | null>(null);
  const latest = useRef({ onTap, blocked });
  useEffect(() => {
    latest.current = { onTap, blocked };
  });
  if (!enabled) return NO_PROPS;
  const xy = (e: GestureResponderEvent) => ({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
  return {
    onStartShouldSetResponder: () => true,
    onResponderTerminationRequest: () => true,
    onResponderGrant: (e: GestureResponderEvent) => {
      start.current = { ...xy(e), at: Date.now() };
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const s = start.current;
      const p = xy(e);
      if (s && Math.hypot(p.x - s.x, p.y - s.y) > TAP_SLOP) start.current = null;
    },
    onResponderTerminate: () => {
      start.current = null;
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const s = start.current;
      start.current = null;
      if (!s || Date.now() - s.at > LONG_PRESS_MS) return;
      const pageY = e.nativeEvent.pageY;
      setTimeout(() => {
        if (latest.current.blocked?.(s.at)) return;
        const view = ref.current as View | null;
        if (!view) return;
        readAreaMeasure.of(view, (height, top) => {
          const offsetY = pageY - top;
          latest.current.onTap({ fraction: height > 0 ? offsetY / height : 0, offsetY });
        });
      }, TASK_SETTLE_MS);
    },
  };
}

const NO_PROPS = {};

/** r13-g10 (R13-K5-D12): natively the focus may come after the press – the request runs as it is (web: within the press). */
export function writeWithinPress(f: () => void): void {
  f();
}
