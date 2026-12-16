// The register of transient layers (menus, popups, questions) that close on every view switch (r12fs/fs5 W10; r12fs/fs8 moved it
// out of viewMemory.ts so a small building block – ConfirmDialog – can register itself without importing the stores). enterView
// (viewMemory.ts) closes them all in the same synchronous step as the switch.

const closers = new Set<() => void>();

/** A transient layer (menu, popup, question) that closes on every view switch; returns the unregistration. */
export function registerTransientLayer(close: () => void): () => void {
  closers.add(close);
  return () => closers.delete(close);
}

/** Closes every registered layer (enterView). */
export function closeRegisteredLayers(): void {
  for (const close of [...closers]) close();
}
