// Two windows keeping each other current (r14-w1, W1-1, W1-4) – natively there is one window: no channel, one tab, no locks. The web
// variant with the same base name: tabChannel.web.ts.

import type { HeldRecord } from '@/core/store/heldWrites';

/** What one tab tells the others (tabChannel.web.ts). */
export interface TabMessage {
  records?: readonly HeldRecord[];
  all?: boolean;
}

export interface TabChannelPort {
  post(message: TabMessage): void;
  listen(receive: (message: TabMessage) => void): () => void;
}

/** No other tabs natively. */
export function openTabChannel(): TabChannelPort | undefined {
  return undefined;
}

/** No back-forward cache natively (WN1, RV-W1-5): nothing to watch. */
export function onTabReturn(_back: () => void): () => void {
  return () => {};
}

/** One window: the repository's own default tab. */
export function tabIdentity(): Promise<string> | undefined {
  return undefined;
}

export async function liveTabs(): Promise<ReadonlySet<string> | undefined> {
  return undefined;
}
