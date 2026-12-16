// Sync format v2, crypto building blocks (r13-s1 requirements 6, 7, 9): base64 and strict UTF-8, HMAC-SHA256 against
// RFC 4231, HKDF-SHA256 against RFC 5869, AES-256-GCM through the primitive port (known answer from the GCM specification,
// round trip, wrong key/AAD/changed bytes), recovery key (round trip, tolerant input, typos found before decrypting),
// UUID v4 from random bytes and the id fallback without randomUUID.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { UUID_V4_RE, uuidV4FromBytes } from '../../src/core/domain/uuid';
import { createCipher, GCM_IV_BYTES, GCM_TAG_BYTES, openBytes, sealBytes } from '../../src/core/sync/aesGcm';
import { base64Decode, base64Encode, hexToBytes, utf8Decode } from '../../src/core/sync/bytes';
import { hkdfSha256, hmacSha256 } from '../../src/core/sync/hkdf';
import { formatRecoveryKey, parseRecoveryKey, RECOVERY_SYMBOLS } from '../../src/core/sync/recoveryKey';
import { toHex, utf8Encode } from '../../src/core/sync/sha256';
import { counterRandom, webCryptoPort } from './webCryptoPort';

const hex = (s: string) => hexToBytes(s.replace(/\s+/g, ''))!;
const ascii = (s: string) => utf8Encode(s);

describe('base64 und UTF-8', () => {
  it('base64 wie Buffer, Rundlauf für alle Restlängen', () => {
    for (let n = 0; n < 40; n++) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 0xff);
      const text = base64Encode(bytes);
      expect(text).toBe(Buffer.from(bytes).toString('base64'));
      expect(base64Decode(text)).toEqual(bytes);
    }
  });

  it('base64Decode lehnt Ungültiges ab (falsche Länge, Zeichen, Polsterung mitten drin)', () => {
    for (const bad of ['abc', 'ab=c', 'a===', '@@@@', 'YQ==YQ==', ' YQ==']) expect(base64Decode(bad)).toBeUndefined();
  });

  it('utf8Decode ist die Umkehrung von utf8Encode, auch für Umlaute, Emoji und lange Texte', () => {
    for (const s of ['', 'abc', 'Größe ÄÖÜ ß', '日本語', '😀 x 🧪', 'a'.repeat(20_000) + 'ü'.repeat(9000)]) expect(utf8Decode(utf8Encode(s))).toBe(s);
  });

  it('utf8Decode wirft bei ungültigen Folgen (überlang, Surrogat, abgeschnitten, Fortsetzungsbyte vorn)', () => {
    for (const bad of ['c0 80', 'ed a0 80', 'e2 82', '80', 'f5 80 80 80', 'f0 82 82 ac']) expect(() => utf8Decode(hex(bad))).toThrow();
  });
});

describe('HMAC-SHA256 (RFC 4231)', () => {
  const cases: [string, Uint8Array, Uint8Array, string][] = [
    ['1', hex('0b'.repeat(20)), ascii('Hi There'), 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7'],
    ['2', ascii('Jefe'), ascii('what do ya want for nothing?'), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'],
    ['3', hex('aa'.repeat(20)), hex('dd'.repeat(50)), '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe'],
    ['4', hex('0102030405060708090a0b0c0d0e0f10111213141516171819'), hex('cd'.repeat(50)), '82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b'],
    ['6', hex('aa'.repeat(131)), ascii('Test Using Larger Than Block-Size Key - Hash Key First'), '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54'],
    [
      '7',
      hex('aa'.repeat(131)),
      ascii('This is a test using a larger than block-size key and a larger than block-size data. The key needs to be hashed before being used by the HMAC algorithm.'),
      '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2',
    ],
  ];
  it.each(cases)('Testfall %s', (_, key, data, expected) => {
    expect(toHex(hmacSha256(key, data))).toBe(expected);
  });
});

describe('HKDF-SHA256 (RFC 5869)', () => {
  it('Testfall 1', () => {
    const okm = hkdfSha256(hex('0b'.repeat(22)), hex('000102030405060708090a0b0c'), hex('f0f1f2f3f4f5f6f7f8f9'), 42);
    expect(toHex(okm)).toBe('3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865');
  });

  it('Testfall 2 (lange Eingaben)', () => {
    const range = (from: number, to: number) => Uint8Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const okm = hkdfSha256(range(0x00, 0x4f), range(0x60, 0xaf), range(0xb0, 0xff), 82);
    expect(toHex(okm)).toBe(
      'b11e398dc80327a1c8e7f78c596a49344f012eda2d4efad8a050cc4c19afa97c59045a99cac7827271cb41c65e590e09da3275600c2f09b8367793a9aca3db71cc30c58179ec3e87c14c01d5c1f3434f1d87',
    );
  });

  it('Testfall 3 (Salz und Info leer)', () => {
    const okm = hkdfSha256(hex('0b'.repeat(22)), new Uint8Array(0), new Uint8Array(0), 42);
    expect(toHex(okm)).toBe('8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8');
  });

  it('Länge außerhalb 1 … 8160 wirft', () => {
    expect(() => hkdfSha256(new Uint8Array(1), new Uint8Array(0), new Uint8Array(0), 0)).toThrow();
    expect(() => hkdfSha256(new Uint8Array(1), new Uint8Array(0), new Uint8Array(0), 255 * 32 + 1)).toThrow();
  });
});

describe('AES-256-GCM über den Primitiv-Port', () => {
  const port = webCryptoPort();

  it('bekannte Antwort (GCM-Spezifikation, Testfall 16): Port liefert Chiffrat ‖ Tag', async () => {
    const key = hex('feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308');
    const iv = hex('cafebabefacedbaddecaf888');
    const plain = hex('d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39');
    const aad = hex('feedfacedeadbeeffeedfacedeadbeefabaddad2');
    const out = await port.aesGcmEncrypt(key, iv, plain, aad);
    expect(toHex(out)).toBe(
      '522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662' + '76fc6ece0f4e1768cddf8853bb2d551b',
    );
    expect(await port.aesGcmDecrypt(key, iv, out, aad)).toEqual(plain);
  });

  it('sealBytes: base64 von IV ‖ Chiffrat ‖ Tag, IV aus der Zufallsquelle', async () => {
    const p = webCryptoPort(counterRandom(7));
    const key = new Uint8Array(32).fill(3);
    const sealed = await sealBytes(p, key, ascii('hallo'), 'aad');
    const bytes = base64Decode(sealed)!;
    expect(bytes.length).toBe(GCM_IV_BYTES + 5 + GCM_TAG_BYTES);
    expect([...bytes.subarray(0, GCM_IV_BYTES)]).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(utf8Decode(await openBytes(p, key, sealed, 'aad'))).toBe('hallo');
  });

  it('createCipher: Rundlauf; falscher Schlüssel, falsche AAD, verändertes Chiffrat und Unsinn werfen', async () => {
    const key = { keyId: '0123456789abcdef', key: port.randomBytes(32) };
    const cipher = createCipher(port, 'ws', key);
    expect(cipher).toMatchObject({ workspaceId: 'ws', keyId: '0123456789abcdef' });
    const sealed = await cipher.seal('Größe 😀', 'a');
    expect(await cipher.open(sealed, 'a')).toBe('Größe 😀');
    expect(await cipher.seal('Größe 😀', 'a')).not.toBe(sealed); // frischer IV je Aufruf
    await expect(cipher.open(sealed, 'b')).rejects.toThrow();
    await expect(createCipher(port, 'ws', { keyId: key.keyId, key: port.randomBytes(32) }).open(sealed, 'a')).rejects.toThrow();
    const bytes = base64Decode(sealed)!;
    bytes[bytes.length - 1] ^= 1;
    await expect(cipher.open(base64Encode(bytes), 'a')).rejects.toThrow();
    await expect(cipher.open('kein base64!', 'a')).rejects.toThrow();
    await expect(cipher.open(base64Encode(new Uint8Array(20)), 'a')).rejects.toThrow();
  });

  it('createCipher verlangt 32 Byte und eine 16-stellige Hex-Id', () => {
    expect(() => createCipher(port, 'ws', { keyId: '0123456789abcdef', key: new Uint8Array(16) })).toThrow();
    expect(() => createCipher(port, 'ws', { keyId: 'XYZ', key: new Uint8Array(32) })).toThrow();
  });
});

describe('Wiederherstellungsschlüssel', () => {
  const bytes = Uint8Array.from({ length: 20 }, (_, i) => (i * 53 + 11) & 0xff);
  const code = formatRecoveryKey(bytes);

  it('neun Vierergruppen aus Crockford-Base32, die letzte ist die Prüfgruppe; Rundlauf', () => {
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(parseRecoveryKey(code)).toEqual({ ok: true, bytes });
    for (let i = 0; i < 50; i++) {
      const b = globalThis.crypto.getRandomValues(new Uint8Array(20));
      expect(parseRecoveryKey(formatRecoveryKey(b))).toEqual({ ok: true, bytes: b });
    }
  });

  it('Eingabe tolerant: klein, Leerzeichen und Bindestriche beliebig, O statt 0, I und L statt 1', () => {
    const loose = code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l');
    expect(parseRecoveryKey(`  ${loose}  `)).toEqual({ ok: true, bytes });
    expect(parseRecoveryKey(code.replace(/-/g, '').replace(/1/g, 'I'))).toEqual({ ok: true, bytes });
    expect(parseRecoveryKey(code.replace(/-/g, '- -'))).toEqual({ ok: true, bytes });
  });

  it('jeder einzelne Tippfehler fällt auf, bevor entschlüsselt wird', () => {
    const symbols = code.replace(/-/g, '');
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    let checked = 0;
    for (let i = 0; i < symbols.length; i++) {
      for (const ch of alphabet) {
        if (ch === symbols[i]) continue;
        const r = parseRecoveryKey(symbols.slice(0, i) + ch + symbols.slice(i + 1));
        expect(r.ok, `Stelle ${i}, ${ch}`).toBe(false);
        if (!r.ok) expect(r.code).toBe('typo');
        checked++;
      }
    }
    expect(checked).toBe(RECOVERY_SYMBOLS * 31);
    // vertauschte Nachbarn
    const swapped = symbols[1] + symbols[0] + symbols.slice(2);
    if (swapped !== symbols) expect(parseRecoveryKey(swapped).ok).toBe(false);
  });

  it('klare Meldungen: leer, falsche Länge, unbekanntes Zeichen', () => {
    expect(parseRecoveryKey(' - ')).toMatchObject({ ok: false, code: 'empty' });
    expect(parseRecoveryKey(code.slice(0, -1))).toMatchObject({ ok: false, code: 'length', message: expect.stringContaining('35') });
    expect(parseRecoveryKey(`${code.slice(0, -1)}U`)).toMatchObject({ ok: false, code: 'symbol', message: expect.stringContaining('„U“') });
  });

  it('formatRecoveryKey verlangt 20 Byte', () => {
    expect(() => formatRecoveryKey(new Uint8Array(19))).toThrow();
  });
});

describe('UUID v4 und Id-Fallback (DMG-03)', () => {
  afterEach(() => {
    vi.doUnmock('expo-crypto');
    vi.resetModules();
  });

  it('uuidV4FromBytes setzt Version und Variante', () => {
    expect(uuidV4FromBytes(new Uint8Array(16).fill(0xff))).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(uuidV4FromBytes(new Uint8Array(16))).toBe('00000000-0000-4000-8000-000000000000');
    for (let i = 0; i < 20; i++) expect(uuidV4FromBytes(globalThis.crypto.getRandomValues(new Uint8Array(16)))).toMatch(UUID_V4_RE);
    expect(() => uuidV4FromBytes(new Uint8Array(15))).toThrow();
  });

  it('newId ohne randomUUID: gültige UUID v4 aus getRandomValues, nicht aus Math.random', async () => {
    vi.doMock('expo-crypto', () => ({
      randomUUID: () => {
        throw new Error('randomUUID fehlt');
      },
      getRandomValues: (a: Uint8Array<ArrayBuffer>) => globalThis.crypto.getRandomValues(a),
    }));
    const random = vi.spyOn(Math, 'random');
    const { newId } = await import('../../src/platform/ids');
    const ids = new Set(Array.from({ length: 50 }, () => newId()));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(UUID_V4_RE);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });
});
