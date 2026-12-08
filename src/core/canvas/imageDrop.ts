// Pictures onto the pinboard (r13-g15; Robin N083 V391, N097 V417 „Einfügen und Hineinziehen (Empfehlung)“): where the row of new
// image cards lies (G15-E1: the middle of the row at the pointer, 24 apart, tops aligned, on the 8-px grid) – one rule for the
// placeholders and for the cards that take their places (G15-E2) –, the middle of the free area beside an open details panel (a
// paste without a pointer over the surface), which drags the window guard takes (G15-E4), which file drags come from a web page
// (G15-E5) and whether a pasted text only names an image file (G15-E6). Pure TypeScript, deterministic.

import { storedSize } from '../media/imageRules';
import { IMAGE_CARD_GAP, imageCardSize } from './autoSize';
import type { PanelSpan } from './camera';
import { snapToGrid } from './cardRules';
import type { Point, Rect, Size } from './geometry';

/**
 * Size of the image card a picture of `decoded` size becomes (world units): it is made smaller the same way before it is stored
 * (storedSize), and the card's size follows from the stored size (imageCardSize) – so the placeholder, sized before the picture is
 * stored, and the card agree to the pixel. Without a size (the browser cannot decode the file) 320 × 240.
 */
export function newImageCardSize(decoded: Size | undefined): Size {
  return imageCardSize(decoded ? storedSize(decoded) : undefined);
}

/**
 * The rectangles of a row of new image cards about `centre` (world units, G15-E1): side by side in the given order with `gap`
 * between them, the row's middle at the centre, its top half the tallest card above it – one card's middle lies at the centre –,
 * each corner on the grid (newCard snaps the same way, so the card keeps the rectangle).
 */
export function imageRow(centre: Point, sizes: readonly Size[], gap: number = IMAGE_CARD_GAP): Rect[] {
  if (sizes.length === 0) return [];
  const total = sizes.reduce((sum, s) => sum + s.width, 0) + gap * (sizes.length - 1);
  const tallest = Math.max(...sizes.map((s) => s.height));
  const y = snapToGrid(centre.y - tallest / 2);
  let x = snapToGrid(centre.x - total / 2);
  return sizes.map((s) => {
    const rect = { x, y, width: s.width, height: s.height };
    x = snapToGrid(x + s.width + gap);
    return rect;
  });
}

/**
 * The middle of the surface's free area (screen px of the surface): beside an open details panel – on the side away from the edge
 * it stands at (since r13-g7 the right) –, without one the middle of the view.
 */
export function freeAreaCentre(size: Size, panel: PanelSpan | undefined): Point {
  const y = size.height / 2;
  if (!panel || panel.inner <= 0 || panel.inner >= size.width) return { x: size.width / 2, y };
  return { x: panel.edge === 'left' ? (panel.inner + size.width) / 2 : panel.inner / 2, y };
}

/** Does a drag carry files (the type list of its DataTransfer)? */
export function carriesFiles(types: readonly string[]): boolean {
  return types.includes('Files');
}

/**
 * A file drag that comes from a web page (G15-E5): Chrome sends a picture dragged out of a page as a file together with its address
 * (`text/uri-list`) and its HTML; a file from the system's explorer comes alone.
 */
export function fromWebPage(types: readonly string[]): boolean {
  return carriesFiles(types) && (types.includes('text/uri-list') || types.includes('text/html'));
}

/**
 * G15-E5 (deviation from the register text V417 „nicht direkt aus dem Browser“, suggestion of the Leitung, not confirmed): a real
 * picture file a drag out of a web page brings along is taken like any file – the app never loads an address. `false` switches that
 * off (such a drag then does nothing).
 */
export const TAKE_WEB_PAGE_FILES = true;

/** Does the pinboard take the files of this drag (a drop on its surface)? */
export function takesDroppedFiles(types: readonly string[]): boolean {
  return carriesFiles(types) && (TAKE_WEB_PAGE_FILES || !fromWebPage(types));
}

/**
 * The window guard (G15-E4, web, every view): does it take a drag that nothing in the page took (no field, not the surface)? Files
 * always – Chrome would otherwise open the file in place of the app; links and text everywhere but over a field (an input, a text
 * area, an editable element), where the browser itself puts them into the field as before.
 */
export function guardsDrag(types: readonly string[], overEditable: boolean): boolean {
  if (carriesFiles(types)) return true;
  return !overEditable;
}

/** Endings of picture files (a file without a type, a pasted name or path; G15-E6 plus HEIF and AVIF). */
export const IMAGE_FILE_ENDINGS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp', 'avif'] as const;

const ENDING = new RegExp(`[^\\\\/.]\\.(${IMAGE_FILE_ENDINGS.join('|')})$`, 'i');

/** Is `name` the name of a picture file by its ending (a stem before it)? */
export function isImageFileName(name: string | undefined): boolean {
  return !!name && ENDING.test(name.trim());
}

/**
 * G15-E6: does a pasted text only name or point at a picture file – what Chrome may bring when a file copied in the explorer is
 * pasted (one line, an image ending; „Als Pfad kopieren“ adds quotes)? A web address is a link, not a copied file (it stays a
 * note).
 */
export function namesImageFile(text: string | undefined): boolean {
  if (!text) return false;
  let t = text.trim();
  if (t.length === 0 || t.length > 1024 || /[\r\n]/.test(t)) return false;
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) t = t.slice(1, -1).trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t) && !/^file:\/\//i.test(t)) return false;
  return isImageFileName(t);
}

/** The toast for a pasted file name (G15-E6, German UI). */
export const COPIED_FILE_NOTICE = 'Kopierte Dateien kommen im Browser nicht an – zieh das Bild hinein';
