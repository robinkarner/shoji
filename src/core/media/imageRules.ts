// Rules for making an image smaller before it is stored (r13-s6 requirement 3, DMG conclusions 2, MZD conclusion 3). Pure: the
// platform decodes, draws and encodes (web: canvas, native: expo-image-manipulator later) and asks here what to do.
//
// - Input: an image up to IMAGE_INPUT_MAX_BYTES; SVG is refused (a vector file is no photo – drawing it would need a sanitizer).
// - Stored: long edge ≤ IMAGE_MAX_EDGE_PX, never enlarged. JPEG at IMAGE_JPEG_QUALITY; if the JPEG is over IMAGE_MAX_BYTES, lower
//   qualities follow (JPEG_FALLBACK_QUALITIES). An image with transparency stays PNG while that PNG keeps IMAGE_MAX_BYTES (a JPEG
//   would put a background behind it); otherwise a JPEG on white. An opaque PNG (screenshots, diagrams) stays PNG when the PNG is
//   smaller than the JPEG (lossless and smaller is better on both counts). Every image is encoded anew: no camera data (place,
//   device) travels with it.
// - Preview: long edge ≤ IMAGE_PREVIEW_EDGE_PX in the stored image's format; none when the stored image is no larger.

import { IMAGE_INPUT_MAX_BYTES, IMAGE_JPEG_QUALITY, IMAGE_MAX_BYTES, IMAGE_MAX_EDGE_PX, IMAGE_PREVIEW_EDGE_PX } from '../domain/limits';

export interface ImageSize {
  width: number;
  height: number;
}

/** The size that fits `size` into a square of `maxEdge` (aspect kept, never larger than it is, at least 1 px each way). */
export function fitWithin(size: ImageSize, maxEdge: number): ImageSize {
  const w = Math.max(1, Math.round(size.width));
  const h = Math.max(1, Math.round(size.height));
  const long = Math.max(w, h);
  if (long <= maxEdge) return { width: w, height: h };
  const scale = maxEdge / long;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Size of the stored image. */
export function storedSize(size: ImageSize): ImageSize {
  return fitWithin(size, IMAGE_MAX_EDGE_PX);
}

/** Size of the preview, or undefined when the stored image is no larger than a preview (it is its own preview then). */
export function previewSize(stored: ImageSize): ImageSize | undefined {
  return Math.max(stored.width, stored.height) > IMAGE_PREVIEW_EDGE_PX ? fitWithin(stored, IMAGE_PREVIEW_EDGE_PX) : undefined;
}

/** Image types that may carry transparency (only these are scanned for it). */
const ALPHA_TYPES = new Set(['image/png', 'image/webp', 'image/gif', 'image/avif']);

export function mayHaveAlpha(mime: string): boolean {
  return ALPHA_TYPES.has(mime.toLowerCase());
}

/** Why an input is refused (German, for the toast). */
export type ImageRefusal = { reason: 'too-large' | 'not-image' | 'svg' | 'unreadable'; message: string };

export const IMAGE_REFUSAL_TEXT: Readonly<Record<ImageRefusal['reason'], string>> = {
  'too-large': `Bild zu groß (höchstens ${Math.round(IMAGE_INPUT_MAX_BYTES / 1_000_000)} MB)`,
  'not-image': 'Keine Bilddatei',
  svg: 'SVG-Bilder werden noch nicht unterstützt',
  unreadable: 'Bild konnte nicht gelesen werden',
};

const refusal = (reason: ImageRefusal['reason']): ImageRefusal => ({ reason, message: IMAGE_REFUSAL_TEXT[reason] });

/**
 * May this input be made into a medium? By its size and type (an empty type counts as an image: some systems give none for a
 * pasted picture – decoding decides then). undefined = yes.
 */
export function checkImageInput(bytes: number, mime: string): ImageRefusal | undefined {
  const type = mime.toLowerCase();
  if (type === 'image/svg+xml') return refusal('svg');
  if (type !== '' && !type.startsWith('image/')) return refusal('not-image');
  if (bytes > IMAGE_INPUT_MAX_BYTES) return refusal('too-large');
  return undefined;
}

/** A refusal for an image the platform could not decode. */
export function unreadableImage(): ImageRefusal {
  return refusal('unreadable');
}

/** JPEG qualities tried in order while the JPEG stays over IMAGE_MAX_BYTES (the last one is kept whatever its size). */
export const JPEG_FALLBACK_QUALITIES: readonly number[] = [IMAGE_JPEG_QUALITY, 0.7, 0.6];

export type StoredMime = 'image/jpeg' | 'image/png';

/** One encoding made so far. */
export interface Encoded {
  mime: StoredMime;
  bytes: number;
  quality?: number;
}

/** The next encoding to make, given those made so far; undefined = done (pickEncoding chooses among them). */
export type EncodeStep = { mime: StoredMime; quality?: number; onWhite?: boolean };

/**
 * The next encoding to try (r13-s6 requirement 3): with transparency PNG first, a JPEG on white only when the PNG is over
 * IMAGE_MAX_BYTES; without, JPEG at the fallback qualities while over the limit, and for a PNG source the PNG as well.
 */
export function nextEncoding(hasAlpha: boolean, sourceMime: string, made: readonly Encoded[]): EncodeStep | undefined {
  const png = made.find((e) => e.mime === 'image/png');
  const jpegs = made.filter((e) => e.mime === 'image/jpeg');
  if (hasAlpha) {
    if (!png) return { mime: 'image/png' };
    if (png.bytes <= IMAGE_MAX_BYTES) return undefined;
    return nextJpeg(jpegs, true);
  }
  const jpeg = nextJpeg(jpegs, false);
  if (jpeg) return jpeg;
  if (sourceMime.toLowerCase() === 'image/png' && !png) return { mime: 'image/png' };
  return undefined;
}

function nextJpeg(jpegs: readonly Encoded[], onWhite: boolean): EncodeStep | undefined {
  if (jpegs.length === 0) return { mime: 'image/jpeg', quality: JPEG_FALLBACK_QUALITIES[0], ...(onWhite ? { onWhite } : {}) };
  const last = jpegs[jpegs.length - 1];
  if (last.bytes <= IMAGE_MAX_BYTES || jpegs.length >= JPEG_FALLBACK_QUALITIES.length) return undefined;
  return { mime: 'image/jpeg', quality: JPEG_FALLBACK_QUALITIES[jpegs.length], ...(onWhite ? { onWhite } : {}) };
}

/** Which of the encodings made is stored (index into `made`). */
export function pickEncoding(hasAlpha: boolean, made: readonly Encoded[]): number {
  if (made.length === 0) throw new Error('keine Kodierung');
  const pngAt = made.findIndex((e) => e.mime === 'image/png');
  if (hasAlpha && pngAt >= 0 && made[pngAt].bytes <= IMAGE_MAX_BYTES) return pngAt;
  const lastJpegAt = made.map((e) => e.mime).lastIndexOf('image/jpeg');
  if (hasAlpha) return lastJpegAt >= 0 ? lastJpegAt : pngAt;
  // opaque: the smallest PNG beats the JPEG (lossless); otherwise the last JPEG (the one within the limit, or the lowest quality)
  if (pngAt >= 0 && lastJpegAt >= 0 && made[pngAt].bytes < made[lastJpegAt].bytes) return pngAt;
  return lastJpegAt >= 0 ? lastJpegAt : pngAt;
}

/** The preview is encoded like the stored image: PNG stays PNG (transparency), else JPEG at the stored quality. */
export function previewEncoding(stored: Encoded): EncodeStep {
  return stored.mime === 'image/png' ? { mime: 'image/png' } : { mime: 'image/jpeg', quality: IMAGE_JPEG_QUALITY };
}
