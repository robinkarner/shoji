// Ops erzeugen und prüfen (Plan §8.2). Erzeugt werden sie zum Zeitpunkt der Nutzeraktion mit deren HLC — nicht erst beim
// Abgleich aus einem Zustandsvergleich, sonst bekäme eine ältere Änderung einen jüngeren Zeitstempel und gewänne fälschlich.
// Geprüft wird jede Op gleich, ob aus der eigenen Outbox oder aus einem fremden Log (checkOp).

import { cardTarget, splitCanvasCardId } from '../canvas/cardRules';
import { RECOVERED_COLUMN_ID } from '../domain/columns';
import type { CanvasCardKind, Document, Id, Item, Patch, Settings } from '../domain/types';
import { canonicalJson, hasOwn, isPlainObject } from './canonical';
import { compareHlc, isDeviceId, unpackHlc } from './hlc';
import { textIdentityOf, type SyncState } from './merge';
import {
  COUPLED_FIELDS,
  DEVICE_LOCAL_SETTINGS,
  ENTITY_FIELDS,
  type EntityRecordMap,
  isRecordId,
  ITEM_FIELDS,
  LATER_GROUP_FIELDS,
  linkId,
  OLD_SINGLE_GROUP_FIELDS,
  PLACEMENT_FIELDS,
  RECORD_ENTITIES,
  type RecordEntity,
  SETTINGS_FIELDS,
  SETTINGS_ID,
  splitLinkId,
  SYNC_ENTITIES,
  SYNC_LIST_OF,
  type SyncData,
  type SyncEntity,
  emptySyncData,
  withCoupledFields,
} from './schema';
import { isTextAuthor, isTextBase, normalizeTextBase, textAuthorOf } from './text';
import type { FieldValues, OpError, SyncOp } from './types';

const fail = (reason: OpError['reason'], message: string): OpError => ({ reason, message });

/** Formale und fachliche Prüfung einer Op (ohne seq/sha256); `undefined` = gültig. */
export function checkOp(x: unknown): OpError | undefined {
  if (!isPlainObject(x)) return fail('SHAPE', 'Zeile ist kein Objekt');
  const { hlc, deviceId, entity, id, kind, fields, base, author } = x;
  if (!isDeviceId(deviceId)) return fail('DEVICE', 'Geräte-ID fehlt oder ist ungültig');
  const clock = unpackHlc(hlc);
  if (!clock) return fail('HLC', 'Zeitstempel (HLC) fehlt oder ist ungültig');
  if (clock.node !== deviceId) return fail('HLC', 'Zeitstempel gehört zu einem anderen Gerät');
  if (typeof entity !== 'string' || !SYNC_ENTITIES.includes(entity as SyncEntity)) return fail('ENTITY', `Unbekannte Art „${String(entity)}“`);
  const ent = entity as SyncEntity;
  if (!isRecordId(ent, id)) return fail('SHAPE', ent === 'itemDocument' ? 'Verknüpfungs-Id ist nicht „Element|Dokument“' : 'Id fehlt oder ist ungültig');
  if (kind !== 'put' && kind !== 'patch' && kind !== 'del') return fail('KIND', `Unbekannte Änderungsart „${String(kind)}“`);
  if (ent === 'settings') {
    if (id !== SETTINGS_ID) return fail('SHAPE', `Einstellungen haben die Id „${SETTINGS_ID}“`);
    if (kind !== 'patch') return fail('KIND', 'Einstellungen kennen nur Feldänderungen');
  }
  if (kind === 'del') {
    if (base !== undefined || author !== undefined) return fail('SHAPE', 'Ein Grabstein trägt keine Textfassung');
    return fields === undefined ? undefined : fail('SHAPE', 'Ein Grabstein trägt keine Felder');
  }
  if (!isPlainObject(fields)) return fail('SHAPE', 'Felder fehlen');
  // r13-s1b: `base` and `author` only on a document op that sets the text; `author` only with `base`
  if (base !== undefined || author !== undefined) {
    if (ent !== 'document' || !hasOwn(fields, 'markdown')) return fail('SHAPE', 'Nur eine Textänderung eines Dokuments trägt eine Textfassung');
    if (!isTextBase(base, hlc as string)) return fail('FIELD_INVALID', 'Textfassung (base) ist ungültig');
    if (author !== undefined && !isTextAuthor(author)) return fail('FIELD_INVALID', 'Gerätename (author) ist ungültig');
  }
  const keys = Object.keys(fields);
  if (keys.length === 0) return fail('SHAPE', 'Änderung ohne Felder');
  const spec = ENTITY_FIELDS[ent];
  for (const key of keys) {
    if (ent === 'settings' && hasOwn(DEVICE_LOCAL_SETTINGS, key)) {
      return fail('LOCAL_FIELD', `„${key}“ bleibt auf dem Gerät: ${DEVICE_LOCAL_SETTINGS[key as keyof typeof DEVICE_LOCAL_SETTINGS]}`);
    }
    if (!hasOwn(spec, key)) return fail('FIELD_UNKNOWN', `Unbekanntes Feld „${key}“`);
    const value = fields[key];
    if (value === null) {
      if (spec[key].required) return fail('REQUIRED', `Pflichtfeld „${key}“ darf nicht entfernt werden`);
    } else if (!spec[key].check(value)) {
      return fail('FIELD_INVALID', `Feld „${key}“ hat einen ungültigen Wert`);
    }
  }
  if (kind === 'put') {
    for (const key of Object.keys(spec)) {
      if (spec[key].required && (fields[key] === undefined || fields[key] === null)) return fail('REQUIRED', `Pflichtfeld „${key}“ fehlt`);
    }
  }
  // coupled fields (r12c/p17a, COUPLED_FIELDS): a patch carries a group whole or not at all (a put carries every field anyway);
  // R13-U5W1-B5: an older app's patch may lack the fields the group gained later (LATER_GROUP_FIELDS) – they count as empty;
  // r13-g17: a line of schema 5 may carry a range's `from` or `to` alone (OLD_SINGLE_GROUP_FIELDS) – read field by field
  if (kind === 'patch') {
    const later = [...(LATER_GROUP_FIELDS[ent] ?? []), ...(OLD_SINGLE_GROUP_FIELDS[ent] ?? [])];
    for (const group of COUPLED_FIELDS[ent]) {
      const missing = group.filter((f) => !hasOwn(fields, f));
      if (missing.length > 0 && missing.length < group.length && !missing.every((f) => later.includes(f))) {
        return fail('GROUP_PARTIAL', group === PLACEMENT_FIELDS ? 'Platzierung (Woche, Tag, Zeitbereich, Uhrzeit) nur vollständig' : `Felder ${group.join('/')} nur gemeinsam`);
      }
    }
  }
  // a card's id names its pinboard and target (r12c/p17a): fields that say otherwise would make a second card of one target
  if (ent === 'canvasCard') {
    const parts = splitCanvasCardId(id)!;
    if (hasOwn(fields, 'canvasId') && fields.canvasId !== parts.canvasId) return fail('FIELD_INVALID', 'Pinnwand passt nicht zur Karten-Id');
    if (hasOwn(fields, 'refId') && fields.refId !== parts.refId) return fail('FIELD_INVALID', 'Ziel passt nicht zur Karten-Id');
    if (hasOwn(fields, 'kind') && cardTarget(fields.kind as CanvasCardKind) !== parts.target) return fail('FIELD_INVALID', 'Art passt nicht zur Karten-Id');
  }
  if (ent === 'itemDocument') {
    const pair = splitLinkId(id)!;
    if (hasOwn(fields, 'itemId') && fields.itemId !== pair[0]) return fail('FIELD_INVALID', 'Element passt nicht zur Verknüpfungs-Id');
    if (hasOwn(fields, 'documentId') && fields.documentId !== pair[1]) return fail('FIELD_INVALID', 'Dokument passt nicht zur Verknüpfungs-Id');
  }
  return undefined;
}

function recordId<E extends RecordEntity>(entity: E, record: EntityRecordMap[E]): Id {
  if (entity === 'itemDocument') {
    const link = record as EntityRecordMap['itemDocument'];
    return linkId(link.itemId, link.documentId);
  }
  return (record as { id: Id }).id;
}

/** Alle Felder der Art; fehlende werden null (ein put setzt den ganzen Datensatz). */
function allFields(entity: SyncEntity, record: object): FieldValues {
  const src = record as Record<string, unknown>;
  const out: FieldValues = {};
  for (const key of Object.keys(ENTITY_FIELDS[entity])) out[key] = src[key] ?? null;
  return out;
}

/** Anlegen oder Zurückholen (Undo einer Löschung): ein put je Datensatz. */
export function putOps<E extends RecordEntity>(entity: E, records: readonly EntityRecordMap[E][], hlc: string, deviceId: string): SyncOp[] {
  return records.map((r) => ({ hlc, deviceId, entity, id: recordId(entity, r), kind: 'put', fields: allFields(entity, r) }));
}

/** Löschen: ein Grabstein je Id. Für Verknüpfungen die Id über linkId bilden (oder unlinkOps). */
export function deleteOps(entity: RecordEntity, ids: readonly Id[], hlc: string, deviceId: string): SyncOp[] {
  return ids.map((id) => ({ hlc, deviceId, entity, id, kind: 'del' }));
}

/** Test oracle / reserve, not on the app path (link deletions come from diffToOps). */
export function unlinkOps(links: readonly { itemId: Id; documentId: Id }[], hlc: string, deviceId: string): SyncOp[] {
  return deleteOps('itemDocument', links.map((l) => linkId(l.itemId, l.documentId)), hlc, deviceId);
}

/** Einstellungs-Änderung → höchstens eine Op; gerätelokale Schlüssel fallen weg (Entscheidung 32). */
export function settingsToOps(patch: Partial<Settings>, hlc: string, deviceId: string): SyncOp[] {
  const fields: FieldValues = {};
  for (const key of Object.keys(SETTINGS_FIELDS)) {
    const v = (patch as Record<string, unknown>)[key];
    if (v !== undefined) fields[key] = v;
  }
  return Object.keys(fields).length ? [{ hlc, deviceId, entity: 'settings', id: SETTINGS_ID, kind: 'patch', fields }] : [];
}

/** Kennzeichen der Existenz-Patches des App-Stores: `'id' in after` (Anlegen: after.id = itemId, Entfernen: after.id leer). */
function isExistencePatch(p: Patch): boolean {
  return hasOwn(p.after, 'id');
}

/**
 * Store-Patches einer Nutzeraktion → Ops mit EINER HLC (die Aktion ist ein Zeitpunkt). `itemsAfter` ist der Zustand nach
 * der Aktion: Aus ihm kommen die Werte (inkl. updatedAt) und die vollständige Platzierung (PLACEMENT_FIELDS), denn ein
 * Patch trägt nur geänderte Felder. Mehrere Patches auf dasselbe Element werden eine Op. Existenz-Patches werden put/del;
 * Patches auf Elemente, die es danach nicht gibt, entfallen wie im Store.
 * Reserve, not on the app path yet (tests only): syncStore.ts names it as the finer future way, one outbox per action.
 */
export function patchesToOps(patches: readonly Patch[], hlc: string, deviceId: string, itemsAfter: Readonly<Record<Id, Item>>): SyncOp[] {
  const order: Id[] = [];
  const byId = new Map<Id, { kind: 'put' | 'patch' | 'del'; keys: Set<string> }>();
  for (const p of patches) {
    let entry = byId.get(p.itemId);
    if (!entry) {
      entry = { kind: 'patch', keys: new Set() };
      byId.set(p.itemId, entry);
      order.push(p.itemId);
    }
    if (isExistencePatch(p)) {
      entry.kind = p.after.id === p.itemId ? 'put' : 'del';
      entry.keys.clear();
      continue;
    }
    // nach dem Anlegen trägt der put ohnehin den Endzustand; nach dem Entfernen überspringt der Store Feldänderungen
    if (entry.kind !== 'patch') continue;
    for (const key of Object.keys(p.after)) if (hasOwn(ITEM_FIELDS, key)) entry.keys.add(key);
  }
  const ops: SyncOp[] = [];
  for (const id of order) {
    const entry = byId.get(id)!;
    if (entry.kind === 'del') {
      ops.push(...deleteOps('item', [id], hlc, deviceId));
      continue;
    }
    const item = itemsAfter[id];
    if (!item) continue;
    if (entry.kind === 'put') {
      ops.push(...putOps('item', [item], hlc, deviceId));
      continue;
    }
    if (entry.keys.size === 0) continue;
    entry.keys.add('updatedAt');
    const src = item as unknown as Record<string, unknown>;
    const fields: FieldValues = {};
    for (const key of withCoupledFields('item', [...entry.keys]).sort()) fields[key] = src[key] ?? null;
    ops.push({ hlc, deviceId, entity: 'item', id, kind: 'patch', fields });
  }
  return ops;
}

const sameValue = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

function diffTable<E extends RecordEntity>(
  entity: E,
  before: readonly EntityRecordMap[E][],
  after: readonly EntityRecordMap[E][],
  hlc: string,
  deviceId: string,
): SyncOp[] {
  const old = new Map(before.map((r) => [recordId(entity, r), r] as const));
  const next = new Map(after.map((r) => [recordId(entity, r), r] as const));
  const ops: SyncOp[] = [];
  for (const [id] of old) if (!next.has(id)) ops.push(...deleteOps(entity, [id], hlc, deviceId));
  for (const [id, rec] of next) {
    const prev = old.get(id);
    if (!prev) {
      ops.push(...putOps(entity, [rec], hlc, deviceId));
      continue;
    }
    const a = prev as unknown as Record<string, unknown>;
    const b = rec as unknown as Record<string, unknown>;
    const changed = Object.keys(ENTITY_FIELDS[entity]).filter((k) => !sameValue(a[k], b[k]));
    if (changed.length === 0) continue;
    // r13-s1b: the recovery column exists in the folder only as derived state – a change by a person makes it a real column
    if (entity === 'column' && id === RECOVERED_COLUMN_ID) {
      ops.push(...putOps(entity, [rec], hlc, deviceId));
      continue;
    }
    const fields: FieldValues = {};
    for (const key of withCoupledFields(entity, changed).sort()) fields[key] = b[key] ?? null;
    ops.push({ hlc, deviceId, entity, id, kind: 'patch', fields });
  }
  return ops;
}

/**
 * Zustandsvergleich → Ops (alle mit derselben HLC). Für Ersatz-Vorgänge ohne Einzel-Patches: Import, Zurücksetzen, Seed
 * und den ersten Abgleich eines Geräts („diesen Stand hochladen“). Für Nutzeraktionen patchesToOps nehmen.
 */
export function diffToOps(before: SyncData, after: SyncData, hlc: string, deviceId: string): SyncOp[] {
  // every kind in the order of SYNC_ENTITIES; a base from before a later list (pinboards r12c/p17a, media r13-s6, data stage v6
  // r13-u5w1) has none of it (read as empty: everything local is new)
  const ops: SyncOp[] = [];
  for (const entity of RECORD_ENTITIES) {
    const list = SYNC_LIST_OF[entity];
    const was = ((before as Partial<SyncData>)[list] ?? []) as EntityRecordMap[typeof entity][];
    const now = ((after as Partial<SyncData>)[list] ?? []) as EntityRecordMap[typeof entity][];
    // r13-su1 (P-SU1-1): one by one – a spread of thousands of ops can pass an engine's argument limit
    for (const op of diffTable(entity, was, now, hlc, deviceId)) ops.push(op);
  }
  const changed: Partial<Settings> = {};
  for (const key of Object.keys(SETTINGS_FIELDS) as (keyof SyncData['settings'])[]) {
    const v = after.settings[key];
    if (v !== undefined && !sameValue(before.settings[key], v)) (changed as Record<string, unknown>)[key] = v;
  }
  return [...ops, ...settingsToOps(changed, hlc, deviceId)];
}

// --- Document text versions (r13-s1b requirement 1, text.ts) -------------------------------------------------------------

/** Does the op set a document's text? */
const setsText = (op: SyncOp) => op.entity === 'document' && op.kind !== 'del' && op.fields !== undefined && hasOwn(op.fields, 'markdown');

/**
 * Text ops get `base` (the heads of the text the device wrote from, `baseOf`) and `author` (device name). `baseOf` → undefined:
 * no base (last writer wins, as before – a base stored before r13-s1b); [] = a new text. Heads not older than the op cannot have
 * been seen by it and are left out (then they stay as conflict copies – nothing is lost).
 */
export function withTextBases(ops: readonly SyncOp[], baseOf: (documentId: Id) => readonly string[] | undefined, deviceName: string): SyncOp[] {
  const author = textAuthorOf(deviceName);
  return ops.map((op) => {
    if (!setsText(op)) return op;
    const heads = baseOf(op.id);
    if (heads === undefined) return op;
    const base = normalizeTextBase(heads.filter((h) => unpackHlc(h) !== undefined && compareHlc(h, op.hlc) < 0));
    return { ...op, base, ...(author ? { author } : {}) };
  });
}

/**
 * Which text versions the documents of a new sync base stand for (stored with the base, the next ops name them as `base`): a
 * document that shows the result's text stands for its heads; one that kept its local text (changed during the run: the store
 * applied the other device's text with the local one as a conflict copy, or nothing) for the heads AND what it stood for before.
 */
export function nextTextBases(
  baseDocuments: readonly Pick<Document, 'id' | 'markdown'>[],
  resultDocuments: readonly Pick<Document, 'id' | 'markdown'>[],
  state: SyncState,
  previous: Readonly<Record<Id, readonly string[]>>,
): Record<Id, string[]> {
  const result = new Map(resultDocuments.map((d) => [d.id, d.markdown] as const));
  const out: Record<Id, string[]> = {};
  for (const doc of baseDocuments) {
    const heads = textIdentityOf(state, doc.id);
    const same = result.has(doc.id) && result.get(doc.id) === doc.markdown;
    const ids = same ? (heads ?? []) : normalizeTextBase([...(heads ?? []), ...(previous[doc.id] ?? [])]);
    if (ids.length) out[doc.id] = ids;
  }
  return out;
}

/**
 * Der ganze Bestand als Ops (erster Abgleich, „diesen Stand hochladen“).
 * Test oracle / reserve, not on the app path (tests only).
 */
export function stateToOps(data: SyncData, hlc: string, deviceId: string): SyncOp[] {
  return diffToOps(emptySyncData(), data, hlc, deviceId);
}
