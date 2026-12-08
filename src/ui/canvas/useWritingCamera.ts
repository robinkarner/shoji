// The camera follows the card being written (r13-u3 requirement 4, RA h) 5. „Tastatur am iPad“) – native: when the on-screen
// keyboard shows while a note's or a document's text is written in its card, the camera moves the card above it (its bottom above
// the keyboard's top, a card taller than what is left keeps its top in view; cameraFollowingLine, one spring). The caret's line is
// not known to the app natively (the field reports offsets, not places): the card stands for it – checked by hand (H-7, H-8).
// Web variant: useWritingCamera.web.ts (the caret's line, the visual viewport).

import { type RefObject, useEffect } from 'react';
import { Keyboard, type View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { cameraFollowingLine } from '@/core/canvas/camera';
import type { Camera, Rect } from '@/core/canvas/geometry';
import type { Id } from '@/core/domain/types';

export interface WritingCameraOptions {
  /** The surface is the visible scene. */
  active: boolean;
  /** The card whose text is written in it (note or document), else undefined. */
  writingId: Id | undefined;
  surfaceRef: RefObject<View | null>;
  camX: SharedValue<number>;
  camY: SharedValue<number>;
  camZ: SharedValue<number>;
  /** A programmatic flight runs (1): it is left alone (the web looks again once it has ended, R13-U3-B8). */
  flying: SharedValue<number>;
  /** A gesture of the user runs (pan, zoom, drag): it is left alone. */
  busy: () => boolean;
  flyTo: (camera: Camera) => void;
  /** The card's rectangle as drawn (world units). */
  cardRect: (id: Id) => Rect | undefined;
}

export function useWritingCamera({ active, writingId, surfaceRef, camX, camY, camZ, flying, busy, flyTo, cardRect }: WritingCameraOptions): void {
  useEffect(() => {
    if (!active || !writingId) return;
    const sub = Keyboard.addListener('keyboardDidShow', (e) => {
      const node = surfaceRef.current;
      const rect = cardRect(writingId);
      if (!node || !rect || flying.value === 1 || busy()) return;
      node.measureInWindow((_x, y, _w, height) => {
        const z = camZ.value;
        const top = (rect.y - camY.value) * z;
        const cam: Camera = { x: camX.value, y: camY.value, zoom: z };
        const next = cameraFollowingLine(cam, { top, bottom: top + rect.height * z }, 0, Math.min(height, e.endCoordinates.screenY - y));
        if (next !== cam) flyTo(next);
      });
    });
    return () => sub.remove();
  }, [active, writingId, surfaceRef, camX, camY, camZ, flying, busy, flyTo, cardRect]);
}
