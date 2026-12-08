// Media bytes in the web (r13-s6 requirement 2): their own Dexie database ASSET_DB_NAME with one store – the main database
// DB_NAME never holds a byte of a medium, so its upgrades and the backup before them stay small. One row per medium and
// variant, the bytes as an ArrayBuffer with their MIME type (not a Blob: Safari has lost Blobs stored in IndexedDB, DMG-17;
// assumption, to be checked on the iPad). Opened lazily on first use (never at module scope: the static export runs in Node).

import { Dexie, type EntityTable } from 'dexie';

import type { Id } from '@/core/domain/types';

import { ASSET_DB_NAME, type AssetByteStore, type AssetVariant, type StoredBytes } from './types';

interface BytesRow {
  /** `<id>|<variant>` */
  key: string;
  id: Id;
  variant: AssetVariant;
  mime: string;
  data: ArrayBuffer;
  size: number;
  at: number;
}

class AssetDb extends Dexie {
  bytes!: EntityTable<BytesRow, 'key'>;

  constructor(name: string) {
    super(name);
    // one version for good: this database is never lifted (a later need gets a new store beside it)
    this.version(1).stores({ bytes: 'key, id' });
  }
}

const keyOf = (id: Id, variant: AssetVariant) => `${id}|${variant}`;

/** A copy of exactly these bytes as its own ArrayBuffer (a view into a larger buffer would store the whole buffer). */
function ownBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer ? bytes.buffer : bytes.slice().buffer;
}

/** The store over the database `name`, opened on first use (tests use their own names; the app ASSET_DB_NAME). */
export function createAssetStore(name: string = ASSET_DB_NAME): AssetByteStore {
  let own: AssetDb | undefined;
  const db = () => (own ??= new AssetDb(name));
  return {
    async put(id, variant, bytes, mime) {
      await db().bytes.put({ key: keyOf(id, variant), id, variant, mime, data: ownBuffer(bytes), size: bytes.byteLength, at: Date.now() });
    },
    async get(id, variant): Promise<StoredBytes | undefined> {
      const row = await db().bytes.get(keyOf(id, variant));
      return row ? { bytes: new Uint8Array(row.data), mime: row.mime } : undefined;
    },
    async has(id, variant) {
      return (await db().bytes.where(':id').equals(keyOf(id, variant)).count()) > 0;
    },
    async remove(id) {
      await db().bytes.where('id').equals(id).delete();
    },
    async inventory() {
      // keys only (IDBObjectStore.getAllKeys): the bytes of hundreds of pictures are never read for a count
      const keys = (await db().bytes.toCollection().primaryKeys()) as string[];
      return keys.flatMap((key) => {
        const at = key.lastIndexOf('|');
        const variant = key.slice(at + 1);
        return at > 0 && (variant === 'full' || variant === 'preview') ? [{ id: key.slice(0, at), variant }] : [];
      });
    },
  };
}

/** Object URLs made so far (one per medium and variant for the page's life: the reader asks again on every text change). */
const urls = new Map<string, Promise<string | undefined>>();

const appStore = createAssetStore();

/** The app's store; removing a medium also frees its addresses (the cleanup). */
export const assetStore: AssetByteStore = {
  ...appStore,
  async remove(id) {
    await appStore.remove(id);
    for (const variant of ['full', 'preview'] as const) {
      const key = keyOf(id, variant);
      const known = urls.get(key);
      urls.delete(key);
      void known?.then((url) => url && URL.revokeObjectURL(url));
    }
  },
};

/**
 * r13-sr1 requirement 3 (R13-S-REST e, ADR 0016 point 7): frees the `blob:` address of every medium not in `keep` – after an
 * import nothing shows those pictures any more, yet the browser held their bytes until the cleanup, 30 days on. The bytes stay
 * in the store; a reader that needs one again gets a new address. The number of addresses freed.
 */
export function releaseAssetUrls(keep: ReadonlySet<Id>): number {
  let freed = 0;
  for (const [key, known] of [...urls]) {
    if (keep.has(key.slice(0, key.lastIndexOf('|')))) continue;
    urls.delete(key);
    freed++;
    void known.then((url) => url && URL.revokeObjectURL(url));
  }
  return freed;
}

/**
 * `blob:` address of a stored medium for the reader, or undefined when this device does not have it (then asked again next time:
 * the bytes may arrive by sync). Kept for the page's life – the browser holds the bytes behind each address (a preview some 30 kB,
 * a stored image up to 2 MB) – and freed when the cleanup removes the medium or an import leaves it unused (releaseAssetUrls).
 */
export function assetUrl(id: Id, variant: AssetVariant): Promise<string | undefined> {
  const key = keyOf(id, variant);
  const known = urls.get(key);
  if (known) return known;
  const made = assetStore.get(id, variant).then((stored) => {
    if (!stored) {
      urls.delete(key);
      return undefined;
    }
    return URL.createObjectURL(new Blob([stored.bytes as Uint8Array<ArrayBuffer>], { type: stored.mime }));
  });
  urls.set(key, made);
  return made;
}
