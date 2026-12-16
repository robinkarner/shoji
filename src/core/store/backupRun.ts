// One backup run in small steps (r13-k3, Auftrag runde13-kleinpaket Paket K3 on runde12-los-e Paket 23b requirement 3): never
// blocking the start or the use of the app. The run reads the tables in one consistent snapshot (the platform's port), then
// turns them into parts (backups.ts) – one task per part, and per 64 K characters of hashing –, compares the mark with the newest
// backup (a daily backup of unchanged data is not written), writes the parts and only then the head, and only after the head
// the rotation removes older backups: a run cut off at any point leaves no half backup in the list (its parts without a head
// are removed by the next run, once they are ORPHAN_MIN_AGE_MS old) and never fewer backups than before. The rotation never
// removes a backup the app holds (`kept`: one being restored or asked to be – the backup before restoring would otherwise push
// out the oldest event backup, the very one restored: R13-K3-B4). Before the head the run
// checks that every part is there (a run in another tab may have removed them: R13-K3-B3) and, for the daily backup, that no other
// tab wrote today's in the meantime. An event backup of data unchanged since the newest backup writes nothing: that backup already
// holds the state (`same`), so repeated „Jetzt sichern“ never pushes the older event backups out.
//
// Every step first awaits `slice()`: the scheduler below gives a slice only after REST_MS without input and when the host is
// idle (web: requestIdleCallback; native: InteractionManager) – an input in the middle pauses the run until the next rest, and it
// then goes on where it stopped (the snapshot read before stays the content: a backup is the state at its start). Pure
// TypeScript with ports (clock, timers, idle callback), so Vitest drives the pause with fake timers.

import type { IsoDate } from '../domain/types';
import { sha256Hex } from '../sync/sha256';
import { type BackupMeta, type BackupPartInfo, rawTableCounts } from './backup';
import {
  type BackupEvent,
  BackupBrokenError,
  backupMark,
  backupsToRemove,
  DAILY_BACKUP_NAME,
  dailyBackupDue,
  partHashOf,
  partText,
  planBackupParts,
  newestMarked,
  textSegments,
} from './backups';

/** 23b requirement 3: the daily backup begins only after this long without input (and after the first frame). */
export const REST_MS = 5000;

export interface BackupRunPorts {
  /**
   * Every table of the database in ONE consistent snapshot (web: pages in one read transaction; native: a page per `step`, read
   * again when the app wrote in between – core/store/pagedSnapshot.ts).
   */
  readTables(step: () => Promise<void>): Promise<{ version: number; tables: Record<string, unknown[]> }>;
  /** Heads of every backup (never their content). */
  listBackups(): Promise<BackupMeta[]>;
  writePart(backupId: string, index: number, text: string): Promise<void>;
  /** Writes the head: only now does the backup exist (the list reads heads). */
  writeHead(head: BackupMeta): Promise<void>;
  removeBackup(id: string): Promise<void>;
  /** Removes parts no head names (a run cut off before its head), except those of `keep` and of runs younger than ORPHAN_MIN_AGE_MS. */
  removeOrphanParts(keep: string, now: number): Promise<void>;
  /** How many of the parts 0 … count−1 of `backupId` are stored. */
  countParts(backupId: string, count: number): Promise<number>;
  /** The next slice of work (BackupScheduler.slice); every step awaits it first, so one step = one task. */
  slice(): Promise<void>;
  /** Wall clock (Millis) for the backup's time. */
  now(): number;
  /** Local day (YYYY-MM-DD). */
  today(): IsoDate;
  newId(): string;
  /** True once the run is to stop (the scheduler was closed); checked around every step. */
  cancelled?(): boolean;
  /** Ids the rotation of this run never removes, read after the head (backups being restored: R13-K3-B4). */
  kept?(): Iterable<string>;
}

/**
 * What to back up: the daily backup or an event. `force`: written also when nothing changed since the newest backup (and, daily,
 * when one of today exists – the measuring run).
 */
export type BackupRequest = { kind: 'taeglich'; force?: boolean } | { kind: 'ereignis'; event: BackupEvent; force?: boolean };

export type BackupRunResult =
  | { kind: 'written'; head: BackupMeta; removed: string[]; steps: number }
  /** `same`: the newest backup, which holds the same data (reason 'unchanged'). */
  | { kind: 'skipped'; reason: 'not-due' | 'unchanged'; same?: BackupMeta; steps: number }
  | { kind: 'cancelled'; steps: number };

const CANCELLED = Symbol('cancelled');

/** One backup run (see the head comment). Errors of reading or writing reject; removing older backups is best effort. */
export async function runBackup(ports: BackupRunPorts, request: BackupRequest): Promise<BackupRunResult> {
  let steps = 0;
  const step = async () => {
    if (ports.cancelled?.()) throw CANCELLED;
    await ports.slice();
    steps++;
    if (ports.cancelled?.()) throw CANCELLED;
  };
  const daily = request.kind === 'taeglich';
  const checked = !request.force;
  try {
    await step();
    const before = await ports.listBackups();
    const today = ports.today();
    if (daily && checked && !dailyBackupDue(today, before)) return { kind: 'skipped', reason: 'not-due', steps };

    await step();
    const raw = await ports.readTables(step);
    const plan = planBackupParts(raw.tables);
    const texts: string[] = [];
    const parts: BackupPartInfo[] = [];
    for (const p of plan) {
      await step();
      const text = partText(p.rows);
      const segments = textSegments(text);
      const hashes: string[] = [];
      for (let s = 0; s < segments.length; s++) {
        if (s > 0 || segments.length > 1) await step(); // a large part: its text in one step, each slice of its hash in another
        hashes.push(sha256Hex(segments[s]));
      }
      parts.push({ key: p.key, rows: p.rows.length, chars: text.length, hash: partHashOf(hashes) });
      texts.push(text);
    }
    const mark = backupMark(parts);
    const newest = newestMarked(before);
    if (checked && newest?.mark === mark) return { kind: 'skipped', reason: 'unchanged', same: newest, steps };

    const at = ports.now();
    const name = daily ? DAILY_BACKUP_NAME : request.event;
    const id = `${name}-${at}-${ports.newId()}`;
    await step();
    await ports.removeOrphanParts(id, at).catch(() => undefined); // best effort: leftovers of a run cut off before
    for (let i = 0; i < texts.length; i++) {
      await step();
      await ports.writePart(id, i, texts[i]);
    }
    const head: BackupMeta = {
      id,
      kind: request.kind,
      name,
      at,
      date: today,
      fromVersion: raw.version,
      toVersion: raw.version,
      counts: rawTableCounts(raw.tables),
      parts,
      mark,
      size: parts.reduce((n, p) => n + p.chars, 0),
    };
    await step();
    // R13-K3-B3: every part still there (another tab's run may have taken them), and today's daily not written meanwhile elsewhere
    if ((await ports.countParts(id, texts.length)) !== texts.length) {
      await ports.removeBackup(id).catch(() => undefined);
      throw new BackupBrokenError('Sicherung unvollständig: Teile fehlen vor dem Abschluss');
    }
    if (daily && checked && !dailyBackupDue(today, await ports.listBackups())) {
      await ports.removeBackup(id).catch(() => undefined);
      return { kind: 'skipped', reason: 'not-due', steps };
    }
    await ports.writeHead(head);
    // the rotation only now, after the head: a run that fails before never removes an older backup; never this one or a held one
    const removed: string[] = [];
    try {
      for (const old of backupsToRemove(await ports.listBackups(), new Set([id, ...(ports.kept?.() ?? [])]))) {
        await ports.removeBackup(old);
        removed.push(old);
      }
    } catch {
      // best effort: an extra old backup is harmless
    }
    return { kind: 'written', head, removed, steps };
  } catch (e) {
    if (e === CANCELLED) return { kind: 'cancelled', steps };
    throw e;
  }
}

/** At most this long one task keeps taking steps of the backup (within the idle time the host grants, never longer). */
export const SLOT_MS = 10;

/** An idle period of the host: how much of it is left (the deadline of requestIdleCallback). */
export interface IdleSlot {
  timeRemaining(): number;
}

/** Clock and timers of the scheduler (web and native: performance.now/setTimeout and the idle callback; Vitest: fake timers). */
export interface SchedulerHost {
  /** Monotonic time in ms (performance.now). */
  now(): number;
  wait(ms: number): Promise<void>;
  /**
   * Resolves when the host is idle (web requestIdleCallback with a timeout, native InteractionManager.runAfterInteractions), with
   * the idle period when the host knows one: further steps then follow in the same task while it lasts (at most SLOT_MS).
   */
  idle(): Promise<IdleSlot | void>;
  /**
   * The next task (web and native: a timer of 0 ms), with a slot of its own: an event backup – the user waits for it – never waits
   * for idle time, which a busy page or headless Chrome may not grant for a whole second per step (measured in the main build: on
   * the settings page every idle callback ran into its timeout). Absent: `idle`.
   */
  soon?(): Promise<IdleSlot | void>;
}

export interface BackupScheduler {
  /** Every input of the user (pointer, key, wheel, touch) – the run pauses until REST_MS after the last one. */
  noteInput(): void;
  /** The slice for runBackup: after `restMs` without input and when idle; the time between two slices is one step of work. */
  slice(): Promise<void>;
  /** Ends the step in progress (after the run). */
  finish(): void;
  /** The steps of work so far as [start, end] in host time, and how often the run had to pause for an input after it began. */
  stats(): { steps: [number, number][]; pauses: number };
}

/**
 * The scheduler of the daily backup, made at the first frame: its making counts as an input, so the first slice comes `restMs`
 * after the start at the earliest. `restMs` 0 = no waiting for rest (an event backup: the user asked for it and waits): the steps
 * go in slices of their own tasks (`host.soon`), never waiting for idle time. Within one idle period further steps follow at once while it lasts, at most SLOT_MS from its start (a
 * step of the run is about a millisecond: one part's text, 64 K characters of its hash) – so a large backup is not stretched to
 * one step per frame, and no task of it gets long. At most `maxSteps` step times are kept (the measuring run reads them).
 */
export function createBackupScheduler(host: SchedulerHost, restMs: number = REST_MS, maxSteps = 4000): BackupScheduler {
  let lastInput = restMs > 0 ? host.now() : Number.NEGATIVE_INFINITY;
  let open: number | undefined;
  let begun = false;
  let pauses = 0;
  /** Host time until which the current idle period may go on taking steps. */
  let slotEnd = Number.NEGATIVE_INFINITY;
  const steps: [number, number][] = [];
  const quiet = () => host.now() - lastInput;
  const next = restMs > 0 || !host.soon ? () => host.idle() : () => host.soon!();
  const close = () => {
    if (open === undefined) return;
    if (steps.length < maxSteps) steps.push([open, host.now()]);
    open = undefined;
  };
  return {
    noteInput() {
      lastInput = host.now();
    },
    async slice() {
      close();
      if (quiet() >= restMs && host.now() < slotEnd) {
        open = host.now(); // the same idle period: go on
        return;
      }
      slotEnd = Number.NEGATIVE_INFINITY;
      let paused = false;
      let slot: IdleSlot | void = undefined;
      for (;;) {
        const q = quiet();
        if (q < restMs) {
          paused = true;
          await host.wait(restMs - q);
          continue;
        }
        slot = await next();
        if (quiet() >= restMs) break; // an input came while waiting for the idle slice: rest again
        paused = true;
      }
      if (paused && begun) pauses++;
      begun = true;
      open = host.now();
      if (slot) slotEnd = open + Math.min(SLOT_MS, Math.max(0, slot.timeRemaining()));
    },
    finish: close,
    stats: () => ({ steps: steps.slice(), pauses }),
  };
}
