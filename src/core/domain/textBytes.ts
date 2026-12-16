// The text of a picked file from its bytes (r12c/p16c import; P16C-B1 web, P16C-F1 native): UTF-8 when the bytes are valid UTF-8
// (a leading BOM dropped, as TextDecoder and Blob.text() do), else Windows-1252 – an old Windows text file keeps „ä“ as „ä“
// instead of „�“. One decoder for web and native (Hermes and the Expo file API give bytes, not a lenient decoder of their own).
// Pure TypeScript, deterministic.

/** Windows-1252 0x80–0x9F (WHATWG Encoding, index windows-1252); the five unassigned bytes stay their C1 code point as there. */
const CP1252_HIGH: readonly number[] = [
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
  0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178,
];

/** Code units are turned into a string in slices of this many (String.fromCharCode takes its arguments on the stack). */
const SLICE = 8192;

function fromUnits(units: number[]): string {
  let out = '';
  for (let i = 0; i < units.length; i += SLICE) out += String.fromCharCode(...units.slice(i, i + SLICE));
  return out;
}

/**
 * Strict UTF-8 (WHATWG „fatal“): undefined at the first byte sequence that is not well-formed – a stray continuation byte, a
 * truncated sequence, an overlong form, a surrogate or a code point above U+10FFFF.
 */
export function decodeUtf8Strict(bytes: Uint8Array): string | undefined {
  const units: number[] = [];
  let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      units.push(b0);
      i += 1;
      continue;
    }
    let need: number;
    let cp: number;
    let lower = 0x80;
    let upper = 0xbf;
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      need = 1;
      cp = b0 & 0x1f;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      need = 2;
      cp = b0 & 0x0f;
      if (b0 === 0xe0) lower = 0xa0; // no overlong forms
      if (b0 === 0xed) upper = 0x9f; // no surrogates
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      need = 3;
      cp = b0 & 0x07;
      if (b0 === 0xf0) lower = 0x90; // no overlong forms
      if (b0 === 0xf4) upper = 0x8f; // nothing above U+10FFFF
    } else {
      return undefined;
    }
    if (i + need >= bytes.length) return undefined; // truncated at the end
    for (let k = 1; k <= need; k++) {
      const b = bytes[i + k];
      const lo = k === 1 ? lower : 0x80;
      const hi = k === 1 ? upper : 0xbf;
      if (b < lo || b > hi) return undefined;
      cp = (cp << 6) | (b & 0x3f);
    }
    if (cp > 0xffff) {
      const v = cp - 0x10000;
      units.push(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
    } else {
      units.push(cp);
    }
    i += need + 1;
  }
  return fromUnits(units);
}

/** Windows-1252 (WHATWG): every byte is a character. */
export function decodeWindows1252(bytes: Uint8Array): string {
  const units: number[] = new Array<number>(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    units[i] = b >= 0x80 && b <= 0x9f ? CP1252_HIGH[b - 0x80] : b;
  }
  return fromUnits(units);
}

/** A picked file's text: UTF-8 (without a leading BOM) when the bytes are valid UTF-8, else Windows-1252. */
export function decodeTextBytes(bytes: Uint8Array): string {
  return decodeUtf8Strict(bytes) ?? decodeWindows1252(bytes);
}
