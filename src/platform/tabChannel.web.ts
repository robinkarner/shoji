// Two windows of the web app keep each other current (r14-w1, Auftrag runde14-1.1-web-betrieb W1-1, W1-4; Befund MT-1). Every
// write of the repository names its records (core/store/repository WriteNote); the store posts them here and every other tab of
// this origin reads those rows from the database anew (appStore receiveTabChange). An own BroadcastChannel – no Dexie internals.
// The tab's id lives in sessionStorage (a reload of the same tab keeps it, and with it its undo entries) and is held by a Web
// Lock while the tab lives: a duplicated tab (its sessionStorage copied) finds the lock taken and draws a new id; the locks held
// tell which tabs are open (a closed tab's undo rows go to the next tab that reads the log). Natively: tabChannel.ts (no-op).

import type { HeldRecord } from '@/core/store/heldWrites';
import { type LockManagerLike, tabLock } from '@/core/sync/tabLock';
import { newId } from '@/platform/ids';

/** What one tab tells the others: the records a write touched, or `all` after an import, a reset or a seed. */
export interface TabMessage {
  records?: readonly HeldRecord[];
  all?: boolean;
}

export interface TabChannelPort {
  post(message: TabMessage): void;
  /** Messages of the other tabs (never the own); the return stops listening. */
  listen(receive: (message: TabMessage) => void): () => void;
}

/**
 * Names in the browser (per origin): the channel, the sessionStorage key of the tab's id, the prefix of its lock – brand-neutral
 * and fixed like every name the app stores or exchanges under (R6-E4, tests/unit/storedNames.test.ts).
 */
export const TAB_CHANNEL_NAME = 'tab-changes';
export const TAB_ID_KEY = 'tab-id';
export const TAB_LOCK_PREFIX = 'tab-';

/** The channel to the other tabs of this origin; undefined without BroadcastChannel (an old browser: every tab stays alone). */
export function openTabChannel(): TabChannelPort | undefined {
  if (typeof BroadcastChannel === 'undefined') return undefined;
  const channel = new BroadcastChannel(TAB_CHANNEL_NAME);
  return {
    post: (message) => {
      try {
        channel.postMessage(message);
      } catch (e) {
        console.warn('Andere Tabs nicht benachrichtigt', e);
      }
    },
    listen: (receive) => {
      const handler = (e: MessageEvent) => {
        const data = e.data as TabMessage | undefined;
        if (data && typeof data === 'object') receive(data);
      };
      channel.addEventListener('message', handler);
      return () => channel.removeEventListener('message', handler);
    },
  };
}

/**
 * WN1 (RV-W1-5): calls `back` when this tab comes back from the back-forward cache (`pageshow` with `persisted`) or from being
 * frozen (`resume`, Page Lifecycle): the other tabs' messages of that time may be lost, so the tab reads the data set anew. The
 * return stops listening.
 */
export function onTabReturn(back: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const shown = (e: PageTransitionEvent) => {
    if (e.persisted) back();
  };
  window.addEventListener('pageshow', shown);
  document.addEventListener('resume', back);
  return () => {
    window.removeEventListener('pageshow', shown);
    document.removeEventListener('resume', back);
  };
}

const locksOf = ():(LockManagerLike & { query?: () => Promise<{ held?: { name?: string }[] }> }) | undefined =>
  typeof navigator === 'undefined' ? undefined : ((navigator as { locks?: LockManagerLike & { query?: () => Promise<{ held?: { name?: string }[] }> } }).locks ?? undefined);

function storedTabId(): string | undefined {
  try {
    return globalThis.sessionStorage?.getItem(TAB_ID_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function keepTabId(id: string): void {
  try {
    globalThis.sessionStorage?.setItem(TAB_ID_KEY, id);
  } catch {
    // no sessionStorage (private mode of an old browser): the id lives as long as the page
  }
}

let identity: Promise<string> | undefined;

/**
 * This tab's id (W1-4): the one in sessionStorage, held by its Web Lock for the life of the tab; is the lock taken (a duplicated
 * tab), a new id. Without Web Locks the stored id as it is.
 */
export function tabIdentity(): Promise<string> {
  identity ??= (async () => {
    let id = storedTabId() ?? newId();
    const locks = locksOf();
    if (locks && !(await tabLock(locks, TAB_LOCK_PREFIX + id)())) {
      id = newId();
      await tabLock(locks, TAB_LOCK_PREFIX + id)();
    }
    keepTabId(id);
    return id;
  })();
  return identity;
}

/** The ids of the tabs open now (their locks held); undefined when the browser cannot tell. */
export async function liveTabs(): Promise<ReadonlySet<string> | undefined> {
  const locks = locksOf();
  if (!locks?.query) return undefined;
  try {
    const state = await locks.query();
    const ids = (state.held ?? []).flatMap((l) => (l.name?.startsWith(TAB_LOCK_PREFIX) ? [l.name.slice(TAB_LOCK_PREFIX.length)] : []));
    return new Set(ids);
  } catch {
    return undefined;
  }
}
