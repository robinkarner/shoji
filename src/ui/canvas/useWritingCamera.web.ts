// The camera follows the line being written (r13-u3 requirement 4, N061 V349, RA h) 5.): while a note's or a document's text
// is written in its card, the line with the caret stays in what is visible – above the on-screen keyboard (iPad: the visual
// viewport shrinks while it shows), above the view's bottom when the text grows downwards (a note typed past the bottom of the
// view). It looks at the caret when the selection or the visual viewport changes (once per change, in the next frame – never per
// pan or zoom frame) and moves the camera only vertically by the least amount (cameraFollowingLine, one spring); a gesture of the
// user is left alone, a look during a running flight comes after it (R13-U3-B8). Native counterpart: useWritingCamera.ts.
// r14-gl6 Nachbesserung (R14-GL6-G1, G2): it also gives the card's floating toolbar its room above the card (cameraWithToolbarRoom)
// and keeps the caret's line below the toolbar docked at the area's top; natively iOS shows the toolbar above the keyboard instead.

import { useEffect } from 'react';

import { cameraFollowingLine, cameraWithToolbarRoom, WRITE_LINE_MARGIN } from '@/core/canvas/camera';
import { toolbarRoom } from '@/core/canvas/cardTap';
import type { Camera } from '@/core/canvas/geometry';
import type { Id } from '@/core/domain/types';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';

import type { WritingCameraOptions } from './useWritingCamera';

export type { WritingCameraOptions } from './useWritingCamera';

/** Least room between the docked toolbar's bottom and the caret's line below it, screen px (r14-gl6 Nachbesserung, R14-GL6-G1). */
const TOOLBAR_CLEAR = 4;
/** The toolbar's room is looked at this long after the writing zoom's timer (both DOUBLE_TAP_MS after the writing starts). */
const ROOM_AFTER_MS = 30;

/**
 * The written card's top and its floating toolbar's height and bottom on the page (CanvasWriteToolbar, `data-cardtoolbar` with the
 * card's id); undefined without a toolbar (iOS draws none, a card not written).
 */
function toolbarAndCard(surface: HTMLElement, id: Id): { cardTop: number; barHeight: number; barBottom: number } | undefined {
  const key = CSS.escape(id);
  const bar = surface.querySelector(`[data-cardtoolbar="${key}"]`)?.getBoundingClientRect();
  const card = surface.querySelector(`[data-canvascard="${key}"]`)?.getBoundingClientRect();
  if (!bar || !card || !(bar.height > 0)) return undefined;
  return { cardTop: card.top, barHeight: bar.height, barBottom: bar.bottom };
}

/** The caret's line on the page: the selection's rectangle, else its line element (an empty line has an empty rectangle). */
function caretLine(): { top: number; bottom: number } | undefined {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0) return undefined;
  const node = sel.focusNode;
  const el = (node?.nodeType === 1 ? (node as Element) : node?.parentElement) ?? null;
  if (!el?.closest('[data-cardediting]')) return undefined;
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(false);
  const r = range.getBoundingClientRect();
  if (r.height > 0) return { top: r.top, bottom: r.bottom };
  const line = el.closest('.cm-line') ?? el;
  const b = line.getBoundingClientRect();
  return b.height > 0 ? { top: b.top, bottom: b.bottom } : undefined;
}

export function useWritingCamera({ active, writingId, surfaceRef, camX, camY, camZ, flying, busy, flyTo }: WritingCameraOptions): void {
  useEffect(() => {
    if (!active || !writingId || typeof document === 'undefined') return;
    const surface = surfaceRef.current as unknown as HTMLElement | null;
    if (!surface?.getBoundingClientRect) return;
    let raf = 0;
    // r14-gl6 Nachbesserung: the toolbar's room is given once, after the double-click window and the writing zoom
    // (canvasActions zoomForWriting: the second press still finds the card under the pointer) – 'wait', then 'due', then 'done'
    let room: 'wait' | 'due' | 'done' = 'wait';
    const roomTimer = setTimeout(() => {
      room = 'due';
      later();
    }, DOUBLE_TAP_MS + ROOM_AFTER_MS);
    const check = () => {
      raf = 0;
      if (busy()) return;
      // R13-U3-B8: a look asked for during a flight (fast typing: each new line while the camera still moves) waits for its end –
      // then the caret line is looked at once more (one check per frame while it waits, no render)
      if (flying.value === 1) {
        later();
        return;
      }
      const line = caretLine();
      if (!line) return;
      const s = surface.getBoundingClientRect();
      const vv = window.visualViewport;
      // what is visible of the surface: its own box, above the keyboard's top while it shows (the visual viewport's bottom)
      const visibleBottom = Math.min(s.bottom, vv ? vv.offsetTop + vv.height : s.bottom) - s.top;
      const visibleTop = Math.max(0, (vv ? vv.offsetTop : 0) - s.top);
      if (visibleBottom - visibleTop <= 0) return;
      const cam: Camera = { x: camX.value, y: camY.value, zoom: camZ.value };
      const at = { top: line.top - s.top, bottom: line.bottom - s.top };
      // r14-gl6 Nachbesserung (R14-GL6-G1, G2): the card's floating toolbar gets its room above the card – on its own once after
      // the double-tap window, else with every move the line asks for; where the card's top lies further out, the toolbar stays
      // docked at the area's top and the caret's line is kept below it
      const box = toolbarAndCard(surface, writingId);
      const roomFor = box ? toolbarRoom(box.barHeight) : 0;
      if (box && room === 'due') {
        room = 'done';
        const roomed = cameraWithToolbarRoom(cam, box.cardTop - s.top, at, roomFor, visibleBottom);
        if (roomed !== cam) {
          flyTo(roomed);
          return;
        }
      }
      const barBottom = box && box.barBottom > box.cardTop ? box.barBottom - s.top + TOOLBAR_CLEAR - WRITE_LINE_MARGIN : visibleTop;
      let next = cameraFollowingLine(cam, at, Math.max(visibleTop, barBottom), visibleBottom);
      if (next !== cam && box) {
        // the content moves up by `shift` screen px: the card's top and the line where they will be
        const shift = (next.y - cam.y) * cam.zoom;
        next = cameraWithToolbarRoom(next, box.cardTop - s.top - shift, { top: at.top - shift, bottom: at.bottom - shift }, roomFor, visibleBottom);
      }
      if (next !== cam) flyTo(next);
    };
    const later = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    document.addEventListener('selectionchange', later);
    window.visualViewport?.addEventListener('resize', later);
    window.visualViewport?.addEventListener('scroll', later);
    return () => {
      clearTimeout(roomTimer);
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener('selectionchange', later);
      window.visualViewport?.removeEventListener('resize', later);
      window.visualViewport?.removeEventListener('scroll', later);
    };
  }, [active, writingId, surfaceRef, camX, camY, camZ, flying, busy, flyTo]);
}
