// Secrets above one key store entry (r13-s3a G2, S3-E7): natively a connection with OAuth tokens is split into parts of at
// most 1,800 bytes and a head with count and checksum, written last. Checked: a 6 KB value round trip (parts, head, nothing
// over the limit), a short value stays one plain entry, a write broken off in the middle reads as nothing (not connected), a
// missing or changed part reads as nothing, surplus parts of an earlier, longer value go, removing takes head and every part,
// characters are never split.

import { describe, expect, it, vi } from 'vitest';

import { CHUNK_HEAD_PREFIX, CHUNK_MAX_BYTES, chunkPartName, readChunkedSecret, removeChunkedSecret, type SecretSlots, splitUtf8, writeChunkedSecret } from '../../src/core/sync/chunkedSecret';
import { utf8Encode } from '../../src/core/sync/sha256';
import { KEY_ITEM_PREFIX } from '../../src/platform/sync/keyStore';

// the native key store only for its item names (r13-rb1: the prefix from the code)
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));

function slots(opts: { failAfter?: number } = {}): SecretSlots & { map: Map<string, string>; sets: string[] } {
  const map = new Map<string, string>();
  const sets: string[] = [];
  return {
    map,
    sets,
    get: async (n) => map.get(n),
    set: async (n, v) => {
      if (opts.failAfter !== undefined && sets.length >= opts.failAfter) throw new Error('App beendet');
      sets.push(n);
      map.set(n, v);
    },
    remove: async (n) => void map.delete(n),
  };
}

const NAME = `${KEY_ITEM_PREFIX}secret.connection`;
const big = (n: number, ch = 'x') => JSON.stringify({ provider: 'onedrive', refreshToken: ch.repeat(n) });

describe('chunked secrets (G2)', () => {
  it('6 KB: parts first, the head last; every part within the limit; read back the same', async () => {
    const s = slots();
    const value = big(6000);
    await writeChunkedSecret(s, NAME, value);
    expect(s.sets.at(-1)).toBe(NAME);
    expect(s.sets.slice(0, -1)).toEqual([1, 2, 3, 4].map((i) => chunkPartName(NAME, i)));
    for (const [, v] of s.map) expect(utf8Encode(v).length).toBeLessThanOrEqual(CHUNK_MAX_BYTES);
    expect(s.map.get(NAME)!.startsWith(CHUNK_HEAD_PREFIX)).toBe(true);
    expect(await readChunkedSecret(s, NAME)).toBe(value);
  });

  it('a short value is one plain entry, and leftovers of a longer one go', async () => {
    const s = slots();
    await writeChunkedSecret(s, NAME, big(6000));
    await writeChunkedSecret(s, NAME, '{"provider":"github"}');
    expect([...s.map.keys()]).toEqual([NAME]);
    expect(await readChunkedSecret(s, NAME)).toBe('{"provider":"github"}');
  });

  it('a write broken off in the middle reads as nothing (the device counts as not connected), the old head does not fit', async () => {
    const s = slots();
    await writeChunkedSecret(s, NAME, big(4000, 'a'));
    const broken = slots({ failAfter: 2 });
    for (const [k, v] of s.map) broken.map.set(k, v);
    await expect(writeChunkedSecret(broken, NAME, big(4000, 'b'))).rejects.toThrow('App beendet');
    expect(await readChunkedSecret(broken, NAME)).toBeUndefined();
    // first value, never written head: nothing at all
    const fresh = slots({ failAfter: 1 });
    await expect(writeChunkedSecret(fresh, NAME, big(4000))).rejects.toThrow();
    expect(await readChunkedSecret(fresh, NAME)).toBeUndefined();
  });

  it('a missing or changed part, a broken head: nothing', async () => {
    const s = slots();
    const value = big(5000);
    await writeChunkedSecret(s, NAME, value);
    s.map.set(chunkPartName(NAME, 2), 'anders');
    expect(await readChunkedSecret(s, NAME)).toBeUndefined();
    await writeChunkedSecret(s, NAME, value);
    s.map.delete(chunkPartName(NAME, 3));
    expect(await readChunkedSecret(s, NAME)).toBeUndefined();
    for (const head of [`${CHUNK_HEAD_PREFIX}kaputt`, `${CHUNK_HEAD_PREFIX}{"n":0,"sha":"x"}`, `${CHUNK_HEAD_PREFIX}{"n":2}`]) {
      s.map.set(NAME, head);
      expect(await readChunkedSecret(s, NAME)).toBeUndefined();
    }
    expect(await readChunkedSecret(slots(), NAME)).toBeUndefined();
  });

  it('surplus parts of an earlier, longer value go when a shorter long one is written; removing takes every part', async () => {
    const s = slots();
    await writeChunkedSecret(s, NAME, big(9000));
    expect(s.map.has(chunkPartName(NAME, 6))).toBe(true);
    await writeChunkedSecret(s, NAME, big(3000));
    expect([...s.map.keys()].sort()).toEqual([NAME, chunkPartName(NAME, 1), chunkPartName(NAME, 2)].sort());
    // an orphan part from a write broken off before its head: removing takes it too
    s.map.set(chunkPartName(NAME, 3), 'verwaist');
    await removeChunkedSecret(s, NAME);
    expect(s.map.size).toBe(0);
  });

  it('characters are never split (umlauts and emoji at a part border)', () => {
    const value = 'ä'.repeat(1000) + '😀'.repeat(500);
    const parts = splitUtf8(value, 1800);
    expect(parts.join('')).toBe(value);
    for (const part of parts) expect(utf8Encode(part).length).toBeLessThanOrEqual(1800);
    expect(splitUtf8('')).toEqual(['']);
  });
});
