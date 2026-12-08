// A device on the store path with its media (r13-st1): StoreDevice (syncStoreDevice.ts – the steps of syncStore.runWithBase and
// finish) plus the media phase the store runs after a run (syncStore.syncMedia → syncAssetFiles): own variants up, the eager
// variant of every record down into the device's own byte store. A run that waits (iCloud: a file not here yet) returns
// undefined and applies nothing, as the app's run ends with the problem 'waiting'. A restart keeps the database, the flags and the
// byte store (the platform's own store), nothing else. Used by the long run (syncLanglauf.test.ts) and the generator of the frozen
// folder (tests/fixtures/sync/erzeugen.ts).
import { ASSET_SYNC_FILE_MAX_CHARS } from '../../src/core/domain/limits';
import type { Asset } from '../../src/core/domain/types';
import { assetIdOf } from '../../src/core/media/assets';
import { type AssetCipher, assetFileKey, type LocalAssetBytes, syncAssetFiles } from '../../src/core/sync/assetFiles';
import type { SyncOptions, SyncResult } from '../../src/core/sync/engine';
import { FileStoreError } from '../../src/core/sync/fileStore';
import type { SyncData } from '../../src/core/sync/schema';
import type { SyncTransport } from '../../src/core/sync/transport';
import { StoreDevice } from './syncStoreDevice';

/** Seeded randomness (LCG) – a failing case is found again by its seed. */
export function seeded(seed: number): () => number {
  let s = (seed * 2_654_435_761) >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return s / 2 ** 32;
  };
}

export class MediaDevice {
  dev: StoreDevice;
  /** The platform's byte store of this device (assetFileKey → bytes). */
  readonly bytes = new Map<string, Uint8Array>();
  /** Keys this device knows to be in the target (SYNC_FLAGS.mediaUploaded). */
  readonly uploaded = new Set<string>();
  /** Runs that ended waiting for the store. */
  waits = 0;
  restarts = 0;

  constructor(
    id: string,
    transport: SyncTransport,
    readonly assets?: AssetCipher,
  ) {
    this.dev = new StoreDevice(id, transport);
  }

  get id(): string {
    return this.dev.id;
  }

  get data(): SyncData {
    return this.dev.data;
  }

  get results(): SyncResult[] {
    return this.dev.results;
  }

  edit(change: (d: SyncData) => SyncData): void {
    this.dev.edit(change);
  }

  /** An image added on this device: its record (id = hash of the bytes) and its bytes in the own store. */
  addImage(bytes: Uint8Array, at: number, name = 'bild.png'): Asset {
    const asset: Asset = { id: assetIdOf(bytes), kind: 'image', mime: 'image/png', bytes: bytes.length, origin: { source: 'paste', name }, createdAt: at, updatedAt: at };
    this.bytes.set(assetFileKey({ id: asset.id, variant: 'full' }), bytes);
    this.edit((d) => (d.assets.some((a) => a.id === asset.id) ? d : { ...d, assets: [...d.assets, asset] }));
    return asset;
  }

  /** An app restart: the database, the flags and the byte store stay. */
  restart(): void {
    this.dev = this.dev.restarted();
    this.restarts++;
  }

  private local(): LocalAssetBytes {
    return {
      has: async (ref) => this.bytes.has(assetFileKey(ref)),
      get: async (ref) => this.bytes.get(assetFileKey(ref)),
      put: async (ref, b) => void this.bytes.set(assetFileKey(ref), b),
    };
  }

  /** One run as the app makes it, then the media phase; undefined = it waited for the store (nothing applied, nothing written). */
  async sync(now: number, options: SyncOptions & { noSnapshot?: boolean } = {}): Promise<SyncResult | undefined> {
    let r: SyncResult;
    try {
      r = await this.dev.sync(now, options);
    } catch (e) {
      if (e instanceof FileStoreError && e.kind === 'waiting') {
        this.waits++;
        return undefined;
      }
      throw e;
    }
    if (r.waiting) {
      this.waits++;
      return undefined;
    }
    if (!options.readOnly) await this.media();
    return r;
  }

  /** The media phase (syncStore.syncMedia): a store error ends it quietly, the next run goes on. */
  async media(): Promise<void> {
    const t = this.dev.transport;
    if (!this.assets || !t.readAsset || !t.writeAsset || this.data.assets.length === 0) return;
    try {
      const r = await syncAssetFiles({
        records: this.data.assets,
        transport: { readAsset: t.readAsset.bind(t), writeAsset: t.writeAsset.bind(t) },
        cipher: this.assets,
        uploaded: this.uploaded,
        local: this.local(),
        maxChars: ASSET_SYNC_FILE_MAX_CHARS,
      });
      for (const k of r.uploaded) this.uploaded.add(k);
    } catch (e) {
      if (!(e instanceof FileStoreError)) throw e;
    }
  }
}
