// One tab syncs per origin (r13-sic2, P-SIC2-3): two tabs of the web app share the device id, the base and the folder – two runs
// at once would write the same line numbers with different content. Over Web Locks (`navigator.locks.request(name, { ifAvailable:
// true }, …)`, no dependency): the first tab that asks holds the lock for as long as it lives (the callback's promise never
// settles), every other tab gets none and neither reads nor writes the target („Abgleich läuft in einem anderen Tab“); once the
// holding tab is closed the next one that asks takes over. Without Web Locks (the app, an old browser) every run may go. Pure: the
// platform hands in the lock manager.

/** The part of the Web Locks API used here (`navigator.locks`). */
export interface LockManagerLike {
  request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => unknown): Promise<unknown>;
}

/** „Abgleich läuft in einem anderen Tab“ – the state of a tab without the lock. */
export const OTHER_TAB_TEXT = 'Abgleich läuft in einem anderen Tab. Hier wird nicht abgeglichen, solange er offen ist.';

/**
 * Returns `holds()`: true once this tab holds the lock `name` (asked again on every call until it does), false while another tab
 * holds it. Without a lock manager always true.
 */
export function tabLock(locks: LockManagerLike | undefined, name: string): () => Promise<boolean> {
  if (!locks) return async () => true;
  let held = false;
  let asking: Promise<boolean> | undefined;
  return () => {
    if (held) return Promise.resolve(true);
    asking ??= new Promise<boolean>((resolve) => {
      locks
        .request(name, { ifAvailable: true }, (lock) => {
          if (!lock) {
            resolve(false);
            return undefined;
          }
          held = true;
          resolve(true);
          // held for the life of the tab
          return new Promise<never>(() => undefined);
        })
        .catch(() => resolve(true));
    }).finally(() => {
      asking = undefined;
    });
    return asking;
  };
}
