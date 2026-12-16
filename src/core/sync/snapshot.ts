// Snapshot-Verdichtung (Konzept §14 „snapshot/<geräte-id>.json“): der zusammengeführte Zustand mit allen Registern samt
// Zeitstempel und je Gerät die höchste Sequenznummer und HLC (Vektoruhr). Weil er Register statt fertiger Datensätze trägt,
// ist „Snapshot + spätere Zeilen“ wieder ein gewöhnlicher Merge. Kompakt als sortierte Tupel, kanonisch, mit SHA-256.
// Log-Zeilen vor T dürfen weg, wenn jedes bekannte Gerät einen Snapshot ab T bestätigt hat; ein Gerät, das seit 90 Tagen
// nichts geschrieben hat, blockiert die Verdichtung nicht länger.
// Version 2 (r13-s1b): a document row may carry a fourth element, its text versions (text.ts TextTuple); version 1 is still read.

import type { Id } from '../domain/types';
import { canonicalJson, hasOwn, isPlainObject } from './canonical';
import { hlcWall, isDeviceId, unpackHlc } from './hlc';
import { createSyncState, type EntityRecord, type Register, type SyncState } from './merge';
import { DEVICE_LOCAL_SETTINGS, ENTITY_FIELDS, isRecordId, SYNC_ENTITIES, type SyncEntity } from './schema';
import { sha256Hex } from './sha256';
import { decodeTextState, encodeTextState, isSeq, type TextTuple } from './text';
import type { QuarantineEntry } from './types';

/** Snapshot format written (r13-s1b: 2, with text versions); 1 is still read. Held by the schema checksum test. */
export const SNAPSHOT_VERSION = 2;
const SNAPSHOT_VERSIONS_READ: readonly number[] = [1, 2];
/** Konzept §14: Unbekannte Geräte blockieren die Verdichtung nicht länger als 90 Tage. */
export const COMPACTION_WAIT_MS = 90 * 24 * 60 * 60 * 1000;

type RegTuple = [unknown, string, number]; // [Wert, hlc, seq]
type PresenceTuple = [0 | 1, string, number]; // [lebt, hlc, seq]
type RecordTuple = [Id, PresenceTuple | null, Record<string, RegTuple>] | [Id, PresenceTuple | null, Record<string, RegTuple>, TextTuple];

interface SnapshotBody {
  v: number;
  deviceId: string;
  hlc: string;
  clock: [string, number, string][]; // [Gerät, seq, hlc]
  tables: Record<SyncEntity, RecordTuple[]>;
}

export interface ParsedSnapshot {
  deviceId: string;
  hlc: string;
  state: SyncState;
  /**
   * r13-sic2: the file it was read from. Only `<deviceId>.json` is the device's own snapshot (previous own, confirmation, V-3);
   * one under another name is a copy – it flows into the state, nothing more. Absent = written in this run.
   */
  source?: string;
}

const byFirst = <T extends [string, ...unknown[]]>(a: T, b: T) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

function snapshotParts(state: SyncState): Pick<SnapshotBody, 'clock' | 'tables'> {
  const tables = {} as Record<SyncEntity, RecordTuple[]>;
  for (const e of SYNC_ENTITIES) {
    const rows: RecordTuple[] = [];
    for (const [id, rec] of state.tables[e]) {
      const fields: Record<string, RegTuple> = {};
      for (const key of Object.keys(rec.fields).sort()) {
        const r = rec.fields[key];
        fields[key] = [r.value, r.hlc, r.seq];
      }
      const p = rec.presence;
      const presence: PresenceTuple | null = p ? [p.alive ? 1 : 0, p.hlc, p.seq] : null;
      rows.push(rec.text ? [id, presence, fields, encodeTextState(rec.text, rec.fields.markdown?.value)] : [id, presence, fields]);
    }
    tables[e] = rows.sort(byFirst);
  }
  const clock = [...state.clock].map(([d, c]) => [d, c.seq, c.hlc] as [string, number, string]).sort(byFirst);
  return { clock, tables };
}

/** Zustand → Snapshot-Text des Geräts `deviceId` (hlc = Uhr beim Schreiben). */
export function encodeSnapshot(state: SyncState, deviceId: string, hlc: string): string {
  const body: SnapshotBody = { v: SNAPSHOT_VERSION, deviceId, hlc, ...snapshotParts(state) };
  return canonicalJson({ ...body, sha256: sha256Hex(canonicalJson(body)) });
}

/** Gleicher Inhalt (Register und Vektoruhr) = der eigene Snapshot ist aktuell und muss nicht neu geschrieben werden. */
export function sameSnapshotState(a: SyncState, b: SyncState): boolean {
  return canonicalJson(snapshotParts(a)) === canonicalJson(snapshotParts(b));
}

const isStamp = (hlc: unknown, seq: unknown) => unpackHlc(hlc) !== undefined && isSeq(seq);

/** Prüft einen Snapshot vollständig; ein einziger Fehler verwirft ihn ganz (Quarantäne), nie teilweise. Wirft nie. */
export function parseSnapshot(text: string, source: string): { ok: true; snapshot: ParsedSnapshot } | { ok: false; entry: QuarantineEntry } {
  const reject = (message: string, deviceId?: string): { ok: false; entry: QuarantineEntry } => ({
    ok: false,
    entry: { source, line: 0, reason: 'SNAPSHOT', message, raw: text, ...(deviceId ? { deviceId } : {}) },
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return reject('Snapshot ist kein gültiges JSON');
  }
  if (!isPlainObject(parsed)) return reject('Snapshot ist kein Objekt');
  const { v, deviceId, hlc, clock, tables, sha256, ...rest } = parsed;
  if (typeof v !== 'number' || !SNAPSHOT_VERSIONS_READ.includes(v)) {
    return reject(typeof v === 'number' && v > SNAPSHOT_VERSION ? 'Snapshot-Format ist neuer als diese App' : 'Snapshot-Version ungültig');
  }
  if (Object.keys(rest).length) return reject(`Unbekannter Schlüssel „${Object.keys(rest)[0]}“`);
  if (!isDeviceId(deviceId)) return reject('Geräte-ID ungültig');
  const own = unpackHlc(hlc);
  if (!own || own.node !== deviceId) return reject('Zeitstempel ungültig oder fremd', deviceId);
  if (typeof sha256 !== 'string' || !Array.isArray(clock) || !isPlainObject(tables)) return reject('Snapshot unvollständig', deviceId);
  const body = { v, deviceId, hlc, clock, tables };
  // Infinity (aus 1e999) oder sehr tiefe Verschachtelung lässt die Kanonisierung werfen — dann ist der Snapshot unlesbar
  let content: string;
  try {
    content = canonicalJson(body);
  } catch {
    return reject('Snapshot enthält einen nicht darstellbaren Wert', deviceId);
  }
  if (sha256Hex(content) !== sha256) return reject('Prüfsumme passt nicht zum Inhalt', deviceId);

  const state = createSyncState();
  for (const entry of clock) {
    if (!Array.isArray(entry) || entry.length !== 3 || !isDeviceId(entry[0]) || !isStamp(entry[2], entry[1])) return reject('Vektoruhr ungültig', deviceId);
    if (unpackHlc(entry[2])!.node !== entry[0]) return reject('Vektoruhr: Zeitstempel gehört zu einem anderen Gerät', deviceId);
    state.clock.set(entry[0], { seq: entry[1], hlc: entry[2] });
  }
  for (const key of Object.keys(tables)) {
    if (!SYNC_ENTITIES.includes(key as SyncEntity)) return reject(`Unbekannte Art „${key}“`, deviceId);
    const entity = key as SyncEntity;
    const rows = tables[key];
    if (!Array.isArray(rows)) return reject(`Tabelle „${key}“ ist keine Liste`, deviceId);
    const spec = ENTITY_FIELDS[entity];
    for (const row of rows) {
      // a fourth element (text versions) only for documents and from version 2 on
      const withText = Array.isArray(row) && row.length === 4 && entity === 'document' && v >= 2;
      if (!Array.isArray(row) || (row.length !== 3 && !withText) || !isRecordId(entity, row[0]) || !isPlainObject(row[2])) return reject(`Datensatz in „${key}“ ungültig`, deviceId);
      const [id, p, f] = row as [Id, unknown, Record<string, unknown>];
      const rec: EntityRecord = { fields: {} };
      if (p !== null) {
        if (!Array.isArray(p) || p.length !== 3 || (p[0] !== 0 && p[0] !== 1) || !isStamp(p[1], p[2])) return reject(`Existenz von „${id}“ ungültig`, deviceId);
        rec.presence = { alive: p[0] === 1, hlc: p[1] as string, seq: p[2] as number };
      }
      for (const field of Object.keys(f)) {
        if (entity === 'settings' && hasOwn(DEVICE_LOCAL_SETTINGS, field)) return reject(`„${field}“ ist gerätelokal`, deviceId);
        if (!hasOwn(spec, field)) return reject(`Unbekanntes Feld „${field}“`, deviceId);
        const reg = f[field];
        if (!Array.isArray(reg) || reg.length !== 3 || !isStamp(reg[1], reg[2])) return reject(`Register „${field}“ von „${id}“ ungültig`, deviceId);
        const value = reg[0] as unknown;
        if (value === null ? spec[field].required : !spec[field].check(value)) return reject(`Wert „${field}“ von „${id}“ ungültig`, deviceId);
        rec.fields[field] = { value, hlc: reg[1] as string, seq: reg[2] as number } satisfies Register;
      }
      if (withText) {
        const text = decodeTextState(row[3], rec.fields.markdown?.value);
        if (typeof text === 'string') return reject(`${text} („${id}“)`, deviceId);
        rec.text = text;
      }
      if (state.tables[entity].has(id)) return reject(`Datensatz „${id}“ doppelt`, deviceId);
      state.tables[entity].set(id, rec);
    }
  }
  return { ok: true, snapshot: { deviceId, hlc: hlc as string, state } };
}

/**
 * Bis zu welcher eigenen Sequenznummer das eigene Log gekürzt werden darf: Der eigene Snapshot muss sie enthalten, und jedes
 * andere bekannte Gerät muss sie in seinem Snapshot bestätigt haben — außer es war `waitMs` lang nicht aktiv (`lastActive`:
 * Wandzeit seiner höchsten HLC). 0 = nichts kürzen.
 */
export function confirmedSeq(
  ownDeviceId: string,
  snapshots: readonly ParsedSnapshot[],
  lastActive: ReadonlyMap<string, number>,
  nowMs: number,
  waitMs = COMPACTION_WAIT_MS,
): number {
  const ownSnap = snapshots.find((s) => s.deviceId === ownDeviceId);
  return confirmedByOthers(ownDeviceId, ownSnap?.state.clock.get(ownDeviceId)?.seq ?? 0, snapshots, lastActive, nowMs, waitMs);
}

/**
 * r13-su2 (P-SU2-1): up to which own number every other active device confirmed the own lines in its snapshot, at most `top` –
 * with `top` = the highest own number this says how far a new own snapshot would let the log be compacted (occasion (a)).
 */
export function confirmedByOthers(
  ownDeviceId: string,
  top: number,
  snapshots: readonly ParsedSnapshot[],
  lastActive: ReadonlyMap<string, number>,
  nowMs: number,
  waitMs = COMPACTION_WAIT_MS,
): number {
  let upTo = top;
  const devices = new Set<string>([...lastActive.keys(), ...snapshots.map((s) => s.deviceId)]);
  for (const d of devices) {
    if (d === ownDeviceId) continue;
    if (nowMs - (lastActive.get(d) ?? 0) > waitMs) continue;
    const snap = snapshots.find((s) => s.deviceId === d);
    upTo = Math.min(upTo, snap?.state.clock.get(ownDeviceId)?.seq ?? 0);
  }
  return upTo;
}

/** Je Gerät die Wandzeit der höchsten bekannten HLC (Aktivität für confirmedSeq). */
export function lastActiveOf(state: SyncState, snapshots: readonly ParsedSnapshot[]): Map<string, number> {
  const out = new Map<string, number>();
  const see = (device: string, hlc: string) => {
    const wall = hlcWall(hlc) ?? 0;
    if (wall > (out.get(device) ?? -1)) out.set(device, wall);
  };
  for (const [d, c] of state.clock) see(d, c.hlc);
  for (const s of snapshots) see(s.deviceId, s.hlc);
  return out;
}
