// Zustand → Bestand (Konzept §14 „Jede eingehende Änderung läuft durch die Domain-Validierung“). Was nach dem Merge gegen
// eine Invariante verstößt (I1–I7, z. B. ein Element in einer gleichzeitig gelöschten Spalte), wird nicht übernommen,
// sondern als ungültig gemeldet — lokal bleibt die bisherige Fassung (diffSyncData entfernt nichts, was nur ungültig ist).
// Verweist ein Element auf einen gelöschten Zeitbereich (Grabstein, z. B. gleichzeitig gelöscht und hineingelegt), fällt es
// wie beim lokalen Löschen auf Stufe 1 (Tag) zurück (Konzept §9). I8 (gleicher sortKey nach gleichzeitigem Anhängen) ist kein
// Fehler: Die Zelle ordnet deterministisch nach (sortKey, id). Alles ist sortiert, damit gleiche Zustände gleiche Ergebnisse
// liefern. r13-s1b: a document with concurrent text versions shows the youngest with the others as conflict copies (text.ts
// composeText). An item in a column deleted at the same time does not vanish: it goes to the column „Wiederhergestellt“ (fixed
// id and stamps, only while it is needed; `recovered`). R13-S1B-H1 (b): such a column that came as a record (an upload of the
// whole state, an import file) and that nothing needs any more – no item in it, never changed by a person – goes as well.

import { isIdleRecoveryColumn, RECOVERED_COLUMN_ID, recoveredColumn } from '../domain/columns';
import { byItemThenLinkSort, byOrderThenId } from '../domain/order';
import { hhmmOf, isHHMM, minutesOf } from '../domain/isoWeek';
import { DOCUMENT_MAX_BYTES } from '../domain/limits';
import { RANGE_DAY_END, RANGE_MIN_MIN, settleRanges } from '../domain/timeRangeEdit';
import type { Asset, Canvas, CanvasCard, CanvasEdge, Column, Document, Id, Item, ItemDocument, Label, Recurrence, RecurrenceDay, TimeRange } from '../domain/types';
import { timeRangeErrors, validateCanvas, validateCanvasCard, validateCanvasEdge, validateItem, validateLabel, validateRecurrence, validateRecurrenceDay } from '../domain/validate';
import { assetErrors } from '../media/assets';
import { canonicalJson } from './canonical';
import { compareHlc } from './hlc';
import type { EntityRecord, SyncState } from './merge';
import {
  COUPLED_FIELDS,
  ENTITY_FIELDS,
  linkId,
  OLD_SINGLE_GROUP_FIELDS,
  RECORD_ENTITIES,
  type RecordEntity,
  SETTINGS_ID,
  SYNC_LIST_OF,
  type SyncData,
  type SyncEntity,
  type SyncedSettings,
  type SyncListKey,
  syncRecordIdOf,
} from './schema';
import { composeTextWithin } from './text';

export interface InvalidEntity {
  entity: SyncEntity;
  id: Id;
  code: string;
  message: string;
}

interface Materialized {
  data: SyncData;
  /** Nach dem Merge ungültig — nicht übernommen, angezeigt; an diffSyncData weiterreichen, damit lokal nichts verschwindet. */
  invalid: InvalidEntity[];
  /** Feldänderungen ohne gesehenes Anlegen (dessen Log fehlt noch) — warten, kein Fehler. */
  orphans: { entity: SyncEntity; id: Id }[];
  /** r13-s1b: items whose column was deleted – they lie in the recovery column (sorted ids). */
  recovered: Id[];
}

const byId = (a: { id: Id }, b: { id: Id }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byOrder = byOrderThenId;

/** Fields of an item a person does not change by them (the title comes from the series; the stamps from every write). */
const NOT_A_PERSONS_FIELD: ReadonlySet<string> = new Set(['title', 'updatedAt', 'createdAt']);

/**
 * r13-u5w1 (R13-U5W1-B1): a week item (its series register set) whose removal is older than a change of one of its fields stays:
 * the removal was decided without that change – the weekPlan of another device that saw the item untouched, or a person who had
 * not seen it (the sync stamps the removal of a week item just after the remover's last sync, syncStore.stampOps). For a week
 * item the change wins over the concurrent removal; a removal younger than every change (informed) removes it as before. Every
 * device decides this alike from the same registers, so the merge stays order-free.
 */
function weekItemOutlivesRemoval(rec: EntityRecord): boolean {
  const removal = rec.presence;
  if (!removal || removal.alive) return false;
  const series = rec.fields.recurrenceId;
  if (!series || series.value === null || series.value === undefined) return false;
  for (const [key, reg] of Object.entries(rec.fields)) {
    if (NOT_A_PERSONS_FIELD.has(key)) continue;
    const c = compareHlc(reg.hlc, removal.hlc);
    if (c > 0 || (c === 0 && reg.seq > removal.seq)) return true;
  }
  return false;
}

/**
 * Fields of a coupled group written before the group's youngest write (R13-U5W1-B5). A write of this app carries a group whole,
 * so every field of it has the same youngest stamp; only an app with an older sync schema leaves out a field the group gained
 * later (LATER_GROUP_FIELDS: its check without `kind`, its compartments without `slotMode`) – in a log line or in its snapshot.
 * Such a field counts as empty, as in a put that does not name it: the younger write wins the whole group (U-E11, never a done
 * appointment; never stages with the weekdays of an older app).
 */
function staleGroupFields(entity: SyncEntity, rec: EntityRecord): Set<string> | undefined {
  let stale: Set<string> | undefined;
  // r13-g17: fields an older schema wrote one by one (a range's from/to) are never read as empty – both are required
  const single = OLD_SINGLE_GROUP_FIELDS[entity] ?? [];
  for (const group of COUPLED_FIELDS[entity]) {
    if (group.every((f) => single.includes(f))) continue;
    let youngest: { hlc: string; seq: number } | undefined;
    for (const f of group) {
      const r = rec.fields[f];
      if (r && (!youngest || compareHlc(r.hlc, youngest.hlc) > 0 || (r.hlc === youngest.hlc && r.seq > youngest.seq))) youngest = r;
    }
    if (!youngest) continue;
    for (const f of group) {
      const r = rec.fields[f];
      if (r && (r.hlc !== youngest.hlc || r.seq !== youngest.seq)) (stale ??= new Set()).add(f);
    }
  }
  return stale;
}

/** r13-sr2: is a week item kept although its tombstone is the newest presence (weekItemOutlivesRemoval)? */
export function outlivesRemoval(rec: EntityRecord): boolean {
  return weekItemOutlivesRemoval(rec);
}

/** r13-sr2: the fields of a record as materialize reads them, without its id – also for a removed one (knowledge.ts rule 2). */
export function liveFields(entity: SyncEntity, rec: EntityRecord): Record<string, unknown> {
  return recordFrom(entity, undefined, rec);
}

/** Datensatz aus den Registern; null-Werte (entfernt) fehlen, ebenso ältere Felder einer Gruppe (staleGroupFields). */
function recordFrom(entity: SyncEntity, id: Id | undefined, rec: EntityRecord): Record<string, unknown> {
  const out: Record<string, unknown> = id === undefined ? {} : { id };
  const stale = staleGroupFields(entity, rec);
  for (const key of Object.keys(rec.fields).sort()) {
    if (stale?.has(key)) continue;
    const v = rec.fields[key].value;
    if (v !== null && v !== undefined) out[key] = v;
  }
  return out;
}

interface Stamp {
  hlc: string;
  seq: number;
}

const compareStamp = (a: Stamp, b: Stamp) => compareHlc(a.hlc, b.hlc) || a.seq - b.seq;

/** The write stamp of a range's span (r13-g17, G17-E5): the younger of its `from` and `to` registers, else its creation. */
function spanStamp(rec: EntityRecord): Stamp {
  let youngest: Stamp = rec.presence!;
  for (const f of ['from', 'to']) {
    const r = rec.fields[f];
    if (r && compareStamp(r, youngest) > 0) youngest = r;
  }
  return youngest;
}

/**
 * r13-sr2 (P-SR2-2, R13-G17-B2): an old single edge of schema 5 beside a younger or older span of schema 6 can give from ≥ to,
 * field by field. With different stamps the younger edge stays and the older one goes to it ∓ RANGE_MIN_MIN within the day; at
 * the day's border the younger one yields as little as needed – the range stays with a valid span (ADR 0021 point 6), on every
 * device alike. A derivation like settleRanges: no op, nothing written back. Equal stamps (one op) stay as they are.
 */
function edgesInOrder(record: TimeRange, rec: EntityRecord): TimeRange {
  const f = rec.fields.from;
  const t = rec.fields.to;
  if (!f || !t || !isHHMM(record.from) || !isHHMM(record.to) || minutesOf(record.to) > minutesOf(record.from)) return record;
  const c = compareStamp(f, t);
  if (c === 0) return record;
  if (c < 0) {
    // `to` is younger
    const to = minutesOf(record.to);
    const from = Math.max(0, to - RANGE_MIN_MIN);
    return from < to ? { ...record, from: hhmmOf(from) } : { ...record, from: hhmmOf(0), to: hhmmOf(RANGE_MIN_MIN) };
  }
  const from = minutesOf(record.from);
  const to = Math.min(RANGE_DAY_END, from + RANGE_MIN_MIN);
  return from < to ? { ...record, to: hhmmOf(to) } : { ...record, from: hhmmOf(RANGE_DAY_END - RANGE_MIN_MIN), to: hhmmOf(RANGE_DAY_END) };
}

function missingRequired(entity: SyncEntity, record: Record<string, unknown>): string | undefined {
  const spec = ENTITY_FIELDS[entity];
  return Object.keys(spec).find((k) => spec[k].required && record[k] === undefined);
}

/**
 * Konzept §9 „Löscht man einen Bereich, fallen seine Elemente auf Stufe 1 (Tag) zurück“ — auch wenn Löschen und Hineinlegen
 * gleichzeitig auf zwei Geräten geschahen. Nur eine echte Stufe-2-Platzierung (Tag + Bereich, keine Uhrzeit); das Register
 * behält den Verweis, sodass ein Undo der Löschung (jüngeres put) das Element wieder in den Bereich holt.
 */
function withoutDeletedRange(item: Item, deletedRanges: ReadonlySet<Id>): Item {
  if (item.timeRangeId === undefined || !deletedRanges.has(item.timeRangeId)) return item;
  if (item.date === undefined || item.start !== undefined || item.end !== undefined) return item;
  const { timeRangeId: _dropped, ...rest } = item;
  return rest;
}

interface Live<T> {
  id: Id;
  record: T;
  rec: EntityRecord;
}

/** An empty id set per record kind. */
function idSets(): Record<RecordEntity, Set<Id>> {
  return Object.fromEntries(RECORD_ENTITIES.map((e) => [e, new Set<Id>()])) as Record<RecordEntity, Set<Id>>;
}

export function materialize(state: SyncState): Materialized {
  const invalid: InvalidEntity[] = [];
  const orphans: Materialized['orphans'] = [];
  const deleted = idSets();

  const live = <T>(entity: RecordEntity): Live<T>[] => {
    const out: Live<T>[] = [];
    for (const [id, rec] of state.tables[entity]) {
      if (!rec.presence) {
        orphans.push({ entity, id });
        continue;
      }
      if (!rec.presence.alive && !(entity === 'item' && weekItemOutlivesRemoval(rec))) {
        deleted[entity].add(id);
        continue;
      }
      const record = recordFrom(entity, entity === 'itemDocument' ? undefined : id, rec);
      const missing = missingRequired(entity, record);
      if (missing) invalid.push({ entity, id, code: 'INCOMPLETE', message: `Pflichtfeld „${missing}“ fehlt` });
      else out.push({ id, record: record as T, rec });
    }
    return out;
  };

  const columns = live<Column>('column').map((l) => l.record);
  // r13-s1b: an item in a deleted column (moved and deleted at the same time) goes to the recovery column; it exists while an
  // item lies there – as the record of the state when a person made it an ordinary column, else with its fixed stamps
  const itemLives = live<Item>('item');
  // r13-u5w1: a section of a series in a deleted column needs it as well
  const recurrenceLives = live<Recurrence>('recurrence');
  const needsRecovery =
    itemLives.some(({ record }) => deleted.column.has(record.columnId) || record.columnId === RECOVERED_COLUMN_ID) ||
    recurrenceLives.some(({ record }) => deleted.column.has(record.columnId) || record.columnId === RECOVERED_COLUMN_ID);
  if (needsRecovery && !columns.some((c) => c.id === RECOVERED_COLUMN_ID)) {
    columns.push(recoveredColumn(columns.reduce((max, c) => Math.max(max, c.order), -1) + 1));
  } else if (!needsRecovery) {
    // R13-S1B-H1 (b): a recovery column as a record that nothing needs any more goes like the derived one
    const idle = columns.findIndex((c) => isIdleRecoveryColumn(c, false));
    if (idle >= 0) columns.splice(idle, 1);
  }
  columns.sort(byOrder);

  // Zeitbereiche: einzeln gültig (I7), dann überschneidungsfrei. r13-g17 (G17-E5, CAL-26): bei Überschneidung gilt der Bereich
  // mit dem jüngeren Schreibstempel von from/to unverändert; ältere passt settleRanges an (Übernehmen und anpassen, sonst die
  // erste Lücke von 15 min) – kein Bereich fällt samt Elementen weg, solange der Tag Platz hat. Reine Ableitung, keine Op.
  const rangeCandidates: { record: TimeRange; stamp: Stamp }[] = [];
  for (const { record: merged, rec } of live<TimeRange>('timeRange')) {
    const record = edgesInOrder(merged, rec);
    const errors = timeRangeErrors(record);
    if (errors.length) invalid.push({ entity: 'timeRange', id: record.id, code: 'RANGE_INVALID', message: errors.join(', ') });
    else rangeCandidates.push({ record, stamp: spanStamp(rec) });
  }
  rangeCandidates.sort((a, b) => compareStamp(b.stamp, a.stamp) || byId(a.record, b.record));
  const settled = settleRanges(rangeCandidates.map((c) => c.record));
  for (const range of settled.noRoom) {
    invalid.push({ entity: 'timeRange', id: range.id, code: 'RANGE_OVERLAP', message: `Kein freier Platz von ${RANGE_MIN_MIN} Minuten am Tag` });
  }
  const timeRanges = settled.ranges.sort(byOrder);

  const ctx = { columns, timeRanges };
  const items: Item[] = [];
  const recovered: Id[] = [];
  for (const { record: merged } of itemLives) {
    let record = withoutDeletedRange(merged, deleted.timeRange);
    if (deleted.column.has(record.columnId)) {
      // the register keeps the old column: should the deletion be undone (a younger put), the item is back there
      const { slotId: _slot, ...rest } = record;
      record = { ...rest, columnId: RECOVERED_COLUMN_ID };
      recovered.push(record.id);
    }
    const errors = validateItem(record, ctx);
    if (errors.length) invalid.push({ entity: 'item', id: record.id, code: errors[0].code, message: errors.map((e) => e.message).join(', ') });
    else items.push(record);
  }
  items.sort(byId);

  // r13-sr2 (P-SR2-3): within DOCUMENT_MAX_BYTES – a copy over the limit stays out and becomes a document of its own
  const documents = live<Document>('document')
    .map((l) => {
      const text = composeTextWithin(l.rec.text, DOCUMENT_MAX_BYTES)?.text;
      return text === undefined ? l.record : { ...l.record, markdown: text };
    })
    .sort(byId);

  // Verknüpfungen nur zwischen übernommenen Elementen und Dokumenten. Ist eine Seite gelöscht, fällt die Verknüpfung mit
  // (Folge des Grabsteins); ist eine Seite ungültig, steht sie schon in `invalid`; fehlt eine Seite ganz, wird sie gemeldet.
  const itemIds = new Set(items.map((i) => i.id));
  const docIds = new Set(documents.map((d) => d.id));
  const knownInvalid = new Set(invalid.map((i) => `${i.entity}:${i.id}`));
  const itemDocuments: ItemDocument[] = [];
  for (const { id, record } of live<ItemDocument>('itemDocument')) {
    if (itemIds.has(record.itemId) && docIds.has(record.documentId)) {
      itemDocuments.push(record);
      continue;
    }
    if (deleted.item.has(record.itemId) || deleted.document.has(record.documentId)) continue;
    if (knownInvalid.has(`item:${record.itemId}`) || knownInvalid.has(`document:${record.documentId}`)) continue;
    invalid.push({ entity: 'itemDocument', id, code: 'LINK_DANGLING', message: 'Verknüpfung zeigt auf ein unbekanntes Element oder Dokument' });
  }
  itemDocuments.sort(byItemThenLinkSort);

  // pinboards and cards (r12c/p17a): a pinboard needs a valid title; a card lies on a pinboard of the result and keeps its size
  // limits. A card whose pinboard was deleted goes with it (consequence of the tombstone, like a link); a card whose target is
  // gone stays – the pinboard shows it as a placeholder („Ziel gelöscht · Entfernen“), it is never removed silently.
  const canvases: Canvas[] = [];
  for (const { record } of live<Canvas>('canvas')) {
    const errors = validateCanvas(record);
    if (errors.length) invalid.push({ entity: 'canvas', id: record.id, code: errors[0].code, message: errors[0].message });
    else canvases.push(record);
  }
  canvases.sort(byOrder);
  const canvasIds = new Set(canvases.map((c) => c.id));
  const canvasCards: CanvasCard[] = [];
  for (const { record } of live<CanvasCard>('canvasCard')) {
    if (deleted.canvas.has(record.canvasId)) continue;
    if (knownInvalidAfter(invalid, 'canvas', record.canvasId)) continue;
    const errors = validateCanvasCard(record, { canvasIds });
    if (errors.length) invalid.push({ entity: 'canvasCard', id: record.id, code: errors[0].code, message: errors.map((e) => e.message).join(', ') });
    else canvasCards.push(record);
  }
  canvasCards.sort(byId);

  // media records (r13-s6): metadata only, independent of every other kind – a document may point at one that has not
  // arrived yet (the reader shows „wird geladen“), a record nobody points at stays until its cleanup
  const assets: Asset[] = [];
  for (const { record } of live<Asset>('asset')) {
    const errors = assetErrors(record);
    if (errors.length) invalid.push({ entity: 'asset', id: record.id, code: 'ASSET_INVALID', message: errors.join(', ') });
    else assets.push(record);
  }
  assets.sort(byId);

  // r13-u5w1 (data stage v6). Labels: valid by themselves – a label of a column deleted at the same time stays (it shows nowhere,
  // an item's reference to it means „none“, U5 requirement 1).
  const labels: Label[] = [];
  for (const { record } of live<Label>('label')) {
    const errors = validateLabel(record);
    if (errors.length) invalid.push({ entity: 'label', id: record.id, code: errors[0].code, message: errors.map((e) => e.message).join(', ') });
    else labels.push(record);
  }
  labels.sort(byOrder);

  // sections of a series: a section whose column was deleted at the same time goes to the recovery column like its items (a rule
  // never vanishes with a column it was moved into); overlapping sections after two splits are valid (the later start governs
  // from its start, spansOf) – validateSeries is for the app's own actions only (R13-U5W1-B2)
  const recurrences: Recurrence[] = [];
  for (const { record: merged } of recurrenceLives) {
    let record = merged;
    if (deleted.column.has(record.columnId)) {
      const { slotId: _slot, ...rest } = record;
      record = { ...rest, columnId: RECOVERED_COLUMN_ID };
    }
    const errors = validateRecurrence(record, { columns });
    if (errors.length) invalid.push({ entity: 'recurrence', id: record.id, code: errors[0].code, message: errors.map((e) => e.message).join(', ') });
    else recurrences.push(record);
  }
  recurrences.sort(byId);

  // day entries: independent of the sections (an entry of a series whose sections are gone stays – an undo brings them back)
  const recurrenceDays: RecurrenceDay[] = [];
  for (const { record } of live<RecurrenceDay>('recurrenceDay')) {
    const errors = validateRecurrenceDay(record);
    if (errors.length) invalid.push({ entity: 'recurrenceDay', id: record.id, code: errors[0].code, message: errors.map((e) => e.message).join(', ') });
    else recurrenceDays.push(record);
  }
  recurrenceDays.sort(byId);

  // connections (Z0 data part): like cards, one whose pinboard was deleted goes with it; one whose card is gone stays (not drawn,
  // never removed silently – EDGE_CARD_MISSING is no reason here); a connection of a card with itself or across pinboards is invalid
  const cardCanvas = new Map(canvasCards.map((c) => [c.id, c.canvasId] as const));
  const canvasEdges: CanvasEdge[] = [];
  for (const { record } of live<CanvasEdge>('canvasEdge')) {
    if (deleted.canvas.has(record.canvasId)) continue;
    if (knownInvalidAfter(invalid, 'canvas', record.canvasId)) continue;
    const errors = validateCanvasEdge(record, { canvasIds, cardCanvas }).filter((e) => e.code !== 'EDGE_CARD_MISSING');
    if (errors.length) invalid.push({ entity: 'canvasEdge', id: record.id, code: errors[0].code, message: errors.map((e) => e.message).join(', ') });
    else canvasEdges.push(record);
  }
  canvasEdges.sort(byId);

  const settings: SyncedSettings = {};
  const settingsRec = state.tables.settings.get(SETTINGS_ID);
  if (settingsRec) Object.assign(settings, recordFrom('settings', undefined, settingsRec));

  invalid.sort((a, b) => (a.entity < b.entity ? -1 : a.entity > b.entity ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  orphans.sort((a, b) => (a.entity < b.entity ? -1 : a.entity > b.entity ? 1 : a.id < b.id ? -1 : 1));
  recovered.sort();
  return {
    data: { columns, timeRanges, items, documents, itemDocuments, canvases, canvasCards, assets, labels, recurrences, recurrenceDays, canvasEdges, settings },
    invalid,
    orphans,
    recovered,
  };
}

/** Is the record already reported invalid? (its dependants are not reported a second time) */
function knownInvalidAfter(invalid: readonly InvalidEntity[], entity: SyncEntity, id: Id): boolean {
  return invalid.some((i) => i.entity === entity && i.id === id);
}

export interface TableDiff<T> {
  put: T[]; // neu oder geändert
  remove: Id[]; // nicht mehr vorhanden (bei Verknüpfungen: linkId)
}

/** One TableDiff per list of SyncData (SYNC_LIST_OF), the changed settings and the count of all changes. */
export type SyncDataDiff = { [K in SyncListKey]: TableDiff<SyncData[K][number]> } & {
  settings: SyncedSettings;
  /** Anzahl aller Änderungen (für „n Änderungen von anderen Geräten“). */
  changes: number;
};

/** The diff's lists filled in, `changes` counted. */
function withChanges(lists: Record<SyncListKey, TableDiff<unknown>>, settings: SyncedSettings): SyncDataDiff {
  const changes = Object.values(lists).reduce((n, t) => n + t.put.length + t.remove.length, 0) + Object.keys(settings).length;
  return { ...lists, settings, changes } as SyncDataDiff;
}

function diffList<T>(before: readonly T[], after: readonly T[], key: (t: T) => Id, keep: ReadonlySet<Id>): TableDiff<T> {
  const old = new Map(before.map((t) => [key(t), canonicalJson(t)] as const));
  const next = new Set<Id>();
  const put: T[] = [];
  for (const t of after) {
    const k = key(t);
    next.add(k);
    if (old.get(k) !== canonicalJson(t)) put.push(t);
  }
  const remove = [...old.keys()].filter((k) => !next.has(k) && !keep.has(k)).sort();
  return { put, remove };
}

/**
 * Was lokal stehen bleibt, obwohl es im Ergebnis fehlt: die ungültigen Datensätze selbst und alles, was ihre lokale Fassung
 * braucht — Spalte und Zeitbereich eines behaltenen Elements, Verknüpfungen eines behaltenen Elements oder Dokuments.
 */
function keptIds(before: SyncData, invalid: readonly Pick<InvalidEntity, 'entity' | 'id'>[]): Record<RecordEntity, Set<Id>> {
  const kept = idSets();
  for (const { entity, id } of invalid) if (entity !== 'settings') kept[entity].add(id);
  for (const item of before.items) {
    if (!kept.item.has(item.id)) continue;
    kept.column.add(item.columnId);
    if (item.timeRangeId !== undefined) kept.timeRange.add(item.timeRangeId);
  }
  for (const l of before.itemDocuments) {
    if (kept.item.has(l.itemId) || kept.document.has(l.documentId)) kept.itemDocument.add(linkId(l.itemId, l.documentId));
  }
  // r12c/p17a: a kept card keeps its pinboard; a kept pinboard keeps its cards
  for (const card of before.canvasCards ?? []) if (kept.canvasCard.has(card.id)) kept.canvas.add(card.canvasId);
  for (const card of before.canvasCards ?? []) if (kept.canvas.has(card.canvasId)) kept.canvasCard.add(card.id);
  // r13-u5w1: a kept connection keeps its pinboard, a kept pinboard its connections; a kept section keeps its column
  for (const edge of before.canvasEdges ?? []) if (kept.canvasEdge.has(edge.id)) kept.canvas.add(edge.canvasId);
  for (const edge of before.canvasEdges ?? []) if (kept.canvas.has(edge.canvasId)) kept.canvasEdge.add(edge.id);
  for (const rec of before.recurrences ?? []) if (kept.recurrence.has(rec.id)) kept.column.add(rec.columnId);
  return kept;
}

/**
 * Was ein Abgleich am lokalen Bestand ändert: Vergleich des Stands VOR dem Abgleich mit dem Ergebnis. Der Store wendet nur
 * diese Änderungen an (nicht als Undo-Eintrag) — so bleiben Aktionen, die während des Abgleichs entstanden, unberührt,
 * soweit kein anderes Gerät dasselbe geändert hat; ihre Ops gleicht der nächste Lauf ab.
 * `invalid` (SyncResult.invalid) ist Pflicht: Ein nach dem Merge ungültiger Datensatz hat kein Gerät gelöscht — er fehlt nur
 * im Ergebnis. Seine lokale Fassung bleibt (kein remove), bis der Konflikt gelöst ist (Konzept §14: nie stillschweigend).
 */
export function diffSyncData(before: SyncData, after: SyncData, invalid: readonly Pick<InvalidEntity, 'entity' | 'id'>[]): SyncDataDiff {
  const kept = keptIds(before, invalid);
  const lists = {} as Record<SyncListKey, TableDiff<unknown>>;
  // a list a later version brought (canvases, assets, the lists of data stage v6) may be missing in a base from before: empty
  for (const entity of RECORD_ENTITIES) {
    const list = SYNC_LIST_OF[entity];
    const was = ((before as Partial<SyncData>)[list] ?? []) as readonly unknown[];
    const now = ((after as Partial<SyncData>)[list] ?? []) as readonly unknown[];
    lists[list] = diffList(was, now, (r) => syncRecordIdOf(entity, r), kept[entity]);
  }
  const settings: SyncedSettings = {};
  for (const [k, v] of Object.entries(after.settings)) {
    if (canonicalJson(v) !== canonicalJson((before.settings as Record<string, unknown>)[k] ?? null)) (settings as Record<string, unknown>)[k] = v;
  }
  return withChanges(lists, settings);
}

/** Schlüssel „art:id“ eines Datensatzes (Verknüpfungen: linkId) — für omitFromDiff. */
export function syncRecordKey(entity: SyncEntity, id: Id): string {
  return `${entity}:${id}`;
}

/** Schlüssel für omitFromDiff, der die wandernden Einstellungen als Ganzes meint. */
export const SETTINGS_RECORD_KEY = syncRecordKey('settings', SETTINGS_ID);

/** Änderungen an diesen Datensätzen auslassen (Schlüssel syncRecordKey, Einstellungen SETTINGS_RECORD_KEY); `changes` neu gezählt. */
export function omitFromDiff(diff: SyncDataDiff, keys: ReadonlySet<string>): SyncDataDiff {
  if (keys.size === 0) return diff;
  const lists = {} as Record<SyncListKey, TableDiff<unknown>>;
  for (const entity of RECORD_ENTITIES) {
    const list = SYNC_LIST_OF[entity];
    const d = ((diff as Partial<SyncDataDiff>)[list] ?? { put: [], remove: [] }) as TableDiff<unknown>;
    lists[list] = {
      put: d.put.filter((t) => !keys.has(syncRecordKey(entity, syncRecordIdOf(entity, t)))),
      remove: d.remove.filter((id) => !keys.has(syncRecordKey(entity, id))),
    };
  }
  return withChanges(lists, keys.has(SETTINGS_RECORD_KEY) ? {} : diff.settings);
}
