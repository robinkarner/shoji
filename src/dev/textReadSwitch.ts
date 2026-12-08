// Test switch of the documents' texts (package r13-pw1, Anf. 6 (c); Robin N159 V521): `globalThis.__APP_TEXT_READ__ = { hold:
// true }`, set before the app loads (Playwright addInitScript, tests/web/pinnwand-notiztext.spec.ts), holds the result of every
// read of a document's text (documentSlice preloadDocument) back until the spec lets them go – `window.__appTextRead.release()`
// – and `reloadStore()` loads the store anew in between (the start's load once more: the index is built again, the texts'
// revisions and the remembered views stay). `held()` counts the reads waiting. Without the global (Robin's devices, every other
// test, natively) nothing waits and no hook is installed. Pure TypeScript (no React Native: the store's Vitest loads it).

interface TextReadSwitch {
  hold?: boolean;
}

/** Name of the global switch. */
export const TEXT_READ_SWITCH = '__APP_TEXT_READ__';

const g = globalThis as unknown as Record<string, unknown>;
const raw = g[TEXT_READ_SWITCH] as TextReadSwitch | undefined;
const ON = typeof raw === 'object' && raw !== null && typeof window !== 'undefined';
let holding = ON && raw?.hold === true;
const waiting: (() => void)[] = [];

/** A read's result, held back while the switch holds the reads; without the switch the same promise (no extra step). */
export function heldTextRead<T>(read: Promise<T>): Promise<T> {
  if (!holding) return read;
  return read.then((value) => (holding ? new Promise<T>((resolve) => waiting.push(() => resolve(value))) : value));
}

/** Installs the spec's hook (only with the switch); `reloadStore` comes from the caller (no import of the store here). */
export function installTextReadHook(reloadStore: () => Promise<number>): void {
  if (!ON) return;
  g.__appTextRead = {
    held: () => waiting.length,
    release: () => {
      holding = false;
      for (const resolve of waiting.splice(0)) resolve();
    },
    reloadStore,
  };
}
