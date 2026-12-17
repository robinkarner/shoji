// What could not be saved, in words (r14-wn3, Auftrag runde14-1.1-web-nacharbeit Paket WN3 requirement 1, RV-W34-3): another tab
// lifted the database, this tab waited for its writes and closed it for good – writes it could still not store (refused, or queued
// past the bound) wait as held writes (core/store/heldWrites.ts). The message in place of the app (NewerDataBlocked) names them
// under „Nicht gespeichert“, so the person can enter them again in the newer version: an element by its title, a column, a time
// range, a category, a pinboard or a routine by its name, the settings as „Einstellungen“; parts without a name of their own (a
// card on a pinboard, a link to a document) by their kind. A record no longer in memory was deleted here. Pure, no React.
// r14-wn3 Nachbesserung (R14-WN3-B2): where the change is known, the line says it too – the held write's base (memory's row before
// the change, R14-W1-B1) against memory's row now: „„Fotos sortieren“: erledigt“, „: Titel“, „: verschoben“; a document whose text
// could not be saved „: Text“. Without a base (a creation, a way without bases) the line names the record only.

import type { Canvas, Column, Id, Item, Label, Recurrence, TimeRange } from '../domain/types';
import { syncRecordKey } from '../sync/materialize';
import type { SyncEntity } from '../sync/schema';
import type { HeldRecord } from './heldWrites';

/** Where the names come from: the store's memory (appStore) and, for documents, the library index. */
export interface UnsavedNameSource {
  items: Readonly<Record<Id, Item>>;
  columns: readonly Column[];
  timeRanges: readonly TimeRange[];
  canvases: readonly Canvas[];
  labels: ReadonlyMap<Id, Label>;
  recurrences: ReadonlyMap<Id, Recurrence>;
  /** The title of a document memory knows; undefined when it knows none. */
  documentTitle(id: Id): string | undefined;
  /** R14-WN3-B2: true for a document whose typed text could not be saved (its draft waits, documentSlice `unsavedDrafts`). */
  documentTextUnsaved?(id: Id): boolean;
}

/** At most this many lines; the rest is one line „und n weitere“. */
export const UNSAVED_NAMES_MAX = 8;

/** Order of the kinds in the list: what a person names first (elements), parts without a name last. */
const ORDER: readonly SyncEntity[] = ['item', 'column', 'timeRange', 'label', 'recurrence', 'document', 'canvas', 'settings', 'recurrenceDay', 'canvasCard', 'canvasEdge', 'itemDocument', 'asset'];

const quoted = (text: string | undefined): string => `„${text?.trim() || 'Ohne Titel'}“`;

/**
 * R14-WN3-B2: what changed in an element, in words – its row before the change (`before`, the held write's base) against memory's
 * row now; empty when nothing the person would name differs.
 */
export function itemChanges(before: Item, now: Item): string[] {
  const out: string[] = [];
  if (!before.doneAt !== !now.doneAt) out.push(now.doneAt ? 'erledigt' : 'wieder offen');
  if (before.title !== now.title) out.push('Titel');
  if ((before.note ?? '') !== (now.note ?? '')) out.push('Notiz');
  const placed = (i: Item) => [i.columnId, i.week, i.date, i.slotId, i.timeRangeId, i.sortKey].join('|');
  if (placed(before) !== placed(now)) out.push('verschoben');
  if (before.start !== now.start || before.end !== now.end || before.durationMin !== now.durationMin) out.push('Zeit');
  if (before.kind !== now.kind) out.push(now.kind === 'event' ? 'als Termin' : 'als Aufgabe');
  if (before.labelId !== now.labelId) out.push('Kategorie');
  return out;
}

/** R14-WN3-B2: a named part (column, time range, category, routine, pinboard) whose name differs from its base was renamed. */
function renamed(before: unknown, name: string | undefined): string[] {
  if (!before || typeof before !== 'object') return [];
  const was = (before as { name?: unknown; title?: unknown }).name ?? (before as { title?: unknown }).title;
  return typeof was === 'string' && name !== undefined && was !== name ? ['umbenannt'] : [];
}

/** The record's name and, where known, what changed (`base`: memory's row before the change). */
function lineOf(record: HeldRecord, source: UnsavedNameSource, base: unknown): string {
  const name = nameOf(record, source);
  const changes = changesOf(record, source, base);
  return changes.length ? `${name}: ${changes.join(', ')}` : name;
}

function changesOf(record: HeldRecord, source: UnsavedNameSource, base: unknown): string[] {
  const { entity, id } = record;
  switch (entity) {
    case 'item': {
      const now = source.items[id];
      return now && base ? itemChanges(base as Item, now) : [];
    }
    case 'column':
      return renamed(base, source.columns.find((c) => c.id === id)?.name);
    case 'timeRange':
      return renamed(base, source.timeRanges.find((r) => r.id === id)?.name);
    case 'label':
      return renamed(base, source.labels.get(id)?.name);
    case 'recurrence':
      return renamed(base, source.recurrences.get(id)?.title);
    case 'canvas':
      return renamed(base, source.canvases.find((c) => c.id === id)?.title);
    case 'document':
      return source.documentTextUnsaved?.(id) ? ['Text'] : [];
    default:
      return [];
  }
}

/** One record in words; `gone` when memory holds no row of it (it was deleted on this device). */
function nameOf(record: HeldRecord, source: UnsavedNameSource): string {
  const { entity, id } = record;
  switch (entity) {
    case 'item': {
      const item = source.items[id];
      return item ? quoted(item.title) : 'ein gelöschtes Element';
    }
    case 'column': {
      const column = source.columns.find((c) => c.id === id);
      return column ? `Spalte ${quoted(column.name)}` : 'eine gelöschte Spalte';
    }
    case 'timeRange': {
      const range = source.timeRanges.find((r) => r.id === id);
      return range ? `Zeitbereich ${quoted(range.name)}` : 'ein gelöschter Zeitbereich';
    }
    case 'label': {
      const label = source.labels.get(id);
      return label ? `Kategorie ${quoted(label.name)}` : 'eine gelöschte Kategorie';
    }
    case 'recurrence': {
      const series = source.recurrences.get(id);
      return series ? `Routine ${quoted(series.title)}` : 'eine gelöschte Routine';
    }
    case 'document': {
      const title = source.documentTitle(id);
      return title === undefined ? 'ein Dokument' : `Dokument ${quoted(title)}`;
    }
    case 'canvas': {
      const canvas = source.canvases.find((c) => c.id === id);
      return canvas ? `Pinnwand ${quoted(canvas.title)}` : 'eine gelöschte Pinnwand';
    }
    case 'settings':
      return 'Einstellungen';
    case 'recurrenceDay':
      return 'ein Tag einer Routine';
    case 'canvasCard':
      return 'eine Karte auf einer Pinnwand';
    case 'canvasEdge':
      return 'ein Pfeil auf einer Pinnwand';
    case 'itemDocument':
      return 'eine Verknüpfung mit einem Dokument';
    case 'asset':
      return 'ein Bild';
  }
}

/**
 * The held records as lines for „Nicht gespeichert“: in the order of ORDER (within a kind as held), each record once, at most
 * UNSAVED_NAMES_MAX lines – past that the last line is „und n weitere“. Empty when nothing waits. `bases` (by syncRecordKey):
 * memory's rows before the first held change of each record (R14-W1-B1) – with one, the line says what changed (R14-WN3-B2).
 */
export function unsavedNames(records: readonly HeldRecord[], source: UnsavedNameSource, bases: ReadonlyMap<string, unknown> = new Map()): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  const sorted = [...records].sort((a, b) => ORDER.indexOf(a.entity) - ORDER.indexOf(b.entity));
  for (const record of sorted) {
    const key = `${record.entity}|${record.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(lineOf(record, source, bases.get(syncRecordKey(record.entity, record.id))));
  }
  if (lines.length <= UNSAVED_NAMES_MAX) return lines;
  return [...lines.slice(0, UNSAVED_NAMES_MAX - 1), `und ${lines.length - (UNSAVED_NAMES_MAX - 1)} weitere`];
}
