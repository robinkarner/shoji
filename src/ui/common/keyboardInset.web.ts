// Web variant of keyboardInset.ts (r13-g27, G27-E4): how far the on-screen keyboard covers the page from below – the part of the
// layout viewport under the visual viewport (a phone's keyboard shrinks the visual viewport; Safari and Chrome leave the layout
// viewport as it is). It counts only while `active` (the date picker's field has the focus): pinch zoom shrinks the visual
// viewport too. The hook lives only while its window is open and listens all that time.
// r14-gf16: useKeyboardCover does nothing on the web – the browser scrolls a focused field into view itself, and the board and the
// editor stay as they were (Auftrag GF16: „Gate A und das Web bleiben unverändert“).

import { type RefObject, useEffect, useState } from 'react';
import type { ViewStyle } from 'react-native';
import type { AnimatedStyle } from 'react-native-reanimated';

function coveredBelow(): number {
  if (typeof window === 'undefined') return 0;
  const vv = window.visualViewport;
  if (!vv) return 0;
  return Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)));
}

export function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(coveredBelow);
  useEffect(() => {
    const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (!vv) return;
    const update = () => setInset(coveredBelow());
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return active ? inset : 0;
}

/** As keyboardInset.ts. */
export interface KeyboardFrame {
  top: number;
  height: number;
}

/** As keyboardInset.ts; the web hears no keyboard. */
export function listenKeyboard(_fn: (kb: KeyboardFrame | null) => void): () => void {
  return () => undefined;
}

/** As keyboardInset.ts. */
export interface KeyboardCoverChange {
  shown: boolean;
  covered: number;
  before: number;
  viewH: number;
}

/** As keyboardInset.ts. */
export interface KeyboardCover {
  shown(): boolean;
  covered(): number;
  listen(fn: (change: KeyboardCoverChange) => void): () => void;
}

/** As keyboardInset.ts. */
export interface KeyboardRoom {
  cover: KeyboardCover;
  roomStyle: AnimatedStyle<ViewStyle> | undefined;
}

const NO_ROOM: KeyboardRoom = { cover: { shown: () => false, covered: () => 0, listen: () => () => undefined }, roomStyle: undefined };

/** The web: nothing to hear, no room (see the head comment). */
export function useKeyboardCover(_view: RefObject<unknown>): KeyboardRoom {
  return NO_ROOM;
}
