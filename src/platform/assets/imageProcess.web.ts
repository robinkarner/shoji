// Making an image smaller in the web (r13-s6 requirement 3): decode with createImageBitmap (orientation from the file), draw on a
// canvas at the stored size, encode by the rules of src/core/media/imageRules.ts (JPEG 0.8, PNG for transparency or when
// smaller), and a preview of 512 px. Every image is encoded anew – camera data (place, device) never travels with it. The type
// the browser actually produced is checked (MZD conclusion 3): a browser that cannot encode a type gives PNG instead. Plus the
// system's file dialog for images and the preview of a stored image an import brought (its bytes stay as they are).

import {
  checkImageInput,
  type Encoded,
  fitWithin,
  type ImageRefusal,
  type ImageSize,
  mayHaveAlpha,
  nextEncoding,
  pickEncoding,
  previewEncoding,
  previewSize,
  type StoredMime,
  storedSize,
  unreadableImage,
} from '@/core/media/imageRules';

import type { DecodedImage, EncodedImage, ImageSourceInput, ProcessedImage } from './types';

/** The web can make images smaller (canvas). */
export const canProcessImages = true;

function draw(bitmap: ImageBitmap, size: ImageSize, onWhite: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas nicht verfügbar');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (onWhite) {
    // a JPEG has no transparency: what was see-through becomes white, not black
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, size.width, size.height);
  }
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  return canvas;
}

/** Is any pixel not fully opaque? (only asked for types that can carry transparency) */
function hasTransparency(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

async function encode(canvas: HTMLCanvasElement, mime: StoredMime, quality?: number): Promise<{ data: Uint8Array; mime: StoredMime }> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  if (!blob) throw new Error('Kodieren fehlgeschlagen');
  const actual = blob.type === 'image/jpeg' || blob.type === 'image/png' ? blob.type : undefined;
  if (!actual) throw new Error(`Unerwarteter Bildtyp ${blob.type}`);
  return { data: new Uint8Array(await blob.arrayBuffer()), mime: actual };
}

/** The input as a Blob with its type (a picked file as it is, bytes of an import wrapped). */
function blobOf(input: ImageSourceInput): Blob | undefined {
  if ('blob' in input) return input.blob;
  if ('bytes' in input) return new Blob([input.bytes as Uint8Array<ArrayBuffer>], { type: input.mime });
  return undefined; // a native file address does not occur in the web
}

/** The web decodes ahead: decodeImage gives the size before the picture is made smaller (r13-g15). */
export const canDecodeAhead = true;

/**
 * r13-g15 (G15-E2): the input decoded right away – createImageBitmap with the orientation from the file, as processImage decodes it
 * –, its size for the placeholder and the bitmap to hand on to processImage. undefined when the browser cannot decode it (HEIC).
 */
export async function decodeImage(input: ImageSourceInput): Promise<DecodedImage | undefined> {
  const blob = blobOf(input);
  if (!blob) return undefined;
  try {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    return { width: bitmap.width, height: bitmap.height, handle: bitmap, close: () => bitmap.close() };
  } catch {
    return undefined;
  }
}

/** Long edge of a placeholder's picture (r13-g15): the image card's own preview size – sharp at the card's 320 on a 2× screen. */
const SHOWN_EDGE = 512;

/**
 * r13-g15 (G15-E2): the picture of a placeholder as a local address – the decoded file drawn small (JPEG, PNG for a type that may
 * be see-through), so the browser paints it at once instead of decoding the whole photo again (measured: the whole 4000 × 3000
 * file as the placeholder's picture was painted only after 145–209 ms). Without the bitmap (kept only within the memory budget)
 * the file itself. undefined: nothing to show.
 */
export async function shownImageUrl(input: ImageSourceInput, decoded: DecodedImage | undefined): Promise<string | undefined> {
  const blob = blobOf(input);
  if (!blob || !decoded) return undefined;
  const bitmap = typeof ImageBitmap !== 'undefined' && decoded.handle instanceof ImageBitmap ? decoded.handle : undefined;
  if (!bitmap) return URL.createObjectURL(blob);
  try {
    const alpha = mayHaveAlpha((blob.type || '').toLowerCase());
    const canvas = draw(bitmap, fitWithin({ width: bitmap.width, height: bitmap.height }, SHOWN_EDGE), false);
    const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, alpha ? 'image/png' : 'image/jpeg', 0.85));
    return URL.createObjectURL(small ?? blob);
  } catch {
    return URL.createObjectURL(blob);
  }
}

/**
 * The stored image and its preview of one input, or why it is refused. `decoded` (r13-g15): the bitmap decodeImage made of this
 * input – drawn from instead of decoding the file again; it is closed here whatever the outcome.
 */
export async function processImage(input: ImageSourceInput, decoded?: DecodedImage): Promise<ProcessedImage | ImageRefusal> {
  const ahead = typeof ImageBitmap !== 'undefined' && decoded?.handle instanceof ImageBitmap ? decoded.handle : undefined;
  const blob = blobOf(input);
  const type = (blob?.type || '').toLowerCase();
  const refused = blob ? checkImageInput(blob.size, type) : unreadableImage();
  if (!blob || refused) {
    decoded?.close();
    return refused ?? unreadableImage();
  }
  let bitmap: ImageBitmap;
  if (ahead) bitmap = ahead;
  else {
    decoded?.close();
    try {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      return unreadableImage();
    }
  }
  try {
    const size = storedSize({ width: bitmap.width, height: bitmap.height });
    const canvas = draw(bitmap, size, false);
    const alpha = mayHaveAlpha(type) && hasTransparency(canvas);
    const made: (Encoded & { data: Uint8Array })[] = [];
    for (let step = nextEncoding(alpha, type, made); step; step = nextEncoding(alpha, type, made)) {
      const out = await encode(step.onWhite ? draw(bitmap, size, true) : canvas, step.mime, step.quality);
      made.push({ mime: out.mime, bytes: out.data.byteLength, quality: step.quality, data: out.data });
      // a browser that gave another type than asked: no further steps would change that
      if (out.mime !== step.mime) break;
    }
    const chosen = made[pickEncoding(alpha, made)];
    const pSize = previewSize(size);
    let preview: ProcessedImage['preview'];
    if (pSize) {
      const step = previewEncoding(chosen);
      const out = await encode(draw(bitmap, pSize, step.mime === 'image/jpeg' && alpha), step.mime, step.quality);
      preview = { bytes: out.data, mime: out.mime, ...pSize };
    }
    return { stored: { bytes: chosen.data, mime: chosen.mime, ...size }, ...(preview ? { preview } : {}), original: { bytes: blob.size, mime: type } };
  } catch {
    return unreadableImage();
  } finally {
    bitmap.close();
  }
}

/**
 * The preview of a stored image (an import brings the stored bytes, r13-s6 requirement 7): 512 px in the stored type; undefined
 * when the image is no larger than a preview or cannot be decoded (the reader then shows the stored image).
 */
export async function makePreview(bytes: Uint8Array, mime: string): Promise<EncodedImage | undefined> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }));
  } catch {
    return undefined;
  }
  try {
    const pSize = previewSize({ width: bitmap.width, height: bitmap.height });
    if (!pSize) return undefined;
    const step = previewEncoding({ mime: mime === 'image/png' ? 'image/png' : 'image/jpeg', bytes: bytes.byteLength });
    const out = await encode(draw(bitmap, pSize, false), step.mime, step.quality);
    return { bytes: out.data, mime: out.mime, ...pSize };
  } catch {
    return undefined;
  } finally {
    bitmap.close();
  }
}

/** The system's file dialog for images (a hidden <input type=file>, several at once): the chosen files; [] = cancelled. */
export function pickImages(): Promise<ImageSourceInput[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.style.display = 'none';
    input.dataset.imagepick = '';
    const done = (files: File[]) => {
      input.remove();
      resolve(files.map((blob) => ({ blob, name: blob.name })));
    };
    input.addEventListener('change', () => done(Array.from(input.files ?? [])), { once: true });
    input.addEventListener('cancel', () => done([]), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}
