// The camera follows the card being written (r13-u3 requirement 4, RA h) 5. „Tastatur am iPad“) – native: when the on-screen
// keyboard shows while a note's or a document's text is written in its card, the camera moves the card above it (its bottom above
// the keyboard's top, a card taller than what is left keeps its top in view; cameraFollowingLine, one spring). The caret's line is
// not known to the app natively (the field reports offsets, not places): the card stands for it – checked by hand (H-7, H-8).
// r14-gl5 Sammelrunde (R14-GL6-B10): where the floating toolbar is drawn (Android, CanvasWriteToolbar FLOATING_TOOLBAR) the card's
// top also gets the toolbar's room above it, as on the web – once after the double-tap window (a hardware keyboard shows no
// on-screen one) and with the keyboard (cameraForWritingCard); iOS keeps its toolbar above the keyboard.
// Web variant: useWritingCamera.web.ts (the caret's line, the visual viewport).

import { type RefObject, useEffect } from 'react';
import { Keyboard, Platform, type View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { cameraForWritingCard } from '@/core/canvas/camera';
import { toolbarRoom } from '@/core/canvas/cardTap';
import type { Camera, Rect } from '@/core/canvas/geometry';
import type { Id } from '@/core/domain/types';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { READER_STEPS } from '@/ui/markdown/MarkdownReader';

import { writeToolbarHeight } from './CanvasWriteToolbar';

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

/** The toolbar's room is looked at this long after the writing zoom's timer (as on the web). */
const ROOM_AFTER_MS = 30;

export function useWritingCamera({ active, writingId, surfaceRef, camX, camY, camZ, flying, busy, flyTo, cardRect }: WritingCameraOptions): void {
  useEffect(() => {
    if (!active || !writingId) return;
    // as FLOATING_TOOLBAR (CanvasWriteToolbar), read when the writing starts
    const floating = Platform.OS !== 'ios';
    // `keyboardTop`: the keyboard's top on the screen, else none (the area's bottom)
    const look = (keyboardTop: number | undefined) => {
      const node = surfaceRef.current;
      const rect = cardRect(writingId);
      if (!node || !rect || flying.value === 1 || busy()) return;
      node.measureInWindow((_x, y, _w, height) => {
        const z = camZ.value;
        const top = (rect.y - camY.value) * z;
        const cam: Camera = { x: camX.value, y: camY.value, zoom: z };
        const bar = floating ? writeToolbarHeight() : 0;
        const room = bar > 0 ? toolbarRoom(bar) : 0;
        const bottom = keyboardTop === undefined ? height : Math.min(height, keyboardTop - y);
        const next = cameraForWritingCard(cam, { top, height: rect.height * z }, bottom, room, READER_STEPS.card.read * z);
        if (next !== cam) flyTo(next);
      });
    };
    const sub = Keyboard.addListener('keyboardDidShow', (e) => look(e.endCoordinates.screenY));
    const timer = floating ? setTimeout(() => look(undefined), DOUBLE_TAP_MS + ROOM_AFTER_MS) : undefined;
    return () => {
      sub.remove();
      if (timer) clearTimeout(timer);
    };
  }, [active, writingId, surfaceRef, camX, camY, camZ, flying, busy, flyTo, cardRect]);
}
