// A device on the store path without Dexie (r13-sr2, P-SR2-1 „Geräte über den Store-Pfad oder mit nachweislich gleichem
// weekItemKeep“): the steps of syncStore.runWithBase and finish with the store's own exported helpers – stampOps, withTextBases,
// planApply, weekItemKeep, withKept, applyDiffToData, withoutRecords, nextTextBases and the sync base through its flag text
// (encodeSyncBase/parseSyncBase), so knowledge and waiting changes survive a restart as in the app. The local database is
// `data`; applying a diff is applyDiffToData (the store's apply adds the UI and the guards of a running gesture). Like the store
// it reads the device files before a run (`peers`, P-SR2-5) and writes its own after it, with the run's knowledge.
import { canonicalJson } from '../../src/core/sync/canonical';
import { runSync, type SyncOptions, type SyncResult } from '../../src/core/sync/engine';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { diffSyncData } from '../../src/core/sync/materialize';
import { diffToOps, nextTextBases, withTextBases } from '../../src/core/sync/ops';
import { emptySyncData, RECORD_ENTITIES, SYNC_LIST_OF, type SyncData, syncRecordIdOf } from '../../src/core/sync/schema';
import type { SyncTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { type DeviceFile, readSchemaGate, removeOwnDeviceCopies, type SchemaGate, SYNC_FORMAT_VERSION, type SyncManifest, writeOwnDeviceFile } from '../../src/core/sync/workspace';
import { applyDiffToData, encodeSyncBase, parseSyncBase, planApply, stampOps, weekItemKeep, withKept, withoutRecords } from '../../src/ui/state/syncStore';

/** The data as canonical text with every list sorted by record id – the database keeps no order of rows (G1: every device alike). */
export function dataText(d: SyncData): string {
  const out: Record<string, unknown> = { settings: d.settings };
  for (const entity of RECORD_ENTITIES) {
    const list = [...((d[SYNC_LIST_OF[entity]] ?? []) as unknown[])];
    out[SYNC_LIST_OF[entity]] = list.sort((a, b) => (syncRecordIdOf(entity, a) < syncRecordIdOf(entity, b) ? -1 : 1));
  }
  return canonicalJson(out);
}

/** The transport of a run that does not write its own snapshot (SU2 writes it rarely): every other call goes through. */
export function withoutSnapshotWrite(t: SyncTransport): SyncTransport {
  return new Proxy(t, {
    get(target, prop, receiver) {
      if (prop === 'writeSnapshot') return async () => undefined;
      const v = Reflect.get(target, prop, receiver) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

/** The manifest as far as the gate reads it (its format version). */
const GATE_MANIFEST = { formatVersion: SYNC_FORMAT_VERSION } as SyncManifest;

/** The schema gate as the store reads it before a run (syncStore.bindWorkspace → readSchemaGate; R13-SIC2-B1: copies included). */
export function readGate(t: SyncTransport): Promise<SchemaGate> {
  return readSchemaGate(t, GATE_MANIFEST);
}

/** The device files as the schema gate reads them before a run (each device once). */
export async function readDeviceFiles(t: SyncTransport): Promise<DeviceFile[]> {
  return (await readGate(t)).devices;
}

/** What the app keeps on the device between two runs: the database and the flags sync.base and sync.hlc. */
export interface DeviceFlags {
  data: SyncData;
  baseRaw?: string;
  hlcFlag?: string;
}

export class StoreDevice implements DeviceFlags {
  data: SyncData = emptySyncData();
  baseRaw?: string;
  hlcFlag?: string;
  readonly results: SyncResult[] = [];

  constructor(
    readonly id: string,
    readonly transport: SyncTransport,
  ) {}

  /** A new device object from the kept flags: an app restart or an update – nothing but the flags and the database survive. */
  restarted(): StoreDevice {
    const next = new StoreDevice(this.id, this.transport);
    const kept: DeviceFlags = JSON.parse(JSON.stringify({ data: this.data, baseRaw: this.baseRaw, hlcFlag: this.hlcFlag }));
    Object.assign(next, kept);
    return next;
  }

  edit(change: (d: SyncData) => SyncData): void {
    this.data = change(structuredClone(this.data));
  }

  /** One run as syncStore makes it (a device without a base sends everything it has, like „hochladen“ into an empty folder). */
  async sync(now: number, options: SyncOptions & { noSnapshot?: boolean } = {}): Promise<SyncResult> {
    const { noSnapshot, ...syncOptions } = options;
    const stored = parseSyncBase(this.baseRaw);
    const last = unpackHlc(this.hlcFlag) ?? zeroHlc(this.id);
    const fresh = tickHlc(last, now);
    const before = this.data;
    const baseData = stored?.data ?? emptySyncData();
    const inBase = new Set(baseData.documents.map((d) => d.id));
    const textBase = (id: string) => (inBase.has(id) ? stored?.texts?.[id] : []);
    const ops: SyncOp[] = withTextBases(stampOps(diffToOps(baseData, before, packHlc(fresh), this.id), before, last, fresh, stored?.data), textBase, `Gerät ${this.id}`);
    const transport = noSnapshot ? withoutSnapshotWrite(this.transport) : this.transport;
    // the gate reads the device files first; after the run the own one is written with the run's knowledge (syncStore.run)
    const gate = await readGate(this.transport);
    const peers = gate.devices;
    const r = await runSync(transport, { hlc: packHlc(fresh), outbox: ops, base: stored?.data, knowledge: stored?.knowledge }, this.id, () => now, { ...syncOptions, peers });
    // r13-sic2 (P-SIC2-2): a waiting run applies nothing and keeps nothing (syncStore.waitForDevices) – the changes stay local
    if (r.waiting) {
      this.results.push(r);
      return r;
    }
    // finish: apply, keep touched week items, new base (with the knowledge – a read-only run keeps the previous one)
    this.hlcFlag = r.hlc;
    const planned = planApply(before, r);
    const keep = weekItemKeep(before, stored?.data, planned.diff);
    this.data = applyDiffToData(before, withKept(planned.toApply, keep));
    const data = withoutRecords(r.folder ? applyDiffToData(before, diffSyncData(before, r.folder.data, r.folder.invalid)) : applyDiffToData(before, withKept(planned.diff, keep)), keep.keys);
    const texts = nextTextBases(data.documents, (r.folder?.data ?? r.data).documents, r.state, stored?.texts ?? {});
    const knowledge = r.knowledge ?? stored?.knowledge;
    const ownSeq = r.devices.find((d) => d.deviceId === this.id)?.seq ?? 0;
    this.baseRaw = encodeSyncBase({ ownSeq, texts, data, ...(knowledge ? { knowledge } : {}) });
    if (!syncOptions.readOnly) {
      // R13-SIC2-B1: with copies of the own device file it is written as if missing, then they go (syncStore.run)
      const ownCopies = gate.copyFiles.some((c) => c.deviceId === this.id);
      const own = ownCopies ? undefined : peers.find((p) => p.deviceId === this.id);
      // r13-sic2 (V-6): with the highest own line written
      const written = await writeOwnDeviceFile(this.transport, { deviceId: this.id, name: this.id, platform: 'web', appVersion: '1.0.0' }, own, r.appended, now, knowledge?.lines ?? knowledge?.known, r.ownSeq);
      if (written && ownCopies) await removeOwnDeviceCopies(this.transport, this.id, gate);
    }
    this.results.push(r);
    return r;
  }
}
