// Making an image smaller on iOS/Android (r13-s6 requirement 3) over expo-image-manipulator (the contextual API of SDK 57): load
// the picked file, read its size, resize to the stored size, encode by the rules of src/core/media/imageRules.ts (JPEG 0.8, lower
// qualities while over 2 MB; a PNG source also as PNG, the smaller kept), and a 512-px preview. The manipulator writes each result
// to the cache folder; its bytes are read and the files removed. Transparency cannot be read natively without decoding the pixels
// in JS, so a type that may carry it (PNG, WebP, GIF) counts as transparent – it stays PNG while that keeps 2 MB (never a black
// background). Every image is encoded anew: no camera data travels with it. The modules are loaded on first use – a build
// without them fails only here. Plus the system's file dialog for images. The web takes imageProcess.web.ts.

import { extensionOf, mimeOfExtension } from '@/core/media/assets';
import {
  checkImageInput,
  type Encoded,
  type ImageRefusal,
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

type Manipulator = typeof import('expo-image-manipulator');
type FileSystem = typeof import('expo-file-system');
type ImageRef = import('expo-image-manipulator').ImageRef;

let manipulatorModule: Manipulator | undefined;
let fsModule: FileSystem | undefined;

function manipulator(): Manipulator {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  if (!manipulatorModule) manipulatorModule = require('expo-image-manipulator') as Manipulator;
  return manipulatorModule;
}

function fileSystem(): FileSystem {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  if (!fsModule) fsModule = require('expo-file-system') as FileSystem;
  return fsModule;
}

/** Natively images are made smaller with expo-image-manipulator. */
export const canProcessImages = true;

/** Remove a file the manipulator or this module wrote to the cache (tidying up is optional: the system empties the cache). */
function removeFile(uri: string): void {
  try {
    const { File } = fileSystem();
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // the cache is the system's
  }
}

/** One encoding of a rendered image: its bytes and type (the manipulator's file read and removed). */
async function save(ref: ImageRef, mime: StoredMime, quality?: number): Promise<{ data: Uint8Array; mime: StoredMime }> {
  const { SaveFormat } = manipulator();
  const out = await ref.saveAsync({ format: mime === 'image/png' ? SaveFormat.PNG : SaveFormat.JPEG, ...(quality !== undefined ? { compress: quality } : {}) });
  try {
    const { File } = fileSystem();
    return { data: await new File(out.uri).bytes(), mime };
  } finally {
    removeFile(out.uri);
  }
}

/** The input as a file address with its type and size; `temp` = written here, removed after use. */
async function fileOf(input: ImageSourceInput): Promise<{ uri: string; mime: string; size: number; temp: boolean } | undefined> {
  const { File, Paths } = fileSystem();
  if ('uri' in input) {
    const file = new File(input.uri);
    const ext = (input.name ?? input.uri).split('.').pop() ?? '';
    return { uri: input.uri, mime: (input.mime ?? mimeOfExtension(ext) ?? '').toLowerCase(), size: input.size ?? file.size ?? 0, temp: false };
  }
  if ('bytes' in input) {
    // r13-rb1 (N191): a neutral name – the file lives only while the image is processed (temp)
    const file = new File(Paths.cache, `bild-${Date.now()}-${Math.random().toString(36).slice(2)}.${extensionOf(input.mime)}`);
    file.write(input.bytes);
    return { uri: file.uri, mime: input.mime.toLowerCase(), size: input.bytes.byteLength, temp: true };
  }
  return undefined;
}

/** Natively nothing is decoded ahead (r13-g15: the placeholders are the web's; the app keeps its way „Bild einfügen …“). */
export const canDecodeAhead = false;

/** r13-g15: the web's early decoding – natively none (the size comes with the processing). */
export async function decodeImage(_input: ImageSourceInput): Promise<DecodedImage | undefined> {
  return undefined;
}

/** r13-g15: the picture of a web placeholder – natively there are none. */
export async function shownImageUrl(_input: ImageSourceInput, _decoded: DecodedImage | undefined): Promise<string | undefined> {
  return undefined;
}

/** The stored image and its preview of one input, or why it is refused (`decoded`: the web's early decoding, never natively). */
export async function processImage(input: ImageSourceInput, decoded?: DecodedImage): Promise<ProcessedImage | ImageRefusal> {
  decoded?.close();
  const file = await fileOf(input).catch(() => undefined);
  if (!file) return unreadableImage();
  try {
    const refused = checkImageInput(file.size, file.mime);
    if (refused) return refused;
    const { ImageManipulator } = manipulator();
    const context = ImageManipulator.manipulate(file.uri);
    const original = await context.renderAsync();
    const size = storedSize({ width: original.width, height: original.height });
    const stored = size.width === original.width && size.height === original.height ? original : await context.resize(size).renderAsync();
    const alpha = mayHaveAlpha(file.mime);
    const made: (Encoded & { data: Uint8Array })[] = [];
    for (let step = nextEncoding(alpha, file.mime, made); step; step = nextEncoding(alpha, file.mime, made)) {
      const out = await save(stored, step.mime, step.quality);
      made.push({ mime: out.mime, bytes: out.data.byteLength, quality: step.quality, data: out.data });
    }
    const chosen = made[pickEncoding(alpha, made)];
    const pSize = previewSize(size);
    let preview: EncodedImage | undefined;
    if (pSize) {
      const step = previewEncoding(chosen);
      const small = await context.reset().resize(pSize).renderAsync();
      const out = await save(small, step.mime, step.quality);
      preview = { bytes: out.data, mime: out.mime, ...pSize };
    }
    return { stored: { bytes: chosen.data, mime: chosen.mime, ...size }, ...(preview ? { preview } : {}), original: { bytes: file.size, mime: file.mime } };
  } catch {
    return unreadableImage();
  } finally {
    if (file.temp || 'uri' in input) removeFile(file.uri);
  }
}

/** The 512-px preview of a stored image an import brought; undefined when no larger than a preview or not decodable. */
export async function makePreview(bytes: Uint8Array, mime: string): Promise<EncodedImage | undefined> {
  const file = await fileOf({ bytes, mime }).catch(() => undefined);
  if (!file) return undefined;
  try {
    const { ImageManipulator } = manipulator();
    const context = ImageManipulator.manipulate(file.uri);
    const original = await context.renderAsync();
    const pSize = previewSize({ width: original.width, height: original.height });
    if (!pSize) return undefined;
    const step = previewEncoding({ mime: mime === 'image/png' ? 'image/png' : 'image/jpeg', bytes: bytes.byteLength });
    const out = await save(await context.resize(pSize).renderAsync(), step.mime, step.quality);
    return { bytes: out.data, mime: out.mime, ...pSize };
  } catch {
    return undefined;
  } finally {
    removeFile(file.uri);
  }
}

type DocumentPicker = typeof import('expo-document-picker');

/** The system's file dialog for images (several at once), copied to the cache: their addresses; [] = cancelled. */
export async function pickImages(): Promise<ImageSourceInput[]> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const picker = require('expo-document-picker') as DocumentPicker;
  const result = await picker.getDocumentAsync({ type: ['image/*'], copyToCacheDirectory: true, multiple: true });
  if (result.canceled) return [];
  return result.assets.map((a) => ({ uri: a.uri, name: a.name, ...(a.mimeType ? { mime: a.mimeType } : {}), ...(a.size !== undefined ? { size: a.size } : {}) }));
}
