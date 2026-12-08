// The stored bytes of the media for a data package (r13-s6 requirement 7, R13-S6-B7, Robin V318 „portabilität“): what this
// device holds goes in as it is; a stored image only the sync target holds – a device that synced but never opened it has the
// preview only (the original comes on opening, requirement 6) – is fetched first, a few at a time, with progress. A picture
// neither here nor in the target stays out; the caller names their number. The result follows the order of the records, whatever
// order the fetches end in. Pure TypeScript: the store and the fetch come in.

import type { Asset, Id } from '../domain/types';

/** Fetches from the sync target at once: a few keep a slow target busy without flooding it (GitHub answers one file per request). */
export const PACKAGE_FETCH_PARALLEL = 4;

export interface PackageBytesDeps {
  /** The stored bytes on this device; undefined = not here. */
  read(id: Id): Promise<Uint8Array | undefined>;
  /** Fetch the stored image from the sync target into this device's store; true = here now. Absent = no way to a target. */
  fetch?: (asset: Asset) => Promise<boolean>;
  /** Progress of the fetching: done of total, first with 0 – called only when something is fetched. */
  onFetch?: (done: number, total: number) => void;
  parallel?: number;
}

export interface PackageBytes {
  bytes: Map<Id, Uint8Array>;
  /** How many came from the target. */
  fetched: number;
  /** Records whose stored image is neither here nor came from the target. */
  missing: Id[];
}

export async function collectPackageBytes(assets: readonly Asset[], deps: PackageBytesDeps): Promise<PackageBytes> {
  const found = new Map<Id, Uint8Array>();
  const absent: Asset[] = [];
  for (const a of assets) {
    const b = await deps.read(a.id);
    if (b) found.set(a.id, b);
    else absent.push(a);
  }
  let fetched = 0;
  const fetch = deps.fetch;
  if (fetch && absent.length > 0) {
    let next = 0;
    let done = 0;
    deps.onFetch?.(0, absent.length);
    const worker = async (): Promise<void> => {
      while (next < absent.length) {
        const a = absent[next++]!;
        const here = await fetch(a).catch(() => false);
        const b = here ? await deps.read(a.id) : undefined;
        if (b) {
          found.set(a.id, b);
          fetched++;
        }
        deps.onFetch?.(++done, absent.length);
      }
    };
    const lanes = Math.max(1, Math.min(deps.parallel ?? PACKAGE_FETCH_PARALLEL, absent.length));
    await Promise.all(Array.from({ length: lanes }, worker));
  }
  const bytes = new Map<Id, Uint8Array>();
  const missing: Id[] = [];
  for (const a of assets) {
    const b = found.get(a.id);
    if (b) bytes.set(a.id, b);
    else missing.push(a.id);
  }
  return { bytes, fetched, missing };
}
