// Which kind of pointer pressed, as the browser says it (r12c/p17b, web). Gesture Handler 2.32 in the web reports the pointer
// type of a handler's FIRST pointer – a finger that lands while another finger is already down reached a card's handler as
// „mouse“ (seen with two fingers at once: the card's mouse pan lifted the card under the second finger, and the middle-button
// pan answered as well). The pinboard's gestures therefore ask the window: the type of the last press and how many fingers are
// down now. Natively the event's own pointerType is reliable and these values stay 0.

import { Platform } from 'react-native';
import { makeMutable } from 'react-native-reanimated';

/** 1 while the last press came from a mouse (web). */
export const pressByMouse = makeMutable(0);
/** Fingers (and pens) down now (web). */
export const touchesDown = makeMutable(0);

let watched = false;
const down = new Set<number>();
/** The last press was the right button – of the mouse or the side button of a pen (web). */
let rightButton = false;

/**
 * Web: the last press asks for a menu at the pointer – by the mouse, or by a pen's side button (Sammelrunde Los 1.0.2-D, R14-PT-B3).
 * A finger or a pen that only holds does not: its hold opens the menu when it lets go (CanvasSurface).
 */
export function pressAsksMenu(): boolean {
  return pressByMouse.value === 1 || rightButton;
}

/** Watches the window's presses once for the app's life (web). */
export function watchCanvasPointers(): void {
  if (watched || Platform.OS !== 'web' || typeof window === 'undefined') return;
  watched = true;
  const onDown = (e: PointerEvent) => {
    const mouse = e.pointerType === 'mouse' ? 1 : 0;
    if (pressByMouse.value !== mouse) pressByMouse.value = mouse;
    rightButton = e.button === 2;
    if (!mouse) {
      down.add(e.pointerId);
      touchesDown.value = down.size;
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    touchesDown.value = down.size;
  };
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  window.addEventListener('pointerup', onUp, { capture: true, passive: true });
  window.addEventListener('pointercancel', onUp, { capture: true, passive: true });
  window.addEventListener('blur', () => {
    down.clear();
    touchesDown.value = 0;
  });
}
