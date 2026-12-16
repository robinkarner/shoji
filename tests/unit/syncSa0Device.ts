// The test device of the SA0 sync analysis (.werkstatt/release-1.0/sa0/kern.test.ts, class `Dev`), taken over unchanged by
// r13-sr2 (V-2: only the import paths adapted): a device as syncStore drives it, without the store – base = last synced state,
// ops = diffToOps(base, now), stamped like syncStore.stampOps. Since r13-sr2 it hands base and knowledge to runSync and keeps the
// returned knowledge as syncStore.runWithBase and finish do (V-3) – the only change besides the paths; no weekItemKeep: the cases
// that use it are the SA0 findings themselves; the property tests of SR2 drive devices over syncStoreDevice.ts. r13-su2: a run takes
// every SyncOption (leaving, rewriteSnapshot …), not only compactAboveBytes.
import type { Column, Item } from '../../src/core/domain/types';
import { runSync, type SyncOptions } from '../../src/core/sync/engine';
import { compareHlc, type Hlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import type { SyncKnowledge } from '../../src/core/sync/knowledge';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import type { SyncTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';

export const SA0_T = Date.UTC(2026, 10, 2, 8, 0, 0);
export const MIN = 60_000;
export const DAY = 24 * 60 * MIN;
export const at = (k: number) => SA0_T + k * MIN;

export const column: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: SA0_T, updatedAt: SA0_T } as Column;
export const item = (id: string, extra: Partial<Item> = {}): Item => ({ id, title: 'Laufen', columnId: 'c1', week: '2026-W45', sortKey: 'a0', createdAt: at(1), updatedAt: at(1), ...extra });

/**
 * A device as syncStore drives it, without the store: base = last synced state, ops = diffToOps(base, now), stamped like
 * syncStore.stampOps (a change by its updatedAt, never below the own clock after the last sync and never above now; the removal
 * of a week item just after the last sync; any other removal with the fresh stamp).
 */
export class Dev {
  hlc?: string;
  knowledge?: SyncKnowledge;
  base: SyncData = emptySyncData();
  data: SyncData = emptySyncData();
  constructor(
    readonly id: string,
    readonly t: SyncTransport,
  ) {}

  edit(change: (d: SyncData) => SyncData) {
    this.data = change(structuredClone(this.data));
  }

  async sync(now: number, options: SyncOptions = {}) {
    const last: Hlc = unpackHlc(this.hlc) ?? zeroHlc(this.id);
    const fresh = tickHlc(last, now);
    const freshPacked = packHlc(fresh);
    const weekItems = new Set(this.base.items.filter((i) => i.recurrenceId !== undefined).map((i) => i.id));
    const updatedAt = new Map(this.data.items.map((i) => [i.id, i.updatedAt] as const));
    const ops: SyncOp[] = diffToOps(this.base, this.data, freshPacked, this.id).map((op) => {
      if (op.kind === 'del' && op.entity === 'item' && weekItems.has(op.id)) return { ...op, hlc: packHlc(tickHlc(last, 0)) };
      const u = op.kind !== 'del' && op.entity === 'item' ? updatedAt.get(op.id) : undefined;
      if (u === undefined) return op;
      const own = packHlc(tickHlc(last, u));
      return { ...op, hlc: compareHlc(own, freshPacked) < 0 ? own : freshPacked };
    });
    const r = await runSync(this.t, { hlc: freshPacked, outbox: ops, base: this.base, knowledge: this.knowledge }, this.id, () => now, options);
    this.hlc = r.hlc;
    this.knowledge = r.knowledge ?? this.knowledge;
    this.base = structuredClone(r.data);
    this.data = structuredClone(r.data);
    return r;
  }
}

export const noteOf = (d: SyncData, id: string) => d.items.find((i) => i.id === id)?.note;
