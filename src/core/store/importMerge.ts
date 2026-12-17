// Import while a sync target is connected (r13-s1b requirement 4, DMG-14): "merge" instead of "replace everything", which would
// delete on every connected device what is not in the file. Merging by id: the younger `updatedAt` wins (equal: this device);
// a document whose text differs keeps the younger text with the older one below it as a conflict copy (appendConflictCopy).
// Records without a time stamp (time ranges, links) keep this device's version; a time range that would overlap does not come
// in (I7), but what lies in it does: r14-wn2 (R14-WSCH-B3) – items, sections and moved days go to the range it shares the most
// minutes with (rangeCounterpart), else they keep their day without a range; before, they were left out silently. Settings stay
// this device's. Pure TypeScript, deterministic – the label of a copy comes from the caller (local time).

import { appendConflictCopy } from '../domain/markdownTasks';
import { byItemThenLinkSort, byOrderThenId } from '../domain/order';
import { rangeCounterpart } from '../domain/rangeOverlap';
import type { CanvasCard, Document, Id, Item, ItemDocument, Millis } from '../domain/types';
import { validateCanvasCard, validateItem, validateTimeRangeSet } from '../domain/validate';
import type { ExportBundle } from './repository';

export interface ImportMergeStats {
  /** Records of the file that were new here. */
  added: number;
  /** Records here that the file's younger version replaced. */
  updated: number;
  /** Documents with a conflict copy. */
  copies: number;
  /** Records of the file that were left out (item without a valid place, card without its pinboard, link without its item). */
  skipped: number;
}

/**
 * The file's time ranges that overlap one here and did not come in (r14-wn2): range id → the range here that takes what lies in
 * it, undefined = none shares a minute (the items keep their day without a range).
 */
export type JoinedRanges = ReadonlyMap<Id, Id | undefined>;

/** `incoming` with every reference to a joined time range moved to its counterpart (or dropped when there is none). */
function placedInRanges(incoming: ExportBundle, joined: JoinedRanges): ExportBundle {
  if (joined.size === 0) return incoming;
  const moved = <T extends object, K extends keyof T>(record: T, key: K): T => {
    const from = record[key] as unknown;
    if (typeof from !== 'string' || !joined.has(from)) return record;
    const to = joined.get(from);
    const next = { ...record };
    if (to === undefined) delete next[key];
    else (next as Record<K, unknown>)[key] = to;
    return next;
  };
  return {
    ...incoming,
    items: incoming.items.map((it) => moved(it, 'timeRangeId')),
    recurrences: (incoming.recurrences ?? []).map((r) => moved(r, 'timeRangeId')),
    recurrenceDays: (incoming.recurrenceDays ?? []).map((d) => moved(d, 'movedTimeRangeId')),
  };
}

export type ConflictCopyLabel = (origin: 'local' | 'import', at: Millis) => string;

interface Stamped {
  id: Id;
  updatedAt: Millis;
}

/** By id: younger updatedAt wins, equal → local. */
function mergeStamped<T extends Stamped>(local: readonly T[], incoming: readonly T[], stats: ImportMergeStats): T[] {
  const out = new Map(local.map((r) => [r.id, r] as const));
  for (const r of incoming) {
    const mine = out.get(r.id);
    if (!mine) {
      out.set(r.id, r);
      stats.added++;
    } else if (r.updatedAt > mine.updatedAt && JSON.stringify(r) !== JSON.stringify(mine)) {
      out.set(r.id, r);
      stats.updated++;
    }
  }
  return [...out.values()];
}

function mergeDocuments(local: readonly Document[], incoming: readonly Document[], label: ConflictCopyLabel, stats: ImportMergeStats): Document[] {
  const out = new Map(local.map((d) => [d.id, d] as const));
  for (const d of incoming) {
    const mine = out.get(d.id);
    if (!mine) {
      out.set(d.id, d);
      stats.added++;
      continue;
    }
    const importWins = d.updatedAt > mine.updatedAt;
    const winner = importWins ? d : mine;
    const loser = importWins ? mine : d;
    if (winner.markdown === loser.markdown) {
      if (importWins && JSON.stringify(d) !== JSON.stringify(mine)) {
        out.set(d.id, d);
        stats.updated++;
      }
      continue;
    }
    const markdown = appendConflictCopy(winner.markdown, loser.markdown, label(importWins ? 'local' : 'import', loser.updatedAt));
    out.set(d.id, { ...winner, markdown, updatedAt: Math.max(winner.updatedAt, loser.updatedAt) });
    stats.copies++;
  }
  return [...out.values()];
}

/**
 * Local bundle + the file → the merged bundle (as a whole valid), what happened and the file's time ranges joined into one here
 * (`joined`, r14-wn2).
 */
export function mergeImportBundle(local: ExportBundle, file: ExportBundle, label: ConflictCopyLabel): { bundle: ExportBundle; stats: ImportMergeStats; joined: JoinedRanges } {
  const stats: ImportMergeStats = { added: 0, updated: 0, copies: 0, skipped: 0 };
  const columns = mergeStamped(local.columns, file.columns, stats).sort(byOrderThenId);

  // time ranges: this device's version on equal id; new ones only without overlap (I7) – an overlapping one is joined into the
  // range it shares the most minutes with, and what lies in it goes there (r14-wn2, R14-WSCH-B3: never left out)
  const timeRanges = [...local.timeRanges];
  const joined = new Map<Id, Id | undefined>();
  for (const r of file.timeRanges) {
    if (timeRanges.some((t) => t.id === r.id)) continue;
    if (validateTimeRangeSet([...timeRanges, r]).length) joined.set(r.id, rangeCounterpart(r, timeRanges));
    else {
      timeRanges.push(r);
      stats.added++;
    }
  }
  timeRanges.sort(byOrderThenId);
  const incoming = placedInRanges(file, joined);

  // items: younger wins; an item of the file that is invalid here stays out (counted), the local one stays
  const ctx = { columns, timeRanges };
  const localItems = new Map(local.items.map((i) => [i.id, i] as const));
  const items = new Map<Id, Item>(localItems);
  for (const it of incoming.items) {
    const mine = localItems.get(it.id);
    if (mine && !(it.updatedAt > mine.updatedAt)) continue;
    if (mine && JSON.stringify(it) === JSON.stringify(mine)) continue;
    if (validateItem(it, ctx).length) {
      stats.skipped++;
      continue;
    }
    items.set(it.id, it);
    if (mine) stats.updated++;
    else stats.added++;
  }

  const documents = mergeDocuments(local.documents, incoming.documents, label, stats);

  // links: union, this device's sort on equal pairs; only between items and documents of the result
  const itemIds = new Set(items.keys());
  const docIds = new Set(documents.map((d) => d.id));
  const key = (l: ItemDocument) => `${l.itemId}|${l.documentId}`;
  const links = new Map(local.itemDocuments.map((l) => [key(l), l] as const));
  for (const l of incoming.itemDocuments) {
    if (links.has(key(l))) continue;
    if (!itemIds.has(l.itemId) || !docIds.has(l.documentId)) {
      stats.skipped++;
      continue;
    }
    links.set(key(l), l);
    stats.added++;
  }

  const canvases = mergeStamped(local.canvases, incoming.canvases, stats).sort(byOrderThenId);
  const columnIds = new Set(columns.map((c) => c.id));
  const canvasIds = new Set(canvases.map((c) => c.id));
  const localCards = new Map(local.canvasCards.map((c) => [c.id, c] as const));
  const cards = new Map<Id, CanvasCard>(localCards);
  for (const c of incoming.canvasCards) {
    const mine = localCards.get(c.id);
    if (mine && !(c.updatedAt > mine.updatedAt)) continue;
    if (mine && JSON.stringify(c) === JSON.stringify(mine)) continue;
    if (validateCanvasCard(c, { canvasIds }).length) {
      stats.skipped++;
      continue;
    }
    cards.set(c.id, c);
    if (mine) stats.updated++;
    else stats.added++;
  }

  const byId = <T extends { id: Id }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    bundle: {
      ...local,
      columns,
      timeRanges,
      items: [...items.values()].sort(byId),
      documents: documents.sort(byId),
      itemDocuments: [...links.values()].sort(byItemThenLinkSort),
      canvases,
      canvasCards: [...cards.values()].sort(byId),
      // r13-s6: media records by id (the content hash: the same id is the same picture), the younger alt text wins
      assets: mergeStamped(local.assets ?? [], incoming.assets ?? [], stats).sort(byId),
      // r13-u5w1 (data stage v6): by id, the younger wins; a section of the file whose column is not in the result, and a
      // connection whose pinboard is not, stay out (counted as skipped); day entries and labels by themselves
      labels: mergeStamped(local.labels ?? [], incoming.labels ?? [], stats).sort(byOrderThenId),
      recurrences: mergeStamped(local.recurrences ?? [], withinOrSkipped(incoming.recurrences ?? [], (r) => columnIds.has(r.columnId), stats), stats).sort(byId),
      recurrenceDays: mergeStamped(local.recurrenceDays ?? [], incoming.recurrenceDays ?? [], stats).sort(byId),
      canvasEdges: mergeStamped(local.canvasEdges ?? [], withinOrSkipped(incoming.canvasEdges ?? [], (e) => canvasIds.has(e.canvasId), stats), stats).sort(byId),
    },
    stats,
    joined,
  };
}

/** The records of the file that keep allows; the others are counted as skipped. */
function withinOrSkipped<T>(list: readonly T[], keep: (t: T) => boolean, stats: ImportMergeStats): T[] {
  const out = list.filter(keep);
  stats.skipped += list.length - out.length;
  return out;
}
