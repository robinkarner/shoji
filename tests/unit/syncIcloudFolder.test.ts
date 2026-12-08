// The iOS sync folder in the core (r13-sic1): folderStore and folderTransport over the module double tests/fakes/icloudFolder.ts.
// „Waiting“ is never „missing“ (G1), a hanging read holds up neither writes nor the background grace and ends after the limit
// as „waiting“ (G5, P-SIC1-4 with a cancel() that does nothing), paths stay inside the folder (G2), the version of a file is its
// modification time and size (P-SIC1-2). The same folder runs through the storage conformance series as its eighth store
// (tests/unit/syncConformance.test.ts, ICLOUD_ADAPTER).

import { describe, expect, it } from 'vitest';

import {
  FOLDER_DENIED_TEXT,
  FOLDER_LIMIT_MS,
  FOLDER_LOCAL_TEXT,
  folderCodeOf,
  folderDropsAccess,
  type FolderErrorCode,
  type FolderPort,
  folderStore,
  FolderStoreError,
  folderStoreError,
  folderTransport,
  SYNC_FOLDER_HANDLE,
} from '../../src/core/sync/folderStore';
import { MANIFEST_FILE } from '../../src/core/sync/transport';
import { inspectTarget } from '../../src/core/sync/workspace';
import { IcloudWorld, type IcloudModule } from '../fakes/icloudFolder';

const options = (world: IcloudWorld) => ({ label: 'iCloud Drive', after: world.after });
const transportOf = (world: IcloudWorld, module: IcloudModule) => folderTransport(module, SYNC_FOLDER_HANDLE, options(world));

/** Lets every answer of the double through (it has no real timers: one macrotask drains all microtasks). */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Where a promise stands now, without waiting for it (its rejection counts as handled). */
async function stateOf(p: Promise<unknown>): Promise<'pending' | 'resolved' | 'rejected'> {
  let state: 'pending' | 'resolved' | 'rejected' = 'pending';
  p.then(
    () => void (state = 'resolved'),
    () => void (state = 'rejected'),
  );
  await flush();
  return state;
}

describe('iCloud-Ordner: wartet ist nicht fehlt (G1)', () => {
  it('eine Datei, deren Inhalt noch in iCloud liegt (Platzhalter bis 60 s), wartet – nie leer, nie fehlend; die Liste stößt das Laden an', async () => {
    const world = new IcloudWorld({ maxDelayMs: 10_000, placeholderMs: 60_000, downloadMs: 2_000 });
    const a = transportOf(world, world.device('a'));
    await a.appendLog('dev-a.jsonl', 'zeile\n');
    await a.writeFile('devices/dev-a.json', '{"n":1}');
    world.advance(10_001);
    const late = world.device('c');
    // listed under its own name, in the cloud, without a version of content
    expect((await late.list(SYNC_FOLDER_HANDLE, 'log')).map((e) => [e.name, e.state, e.version])).toEqual([['dev-a.jsonl', 'cloud', '']]);
    const module = world.device('b');
    const b = transportOf(world, module);
    expect(await b.listLogs()).toEqual(['dev-a.jsonl']);
    await expect(b.readLog('dev-a.jsonl')).rejects.toMatchObject({ kind: 'waiting' });
    await expect(b.readFile('devices/dev-a.json')).rejects.toMatchObject({ kind: 'waiting' });
    // the listing of log/ fetched the log ahead; the read of devices/ started its download
    expect(module.calls).toContain('prefetch');
    expect((await module.list(SYNC_FOLDER_HANDLE, 'log'))[0].state).toBe('loading');
    world.advance(2_000);
    expect(await b.readLog('dev-a.jsonl')).toBe('zeile\n');
    expect(await b.readFile('devices/dev-a.json')).toBe('{"n":1}');
  });

  it('nur ohne Datei und ohne Platzhalter fehlt sie; ein frischer Ordner mit dem Manifest als Platzhalter ist nie leer', async () => {
    const world = new IcloudWorld({ placeholderMs: 60_000 });
    const b = transportOf(world, world.device('b'));
    expect(await b.readLog('fehlt.jsonl')).toBe('');
    expect(await b.readSnapshot('fehlt.json')).toBeUndefined();
    expect(await b.readFile(MANIFEST_FILE)).toBeUndefined();
    world.put(MANIFEST_FILE, '{}');
    world.placeholder(MANIFEST_FILE);
    expect(await inspectTarget(transportOf(world, world.device('c')), { sleep: async (ms) => world.advance(ms) })).toEqual({ kind: 'waiting' });
  });

  it('eine während des Laufs ausgelagerte Datei wartet, auch das eigene Log; danach ist sie wieder da', async () => {
    const world = new IcloudWorld({ downloadMs: 1_000 });
    const a = transportOf(world, world.device('a'));
    await a.appendLog('dev-a.jsonl', 'eins\n');
    world.evict('a', 'log/dev-a.jsonl');
    await expect(a.readLog('dev-a.jsonl')).rejects.toMatchObject({ kind: 'waiting' });
    // appending to a log that is not here never writes a shorter one
    await expect(a.appendLog('dev-a.jsonl', 'zwei\n')).rejects.toMatchObject({ kind: 'waiting' });
    expect(world.dump().get('log/dev-a.jsonl')).toBe('eins\n');
    world.advance(1_000);
    await a.appendLog('dev-a.jsonl', 'zwei\n');
    expect(world.dump().get('log/dev-a.jsonl')).toBe('eins\nzwei\n');
  });

  it('der Ordner ist weg: „Ordner neu wählen“, nie ein leerer Ordner', async () => {
    const world = new IcloudWorld();
    const t = transportOf(world, world.device('a'));
    world.folder().gone = true;
    await expect(t.listFiles('')).rejects.toMatchObject({ kind: 'not-found' });
    await expect(inspectTarget(t, { sleep: async (ms) => world.advance(ms) })).rejects.toMatchObject({ kind: 'not-found' });
  });
});

describe('iCloud-Ordner: Obergrenze und Warteschlangen (G5, P-SIC1-4)', () => {
  it('Lesen hängt: Schreiben und Schonfrist laufen durch, das Lesen endet nach 10 s als „wartet“; cancel() bewirkt nichts, das nächste Lesen bekommt eine neue Warteschlange', async () => {
    const world = new IcloudWorld();
    const module = world.device('a');
    const t = transportOf(world, module);
    world.put('log/dev-b.jsonl', 'b\n');
    world.put('log/dev-c.jsonl', 'c\n');
    world.hang('read', 'log/dev-b.jsonl');
    const reading = t.readLog('dev-b.jsonl');
    expect(await stateOf(reading)).toBe('pending');
    expect(world.hanging).toBe(1); // the read is in the module and hangs
    // the write lane and the grace are free
    await t.writeLog('dev-a.jsonl', 'a\n');
    expect(world.dump().get('log/dev-a.jsonl')).toBe('a\n');
    await module.backgroundGrace(true);
    expect(module.graceActive).toBe(true);
    world.advance(FOLDER_LIMIT_MS - 1);
    expect(await stateOf(reading)).toBe('pending');
    world.advance(1);
    await expect(reading).rejects.toMatchObject({ kind: 'waiting' });
    expect(world.cancels).toBe(1); // the module cancelled the coordinator – and the hung block goes on hanging
    expect(await t.readLog('dev-c.jsonl')).toBe('c\n');
    world.release();
    await flush();
    await module.backgroundGrace(false);
  });

  it('Gegenprobe: ein Modul mit einer einzigen Warteschlange lässt das Schreiben hinter dem hängenden Lesen warten – der Fall oben fiele durch', async () => {
    const world = new IcloudWorld({ oneQueue: true });
    const t = transportOf(world, world.device('a'));
    world.put('log/dev-b.jsonl', 'b\n');
    world.hang('read', 'log/dev-b.jsonl');
    const reading = t.readLog('dev-b.jsonl');
    expect(await stateOf(reading)).toBe('pending');
    expect(world.hanging).toBe(1);
    const writing = t.writeLog('dev-a.jsonl', 'a\n');
    expect(await stateOf(writing)).toBe('pending');
    world.advance(FOLDER_LIMIT_MS);
    await expect(reading).rejects.toMatchObject({ kind: 'waiting' });
    await expect(writing).rejects.toMatchObject({ kind: 'offline' });
    expect(world.dump().has('log/dev-a.jsonl')).toBe(false);
    world.release();
  });

  it('die 10 s zählen ab dem Aufruf: ein Lesen hinter einem hängenden endet 10 s nach seinem eigenen Aufruf, ein späteres läuft sofort', async () => {
    const world = new IcloudWorld();
    const module = world.device('a');
    world.put('a.json', '1');
    world.put('b.json', '2');
    world.hang('read', 'a.json');
    const first = module.read(SYNC_FOLDER_HANDLE, 'a.json');
    expect(await stateOf(first)).toBe('pending');
    expect(world.hanging).toBe(1); // started and hanging
    world.advance(6_000);
    const second = module.read(SYNC_FOLDER_HANDLE, 'b.json');
    expect(await stateOf(second)).toBe('pending'); // waits behind it
    world.advance(4_000);
    await expect(first).rejects.toMatchObject({ code: 'timeout' });
    expect(await stateOf(second)).toBe('pending');
    await expect(module.read(SYNC_FOLDER_HANDLE, 'b.json')).resolves.toMatchObject({ text: '2' });
    world.advance(5_999);
    expect(await stateOf(second)).toBe('pending');
    world.advance(1);
    await expect(second).rejects.toMatchObject({ code: 'timeout' });
    // the hung read ends late: its answer is dropped, nothing settles twice
    world.release();
    await flush();
    expect(world.cancels).toBe(2);
  });

  it('Schreiben hängt: es endet nach 10 s als „offline“ (nie als fehlend), Lesen läuft weiter', async () => {
    const world = new IcloudWorld();
    const t = transportOf(world, world.device('a'));
    world.put('devices/dev-b.json', '{}');
    world.hang('write', 'log/dev-a.jsonl');
    const writing = t.writeLog('dev-a.jsonl', 'a\n');
    expect(await stateOf(writing)).toBe('pending');
    expect(world.hanging).toBe(1);
    expect(await t.readFile('devices/dev-b.json')).toBe('{}');
    world.advance(FOLDER_LIMIT_MS);
    await expect(writing).rejects.toMatchObject({ kind: 'offline' });
    world.release();
    await flush();
    expect(world.dump().has('log/dev-a.jsonl')).toBe(false); // R13-SIC1-B6: the late block writes nothing
  });

  it('R13-SIC1-B6: ein Schreiben oder Löschen, dessen Frist abgelaufen ist, ändert nichts, wenn es spät durchkommt – auch keinen neueren Stand', async () => {
    const world = new IcloudWorld();
    const module = world.device('a');
    world.put('devices/dev-a.json', 'alt');
    world.hang('write', 'devices/dev-a.json');
    const late = module.write(SYNC_FOLDER_HANDLE, 'devices/dev-a.json', 'spät', 'always', '');
    expect(await stateOf(late)).toBe('pending');
    world.advance(FOLDER_LIMIT_MS);
    await expect(late).rejects.toMatchObject({ code: 'timeout' });
    world.put('devices/dev-a.json', 'neu'); // the caller has moved on: a newer state
    world.release();
    await flush();
    expect(world.dump().get('devices/dev-a.json')).toBe('neu');
    world.hang('remove', 'devices/dev-a.json');
    const gone = module.remove(SYNC_FOLDER_HANDLE, 'devices/dev-a.json');
    world.advance(FOLDER_LIMIT_MS);
    await expect(gone).rejects.toMatchObject({ code: 'timeout' });
    world.release();
    await flush();
    expect(world.dump().get('devices/dev-a.json')).toBe('neu');
    // in time, the same calls go through
    await module.write(SYNC_FOLDER_HANDLE, 'devices/dev-a.json', 'jetzt', 'always', '');
    expect(world.dump().get('devices/dev-a.json')).toBe('jetzt');
  });

  it('ein Modul, das nie antwortet: folderStore beendet jeden Aufruf selbst nach 10 s – Liste und Lesen „wartet“, Schreiben und Löschen „offline“', async () => {
    const world = new IcloudWorld();
    const dead = new Proxy({}, { get: () => () => new Promise(() => undefined) }) as FolderPort;
    const store = folderStore(dead, SYNC_FOLDER_HANDLE, options(world));
    const calls = [store.list('log'), store.read('log/x.jsonl'), store.write('log/x.jsonl', 'x', { overwrite: true }), store.remove('log/x.jsonl')];
    for (const c of calls) expect(await stateOf(c)).toBe('pending');
    world.advance(FOLDER_LIMIT_MS);
    await expect(calls[0]).rejects.toMatchObject({ kind: 'waiting' });
    await expect(calls[1]).rejects.toMatchObject({ kind: 'waiting' });
    await expect(calls[2]).rejects.toMatchObject({ kind: 'offline' });
    await expect(calls[3]).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('iCloud-Ordner: Pfade, Versionen, Anlegen', () => {
  it('Pfade bleiben im Ordner (G2): „..“, absolute, leere und versteckte Teile lehnt der Kern ab, ohne das Modul zu fragen – und das Modul ebenso', async () => {
    const world = new IcloudWorld();
    const module = world.device('a');
    const store = folderStore(module, SYNC_FOLDER_HANDLE, options(world));
    for (const p of ['../raus.json', '/etc/passwd', 'log//x.jsonl', 'log/../x.json', '.versteckt', 'log/.x.jsonl.icloud', '']) {
      await expect(store.read(p)).rejects.toMatchObject({ kind: 'invalid' });
      await expect(store.write(p, 'x', { overwrite: true })).rejects.toMatchObject({ kind: 'invalid' });
      await expect(store.remove(p)).rejects.toMatchObject({ kind: 'invalid' });
    }
    expect(module.calls).toEqual([]);
    await expect(module.write(SYNC_FOLDER_HANDLE, '../raus.json', 'x', 'always', '')).rejects.toMatchObject({ code: 'invalidPath' });
    await expect(module.write('fremd', 'x.json', 'x', 'always', '')).rejects.toMatchObject({ code: 'denied' });
    expect(world.dump().size).toBe(0);
  });

  it('Version aus Änderungszeit und Größe (P-SIC1-2): zwei schnelle Schreibzugriffe gleicher Größe verzögern höchstens, verlieren nie', async () => {
    const world = new IcloudWorld({ mtimeStepMs: 1_000 });
    const a = transportOf(world, world.device('a'));
    const b = transportOf(world, world.device('b'));
    await a.writeFile('devices/dev-a.json', '{"n":1}');
    expect(await b.listFiles('devices')).toEqual(['dev-a.json']);
    expect(await b.readFile('devices/dev-a.json')).toBe('{"n":1}');
    world.advance(100);
    await a.writeFile('devices/dev-a.json', '{"n":2}'); // same second, same size: the same version
    await b.listFiles('devices');
    expect(await b.readFile('devices/dev-a.json')).toBe('{"n":1}'); // late, from the cache
    world.advance(1_000);
    await a.writeFile('devices/dev-a.json', '{"n":3}');
    await b.listFiles('devices');
    expect(await b.readFile('devices/dev-a.json')).toBe('{"n":3}');
    expect(world.dump().get('devices/dev-a.json')).toBe('{"n":3}');
  });

  it('„nur neu“ ist auf dem Gerät atomar: zwei gleichzeitige Anlagen, genau eine gewinnt; ein Platzhalter gilt als vorhanden', async () => {
    const world = new IcloudWorld({ placeholderMs: 60_000 });
    const [x, y] = await Promise.all([transportOf(world, world.device('a')).createFile(MANIFEST_FILE, 'A'), transportOf(world, world.device('a')).createFile(MANIFEST_FILE, 'B')]);
    expect([x, y].filter(Boolean)).toHaveLength(1);
    expect(world.dump().get(MANIFEST_FILE)).toBe(x ? 'A' : 'B');
    // another device sees the manifest only as a placeholder: still „there“, no second manifest
    expect(await transportOf(world, world.device('b')).createFile(MANIFEST_FILE, 'C')).toBe(false);
    expect(world.dump().get(MANIFEST_FILE)).toBe(x ? 'A' : 'B');
  });

  it('das Doppel: Konfliktversion, umbenannte Kopie, Upload-Rückstau und fehlende Upload-Werte', async () => {
    const world = new IcloudWorld({ maxDelayMs: 5_000, uploadMs: 3_000, seed: 2 });
    const a = world.device('a');
    const b = world.device('b');
    await Promise.all([a.write(SYNC_FOLDER_HANDLE, MANIFEST_FILE, 'A', 'new', ''), b.write(SYNC_FOLDER_HANDLE, MANIFEST_FILE, 'B', 'new', '')]);
    expect((await a.list(SYNC_FOLDER_HANDLE, ''))[0]).toMatchObject({ upload: 'uploading', conflicts: 1 });
    world.settle();
    const c = world.device('c');
    expect((await c.read(SYNC_FOLDER_HANDLE, MANIFEST_FILE))?.text).toBe('B');
    const versions = await c.conflictVersions(SYNC_FOLDER_HANDLE, MANIFEST_FILE);
    expect(versions).toHaveLength(1);
    expect(await c.readVersion(SYNC_FOLDER_HANDLE, MANIFEST_FILE, versions[0].id)).toBe('A');
    await c.resolveConflicts(SYNC_FOLDER_HANDLE, MANIFEST_FILE);
    expect((await a.list(SYNC_FOLDER_HANDLE, ''))[0]).toMatchObject({ upload: 'uploaded', conflicts: 0 });
    const copies = new IcloudWorld({ maxDelayMs: 5_000, conflicts: 'copies', uploadValues: false });
    await copies.device('a').write(SYNC_FOLDER_HANDLE, 'log/x.jsonl', 'a', 'always', '');
    await copies.device('b').write(SYNC_FOLDER_HANDLE, 'log/x.jsonl', 'b', 'always', '');
    copies.settle();
    const listed = await copies.device('c').list(SYNC_FOLDER_HANDLE, 'log');
    expect(listed.map((e) => [e.name, e.upload])).toEqual([
      ['x 2.jsonl', 'unknown'],
      ['x.jsonl', 'unknown'],
    ]);
  });
});

describe('iCloud-Ordner: feste Codes (P-SIC1-1) und Konfliktversionen eines Platzhalters (R13-SIC1-B1)', () => {
  it('jeder Code des Moduls wird ein Fehler des Speichers mit seinem Code; nur „denied“ und „notFound“ entwerten den Ordner', () => {
    const cases: [FolderErrorCode, string, boolean][] = [
      ['waiting', 'waiting', false],
      ['timeout', 'waiting', false],
      ['denied', 'forbidden', true],
      ['notFound', 'not-found', true],
      ['notInICloud', 'invalid', false],
      ['conflict', 'conflict', false],
      ['busy', 'conflict', false],
      ['invalidPath', 'invalid', false],
      ['io', 'server', false],
    ];
    for (const [code, kind, drops] of cases) {
      const e = folderStoreError(Object.assign(new Error(code), { code }), 'iCloud Drive', 'log/a.jsonl', 'waiting');
      expect(e).toBeInstanceOf(FolderStoreError);
      expect([e.kind, folderCodeOf(e), folderDropsAccess(folderCodeOf(e))]).toEqual([kind, code, drops]);
    }
    expect(folderStoreError(Object.assign(new Error('x'), { code: 'denied' }), 'iCloud Drive', 'a', 'offline').message).toBe(FOLDER_DENIED_TEXT);
    expect(folderStoreError(Object.assign(new Error('x'), { code: 'notInICloud' }), 'iCloud Drive', 'a', 'offline').message).toBe(FOLDER_LOCAL_TEXT);
    expect(folderStoreError(Object.assign(new Error('x'), { code: 'timeout' }), 'iCloud Drive', 'a', 'offline').kind).toBe('offline');
    // a DOMException's numeric code, an HTTP store error and the unavailable error carry no folder code
    expect([folderCodeOf({ code: 8 }), folderCodeOf(new Error('x')), folderCodeOf({ code: 'unavailable' })]).toEqual([undefined, undefined, undefined]);
  });

  it('Konfliktversion lesen und lösen prüfen den Zustand zuerst: ein Platzhalter wartet (Laden angestoßen), wird nie gelesen', async () => {
    const world = new IcloudWorld({ maxDelayMs: 5_000, downloadMs: 1_000, seed: 2 });
    const a = world.device('a');
    const b = world.device('b');
    await Promise.all([a.write(SYNC_FOLDER_HANDLE, MANIFEST_FILE, 'A', 'new', ''), b.write(SYNC_FOLDER_HANDLE, MANIFEST_FILE, 'B', 'new', '')]);
    world.settle();
    world.placeholder(MANIFEST_FILE);
    const c = world.device('c');
    const [version] = await c.conflictVersions(SYNC_FOLDER_HANDLE, MANIFEST_FILE);
    await expect(c.readVersion(SYNC_FOLDER_HANDLE, MANIFEST_FILE, version.id)).rejects.toMatchObject({ code: 'waiting' });
    await expect(c.resolveConflicts(SYNC_FOLDER_HANDLE, MANIFEST_FILE)).rejects.toMatchObject({ code: 'waiting' });
    await expect(c.resolveConflicts(SYNC_FOLDER_HANDLE, 'log/fehlt.jsonl')).resolves.toBeUndefined();
    await expect(c.readVersion(SYNC_FOLDER_HANDLE, 'log/fehlt.jsonl', '1')).rejects.toMatchObject({ code: 'notFound' });
    world.download(MANIFEST_FILE);
    world.advance(1_001);
    expect(await c.readVersion(SYNC_FOLDER_HANDLE, MANIFEST_FILE, version.id)).toBe('A');
  });
});
