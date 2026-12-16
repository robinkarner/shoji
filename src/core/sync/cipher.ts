// Verschlüsselung (Plan §8.2, Konzept §14 „Datenschutz“): AES-GCM je Log-Zeile und je Snapshot, Schlüssel nur beim Nutzer.
// Der Kern kennt nur den Port (Umsetzung: createCipher in aesGcm.ts über den Primitiv-Port der Plattform). Umschlag v2
// (r13-s1): `{ v: 2, ws, kid, deviceId, seq?, enc }` – Arbeitsbereich, Schlüssel-Id, Gerät und Sequenznummer im Klartext (für
// Reparatur, Verdichtung, Duplikate), als AAD an das Chiffrat gebunden: `bsync2-log:<ws>:<kid>:<gerät>:<seq>` bzw.
// `bsync2-snapshot:<ws>:<kid>:<gerät>`. Ein Umschlag aus einem anderen Arbeitsbereich, mit anderer Schlüssel-Id oder
// umgehängter Sequenznummer öffnet sich nicht (Quarantäne DECRYPT). Umschläge v1 werden nicht gelesen (es gab keine
// Umsetzung). In einem verschlüsselten Ordner ist jede Klartext-Zeile verdächtig (sie wäre ohne Schlüssel einschleusbar) und
// geht in die Quarantäne; eigene Klartext-Dateien stoppen den Abgleich (SyncKeyError 'plaintext-folder').

import { canonicalJson, isPlainObject } from './canonical';
import { isDeviceId } from './hlc';
import { type ParsedLine, parseLogLine, whoOf } from './logCodec';
import { parseSnapshot, type ParsedSnapshot } from './snapshot';
import type { LogLine, QuarantineEntry } from './types';

export interface CipherPort {
  /** Arbeitsbereich und Schlüssel-Id, an die jeder Umschlag gebunden ist. */
  readonly workspaceId: string;
  readonly keyId: string;
  /** AES-GCM über `plain` (UTF-8) mit `aad` als zusätzlich authentifizierten Daten; Ergebnis als Text (base64 von IV ‖ Chiffrat ‖ Tag). */
  seal(plain: string, aad: string): Promise<string>;
  /** Gegenstück; wirft bei falschem Schlüssel, falscher AAD oder verändertem Chiffrat. */
  open(sealed: string, aad: string): Promise<string>;
}

export const ENVELOPE_VERSION = 2;
/** Start of the quarantine message when an envelope does not open (the engine renames it when the key fits the manifest, r13-su1). */
export const OPEN_FAILED_PREFIX = 'Entschlüsseln gescheitert';
/** AAD prefixes – stored names, held by tests/unit/storedNames.test.ts (S-E4). */
export const AAD_PREFIX = { log: 'bsync2-log', snapshot: 'bsync2-snapshot', wrap: 'bsync2-wrap', asset: 'bsync2-asset' } as const;

function lineAad(c: CipherPort, deviceId: string, seq: number): string {
  return `${AAD_PREFIX.log}:${c.workspaceId}:${c.keyId}:${deviceId}:${seq}`;
}

function snapshotAad(c: CipherPort, deviceId: string): string {
  return `${AAD_PREFIX.snapshot}:${c.workspaceId}:${c.keyId}:${deviceId}`;
}

interface Envelope {
  v: unknown;
  ws?: unknown;
  kid?: unknown;
  deviceId?: unknown;
  seq?: unknown;
  enc: string;
}

/** Umschlag erkennen (ohne zu öffnen); `undefined` = Klartext oder kein JSON. */
export function envelopeOf(raw: string): Envelope | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isPlainObject(parsed) || typeof parsed.enc !== 'string') return undefined;
  return parsed as unknown as Envelope;
}

/** Why an envelope does not belong to this cipher (before trying to open it); `undefined` = it does. */
function envelopeMismatch(env: Envelope, c: CipherPort): { reason: 'VERSION' | 'DECRYPT'; message: string; foreignWorkspace?: true } | undefined {
  if (env.v !== ENVELOPE_VERSION) {
    return typeof env.v === 'number' && env.v > ENVELOPE_VERSION
      ? { reason: 'VERSION', message: `Umschlag-Format ${env.v} ist neuer als diese App — bitte aktualisieren` }
      : { reason: 'DECRYPT', message: 'Umschlag ist ungültig' };
  }
  if (env.ws !== c.workspaceId) return { reason: 'DECRYPT', message: 'Umschlag stammt aus einem anderen Arbeitsbereich', foreignWorkspace: true };
  if (env.kid !== c.keyId) return { reason: 'DECRYPT', message: 'Umschlag ist mit einem anderen Schlüssel verschlüsselt' };
  return undefined;
}

export async function sealLine(line: LogLine, cipher: CipherPort): Promise<string> {
  const enc = await cipher.seal(canonicalJson(line), lineAad(cipher, line.deviceId, line.seq));
  return `${canonicalJson({ v: ENVELOPE_VERSION, ws: cipher.workspaceId, kid: cipher.keyId, deviceId: line.deviceId, seq: line.seq, enc })}\n`;
}

/**
 * Eine Zeile aus einem Ordner lesen: mit `cipher` nur Umschläge (öffnen, dann wie Klartext prüfen, Umschlag = Inhalt),
 * ohne `cipher` nur Klartext. Das jeweils andere ist ein Quarantäne-Grund.
 */
export async function decodeLine(raw: string, cipher: CipherPort | undefined): Promise<ParsedLine> {
  const env = envelopeOf(raw);
  if (!env) {
    const plain = parseLogLine(raw);
    if (!cipher) return plain;
    // Gerät und Sequenznummer trotzdem melden: Der Abgleich zählt eigene Klartext-Zeilen (sonst vergäbe er ihre Nummern
    // doppelt) und erkennt daran einen unverschlüsselten eigenen Bestand (SyncKeyError 'plaintext-folder').
    const who = plain.ok ? { deviceId: plain.line.deviceId, seq: plain.line.seq } : { deviceId: plain.deviceId, seq: plain.seq };
    return { ok: false, reason: 'PLAINTEXT', message: 'Klartext-Zeile in einem verschlüsselten Ordner', ...who };
  }
  const who = whoOf(env as unknown as Record<string, unknown>);
  if (!cipher) return { ok: false, reason: 'ENCRYPTED', message: 'Verschlüsselte Zeile — Schlüssel fehlt auf diesem Gerät', ...who };
  const mismatch = envelopeMismatch(env, cipher);
  if (mismatch) return { ok: false, ...mismatch, ...who };
  if (who.deviceId === undefined || who.seq === undefined) return { ok: false, reason: 'DECRYPT', message: 'Umschlag ist ungültig', ...who };
  let plain: string;
  try {
    plain = await cipher.open(env.enc, lineAad(cipher, who.deviceId, who.seq));
  } catch {
    return { ok: false, reason: 'DECRYPT', message: 'Entschlüsseln gescheitert (falscher Schlüssel oder veränderte Zeile)', ...who };
  }
  const inner = parseLogLine(plain);
  if (inner.ok && (inner.line.deviceId !== env.deviceId || inner.line.seq !== env.seq)) {
    return { ok: false, reason: 'DECRYPT', message: 'Umschlag passt nicht zum Inhalt', ...who };
  }
  // ungültiger Inhalt: Gerät und Nummer des Umschlags sind über die AAD beglaubigt und gelten, wo der Inhalt keine liefert
  if (!inner.ok) return { ...inner, deviceId: inner.deviceId ?? who.deviceId, seq: inner.seq ?? who.seq };
  return inner;
}

export async function sealSnapshot(text: string, deviceId: string, cipher: CipherPort): Promise<string> {
  const enc = await cipher.seal(text, snapshotAad(cipher, deviceId));
  return canonicalJson({ v: ENVELOPE_VERSION, ws: cipher.workspaceId, kid: cipher.keyId, deviceId, enc });
}

/**
 * Snapshot lesen — mit `cipher` nur als Umschlag, ohne nur im Klartext; sonst Quarantäne. R13-SU2-B2: with `cipher`, only a
 * complete plaintext snapshot is PLAINTEXT (a sign of an unencrypted folder); a file that does not open at all – cut short, only
 * partly read – is an unreadable snapshot (SNAPSHOT), as without a key.
 */
export async function decodeSnapshot(
  text: string,
  source: string,
  cipher: CipherPort | undefined,
): Promise<{ ok: true; snapshot: ParsedSnapshot } | { ok: false; entry: QuarantineEntry }> {
  const env = envelopeOf(text);
  const reject = (reason: QuarantineEntry['reason'], message: string) => ({ ok: false as const, entry: { source, line: 0, reason, message, raw: text } });
  if (!env) {
    const plain = parseSnapshot(text, source);
    if (!cipher || !plain.ok) return plain;
    return reject('PLAINTEXT', 'Klartext-Snapshot in einem verschlüsselten Ordner');
  }
  if (!cipher) return reject('ENCRYPTED', 'Verschlüsselter Snapshot — Schlüssel fehlt auf diesem Gerät');
  const mismatch = envelopeMismatch(env, cipher);
  if (mismatch) return { ok: false, entry: { source, line: 0, raw: text, ...mismatch } };
  if (!isDeviceId(env.deviceId)) return reject('DECRYPT', 'Umschlag ist ungültig');
  let plain: string;
  try {
    plain = await cipher.open(env.enc, snapshotAad(cipher, env.deviceId));
  } catch {
    return reject('DECRYPT', 'Entschlüsseln gescheitert (falscher Schlüssel oder veränderter Snapshot)');
  }
  const parsed = parseSnapshot(plain, source);
  if (parsed.ok && parsed.snapshot.deviceId !== env.deviceId) return reject('DECRYPT', 'Umschlag passt nicht zum Inhalt');
  return parsed;
}
