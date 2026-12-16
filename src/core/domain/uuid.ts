// UUID v4 (RFC 9562 §5.4) from 16 random bytes – for the id fallback without randomUUID (DMG-03, r13-s1 requirement 9) and
// the workspace id. Pure: the random bytes come from the caller.

export function uuidV4FromBytes(random: Uint8Array): string {
  if (random.length < 16) throw new Error('UUID braucht 16 Zufallsbytes');
  const b = random.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant 10xx
  let hex = '';
  for (const byte of b) hex += (byte < 16 ? '0' : '') + byte.toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
