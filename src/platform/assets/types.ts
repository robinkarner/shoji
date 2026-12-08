// Byte store of the media (r13-s6 requirement 2, ADR 0016): the same surface on both platforms – `assetStore.web.ts` (its own
// IndexedDB `boardy-assets`, apart from the main database: never lifted, never in a backup; bytes as ArrayBuffer with their MIME
// type, never as Blob – Safari loses Blobs in IndexedDB, DMG-17) and `assetStore.ts` (native: files under the documents folder,
// `assets/<id>.<ending>` and `previews/<id>.<ending>`, never SQLite BLOBs). The records about the media (Asset) live in the main
// database; this store only holds what they describe.

import type { Id } from '@/core/domain/types';

/** The full stored image or its preview. */
export type AssetVariant = 'full' | 'preview';

/** Bytes of one medium as stored. */
export interface StoredBytes {
  bytes: Uint8Array;
  mime: string;
}

export interface AssetByteStore {
  /** Store the bytes of a medium (idempotent: the id is their hash, the same id holds the same bytes). */
  put(id: Id, variant: AssetVariant, bytes: Uint8Array, mime: string): Promise<void>;
  /** The bytes, or undefined when this device does not have them. */
  get(id: Id, variant: AssetVariant): Promise<StoredBytes | undefined>;
  has(id: Id, variant: AssetVariant): Promise<boolean>;
  /** Remove both variants (the cleanup decides when; an unknown id is no error). */
  remove(id: Id): Promise<void>;
  /**
   * What this device holds, without reading a byte (Einstellungen › Daten, the cleanup): id and variant of every stored file,
   * with its size where the store knows it cheaply (native files; the web reads only keys – the size comes from the record).
   */
  inventory(): Promise<StoredEntry[]>;
}

/** One stored file of the inventory. */
export interface StoredEntry {
  id: Id;
  variant: AssetVariant;
  size?: number;
}

/** Name of the web database of the media bytes (never the main database DB_NAME). Stored value – never rename it. */
export const ASSET_DB_NAME = 'boardy-assets';

/**
 * An image to make into a medium: the picked, pasted or dropped file (web: a File/Blob with its type), a picked file on the device
 * (native: its `file://` address in the cache, removed after use), or bytes read from an import (a ZIP, a vault, a `data:` link).
 */
export type ImageSourceInput =
  | { blob: Blob; name?: string }
  | { uri: string; name?: string; mime?: string; size?: number }
  | { bytes: Uint8Array; mime: string; name?: string };

/** An encoded image: bytes, type and measures. */
export interface EncodedImage {
  bytes: Uint8Array;
  mime: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
}

/**
 * An input decoded ahead (r13-g15, G15-E2): its size as the file shows it (turned by its orientation, as it will be stored) and,
 * on the web, the decoded picture itself – handed to processImage, so a large photo is decoded once. `close` frees it when it is not
 * handed on.
 */
export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  /** The platform's decoded picture (web: an ImageBitmap). */
  readonly handle: unknown;
  close(): void;
}

/** What processing one input gives (imageProcess): the stored image, its preview (absent: no larger than one), the original. */
export interface ProcessedImage {
  stored: EncodedImage;
  preview?: EncodedImage;
  original: { bytes: number; mime: string };
}
