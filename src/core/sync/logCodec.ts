// Log-Zeilen-Format `log/<geräte-id>.jsonl` (Plan §8.2, Konzept §14): append-only, eine Op je Zeile als kanonisches JSON,
// abgeschlossen mit „\n“. Jede Zeile trägt Sequenznummer und SHA-256 über ihren kanonischen Inhalt (alles außer sha256).
// Der Parser wendet nichts an: Er trennt gültige Zeilen von der Quarantäne (mit Grund) und meldet eine abgerissene letzte
// Zeile gesondert — nie wird eine Zeile still verworfen.

import { canonicalJson, hasOwn, isPlainObject } from './canonical';
import { isDeviceId } from './hlc';
import { checkOp } from './ops';
import { sha256Hex } from './sha256';
import { LOG_VERSION, type LogLine, type QuarantineEntry, type QuarantineReason, type SyncOp, type TornLine } from './types';

/** Keys of a log line (r13-s1b: `base` and `author` of a text op – an older app quarantines such a line, the schema gate covers it). */
export const LOG_LINE_KEYS: readonly string[] = ['v', 'seq', 'hlc', 'deviceId', 'entity', 'id', 'kind', 'fields', 'base', 'author', 'sha256'];
const LINE_KEYS = new Set(LOG_LINE_KEYS);
const SHA_RE = /^[0-9a-f]{64}$/;

/** Der gehashte Inhalt einer Zeile (ohne sha256) als kanonisches JSON. */
function contentOf(line: Omit<LogLine, 'sha256'>): string {
  const { v, seq, hlc, deviceId, entity, id, kind, fields, base, author } = line;
  return canonicalJson({ v, seq, hlc, deviceId, entity, id, kind, fields, base, author });
}

/** Op + Sequenznummer → Zeile mit Prüfsumme. */
export function createLogLine(op: SyncOp, seq: number): LogLine {
  const line: Omit<LogLine, 'sha256'> = { v: LOG_VERSION, seq, hlc: op.hlc, deviceId: op.deviceId, entity: op.entity, id: op.id, kind: op.kind };
  if (op.fields !== undefined) line.fields = op.fields;
  if (op.base !== undefined) line.base = op.base;
  if (op.author !== undefined) line.author = op.author;
  return { ...line, sha256: sha256Hex(contentOf(line)) };
}

/** Zeile → Text inklusive abschließendem „\n“ (nur so gilt sie als vollständig geschrieben). */
export function encodeLogLine(line: LogLine): string {
  return `${canonicalJson(line)}\n`;
}

interface LogSegment {
  line: number; // 1-basiert, physische Zeile
  raw: string;
}

/** Text → vollständige Zeilen (Leerzeilen übersprungen, „\r“ am Ende entfernt) und eine abgerissene letzte Zeile. */
export function splitLog(text: string): { segments: LogSegment[]; torn?: LogSegment } {
  const parts = text.split('\n');
  const tail = parts.pop() ?? '';
  const segments: LogSegment[] = [];
  parts.forEach((part, i) => {
    const raw = part.endsWith('\r') ? part.slice(0, -1) : part;
    if (raw.trim()) segments.push({ line: i + 1, raw });
  });
  return tail.trim() ? { segments, torn: { line: parts.length + 1, raw: tail } } : { segments };
}

/** Text ohne die abgerissene letzte Zeile (Reparatur des eigenen Logs). */
export function withoutTornTail(text: string): string {
  return text.slice(0, text.lastIndexOf('\n') + 1);
}

/** Text ohne die angegebenen physischen Zeilen (Verdichtung). */
export function removeLines(text: string, lineNumbers: ReadonlySet<number>): string {
  if (lineNumbers.size === 0) return text;
  const parts = text.split('\n');
  const tail = parts.pop() ?? '';
  const kept = parts.filter((_, i) => !lineNumbers.has(i + 1));
  return kept.map((p) => `${p}\n`).join('') + tail;
}

export type ParsedLine =
  | { ok: true; line: LogLine }
  | { ok: false; reason: QuarantineReason; message: string; deviceId?: string; seq?: number; foreignWorkspace?: true };

/**
 * Gerät und Sequenznummer einer verworfenen Zeile — nur wenn sie formal taugen: Der Abgleich zählt sie in die eigene höchste
 * Sequenznummer, und ein Wert wie 1e999 oder 1e300 aus einer kaputten Zeile darf die Zählung nicht unbrauchbar machen.
 */
export function whoOf(obj: Record<string, unknown> | undefined): { deviceId?: string; seq?: number } {
  const deviceId = obj?.deviceId;
  const seq = obj?.seq;
  return {
    deviceId: isDeviceId(deviceId) ? deviceId : undefined,
    seq: typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 1 ? seq : undefined,
  };
}

const bad = (reason: QuarantineReason, message: string, obj?: Record<string, unknown>): ParsedLine => ({ ok: false, reason, message, ...whoOf(obj) });

/** Eine Klartext-Zeile prüfen: JSON → Form → Prüfsumme → Op-Regeln (checkOp). Wirft nie — Ungültiges geht in die Quarantäne. */
export function parseLogLine(raw: string): ParsedLine {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return bad('JSON', 'Zeile ist kein gültiges JSON');
  }
  if (!isPlainObject(parsed)) return bad('SHAPE', 'Zeile ist kein Objekt');
  const obj = parsed;
  if (obj.v !== LOG_VERSION) {
    return typeof obj.v === 'number' && obj.v > LOG_VERSION
      ? bad('VERSION', `Log-Format ${obj.v} ist neuer als diese App — bitte aktualisieren`, obj)
      : bad('SHAPE', 'Log-Version fehlt oder ist ungültig', obj);
  }
  for (const key of Object.keys(obj)) if (!LINE_KEYS.has(key)) return bad('SHAPE', `Unbekannter Schlüssel „${key}“`, obj);
  if (typeof obj.seq !== 'number' || !Number.isSafeInteger(obj.seq) || obj.seq < 1) return bad('SHAPE', 'Sequenznummer fehlt oder ist ungültig', obj);
  if (typeof obj.sha256 !== 'string' || !SHA_RE.test(obj.sha256)) return bad('SHAPE', 'Prüfsumme fehlt', obj);
  const line = obj as unknown as LogLine;
  // JSON.parse macht aus 1e999 Infinity, und sehr tiefe Verschachtelung sprengt die rekursive Kanonisierung — beides ist
  // eine kaputte oder fremde Zeile, kein Grund, den ganzen Abgleich abzubrechen.
  let content: string;
  try {
    content = contentOf(line);
  } catch {
    return bad('SHAPE', 'Zeile enthält einen nicht darstellbaren Wert', obj);
  }
  if (sha256Hex(content) !== obj.sha256) return bad('HASH', 'Prüfsumme passt nicht zum Inhalt', obj);
  const error = checkOp(obj);
  if (error) return bad(error.reason, error.message, obj);
  const clean: LogLine = { v: LOG_VERSION, seq: line.seq, hlc: line.hlc, deviceId: line.deviceId, entity: line.entity, id: line.id, kind: line.kind, sha256: line.sha256 };
  if (hasOwn(obj, 'fields')) clean.fields = line.fields;
  if (hasOwn(obj, 'base')) clean.base = line.base;
  if (hasOwn(obj, 'author')) clean.author = line.author;
  return { ok: true, line: clean };
}

interface ParsedLog {
  lines: { line: LogLine; lineNo: number }[];
  quarantine: QuarantineEntry[];
  torn?: TornLine;
}

/**
 * Ganzes Klartext-Log einer Datei (`source` = Dateiname für die Quarantäne-Anzeige).
 * Test oracle / reserve, not on the app path: the engine splits and parses line by line (splitLog, parseLogLine).
 */
export function parseLog(text: string, source: string): ParsedLog {
  const { segments, torn } = splitLog(text);
  const out: ParsedLog = { lines: [], quarantine: [] };
  for (const seg of segments) {
    const r = parseLogLine(seg.raw);
    if (r.ok) out.lines.push({ line: r.line, lineNo: seg.line });
    else out.quarantine.push(toQuarantine(r, source, seg));
  }
  if (torn) out.torn = { source, line: torn.line, raw: torn.raw };
  return out;
}

export function toQuarantine(r: Extract<ParsedLine, { ok: false }>, source: string, seg: LogSegment): QuarantineEntry {
  const entry: QuarantineEntry = { source, line: seg.line, reason: r.reason, message: r.message, raw: seg.raw };
  if (r.deviceId !== undefined) entry.deviceId = r.deviceId;
  if (r.seq !== undefined) entry.seq = r.seq;
  if (r.foreignWorkspace) entry.foreignWorkspace = true;
  return entry;
}
