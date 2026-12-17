// Daily backups, event backups and restoring (r13-k3, Auftrag runde13-kleinpaket Paket K3 on runde12-los-e Paket 23b; ADR 0008).
// The platform comes in as ports (backupService.ts wires the store, the snapshot of the tables, idle time and input), so Vitest
// runs the same code against fake-indexeddb and fake timers.
//
// - Daily: started once after the first frame with data (StoreBoot); the run (core/store/backupRun.ts) begins after REST_MS
//   without input, pauses at every input and goes on after the next rest; again on a change of day (the store's `today`: midnight
//   and the return to the foreground). The switch (src/dev/backupSwitch.ts) turns it off in the tests.
// - Event backups (before an import, „Alles löschen“, test data and restoring; „Jetzt sichern“ as `von-hand`): the user waits, so
//   without waiting for rest, still in idle slices; a daily run in progress gives way (cancelled, started again after). Data
//   unchanged since the newest backup write nothing – that backup is the one returned (`written: false`).
// - Restoring (K3 requirement 4): first an event backup; the backup is put together and checked fully before anything changes. The
//   backup being restored is held (`hold`) from the question until the restore is over: no rotation removes it meanwhile – the
//   event backup before restoring would otherwise push out the oldest event backup, the very one restored, and a failed or merged
//   restore could not be tried again (R13-K3-B4). Released, it rotates as usual with the next backup of any kind. With
//   a sync target (or a binding to a workspace) over the way of the import – „Zusammenführen“ or „Ersetzen“ (then uploaded as the
//   state of every device, importWithSync) through applyImport, which writes data only: the binding (`sync.workspaceId`,
//   `sync.keyId`, `sync.base`), the device id and clock, the key in the key store and the connection stay as they are, and no
//   `sync.*` flag ever comes back from a backup. Without sync as before (importJson: the device id and clock stay, nothing to bind).
//
// One run at a time in this tab (a chain; another tab: backupRun.ts checks before the head, R13-K3-B3); while the switch is set,
// `__appBackup` shows the state (phase, the runs with their steps). The settings (src/ui/settings/BackupRows.tsx) list, save,
// remove and restore through here and hear of every change (`subscribe`).

import type { BackupMeta } from '@/core/store/backup';
import { type BackupRequest, type BackupRunPorts, type BackupRunResult, createBackupScheduler, REST_MS, runBackup, type SchedulerHost } from '@/core/store/backupRun';
import type { BackupEvent } from '@/core/store/backups';
import { todayLocal } from '@/core/domain/isoWeek';
import { parseExportBundle } from '@/core/store/repository';
import type { ImportSource } from '@/core/exchange/importPackage';
import { type ImportMode, type ImportStats, planImport } from '@/core/exchange/importModes';
import type { DailyBackupMode } from '@/dev/backupSwitch';
import type { BackupStore } from '@/platform/backups/types';

import type { ExportBundle } from '@/core/store/repository';

import { getRepository, useAppStore } from './appStore';
import { releaseUnusedAssetUrls } from './mediaActions';
import { importWithSync, SYNC_FLAGS, useSyncStore } from './syncStore';

export interface BackupDeps {
  store: BackupStore;
  /** The snapshot of the tables; native takes `step` between its pages (tables.ts). */
  readTables(step: () => Promise<void>): Promise<{ version: number; tables: Record<string, unknown[]> }>;
  host: SchedulerHost;
  /** Reports every input of the user; returns the stop function. */
  watchInput(onInput: () => void): () => void;
  /** Every change of the app's state counts as an input as well (native: no touch listener at the root yet). */
  storeAsInput?: boolean;
  newId(): string;
  /** The switch (backupSwitch.ts dailyBackupMode). */
  mode(): { mode: DailyBackupMode; set: boolean };
  /** Where the state goes while the switch is set (globalThis; tests their own object). */
  statusScope?: Record<string, unknown>;
  /** Wall clock (Date.now). */
  now?: () => number;
}

/** One run as the spec and the measuring run read it (`__appBackup.runs`). */
export interface BackupRunStatus {
  request: 'taeglich' | BackupEvent;
  /** Host time (performance.now) of the first step, of the end. */
  startedAt?: number;
  endedAt?: number;
  result?: BackupRunResult['kind'] | 'failed';
  reason?: string;
  id?: string;
  parts?: number;
  size?: number;
  /** Each step of work as [start, end] in host time. */
  steps: [number, number][];
  pauses: number;
  error?: string;
}

export interface BackupStatus {
  mode: DailyBackupMode;
  /** 'wartet' (before the first step), 'laeuft', 'bereit' (no run in progress). */
  phase: 'wartet' | 'laeuft' | 'bereit';
  /** Host time when the daily backups were started (the first frame with data). */
  dailySince?: number;
  runs: BackupRunStatus[];
}

/** `stats` (R14-WN2-B3): what the restore's import counted – the toast names items in another time range and those left out. */
export type RestoreOutcome = { kind: 'replaced' } | { kind: 'imported'; changes: number; undoable: boolean; stats?: ImportStats; upload?: Awaited<ReturnType<typeof importWithSync>>['upload'] };

/** A backup read, put together and checked for restoring – before the question; `bound`: a sync target or a workspace binding. */
export interface PreparedRestore {
  meta: BackupMeta;
  json: string;
  bundle: ExportBundle;
  bound: boolean;
}

/** An event backup taken (`written`) or the newest backup that already holds the same data (`written: false`). */
export interface EventBackup {
  head: BackupMeta;
  written: boolean;
}

const STATUS_GLOBAL = '__appBackup';
const STATUS_RUNS_KEPT = 20;

export interface BackupActions {
  /** Starts the daily backups (idempotent while running); returns the stop function. */
  startDaily(): () => void;
  /** An event backup now (the user waits); `force`: also when nothing changed since the newest backup. */
  takeEventBackup(event: BackupEvent, opts?: { force?: boolean }): Promise<EventBackup>;
  /** Reads backup `id`, puts it together and runs the import check – nothing changes yet (a broken backup throws). */
  prepareRestore(id: string): Promise<PreparedRestore>;
  /**
   * Restores a prepared backup (see the head comment); `mode` only counts when bound. First an event backup – unless
   * `withoutBackup` (the user chose to go on after that backup failed).
   */
  restore(prepared: PreparedRestore, mode?: Extract<ImportMode, 'merge' | 'replace'>, opts?: { withoutBackup?: boolean }): Promise<RestoreOutcome>;
  /** prepareRestore and restore in one (tests). */
  restoreBackup(id: string, mode?: Extract<ImportMode, 'merge' | 'replace'>): Promise<RestoreOutcome>;
  /**
   * Holds backup `id`: until the returned release (idempotent), no rotation of this tab removes it – the restore question holds
   * the backup it is about, `restore` the one it restores (R13-K3-B4). Holds count, so they may overlap.
   */
  hold(id: string): () => void;
  /** The heads of every backup, newest first. */
  list(): Promise<BackupMeta[]>;
  /** The bundle of backup `id` as JSON (put together and checked) – for „Als Datei speichern“. */
  readJson(id: string): Promise<string>;
  /** Removes backup `id`. */
  remove(id: string): Promise<void>;
  /** Called after every backup written or removed and after a restore; returns the stop function. */
  subscribe(listener: () => void): () => void;
  /** Settles when no run is in progress (tests). */
  idle(): Promise<void>;
  status(): BackupStatus;
}

export function createBackupActions(deps: BackupDeps): BackupActions {
  const now = deps.now ?? (() => Date.now());
  const { mode, set } = deps.mode();
  const status: BackupStatus = { mode, phase: 'bereit', runs: [] };
  if (set) (deps.statusScope ?? (globalThis as unknown as Record<string, unknown>))[STATUS_GLOBAL] = status;
  let chain: Promise<unknown> = Promise.resolve();
  let daily: { kick(): void; cancel(): void } | undefined;
  let inFlight = 0;
  /** Held backups (id → number of holds): never removed by a rotation while held. */
  const holds = new Map<string, number>();
  function hold(id: string): () => void {
    holds.set(id, (holds.get(id) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (holds.get(id) ?? 1) - 1;
      if (left > 0) holds.set(id, left);
      else holds.delete(id);
    };
  }
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const l of [...listeners]) {
      try {
        l();
      } catch {
        // a listener never stops the others
      }
    }
  };

  /** Runs `job` after every run before it (one run at a time). */
  function exclusive<T>(job: () => Promise<T>): Promise<T> {
    inFlight++;
    const run = chain.then(job, job);
    chain = run.then(
      () => inFlight--,
      () => inFlight--,
    );
    return run;
  }

  function portsFor(slice: () => Promise<void>, cancelled: () => boolean): BackupRunPorts {
    return {
      readTables: (step) => deps.readTables(step),
      listBackups: () => deps.store.list(),
      writePart: (id, i, text) => deps.store.writePart(id, i, text),
      writeHead: (head) => deps.store.writeHead(head),
      removeBackup: (id) => deps.store.remove(id),
      removeOrphanParts: (keep, at) => deps.store.removeOrphanParts(keep, at),
      countParts: (id, count) => deps.store.countParts(id, count),
      slice,
      now,
      today: () => todayLocal(new Date(now())),
      newId: deps.newId,
      cancelled,
      kept: () => [...holds.keys()],
    };
  }

  /** One run with its own scheduler and its line in the status. */
  async function tracked(request: BackupRequest, restMs: number, cancelled: () => boolean, cancelSignal?: Promise<void>): Promise<BackupRunResult> {
    const scheduler = createBackupScheduler(deps.host, restMs);
    const line: BackupRunStatus = { request: request.kind === 'taeglich' ? 'taeglich' : request.event, steps: [], pauses: 0 };
    status.runs.push(line);
    if (status.runs.length > STATUS_RUNS_KEPT) status.runs.shift();
    status.phase = 'wartet';
    const stopInput = restMs > 0 ? deps.watchInput(() => scheduler.noteInput()) : () => undefined;
    const stopStore = restMs > 0 && deps.storeAsInput ? useAppStore.subscribe(() => scheduler.noteInput()) : () => undefined;
    const slice = async () => {
      await (cancelSignal ? Promise.race([scheduler.slice(), cancelSignal]) : scheduler.slice());
      if (line.startedAt === undefined) {
        line.startedAt = deps.host.now();
        status.phase = 'laeuft';
      }
    };
    try {
      const result = await runBackup(portsFor(slice, cancelled), request);
      line.result = result.kind;
      if (result.kind === 'skipped') line.reason = result.reason;
      if (result.kind === 'written') {
        Object.assign(line, { id: result.head.id, parts: result.head.parts?.length, size: result.head.size });
        changed();
      }
      return result;
    } catch (e) {
      line.result = 'failed';
      line.error = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      scheduler.finish();
      const stats = scheduler.stats();
      line.steps = stats.steps;
      line.pauses = stats.pauses;
      line.endedAt = deps.host.now();
      status.phase = 'bereit';
      stopInput();
      stopStore();
    }
  }

  async function takeEventBackup(event: BackupEvent, opts: { force?: boolean } = {}): Promise<EventBackup> {
    daily?.cancel();
    try {
      const result = await exclusive(() => tracked({ kind: 'ereignis', event, force: opts.force }, 0, () => false));
      if (result.kind === 'written') return { head: result.head, written: true };
      if (result.kind === 'skipped' && result.same) return { head: result.same, written: false };
      throw new Error('Sicherung nicht geschrieben');
    } finally {
      daily?.kick(); // the daily backup that gave way runs again (not due any more when nothing changed since this backup)
    }
  }

  async function prepareRestore(id: string): Promise<PreparedRestore> {
    const [record, meta] = await Promise.all([deps.store.read(id), deps.store.list().then((l) => l.find((b) => b.id === id))]);
    if (!record || !meta) throw new Error('Sicherung nicht gefunden');
    const bundle = parseExportBundle(record.json); // the import check, before anything changes
    const bound = !!useSyncStore.getState().folderName || !!(await getRepository().readFlag(SYNC_FLAGS.workspaceId));
    return { meta, json: record.json, bundle, bound };
  }

  async function restore(prepared: PreparedRestore, importMode: Extract<ImportMode, 'merge' | 'replace'> = 'replace', opts: { withoutBackup?: boolean } = {}): Promise<RestoreOutcome> {
    const release = hold(prepared.meta.id); // the backup before must not rotate out the one restored (R13-K3-B4)
    try {
      if (!opts.withoutBackup) await takeEventBackup('vor-wiederherstellen');
      if (!prepared.bound) {
        await useAppStore.getState().importJson(prepared.json);
        void releaseUnusedAssetUrls().catch(() => undefined); // r13-sr1 requirement 3 (with sync: importWithSync)
        return { kind: 'replaced' };
      }
      const source: ImportSource = { kind: 'backup', bundle: prepared.bundle, exportedAt: prepared.meta.at };
      const label = importMode === 'replace' ? 'Sicherung wiederhergestellt' : 'Sicherung zusammengeführt';
      const { result, upload } = await importWithSync(importMode, () =>
        useAppStore.getState().applyImport((local) => planImport(local, source, importMode, { newId: deps.newId, label: () => 'Sicherung', now: now() }), label),
      );
      return { kind: 'imported', changes: result.changes, undoable: result.undoable, stats: result.stats, upload };
    } finally {
      release();
      changed();
    }
  }

  return {
    startDaily() {
      if (mode === 'aus' || daily) return () => undefined;
      let stopped = false;
      let cancelRun: (() => void) | undefined;
      const kick = () => {
        if (stopped) return;
        void exclusive(async () => {
          if (stopped) return;
          let cancelled = false;
          const signal = new Promise<void>((resolve) => {
            cancelRun = () => {
              cancelled = true;
              resolve();
            };
          });
          try {
            await tracked({ kind: 'taeglich', force: mode === 'jeder-start' }, REST_MS, () => stopped || cancelled, signal);
          } catch {
            // a failed daily backup is tried again on the next start or change of day; the app goes on
          } finally {
            cancelRun = undefined;
          }
        });
      };
      const stopDay = useAppStore.subscribe((s, prev) => {
        if (s.today !== prev.today) kick();
      });
      daily = { kick, cancel: () => cancelRun?.() };
      status.dailySince = deps.host.now();
      kick();
      return () => {
        stopped = true;
        cancelRun?.();
        stopDay();
        daily = undefined;
      };
    },

    takeEventBackup,
    prepareRestore,
    restore,
    hold,

    async restoreBackup(id, importMode = 'replace') {
      return restore(await prepareRestore(id), importMode);
    },

    list: () => deps.store.list(),

    async readJson(id) {
      const record = await deps.store.read(id); // a backup in parts put together and checked (a broken part throws)
      if (!record) throw new Error('Sicherung nicht gefunden');
      return record.json;
    },

    async remove(id) {
      await exclusive(() => deps.store.remove(id));
      changed();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async idle() {
      while (inFlight > 0) await chain;
    },

    status: () => status,
  };
}
