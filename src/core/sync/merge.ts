// Zusammenführen (Konzept §14 „Merge“): Last-Writer-Wins je Feld nach HLC, Gleichstand nach Sequenznummer (die Geräte-ID
// steckt schon in der HLC). Existenz ist ein eigenes Register aus put (lebt) und del (Grabstein): Ein Grabstein schlägt jedes
// ältere Anlegen und jede Feldänderung — nur ein jüngeres put (Undo der Löschung) holt den Datensatz zurück. So taucht nichts
// wieder auf, und das Ergebnis ist ein Verband (Maximum je Register): unabhängig von Reihenfolge, Duplikaten und Aufteilung
// auf Logs und Snapshots.
// r13-s1b: the text of a document also keeps its concurrent versions (text.ts) – a lattice as well, so a text changed on two
// devices at once shows the same text with a conflict copy everywhere, whatever the order.

import type { Id } from '../domain/types';
import { canonicalJson } from './canonical';
import { compareHlc, hlcWall } from './hlc';
import { ENTITY_FIELDS, SYNC_ENTITIES, type SyncEntity } from './schema';
import { addTextBarrier, addTextVersion, cloneTextState, emptyTextState, joinTextState, textIdentity, type TextState } from './text';
import type { LogLine, QuarantineEntry } from './types';

interface Stamp {
  hlc: string;
  seq: number;
}

/** Feldwert mit dem Zeitstempel der Op, die ihn geschrieben hat; null = entfernt. */
export interface Register extends Stamp {
  value: unknown;
}

interface Presence extends Stamp {
  alive: boolean;
}

export interface EntityRecord {
  presence?: Presence; // fehlt: nur Feldänderungen gesehen, das Anlegen (noch) nicht
  fields: Record<string, Register>;
  /** Documents only (r13-s1b): the text versions (text.ts); missing until a text op was seen. */
  text?: TextState;
}

/** Je Gerät die höchste gesehene Sequenznummer und HLC („Vektoruhr“ des Snapshots). */
interface DeviceClock {
  seq: number;
  hlc: string;
}

export interface SyncState {
  tables: Record<SyncEntity, Map<Id, EntityRecord>>;
  clock: Map<string, DeviceClock>;
}

export function createSyncState(): SyncState {
  const tables = {} as Record<SyncEntity, Map<Id, EntityRecord>>;
  for (const e of SYNC_ENTITIES) tables[e] = new Map();
  return { tables, clock: new Map() };
}

function cloneSyncState(state: SyncState): SyncState {
  const out = createSyncState();
  for (const e of SYNC_ENTITIES) {
    for (const [id, rec] of state.tables[e]) {
      const fields: Record<string, Register> = {};
      for (const [k, r] of Object.entries(rec.fields)) fields[k] = { ...r };
      const copy: EntityRecord = rec.presence ? { presence: { ...rec.presence }, fields } : { fields };
      if (rec.text) copy.text = cloneTextState(rec.text);
      out.tables[e].set(id, copy);
    }
  }
  for (const [d, c] of state.clock) out.clock.set(d, { ...c });
  return out;
}

function compareStamp(a: Stamp, b: Stamp): number {
  return compareHlc(a.hlc, b.hlc) || a.seq - b.seq;
}

/** Register-Maximum. Gleicher Stempel heißt dieselbe Op; bei Abweichung (beschädigte Daten) entscheidet der Wert, damit auch dann jede Reihenfolge dasselbe ergibt. */
function newerRegister(a: Register, b: Register | undefined): boolean {
  if (!b) return true;
  const c = compareStamp(a, b);
  if (c !== 0) return c > 0;
  return canonicalJson(a.value) > canonicalJson(b.value);
}

/** Existenz-Maximum; bei gleichem Stempel gewinnt der Grabstein. */
function newerPresence(a: Presence, b: Presence | undefined): boolean {
  if (!b) return true;
  const c = compareStamp(a, b);
  return c !== 0 ? c > 0 : !a.alive && b.alive;
}

function bumpClock(state: SyncState, deviceId: string, seq: number, hlc: string): void {
  const c = state.clock.get(deviceId);
  if (!c) state.clock.set(deviceId, { seq, hlc });
  else {
    if (seq > c.seq) c.seq = seq;
    if (compareHlc(hlc, c.hlc) > 0) c.hlc = hlc;
  }
}

function recordOf(state: SyncState, entity: SyncEntity, id: Id): EntityRecord {
  const table = state.tables[entity];
  let rec = table.get(id);
  if (!rec) {
    rec = { fields: {} };
    table.set(id, rec);
  }
  return rec;
}

/** Eine (bereits geprüfte) Zeile in den Zustand einrechnen — verändert `state`. */
export function applyLine(state: SyncState, line: LogLine): void {
  const rec = recordOf(state, line.entity, line.id);
  const stamp: Stamp = { hlc: line.hlc, seq: line.seq };
  if (line.kind === 'put' || line.kind === 'del') {
    const presence: Presence = { ...stamp, alive: line.kind === 'put' };
    if (newerPresence(presence, rec.presence)) rec.presence = presence;
  }
  if (line.kind === 'put' || line.kind === 'patch') {
    const fields = line.fields ?? {};
    // put schreibt den ganzen Datensatz: nicht genannte Felder werden zu null (entfernt)
    const keys = line.kind === 'put' ? Object.keys(ENTITY_FIELDS[line.entity]) : Object.keys(fields);
    for (const key of keys) {
      const reg: Register = { ...stamp, value: fields[key] ?? null };
      if (newerRegister(reg, rec.fields[key])) rec.fields[key] = reg;
    }
    // r13-s1b: a text op of a document is also a text version – with base a head, without base (older device) a barrier
    if (line.entity === 'document' && typeof fields.markdown === 'string') {
      const text = (rec.text ??= emptyTextState());
      if (line.base !== undefined) addTextVersion(text, { ...stamp, value: fields.markdown, base: line.base, author: line.author ?? '' });
      else addTextBarrier(text, stamp);
    }
  }
  bumpClock(state, line.deviceId, line.seq, line.hlc);
}

/** Einen zweiten Zustand (z. B. Snapshot) hineinrechnen — Register-Maximum, verändert `target`. */
export function joinInto(target: SyncState, other: SyncState): void {
  for (const e of SYNC_ENTITIES) {
    for (const [id, rec] of other.tables[e]) {
      const mine = recordOf(target, e, id);
      if (rec.presence && newerPresence(rec.presence, mine.presence)) mine.presence = { ...rec.presence };
      for (const [k, r] of Object.entries(rec.fields)) if (newerRegister(r, mine.fields[k])) mine.fields[k] = { ...r };
      if (rec.text) joinTextState((mine.text ??= emptyTextState()), rec.text);
    }
  }
  for (const [d, c] of other.clock) bumpClock(target, d, c.seq, c.hlc);
}

/**
 * Rein: `base` (optional) + Zeilen → neuer Zustand; `base` bleibt unverändert.
 * Test oracle / reserve, not on the app path: the engine resolves lines with resolveLines and applies them with applyLine.
 */
export function mergeLines(base: SyncState | undefined, lines: readonly LogLine[]): SyncState {
  const state = base ? cloneSyncState(base) : createSyncState();
  for (const line of lines) applyLine(state, line);
  return state;
}

/**
 * r13-sic2 (P-SIC2-1): would applying `line` change its record in `state`? False = everything it says is there already (equal or
 * newer registers) – a line of an own copy below the own snapshot then counts as present.
 */
export function lineChangesState(state: SyncState, line: LogLine): boolean {
  const rec = state.tables[line.entity].get(line.id);
  if (!rec) return true;
  const probe = createSyncState();
  const fields: Record<string, Register> = {};
  for (const [k, r] of Object.entries(rec.fields)) fields[k] = { ...r };
  const copy: EntityRecord = rec.presence ? { presence: { ...rec.presence }, fields } : { fields };
  if (rec.text) copy.text = cloneTextState(rec.text);
  probe.tables[line.entity].set(line.id, copy);
  const before = canonicalJson(copy);
  applyLine(probe, line);
  return canonicalJson(probe.tables[line.entity].get(line.id)) !== before;
}

/** Identity of a document's text in `state` (text.ts textIdentity): what an op written from this text names as `base`. */
export function textIdentityOf(state: SyncState, documentId: Id): string[] | undefined {
  const rec = state.tables.document.get(documentId);
  return rec ? textIdentity(rec.text, rec.fields.markdown?.hlc) : undefined;
}

/** Höchste HLC im Zustand (für receiveHlc nach dem Abgleich). */
export function maxHlcOf(state: SyncState): string | undefined {
  let max: string | undefined;
  for (const c of state.clock.values()) if (max === undefined || compareHlc(c.hlc, max) > 0) max = c.hlc;
  return max;
}

export interface LineCandidate {
  line: LogLine;
  source: string;
  lineNo: number;
  /** r13-sic2: read from a part of its device's own log (`<id>.jsonl`, `<id>.<n>.jsonl`), not from a copy. */
  primary?: boolean;
}

/**
 * Vor dem Merge über ALLE gelesenen Zeilen: Duplikate (Konfliktkopien, doppeltes Anhängen) fallen zusammen; schreibt ein
 * Gerät dieselbe Sequenznummer mit verschiedenem Inhalt, gehen alle Fassungen in die Quarantäne (welche stimmt, ist nicht
 * entscheidbar). Zeitstempel weiter als `latestWallMs` in der Zukunft (falsche Geräteuhr) ebenfalls — beim nächsten Abgleich
 * werden sie neu bewertet; ausgenommen das eigene Gerät (`ownDeviceId`): Seine Zeilen sind lokal längst angewandt, eine
 * zurückgestellte Uhr darf sie nicht aus dem Bestand nehmen. Ergebnis und Quarantäne hängen nicht von der Lesereihenfolge ab.
 * r13-sic2 (P-SIC2-1, „nie alle Fassungen in die Quarantäne“): agree the device's own log parts on one version (`primary`), that
 * one counts and only the differing versions of copies go to the quarantine – on every device alike (the names are the same
 * everywhere); the device itself writes such a version again under a new number and removes its copy (engine.ts).
 */
export function resolveLines(
  candidates: readonly LineCandidate[],
  latestWallMs: number,
  ownDeviceId?: string,
): { accepted: LogLine[]; quarantine: QuarantineEntry[] } {
  const groups = new Map<string, LineCandidate[]>();
  for (const c of candidates) {
    const key = `${c.line.deviceId}#${c.line.seq}`;
    const list = groups.get(key);
    if (list) list.push(c);
    else groups.set(key, [c]);
  }
  const accepted: LogLine[] = [];
  const quarantine: QuarantineEntry[] = [];
  const entry = (c: LineCandidate, reason: QuarantineEntry['reason'], message: string): QuarantineEntry => ({
    source: c.source,
    line: c.lineNo,
    reason,
    message,
    raw: canonicalJson(c.line),
    deviceId: c.line.deviceId,
    seq: c.line.seq,
  });
  for (const list of groups.values()) {
    let first = list[0];
    if (new Set(list.map((c) => c.line.sha256)).size > 1) {
      const primary = new Set(list.filter((c) => c.primary).map((c) => c.line.sha256));
      if (primary.size !== 1) {
        for (const c of list) quarantine.push(entry(c, 'SEQ_CONFLICT', `Gerät ${c.line.deviceId} hat Zeile ${c.line.seq} verschieden geschrieben`));
        continue;
      }
      const [sha] = primary;
      first = list.find((c) => c.primary && c.line.sha256 === sha)!;
      for (const c of list) {
        if (c.line.sha256 !== sha) quarantine.push(entry(c, 'SEQ_CONFLICT', `Gerät ${c.line.deviceId} hat Zeile ${c.line.seq} in einer Kopie anders geschrieben – es gilt die Fassung im eigenen Log`));
      }
    }
    const wall = hlcWall(first.line.hlc) ?? 0;
    if (wall > latestWallMs && first.line.deviceId !== ownDeviceId) {
      quarantine.push(entry(first, 'FUTURE', 'Zeitstempel liegt in der Zukunft — Uhr des Geräts prüfen'));
      continue;
    }
    accepted.push(first.line);
  }
  accepted.sort((a, b) => (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : a.seq - b.seq));
  quarantine.sort(compareQuarantine);
  return { accepted, quarantine };
}

export function compareQuarantine(a: QuarantineEntry, b: QuarantineEntry): number {
  return a.source < b.source ? -1 : a.source > b.source ? 1 : a.line - b.line;
}
