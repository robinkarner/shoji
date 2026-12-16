// P16C-F1 (r12c/p16c import, native like the web): a picked file's bytes → text. UTF-8 when valid (BOM dropped), else
// Windows-1252; checked against the WHATWG decoders Node ships (TextDecoder 'utf-8' fatal, 'windows-1252').

import { describe, expect, it } from 'vitest';

import { decodeTextBytes, decodeUtf8Strict, decodeWindows1252 } from '../../src/core/domain/textBytes';

const utf8 = (s: string) => new TextEncoder().encode(s);
const bytes = (...b: number[]) => Uint8Array.from(b);

/** The WHATWG answer: the text, or undefined where the fatal decoder throws. */
function whatwgUtf8(b: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return undefined;
  }
}

/** A deterministic byte stream (LCG) – no Math.random in tests. */
function lcgBytes(seed: number, n: number, pick: (r: number) => number): Uint8Array {
  let s = seed >>> 0;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = pick(s >>> 8);
  }
  return out;
}

describe('decodeUtf8Strict', () => {
  it('reads ASCII, umlauts, three- and four-byte characters like TextDecoder', () => {
    for (const s of ['', 'Hallo', '# Reise\n\nGrüße aus Köln – „schön“ €', 'aࠀb￯c', 'Gipfel 🏔️ und 𝄞']) expect(decodeUtf8Strict(utf8(s))).toBe(s);
  });

  it('drops a leading BOM only', () => {
    expect(decodeUtf8Strict(bytes(0xef, 0xbb, 0xbf, 0x41))).toBe('A');
    expect(decodeUtf8Strict(bytes(0x41, 0xef, 0xbb, 0xbf))).toBe('A﻿');
  });

  it('refuses what is not well-formed: stray continuation, truncation, overlong forms, surrogates, above U+10FFFF', () => {
    const bad = [
      bytes(0x80),
      bytes(0x41, 0xc3),
      bytes(0xe2, 0x82),
      bytes(0xc0, 0x80),
      bytes(0xc1, 0xbf),
      bytes(0xe0, 0x80, 0x80),
      bytes(0xed, 0xa0, 0x80),
      bytes(0xf0, 0x80, 0x80, 0x80),
      bytes(0xf4, 0x90, 0x80, 0x80),
      bytes(0xf5, 0x80, 0x80, 0x80),
      bytes(0xc3, 0x41),
      bytes(0x47, 0x72, 0xfc, 0xdf, 0x65), // „Grüße“ in Windows-1252
    ];
    for (const b of bad) {
      expect(whatwgUtf8(b), `WHATWG refuses ${[...b].join(',')}`).toBeUndefined();
      expect(decodeUtf8Strict(b), `refused ${[...b].join(',')}`).toBeUndefined();
    }
  });

  it('agrees with the WHATWG fatal decoder on 4000 deterministic byte strings', () => {
    // biased towards the interesting bytes (lead and continuation ranges) so that valid and invalid strings both occur
    const pool = [0x41, 0x0a, 0x80, 0x9f, 0xa0, 0xbf, 0xc2, 0xc3, 0xdf, 0xe0, 0xe2, 0xed, 0xef, 0xf0, 0xf4, 0xf5, 0xff, 0xbb];
    let valid = 0;
    for (let seed = 1; seed <= 4000; seed++) {
      const b = lcgBytes(seed, 1 + (seed % 9), (r) => pool[r % pool.length]);
      const want = whatwgUtf8(b);
      if (want !== undefined) valid++;
      expect(decodeUtf8Strict(b), `seed ${seed}: ${[...b].join(',')}`).toBe(want);
    }
    expect(valid, 'some strings are valid UTF-8').toBeGreaterThan(50);
  });
});

describe('decodeWindows1252', () => {
  // WHATWG Encoding, index windows-1252, bytes 0x80–0x9F; the five unassigned bytes stay their C1 code point.
  const WHATWG_HIGH = [
    0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
    0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
  ];
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);

  it('maps every byte like the WHATWG index windows-1252', () => {
    const want = String.fromCharCode(...[...all].map((b) => (b >= 0x80 && b <= 0x9f ? WHATWG_HIGH[b - 0x80] : b)));
    expect(decodeWindows1252(all)).toBe(want);
  });

  it('agrees with the runtime decoder where that decoder follows WHATWG', () => {
    // Node 22 in the cloud container decodes windows-1252 as Latin-1 (0x80 → U+0080); CI and Robin's machine run Node 24
    const runtime = new TextDecoder('windows-1252');
    if (runtime.decode(Uint8Array.of(0x80)) !== '€') return;
    expect(decodeWindows1252(all)).toBe(runtime.decode(all));
  });
});

describe('decodeTextBytes', () => {
  it('reads valid UTF-8 as UTF-8 and an old Windows file as Windows-1252', () => {
    expect(decodeTextBytes(utf8('Grüße'))).toBe('Grüße');
    expect(decodeTextBytes(bytes(0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0x80))).toBe('Grüße €');
    expect(decodeTextBytes(bytes(0xef, 0xbb, 0xbf, 0x23, 0x20, 0x54))).toBe('# T');
  });

  it('decodes the 199 000-byte file of the import check (3000 × „ä“ in Windows-1252 and ASCII) without running out of stack', () => {
    const b = new Uint8Array(199_000).fill(0x61);
    for (let i = 0; i < 3000; i++) b[i * 60] = 0xe4;
    const text = decodeTextBytes(b);
    expect(text.length).toBe(199_000);
    expect([...text].filter((c) => c === 'ä')).toHaveLength(3000);
    expect(text).not.toContain('�');
  });
});
