// Large files in the sync (r13-su1, P-SU1-1; SA0 finding A4): the byte helpers of the core over a synthetic payload of 6.2 MB
// (base64Decode without a regex – the former check regex overflowed V8's stack at about 4.4 million characters; base64Encode,
// utf8Encode, utf8Decode and sha256 without long spreads or character-by-character strings), diffToOps over 9000 items without a
// spread, the join of a workspace with 5000 items (encrypted) once on the reference store, and the message when a file does not
// open although the key fits the manifest: „n Dateien nicht lesbar“, never „Der Schlüssel passt nicht“ (a crypto port that
// throws a RangeError). This file runs apart from the conformance series: its time stands separately in the Nachweis.

import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type { Column, Item } from '../../src/core/domain/types';
import { createCipher, type SyncCryptoPort } from '../../src/core/sync/aesGcm';
import { base64Decode, base64Encode, utf8Decode } from '../../src/core/sync/bytes';
import { runSync, SyncKeyError, SyncReadError, UNREADABLE_FILE_TEXT } from '../../src/core/sync/engine';
import { packHlc, tickHlc, zeroHlc } from '../../src/core/sync/hlc';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { sha256Bytes, toHex, utf8Encode } from '../../src/core/sync/sha256';
import { MemoryTransport } from '../../src/core/sync/transport';
import { webCryptoPort } from './webCryptoPort';

const T = Date.UTC(2026, 10, 2, 8, 0, 0);
const WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const KEY = { keyId: '0123456789abcdef', key: Uint8Array.from({ length: 32 }, (_, i) => i * 5) };
const SIZE = 6_200_000;

/** The synthetic payload, made once for the whole file (P-SU1-1: „den großen Fall einmal je Lauf erzeugen“). */
const payload = Uint8Array.from({ length: SIZE }, (_, i) => (i * 31 + (i >> 8)) & 255);
const payloadText = base64Encode(payload);

function dataSet(n: number): SyncData {
  const columns: Column[] = ['Projekte', 'Medizin', 'Sport', 'Freunde'].map((name, i) => ({ id: `col-${i}`, name, colorKey: 'blue', order: i, createdAt: T, updatedAt: T }));
  const items: Item[] = [];
  for (let i = 0; i < n; i++) {
    const it: Item = { id: `i-${i}`, title: `Element ${i} mit etwas Text`, columnId: `col-${i % 4}`, week: `2026-W${String(10 + (i % 40)).padStart(2, '0')}`, sortKey: `a${i.toString(36)}`, createdAt: T + i, updatedAt: T + i };
    if (i % 3 === 0) it.note = 'Notiz '.repeat(20);
    items.push(it);
  }
  return { ...emptySyncData(), columns, items };
}

describe('A4 große Dateien öffnen (P-SU1-1)', () => {
  it('base64Decode liest auch eine verschlüsselte Datei über 4,4 Mio. Zeichen (Snapshot ab etwa 5000 Elementen, Bild ab etwa 3,3 MB)', () => {
    // the SA0 case unchanged: the check regex overflowed V8's stack here
    const text = 'QUJD'.repeat(1_500_000); // 6 M characters
    expect(() => base64Decode(text)).not.toThrow();
    expect(base64Decode(text)?.length).toBe(4_500_000);
  });

  it('6,2 MB: base64 hin und zurück wie Node, streng wie vorher (falsches Zeichen, falsches Auffüllen)', () => {
    expect(payloadText.length).toBeGreaterThan(8_000_000);
    expect(payloadText === Buffer.from(payload).toString('base64')).toBe(true);
    const decoded = base64Decode(payloadText)!;
    expect(Buffer.from(decoded).equals(Buffer.from(payload))).toBe(true); // toEqual over 6 M elements takes seconds
    for (const bad of ['QUJ', 'QU=D', 'Q===', 'QUJD\n', 'QUJ*', 'QUJDé===', `${payloadText.slice(0, -4)}QU=D`]) expect(base64Decode(bad), bad).toBeUndefined();
    expect(base64Decode('')).toEqual(new Uint8Array());
    expect(base64Decode('QQ==')).toEqual(Uint8Array.of(65));
    expect(base64Decode('QUI=')).toEqual(Uint8Array.of(65, 66));
  });

  it('6,2 MB: utf8Encode, utf8Decode und sha256 ohne Stapel- oder Argumentgrenze, gleich wie Node', () => {
    const text = 'Grüße 😀 – ä '.repeat(Math.ceil(SIZE / 16)).slice(0, SIZE);
    const bytes = utf8Encode(text);
    expect(Buffer.from(bytes).equals(Buffer.from(text))).toBe(true);
    expect(utf8Decode(bytes) === text).toBe(true);
    expect(toHex(sha256Bytes(payload))).toBe(createHash('sha256').update(payload).digest('hex'));
  });

  it('diffToOps über 9000 Elemente (keine Spread-Argumente über 8192)', () => {
    const ops = diffToOps(emptySyncData(), dataSet(9000), packHlc(tickHlc(zeroHlc('dev-a'), T)), 'dev-a');
    expect(ops.filter((o) => o.entity === 'item')).toHaveLength(9000);
  });

  it('Beitritt mit 5000 Elementen (verschlüsselt, Referenzspeicher): das zweite Gerät sieht alle', async () => {
    const cipher = createCipher(webCryptoPort(), WS, KEY);
    const folder = new MemoryTransport();
    const hlc = packHlc(tickHlc(zeroHlc('dev-a'), T));
    await runSync(folder, { hlc, outbox: diffToOps(emptySyncData(), dataSet(5000), hlc, 'dev-a') }, 'dev-a', () => T, { cipher, keyFromManifest: true });
    expect(folder.snapshots.get('dev-a.json')!.length).toBeGreaterThan(4_440_000);
    const r = await runSync(folder, { outbox: [] }, 'dev-b', () => T + 1000, { cipher, keyFromManifest: true });
    expect(r.data.items).toHaveLength(5000);
    expect(r.quarantine).toEqual([]);
  }, 60_000);
});

describe('Datei nicht lesbar ≠ falscher Schlüssel (P-SU1-1)', () => {
  /** A crypto port whose decryption throws a RangeError (as the former base64 check did on a large file). */
  const rangeErrorPort = (): SyncCryptoPort => ({
    ...webCryptoPort(),
    aesGcmDecrypt: async () => {
      throw new RangeError('Maximum call stack size exceeded');
    },
  });

  async function folderOfA(): Promise<MemoryTransport> {
    const folder = new MemoryTransport();
    const hlc = packHlc(tickHlc(zeroHlc('dev-a'), T));
    const data: SyncData = { ...emptySyncData(), columns: [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T }] };
    await runSync(folder, { hlc, outbox: diffToOps(emptySyncData(), data, hlc, 'dev-a') }, 'dev-a', () => T, { cipher: createCipher(webCryptoPort(), WS, KEY) });
    return folder;
  }

  it('hat der Schlüssel das Manifest geöffnet, heißt jeder Fehler beim Öffnen „n Dateien nicht lesbar“; nichts geschrieben', async () => {
    const folder = await folderOfA();
    const before = JSON.stringify([...folder.logs, ...folder.snapshots]);
    const run = runSync(folder, { outbox: [] }, 'dev-b', () => T + 1000, { cipher: createCipher(rangeErrorPort(), WS, KEY), keyFromManifest: true });
    await expect(run).rejects.toBeInstanceOf(SyncReadError);
    await expect(run).rejects.toMatchObject({ files: 2, message: '2 Dateien im Sync-Ordner nicht lesbar – beschädigt oder noch nicht ganz übertragen. Der nächste Abgleich versucht es erneut.' });
    expect(JSON.stringify([...folder.logs, ...folder.snapshots])).toBe(before);
  });

  it('ist anderes lesbar, steht die eine Datei als „nicht lesbar“ in der Quarantäne, und der nächste Lauf liest sie', async () => {
    const folder = await folderOfA();
    const good = folder.snapshots.get('dev-a.json')!;
    folder.snapshots.set('dev-a.json', `${good.slice(0, good.indexOf('"enc":"') + 7)}AAAA${good.slice(good.indexOf('"enc":"') + 11)}`); // cut short in transit
    const cipher = createCipher(webCryptoPort(), WS, KEY);
    const r = await runSync(folder, { outbox: [] }, 'dev-b', () => T + 1000, { cipher, keyFromManifest: true });
    expect(r.quarantine.map((q) => [q.source, q.message])).toEqual([['dev-a.json', UNREADABLE_FILE_TEXT]]);
    expect(r.data.columns.map((c) => c.name)).toEqual(['Sport']); // from A's log
    folder.snapshots.set('dev-a.json', good);
    expect((await runSync(folder, { outbox: [] }, 'dev-b', () => T + 2000, { cipher, keyFromManifest: true })).quarantine).toEqual([]);
  });

  it('nur wenn der Schlüssel das Manifest nicht geöffnet hat: „Der Schlüssel passt nicht“', async () => {
    const folder = await folderOfA();
    const wrong = createCipher(webCryptoPort(), WS, { keyId: KEY.keyId, key: new Uint8Array(32).fill(9) });
    await expect(runSync(folder, { outbox: [] }, 'dev-b', () => T + 1000, { cipher: wrong })).rejects.toMatchObject({ code: 'wrong-key', message: 'Der Schlüssel passt nicht zu diesem Sync-Ordner' });
    await expect(runSync(folder, { outbox: [] }, 'dev-b', () => T + 1000, { cipher: createCipher(rangeErrorPort(), WS, KEY) })).rejects.toBeInstanceOf(SyncKeyError);
  });
});
