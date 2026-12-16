// „Wartet“ in every run (r13-sic2, P-SIC2-2; architecture „iCloud-Ordner“, rule „Verzögerung“): lists, placeholders and contents
// of a folder kept in step by iCloud arrive late and without a promise. For every other device X (from devices/ or the base) the
// target is the `seq` of its device file (missing: the highest number of X seen). A run waits – it writes nothing, applies nothing
// – while X's lines are not read up to the target AND a file of X waits (a placeholder) or is missing in the listing, or while a
// known device has neither its snapshot nor a line read (unless its device file says `seq: 0`, no snapshot of it is listed and
// nothing of it waits: nothing to deliver, R13-SIC2-B8). r13-st1 (R13-ST1-B1): also while lines of X counted as read in an
// earlier run are not in this run's state (X compacted them into its snapshot, which waits) – rules judged on such a state
// counted a version as seen that the run never had. Read up to the target without anything of X waiting: „unvollständig“,
// the run goes on. Quarantined lines (FUTURE, SEQ_CONFLICT, invalid) are no gap. A device stops blocking once it is `free` (24 h
// without a new version of its files, or the person chose „ohne Gerät … weiter“) – its hint stays. Pure.

import { deviceOfFileName, isLogPart, isOwnSnapshotName, LOG_DIR, SNAPSHOT_DIR } from './transport';

/** r13-sic2: after this long without a new version of any file of a device, that device no longer holds the others' runs. */
export const WAIT_FREE_MS = 24 * 60 * 60 * 1000;

export interface DeviceWait {
  deviceId: string;
  /** waiting = blocks the run; incomplete = lines missing although nothing of the device waits – the run went on. */
  kind: 'waiting' | 'incomplete';
  /** waiting: files of the device that wait or are missing in the listing; incomplete: its files listed. */
  files: number;
  /** Lines of the device read without a gap (quarantined ones included). */
  read: number;
  /** The device file's `seq`, else the highest number of the device seen. */
  target: number;
  /** Does not block (24 h without a new version, or „ohne Gerät … weiter“) – the hint stays visible. */
  free?: true;
  /** The listed versions of the device's files (the 24-hour rule compares it). */
  fingerprint: string;
}

export interface WaitInput {
  deviceId: string;
  /** Other devices to judge: devices/ and the base (knowledge of the last run). */
  devices: Iterable<string>;
  /** `seq` of each device file that has one. */
  targets: ReadonlyMap<string, number>;
  /** Highest number of each device seen in this run (lines of any kind, snapshots). */
  highest: ReadonlyMap<string, number>;
  /** Lines of each device read without a gap after this run (V-3 known, extended over FUTURE lines). */
  present: ReadonlyMap<string, number>;
  /**
   * r13-st1 (R13-ST1-B1, class b): lines of each device the state of this run holds – the snapshots read (their clock) and the
   * lines read now without a gap above. `present` also counts lines read in earlier runs; once the device compacted them, only
   * its snapshot carries them. Missing = as `present`.
   */
  held?: ReadonlyMap<string, number>;
  /** Names listed in log/ and snapshot/. */
  logs: readonly string[];
  snapshots: readonly string[];
  /** Paths (`log/x`, `snapshot/x`) listed whose content is not here. */
  waiting: readonly string[];
  /** Devices whose own snapshot was read, and devices with at least one line read. */
  snapshotRead: ReadonlySet<string>;
  lineRead: ReadonlySet<string>;
  /** Version of a path for the fingerprint (the store's, else what this run read). */
  version(path: string): string;
  /** Devices that no longer block. */
  free?: ReadonlySet<string>;
}

/** Per other device a wait or a gap (devices read completely are left out), sorted by id. */
export function deviceWaits(input: WaitInput): DeviceWait[] {
  const { deviceId } = input;
  const out: DeviceWait[] = [];
  const ids = [...new Set(input.devices)].filter((id) => id !== deviceId).sort();
  for (const id of ids) {
    const logs = input.logs.filter((n) => deviceOfFileName(n) === id);
    const snapshots = input.snapshots.filter((n) => deviceOfFileName(n) === id);
    const paths = [...logs.map((n) => `${LOG_DIR}/${n}`), ...snapshots.map((n) => `${SNAPSHOT_DIR}/${n}`)];
    const fingerprint = paths.map((p) => `${p}@${input.version(p)}`).join('|');
    const target = input.targets.get(id) ?? input.highest.get(id) ?? 0;
    const read = input.present.get(id) ?? 0;
    const waitingFiles = input.waiting.filter((p) => deviceOfFileName(p.slice(p.indexOf('/') + 1)) === id).length;
    const logListed = logs.some((n) => isLogPart(n, id));
    const snapshotListed = snapshots.some((n) => isOwnSnapshotName(n, id));
    // R13-SIC2-B8: a device whose device file says `seq: 0` (it never wrote a line), with no snapshot listed and nothing of it
    // waiting (an empty log read is nothing), has nothing to deliver – it joined without data of its own and wrote no snapshot
    // yet; it holds nobody. A device file without `seq` (e8458a0) waits as before.
    const nothingToDeliver = input.targets.get(id) === 0 && snapshots.length === 0 && waitingFiles === 0;
    const nothingRead = !nothingToDeliver && !input.snapshotRead.has(id) && !input.lineRead.has(id);
    const behind = read < target;
    // r13-st1: lines counted as read that this run does not hold (compacted into a snapshot that waits) – the state lacks them
    const stale = input.held !== undefined && (input.held.get(id) ?? 0) < read;
    const missing = (logListed ? 0 : 1) + (snapshotListed ? 0 : 1);
    const blocks = ((behind || stale) && (waitingFiles > 0 || missing > 0)) || nothingRead;
    if (!blocks && !behind) continue;
    const free = input.free?.has(id) ? ({ free: true } as const) : {};
    if (blocks && !input.free?.has(id)) out.push({ deviceId: id, kind: 'waiting', files: Math.max(1, waitingFiles + (behind || nothingRead ? missing : 0)), read, target, fingerprint });
    else out.push({ deviceId: id, kind: blocks ? 'waiting' : 'incomplete', files: blocks ? Math.max(1, waitingFiles + missing) : paths.length, read, target, fingerprint, ...free });
  }
  return out;
}

/** The waits that hold the run (not free). */
export const blockingWaits = (waits: readonly DeviceWait[]): DeviceWait[] => waits.filter((w) => w.kind === 'waiting' && !w.free);
