// Byte helpers of the sync format v2 (r13-s1): base64 (RFC 4648, with padding), strict UTF-8 decoding and small byte
// utilities. Pure TypeScript – the core stays free of TextDecoder, atob/btoa and Buffer, which differ between Hermes, the
// browser and Node.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const EQ = 61; // '='
/** Value of each base64 character by its code (-1 = no base64 character); r13-su1: no Map, no regex. */
const B64_VALUE = (() => {
  const v = new Int8Array(128).fill(-1);
  for (let i = 0; i < 64; i++) v[B64.charCodeAt(i)] = i;
  return v;
})();
const B64_CODE = Uint8Array.from(B64, (ch) => ch.charCodeAt(0));
/**
 * r13-su1 (P-SU1-1): code units per String.fromCharCode call – far below the argument limits of V8 and Hermes (spreads over
 * about 8192 elements are not safe everywhere); the pieces are joined once, so no path builds a long string character by character.
 */
const CHUNK = 4096;

/** Char codes (0…0xFFFF) → text, in pieces of CHUNK. */
function fromCodes(codes: Uint8Array | Uint16Array, length: number): string {
  const parts: string[] = [];
  for (let at = 0; at < length; at += CHUNK) parts.push(String.fromCharCode.apply(null, Array.from(codes.subarray(at, Math.min(length, at + CHUNK)))));
  return parts.join('');
}

export function base64Encode(bytes: Uint8Array): string {
  const out = new Uint8Array(Math.ceil(bytes.length / 3) * 4);
  let o = 0;
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out[o++] = B64_CODE[n >> 18];
    out[o++] = B64_CODE[(n >> 12) & 63];
    out[o++] = B64_CODE[(n >> 6) & 63];
    out[o++] = B64_CODE[n & 63];
  }
  const rest = bytes.length - i;
  if (rest > 0) {
    const n = (bytes[i] << 16) | (rest === 2 ? bytes[i + 1] << 8 : 0);
    out[o++] = B64_CODE[n >> 18];
    out[o++] = B64_CODE[(n >> 12) & 63];
    out[o++] = rest === 2 ? B64_CODE[(n >> 6) & 63] : EQ;
    out[o++] = EQ;
  }
  return fromCodes(out, o);
}

/**
 * Strict base64 (canonical padding, no whitespace); `undefined` when the text is not base64. r13-su1 (P-SU1-1, A4): checked by a
 * loop over the char codes – the former check regex overflowed V8's stack at about 4.4 million characters (a snapshot of about
 * 5000 items, an image of about 3.3 MB), and opening such a file failed as „Der Schlüssel passt nicht“.
 */
export function base64Decode(text: string): Uint8Array | undefined {
  const len = text.length;
  if (len % 4 !== 0) return undefined;
  const pad = len > 0 && text.charCodeAt(len - 1) === EQ ? (text.charCodeAt(len - 2) === EQ ? 2 : 1) : 0;
  const out = new Uint8Array((len / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < len; i += 4) {
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const c = text.charCodeAt(i + k);
      let v: number;
      if (c === EQ && i + k >= len - pad) v = 0;
      else {
        v = c < 128 ? B64_VALUE[c] : -1;
        if (v < 0) return undefined;
      }
      n = (n << 6) | v;
    }
    if (o < out.length) out[o++] = n >> 16;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** UTF-8 → text; throws on any invalid sequence (an opened ciphertext that is not UTF-8 is a broken or foreign one). */
export function utf8Decode(bytes: Uint8Array): string {
  // code units in a typed buffer (at most one per byte), turned into text in pieces at the end (r13-su1: no long spreads)
  const units = new Uint16Array(bytes.length);
  let u = 0;
  let i = 0;
  const cont = (k: number) => {
    const b = bytes[k];
    if (b === undefined || (b & 0xc0) !== 0x80) throw new Error('Ungültiges UTF-8');
    return b & 0x3f;
  };
  while (i < bytes.length) {
    const b = bytes[i];
    let cp: number;
    if (b < 0x80) {
      cp = b;
      i += 1;
    } else if (b >= 0xc2 && b < 0xe0) {
      cp = ((b & 0x1f) << 6) | cont(i + 1);
      i += 2;
    } else if (b >= 0xe0 && b < 0xf0) {
      cp = ((b & 0x0f) << 12) | (cont(i + 1) << 6) | cont(i + 2);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) throw new Error('Ungültiges UTF-8');
      i += 3;
    } else if (b >= 0xf0 && b < 0xf5) {
      cp = ((b & 0x07) << 18) | (cont(i + 1) << 12) | (cont(i + 2) << 6) | cont(i + 3);
      if (cp < 0x10000 || cp > 0x10ffff) throw new Error('Ungültiges UTF-8');
      i += 4;
    } else throw new Error('Ungültiges UTF-8');
    if (cp > 0xffff) {
      cp -= 0x10000;
      units[u++] = 0xd800 + (cp >> 10);
      units[u++] = 0xdc00 + (cp & 0x3ff);
    } else units[u++] = cp;
  }
  return fromCodes(units, u);
}

/**
 * UTF-8 → text without throwing (r13-s2: a foreign file in a remote folder may be anything): valid text decodes as with
 * utf8Decode; otherwise every byte that does not start a valid sequence becomes U+FFFD.
 */
export function utf8DecodeLenient(bytes: Uint8Array): string {
  try {
    return utf8Decode(bytes);
  } catch {
    // pieces joined once at the end (r13-su1: no character-by-character string building)
    const parts: string[] = [];
    let start = 0;
    let ascii = -1;
    const flushAscii = (end: number) => {
      if (ascii >= 0) parts.push(fromCodes(bytes.subarray(ascii, end), end - ascii));
      ascii = -1;
    };
    for (let i = 0; i <= bytes.length; i++) {
      // cut at ASCII bytes: a run between two of them is decoded strictly or replaced byte by byte
      if (i < bytes.length && bytes[i] >= 0x80) continue;
      if (i > start) {
        flushAscii(start);
        const run = bytes.subarray(start, i);
        try {
          parts.push(utf8Decode(run));
        } catch {
          parts.push('�'.repeat(run.length));
        }
      }
      if (i < bytes.length && ascii < 0) ascii = i;
      start = i + 1;
    }
    flushAscii(bytes.length);
    return parts.join('');
  }
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Lower-case hex → bytes; `undefined` for anything else (r13-su1: a loop, no regex over the whole text). */
export function hexToBytes(hex: string): Uint8Array | undefined {
  if (hex.length % 2 !== 0) return undefined;
  const nibble = (c: number) => (c >= 48 && c <= 57 ? c - 48 : c >= 97 && c <= 102 ? c - 87 : -1);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const hi = nibble(hex.charCodeAt(i * 2));
    const lo = nibble(hex.charCodeAt(i * 2 + 1));
    if (hi < 0 || lo < 0) return undefined;
    out[i] = (hi << 4) | lo;
  }
  return out;
}
