// The probe of the iOS sync folder in the app (r13-sip, Auftrag runde13-release-1.0 Paket SIP requirements 1 to 3, P-SIP-1):
// „Probe starten“ on two devices measures what iCloud Drive does with a folder before the sync relies on it. Pure TypeScript
// over the folder module's contract (FolderPort, folderStore.ts); the page hands in the module, the clock and a timer.
// - The folder comes from the pick without remembering (P-SIC1-5, pickFolder(false)): it binds nothing and starts no sync run.
// - G1: only a folder without `manifest.json` (and without the sync's reserved folders – a workspace whose manifest is not here
//   yet); the probe writes and removes only below `shoji-probe/<device id>/` (PROBE_DIR, which never counts as a trace, V-4),
//   each device only its own subfolder, and `shoji-probe/` itself only when it is empty.
// - Steps: write, read, replace, list, remove (each with its time and error code); the upload state of each written file as the
//   first listing after the write gives it (readable = not 'unknown').
// - Ping: every PING_INTERVAL_MS a small file `ping-<n>-<sent>.json` (counter and time, and what this device saw of the others –
//   the other device's report then has both directions), PING_DURATION_MS long; the other devices' folders are listed every
//   POLL_MS: „sichtbar“ = first listed, „lesbar“ = content on this device. Placeholders seen there are counted and fetched
//   (prefetch); their load time runs to the first listing with the content here (after the ping at most LOAD_LIMIT_MS more).
// - The clocks count as equal; the report estimates their offset from the medians of both directions.
// - The report (probeReport) is plain text without contents: no folder name, no file text, no device id.
// Nachbesserung: the load test checks G1 again before it writes in the held folder (heldProbeFiles, R13-SIP-B3: „Ordner wählen“
// may have made it the sync folder since); `shoji-probe/` is listed once more PROBE_RELIST_MS later when something is still in
// it (removeProbeDirs, R13-SIP-B4: iCloud may still list the subfolder the other device has just removed).

import { APP_NAME } from '../domain/appName';
import { folderCall, folderCodeOf, folderDropsAccess, type FolderEntry, type FolderInfo, folderPath, type FolderPort, type FolderStoreOptions, type FolderTimer, type FolderUploadState } from './folderStore';
import type { LoadFiles } from './loadProbe';
import { ASSETS_DIR, DEVICES_DIR, LOG_DIR, MANIFEST_FILE, SNAPSHOT_DIR } from './transport';
import { LIST_SETTLE_MS, PROBE_DIR } from './workspace';

/** `shoji-probe` – the probe's folder in the picked folder (V-4: never a trace). */
export const PROBE_FOLDER = PROBE_DIR.slice(0, -1);
export const PING_INTERVAL_MS = 10_000;
export const PING_DURATION_MS = 180_000;
/** Pings per device: one at the start and every 10 s while the 3 minutes run. */
export const PING_COUNT = PING_DURATION_MS / PING_INTERVAL_MS;
/** How often the other devices' folders are listed (the resolution of the times). */
export const POLL_MS = 2_000;
/** After the ping, placeholders still on their way are waited for at most this long. */
export const LOAD_LIMIT_MS = 60_000;
/** A second look at `shoji-probe/` before it is left standing – the distance of V-4's two listings. */
export const PROBE_RELIST_MS = LIST_SETTLE_MS;

const STEP_FILE = 'schritt.txt';
const PING_RE = /^ping-(\d+)-(\d+)\.json$/;
const RESERVED_DIRS = [LOG_DIR, SNAPSHOT_DIR, DEVICES_DIR, ASSETS_DIR];

export type ProbeStep = 'write' | 'read' | 'replace' | 'list' | 'remove';
export const PROBE_STEPS: readonly ProbeStep[] = ['write', 'read', 'replace', 'list', 'remove'];
export const PROBE_STEP_LABEL: Record<ProbeStep, string> = { write: 'Schreiben', read: 'Lesen', replace: 'Ersetzen', list: 'Auflisten', remove: 'Löschen' };

export interface ProbeStepResult {
  step: ProbeStep;
  ok: boolean;
  ms: number;
  /** The module's code, or 'missing', 'mismatch' (read back something else), 'skipped' (an earlier step failed). */
  error?: string;
}

/** A ping file of another device seen here (or, in `acks`, one of this device's seen by another – the other device's clock). */
export interface PingSighting {
  /** The other device's subfolder (its device id) – never in the report. */
  peer: string;
  n: number;
  /** Writer's clock. */
  sent: number;
  /** Reader's clock: first listed. */
  visibleAt: number;
  /** Reader's clock: first listed with its content on the device. */
  readableAt?: number;
}

export interface ProbePlaceholder {
  /** First listed without its content here (the download started then). */
  seenAt: number;
  loadedAt?: number;
  /** Gone from the listing before it arrived (the other device cleaned up). */
  gone?: boolean;
}

export interface ProbeResult {
  outcome: 'done' | 'refused' | 'failed' | 'cancelled';
  refusal?: 'manifest' | 'sync-data';
  /** Code of a failure outside the steps (listing the folder, access withdrawn). */
  error?: string;
  startedAt: number;
  endedAt: number;
  inICloud: boolean;
  steps: ProbeStepResult[];
  /** Per written file the upload state of the first listing after the write. */
  uploads: FolderUploadState[];
  placeholders: ProbePlaceholder[];
  pingsSent: number;
  /** Codes of pings that could not be written, of listings and reads that failed during the ping. */
  pingErrors: string[];
  sightings: PingSighting[];
  acks: PingSighting[];
  /** undefined = cleaned up; else the code of the first failure. */
  cleanup?: string;
}

export type ProbeProgress = { phase: 'steps' } | { phase: 'ping'; sent: number; total: number; seen: number } | { phase: 'load'; pending: number } | { phase: 'cleanup' };

export interface ProbeDeps {
  port: FolderPort;
  /** This device's id: its subfolder `shoji-probe/<id>/`. */
  deviceId: string;
  now(): number;
  sleep(ms: number): Promise<void>;
  after: FolderTimer;
  onProgress?(progress: ProbeProgress): void;
  /** true = stop (the page was left): the probe cleans up and ends. */
  cancelled?(): boolean;
}

/** The probe's subfolder of a device (a device id is a valid path part; anything else is cleaned to one). */
export function probeDeviceDir(deviceId: string): string {
  const part = deviceId.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return `${PROBE_FOLDER}/${part || 'geraet'}`;
}

const codeOf = (e: unknown): string => folderCodeOf(e) ?? 'io';

/** Why the folder is refused (G1), or undefined: a manifest, or a reserved folder of the sync (a workspace on its way). */
export function probeRefusal(root: readonly FolderEntry[]): ProbeResult['refusal'] {
  if (root.some((e) => !e.dir && e.name === MANIFEST_FILE)) return 'manifest';
  if (root.some((e) => e.dir && RESERVED_DIRS.includes(e.name))) return 'sync-data';
  return undefined;
}

/** The folder picker without remembering (P-SIC1-5): its own handle until release(); null = cancelled. No limit – she picks as long as she likes. */
export async function pickProbeFolder(port: FolderPort): Promise<FolderInfo | null> {
  return port.pickFolder(false);
}

/** Runs the probe in the picked folder `info` (the page releases its handle). Never throws: failures are in the result. */
export async function runFolderProbe(deps: ProbeDeps, info: FolderInfo): Promise<ProbeResult> {
  const { port, now, sleep, onProgress } = deps;
  const handle = info.handle;
  const options = filesOptions(deps.after);
  const call = <T>(fn: () => Promise<T>, path: string, ranOut: 'waiting' | 'offline') => folderCall(fn, options, path, ranOut);
  const cancelled = () => deps.cancelled?.() === true;
  const own = probeDeviceDir(deps.deviceId);
  const ownName = own.slice(PROBE_FOLDER.length + 1);
  const stepPath = `${own}/${STEP_FILE}`;
  const result: ProbeResult = { outcome: 'done', startedAt: now(), endedAt: 0, inICloud: info.inICloud, steps: [], uploads: [], placeholders: [], pingsSent: 0, pingErrors: [], sightings: [], acks: [] };
  const finish = (outcome: ProbeResult['outcome'], extra: Partial<ProbeResult> = {}): ProbeResult => ({ ...result, ...extra, outcome, endedAt: now() });

  const list = (dir: string) => call(() => port.list(handle, folderPath(dir, true)), dir || '/', 'waiting');
  const read = (path: string) => call(() => port.read(handle, folderPath(path)), path, 'waiting');
  const write = (path: string, text: string, mode: 'new' | 'version' | 'always', version = '') => call(() => port.write(handle, folderPath(path), text, mode, version), path, 'offline');
  const remove = (path: string) => call(() => port.remove(handle, folderPath(path)), path, 'offline');
  const uploadOf = async (name: string) => (await list(own)).find((e) => e.name === name)?.upload;

  // G1: the root first – a workspace's folder is refused before anything is written
  try {
    const refusal = probeRefusal(await list(''));
    if (refusal) return finish('refused', { refusal });
    // what an earlier, broken-off probe of this device left (only its own subfolder)
    for (const e of await list(own)) if (!e.dir) await remove(`${own}/${e.name}`);
  } catch (e) {
    return finish('failed', { error: codeOf(e) });
  }

  // the steps
  onProgress?.({ phase: 'steps' });
  const stamp = String(now());
  const texts = [`${APP_NAME}-Probe 1 ${stamp}`, `${APP_NAME}-Probe 2 ${stamp}`];
  let version: string | undefined;
  const step = async (id: ProbeStep, run: () => Promise<string | undefined>, needs = true): Promise<boolean> => {
    if (!needs) {
      result.steps.push({ step: id, ok: false, ms: 0, error: 'skipped' });
      return false;
    }
    const t = now();
    let error: string | undefined;
    try {
      error = await run();
    } catch (e) {
      error = codeOf(e);
    }
    result.steps.push(error ? { step: id, ok: false, ms: now() - t, error } : { step: id, ok: true, ms: now() - t });
    return !error;
  };
  const written = await step('write', async () => {
    version = (await write(stepPath, texts[0], 'new')).version;
    return undefined;
  });
  await step(
    'read',
    async () => {
      const file = await read(stepPath);
      return !file ? 'missing' : file.text !== texts[0] ? 'mismatch' : undefined;
    },
    written,
  );
  await step(
    'replace',
    async () => {
      await write(stepPath, texts[1], 'version', version);
      const file = await read(stepPath);
      return !file ? 'missing' : file.text !== texts[1] ? 'mismatch' : undefined;
    },
    written,
  );
  await step(
    'list',
    async () => {
      const entry = (await list(own)).find((e) => e.name === STEP_FILE);
      if (!entry) return 'missing';
      result.uploads.push(entry.upload);
      return entry.state === 'local' ? undefined : 'mismatch';
    },
    written,
  );
  await step(
    'remove',
    async () => {
      await remove(stepPath);
      return (await read(stepPath)) === null ? undefined : 'mismatch';
    },
    written,
  );

  // the ping
  const seen = new Map<string, PingSighting>();
  const placeholders = new Map<string, ProbePlaceholder>();
  const acks = new Map<string, PingSighting>();
  const ackRead = new Map<string, number>();
  let failed: string | undefined;
  const note = (e: unknown) => {
    const code = codeOf(e);
    result.pingErrors.push(code);
    if (folderDropsAccess(folderCodeOf(e))) failed = code;
  };

  const writePing = async (n: number) => {
    const sent = now();
    const name = `ping-${String(n).padStart(2, '0')}-${sent}.json`;
    const text = JSON.stringify({ n, sent, seen: [...seen.values()].map((s) => [s.peer, s.n, s.sent, s.visibleAt, s.readableAt ?? null]) });
    try {
      await write(`${own}/${name}`, text, 'new');
      result.pingsSent++;
      const upload = await uploadOf(name);
      if (upload) result.uploads.push(upload);
    } catch (e) {
      note(e);
    }
  };

  /** One look at the other devices' subfolders: sightings, placeholders (fetched), the acks in their newest ping. */
  const look = async () => {
    let peers: string[];
    try {
      peers = (await list(PROBE_FOLDER)).filter((e) => e.dir && e.name !== ownName).map((e) => e.name);
    } catch (e) {
      note(e);
      return;
    }
    for (const peer of peers) {
      let entries: FolderEntry[];
      try {
        entries = await list(`${PROBE_FOLDER}/${peer}`);
      } catch (e) {
        note(e);
        continue;
      }
      const at = now();
      const fetch: string[] = [];
      const listed = new Set<string>();
      let newest: { n: number; name: string } | undefined;
      for (const e of entries) {
        if (e.dir) continue;
        const key = `${peer}/${e.name}`;
        const local = e.state === 'local';
        listed.add(key);
        const ping = PING_RE.exec(e.name);
        if (ping) {
          const n = Number(ping[1]);
          let s = seen.get(key);
          if (!s) seen.set(key, (s = { peer, n, sent: Number(ping[2]), visibleAt: at }));
          if (local && s.readableAt === undefined) s.readableAt = at;
          if (local && (!newest || n > newest.n)) newest = { n, name: e.name };
        }
        const p = placeholders.get(key);
        if (!local && !p) {
          placeholders.set(key, { seenAt: at });
          fetch.push(`${PROBE_FOLDER}/${peer}/${e.name}`);
        } else if (local && p && p.loadedAt === undefined) p.loadedAt = at;
      }
      for (const [key, p] of placeholders) if (key.startsWith(`${peer}/`) && !listed.has(key) && p.loadedAt === undefined) p.gone = true;
      if (fetch.length) await call(() => port.prefetch(handle, fetch.map((f) => folderPath(f))), peer, 'waiting').catch(note);
      if (newest && newest.n > (ackRead.get(peer) ?? -1)) {
        try {
          const file = await read(`${PROBE_FOLDER}/${peer}/${newest.name}`);
          if (file) {
            ackRead.set(peer, newest.n);
            for (const a of acksOf(file.text, ownName)) acks.set(`${peer}/${a.n}`, { ...a, peer });
          }
        } catch (e) {
          if (folderCodeOf(e) !== 'waiting') note(e);
        }
      }
    }
  };

  const t0 = now();
  let tick = 0;
  let next = 0;
  while (!cancelled() && failed === undefined) {
    const t = now();
    if (next < PING_COUNT && t >= t0 + next * PING_INTERVAL_MS) await writePing(next++);
    await look();
    onProgress?.({ phase: 'ping', sent: result.pingsSent, total: PING_COUNT, seen: seen.size });
    if (now() >= t0 + PING_DURATION_MS) break;
    tick++;
    await sleep(Math.max(0, t0 + tick * POLL_MS - now()));
  }
  // placeholders still on their way: at most LOAD_LIMIT_MS more
  const pending = () => [...placeholders.values()].filter((p) => p.loadedAt === undefined && !p.gone).length;
  const loadEnd = now() + LOAD_LIMIT_MS;
  while (!cancelled() && failed === undefined && pending() > 0 && now() < loadEnd) {
    onProgress?.({ phase: 'load', pending: pending() });
    await sleep(POLL_MS);
    await look();
  }
  result.sightings = [...seen.values()];
  result.placeholders = [...placeholders.values()];
  result.acks = [...acks.values()];
  if (failed !== undefined) result.error = failed;

  // cleaning up: this device's files and subfolder, `shoji-probe/` only when nothing else is in it
  onProgress?.({ phase: 'cleanup' });
  try {
    for (const e of await list(own)) if (!e.dir) await remove(`${own}/${e.name}`);
    await removeProbeDirs(port, handle, deps.deviceId, deps.after);
  } catch (e) {
    result.cleanup = codeOf(e);
  }
  return finish(result.error !== undefined ? 'failed' : cancelled() ? 'cancelled' : 'done');
}

const filesOptions = (after: FolderTimer): FolderStoreOptions => ({ label: 'Der Probe-Ordner', after });

/**
 * This device's emptied subfolder, then `shoji-probe/` – the latter only when nothing else is in it (another device may still
 * run). Something still listed → one more look PROBE_RELIST_MS later (R13-SIP-B4: iCloud lists late; the other device's
 * subfolder may be gone already); still something → `shoji-probe/` stays (V-4: it never counts as a trace).
 */
export async function removeProbeDirs(port: FolderPort, handle: string, deviceId: string, after: FolderTimer): Promise<void> {
  const own = probeDeviceDir(deviceId);
  const options = filesOptions(after);
  await folderCall(() => port.remove(handle, folderPath(own)), options, own, 'offline');
  const listed = () => folderCall(() => port.list(handle, folderPath(PROBE_FOLDER)), options, PROBE_FOLDER, 'waiting');
  let left = await listed();
  if (left.length) {
    await new Promise<void>((go) => void after(PROBE_RELIST_MS, go));
    left = await listed();
  }
  if (left.length === 0) await folderCall(() => port.remove(handle, folderPath(PROBE_FOLDER)), options, PROBE_FOLDER, 'offline');
}

/**
 * The load test's files in the held probe folder – after G1 is checked once more (R13-SIP-B3): „Ordner wählen“ may have made the
 * same folder the sync folder since the probe. Refused now, or the root cannot be listed → `memory` with the reason (the load
 * test then runs only in memory and writes nothing).
 */
export async function heldProbeFiles(port: FolderPort, handle: string, deviceId: string, after: FolderTimer): Promise<{ files: LoadFiles } | { memory: string }> {
  let root: FolderEntry[];
  try {
    root = await folderCall(() => port.list(handle, folderPath('', true)), filesOptions(after), '/', 'waiting');
  } catch (e) {
    return { memory: codeOf(e) };
  }
  const refusal = probeRefusal(root);
  return refusal ? { memory: refusal } : { files: probeFiles(port, handle, deviceId, after) };
}

/** The load test's files (loadProbe.ts LoadFiles) in this device's subfolder of the probe folder – nowhere else. */
export function probeFiles(port: FolderPort, handle: string, deviceId: string, after: FolderTimer): LoadFiles {
  const own = probeDeviceDir(deviceId);
  const options = filesOptions(after);
  const at = (name: string) => folderPath(`${own}/${name}`);
  return {
    write: async (name, text) => void (await folderCall(() => port.write(handle, at(name), text, 'always', ''), options, name, 'offline')),
    read: async (name) => (await folderCall(() => port.read(handle, at(name)), options, name, 'waiting'))?.text,
    remove: (name) => folderCall(() => port.remove(handle, at(name)), options, name, 'offline'),
  };
}

/** The sightings of `ownName`'s pings in another device's ping file (its clock); nothing from a file that is not one. */
export function acksOf(text: string, ownName: string): Omit<PingSighting, 'peer'>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const rows = (parsed as { seen?: unknown } | null)?.seen;
  if (!Array.isArray(rows)) return [];
  const out: Omit<PingSighting, 'peer'>[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r[0] !== ownName) continue;
    const [, n, sent, visibleAt, readableAt] = r as unknown[];
    if (![n, sent, visibleAt].every((x) => typeof x === 'number' && Number.isFinite(x))) continue;
    out.push({ n: n as number, sent: sent as number, visibleAt: visibleAt as number, ...(typeof readableAt === 'number' ? { readableAt } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- evaluation

/** Median of the values (the mean of the middle two for an even count); undefined without values. */
export function median(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface TimeStats {
  count: number;
  median?: number;
  max?: number;
}

export function timeStats(values: readonly number[]): TimeStats {
  return values.length ? { count: values.length, median: median(values), max: Math.max(...values) } : { count: 0 };
}

export interface PingDirection {
  /** The other device's subfolder (never in the report). */
  peer: string;
  count: number;
  visible: TimeStats;
  readable: TimeStats;
}

/** Per other device the delays of one direction: from `sent` (writer's clock) to first listed and to readable (reader's clock). */
export function pingDirections(sightings: readonly PingSighting[]): PingDirection[] {
  const byPeer = new Map<string, PingSighting[]>();
  for (const s of sightings) byPeer.set(s.peer, [...(byPeer.get(s.peer) ?? []), s]);
  return [...byPeer]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([peer, list]) => ({
      peer,
      count: list.length,
      visible: timeStats(list.map((s) => s.visibleAt - s.sent)),
      readable: timeStats(list.filter((s) => s.readableAt !== undefined).map((s) => s.readableAt! - s.sent)),
    }));
}

/**
 * The other device's clock minus this one's, estimated from the medians of „sichtbar“ in both directions (equal paths assumed):
 * out = d + offset, in = d − offset. Undefined without both.
 */
export function clockOffset(incoming: TimeStats, outgoing: TimeStats): number | undefined {
  return incoming.median === undefined || outgoing.median === undefined ? undefined : (outgoing.median - incoming.median) / 2;
}

/** The load times of the placeholders that arrived, and how many did not (gone ones apart). */
export function placeholderStats(list: readonly ProbePlaceholder[]): TimeStats & { total: number; missing: number; gone: number } {
  const loaded = list.filter((p) => p.loadedAt !== undefined).map((p) => p.loadedAt! - p.seenAt);
  const gone = list.filter((p) => p.gone && p.loadedAt === undefined).length;
  return { ...timeStats(loaded), total: list.length, gone, missing: list.length - loaded.length - gone };
}
