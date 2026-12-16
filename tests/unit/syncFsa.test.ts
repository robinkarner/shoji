// Web-Transport über die File System Access API — mit einem Ordner im Speicher, der die API nachbildet (inklusive
// Swap-Datei: Geschriebenes wird erst bei close() sichtbar, wie in Chromium). Der echte Dialog braucht Desktop-Chromium;
// hier liefert ein nachgebildeter showDirectoryPicker die Ordner, gemerkt wird in fake-indexeddb (tests/unit/setup.ts).

import { afterEach, describe, expect, it, vi } from 'vitest';

import { runSync } from '../../src/core/sync/engine';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine } from '../../src/core/sync/logCodec';
import { settingsToOps } from '../../src/core/sync/ops';
import { summarizeStore } from '../../src/core/sync/syncReport';
import { forgetSyncFolder, fsaTransport, isSyncFolderAvailable, pickSyncFolder, restoreSyncFolder, SYNC_PICKER_ID } from '../../src/platform/sync/transport.web';
import { SyncUnavailableError } from '../../src/platform/sync/types';
import { FakeDir } from '../fakes/fsaFolder';

const text = (dir: FakeDir, sub: string, name: string) => dir.dirs.get(sub)!.files.get(name)!.text;

describe('fsaTransport', () => {
  it('Lesen und Auflisten legen nichts an (ein fremder Ordner bleibt unberührt, S-E3)', async () => {
    const root = new FakeDir('Dropbox/fremd');
    const t = fsaTransport(root);
    expect(await t.listLogs()).toEqual([]);
    expect(await t.listSnapshots()).toEqual([]);
    expect(await t.readFile('manifest.json')).toBeUndefined();
    expect(await t.readFile('devices/dev-a.json')).toBeUndefined();
    expect(await t.listFiles('devices')).toEqual([]);
    expect(root.dirs.size + root.files.size).toBe(0);
  });

  it('Dateien außerhalb von log/ und snapshot/: schreiben, lesen, nur anlegen wenn sie fehlt, auflisten mit Unterordnern', async () => {
    const root = new FakeDir('Dropbox/Kalender');
    const t = fsaTransport(root);
    expect(await t.createFile('manifest.json', 'eins')).toBe(true);
    expect(await t.createFile('manifest.json', 'zwei')).toBe(false);
    expect(await t.readFile('manifest.json')).toBe('eins');
    await t.writeFile('devices/dev-a.json', '{}');
    await t.writeFile('devices/dev-a.json', '{"neu":1}');
    expect(await t.readFile('devices/dev-a.json')).toBe('{"neu":1}');
    await t.appendLog('dev-a.jsonl', 'x\n');
    expect(await t.listFiles('')).toEqual(['devices/', 'log/', 'manifest.json']);
    expect(await t.listFiles('devices')).toEqual(['dev-a.json']);
    await expect(t.writeFile('../raus.json', 'x')).rejects.toThrow('nicht erlaubt');
    await expect(t.writeFile('a/b/c.json', 'x')).rejects.toThrow('nicht erlaubt');
  });

  it('legt log/ und snapshot/ an, listet nur passende Endungen, liest fehlende Snapshots als undefined', async () => {
    const root = new FakeDir('Dropbox/Kalender');
    const t = fsaTransport(root);
    expect(await t.listLogs()).toEqual([]);
    await t.appendLog('dev-a.jsonl', 'x\n');
    const log = await root.getDirectoryHandle('log');
    await log.getFileHandle('notiz.txt', { create: true });
    await log.getDirectoryHandle('alt', { create: true });
    expect(await t.listLogs()).toEqual(['dev-a.jsonl']);
    expect(await t.readSnapshot('dev-a.json')).toBeUndefined();
    expect(await t.readLog('fehlt.jsonl')).toBe('');
    await t.writeSnapshot('dev-a.json', '{}');
    expect(await t.listSnapshots()).toEqual(['dev-a.json']);
  });

  it('hängt an der Byte-Position an — auch nach Umlauten und Emoji', async () => {
    const root = new FakeDir('r');
    const t = fsaTransport(root);
    await t.appendLog('dev-a.jsonl', 'Grüße 😀\n');
    await t.appendLog('dev-a.jsonl', 'Äpfel\n');
    expect(text(root, 'log', 'dev-a.jsonl')).toBe('Grüße 😀\nÄpfel\n');
    await t.writeLog('dev-a.jsonl', 'neu\n');
    expect(await t.readLog('dev-a.jsonl')).toBe('neu\n');
  });

  it('ein abgebrochener Schreibvorgang hinterlässt die alte Datei, nie eine halbe', async () => {
    const root = new FakeDir('r');
    const t = fsaTransport(root);
    await t.appendLog('dev-a.jsonl', 'eins\n');
    (await (await root.getDirectoryHandle('log')).getFileHandle('dev-a.jsonl')).failWrites = true;
    await expect(t.appendLog('dev-a.jsonl', 'zwei\n')).rejects.toThrow('Platte voll');
    expect(await t.readLog('dev-a.jsonl')).toBe('eins\n');
  });

  it('r13-su1: Platzhalter werden abgewartet – „.<name>.icloud“ steht unter seinem Namen in der Liste, Lesen wartet; eine Cloud-Datei ohne Inhalt (NotReadableError) ebenso; nie leer, nie fehlend', async () => {
    const root = new FakeDir('iCloud Drive/Shoji');
    const t = fsaTransport(root);
    expect(t.delayedListing).toBe(true);
    root.put('log/dev-a.jsonl', 'x\n');
    root.placeholder('log/dev-b.jsonl');
    expect(await t.listLogs()).toEqual(['dev-a.jsonl', 'dev-b.jsonl']);
    await expect(t.readLog('dev-b.jsonl')).rejects.toMatchObject({ kind: 'waiting' });
    root.fileAt('log/dev-a.jsonl')!.pending = true;
    await expect(t.readLog('dev-a.jsonl')).rejects.toMatchObject({ kind: 'waiting', message: expect.stringContaining('„dev-a.jsonl“') });
    root.placeholder('manifest.json');
    expect(await t.listFiles('')).toEqual(['log/', 'manifest.json']);
    await expect(t.createFile('manifest.json', 'neu')).rejects.toMatchObject({ kind: 'waiting' });
    // a media file whose placeholder is there counts as there (its name is its content's)
    const asset = `assets/ab/${'ab'.repeat(32)}.json`;
    root.placeholder(asset);
    expect(await t.writeAsset!(asset, 'x')).toBe(false);
    await expect(t.readAsset!(asset)).rejects.toMatchObject({ kind: 'waiting' });
  });

  it('schreibt nur sichere Dateinamen', async () => {
    const t = fsaTransport(new FakeDir('r'));
    await expect(t.appendLog('../x.jsonl', 'x')).rejects.toThrow();
    await expect(t.writeSnapshot('Dev A.json', 'x')).rejects.toThrow();
  });

  it('zwei Geräte gleichen über denselben Ordner ab', async () => {
    const root = new FakeDir('r');
    const T = Date.UTC(2026, 9, 9, 12, 0, 0);
    const opsA = settingsToOps({ snapMinutes: 30 }, packHlc({ wall: T, counter: 0, node: 'dev-a' }), 'dev-a');
    await runSync(fsaTransport(root), { outbox: opsA }, 'dev-a', () => T);
    const opsB = settingsToOps({ hideDone: true }, packHlc({ wall: T + 1, counter: 0, node: 'dev-b' }), 'dev-b');
    const rb = await runSync(fsaTransport(root), { outbox: opsB }, 'dev-b', () => T + 1);
    const ra = await runSync(fsaTransport(root), { outbox: [] }, 'dev-a', () => T + 2);
    expect(ra.data.settings).toEqual({ hideDone: true, snapMinutes: 30 });
    expect(rb.data.settings).toEqual(ra.data.settings);
    expect([...root.dirs.get('log')!.files.keys()].sort()).toEqual(['dev-a.jsonl', 'dev-b.jsonl']);
  });
});

describe('Ordnerwahl ohne File System Access API', () => {
  it('meldet „nicht verfügbar“ statt zu scheitern', async () => {
    expect(isSyncFolderAvailable()).toBe(false);
    await expect(pickSyncFolder()).rejects.toBeInstanceOf(SyncUnavailableError);
    expect(await restoreSyncFolder()).toBeUndefined();
  });
});

describe('Ordnerwahl mit File System Access API (Dialog nachgebildet, Handle in IndexedDB gemerkt)', () => {
  afterEach(async () => {
    await forgetSyncFolder();
    vi.unstubAllGlobals();
  });

  /** showDirectoryPicker liefert nacheinander die Ordner aus `queue`; ein leerer Eintrag = abgebrochen (AbortError). */
  function stubPicker(queue: (FakeDir | null)[]) {
    const showDirectoryPicker = vi.fn(async () => {
      const next = queue.shift();
      if (!next) throw Object.assign(new Error('abgebrochen'), { name: 'AbortError' });
      return next;
    });
    vi.stubGlobal('window', { isSecureContext: true, showDirectoryPicker });
    return showDirectoryPicker;
  }

  it('erkennt den gemerkten Ordner wieder (isSameEntry) – dann behält der Abgleich die Basis', async () => {
    const picker = stubPicker([new FakeDir('Dropbox/Kalender'), new FakeDir('Dropbox/Kalender'), new FakeDir('OneDrive/Kalender')]);
    expect(isSyncFolderAvailable()).toBe(true);
    expect(await pickSyncFolder()).toMatchObject({ name: 'Dropbox/Kalender', sameAsRemembered: false }); // noch nichts gemerkt
    expect(await pickSyncFolder()).toMatchObject({ name: 'Dropbox/Kalender', sameAsRemembered: true });
    expect(await pickSyncFolder()).toMatchObject({ name: 'OneDrive/Kalender', sameAsRemembered: false });
    expect(picker).toHaveBeenCalledWith({ id: SYNC_PICKER_ID, mode: 'readwrite' });
    expect((await restoreSyncFolder())?.name).toBe('OneDrive/Kalender'); // der zuletzt gewählte ist gemerkt
  });

  it('nach „Ordner vergessen“ ist nichts gemerkt; abgebrochene Wahl liefert undefined und ändert nichts', async () => {
    stubPicker([new FakeDir('A'), null, new FakeDir('A')]);
    await pickSyncFolder();
    expect(await pickSyncFolder()).toBeUndefined();
    expect((await restoreSyncFolder())?.name).toBe('A');
    await forgetSyncFolder();
    expect(await restoreSyncFolder()).toBeUndefined();
    expect(await pickSyncFolder()).toMatchObject({ name: 'A', sameAsRemembered: false });
  });

  it('ohne isSameEntry (ältere Browser) gilt ein Ordner nie als derselbe', async () => {
    const plain = Object.assign(new FakeDir('A'), { isSameEntry: undefined });
    stubPicker([new FakeDir('A'), plain]);
    await pickSyncFolder();
    expect(await pickSyncFolder()).toMatchObject({ name: 'A', sameAsRemembered: false });
  });
});

describe('r13-sic2 (Anforderung 4): der PC über iCloud für Windows', () => {
  it('ein Lesefehler einer nicht geladenen Datei heißt „wartet“, nie „fehlt“; ein entzogenes Recht bleibt, was es ist; Gegenprobe: eine wirklich fehlende Datei fehlt', async () => {
    const root = new FakeDir('iCloudDrive/Shoji');
    const t = fsaTransport(root);
    for (const kind of ['UnknownError', 'AbortError', 'InvalidStateError', 'NotReadableError']) {
      root.put('log/dev-b.jsonl', 'x\n').readError = kind === 'NotReadableError' ? undefined : kind;
      if (kind === 'NotReadableError') root.fileAt('log/dev-b.jsonl')!.pending = true;
      await expect(t.readLog('dev-b.jsonl'), kind).rejects.toMatchObject({ name: 'FileStoreError', kind: 'waiting' });
    }
    root.put('snapshot/dev-b.json', '{}').readError = 'SecurityError';
    await expect(t.readSnapshot('dev-b.json')).rejects.toMatchObject({ name: 'SecurityError' });
    expect(await t.readSnapshot('fehlt.json')).toBeUndefined();
    expect(await t.readFile('devices/fehlt.json')).toBeUndefined();
  });

  it('Kopien mit Windows-Namen werden gelesen – nur Namen mit LOG_EXT; die eigene wird nach dem Vereinigen entfernt, die eines anderen Geräts nie', async () => {
    const root = new FakeDir('iCloudDrive/Shoji');
    const line = (dev: string, seq: number, id: string) =>
      encodeLogLine(createLogLine({ hlc: packHlc({ wall: Date.UTC(2026, 10, 14), counter: seq, node: dev }), deviceId: dev, entity: 'column', id, kind: 'put', fields: { name: id, colorKey: 'blue', order: seq, createdAt: 1, updatedAt: 1 } }, seq));
    root.put('log/dev-a.jsonl', line('dev-a', 1, 'c1'));
    root.put('log/dev-a (1).jsonl', line('dev-a', 1, 'c1') + line('dev-a', 2, 'c2'));
    root.put('log/dev-b - Kopie.jsonl', line('dev-b', 1, 'c3'));
    root.put('log/dev-b.jsonl.crswap', line('dev-b', 2, 'c4'));
    const t = fsaTransport(root);
    expect(await t.listLogs()).toEqual(['dev-a (1).jsonl', 'dev-a.jsonl', 'dev-b - Kopie.jsonl']);
    const r = await runSync(t, { outbox: [] }, 'dev-a', () => Date.UTC(2026, 10, 14, 1));
    expect(r.data.columns.map((c) => c.id).sort()).toEqual(['c1', 'c2', 'c3']);
    expect([...root.dirAt('log').files.keys()].sort()).toEqual(['dev-a.jsonl', 'dev-b - Kopie.jsonl', 'dev-b.jsonl.crswap']);
  });

  it('R13-SIC2-B4: die Listen nennen Seite und Bericht wartende Dateien (Platzhalter, ein Lesen, das wartete) und Windows-Kopien – ohne Upload-Werte, also nie „Upload-Stand unbekannt“; Gegenprobe: geladen zählt nichts', async () => {
    const root = new FakeDir('iCloudDrive/Shoji');
    root.put('manifest.json', '{}');
    root.put('log/dev-a.jsonl', 'x\n');
    root.put('log/dev-b.jsonl', 'y\n').pending = true;
    root.put('log/dev-c (1).jsonl', 'z\n');
    root.put('snapshot/dev-b.json', '{}');
    root.placeholder('snapshot/dev-b.json');
    root.put('devices/dev-b - Kopie.json', '{}');
    const t = fsaTransport(root);
    for (const dir of ['', 'log', 'snapshot', 'devices']) await t.listFiles(dir);
    await expect(t.readLog('dev-b.jsonl')).rejects.toMatchObject({ kind: 'waiting' });
    const s = summarizeStore(t.inventory!());
    expect(s).toEqual({ waiting: 2, uploading: 0, uploadUnknown: 0, conflictVersions: 0, copies: 2, manifestCopies: 0, noUploadValues: true });
    // the file arrives and is read: no longer waiting
    root.fileAt('log/dev-b.jsonl')!.pending = false;
    expect(await t.readLog('dev-b.jsonl')).toBe('y\n');
    expect(summarizeStore(t.inventory!()).waiting).toBe(1);
  });
});
