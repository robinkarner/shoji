// The probe of the iOS sync folder (r13-sip, P-SIP-1, P-SIP-2): run over the module double tests/fakes/icloudFolder.ts on two
// devices (late listings, placeholders, upload backlog). G1: only a folder without manifest.json, only below
// shoji-probe/<device>/, removed afterwards; the remembered sync folder untouched. Evaluation (median, maximum, clock offset,
// placeholders) at fixed times. G3: the report has no contents – a guard with a counter-check. The load test with small sizes.

import { describe, expect, it } from 'vitest';

import {
  acksOf,
  clockOffset,
  heldProbeFiles,
  median,
  PING_COUNT,
  pickProbeFolder,
  pingDirections,
  placeholderStats,
  probeDeviceDir,
  probeFiles,
  type ProbeDeps,
  type ProbeResult,
  PROBE_RELIST_MS,
  removeProbeDirs,
  runFolderProbe,
  timeStats,
} from '../../src/core/sync/folderProbe';
import { FOLDER_LIMIT_MS, type FolderEntry, type FolderPort } from '../../src/core/sync/folderStore';
import { LOAD_ITEMS, LOAD_PARTS, type LoadResult, runLoadProbe } from '../../src/core/sync/loadProbe';
import {
  type KeptReport,
  keepPart,
  keptLoadPart,
  keptProbePart,
  keptReportText,
  keptSummary,
  loadSummaryText,
  parseKeptReport,
  PROBE_REFUSED_TEXT,
  probeReport,
  type ProbeFacts,
} from '../../src/core/sync/probeReport';
import { IcloudWorld, type IcloudModule, SYNC_FOLDER } from '../fakes/icloudFolder';
import { webCryptoPort } from './webCryptoPort';

const PROBE = 'Probe-Ordner-q7x';
const FACTS: ProbeFacts = { app: 'Shoji 1.0.0 (3) · Stand abc1234 · 14.11.2026', device: 'iPad', os: '18.1', engine: 'Hermes' };

interface Touch {
  op: 'write' | 'remove';
  path: string;
  text?: string;
}

/** The module with every write and removal recorded (path and text). */
function spied(m: IcloudModule): { port: FolderPort; touched: Touch[] } {
  const touched: Touch[] = [];
  const port: FolderPort = {
    pickFolder: (r) => m.pickFolder(r),
    restoreFolder: () => m.restoreFolder(),
    forgetFolder: () => m.forgetFolder(),
    release: (h) => m.release(h),
    installMarker: (c) => m.installMarker(c),
    list: (h, d) => m.list(h, d),
    read: (h, p) => m.read(h, p),
    write: (h, p, t, mode, v) => {
      touched.push({ op: 'write', path: p, text: t });
      return m.write(h, p, t, mode, v);
    },
    remove: (h, p) => {
      touched.push({ op: 'remove', path: p });
      return m.remove(h, p);
    },
    conflictVersions: (h, p) => m.conflictVersions(h, p),
    readVersion: (h, p, id) => m.readVersion(h, p, id),
    resolveConflicts: (h, p) => m.resolveConflicts(h, p),
    prefetch: (h, p) => m.prefetch(h, p),
    backgroundGrace: (s) => m.backgroundGrace(s),
  };
  return { port, touched };
}

const deps = (world: IcloudWorld, port: FolderPort, deviceId: string, extra: Partial<ProbeDeps> = {}): ProbeDeps => ({
  port,
  deviceId,
  now: () => world.now,
  sleep: (ms) => new Promise<void>((go) => world.after(ms, go)),
  after: world.after,
  ...extra,
});

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Moves the double's clock in steps of 250 ms until every run has ended. */
async function drive<T>(world: IcloudWorld, runs: Promise<T>[]): Promise<T[]> {
  let done = false;
  const all = Promise.all(runs).finally(() => void (done = true));
  for (let i = 0; i < 4000 && !done; i++) {
    await flush();
    world.advance(250);
  }
  return all;
}

const later = <T>(world: IcloudWorld, ms: number, run: () => Promise<T>) => new Promise<void>((go) => world.after(ms, go)).then(run);

/** Every marker the report must not contain (and which the counter-check finds when it is there). */
const leaks = (report: string, markers: readonly string[]) => markers.filter((m) => m && report.includes(m));

/** Two devices probe the same folder, the iPhone 7 s after the iPad. */
async function twoDevices() {
  const world = new IcloudWorld({ maxDelayMs: 4_000, placeholderMs: 3_000, downloadMs: 1_500, uploadMs: 5_000 });
  world.put('manifest.json', '{"v":2}'); // the remembered sync folder of both
  const syncBefore = world.dump();
  const ipad = world.device('ipad');
  const iphone = world.device('iphone');
  ipad.picks.push(PROBE);
  iphone.picks.push(PROBE);
  const a = spied(ipad);
  const b = spied(iphone);
  const infoA = (await pickProbeFolder(a.port))!;
  const infoB = (await pickProbeFolder(b.port))!;
  const [ra, rb] = await drive<ProbeResult>(world, [runFolderProbe(deps(world, a.port, 'ipad-1'), infoA), later(world, 7_000, () => runFolderProbe(deps(world, b.port, 'iphone-2'), infoB))]);
  return { world, syncBefore, ipad, iphone, a, b, infoA, ra, rb };
}

describe('probe in the app (r13-sip)', () => {
  it('two devices: every step without error, 18 pings each, both directions measured, placeholders fetched and loaded', async () => {
    const { ra, rb, infoA } = await twoDevices();
    expect(infoA).toMatchObject({ name: PROBE, sameAsRemembered: false });
    expect(infoA.handle).not.toBe('sync'); // the pick without remembering (P-SIC1-5)
    for (const r of [ra, rb]) {
      expect(r.outcome).toBe('done');
      expect(r.steps.map((s) => [s.step, s.ok])).toEqual([
        ['write', true],
        ['read', true],
        ['replace', true],
        ['list', true],
        ['remove', true],
      ]);
      expect(r.pingsSent).toBe(PING_COUNT);
      expect(r.pingErrors).toEqual([]);
      expect(r.cleanup).toBeUndefined();
      expect(r.uploads).toHaveLength(1 + PING_COUNT);
      expect(r.uploads.every((u) => u !== 'unknown')).toBe(true);
    }
    // the iPad started first: the iPhone sees all its pings; the iPad most of the iPhone's
    expect(rb.sightings).toHaveLength(PING_COUNT);
    expect(ra.sightings.length).toBeGreaterThanOrEqual(PING_COUNT - 2);
    for (const s of [...ra.sightings, ...rb.sightings]) {
      expect(s.visibleAt - s.sent).toBeGreaterThanOrEqual(0);
      expect(s.visibleAt - s.sent).toBeLessThanOrEqual(4_000 + 2_000 + 1_000); // late listing + one look + a call
      expect(s.readableAt).toBeGreaterThanOrEqual(s.visibleAt);
    }
    // the other direction from the acks in the other device's pings
    expect(ra.acks.length).toBeGreaterThanOrEqual(PING_COUNT - 3);
    expect(rb.acks.length).toBeGreaterThanOrEqual(10);
    // the other device's files came as placeholders first, were fetched and arrived
    const p = placeholderStats(rb.placeholders);
    expect(p.total).toBeGreaterThan(0);
    expect(p.missing).toBe(0);
    expect(p.max).toBeLessThanOrEqual(1_500 + 2_000 + 500);
  });

  it('G1: writes and removes only below shoji-probe/<this device>/, leaves nothing; the remembered sync folder and bookmark stay, no sync call', async () => {
    const { world, syncBefore, ipad, iphone, a, b } = await twoDevices();
    for (const [spy, id] of [
      [a, 'ipad-1'],
      [b, 'iphone-2'],
    ] as const) {
      const own = probeDeviceDir(id);
      expect(own).toBe(`shoji-probe/${id}`);
      expect(spy.touched.filter((t) => t.op === 'write').every((t) => t.path.startsWith(`${own}/`))).toBe(true);
      expect(spy.touched.every((t) => t.path.startsWith(`${own}/`) || t.path === own || t.path === 'shoji-probe')).toBe(true);
      expect(spy.touched.filter((t) => t.op === 'remove').map((t) => t.path)).toContain(own);
    }
    expect(world.dump(PROBE).size).toBe(0);
    expect(world.dump()).toEqual(syncBefore);
    expect(world.bookmarks.get('ipad')).toEqual({ folder: SYNC_FOLDER, stale: false });
    for (const m of [ipad, iphone]) {
      expect(m.calls.filter((c) => c === 'pickFolder')).toHaveLength(1);
      expect(m.calls).not.toContain('restoreFolder');
      expect(m.calls).not.toContain('forgetFolder');
      expect(m.calls).not.toContain('installMarker');
    }
  });

  it('G1: a folder with manifest.json (or the sync’s folders) is refused before anything is written', async () => {
    for (const [file, refusal] of [
      ['manifest.json', 'manifest'],
      ['log/mac.jsonl', 'sync-data'],
      ['snapshot/mac.json', 'sync-data'],
    ] as const) {
      const world = new IcloudWorld();
      world.put(file, '{}', PROBE);
      const ipad = world.device('ipad');
      ipad.picks.push(PROBE);
      const a = spied(ipad);
      const r = await runFolderProbe(deps(world, a.port, 'ipad-1'), (await pickProbeFolder(a.port))!);
      expect(r).toMatchObject({ outcome: 'refused', refusal, steps: [] });
      expect(a.touched).toEqual([]);
      expect(probeReport(FACTS, r)).toContain(PROBE_REFUSED_TEXT[refusal]);
    }
  });

  it('a write that hangs ends after the limit as „timeout“; the steps that need it are skipped, the probe goes on', async () => {
    const world = new IcloudWorld();
    world.hang('write', 'shoji-probe/ipad-1/schritt.txt');
    const ipad = world.device('ipad');
    ipad.picks.push(PROBE);
    const [r] = await drive(world, [runFolderProbe(deps(world, ipad, 'ipad-1'), (await pickProbeFolder(ipad))!)]);
    expect(r.steps[0]).toMatchObject({ step: 'write', ok: false, error: 'timeout' });
    expect(r.steps[0].ms).toBeGreaterThanOrEqual(FOLDER_LIMIT_MS);
    expect(r.steps.slice(1).map((s) => s.error)).toEqual(['skipped', 'skipped', 'skipped', 'skipped']);
    expect(r.outcome).toBe('done');
    expect(r.pingsSent).toBe(PING_COUNT);
    world.release();
  });

  it('a cancelled probe (page left) cleans up and ends', async () => {
    const world = new IcloudWorld();
    const ipad = world.device('ipad');
    ipad.picks.push(PROBE);
    const start = world.now;
    const [r] = await drive(world, [runFolderProbe(deps(world, ipad, 'ipad-1', { cancelled: () => world.now - start > 30_000 }), (await pickProbeFolder(ipad))!)]);
    expect(r.outcome).toBe('cancelled');
    expect(r.pingsSent).toBeLessThan(PING_COUNT);
    expect(world.dump(PROBE).size).toBe(0);
  });
});

describe('probe evaluation at fixed times (r13-sip)', () => {
  it('median and maximum', () => {
    expect(median([])).toBeUndefined();
    expect(median([3_000, 1_000, 2_000])).toBe(2_000);
    expect(median([4_000, 1_000, 3_000, 2_000])).toBe(2_500);
    expect(timeStats([6_000, 2_000, 14_000, 4_000, 8_000])).toEqual({ count: 5, median: 6_000, max: 14_000 });
    expect(timeStats([])).toEqual({ count: 0 });
  });

  it('per direction: sichtbar and lesbar from the writer’s time; the clock offset from both medians', () => {
    const T = 1_000_000;
    const incoming = pingDirections([
      { peer: 'b', n: 0, sent: T, visibleAt: T + 4_000, readableAt: T + 6_000 },
      { peer: 'b', n: 1, sent: T + 10_000, visibleAt: T + 12_000, readableAt: T + 12_000 },
      { peer: 'b', n: 2, sent: T + 20_000, visibleAt: T + 30_000 },
    ]);
    expect(incoming).toEqual([{ peer: 'b', count: 3, visible: { count: 3, median: 4_000, max: 10_000 }, readable: { count: 2, median: 4_000, max: 6_000 } }]);
    const outgoing = timeStats([7_000, 9_000, 8_000]);
    // the other clock 2 s ahead: out = d + 2 s, in = d − 2 s
    expect(clockOffset(incoming[0].visible, outgoing)).toBe(2_000);
    expect(clockOffset(incoming[0].visible, { count: 0 })).toBeUndefined();
  });

  it('placeholders: load times of those that arrived; gone and missing apart', () => {
    expect(
      placeholderStats([
        { seenAt: 0, loadedAt: 1_500 },
        { seenAt: 10_000, loadedAt: 14_000 },
        { seenAt: 20_000, gone: true },
        { seenAt: 30_000 },
      ]),
    ).toEqual({ count: 2, median: 2_750, max: 4_000, total: 4, gone: 1, missing: 1 });
  });

  it('acks: only this device’s pings out of another device’s ping file; nothing from a broken one', () => {
    const text = JSON.stringify({ n: 3, sent: 5, seen: [['me', 0, 100, 2_100, 3_100], ['other', 0, 1, 2, null], ['me', 1, 10_100, 12_100, null], ['me', 'x']] });
    expect(acksOf(text, 'me')).toEqual([
      { n: 0, sent: 100, visibleAt: 2_100, readableAt: 3_100 },
      { n: 1, sent: 10_100, visibleAt: 12_100 },
    ]);
    expect(acksOf('{', 'me')).toEqual([]);
    expect(acksOf('{"seen":3}', 'me')).toEqual([]);
  });

  it('the report: per direction median and maximum, the clocks, placeholders, upload state, the load test', () => {
    const T = Date.UTC(2026, 10, 14, 9, 0, 0);
    const r: ProbeResult = {
      outcome: 'done',
      startedAt: T,
      endedAt: T + 192_000,
      inICloud: true,
      steps: [
        { step: 'write', ok: true, ms: 120 },
        { step: 'read', ok: false, ms: 15, error: 'waiting' },
        { step: 'replace', ok: true, ms: 130 },
        { step: 'list', ok: true, ms: 8 },
        { step: 'remove', ok: true, ms: 40 },
      ],
      uploads: ['uploaded', 'uploading', 'unknown'],
      placeholders: [
        { seenAt: 0, loadedAt: 2_000 },
        { seenAt: 0, loadedAt: 4_000 },
      ],
      pingsSent: 18,
      pingErrors: ['timeout', 'timeout', 'waiting'],
      sightings: [
        { peer: 'iphone', n: 0, sent: T, visibleAt: T + 4_000, readableAt: T + 6_000 },
        { peer: 'iphone', n: 1, sent: T + 10_000, visibleAt: T + 12_000, readableAt: T + 14_000 },
      ],
      acks: [{ peer: 'iphone', n: 0, sent: T, visibleAt: T + 7_000 }],
    };
    const report = probeReport(FACTS, r);
    expect(report.split('\n')).toEqual([
      'Probe-Bericht · Shoji',
      'App: Shoji 1.0.0 (3) · Stand abc1234 · 14.11.2026',
      'Gerät: iPad · iOS 18.1 · Hermes',
      '',
      'Probe: fertig · Beginn 2026-11-14 09:00 UTC · Dauer 3:12 min',
      'Ordner: in iCloud Drive',
      'Schritte: 4 von 5 ohne Fehler',
      '- Schreiben: ok · 120 ms',
      '- Lesen: Fehler waiting · 15 ms',
      '- Ersetzen: ok · 130 ms',
      '- Auflisten: ok · 8 ms',
      '- Löschen: ok · 40 ms',
      'Upload-Stand: teilweise lesbar (2 von 3 Dateien; hochgeladen 1, lädt hoch 1, Fehler 0, unbekannt 1)',
      'Platzhalter: 2 · geladen 2 · Ladezeit Median 3,0 s · höchstens 4,0 s',
      'Ping (alle 10 s, 3 min, Auflösung 2 s): 18 von 18 gesendet',
      '- anderes Gerät → dieses Gerät: 2 Pings · sichtbar Median 3,0 s · höchstens 4,0 s · lesbar Median 5,0 s · höchstens 6,0 s',
      '- dieses Gerät → anderes Gerät: 1 Pings bestätigt · sichtbar Median 7,0 s · höchstens 7,0 s · lesbar –',
      '- Uhren als gleich angenommen; geschätzte Abweichung: anderes Gerät geht 2,0 s vor (aus den Medianen beider Richtungen, gleich lange Wege angenommen)',
      'Fehler beim Ping: timeout ×2, waiting',
      'Aufräumen: ok',
      '',
      'Lasttest: nicht gelaufen',
    ]);
  });
});

describe('G3: the report has no contents (r13-sip)', () => {
  it('neither folder name nor device ids nor any written text – and the guard finds each of them when it is there', async () => {
    const { ra, rb, a, b } = await twoDevices();
    const written = [...a.touched, ...b.touched].filter((t) => t.text !== undefined).map((t) => t.text!);
    const names = [...a.touched, ...b.touched].map((t) => t.path.split('/').pop()!).filter((n) => n.startsWith('ping-') || n === 'schritt.txt');
    const markers = [PROBE, 'ipad-1', 'iphone-2', ...written, ...names];
    expect(written.length).toBeGreaterThan(PING_COUNT);
    for (const r of [ra, rb]) {
      const report = probeReport(FACTS, r);
      expect(leaks(report, markers)).toEqual([]);
      expect(report).not.toMatch(/\d{13}/); // no time stamp of a file
      // counter-check: the guard is not blind
      expect(leaks(`${report}\nOrdner ${PROBE}`, markers)).toEqual([PROBE]);
      expect(leaks(`${report}\n${written[0]}`, markers)).toContain(written[0]);
      expect(leaks(`${report}\nGerät ipad-1`, markers)).toEqual(['ipad-1']);
    }
  });
});

describe('load test (r13-sip, P-SIP-2)', () => {
  it('in memory at Robin’s item count (small images): every part works, sizes without contents', async () => {
    let t = 0;
    const r = await runLoadProbe({ crypto: webCryptoPort(), now: () => (t += 5), deviceId: 'ipad-1', sizes: { imageBytes: 40_000, previewBytes: 4_000, zipBytes: 60_000 } });
    expect(r.where).toBe('memory');
    expect(r.parts.map((p) => [p.part, p.ok, p.error])).toEqual(LOAD_PARTS.map((p) => [p, true, undefined]));
    expect(r.parts.find((p) => p.part === 'stock')?.size).toBeGreaterThan(LOAD_ITEMS); // a line per item and the column
    expect(r.cleanup).toBeUndefined();
    const report = probeReport(FACTS, undefined, r);
    expect(report).toContain('Lasttest: fertig · nur im Speicher');
    expect(report).toContain(`- Bestand ${LOAD_ITEMS} Elemente aufbauen: ok`);
    expect(report).not.toMatch(/Termin|Notiz|Aufgabe/); // the synthetic notes stay out
  }, 60_000);

  it('in the probe folder: only below shoji-probe/<this device>/, removed again', async () => {
    const world = new IcloudWorld();
    const ipad = world.device('ipad');
    ipad.picks.push(PROBE);
    const a = spied(ipad);
    const info = (await pickProbeFolder(a.port))!;
    const r = await runLoadProbe({
      crypto: webCryptoPort(),
      now: () => world.now,
      deviceId: 'ipad-1',
      files: probeFiles(a.port, info.handle, 'ipad-1', world.after),
      sizes: { items: 50, imageBytes: 20_000, previewBytes: 2_000, zipBytes: 20_000 },
    });
    expect(r.where).toBe('folder');
    expect(r.parts.every((p) => p.ok)).toBe(true);
    expect(a.touched.length).toBeGreaterThan(0);
    expect(a.touched.every((t) => t.path.startsWith('shoji-probe/ipad-1/'))).toBe(true);
    expect(world.dump(PROBE).size).toBe(0);
  });

  it('R13-SIP-B3: G1 once more before the load test writes – the held folder became a sync folder → nothing written, memory only, the report says why', async () => {
    const world = new IcloudWorld();
    const ipad = world.device('ipad');
    ipad.picks.push(PROBE);
    const a = spied(ipad);
    const info = (await pickProbeFolder(a.port))!;
    expect(Object.keys(await heldProbeFiles(a.port, info.handle, 'ipad-1', world.after))).toEqual(['files']);
    world.put('manifest.json', '{"v":2}', PROBE); // „Ordner wählen“ made the same folder the sync folder
    expect(await heldProbeFiles(a.port, info.handle, 'ipad-1', world.after)).toEqual({ memory: 'manifest' });
    const r = await runLoadProbe({ crypto: webCryptoPort(), now: () => world.now, deviceId: 'ipad-1', memoryReason: 'manifest', sizes: { items: 20, imageBytes: 4_000, previewBytes: 400, zipBytes: 4_000 } });
    expect(r).toMatchObject({ where: 'memory', memoryReason: 'manifest' });
    expect(r.parts.every((p) => p.ok)).toBe(true);
    expect(a.touched).toEqual([]);
    expect(probeReport(FACTS, undefined, r)).toContain('Lasttest: fertig · nur im Speicher (im Probe-Ordner liegt jetzt manifest.json) · gesamt');
    expect(loadSummaryText(r)).toMatch(/ Nur im Speicher – im Probe-Ordner liegt jetzt manifest\.json\.$/);
    // a workspace on its way (log/ without the manifest yet), and a root that cannot be listed (its code)
    world.remove('manifest.json', PROBE);
    world.put('log/x.jsonl', '', PROBE);
    expect(await heldProbeFiles(a.port, info.handle, 'ipad-1', world.after)).toEqual({ memory: 'sync-data' });
    const denied: FolderPort = { ...a.port, list: async () => Promise.reject(Object.assign(new Error('x'), { code: 'denied' })) };
    expect(await heldProbeFiles(denied, info.handle, 'ipad-1', world.after)).toEqual({ memory: 'denied' });
    expect(probeReport(FACTS, undefined, { ...r, memoryReason: 'denied' })).toContain('nur im Speicher (Probe-Ordner nicht lesbar: denied)');
    expect(a.touched).toEqual([]);
    // without a held folder: memory, no reason
    const plain = await runLoadProbe({ crypto: webCryptoPort(), now: () => 0, deviceId: 'ipad-1', sizes: { items: 5, imageBytes: 1_000, previewBytes: 100, zipBytes: 1_000 } });
    expect(plain.memoryReason).toBeUndefined();
    expect(loadSummaryText(plain)).not.toContain('Nur im Speicher');
  });

  it('a part that fails is named with its error; the parts that need it are skipped', async () => {
    const files = { write: async () => Promise.reject(Object.assign(new Error('x'), { code: 'denied' })), read: async () => undefined, remove: async () => undefined };
    const r = await runLoadProbe({ crypto: webCryptoPort(), now: () => 0, deviceId: 'ipad-1', files, sizes: { items: 5, imageBytes: 1_000, previewBytes: 100, zipBytes: 1_000 } });
    expect(r.parts.find((p) => p.part === 'write')).toMatchObject({ ok: false, error: 'denied' });
    expect(r.parts.find((p) => p.part === 'read')).toMatchObject({ ok: false, error: 'skipped' });
    expect(r.parts.find((p) => p.part === 'mediaWrite')).toMatchObject({ ok: false, error: 'denied' });
    expect(r.parts.find((p) => p.part === 'zip')).toMatchObject({ ok: true });
  });
});

describe('cleaning up shoji-probe/ when iCloud lists late (R13-SIP-B4)', () => {
  const dir = (name: string): FolderEntry => ({ name, dir: true, size: 0, modified: 0, version: '', state: 'local', ubiquitous: true, conflicts: 0, upload: 'uploaded' });

  /** A module whose listings of shoji-probe/ come from `listings` in turn (the last one repeats); removals and listings recorded. */
  function lateListing(listings: FolderEntry[][]) {
    const removed: string[] = [];
    const listedAt: number[] = [];
    let i = 0;
    const world = new IcloudWorld();
    const port = {
      list: async (_h: string, d: string) => {
        listedAt.push(world.now);
        return d === 'shoji-probe' ? listings[Math.min(i++, listings.length - 1)] : [];
      },
      remove: async (_h: string, p: string) => void removed.push(p),
    } as unknown as FolderPort;
    return { world, port, removed, listedAt };
  }

  it('the other device’s removed subfolder is still listed → one more look 10 s later; gone then → shoji-probe/ removed', async () => {
    const s = lateListing([[dir('iphone-2')], []]);
    await drive(s.world, [removeProbeDirs(s.port, 'h', 'ipad-1', s.world.after)]);
    expect(PROBE_RELIST_MS).toBe(10_000);
    expect(s.listedAt).toHaveLength(2);
    expect(s.listedAt[1] - s.listedAt[0]).toBeGreaterThanOrEqual(PROBE_RELIST_MS);
    expect(s.removed).toEqual(['shoji-probe/ipad-1', 'shoji-probe']);
  });

  it('another device still there at the second look → shoji-probe/ stays; empty at the first look → removed without waiting', async () => {
    const running = lateListing([[dir('iphone-2')]]);
    await drive(running.world, [removeProbeDirs(running.port, 'h', 'ipad-1', running.world.after)]);
    expect(running.listedAt).toHaveLength(2);
    expect(running.removed).toEqual(['shoji-probe/ipad-1']);
    const last = lateListing([[]]);
    await removeProbeDirs(last.port, 'h', 'ipad-1', last.world.after); // no clock moved: it does not wait
    expect(last.listedAt).toHaveLength(1);
    expect(last.removed).toEqual(['shoji-probe/ipad-1', 'shoji-probe']);
  });
});

describe('the report kept over leaving the page and a restart (R13-SIP-B1)', () => {
  const T = Date.UTC(2026, 10, 14, 9, 0, 0);
  const done: ProbeResult = { outcome: 'done', startedAt: T, endedAt: T + 190_000, inICloud: true, steps: [{ step: 'write', ok: true, ms: 100 }], uploads: ['uploaded'], placeholders: [], pingsSent: 18, pingErrors: [], sightings: [], acks: [] };
  const refused: ProbeResult = { ...done, outcome: 'refused', refusal: 'manifest', steps: [], uploads: [], pingsSent: 0 };
  const load: LoadResult = { where: 'folder', startedAt: T, endedAt: T + 9_000, parts: [{ part: 'stock', ok: true, ms: 800, size: 1075 }] };

  const APP = FACTS.app;

  it('the kept sections give the same report as the results; the page opens with the last run’s line', () => {
    let kept: KeptReport = {};
    kept = keepPart(kept, 'probe', keptProbePart(done, APP));
    kept = keepPart(kept, 'load', keptLoadPart(load, APP));
    expect(keptReportText(FACTS, kept)).toBe(probeReport(FACTS, done, load));
    expect(keptSummary(kept)).toBe(loadSummaryText(load));
    expect(keptSummary(keepPart(kept, 'probe', keptProbePart(done, APP)))).toMatch(/^Probe fertig: 1 von 1 Schritten/);
    expect(keptReportText(FACTS, {})).toBe(probeReport(FACTS));
    expect(keptSummary({})).toBeUndefined();
    // left by the page or the switch: „abgebrochen“
    expect(keptReportText(FACTS, keepPart({}, 'probe', keptProbePart({ ...done, outcome: 'cancelled' }, APP)))).toContain('Probe: abgebrochen (Seite verlassen oder Schalter aus)');
  });

  it('a probe without steps (refused) never replaces one with them (H-107 (3) picks the sync folder on purpose); it is kept while there is none', () => {
    const kept = keepPart({}, 'probe', keptProbePart(done, APP));
    expect(keepPart(kept, 'probe', keptProbePart(refused, APP)).probe).toMatchObject(keptProbePart(done, APP));
    const first = keepPart({}, 'probe', keptProbePart(refused, APP));
    expect(first.probe?.weak).toBe(true);
    expect(keptReportText(FACTS, first)).toContain('Probe: verweigert');
    expect(keepPart(first, 'probe', keptProbePart(done, APP)).probe).toEqual(keptProbePart(done, APP));
    expect(keepPart(first, 'probe', keptProbePart({ ...refused, startedAt: T + 1 }, APP)).probe?.lines[0]).toContain('Beginn 2026-11-14 09:00 UTC');
  });

  it('R13-SIP-B5: a kept section names the build it ran in where the running one differs (an update between probe and copy)', () => {
    const p1 = 'Shoji 1.0.0 (2) · Stand 1111111 · 14.11.2026';
    const kept = keepPart(keepPart({}, 'probe', keptProbePart(done, p1)), 'load', keptLoadPart(load, APP));
    const text = keptReportText(FACTS, kept); // FACTS: the running build P2
    expect(text).toContain(`App: ${APP}`);
    expect(text).toContain(`\nProbe: fertig · Beginn 2026-11-14 09:00 UTC · Dauer 3:10 min\nFassung dieses Laufs: ${p1}\nOrdner: in iCloud Drive\n`);
    expect(text).not.toMatch(/\nLasttest: .*\nFassung dieses Laufs/); // the load test ran in the running build
    // a flag kept before the build was recorded: „unbekannt“, never the running build's
    const old = parseKeptReport(JSON.stringify({ probe: { lines: kept.probe!.lines, summary: kept.probe!.summary }, last: 'probe' }));
    expect(keptReportText(FACTS, old)).toContain('\nFassung dieses Laufs: unbekannt\n');
  });

  it('R13-SIP-B5: a later attempt that fails before the steps stays in the report as „Letzter Versuch“ with its error and build', () => {
    const p1 = 'Shoji 1.0.0 (2) · Stand 1111111 · 14.11.2026';
    const failed: ProbeResult = { ...done, outcome: 'failed', error: 'denied', steps: [], uploads: [], pingsSent: 0, startedAt: T + 86_400_000, endedAt: T + 86_401_000 };
    const kept = keepPart(keepPart({}, 'probe', keptProbePart(done, p1)), 'probe', keptProbePart(failed, APP));
    expect(kept.probe?.lines).toEqual(keptProbePart(done, p1).lines); // the measurement stays
    const text = keptReportText(FACTS, kept);
    expect(text).toContain('\nLetzter Versuch: Fehler denied · Beginn 2026-11-15 09:00 UTC · Dauer 0:01 min\n');
    expect(text).not.toContain('Fassung des Versuchs'); // it ran in the running build
    expect(keptSummary(kept)).toBe('Probe gescheitert (denied).'); // the page opens with the last attempt's line
    // refused in another build than the running one; the next attempt replaces the last one, a probe with steps everything
    const again = keepPart(kept, 'probe', keptProbePart({ ...refused, startedAt: T + 172_800_000, endedAt: T + 172_802_000 }, p1));
    expect(keptReportText(FACTS, again)).toContain(`\nLetzter Versuch: verweigert – ${PROBE_REFUSED_TEXT.manifest} · Beginn 2026-11-16 09:00 UTC · Dauer 0:02 min\nFassung des Versuchs: ${p1}`);
    expect(keptReportText(FACTS, again)).not.toContain('Fehler denied');
    expect(keepPart(again, 'probe', keptProbePart(done, APP)).probe).toEqual(keptProbePart(done, APP));
    expect(parseKeptReport(JSON.stringify(again))).toEqual(again);
  });

  it('the flag: JSON and back; anything unreadable is nothing kept, a wrong part is dropped', () => {
    const kept = keepPart(keepPart({}, 'probe', keptProbePart(done, APP)), 'load', keptLoadPart(load, APP));
    expect(parseKeptReport(JSON.stringify(kept))).toEqual(kept);
    for (const raw of [undefined, '', '{', 'null', '[]', '7', '{"probe":{"lines":"x","summary":"y"},"last":"probe"}', '{"probe":{"lines":[1],"summary":"y"}}']) expect(parseKeptReport(raw)).toEqual({});
    expect(parseKeptReport(JSON.stringify({ probe: kept.probe, load: { lines: [], summary: 3 }, last: 'load' }))).toEqual({ probe: kept.probe });
    // a broken attempt or build is dropped, the part stays
    expect(parseKeptReport(JSON.stringify({ probe: { ...kept.probe, app: 7, attempt: { line: 1 } } })).probe).toEqual({ lines: kept.probe!.lines, summary: kept.probe!.summary });
  });
});
