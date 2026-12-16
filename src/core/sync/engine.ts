// Ein Abgleich (Plan §8.2, Konzept §14): alle Snapshots und Logs lesen, eigene Outbox anhängen, zusammenführen, prüfen,
// eigenen Snapshot schreiben und das eigene Log bei Bedarf verdichten. Ohne Zustand zwischen zwei Läufen außer Outbox und
// eigener Uhr — jeder Lauf rechnet den Bestand aus dem Ordner neu und ist idempotent. Die Uhr ist ein Parameter.
// Fällt der Ordner aus (Transport wirft) oder passt der Schlüssel nicht (SyncKeyError), wirft runSync: Die lokale Datenbank
// bleibt die Wahrheit, die Outbox bleibt stehen. Ungültiges aus dem Ordner (auch kaputte Zahlen oder Verschachtelung) wirft
// nie, es geht in die Quarantäne. Nur lesend (`readOnly`, Schema-Tor r13-s1): Der Lauf schreibt nichts ins Ziel, rechnet die
// eigenen Ops aber im Speicher mit (data = Ordner + zurückgehaltene Ops) und liefert den Ordner-Stand ohne sie gesondert
// (`folder`) – die Basis des Aufrufers bleibt so beim Ordner, die zurückgehaltenen Änderungen gehen nach dem Update hoch.

// r13-sr2 (V-3, P-SR2-1): the run reads first, then decides by the knowledge of the last run (knowledge.ts) which own lines it
// writes – a removal of a record another device changed unseen is refused, an own removal of such a record is put back – and
// returns the knowledge for the next run. Every format stays at sync schema 6.
// r13-sic2 (P-SIC2-1, P-SIC2-2): copies of the own log („<id> 2.jsonl“, „<id> (1).jsonl“, conflict versions) are united – a line
// with a number free in the own parts is written as it is, one whose number stands there with other content again under a new
// number, one below the own snapshot counts as present when it changes nothing – and the copy is removed afterwards; copies of
// other devices are only read. Only `snapshot/<id>.json` is a device's own snapshot (previous own, confirmation, V-3). With
// `waitFor` a file whose content is not here is skipped and the run waits while another device's lines are missing (waiting.ts):
// then it writes nothing at all. No own snapshot while the state names lines of a device this device has not read (V-3).
// r13-su2 (P-SU2-1, P-SU2-2, sync schema stays 6): a small run writes about 64 KB at most. The own log is kept in sections – the
// current one `<id>.jsonl` (made in the first run, also empty, never removed) and closed ones `<id>.<n>.jsonl`: before the current
// one would grow over SECTION_MAX_BYTES it is written as the next closed section, then cut to the new lines. The own snapshot is
// written only on occasions (snapshotOccasion: first run in the target, compaction could go further, many own lines, confirming
// other devices' lines), never in the grace when leaving. Compaction removes own lines only up to the own snapshot read at the
// start of the run (previousOwn – never the one just written; at the iOS folder only once it is uploaded), whole closed sections
// through removeLog. An own snapshot that does not open stops snapshot and compaction for OWN_SNAPSHOT_BROKEN_MS; records of the
// base that only it held are written again as own lines (they stay here and reach every device).

import type { CipherPort } from './cipher';
import { decodeLine, decodeSnapshot, OPEN_FAILED_PREFIX, sealLine, sealSnapshot } from './cipher';
import { hlcWall, isDeviceId, packHlc, receiveHlc, tickHlc, unpackHlc, zeroHlc } from './hlc';
import { concurrentTextRules, type PeerFile, type TextConflict } from './concurrentTexts';
import { copyDocumentOps } from './copyDocuments';
import { FileStoreError } from './fileStore';
import { type LateRefusal, lateLineRules, nextKnown, pruneRemoved, type ReadLine, type SyncKnowledge, unknownAtLastRun, unknownLineAtLastRun } from './knowledge';
import { createLogLine, encodeLogLine, removeLines, splitLog, toQuarantine, withoutTornTail } from './logCodec';
import { type InvalidEntity, materialize } from './materialize';
import { applyLine, compareQuarantine, createSyncState, joinInto, type LineCandidate, lineChangesState, maxHlcOf, resolveLines, type SyncState } from './merge';
import { checkOp, diffToOps } from './ops';
import type { RecordEntity, SyncData, SyncEntity } from './schema';
import { confirmedByOthers, encodeSnapshot, lastActiveOf, type ParsedSnapshot, sameSnapshotState } from './snapshot';
import {
  conflictVersionOf,
  deviceOfFileName,
  isLogPart,
  isOwnSnapshotName,
  LOG_DIR,
  logFileName,
  sectionName,
  sectionNumber,
  SNAPSHOT_DIR,
  snapshotFileName,
  type SyncTransport,
} from './transport';
import type { LogLine, QuarantineEntry, SyncOp, TornLine } from './types';
import { blockingWaits, type DeviceWait, deviceWaits } from './waiting';

/** Fremde Zeitstempel weiter als 1 h in der Zukunft gelten als falsche Geräteuhr (Quarantäne, beim nächsten Lauf neu bewertet). */
const DEFAULT_MAX_DRIFT_MS = 60 * 60 * 1000;
/** Ab dieser Größe wird das eigene Log verdichtet (Drive-Anhängen ist ein Komplett-Upload, Plan §8.2). */
const DEFAULT_COMPACT_ABOVE_BYTES = 256 * 1024;

const HOUR_MS = 60 * 60 * 1000;
/**
 * r13-su2 (P-SU2-2, V-5): the current section is closed before it would grow over this – a small run then writes at most about
 * 48 KB plus its lines plus the device file, under the 64 KB of AZ-5 (measured: scripts/messung/sync-tempo.mjs).
 */
export const SECTION_MAX_BYTES = 48 * 1024;
/** P-SU2-2: compaction is due when the own parts together are over compactAboveBytes or this many closed sections stand. */
export const SECTIONS_COMPACT_AT = 3;
/** P-SU2-1 (a), (b): the own snapshot for compaction or for many own lines at most this often. */
export const SNAPSHOT_MIN_GAP_MS = 6 * HOUR_MS;
/** P-SU2-1 (b): own lines since the own snapshot that make one (Vorschlag der Leitung, about 200; measured, see the evidence). */
export const SNAPSHOT_OWN_LINES = 200;
/** P-SU2-1 (c): other devices' lines this device read since its own snapshot that make one, as a confirmation. */
export const SNAPSHOT_FOREIGN_LINES = 500;
/** P-SU2-1 (c): with other devices' lines unconfirmed, the own snapshot follows at the latest this long after the last one. */
export const SNAPSHOT_CONFIRM_MS = 24 * HOUR_MS;
/** P-SU2-1: an own snapshot that does not open is written anew only this long after the run first met it (or on the person's choice). */
export const OWN_SNAPSHOT_BROKEN_MS = 24 * HOUR_MS;

/** Why a run wrote its own snapshot (P-SU2-1 occasions (a)–(d); `broken`: an unreadable one replaced after the wait or by choice). */
export type SnapshotOccasion = 'first' | 'compaction' | 'own-lines' | 'confirm' | 'broken';

/** UTF-8 bytes of a text (the sizes of AZ-5 are bytes; a sealed line is ASCII, a plain one may hold umlauts). */
export function utf8Length(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/**
 * r13-su2 (P-SU2-1): does this run write the own snapshot, and why? Never while leaving (the grace) – then the next run in the
 * foreground. (d) the device has no own snapshot in the target yet – its first run there, or a later one when the first could not
 * write it (a file of another device was not here): without snapshot and lines the other devices wait for it (waiting.ts); (a)
 * compaction is due and a new snapshot would let it go further than the last one, at most every SNAPSHOT_MIN_GAP_MS; (b)
 * SNAPSHOT_OWN_LINES own lines since the last one, at most as often; (c) SNAPSHOT_FOREIGN_LINES lines of other devices
 * unconfirmed, or any for SNAPSHOT_CONFIRM_MS.
 */
export function snapshotOccasion(input: {
  leaving: boolean;
  /** No own snapshot is listed in the target (an unreadable one is the caller's case). */
  firstInTarget: boolean;
  /** Ms since the last own snapshot was written; undefined = there is none. */
  sinceLast: number | undefined;
  compactionDue: boolean;
  /** How far a new own snapshot would let compaction go (confirmedByOthers up to the highest own number). */
  couldCompactTo: number;
  /** The own number the last own snapshot holds. */
  lastOwnSeq: number;
  ownLines: number;
  foreignLines: number;
}): SnapshotOccasion | undefined {
  if (input.leaving) return undefined;
  if (input.firstInTarget) return 'first';
  const since = input.sinceLast ?? Number.POSITIVE_INFINITY;
  if (input.compactionDue && input.couldCompactTo > input.lastOwnSeq && since >= SNAPSHOT_MIN_GAP_MS) return 'compaction';
  if (input.ownLines >= SNAPSHOT_OWN_LINES && since >= SNAPSHOT_MIN_GAP_MS) return 'own-lines';
  if (input.foreignLines >= SNAPSHOT_FOREIGN_LINES || (input.foreignLines > 0 && since >= SNAPSHOT_CONFIRM_MS)) return 'confirm';
  return undefined;
}

interface SyncLocalState {
  /** Eigene Uhr (gepackt), zuletzt von runSync oder tickHlc geliefert; fehlt beim ersten Lauf. */
  hlc?: string;
  /** Noch nicht angehängte eigene Ops, in Entstehungsreihenfolge (jede mit der HLC ihrer Aktion). */
  outbox: readonly SyncOp[];
  /** r13-sr2: the caller's last synced state (its sync base) – the values a removal is judged by (knowledge.ts). */
  base?: SyncData;
  /** r13-sr2 (V-3): the knowledge the last run returned; missing (first run, a base from before) = the rules stay off. */
  knowledge?: SyncKnowledge;
}

export interface SyncOptions {
  /** AES-GCM-Port; ohne ihn liest und schreibt der Lauf nur Klartext. */
  cipher?: CipherPort;
  maxDriftMs?: number;
  compactAboveBytes?: number;
  /** Wartezeit auf inaktive Geräte vor dem Verdichten (Konzept §14: 90 Tage). */
  compactWaitMs?: number;
  /** Nichts ins Ziel schreiben (Schema-Tor): weder Log noch Reparatur, Snapshot oder Verdichtung. */
  readOnly?: boolean;
  /**
   * r13-su1 (P-SU1-1): the key of `cipher` was unlocked from this workspace's manifest (its key id is the manifest's). Then a file
   * that does not open is unreadable (broken, cut short, not fully delivered – SyncReadError, next run again), never „Der
   * Schlüssel passt nicht“.
   */
  keyFromManifest?: boolean;
  /** r13-sr2 (P-SR2-5): the device files read before the run – who is idle, and what an idle winner had read. */
  peers?: readonly PeerFile[];
  /**
   * r13-sic2 (P-SIC2-2): a store with late contents (the iOS folder, the folder in the browser) – a file of another device whose
   * content is not here is skipped instead of failing the run, and the run waits while another device's lines are missing
   * (result `waiting`: nothing written). Absent = such a file fails the run as before.
   */
  waitFor?: {
    /** Devices that no longer hold the run (24 h without a new version of their files, or „ohne Gerät … weiter“). */
    free?: readonly string[];
  };
  /** r13-su2 (P-SU2-1): the last run when the app leaves the foreground (the grace) – lines only, never the own snapshot. */
  leaving?: boolean;
  /**
   * r13-su2 (P-SU2-1): the person chose to write an own snapshot that does not open anew (the caller took a backup before) –
   * without waiting OWN_SNAPSHOT_BROKEN_MS.
   */
  rewriteSnapshot?: boolean;
}

/** r13-sic2 (P-SIC2-1): what the run did with copies of the own log and snapshot. */
export interface CopyReport {
  /** Copies of the own log read (renamed copies and conflict versions). */
  files: number;
  /** Lines with a free number written as they are. */
  verbatim: number;
  /** Lines whose number stood in the own log with other content – written again under a new number. */
  again: number;
  /** Copies removed after their lines were written (own log and own snapshot). */
  removed: number;
  /** Copies of other devices read (never removed). */
  foreign: number;
}

interface DeviceSummary {
  deviceId: string;
  seq: number; // höchste gesehene Sequenznummer
  hlc: string; // höchster gesehener Zeitstempel
  /** Fehlende Sequenznummern über dem höchsten Snapshot-Stand dieses Geräts, als [von, bis]. */
  gaps: [number, number][];
}

export interface SyncResult {
  data: SyncData;
  /**
   * Neue eigene Uhr — größer als alles Gesehene; für die nächsten tickHlc speichern. Hat der Aufrufer während des Laufs
   * getickt (neue Outbox-Ops), die größere der beiden behalten (compareHlc), sonst liefe die Uhr zurück.
   */
  hlc: string;
  /**
   * So viele Outbox-Einträge (vom Anfang) sind erledigt: angehängt oder abgewiesen. Die Outbox um genau so viele kürzen —
   * gezählt wird der Stand beim Start; was während des Laufs dazukam, bleibt für den nächsten. Nur lesend: 0.
   */
  consumed: number;
  appended: number;
  /** Ungültige eigene Ops (Quelle 'outbox') — nicht angehängt, Programmfehler im Aufrufer. */
  rejected: QuarantineEntry[];
  quarantine: QuarantineEntry[];
  invalid: InvalidEntity[];
  orphans: { entity: SyncEntity; id: string }[];
  /** r13-s1b: items of a deleted column, now in the recovery column (materialize). */
  recovered: string[];
  torn: TornLine[];
  /** Eigenes Log hatte eine abgerissene letzte Zeile und wurde ohne sie neu geschrieben. */
  repaired: boolean;
  snapshotWritten: boolean;
  /** Durch Verdichtung entfernte eigene Log-Zeilen. */
  compacted: number;
  /** Geräteübersicht und Zustand des Ordners (nur lesend: ohne die zurückgehaltenen eigenen Ops). */
  devices: DeviceSummary[];
  state: SyncState;
  /** Nur lesend: so viele eigene Ops wurden mitgerechnet, aber nicht geschrieben. */
  heldBack: number;
  /** Nur lesend: der Stand im Ordner ohne die zurückgehaltenen eigenen Ops (für die Basis des Aufrufers). */
  folder?: { data: SyncData; invalid: InvalidEntity[] };
  /**
   * r13-su1 (V-4): the devices whose own snapshot or at least one log line this run read from the target (before its own lines) –
   * the first sync waits while a known device is missing here.
   */
  readFrom: string[];
  /** r13-sr2 (V-3): knowledge for the next run – keep it with the base; missing in a read-only run (nothing could be written). */
  knowledge?: SyncKnowledge;
  /** r13-sr2 rule (1): own removals not written – another device changed the record unseen; it stays. */
  refused: LateRefusal[];
  /** r13-sr2 rules (2) and (3): records this run put back. */
  revived: { entity: RecordEntity; id: string }[];
  /** r13-sr2 (P-SR2-5): conflict copies this run wrote into notes (an older note or title). */
  conflicts: TextConflict[];
  /**
   * r13-sic2 (P-SIC2-2): with `waitFor`, the devices the run waits for – it wrote nothing (no line, repair, snapshot, removal);
   * the caller applies nothing and keeps its base. Absent = the run went through.
   */
  waiting?: DeviceWait[];
  /** r13-sic2: with `waitFor`, every other device with a wait or a gap (incomplete: the run went on; free: no longer blocking). */
  waits: DeviceWait[];
  /** r13-sic2: paths whose content was not here (skipped with `waitFor`). */
  waitingFiles: string[];
  /** r13-sic2 (P-SIC2-1): copies of the own log and snapshot. */
  copies: CopyReport;
  /** r13-sic2: the highest own number in the target before this run's lines (also lines of another installation with this id). */
  ownSeqBefore: number;
  /** r13-sic2 (V-6): the highest own number after the run – the device file's `seq`. */
  ownSeq: number;
  /** r13-su2 (P-SU2-1): why the own snapshot was written (absent = not written). */
  snapshotOccasion?: SnapshotOccasion;
  /**
   * r13-su2 (P-SU2-1): the own snapshot in the target does not open – the run appended lines, but wrote no snapshot and compacted
   * nothing (`since` = first met; written anew OWN_SNAPSHOT_BROKEN_MS later or on the person's choice). Absent = readable or none.
   */
  ownSnapshotBroken?: { since: number };
  /** r13-su2 (P-SU2-2): the own log after the run – closed sections and the bytes of all own parts. */
  sections: { closed: number; bytes: number };
}

type SyncKeyErrorCode = 'missing-key' | 'wrong-key' | 'plaintext-folder';

const KEY_ERROR_MESSAGES: Record<SyncKeyErrorCode, string> = {
  'missing-key': 'Der Sync-Ordner ist verschlüsselt — auf diesem Gerät fehlt der Schlüssel',
  'wrong-key': 'Der Schlüssel passt nicht zu diesem Sync-Ordner',
  'plaintext-folder': 'Der Sync-Ordner enthält unverschlüsselte Dateien dieses Geräts — bitte einen leeren Ordner wählen',
};

/**
 * Schlüssel und Ordner passen nicht zusammen — es wurde nichts geschrieben. 'missing-key'/'wrong-key': Der Ordner ist
 * verschlüsselt, dieses Gerät hat keinen oder einen anderen Schlüssel. 'plaintext-folder': Dieses Gerät hat einen Schlüssel,
 * aber seine eigenen Dateien sind Klartext, oder außer Klartext ist nichts lesbar (Format v2 schreibt in einem verschlüsselten
 * Arbeitsbereich nie Klartext – das ist eine fremde oder alte Ablage).
 */
export class SyncKeyError extends Error {
  constructor(readonly code: SyncKeyErrorCode) {
    super(KEY_ERROR_MESSAGES[code]);
    this.name = 'SyncKeyError';
  }
}

/** The text of a file of the target that does not open although the key fits the manifest (r13-su1, P-SU1-1). */
export const UNREADABLE_FILE_TEXT = 'Datei nicht lesbar (beschädigt oder noch nicht ganz übertragen) – der nächste Abgleich versucht es erneut';

/**
 * r13-su1 (P-SU1-1): nothing of the other devices opened although the key fits the manifest – the files are broken, cut short or
 * not fully delivered. Nothing was written; the next run tries again. `files` = how many files did not open.
 */
export class SyncReadError extends Error {
  constructor(readonly files: number) {
    super(`${files} ${files === 1 ? 'Datei' : 'Dateien'} im Sync-Ordner nicht lesbar – beschädigt oder noch nicht ganz übertragen. Der nächste Abgleich versucht es erneut.`);
    this.name = 'SyncReadError';
  }
}

const sortNames = (names: readonly string[]) => [...names].sort();

const isWaitingError = (e: unknown) => e instanceof FileStoreError && e.kind === 'waiting';

/** The device a path of log/ or snapshot/ belongs to by its name (waiting.ts). */
const deviceOfPath = (path: string) => deviceOfFileName(path.slice(path.indexOf('/') + 1));

/** r13-sic2: the op a line carries – a line of an own copy written again under a new number keeps its stamp and content. */
function opOfLine(line: LogLine): SyncOp {
  const op: SyncOp = { hlc: line.hlc, deviceId: line.deviceId, entity: line.entity, id: line.id, kind: line.kind };
  if (line.fields !== undefined) op.fields = line.fields;
  if (line.base !== undefined) op.base = line.base;
  if (line.author !== undefined) op.author = line.author;
  return op;
}

function gapsOf(seqs: readonly number[], base: number): [number, number][] {
  const sorted = [...new Set(seqs)].filter((s) => s > base).sort((a, b) => a - b);
  const gaps: [number, number][] = [];
  let expected = base + 1;
  for (const s of sorted) {
    if (s > expected) gaps.push([expected, s - 1]);
    expected = s + 1;
  }
  return gaps;
}

export async function runSync(
  transport: SyncTransport,
  local: SyncLocalState,
  deviceId: string,
  clock: () => number,
  options: SyncOptions = {},
): Promise<SyncResult> {
  if (!isDeviceId(deviceId)) throw new Error('Geräte-ID ungültig');
  const { cipher } = options;
  const readOnly = !!options.readOnly;
  const tolerant = options.waitFor !== undefined;
  const maxDrift = options.maxDriftMs ?? DEFAULT_MAX_DRIFT_MS;
  const now = clock();
  // Stand beim Start: Ops, die der Aufrufer während der awaits anhängt, gehören dem nächsten Lauf — sonst zählten sie als
  // erledigt, ohne angehängt zu sein, und gingen beim Kürzen um `consumed` verloren
  const outbox = [...local.outbox];
  const ownLog = logFileName(deviceId);
  const ownSnapshotName = snapshotFileName(deviceId);
  const quarantine: QuarantineEntry[] = [];
  const torn: TornLine[] = [];
  /** r13-sic2: paths of other devices whose content was not here (skipped with waitFor). */
  const waitingFiles: string[] = [];
  /** r13-sic2: the length of what this run read per path – the version for the 24-hour rule where the store gives none. */
  const readSizes = new Map<string, number>();

  // 1. Snapshots aller Geräte (r13-sic2: with waitFor a placeholder of another device is skipped; the own one fails the run)
  const snapshotNames = sortNames(await transport.listSnapshots());
  const snapshots: ParsedSnapshot[] = [];
  /** r13-su2 (P-SU2-1): the own snapshot is there, but does not open (cut short, too big, in the quarantine) or is empty. */
  let ownSnapshotUnreadable = false;
  for (const name of snapshotNames) {
    let text: string | undefined;
    try {
      text = await transport.readSnapshot(name);
    } catch (e) {
      if (tolerant && isWaitingError(e) && name !== ownSnapshotName) {
        waitingFiles.push(`${SNAPSHOT_DIR}/${name}`);
        continue;
      }
      throw e;
    }
    if (text !== undefined && !text.trim() && name === ownSnapshotName) ownSnapshotUnreadable = true;
    if (text === undefined || !text.trim()) continue;
    readSizes.set(`${SNAPSHOT_DIR}/${name}`, text.length);
    const r = await decodeSnapshot(text, name, cipher);
    if (!r.ok && name === ownSnapshotName) ownSnapshotUnreadable = true;
    if (!r.ok) quarantine.push(r.entry);
    else if ((unpackHlc(r.snapshot.hlc)?.wall ?? 0) > now + maxDrift && r.snapshot.deviceId !== deviceId) {
      quarantine.push({ source: name, line: 0, reason: 'FUTURE', message: 'Snapshot liegt in der Zukunft — Uhr des Geräts prüfen', raw: text, deviceId: r.snapshot.deviceId });
    } else snapshots.push({ ...r.snapshot, source: name });
  }
  // r13-sic2 (P-SIC2-1): only `<id>.json` is a device's own snapshot; one under another name is a copy – it flows into the state,
  // but never counts as the previous own one, as a confirmation (confirmedSeq) or for the knowledge (V-3)
  const ownSnapshots = snapshots.filter((s) => s.source === undefined || isOwnSnapshotName(s.source, s.deviceId));
  const ownSnapshotCopies = snapshots.filter((s) => s.deviceId === deviceId && s.source !== undefined && !isOwnSnapshotName(s.source, deviceId)).map((s) => s.source!);

  // 2. Alle Logs (auch Konfliktkopien); eine abgerissene letzte Zeile im eigenen Log wird nach der Schlüsselprüfung entfernt
  const logNames = sortNames(await transport.listLogs());
  let candidates: LineCandidate[] = [];
  const unreadable: ReadLine[] = [];
  /** r13-sic2: files holding anything but complete lines of this device – never removed as an own copy. */
  const keepFiles = new Set<string>();
  /**
   * r13-su2 (P-SU2-2): the own log's parts read – the current section `<id>.jsonl` and the closed ones `<id>.<n>.jsonl` – with
   * their size, their own numbers and whether anything else stands in them (a torn line, a quarantined or foreign line: never removed).
   */
  const ownParts = new Map<string, { bytes: number; seqs: number[]; troubled: boolean }>();
  let ownText = '';
  let repaired = false;
  let maxOwnSeq = 0;
  for (const name of logNames) {
    let text: string;
    try {
      text = await transport.readLog(name);
    } catch (e) {
      if (tolerant && isWaitingError(e) && !isLogPart(name, deviceId)) {
        waitingFiles.push(`${LOG_DIR}/${name}`);
        continue;
      }
      throw e;
    }
    readSizes.set(`${LOG_DIR}/${name}`, text.length);
    const part = isLogPart(name, deviceId) ? { bytes: 0, seqs: [] as number[], troubled: false } : undefined;
    const { segments, torn: tail } = splitLog(text);
    if (tail) {
      torn.push({ source: name, line: tail.line, raw: tail.raw });
      if (name === ownLog) {
        text = withoutTornTail(text);
        repaired = true;
      } else keepFiles.add(name);
      if (part && name !== ownLog) part.troubled = true;
    }
    if (part) {
      part.bytes = utf8Length(text);
      ownParts.set(name, part);
    }
    if (name === ownLog) ownText = text;
    for (const seg of segments) {
      const r = await decodeLine(seg.raw, cipher);
      if (r.ok) {
        candidates.push({ line: r.line, source: name, lineNo: seg.line, primary: isLogPart(name, r.line.deviceId) });
        if (r.line.deviceId === deviceId) {
          maxOwnSeq = Math.max(maxOwnSeq, r.line.seq);
          part?.seqs.push(r.line.seq);
        } else {
          keepFiles.add(name);
          if (part) part.troubled = true;
        }
      } else {
        quarantine.push(toQuarantine(r, name, seg));
        keepFiles.add(name);
        if (part) part.troubled = true;
        if (r.deviceId === deviceId && r.seq !== undefined) maxOwnSeq = Math.max(maxOwnSeq, r.seq);
        // r13-sr2 (V-3): a line of another device that does not open or is invalid counts as read, not applied
        else if (r.deviceId !== undefined && r.seq !== undefined && !r.foreignWorkspace) unreadable.push({ deviceId: r.deviceId, seq: r.seq, applied: false });
      }
    }
  }
  for (const s of snapshots) maxOwnSeq = Math.max(maxOwnSeq, s.state.clock.get(deviceId)?.seq ?? 0);
  const ownSeqBefore = maxOwnSeq;

  // Schlüssel passt nicht zum Ordner: Nichts ist lesbar, aber Verschlüsseltes da. Dann NICHTS schreiben (sonst landete ein
  // leerer Klartext-Snapshot oder ein falsch verschlüsseltes Log im Ordner) und werfen — der lokale Bestand bleibt unberührt.
  // Umschläge eines anderen Arbeitsbereichs zählen nicht: Sie sagen nichts über den eigenen Schlüssel (etwa die Zeilen eines
  // Geräts, das zugleich einen Arbeitsbereich anlegte); dass nie in einen fremden Arbeitsbereich geschrieben wird, sichert die
  // Bindung an das Manifest (syncStore.bindWorkspace).
  const keyIssue = quarantine.find((q) => q.reason === 'ENCRYPTED' || (q.reason === 'DECRYPT' && !q.foreignWorkspace));
  const readable = candidates.some((c) => c.line.deviceId !== deviceId) || snapshots.some((s) => s.deviceId !== deviceId);
  // r13-su1 (P-SU1-1): with a key from the manifest a file that does not open is unreadable, not a sign of a wrong key
  const unopened = options.keyFromManifest && cipher ? quarantine.filter((q) => q.reason === 'DECRYPT' && !q.foreignWorkspace && q.message.startsWith(OPEN_FAILED_PREFIX)) : [];
  for (const q of unopened) q.message = UNREADABLE_FILE_TEXT;
  if (keyIssue && !readable) {
    if (unopened.length > 0 && keyIssue.reason === 'DECRYPT') throw new SyncReadError(new Set(unopened.map((q) => q.source)).size);
    throw new SyncKeyError(keyIssue.reason === 'ENCRYPTED' ? 'missing-key' : 'wrong-key');
  }
  // Mit Schlüssel in einem (noch) unverschlüsselten Ordner: Eigene Klartext-Dateien wären hier unlesbar — der Lauf überschriebe
  // den eigenen Snapshot (womöglich die einzige Kopie verdichteter Zeilen) mit einem fast leeren Stand, und der Aufrufer
  // löschte lokal alles. Ebenso, wenn außer Klartext nichts lesbar ist. Nichts schreiben.
  if (cipher) {
    const plain = quarantine.filter((q) => q.reason === 'PLAINTEXT');
    // r13-su2: every part of the own log (closed sections too)
    const ownPlain = plain.some((q) => isLogPart(q.source, deviceId) || q.source === ownSnapshotName);
    if (ownPlain || (plain.length > 0 && candidates.length === 0 && snapshots.length === 0)) throw new SyncKeyError('plaintext-folder');
  }
  // r13-sic2 (P-SIC2-1): copies of the own log. A line whose number stands in an own part with the same content is a duplicate;
  // with other content it is written again under a new number (its stamp kept); below the own snapshot it counts as present
  // when it changes nothing (judged on the state below); with a free number it is written as it is. Never every version into the
  // quarantine. The parts are read first: „<id> 2.jsonl“ sorts before „<id>.jsonl“.
  const ownPrevious = ownSnapshots.find((s) => s.deviceId === deviceId);
  const ownSnapshotSeq = ownPrevious?.state.clock.get(deviceId)?.seq ?? 0;
  const partSha = new Map<number, string>();
  for (const c of candidates) if (c.line.deviceId === deviceId && c.primary && !partSha.has(c.line.seq)) partSha.set(c.line.seq, c.line.sha256);
  const ownCopies = new Set<string>();
  const verbatim: LogLine[] = [];
  const again: LogLine[] = [];
  const belowSnapshot: LogLine[] = [];
  const kept: LineCandidate[] = [];
  for (const c of candidates) {
    if (c.line.deviceId !== deviceId || c.primary) {
      kept.push(c);
      continue;
    }
    ownCopies.add(c.source);
    const sha = partSha.get(c.line.seq);
    if (sha === c.line.sha256) continue;
    if (sha !== undefined) again.push(c.line);
    else if (c.line.seq <= ownSnapshotSeq) belowSnapshot.push(c.line);
    else {
      partSha.set(c.line.seq, c.line.sha256);
      verbatim.push(c.line);
      kept.push(c);
    }
  }
  candidates = kept;
  const foreignCopies = new Set(candidates.filter((c) => c.line.deviceId !== deviceId && !c.primary).map((c) => c.source)).size;

  const folderCandidates = readOnly ? [...candidates] : candidates;
  const readFrom = [...new Set([...snapshots.map((s) => s.deviceId), ...candidates.map((c) => c.line.deviceId)])].sort();

  // 3. Zusammenführen, was gelesen wurde: Snapshots (Register-Maximum) + alle Zeilen nach Duplikat-, Konflikt- und Uhrprüfung.
  // Die eigenen neuen Zeilen haben neue Nummern und das eigene Gerät: Sie kommen danach dazu, ohne das Ergebnis zu ändern
  // (r13-sr2: die Regeln entscheiden vorher, welche geschrieben werden).
  const resolved = resolveLines(candidates, now + maxDrift, deviceId);
  const acceptedKey = (l: LogLine) => `${l.deviceId}#${l.seq}`;
  const acceptedKeys = new Set(resolved.accepted.map(acceptedKey));
  for (const q of resolved.quarantine) quarantine.push(q); // r13-su1: no spread – a foreign log may hold thousands of lines
  const state = createSyncState();
  for (const s of snapshots) joinInto(state, s.state);
  for (const line of resolved.accepted) applyLine(state, line);
  for (const line of belowSnapshot) if (lineChangesState(state, line)) again.push(line);

  // r13-sr2 (V-3): knowledge after this run – every line of another device read in a log (also SEQ_CONFLICT or unreadable), never
  // a FUTURE one, and the own entries of the devices' own snapshots (r13-sic2: never a copy's). Judged before anything is written.
  const future = new Set(resolved.quarantine.filter((q) => q.reason === 'FUTURE').map((q) => `${q.deviceId}#${q.seq}`));
  const read: ReadLine[] = [...unreadable];
  for (const c of folderCandidates) {
    const key = acceptedKey(c.line);
    if (c.line.deviceId !== deviceId && !future.has(key)) read.push({ deviceId: c.line.deviceId, seq: c.line.seq, applied: acceptedKeys.has(key) });
  }
  const next = nextKnown(local.knowledge, deviceId, ownSnapshots, read);

  // r13-sic2 (P-SIC2-2): does another device's file still have to arrive? Then the run writes nothing at all.
  const waitsOf = (): DeviceWait[] => {
    const highest = new Map<string, number>();
    const see = (d: string | undefined, s: number | undefined) => {
      if (d !== undefined && s !== undefined) highest.set(d, Math.max(highest.get(d) ?? 0, s));
    };
    for (const [d, c] of state.clock) see(d, c.seq);
    for (const c of candidates) see(c.line.deviceId, c.line.seq);
    for (const q of quarantine) see(q.deviceId, q.seq);
    // lines in the quarantine are no gap: FUTURE ones (not counted as read by V-3) are passed over here
    const futureOf = new Map<string, Set<number>>();
    for (const q of resolved.quarantine) {
      if (q.reason !== 'FUTURE' || q.deviceId === undefined || q.seq === undefined) continue;
      const set = futureOf.get(q.deviceId) ?? new Set<number>();
      set.add(q.seq);
      futureOf.set(q.deviceId, set);
    }
    const present = new Map<string, number>();
    for (const d of new Set([...Object.keys(next.known), ...futureOf.keys()])) {
      let n = next.known[d] ?? 0;
      while (futureOf.get(d)?.has(n + 1)) n++;
      present.set(d, n);
    }
    // r13-st1 (R13-ST1-B1, class b): what this run's state holds per device – the snapshots read (their clock), then the lines
    // read now without a gap above (quarantined ones are no gap, as above)
    const held = new Map<string, number>();
    for (const s of snapshots) for (const [d, c] of s.state.clock) held.set(d, Math.max(held.get(d) ?? 0, c.seq));
    const seqsRead = new Map<string, Set<number>>();
    const readNow = (d: string | undefined, s: number | undefined) => {
      if (d === undefined || s === undefined) return;
      const set = seqsRead.get(d) ?? new Set<number>();
      set.add(s);
      seqsRead.set(d, set);
    };
    for (const c of candidates) readNow(c.line.deviceId, c.line.seq);
    for (const q of quarantine) readNow(q.deviceId, q.seq);
    for (const [d, set] of seqsRead) {
      let n = held.get(d) ?? 0;
      while (set.has(n + 1)) n++;
      held.set(d, n);
    }
    const peers = options.peers ?? [];
    const versions = new Map((transport.inventory?.() ?? []).filter((e) => e.version).map((e) => [e.path, e.version] as const));
    return deviceWaits({
      deviceId,
      devices: [...peers.map((p) => p.deviceId), ...Object.keys(local.knowledge?.known ?? {})],
      targets: new Map(peers.filter((p) => typeof p.seq === 'number').map((p) => [p.deviceId, p.seq!] as const)),
      highest,
      present,
      held,
      logs: logNames,
      snapshots: snapshotNames,
      waiting: waitingFiles,
      snapshotRead: new Set(ownSnapshots.map((s) => s.deviceId)),
      lineRead: new Set([...candidates.map((c) => c.line.deviceId), ...quarantine.flatMap((q) => (q.deviceId !== undefined && q.seq !== undefined ? [q.deviceId] : []))]),
      version: (path) => versions.get(path) ?? (readSizes.has(path) ? `${readSizes.get(path)}` : 'wartet'),
      free: new Set(options.waitFor?.free ?? []),
    });
  };
  const waits = tolerant ? waitsOf() : [];
  const copyReport = (removed: number): CopyReport => ({ files: ownCopies.size, verbatim: verbatim.length, again: again.length, removed, foreign: foreignCopies });
  const blocking = blockingWaits(waits);
  if (blocking.length) {
    const m = materialize(state);
    quarantine.sort(compareQuarantine);
    return {
      data: m.data,
      hlc: clockAfter(state, local.hlc, deviceId, now),
      consumed: 0,
      appended: 0,
      rejected: [],
      quarantine,
      invalid: m.invalid,
      orphans: m.orphans,
      recovered: m.recovered,
      torn,
      repaired: false,
      snapshotWritten: false,
      compacted: 0,
      devices: summarize(state, resolved.accepted, snapshots, () => false),
      state,
      heldBack: 0,
      readFrom,
      refused: [],
      revived: [],
      conflicts: [],
      waiting: blocking,
      waits,
      waitingFiles,
      copies: copyReport(0),
      ownSeqBefore,
      ownSeq: ownSeqBefore,
      sections: sectionsOf(ownParts, ownLog),
    };
  }
  // r13-su2 (P-SU2-1): an own snapshot that does not open – since when (kept in the knowledge), and whether it is written anew now
  const brokenSince = ownSnapshotUnreadable ? (local.knowledge?.brokenSince ?? now) : undefined;
  const brokenReplace = brokenSince !== undefined && (!!options.rewriteSnapshot || now - brokenSince >= OWN_SNAPSHOT_BROKEN_MS);

  // 4. Outbox anhängen — jede Op wird vorher genauso geprüft wie eine fremde Zeile; dann die Regeln späte Zeilen (r13-sr2)
  const rejected: QuarantineEntry[] = [];
  const checked: SyncOp[] = [];
  outbox.forEach((op, i) => {
    const error = op.deviceId !== deviceId ? { reason: 'DEVICE' as const, message: 'Op stammt von einem anderen Gerät' } : checkOp(op);
    if (error) {
      rejected.push({ source: 'outbox', line: i + 1, reason: error.reason, message: error.message, raw: JSON.stringify(op) });
      return;
    }
    checked.push(op);
  });
  const ownClock = unpackHlc(local.hlc);
  const freshStamp = ownClock && ownClock.node === deviceId ? local.hlc! : packHlc(tickHlc(zeroHlc(deviceId), now));
  // r13-sr2 (P-SR2-3): a conflict copy over the size limit becomes a document of its own – before any own text op
  const copies = copyDocumentOps(state, deviceId, freshStamp).filter((op) => !checkOp(op));
  const rules = lateLineRules({
    deviceId,
    state,
    outbox: checked,
    base: local.base,
    previous: local.knowledge,
    ownLines: resolved.accepted.filter((l) => l.deviceId === deviceId),
    fresh: freshStamp,
  });
  // r13-su2 (P-SU2-1): with the own snapshot unreadable, records of the base that nothing in the target holds any more (compacted
  // own lines only it carried; R13-SU2-B7: or only as field changes) are written again – with the smallest stamp, so every real change wins; they stay here and reach
  // every device, the snapshot is not replaced before OWN_SNAPSHOT_BROKEN_MS
  const restored = ownSnapshotUnreadable && local.base && !readOnly ? lostRecordOps(state, local.base, deviceId) : [];
  // r13-sic2: lines of own copies written again come first – the own history before this run's changes
  const fresh: LogLine[] = [...again.map(opOfLine), ...copies, ...restored, ...rules.outbox].map((op, i) => createLogLine(op, maxOwnSeq + i + 1));
  for (const line of fresh) applyLine(state, line);
  // r13-sr2 (P-SR2-5): concurrent notes and titles – the device whose own version wins writes the others into the note, stamped
  // above everything seen (concurrentTexts.ts); judged on the state with the run's own lines
  const parsedOwn = unpackHlc(local.hlc);
  const ownNow = parsedOwn && parsedOwn.node === deviceId ? parsedOwn : zeroHlc(deviceId);
  const seenNow = maxHlcOf(state);
  const texts = concurrentTextRules({
    deviceId,
    state,
    lines: [...resolved.accepted, ...fresh],
    snapshots: ownSnapshots,
    base: local.base,
    ...(local.knowledge ? { isUnknown: unknownAtLastRun(local.knowledge, deviceId), isUnknownLine: unknownLineAtLastRun(local.knowledge, deviceId) } : {}),
    stamp: packHlc(seenNow ? receiveHlc(ownNow, unpackHlc(seenNow)!, now) : tickHlc(ownNow, now)),
    now,
    ...(options.peers ? { peers: options.peers } : {}),
    // r13-st1 (R13-ST1-B1): own versions owed since the last run; this run's own lines are numbered above maxOwnSeq
    ...(local.knowledge?.owed ? { owed: local.knowledge.owed } : {}),
    ownSeqBefore: maxOwnSeq,
  });
  for (const op of texts.ops) {
    if (checkOp(op)) continue;
    const line = createLogLine(op, maxOwnSeq + fresh.length + 1);
    applyLine(state, line);
    fresh.push(line);
  }
  // 5a. r13-su2 (P-SU2-1, P-SU2-2): compaction is due when the own parts are big together or many closed sections stand. It removes
  // own lines only up to the own snapshot read at the start (previousOwn) and confirmed by every active device – never up to one
  // written in this run; at the iOS folder only once that snapshot is uploaded; never while the own snapshot does not open.
  const others = ownSnapshots.filter((s) => s.deviceId !== deviceId);
  const lastActive = lastActiveOf(state, ownSnapshots);
  const closedNames = [...ownParts.keys()].filter((n) => n !== ownLog);
  let ownBytes = 0;
  for (const p of ownParts.values()) ownBytes += p.bytes;
  const compactionDue = !readOnly && (ownBytes > (options.compactAboveBytes ?? DEFAULT_COMPACT_ABOVE_BYTES) || closedNames.length >= SECTIONS_COMPACT_AT);
  const upTo =
    compactionDue && ownPrevious && !ownSnapshotUnreadable && uploadedAt(transport, `${SNAPSHOT_DIR}/${ownSnapshotName}`)
      ? confirmedByOthers(deviceId, ownSnapshotSeq, others, lastActive, now, options.compactWaitMs)
      : 0;
  // nur angewandte Zeilen — Quarantäne (Konflikt, Zukunft) bleibt als Beleg stehen
  const drop = new Set(
    upTo > 0
      ? candidates.filter((c) => c.source === ownLog && c.line.deviceId === deviceId && c.line.seq <= upTo && acceptedKeys.has(acceptedKey(c.line))).map((c) => c.lineNo)
      : [],
  );
  let compacted = 0;
  if (fresh.length && readOnly) {
    // nur im Speicher: mitgerechnet für den angewandten Stand, nicht geschrieben (Zeilennummern zählen nur fürs Verdichten)
    fresh.forEach((line) => candidates.push({ line, source: ownLog, lineNo: 0 }));
  } else if (!readOnly) {
    // r13-sic2: lines of own copies with a free number go into the own log as they are, before the new ones
    const toWrite = [...verbatim, ...fresh];
    const sealed = cipher ? await Promise.all(toWrite.map((l) => sealLine(l, cipher))) : toWrite.map(encodeLogLine);
    const encoded = sealed.join('');
    const kept = drop.size ? removeLines(ownText, drop) : ownText;
    compacted += drop.size;
    // P-SU2-2: a section is closed before it would grow over SECTION_MAX_BYTES – the current one with the first new lines that fit,
    // then full sections of the rest (a first run with many lines); the current section keeps what is left
    const closedTexts: string[] = [];
    let current = kept;
    let currentBytes = utf8Length(kept);
    for (const s of sealed) {
      const b = utf8Length(s);
      if (currentBytes > 0 && currentBytes + b > SECTION_MAX_BYTES) {
        closedTexts.push(current);
        current = '';
        currentBytes = 0;
      }
      current += s;
      currentBytes += b;
    }
    if (closedTexts.length) {
      // the closed sections are written first (whole, as new files), then the current one is cut to what is left
      let n = Math.max(0, ...logNames.map((name) => sectionNumber(name, deviceId) ?? 0));
      const troubled = ownParts.get(ownLog)?.troubled ?? false;
      for (const [i, text] of closedTexts.entries()) {
        const closed = sectionName(deviceId, ++n);
        await transport.writeLog(closed, text);
        ownParts.set(closed, { bytes: utf8Length(text), seqs: [], troubled: i === 0 && troubled });
      }
      await transport.writeLog(ownLog, current);
    } else if (drop.size || repaired) {
      // compacted or repaired (a torn last line): the current section whole
      await transport.writeLog(ownLog, current);
    } else if (encoded) {
      await transport.appendLog(ownLog, encoded);
    } else if (!ownParts.has(ownLog)) {
      // P-SU2-2: the current section stands from the first run on, also empty
      await transport.writeLog(ownLog, '');
    }
    ownText = current;
    ownParts.set(ownLog, { bytes: currentBytes, seqs: [], troubled: false });
    // line numbers only count for compaction, which is decided above
    for (const line of toWrite) candidates.push({ line, source: ownLog, lineNo: 0, primary: true });
  }
  for (const line of fresh) {
    resolved.accepted.push(line);
    acceptedKeys.add(acceptedKey(line));
  }
  // r13-sic2 (P-SIC2-1): an own copy goes only after its lines stand in the own log (a file with anything else stays).
  // R13-SIC2-B3: removing one conflict version resolves every version of its file – one goes only when each version of that file
  // listed in this run could go too (an own copy or empty, read, holding nothing kept).
  const canGoLog = (name: string) => !keepFiles.has(name) && !waitingFiles.includes(`${LOG_DIR}/${name}`) && (ownCopies.has(name) || readSizes.get(`${LOG_DIR}/${name}`) === 0);
  const heldLogFiles = heldVersionFiles(logNames, canGoLog);
  let removed = 0;
  if (!readOnly && transport.removeLog) {
    for (const name of [...ownCopies].sort()) {
      if (!canGoLog(name) || heldLogFiles.has(conflictVersionOf(name) ?? '')) continue;
      await transport.removeLog(name);
      removed++;
    }
  }
  const { data, invalid, orphans, recovered } = materialize(state);
  // nur lesend: der Ordner ohne die zurückgehaltenen Ops — für Basis, Geräteübersicht und eigene Sequenznummer
  let folderState = state;
  let folder: SyncResult['folder'];
  if (readOnly) {
    folderState = createSyncState();
    for (const s of snapshots) joinInto(folderState, s.state);
    for (const line of resolveLines(folderCandidates, now + maxDrift, deviceId).accepted) applyLine(folderState, line);
    const m = materialize(folderState);
    folder = { data: m.data, invalid: m.invalid };
  }

  // 5. Eigene Uhr: größer als alles Gesehene
  const nextHlc = clockAfter(state, local.hlc, deviceId, now);

  // 6. Eigener Snapshot, wenn sich der Zustand gegenüber dem letzten eigenen geändert hat. r13-sic2 (P-SIC2-2): not while the state
  // names lines of another device this device has not read (V-3 known – e.g. a third device's snapshot names them) or a listed
  // file of another device was not read: the snapshot would confirm lines the device never read. r13-su2 (P-SU2-1): only on an
  // occasion (snapshotOccasion), never in the grace when leaving; an unreadable own one only after the wait or by choice.
  const previousOwn = ownPrevious;
  const unreadOther = waitingFiles.some((p) => deviceOfPath(p) !== deviceId);
  const aheadOfKnown = [...state.clock].some(([d, c]) => d !== deviceId && c.seq > (next.known[d] ?? 0));
  const ownSeqNow = readOnly ? ownSeqBefore : maxOwnSeq + fresh.length;
  let foreignLines = 0;
  for (const [d, c] of state.clock) if (d !== deviceId) foreignLines += Math.max(0, c.seq - (previousOwn?.state.clock.get(d)?.seq ?? 0));
  const lastWall = previousOwn ? (hlcWall(previousOwn.hlc) ?? 0) : undefined;
  const occasion: SnapshotOccasion | undefined = ownSnapshotUnreadable
    ? brokenReplace && !options.leaving
      ? 'broken'
      : undefined
    : snapshotOccasion({
        leaving: !!options.leaving,
        firstInTarget: !snapshotNames.includes(ownSnapshotName),
        sinceLast: lastWall === undefined ? undefined : now - lastWall,
        compactionDue,
        couldCompactTo: compactionDue ? confirmedByOthers(deviceId, ownSeqNow, others, lastActive, now, options.compactWaitMs) : 0,
        lastOwnSeq: ownSnapshotSeq,
        ownLines: ownSeqNow - ownSnapshotSeq,
        foreignLines,
      });
  let snapshotWritten = false;
  if (!readOnly && occasion && !unreadOther && !aheadOfKnown && (!previousOwn || !sameSnapshotState(previousOwn.state, state))) {
    const text = encodeSnapshot(state, deviceId, nextHlc);
    await transport.writeSnapshot(ownSnapshotName, cipher ? await sealSnapshot(text, deviceId, cipher) : text);
    snapshotWritten = true;
  }
  // r13-sic2: copies of the own snapshot go after the next own snapshot (R13-SIC2-B3: a conflict version only with all its sisters –
  // one that waits, does not open or is not this device's keeps them all)
  if (snapshotWritten && transport.removeSnapshot) {
    const heldSnapshotFiles = heldVersionFiles(snapshotNames, (name) => ownSnapshotCopies.includes(name));
    for (const name of ownSnapshotCopies) {
      if (heldSnapshotFiles.has(conflictVersionOf(name) ?? '')) continue;
      await transport.removeSnapshot(name);
      removed++;
    }
  }

  // 7. Verdichten: eigene, von allen aktiven Geräten bestätigte Zeilen entfernen (der eigene Snapshot trägt sie weiter). r13-su2
  // (P-SU2-2): the current section was compacted with its write above; here go the closed sections whose lines are all at most
  // `upTo` (applied, nothing else in them), at the version read. r13-sic2: a confirmation counts only from a device's own snapshot.
  if (!readOnly && upTo > 0 && transport.removeLog) {
    for (const name of closedNames) {
      const part = ownParts.get(name)!;
      if (part.troubled || !part.seqs.every((s) => s <= upTo && acceptedKeys.has(`${deviceId}#${s}`))) continue;
      await transport.removeLog(name);
      ownParts.delete(name);
      compacted += part.seqs.length;
    }
  }

  // 8. Geräteübersicht mit Lücken (über dem höchsten Snapshot-Stand je Gerät)
  const devices = summarize(folderState, resolved.accepted, snapshots, (line) => readOnly && line.deviceId === deviceId && line.seq > maxOwnSeq);

  // 9. r13-sr2 (V-3): knowledge for the next run (`next`, judged above). A read-only run writes nothing, so it keeps nothing new
  // either: the rules of the next run judge what it read.
  let knowledge: SyncKnowledge | undefined;
  // r13-su2 (P-SU2-1): an unreadable own snapshot not written anew in this run stays noted with the time it was first met
  const stillBroken = brokenSince !== undefined && !snapshotWritten;
  if (!readOnly) {
    const removedRecords = pruneRemoved(rules.removed, state, ownSnapshots, next.known, deviceId, now);
    knowledge = { ...next, ...(removedRecords ? { removed: removedRecords } : {}), ...(stillBroken ? { brokenSince } : {}), ...(texts.owed.length ? { owed: texts.owed } : {}) };
  }

  quarantine.sort(compareQuarantine);
  torn.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : a.line - b.line));
  return {
    data,
    hlc: nextHlc,
    consumed: readOnly ? 0 : outbox.length,
    appended: readOnly ? 0 : fresh.length,
    rejected,
    quarantine,
    invalid,
    orphans,
    recovered,
    torn,
    repaired,
    snapshotWritten,
    compacted,
    devices,
    state: folderState,
    heldBack: readOnly ? fresh.length : 0,
    ...(folder ? { folder } : {}),
    readFrom,
    ...(knowledge ? { knowledge } : {}),
    refused: rules.refused,
    // r13-st1: an own removal brought back by a version it never saw (concurrentTexts.ts) counts like rule 2
    revived: [...rules.revived, ...texts.revived],
    conflicts: texts.conflicts,
    waits,
    waitingFiles,
    copies: copyReport(removed),
    ownSeqBefore,
    ownSeq: readOnly ? ownSeqBefore : maxOwnSeq + fresh.length,
    ...(snapshotWritten && occasion ? { snapshotOccasion: occasion } : {}),
    ...(stillBroken ? { ownSnapshotBroken: { since: brokenSince } } : {}),
    sections: sectionsOf(ownParts, ownLog),
  };
}

/** r13-su2: closed sections and bytes of all own parts. */
function sectionsOf(parts: ReadonlyMap<string, { bytes: number }>, ownLog: string): SyncResult['sections'] {
  let bytes = 0;
  for (const p of parts.values()) bytes += p.bytes;
  return { closed: [...parts.keys()].filter((n) => n !== ownLog).length, bytes };
}

/**
 * r13-su2 (P-SU2-1): may compaction trust the own snapshot `path`? Only once the store reports it uploaded – where it gives an
 * upload state at all (the iOS folder); without one („unbekannt“ or none: HTTP, the folder in the browser) it counts as there.
 */
function uploadedAt(transport: SyncTransport, path: string): boolean {
  const upload = transport.inventory?.().find((e) => e.path === path)?.upload;
  return upload !== 'uploading' && upload !== 'error';
}

/**
 * r13-su2 (P-SU2-1): the records of `base` that nothing read holds any more (no presence, no field: compacted own lines only the
 * unreadable own snapshot carried) as puts with the smallest stamp of this device – any real change of another device wins.
 */
function lostRecordOps(state: SyncState, base: SyncData, deviceId: string): SyncOp[] {
  const m = materialize(state);
  const low = packHlc({ wall: 0, counter: 1, node: deviceId });
  // R13-SU2-B7: a record the target holds only as field changes (its put was compacted into the unreadable snapshot – e.g. a column
  // renamed after the compaction: an orphan) or without a required field counts as lost as well. Its whole put with the smallest
  // stamp gives it a presence and the missing fields; every register a real change wrote wins over it. A record removed (dead
  // presence) stays removed; one invalid for another reason would not change by it (and would be written again in every run).
  const key = (entity: SyncEntity, id: string) => `${entity}\u0000${id}`;
  const lost = new Set([...m.orphans.map((o) => key(o.entity, o.id)), ...m.invalid.filter((i) => i.code === 'INCOMPLETE').map((i) => key(i.entity, i.id))]);
  return diffToOps(m.data, base, low, deviceId).filter(
    (op) => op.kind === 'put' && op.entity !== 'settings' && (!state.tables[op.entity].has(op.id) || lost.has(key(op.entity, op.id))) && !checkOp(op),
  );
}

/**
 * R13-SIC2-B3: the files (`conflictVersionOf`) of which at least one conflict version listed in this run may not go – resolving
 * any version of such a file would drop that one too.
 */
function heldVersionFiles(names: readonly string[], canGo: (name: string) => boolean): Set<string> {
  const held = new Set<string>();
  for (const name of names) {
    const file = conflictVersionOf(name);
    if (file && !canGo(name)) held.add(file);
  }
  return held;
}

/** Eigene Uhr nach dem Lauf: größer als alles Gesehene. */
function clockAfter(state: SyncState, localHlc: string | undefined, deviceId: string, now: number): string {
  const parsedLocal = unpackHlc(localHlc);
  const mine = parsedLocal && parsedLocal.node === deviceId ? parsedLocal : zeroHlc(deviceId);
  const seen = maxHlcOf(state);
  return packHlc(seen ? receiveHlc(mine, unpackHlc(seen)!, now) : tickHlc(mine, now));
}

/** Geräteübersicht mit Lücken über dem höchsten Snapshot-Stand je Gerät; `held` = zurückgehaltene eigene Zeilen (nur lesend). */
function summarize(state: SyncState, accepted: readonly LogLine[], snapshots: readonly ParsedSnapshot[], held: (line: LogLine) => boolean): DeviceSummary[] {
  const seqsByDevice = new Map<string, number[]>();
  for (const line of accepted) {
    if (held(line)) continue;
    const list = seqsByDevice.get(line.deviceId);
    if (list) list.push(line.seq);
    else seqsByDevice.set(line.deviceId, [line.seq]);
  }
  return [...state.clock]
    .map(([id, c]) => {
      const base = Math.max(0, ...snapshots.map((s) => s.state.clock.get(id)?.seq ?? 0));
      return { deviceId: id, seq: c.seq, hlc: c.hlc, gaps: gapsOf(seqsByDevice.get(id) ?? [], base) };
    })
    .sort((a, b) => (a.deviceId < b.deviceId ? -1 : 1));
}
