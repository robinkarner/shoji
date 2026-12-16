// Datenformen des Datei-Syncs (Plan §8.2, Konzept §14): Op = eine Änderung, LogLine = eine Zeile in log/<geräte-id>.jsonl,
// Quarantäne = jede Zeile, die nicht angewandt wird — mit Grund, nie still verworfen.

import type { Id } from '../domain/types';
import type { SyncEntity } from './schema';

/** put = Datensatz anlegen/zurückholen (alle Felder), patch = einzelne Felder, del = Grabstein. */
export type OpKind = 'put' | 'patch' | 'del';

/** Feldwerte einer Op; null heißt „Feld entfernt“ (JSON kennt kein undefined). */
export type FieldValues = Record<string, unknown>;

export interface SyncOp {
  hlc: string; // gepackte Hybrid Logical Clock, Geräteteil = deviceId
  deviceId: string;
  entity: SyncEntity;
  id: Id;
  kind: OpKind;
  fields?: FieldValues; // put/patch; fehlt beim Grabstein
  /**
   * Only on a document op that sets the text (r13-s1b, text.ts): the heads (HLCs) of the text version it was written from. An op
   * without it (older device) is last writer wins as before.
   */
  base?: string[];
  /** With `base`: the device name for the label of a conflict copy. */
  author?: string;
}

export const LOG_VERSION = 1;

/** Eine Zeile im Geräte-Log: Op + Sequenznummer (je Gerät lückenlos steigend) + SHA-256 über den kanonischen Inhalt. */
export interface LogLine extends SyncOp {
  v: typeof LOG_VERSION;
  seq: number;
  sha256: string;
}

export type QuarantineReason =
  | 'JSON' // keine JSON-Zeile
  | 'SHAPE' // Form falsch (Pflichtschlüssel, Typen, unbekannte Schlüssel)
  | 'VERSION' // neueres Log-Format — App aktualisieren
  | 'HASH' // Prüfsumme passt nicht zum Inhalt
  | 'HLC' // Zeitstempel ungültig oder fremd
  | 'DEVICE' // Geräte-ID ungültig
  | 'ENTITY' // unbekannte Art
  | 'KIND' // unbekannte oder unerlaubte Op-Art
  | 'FIELD_UNKNOWN'
  | 'FIELD_INVALID'
  | 'LOCAL_FIELD' // gerätelokale Einstellung (Entscheidung 32)
  | 'REQUIRED' // Pflichtfeld fehlt oder wird entfernt
  | 'GROUP_PARTIAL' // a group of coupled fields only in part (COUPLED_FIELDS: placement, card position, …)
  | 'SEQ_CONFLICT' // dasselbe Gerät hat dieselbe Sequenznummer verschieden geschrieben
  | 'FUTURE' // Zeitstempel liegt zu weit in der Zukunft (falsche Geräteuhr)
  | 'ENCRYPTED' // verschlüsselte Zeile, aber kein Schlüssel
  | 'PLAINTEXT' // Klartext-Zeile in einem verschlüsselten Ordner
  | 'DECRYPT' // Entschlüsseln gescheitert oder Umschlag passt nicht zum Inhalt
  | 'SNAPSHOT'; // Snapshot unlesbar oder ungültig

export interface QuarantineEntry {
  source: string; // Dateiname (log/…, snapshot/…) oder 'outbox'
  line: number; // 1-basiert; 0 = ganze Datei
  reason: QuarantineReason;
  message: string; // deutsch, für die Anzeige
  raw: string; // unveränderter Inhalt — nichts geht verloren
  deviceId?: string;
  seq?: number;
  /** Umschlag eines anderen Arbeitsbereichs (DECRYPT): fremde Ablage, kein Zeichen für einen falschen Schlüssel. */
  foreignWorkspace?: true;
}

/** Unvollständige letzte Zeile (Abbruch beim Schreiben): wird ignoriert und vom Eigentümer-Gerät neu geschrieben. */
export interface TornLine {
  source: string;
  line: number;
  raw: string;
}

export interface OpError {
  reason: QuarantineReason;
  message: string;
}
