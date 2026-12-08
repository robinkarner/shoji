// Error helpers (Aufräumen, Robin N048, CODE-14): the same two expressions used to be written out in eight places.
// Pure TypeScript, no platform import.

/** Message of a thrown value: `Error.message`, otherwise `String(e)`. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** `name` of a thrown value (Error, DOMException, any object with a `name`); '' when it has none. */
export function errorName(e: unknown): string {
  return typeof e === 'object' && e !== null && 'name' in e ? String((e as { name: unknown }).name) : '';
}
