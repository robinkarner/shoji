// Between the sync and the readers of media (r13-s6 requirements 4 to 6), without either importing the other: the sync registers
// how this session fetches a variant from the target on demand (the stored image when a document is opened – only the previews
// come with every run), and says when bytes arrived; the readers ask for a variant and listen for arrivals, so a placeholder
// „Bild fehlt auf diesem Gerät“ turns into the picture as soon as another device's upload reached this one.

import type { Id } from '@/core/domain/types';
import type { AssetVariant } from '@/platform/assets/types';

type RemoteFetch = (id: Id, variant: AssetVariant, mime: string) => Promise<boolean>;

let remoteFetch: RemoteFetch | undefined;
/** `ids` arrived; 'all' = a way to the target came up – every missing picture may try again. */
type Arrival = ReadonlySet<Id> | 'all';
const listeners = new Set<(arrived: Arrival) => void>();
/** One fetch per variant at a time (several readers of the same picture). */
const inflight = new Map<string, Promise<boolean>>();

/** The sync's way to the target of this session; undefined = none (no target, a plain-text test folder, disconnected). */
export function setRemoteAssetFetch(fetch: RemoteFetch | undefined): void {
  const fresh = fetch !== undefined && remoteFetch === undefined;
  remoteFetch = fetch;
  if (fresh) for (const l of [...listeners]) l('all');
}

export function hasRemoteAssets(): boolean {
  return remoteFetch !== undefined;
}

/** Fetch a variant from the target into this device's store; true = it is here now. Never throws. */
export function fetchRemoteAsset(id: Id, variant: AssetVariant, mime: string): Promise<boolean> {
  const fetch = remoteFetch;
  if (!fetch) return Promise.resolve(false);
  const key = `${variant}:${id}`;
  const running = inflight.get(key);
  if (running) return running;
  const p = fetch(id, variant, mime)
    .catch(() => false)
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Bytes of these media arrived on this device (a sync run, a fetch, an import). */
export function assetBytesArrived(ids: Iterable<Id>): void {
  const set = new Set(ids);
  if (set.size === 0) return;
  for (const l of [...listeners]) l(set);
}

export function onAssetBytesArrived(listener: (arrived: Arrival) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
