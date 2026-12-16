// What this device knew at the end of its last run, and the write rules that ask for it (r13-sr2; V-3 and P-SR2-1 in
// .werkstatt/release-1.0/sa0/ERGEBNIS.md, „Präzisierungen der Leitung“). Late lines (R13-U5W1-B7): a change written offline
// arrives after another device removed the record without knowing it – an HLC order is no „seen“. The merge stays a lattice
// (merge.ts); these rules only decide which lines a run writes, so every format stays at sync schema 6 (V-1).
//
// Knowledge (V-3) – kept by the caller with its sync base (syncStore `sync.base`, optional field `knowledge`):
// - `known[X]` = the largest n such that every line 1…n of device X counts as read: all lines up to X's own entry in X's own
//   snapshot (`snapshot/<X>.json`), and every line of X in a log file, also one in the quarantine as SEQ_CONFLICT or invalid
//   (so `known` never hangs). Not read: FUTURE lines, and lines known only from the snapshot of a third device (its vector clock
//   is a maximum, no gap-free state) – such a register counts as unknown until X's lines or X's snapshot are read.
// - `unapplied`: lines read but not applied („device#seq“); applied later (re-evaluated after an update, a resolved copy), their
//   registers count as unknown once more, then they leave the list.
// - `removed`: per record this device removed, the values its base had then (person fields; the „Wert in der Basis“ of rule 2).
// A register or tombstone of X with line number s is „unknown at the last run“ exactly when s > known[X] or X#s is unapplied.
// Without knowledge (first run, a base from before r13-sr2) the rules stay off – as before.
//
// Rules (P-SR2-1; kinds: item incl. week item, document, pinboard card – links follow their item or document):
// (1) An outbox `del` is not written when a register of a person's field from another device is unknown at the last run and its
//     value differs from the base – the record stays („Nicht übernommen“: refused) and comes back here.
// (2) In every run, for every own tombstone in `removed`: does the record carry such an unknown register (value differs from the
//     remembered one), it is put again – values of the merged registers, stamp just above the tombstone, so no younger change of a
//     third device is overwritten.
// (3) An outbox `patch` of a person's field on another device's tombstone becomes a put by the same stamp rule (never fresh);
//     r13-st1: the patch stays as a line of its own above that put, so rule 4 can write it again when another device's put wins.
// (4) Lost an own field change (a patch line still in the own log, its value still the base's) against a put of another device
//     unknown at the last run, the device writes it again.
// Limit: only the removing device repairs afterwards (rule 2); a device that never syncs again cannot.
// Pure TypeScript, deterministic.

import type { Id } from '../domain/types';
import { canonicalJson, isPlainObject } from './canonical';
import { compareHlc, HLC_MAX_COUNTER, hlcWall, isDeviceId, packHlc, unpackHlc } from './hlc';
import { liveFields, outlivesRemoval, syncRecordKey } from './materialize';
import type { EntityRecord, SyncState } from './merge';
import { checkOp } from './ops';
import { ENTITY_FIELDS, linkId, type RecordEntity, splitLinkId, SYNC_LIST_OF, type SyncData, syncRecordIdOf, withCoupledFields } from './schema';
import type { ParsedSnapshot } from './snapshot';
import { textAsOf } from './text';
import type { LogLine, SyncOp } from './types';

/** Remembered values of a record this device removed (rule 2) and the wall time of its removal (age limit). */
export interface RemovedRecord {
  values: Record<string, unknown>;
  at: number;
}

export interface SyncKnowledge {
  known: Record<string, number>;
  unapplied?: string[];
  removed?: Record<string, RemovedRecord>;
  /**
   * r13-sr2 (P-SR2-5): like `known`, but only lines read in a log – a snapshot carries the winning registers alone, so a text that
   * lost there (a concurrent note) is first seen in its line. A line missing below a later one of its device counts as read when
   * the device's own snapshot covers it (compacted, it will never come). Missing = `known` (a base from before).
   */
  lines?: Record<string, number>;
  /**
   * r13-su2 (P-SU2-1): since when (ms) the own snapshot in the target does not open (cut short, too big, in the quarantine) – the
   * run writes no snapshot and compacts nothing until OWN_SNAPSHOT_BROKEN_MS later. Missing = readable (or never seen broken).
   */
  brokenSince?: number;
  /**
   * r13-st1 (R13-ST1-B1): own note or title versions that lost their register to another device's version written without
   * reading them (concurrentTexts.ts, „geschuldet“). Missing = none.
   */
  owed?: OwedText[];
}

/**
 * r13-st1 (R13-ST1-B1, long run of 2000 seeds): an own version (a patch line of this device) that lost its register to the version
 * of another device that had not read it. The winner writes such a version as a copy – but only while it still wins; when this
 * device writes on top of the winner first, nobody would. Kept until the field holds it (concurrentTexts.ts), at most
 * REMOVAL_MEMORY_MS.
 */
export interface OwedText {
  entity: 'item' | 'recurrence';
  id: Id;
  field: 'note' | 'title';
  /** The text of the own version, its stamp (the label of the copy) and its line number. */
  value: string;
  hlc: string;
  seq: number;
  /** Wall time (ms) of the run that noted it. */
  at: number;
}

function parseOwed(v: unknown): OwedText | undefined {
  if (!isPlainObject(v)) return undefined;
  const { entity, id, field, value, hlc, seq, at } = v;
  if ((entity !== 'item' && entity !== 'recurrence') || (field !== 'note' && field !== 'title')) return undefined;
  if (typeof id !== 'string' || !id || typeof value !== 'string' || typeof hlc !== 'string' || !unpackHlc(hlc)) return undefined;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1 || typeof at !== 'number' || !Number.isFinite(at)) return undefined;
  return { entity, id, field, value, hlc, seq, at };
}

/** A removal this run did not write (rule 1): the record stays; `by` changed it unseen. */
export interface LateRefusal {
  entity: RecordEntity;
  id: Id;
  by: string;
}

/** Kinds the rules cover (P-SR2-1 „Geltung je Art“); links follow their item or document. */
const RULE_ENTITIES: ReadonlySet<RecordEntity> = new Set<RecordEntity>(['item', 'document', 'canvasCard']);

/** Fields no person changes by them: stamps of every write. For a week item also its title (it belongs to the series). */
const STAMP_FIELDS: ReadonlySet<string> = new Set(['updatedAt', 'createdAt']);

/**
 * How long a remembered removal stays without every device having confirmed it (Vorschlag der Leitung, unbestätigt): a year –
 * a device 100 days without network (requirement 5) is well inside; a device that is gone for good (a new installation has a new
 * id) holds it no longer.
 */
export const REMOVAL_MEMORY_MS = 365 * 24 * 60 * 60 * 1000;

const nodeOf = (hlc: string) => unpackHlc(hlc)?.node;
const same = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);
const lineKey = (deviceId: string, seq: number) => `${deviceId}#${seq}`;
const LINE_KEY_RE = /^([a-z0-9][a-z0-9_-]{0,63})#([1-9][0-9]{0,14})$/;

const isWeekItem = (rec: EntityRecord) => rec.fields.recurrenceId?.value !== undefined && rec.fields.recurrenceId.value !== null;

/** The person's fields of a record (P-SR2-1 Fallstrick d). */
export function personFields(entity: RecordEntity, rec: EntityRecord): string[] {
  const keys = Object.keys(ENTITY_FIELDS[entity]).filter((k) => !STAMP_FIELDS.has(k));
  return entity === 'item' && isWeekItem(rec) ? keys.filter((k) => k !== 'title') : keys;
}

/** A stamp just above `hlc` with this device's id: the same wall and counter when that already sorts higher, else the next one. */
export function justAbove(hlc: string, deviceId: string): string {
  const h = unpackHlc(hlc);
  if (!h) throw new Error('HLC ungültig');
  const sameTick = packHlc({ wall: h.wall, counter: h.counter, node: deviceId });
  if (compareHlc(sameTick, hlc) > 0) return sameTick;
  return packHlc(h.counter < HLC_MAX_COUNTER ? { wall: h.wall, counter: h.counter + 1, node: deviceId } : { wall: h.wall + 1, counter: 0, node: deviceId });
}

function vectorOf(v: unknown): Record<string, number> | undefined {
  if (!isPlainObject(v)) return undefined;
  const out: Record<string, number> = {};
  for (const [d, n] of Object.entries(v)) {
    if (!isDeviceId(d) || typeof n !== 'number' || !Number.isInteger(n) || n < 0) return undefined;
    out[d] = n;
  }
  return out;
}

/** Stored knowledge → SyncKnowledge; undefined when `known` is not one (then the base counts as one without knowledge). */
export function parseKnowledge(v: unknown): SyncKnowledge | undefined {
  if (!isPlainObject(v)) return undefined;
  const known = vectorOf(v.known);
  if (!known) return undefined;
  const out: SyncKnowledge = { known };
  const lines = vectorOf(v.lines);
  if (lines) out.lines = lines;
  if (Array.isArray(v.unapplied)) {
    const list = v.unapplied.filter((k): k is string => typeof k === 'string' && LINE_KEY_RE.test(k));
    if (list.length) out.unapplied = list;
  }
  if (isPlainObject(v.removed)) {
    const removed: Record<string, RemovedRecord> = {};
    for (const [key, r] of Object.entries(v.removed)) {
      if (isPlainObject(r) && isPlainObject(r.values) && typeof r.at === 'number' && Number.isFinite(r.at)) removed[key] = { values: r.values, at: r.at };
    }
    if (Object.keys(removed).length) out.removed = removed;
  }
  if (typeof v.brokenSince === 'number' && Number.isFinite(v.brokenSince)) out.brokenSince = v.brokenSince;
  if (Array.isArray(v.owed)) {
    const owed = v.owed.map(parseOwed).filter((o): o is OwedText => o !== undefined);
    if (owed.length) out.owed = owed;
  }
  return out;
}

/** A line of another device this run read (counts for `known`), and whether it was applied. */
export interface ReadLine {
  deviceId: string;
  seq: number;
  applied: boolean;
}

/**
 * Knowledge at the end of this run (V-3): `known` from the previous one, the own entries of the snapshots read and every line
 * read; `unapplied` = the lines read but not applied now. `removed` is set by the caller.
 */
export function nextKnown(previous: SyncKnowledge | undefined, deviceId: string, snapshots: readonly ParsedSnapshot[], read: readonly ReadLine[]): Pick<SyncKnowledge, 'known' | 'unapplied' | 'lines'> {
  const known: Record<string, number> = { ...(previous?.known ?? {}) };
  const lines: Record<string, number> = { ...(previous?.lines ?? previous?.known ?? {}) };
  const covered = new Map<string, number>();
  for (const s of snapshots) {
    if (s.deviceId === deviceId) continue;
    const own = s.state.clock.get(s.deviceId)?.seq ?? 0;
    covered.set(s.deviceId, own);
    if (own > (known[s.deviceId] ?? 0)) known[s.deviceId] = own;
  }
  const seqs = new Map<string, Set<number>>();
  const unapplied = new Set<string>();
  for (const l of read) {
    if (l.deviceId === deviceId) continue;
    let set = seqs.get(l.deviceId);
    if (!set) seqs.set(l.deviceId, (set = new Set()));
    set.add(l.seq);
    if (!l.applied) unapplied.add(lineKey(l.deviceId, l.seq));
  }
  for (const [d, set] of seqs) {
    let n = known[d] ?? 0;
    while (set.has(n + 1)) n++;
    known[d] = n;
    // lines: a missing line counts only below a later line of its device and under its own snapshot (compacted, never coming)
    const top = Math.max(...set);
    const cover = covered.get(d) ?? 0;
    let m = lines[d] ?? 0;
    while (set.has(m + 1) || (m + 1 < top && m + 1 <= cover)) m++;
    lines[d] = m;
  }
  const out: Pick<SyncKnowledge, 'known' | 'unapplied' | 'lines'> = { known, lines };
  if (unapplied.size) out.unapplied = [...unapplied].sort();
  return out;
}

/** Is a stamp of another device unknown at the last run (V-3)? Always false without knowledge. */
export function unknownAtLastRun(previous: SyncKnowledge | undefined, deviceId: string): (hlc: string, seq: number) => boolean {
  if (!previous) return () => false;
  const unapplied = new Set(previous.unapplied ?? []);
  return (hlc, seq) => {
    const node = nodeOf(hlc);
    if (node === undefined || node === deviceId) return false;
    return seq > (previous.known[node] ?? 0) || unapplied.has(lineKey(node, seq));
  };
}

/** Is a line of another device unknown as a line at the last run (P-SR2-5: `lines`, else `known`)? Always false without knowledge. */
export function unknownLineAtLastRun(previous: SyncKnowledge | undefined, deviceId: string): (hlc: string, seq: number) => boolean {
  if (!previous) return () => false;
  const unapplied = new Set(previous.unapplied ?? []);
  const lines = previous.lines ?? previous.known;
  return (hlc, seq) => {
    const node = nodeOf(hlc);
    if (node === undefined || node === deviceId) return false;
    return seq > (lines[node] ?? 0) || unapplied.has(lineKey(node, seq));
  };
}

/** The other device whose unknown register (or document text version) carries a value `ref` does not have, if any. */
function unknownChange(entity: RecordEntity, rec: EntityRecord, ref: Readonly<Record<string, unknown>>, isUnknown: (hlc: string, seq: number) => boolean): string | undefined {
  for (const f of personFields(entity, rec)) {
    const reg = rec.fields[f];
    if (reg && isUnknown(reg.hlc, reg.seq) && !same(reg.value, ref[f])) return nodeOf(reg.hlc);
  }
  if (entity === 'document' && rec.text) {
    for (const v of rec.text.versions) if (isUnknown(v.hlc, v.seq) && !same(v.value, ref.markdown)) return nodeOf(v.hlc);
  }
  return undefined;
}

/** Rows of the base by kind and id, built once per kind on first use (a base may hold thousands of records). */
function baseLookup(base: SyncData | undefined): (entity: RecordEntity, id: Id) => Record<string, unknown> | undefined {
  const maps = new Map<RecordEntity, Map<Id, Record<string, unknown>>>();
  return (entity, id) => {
    let map = maps.get(entity);
    if (!map) {
      map = new Map();
      for (const row of (base?.[SYNC_LIST_OF[entity]] ?? []) as readonly unknown[]) map.set(syncRecordIdOf(entity, row), row as Record<string, unknown>);
      maps.set(entity, map);
    }
    return map.get(id);
  };
}

function withoutId(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const { id: _id, ...rest } = row;
  return rest;
}

/**
 * A put that brings a record back with its merged values at `hlc`, `extra` (a patch's fields) over them. A document keeps its text
 * as it stands: the older heads composed (textAsOf), written WITHOUT base – a barrier over what it repeats, so a later edit based on
 * the old text never shows the repeat as a conflict copy of itself; a late version it covers is written again by its own device
 * (rule 4). Does `extra` set the text, `text` names its base (a version, as the patch would be).
 */
export function revivalPut(
  entity: RecordEntity,
  id: Id,
  rec: EntityRecord,
  hlc: string,
  deviceId: string,
  extra: Readonly<Record<string, unknown>> = {},
  text?: Pick<SyncOp, 'base' | 'author'>,
): SyncOp | undefined {
  const fields: Record<string, unknown> = { ...liveFields(entity, rec) };
  for (const [k, v] of Object.entries(extra)) {
    if (v === null || v === undefined) delete fields[k];
    else fields[k] = v;
  }
  const op: SyncOp = { hlc, deviceId, entity, id, kind: 'put', fields };
  if (entity === 'document' && 'markdown' in extra) {
    if (text?.base) op.base = text.base;
    if (text?.author) op.author = text.author;
  } else if (entity === 'document') {
    const now = textAsOf(rec.text, rec.fields.markdown, hlc);
    if (now) fields.markdown = now.value;
  }
  return checkOp(op) ? undefined : op;
}

export interface LateRulesInput {
  deviceId: string;
  /** Snapshots and the lines read in this run, before its own ops. */
  state: SyncState;
  /** The run's checked own ops, in order. */
  outbox: readonly SyncOp[];
  /** The caller's last synced state (rule 1 and the memory of removals); without it rules 1, 2 and 4 stay off. */
  base?: SyncData;
  /** Knowledge at the end of the last run; without it the rules that ask „did the device know?“ stay off (V-3). */
  previous?: SyncKnowledge;
  /** Own lines read from the target (rule 4). */
  ownLines: readonly LogLine[];
  /** The run's own fresh stamp (rule 4 writes no older). */
  fresh: string;
}

export interface LateRulesResult {
  outbox: SyncOp[];
  refused: LateRefusal[];
  revived: { entity: RecordEntity; id: Id }[];
  /** Remembered removals after this run (before the pruning by confirmations, pruneRemoved). */
  removed: Record<string, RemovedRecord>;
}

/** The write rules (1) to (4) above. Pure: reads `state`, returns the ops to append. */
export function lateLineRules(input: LateRulesInput): LateRulesResult {
  const { deviceId: me, state, base, previous } = input;
  const isUnknown = unknownAtLastRun(previous, me);
  const refused: LateRefusal[] = [];
  const revived: { entity: RecordEntity; id: Id }[] = [];
  const removed: Record<string, RemovedRecord> = { ...(previous?.removed ?? {}) };
  const out: SyncOp[] = [];
  const recOf = (entity: RecordEntity, id: Id) => state.tables[entity].get(id);
  const baseRecordOf = baseLookup(base);
  const deadByOther =(entity: RecordEntity, rec: EntityRecord | undefined) => {
    const p = rec?.presence;
    return !!rec && !!p && !p.alive && nodeOf(p.hlc) !== me && !(entity === 'item' && outlivesRemoval(rec));
  };
  /**
   * The winning register of `f` was written by a put of another device unknown at the last run, with another value (rule 4). A
   * document's text only loses to a put without base (a barrier covers the older versions); against a version it stays a head.
   * Read from the state alone, so a put compacted into a snapshot counts the same (R13-SR2-B1): only put and del set the
   * presence and a del writes no field, so a register stamped like the presence comes from a put – and a younger put rewrites
   * every field, so a put's register always carries the presence's stamp while the record lives. A put with base is a text
   * version, one without base the text barrier (merge.applyLine).
   */
  const lostToUnknownPut = (entity: RecordEntity, rec: EntityRecord, f: string, mine: unknown) => {
    const cur = rec.fields[f];
    if (!cur || nodeOf(cur.hlc) === me || same(cur.value, mine) || !isUnknown(cur.hlc, cur.seq)) return undefined;
    const p = rec.presence;
    if (!p || !p.alive || p.hlc !== cur.hlc || p.seq !== cur.seq) return undefined;
    if (entity !== 'document' || f !== 'markdown' || typeof cur.value !== 'string') return cur;
    const barrier = rec.text?.barrier;
    return barrier && barrier.hlc === cur.hlc && barrier.seq === cur.seq ? cur : undefined;
  };
  /** (4) in the same run: an own patch that would lose against such a put at once is stamped just above it. */
  const aboveUnknownPuts = (entity: RecordEntity, op: SyncOp): SyncOp => {
    const rec = previous && RULE_ENTITIES.has(entity) ? recOf(entity, op.id) : undefined;
    if (!rec) return op;
    let hlc = op.hlc;
    for (const f of personFields(entity, rec)) {
      if (!op.fields || !(f in op.fields)) continue;
      const cur = lostToUnknownPut(entity, rec, f, op.fields[f]);
      if (cur && compareHlc(cur.hlc, hlc) > 0) hlc = justAbove(cur.hlc, me);
    }
    return hlc === op.hlc ? op : { ...op, hlc };
  };

  // (1) refused removals; links of a refused record stay with it
  const refusedKeys = new Set<string>();
  if (previous && base) {
    for (const op of input.outbox) {
      if (op.kind !== 'del' || !RULE_ENTITIES.has(op.entity as RecordEntity)) continue;
      const entity = op.entity as RecordEntity;
      const rec = recOf(entity, op.id);
      const was = baseRecordOf(entity, op.id);
      if (!rec || !was) continue;
      const by = unknownChange(entity, rec, was, isUnknown);
      if (!by) continue;
      refused.push({ entity, id: op.id, by });
      refusedKeys.add(syncRecordKey(entity, op.id));
    }
  }
  const linkFollows = (id: Id) => {
    const parts = splitLinkId(id);
    return !!parts && (refusedKeys.has(syncRecordKey('item', parts[0])) || refusedKeys.has(syncRecordKey('document', parts[1])));
  };

  for (const op of input.outbox) {
    const entity = op.entity as RecordEntity;
    if (op.kind === 'del') {
      if (refusedKeys.has(syncRecordKey(entity, op.id)) || (entity === 'itemDocument' && linkFollows(op.id))) continue;
      out.push(op);
      const was = (RULE_ENTITIES.has(entity) || entity === 'itemDocument') && baseRecordOf(entity, op.id);
      if (was) removed[syncRecordKey(entity, op.id)] = { values: withoutId(was), at: hlcWall(op.hlc) ?? 0 };
      continue;
    }
    // (3) a person's change on another device's tombstone: a put by the stamp rule of (2), never fresh
    const rec = op.kind === 'patch' && RULE_ENTITIES.has(entity) ? recOf(entity, op.id) : undefined;
    const fields = op.fields ?? {};
    if (rec && deadByOther(entity, rec) && personFields(entity, rec).some((f) => f in fields)) {
      const stamp = justAbove(rec.presence!.hlc, me);
      if (entity === 'document' && 'markdown' in fields) {
        // one put with the text of the patch (its base): two versions of one change would show it as a conflict copy of itself
        const put = revivalPut(entity, op.id, rec, compareHlc(op.hlc, stamp) > 0 ? op.hlc : stamp, me, fields, op);
        if (put) {
          out.push(put);
          revived.push({ entity, id: op.id });
          continue;
        }
      } else {
        const put = revivalPut(entity, op.id, rec, stamp, me, fields);
        if (put) {
          out.push(put);
          revived.push({ entity, id: op.id });
          // r13-st1 (long run, AZ-6): the person's change stays a patch line of its own, also when it is older than the tombstone
          // (then just above the own put) – another device that brings the record back at the same moment repeats the older values
          // in its put; this line lets rule 4 write the change again when such a put won (before, the change was lost with the put)
          out.push(compareHlc(op.hlc, stamp) > 0 ? op : { ...op, hlc: justAbove(stamp, me) });
          continue;
        }
      }
    }
    out.push(op.kind === 'patch' ? aboveUnknownPuts(entity, op) : op);
  }

  // (2) own tombstones with a remembered removal
  if (previous) {
    const revivedKeys = new Set<string>();
    for (const [key, memory] of Object.entries(previous.removed ?? {})) {
      const [entity, ...rest] = key.split(':') as [RecordEntity, ...string[]];
      const id = rest.join(':');
      if (!RULE_ENTITIES.has(entity)) continue;
      const rec = recOf(entity, id);
      const p = rec?.presence;
      if (!rec || !p || p.alive || nodeOf(p.hlc) !== me) {
        // R13-SR2-B3 (requirement 6): brought back by another device's put after this device removed it – the removing device says
        // it as well, once (the memory goes now): „Nach dem Entfernen auf einem anderen Gerät geändert – wieder da“
        if (rec && p?.alive && nodeOf(p.hlc) !== me) revived.push({ entity, id });
        delete removed[key]; // revived or removed again elsewhere: no longer this device's tombstone
        continue;
      }
      if (entity === 'item' && outlivesRemoval(rec)) continue;
      if (!unknownChange(entity, rec, memory.values, isUnknown)) continue;
      const put = revivalPut(entity, id, rec, justAbove(p.hlc, me), me);
      if (!put) continue;
      out.push(put);
      revived.push({ entity, id });
      revivedKeys.add(key);
      delete removed[key];
    }
    // the links removed with a revived item or document come back with it
    for (const key of Object.keys(previous.removed ?? {})) {
      if (!key.startsWith('itemDocument:')) continue;
      const id = key.slice('itemDocument:'.length);
      const parts = splitLinkId(id);
      if (!parts || !(revivedKeys.has(syncRecordKey('item', parts[0])) || revivedKeys.has(syncRecordKey('document', parts[1])))) continue;
      const rec = recOf('itemDocument', id);
      const p = rec?.presence;
      if (!rec || !p || p.alive || nodeOf(p.hlc) !== me) continue;
      const put = revivalPut('itemDocument', linkId(parts[0], parts[1]), rec, justAbove(p.hlc, me), me);
      if (put) out.push(put);
      delete removed[key];
    }
  }

  // (4) own field changes lost against an unknown put of another device: written again
  if (previous && base) {
    const latest = new Map<string, LogLine>();
    const ordered = [...input.ownLines].sort((a, b) => compareHlc(a.hlc, b.hlc) || a.seq - b.seq);
    for (const line of ordered) {
      if (line.kind !== 'patch' || !RULE_ENTITIES.has(line.entity as RecordEntity)) continue;
      for (const f of Object.keys(line.fields ?? {})) latest.set(`${line.entity}\u0000${line.id}\u0000${f}`, line);
    }
    const rewrites = new Map<string, { entity: RecordEntity; id: Id; fields: Set<string>; text?: LogLine }>();
    for (const [k, line] of latest) {
      const f = k.split('\u0000')[2];
      const entity = line.entity as RecordEntity;
      const rec = recOf(entity, line.id);
      if (!rec?.presence?.alive || !personFields(entity, rec).includes(f)) continue;
      const was = baseRecordOf(entity, line.id);
      const mine = line.fields![f];
      if (!was || !same(was[f], mine) || !lostToUnknownPut(entity, rec, f, mine)) continue;
      const rk = syncRecordKey(entity, line.id);
      const entry = rewrites.get(rk) ?? { entity, id: line.id, fields: new Set<string>() };
      entry.fields.add(f);
      if (entity === 'document' && f === 'markdown') entry.text = line;
      rewrites.set(rk, entry);
    }
    for (const { entity, id, fields, text } of rewrites.values()) {
      const rec = recOf(entity, id)!;
      const was = baseRecordOf(entity, id)!;
      let hlc = input.fresh;
      const values: Record<string, unknown> = {};
      for (const f of withCoupledFields(entity, [...fields])) {
        values[f] = was[f] ?? null;
        const reg = rec.fields[f];
        if (reg && compareHlc(reg.hlc, hlc) >= 0) hlc = justAbove(reg.hlc, me);
      }
      const op: SyncOp = { hlc, deviceId: me, entity, id, kind: 'patch', fields: values };
      // the own text again as the version it was (its base), never as a barrier over the others
      if (text) {
        values.markdown = text.fields!.markdown;
        if (text.base) op.base = text.base;
        if (text.author) op.author = text.author;
      }
      if (!checkOp(op)) out.push(op);
    }
  }

  return { outbox: out, refused, revived, removed };
}

/**
 * Drops remembered removals no late line can touch any more: every other device confirmed the tombstone in its own snapshot (its
 * vector clock covers it) and this device read that device's lines up to its snapshot; or the removal is older than
 * REMOVAL_MEMORY_MS.
 */
export function pruneRemoved(removed: Record<string, RemovedRecord>, state: SyncState, snapshots: readonly ParsedSnapshot[], known: Readonly<Record<string, number>>, deviceId: string, nowMs: number): Record<string, RemovedRecord> | undefined {
  const others = new Set<string>([...state.clock.keys(), ...snapshots.map((s) => s.deviceId)]);
  others.delete(deviceId);
  const own = new Map(snapshots.map((s) => [s.deviceId, s] as const));
  const out: Record<string, RemovedRecord> = {};
  for (const [key, memory] of Object.entries(removed)) {
    if (nowMs - memory.at > REMOVAL_MEMORY_MS) continue;
    const [entity, ...rest] = key.split(':') as [RecordEntity, ...string[]];
    const p = state.tables[entity]?.get(rest.join(':'))?.presence;
    if (p && (p.alive || nodeOf(p.hlc) !== deviceId)) continue; // revived or removed again elsewhere
    if (p) {
      const confirmed = [...others].every((d) => {
        const snap = own.get(d);
        return !!snap && (snap.state.clock.get(deviceId)?.seq ?? 0) >= p.seq && (known[d] ?? 0) >= (snap.state.clock.get(d)?.seq ?? 0);
      });
      if (confirmed) continue;
    }
    out[key] = memory;
  }
  return Object.keys(out).length ? out : undefined;
}
