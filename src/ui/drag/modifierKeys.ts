// Modifier keys held during a mouse drag (r12c/p16b2, Auftrag runde12-los-c Paket 16b Anf. 3 and 5: Alt moves a dragged document
// chip, Shift makes a dragged card take its documents over to another card). Gesture Handler's web events carry no modifier
// state, so a drag that reads Alt or Shift watches the window while it runs: presses and releases of Alt and Shift, and the
// modifier flags of every pointer move; a key pressed before the drag shows from the press that began it (a capture listener for
// pointerdown, the only one that stays). Window blur releases both (a key let go in another window never reports here). Web only;
// natively there is no mouse drag and every function is a no-op.
// r13-u12 (U12 requirement 1): the same press listener notes Strg/Cmd and Umschalt for a choosing click on a card – as a
// SharedValue, so the card's tap worklet lets such a click through while the card's title is open (it chooses, no caret).

import { Platform } from 'react-native';
import { makeMutable } from 'react-native-reanimated';

export interface Modifiers {
  alt: boolean;
  shift: boolean;
}

const NONE: Modifiers = { alt: false, shift: false };
const WEB = Platform.OS === 'web' && typeof window !== 'undefined';

/** The modifiers of the last pointer press (a drag starts from one: a key held before it counts from the first frame). */
let atPress: Modifiers = NONE;
/** 1 = the last pointer press held Strg, Cmd or Umschalt (a choosing click on a card, r13-u12); written only when it changes. */
export const chooseKeyAtPress = makeMutable(0);
/**
 * 1 = the last pointer press held Umschalt (r13-pw1, PW1-E2/E4: a marquee with Umschalt adds to the choice and never becomes a
 * note – its preview's worklet reads it); written only when it changes.
 */
export const shiftKeyAtPress = makeMutable(0);
if (WEB) {
  window.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      atPress = e.altKey || e.shiftKey ? { alt: e.altKey, shift: e.shiftKey } : NONE;
      const choose = e.ctrlKey || e.metaKey || e.shiftKey ? 1 : 0;
      if (chooseKeyAtPress.value !== choose) chooseKeyAtPress.value = choose;
      const shift = e.shiftKey ? 1 : 0;
      if (shiftKeyAtPress.value !== shift) shiftKeyAtPress.value = shift;
    },
    { capture: true, passive: true },
  );
}

/** Did the last pointer press hold Strg/Cmd or Umschalt (a choosing click on a card, r13-u12)? Natively never. */
export function chooseAtPress(): boolean {
  return chooseKeyAtPress.value === 1;
}

/** The modifiers held at the last pointer press. */
export function modifiersAtPress(): Modifiers {
  return atPress;
}

/**
 * After a watch that ended with Alt held (a drop with Alt, the mouse let go first; P16B2-B7): Alt's release still comes – it is
 * kept from the browser too, then the guard goes (also on window blur, where the release never reports here).
 */
function keepAltRelease(): void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Alt') return;
    e.preventDefault();
    if (e.type === 'keyup') stop();
  };
  const stop = () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('blur', stop);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('blur', stop);
}

/**
 * Watches Alt and Shift from now on (the state at the press first): `onChange` runs on every change, never for the same state
 * twice. While watching, Alt's own press and release are kept from the browser (alone it would move the focus to the browser's
 * menu on Windows) – a release after the stop too, when Alt is still held then. Returns the stop.
 */
export function watchModifiers(onChange: (m: Modifiers) => void): () => void {
  if (!WEB) return () => {};
  let cur = atPress;
  const set = (alt: boolean, shift: boolean) => {
    if (alt === cur.alt && shift === cur.shift) return;
    cur = { alt, shift };
    onChange(cur);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Alt' && e.key !== 'Shift') return;
    if (e.key === 'Alt') e.preventDefault();
    set(e.altKey, e.shiftKey);
  };
  const onPointer = (e: PointerEvent) => set(e.altKey, e.shiftKey);
  const onBlur = () => set(false, false);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('pointermove', onPointer, { capture: true, passive: true });
  window.addEventListener('blur', onBlur);
  if (cur.alt || cur.shift) onChange(cur);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('pointermove', onPointer, true);
    window.removeEventListener('blur', onBlur);
    if (cur.alt) keepAltRelease();
  };
}
