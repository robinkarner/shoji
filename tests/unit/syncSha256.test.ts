// SHA-256 gegen die NIST-Testvektoren (FIPS 180-4, „SHA256ShortMsg“/Beispiele) und gegen node:crypto als zweite Quelle.
// TypeScript 6 bindet @types/node nicht automatisch ein; nur dieser Test braucht node:crypto.
/// <reference types="node" />

import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { canonicalJson, isPlainObject } from '../../src/core/sync/canonical';
import { sha256Bytes, sha256Hex, toHex, utf8Encode } from '../../src/core/sync/sha256';

const nodeSha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

describe('sha256Hex — NIST-Testvektoren', () => {
  it('leere Nachricht', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
  it('„abc“ (ein Block)', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('448 Bit (zwei Blöcke, Länge passt nicht mehr in den ersten)', () => {
    expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });
  it('896 Bit', () => {
    expect(
      sha256Hex('abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu'),
    ).toBe('cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1');
  });
  it('eine Million „a“', () => {
    expect(sha256Hex('a'.repeat(1_000_000))).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  });
});

describe('sha256 — Grenzen der Auffüllung und UTF-8', () => {
  it('stimmt mit node:crypto für alle Längen 0–130 überein (Block- und Längengrenzen 55/56/63/64)', () => {
    for (let n = 0; n <= 130; n++) {
      const s = 'x'.repeat(n);
      expect(sha256Hex(s), `Länge ${n}`).toBe(nodeSha(s));
    }
  });

  it('stimmt für Umlaute, Emoji und Steuerzeichen mit node:crypto überein', () => {
    for (const s of ['Ä', 'Grüße aus Österreich – „Medizin“', '😀🎉 Termin', 'Zeile\r\nzwei\u0000', 'ÿĀ߿ࠀ￿']) {
      expect(sha256Hex(s), s).toBe(nodeSha(s));
    }
  });

  it('kodiert UTF-8 wie TextEncoder (einzelne Surrogate → U+FFFD)', () => {
    const enc = new TextEncoder();
    for (const s of ['aÄ€😀', '\ud800x', 'x\udc00', '\ud83d']) {
      expect([...utf8Encode(s)], JSON.stringify(s)).toEqual([...enc.encode(s)]);
    }
  });

  it('liefert 32 Byte, toHex mit führenden Nullen', () => {
    expect(sha256Bytes(new Uint8Array([1, 2, 3]))).toHaveLength(32);
    expect(toHex(new Uint8Array([0, 15, 16, 255]))).toBe('000f10ff');
  });
});

describe('canonicalJson', () => {
  it('sortiert Schlüssel rekursiv, ohne Leerraum, undefined entfällt', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 'x', null], c: true }, z: undefined })).toBe('{"a":{"c":true,"d":[1,"x",null]},"b":1}');
  });
  it('gleicher Inhalt in anderer Schlüsselreihenfolge = gleicher Text = gleiche Prüfsumme', () => {
    const a = canonicalJson({ title: 'Ä', id: 'x', n: 1.5 });
    const b = canonicalJson({ n: 1.5, id: 'x', title: 'Ä' });
    expect(a).toBe(b);
    expect(sha256Hex(a)).toBe(sha256Hex(b));
  });
  it('lehnt nicht darstellbare Werte ab', () => {
    expect(() => canonicalJson(Number.NaN)).toThrow();
    expect(() => canonicalJson({ f: () => 1 })).toThrow();
  });
});

// r13-h6: the one plain-object check of the sync schema's validators (asset preview, pause, goal) and of the package import
// (manifest, daten.json, its settings and documents)
describe('isPlainObject', () => {
  it('only real objects: no array, no null, no primitive', () => {
    for (const ok of [{}, { format: 'paket' }, { mime: 'image/webp', bytes: 1, width: 1, height: 1 }, Object.create(null)]) expect(isPlainObject(ok)).toBe(true);
    for (const bad of [null, undefined, [], [{}], 'x', 0, true]) expect(isPlainObject(bad), String(bad)).toBe(false);
  });
});
