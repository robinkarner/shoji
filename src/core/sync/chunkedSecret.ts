// Secrets larger than one key store entry (r13-s3a G2, S3-E7): natively a connection with its tokens can pass the iOS keychain's
// limit of about 2,048 bytes per value (SNC-40). Values above CHUNK_MAX_BYTES are split: first the numbered parts, last a head
// with the count and a checksum (SHA-256 of the whole value). Reading checks both – anything that does not fit (a write broken
// off in the middle, a missing part) reads as nothing, so the device counts as not connected. Removing takes the head and every
// part, also surplus ones from an earlier, longer value. Pure TypeScript over three small functions of the platform's store.

import { sha256Hex, utf8Encode } from './sha256';

/** Values above this many UTF-8 bytes are split (G2). */
export const CHUNK_MAX_BYTES = 1800;
/** A head starts with this (never the start of a JSON value or a recovery key). */
export const CHUNK_HEAD_PREFIX = 'bchunk1:';
/** Parts probed at most when removing (a value of 460 KB – far beyond any connection). */
const MAX_PARTS = 256;

export interface SecretSlots {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

/** Name of part `i` (1-based) of a secret; [a-z0-9.-] like every stored name. */
export const chunkPartName = (name: string, i: number): string => `${name}.part${i}`;

/** The value in pieces of at most `max` UTF-8 bytes each, never splitting a character. */
export function splitUtf8(value: string, max = CHUNK_MAX_BYTES): string[] {
  const parts: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of value) {
    const n = utf8Encode(ch).length;
    if (bytes + n > max && cur) {
      parts.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  if (cur || parts.length === 0) parts.push(cur);
  return parts;
}

/** Removes parts from `from` on while there are any (surplus parts of an earlier value). */
async function dropParts(slots: SecretSlots, name: string, from: number): Promise<void> {
  for (let i = from; i <= MAX_PARTS; i++) {
    if ((await slots.get(chunkPartName(name, i))) === undefined) return;
    await slots.remove(chunkPartName(name, i));
  }
}

export async function writeChunkedSecret(slots: SecretSlots, name: string, value: string): Promise<void> {
  if (utf8Encode(value).length <= CHUNK_MAX_BYTES) {
    await slots.set(name, value);
    await dropParts(slots, name, 1);
    return;
  }
  const parts = splitUtf8(value);
  for (let i = 0; i < parts.length; i++) await slots.set(chunkPartName(name, i + 1), parts[i]);
  // the head last: until it is there, the old head (or none) stands, and its checksum does not fit the new parts
  await slots.set(name, `${CHUNK_HEAD_PREFIX}${JSON.stringify({ n: parts.length, sha: sha256Hex(value) })}`);
  await dropParts(slots, name, parts.length + 1);
}

export async function readChunkedSecret(slots: SecretSlots, name: string): Promise<string | undefined> {
  const head = await slots.get(name);
  if (head === undefined || !head.startsWith(CHUNK_HEAD_PREFIX)) return head;
  let meta: unknown;
  try {
    meta = JSON.parse(head.slice(CHUNK_HEAD_PREFIX.length));
  } catch {
    return undefined;
  }
  const { n, sha } = (meta ?? {}) as { n?: unknown; sha?: unknown };
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_PARTS || typeof sha !== 'string') return undefined;
  let value = '';
  for (let i = 1; i <= n; i++) {
    const part = await slots.get(chunkPartName(name, i));
    if (part === undefined) return undefined;
    value += part;
  }
  return sha256Hex(value) === sha ? value : undefined;
}

export async function removeChunkedSecret(slots: SecretSlots, name: string): Promise<void> {
  await slots.remove(name);
  await dropParts(slots, name, 1);
}
