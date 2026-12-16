// Where the pinboard's camera goes on a programmatic move (r12c/p17b requirement 2 „Kamerafahrten“): the zoom steps of the keys
// + and −, the zoom menu's presets about the centre of the view, the move that brings a card into view (goToCard, an undone card
// outside the view, a focus change by Tab) and the move that frees a card from under the details panel (requirement 6: more
// than half of it under the panel → it lies 24 px beside the panel, on the side of the view), and the start view of a first
// visit (r12fs/fs10, startCamera). The surface flies there with a spring; this module only computes the target. Pure TypeScript,
// deterministic.
// Element-Leiste rechts (N083 V389, N095 V408; r13-g7, G7-E2): the pinboard's panel stands at the right edge like the
// board's and the calendar's – a freed card's right edge lies 24 px left of it; a card wider than the room left of the panel
// (less 2 × 24 px) shows its left edge 24 px from the left edge instead (reading starts on the left). The panel's edge comes
// from sideEdge (PanelSpan); a panel on the left keeps the rule of 17b (left edge 24 px right of it).

import { BREAKPOINT_TABLET, type SideEdge } from '../layout/breakpoints';
import { boundsOf, type Camera, clampZoom, FIT_ISLANDS, FIT_PADDING, fitAll, type Rect, type Size, zoomAt } from './geometry';

/** The zoom menu's presets (requirement 2: „Zoom-Menü 50/100/200 %“). */
export const ZOOM_PRESETS = [0.5, 1, 2] as const;

/** The ladder of the keys + and − (and the steps of the zoom chip): calm round values from 25 % to 400 %. */
export const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4] as const;

/** Free space around a card the camera brings into view, screen px. */
export const SHOW_MARGIN = 48;

/** Gap between the details panel and a card freed from under it, screen px (requirement 6: „24 px rechts neben der Leiste“; G7-E2: on the side of the view). */
export const PANEL_GAP = 24;

/**
 * The details panel over the pinboard's surface (r13-g7): the window edge it stands at (sideEdge) and its inner edge – the one
 * towards the view – in screen px of the surface: its width for a panel on the left, the surface's width minus its width on the
 * right (the place where it stands once open, whatever its glide).
 */
export interface PanelSpan {
  edge: SideEdge;
  inner: number;
}

/** The zoom as the chip shows it: „100 %“ (whole per cent, a thin space is not used – the app writes „ %“ elsewhere too). */
export function zoomLabel(zoom: number): string {
  return `${Math.round(clampZoom(zoom) * 100)} %`;
}

/** The camera at `zoom` (clamped) about the centre of the view: the world point in the middle stays. */
export function zoomAboutCentre(camera: Camera, size: Size, zoom: number): Camera {
  return zoomAt(camera, { x: size.width / 2, y: size.height / 2 }, zoom);
}

/**
 * The next step of the ladder from `zoom` in direction `dir` (+1 in, −1 out): the first step strictly beyond the current zoom
 * (a zoom between two steps goes to the nearer one in that direction); at the end of the ladder the end itself.
 */
export function nextZoomStep(zoom: number, dir: 1 | -1): number {
  const z = clampZoom(zoom);
  const eps = 0.005;
  if (dir > 0) {
    for (const s of ZOOM_STEPS) if (s > z + eps) return s;
    return ZOOM_STEPS[ZOOM_STEPS.length - 1];
  }
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) if (ZOOM_STEPS[i] < z - eps) return ZOOM_STEPS[i];
  return ZOOM_STEPS[0];
}

/**
 * The camera after the least move that shows `rect` (world units) with `margin` screen px around it, at the same zoom; a rect
 * larger than the view is aligned at its top-left corner. Unchanged (the same object) when it is in view already.
 */
export function cameraShowing(camera: Camera, size: Size, rect: Rect, margin: number = SHOW_MARGIN): Camera {
  const z = camera.zoom;
  const m = margin / z;
  const viewW = size.width / z;
  const viewH = size.height / z;
  const axis = (cam: number, view: number, start: number, length: number): number => {
    if (length + 2 * m >= view) return start - m;
    if (start - m < cam) return start - m;
    if (start + length + m > cam + view) return start + length + m - view;
    return cam;
  };
  const x = axis(camera.x, viewW, rect.x, rect.width);
  const y = axis(camera.y, viewH, rect.y, rect.height);
  return x === camera.x && y === camera.y ? camera : { x, y, zoom: z };
}

/**
 * How much of the card's width (0–1) the panel covers: the panel spans the surface from its inner edge to the window edge it
 * stands at, full height. A part beyond the surface on the panel's side is out of sight as well: it counts as covered.
 */
export function coveredByPanel(camera: Camera, rect: Rect, panel: PanelSpan): number {
  const left = (rect.x - camera.x) * camera.zoom;
  const width = rect.width * camera.zoom;
  if (width <= 0) return 0;
  const right = left + width;
  const covered = panel.edge === 'left' ? Math.min(right, panel.inner) - left : right - Math.max(left, panel.inner);
  return Math.min(1, Math.max(0, covered) / width);
}

/**
 * Requirement 6 „Kamera und Leiste“ (r12c/p17b; mirrored in r13-g7, G7-E2): the camera that frees a card lying more than half
 * under the panel, the same zoom, nothing moves vertically. A panel on the right: the card's right edge `gap` px left of it – or,
 * for a card wider than the room left of the panel less 2 × `gap`, its left edge `gap` px from the surface's left edge (read from
 * the left). A panel on the left: the card's left edge `gap` px right of it. undefined without a panel, without room beside it, or
 * when at most half of the card is covered (the camera stays: a click never moves it, only this one move once the double-click
 * window has passed, and „Anzeigen“ from another view).
 * Nachbesserung r14-sl1 (R14-SL1-G3): `least` – the share of the card the panel must cover before the camera moves (default half);
 * 0 when the open panel takes a new stage: the chosen card stood wholly beside it and stands so again (any part under it moves).
 */
export function cameraBesidePanel(camera: Camera, rect: Rect, panel: PanelSpan | undefined, gap: number = PANEL_GAP, least = 0.5): Camera | undefined {
  if (!panel || panel.inner <= 0 || coveredByPanel(camera, rect, panel) <= least) return undefined;
  const z = camera.zoom;
  let x: number;
  if (panel.edge === 'left') x = rect.x - (panel.inner + gap) / z;
  else if (rect.width * z > panel.inner - 2 * gap) x = rect.x - gap / z;
  else x = rect.x + rect.width - (panel.inner - gap) / z;
  return { x, y: camera.y, zoom: z };
}

/**
 * Least zoom at which the start view still fits every card (r12fs/fs10 requirement 5, analysis vorschau-pinnwand.md (b)): the
 * phone 0.9 (the full level, text readable and tickable), from 768 px 0.67 (14-px text ≥ 9.4 px on the screen).
 */
export const START_FIT_MIN = { phone: 0.9, wide: 0.67 } as const;
/** Zoom of the start view when the fit is smaller: the phone 100 %, from 768 px 80 %. */
export const START_ZOOM = { phone: 1, wide: 0.8 } as const;
/** Free space at the start view's left edge (the phone: also above the cards), screen px: the phone's gutter, else FIT_PADDING. */
export const START_MARGIN = { phone: 16, wide: FIT_PADDING } as const;
/**
 * Free space above the cards of the start view, screen px (r13-gk2, SPEZ §6.1): from 768 px the island of the pinboards stands in
 * the area's top-left corner – the first card starts below it (FIT_ISLANDS.top); the phone has no island there.
 */
export const START_TOP = { phone: START_MARGIN.phone, wide: FIT_ISLANDS.top } as const;

/**
 * The camera of a pinboard's first visit and after a rebuild of the data (requirement 5): „Einpassen“ (fitAll between the
 * islands, FIT_ISLANDS – the camera of the command itself) when it reaches START_FIT_MIN, else START_ZOOM at the cards' top-left
 * corner with START_MARGIN and START_TOP – reading starts top left (centring the axis that fits would leave the phone's first
 * screen half empty above the cards). A remembered view stays as it is. The zoom follows the area's width (phone = narrower than
 * BREAKPOINT_TABLET: the room across for the text); the margins follow the operation (`phone`, r14-fo R14-FO-B2): in the phone's
 * operation (isPhoneLayout, also the iPhone across, 844 × 390) the islands stand at the bottom, none at the top-left corner – the
 * cards begin START_MARGIN.phone below the top as on the phone upright (before: 70 px for an island that is not there). Without
 * `phone` it is the width's rule.
 */
export function startCamera(rects: readonly Rect[], size: Size, phone: boolean = size.width < BREAKPOINT_TABLET): Camera {
  const fit = fitAll(rects, size, FIT_ISLANDS);
  const bounds = boundsOf(rects);
  const key = size.width < BREAKPOINT_TABLET ? 'phone' : 'wide';
  if (!bounds || fit.zoom >= START_FIT_MIN[key]) return fit;
  const zoom = START_ZOOM[key];
  const edge = phone ? 'phone' : key;
  return { x: bounds.x - START_MARGIN[edge] / zoom, y: bounds.y - START_TOP[edge] / zoom, zoom };
}

/**
 * r13-u3 requirement 4 (N061 V349, RA h) 4.): writing in a card wants readable text – its letters on the screen at least
 * WRITE_TEXT_MIN px; smaller, the camera flies the card to 100 %. r13-g1 (G1-E2; N098 V421): no
 * upper bound any more – who zoomed in reads and writes large (the former WRITE_TEXT_MAX of 24 px was the Leitung's suggestion).
 */
export const WRITE_TEXT_MIN = 12;

/**
 * The camera when writing starts in a card whose text is `fontSize` world px high (r13-u3 requirement 4, r13-g1): unchanged (the
 * same object) while the text on the screen is at least WRITE_TEXT_MIN px; else 100 % about the screen point `at` (where it was
 * clicked: the line under the pointer stays under it; without a point the card's centre), then the least move that shows the card
 * when it fits the view (cameraShowing). At the end of the writing the camera stays where it is.
 */
export function cameraForWriting(camera: Camera, size: Size, rect: Rect, fontSize: number, at?: { x: number; y: number }): Camera {
  if (fontSize * camera.zoom >= WRITE_TEXT_MIN) return camera;
  const fixed = at ?? { x: (rect.x + rect.width / 2 - camera.x) * camera.zoom, y: (rect.y + rect.height / 2 - camera.y) * camera.zoom };
  const near = zoomAt(camera, fixed, 1);
  const fits = rect.width + (2 * SHOW_MARGIN) / near.zoom <= size.width / near.zoom && rect.height + (2 * SHOW_MARGIN) / near.zoom <= size.height / near.zoom;
  return fits ? cameraShowing(near, size, rect) : near;
}

/** Room kept between the writing line and the edge of what is visible (the on-screen keyboard's top, the view's bottom), screen px. */
export const WRITE_LINE_MARGIN = 24;

/**
 * r13-u3 requirement 4 (iPad: „die Kamera folgt der Schreibzeile über der Bildschirmtastatur“): the camera that keeps the writing
 * line – `line`, its top and bottom in the area's screen px – inside the visible band [`top`, `bottom`] (screen px of the area;
 * `bottom` is the keyboard's top while it shows) with `margin` around it: the least vertical move, the zoom stays. Unchanged (the
 * same object) when the line is in the band already; a band lower than the line keeps the line's top in view.
 */
export function cameraFollowingLine(camera: Camera, line: { top: number; bottom: number }, top: number, bottom: number, margin: number = WRITE_LINE_MARGIN): Camera {
  let dy = 0;
  if (line.bottom + margin > bottom) dy = line.bottom + margin - bottom;
  if (line.top - dy - margin < top) dy = line.top - margin - top;
  if (Math.abs(dy) < 0.5) return camera;
  return { x: camera.x, y: camera.y + dy / camera.zoom, zoom: camera.zoom };
}

/**
 * r14-gl6 Nachbesserung (R14-GL6-G1, G2; N378 with his picture of a high note at the area's top): the camera that gives the
 * floating toolbar of a card written in its room above the card, so it never lies on the card's text, its edge or its ring.
 * `cardTop` the card's top and `line` the caret's line, in the area's screen px (0 = the area's top); `room` the room the toolbar
 * needs above the card (cardTap toolbarRoom). A card whose top lies higher than `room` but not more than `room` above the area's
 * top moves down to `room` – the least vertical move, at most twice the toolbar's room, the zoom stays – if the caret's line then
 * stays `margin` above `bottom`. Unchanged (the same object) otherwise: a card whose top lies further out keeps the toolbar docked
 * at the area's top (the caret's line kept below it, cameraFollowingLine).
 */
export function cameraWithToolbarRoom(camera: Camera, cardTop: number, line: { top: number; bottom: number }, room: number, bottom: number, margin: number = WRITE_LINE_MARGIN): Camera {
  if (cardTop >= room - 0.5 || cardTop < -room) return camera;
  const dy = room - cardTop;
  if (line.bottom + dy + margin > bottom) return camera;
  return { x: camera.x, y: camera.y - dy / camera.zoom, zoom: camera.zoom };
}

/**
 * r14-gl5 Sammelrunde (R14-GL6-B10; N378): the native writing camera – the caret's line is not
 * known there, the card stands for it. The card (`top` and `height`, the area's screen px) is kept above `bottom` (the keyboard's
 * top, else the area's bottom) as before (cameraFollowingLine), and where the floating toolbar is drawn (`room` > 0, Android) the
 * card's top then gets the toolbar's room as on the web (cameraWithToolbarRoom; its first line `line` px high must stay above
 * `bottom`). Unchanged (the same object) when nothing moves.
 */
export function cameraForWritingCard(camera: Camera, card: { top: number; height: number }, bottom: number, room: number, line: number): Camera {
  const next = cameraFollowingLine(camera, { top: card.top, bottom: card.top + card.height }, 0, bottom);
  if (room <= 0) return next;
  const shift = (next.y - camera.y) * camera.zoom;
  const top = card.top - shift;
  return cameraWithToolbarRoom(next, top, { top, bottom: top + line }, room, bottom);
}
