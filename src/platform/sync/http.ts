// HTTP for the sync natively (r13-s2): React Native's fetch. `cache: 'no-store'` makes its polyfill add a time parameter, so the
// URL cache of the system never answers a listing from before (GitHub sends max-age=60). No online signal without a library:
// a failed request is „offline“. Storage needs no persistence request and Safari's 7-day rule does not apply.

import type { HttpPort } from '@/core/sync/fileStore';

export function httpPort(): HttpPort {
  return { fetch: (url, init) => fetch(url, init), now: () => Date.now(), browser: false };
}

/** Web only: ask the browser to keep the storage. */
export async function persistStorage(): Promise<void> {}

/** Web only: Safari's 7-day rule for script-written storage. */
export function safariDeletesStorage(): boolean {
  return false;
}
