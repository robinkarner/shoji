// Documents as objects of their own (r12c/p15b; Konzept §15, Robin N001 „mehrere files sogar pro aufgabe … zwischen den
// aufgaben verteilt oder ausgewählt werden“): limits, the derived row of the library index (metaOf, displayTitle), the key of a
// link and how an undo section row of a document is applied (documentEditOutcome). Pure TypeScript.

import { DOCUMENT_MAX_BYTES } from './limits';
import { appendConflictCopy } from './markdownTasks';
import { previewLines, utf8Size } from './markdownBlocks';
import { encodePreview, previewRowsOf } from './markdownPreview';
import { byLinkSort } from './order';
import { plural } from './plural';
import type { Document, DocumentKind, DocumentMeta, DocumentSnapshot, Id, ItemDocument, Millis, SectionEdit } from './types';

/** Largest text of a document in UTF-8 bytes (Konzept §15: 200 kB; kB = 1000 bytes, as the size display shows it). */
export const DOCUMENT_SIZE = DOCUMENT_MAX_BYTES; // single source: limits.ts
/** Longest display title in characters (code points). */
export const DISPLAY_TITLE_MAX = 80;
/** Display title of a document without own title and without text. */
export const UNTITLED = 'Ohne Titel';
/** Kind of a document that does not say it (old exports, sync records, rows before the v3 upgrade). */
export const DEFAULT_DOCUMENT_KIND: DocumentKind = 'document';

/**
 * Title to show (library, card head, picker, chips): the own title, else the first non-empty line of the plain text (at most
 * DISPLAY_TITLE_MAX characters, cut with „…“), else „Ohne Titel“. Derived – never stored, never synced.
 */
export function displayTitle(doc: Pick<Document, 'title' | 'markdown'>): string {
  const own = doc.title.trim();
  if (own) return own;
  const [first] = previewLines(doc.markdown, 1);
  if (!first) return UNTITLED;
  const chars = Array.from(first);
  return chars.length > DISPLAY_TITLE_MAX ? `${chars.slice(0, DISPLAY_TITLE_MAX - 1).join('').trimEnd()}…` : first;
}

/** The row of `document_meta` for a document – written in the same transaction as the document itself (r12c/p15b req. 2). */
export function metaOf(doc: Document): DocumentMeta {
  const meta: DocumentMeta = {
    id: doc.id,
    title: displayTitle(doc),
    ownTitle: doc.title,
    kind: doc.kind ?? DEFAULT_DOCUMENT_KIND,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    size: utf8Size(doc.markdown),
    // the rows with their marks (r12fs/fs10, META_FORMAT 2): read once per save, decoded by cards and library rows
    preview: encodePreview(previewRowsOf(doc.markdown)),
  };
  if (doc.colorKey !== undefined) meta.colorKey = doc.colorKey;
  return meta;
}

/**
 * The document a text save writes, rebuilt from its index row instead of read from the database (a save reads no document,
 * r12c/p15b acceptance „Aufwand statt Zeit“). Every stored field of a document except its text is in the row.
 */
export function documentFromMeta(meta: DocumentMeta, markdown: string, updatedAt: Millis): Document {
  const doc: Document = { id: meta.id, title: meta.ownTitle, markdown, kind: meta.kind, createdAt: meta.createdAt, updatedAt };
  if (meta.colorKey !== undefined) doc.colorKey = meta.colorKey;
  return doc;
}

/** The stored fields of a document but its text, from its index row (undo snapshot of a rename or a recolour). */
export function snapshotOfMeta(meta: DocumentMeta): DocumentSnapshot {
  const snap: DocumentSnapshot = { id: meta.id, title: meta.ownTitle, kind: meta.kind, createdAt: meta.createdAt, updatedAt: meta.updatedAt };
  if (meta.colorKey !== undefined) snap.colorKey = meta.colorKey;
  return snap;
}

/** Key of a link (item, document) – the same text as the sync record id of the link (linkId in src/core/sync/schema.ts). */
export function documentLinkKey(link: Pick<ItemDocument, 'itemId' | 'documentId'>): string {
  return `${link.itemId}|${link.documentId}`;
}

/** What applying one documents section row does to the stored document (documentEditOutcome). */
export interface DocumentEditOutcome {
  /** Document to write; absent = nothing to write. */
  put?: Document;
  /** Remove the document (and its links). */
  remove?: true;
  /** The text was changed elsewhere in between (sync, import): the target text stands as a conflict copy below it. */
  conflict?: true;
}

interface EditContext {
  /** Revision for a written document (newer than the stored one). */
  at: Millis;
  /** The stored revision was written by this app session (C-E14): a differing text is ours, never a conflict. */
  ownRevision: boolean;
  /** Origin of a conflict copy („dieses Gerät, 2026-10-09 14:30“). */
  conflictLabel: string;
}

const EDIT_FIELDS: readonly (keyof Omit<Document, 'id' | 'updatedAt' | 'markdown'>)[] = ['title', 'kind', 'colorKey', 'createdAt'];

/**
 * Undo or redo of one documents section row (C-E12 (1), r12c/p15b) against the stored document `current`:
 * - target null (undo of „created“, redo of „removed“): remove it, if it is still there;
 * - source null (undo of „removed“, redo of „created“): bring the whole row back as it was; is a document of that id there
 *   again (sync), its fields are set and the text follows the rule below;
 * - both: only the fields that differ between before and after are set, the rest of the current document stays (a later
 *   rename survives the undo of a recolour); a document removed meanwhile is skipped. The text is set when the stored text is
 *   still the source text or a revision of this app session – otherwise (changed by a sync) the stored text stays and the
 *   target text stands as a conflict copy below it: nothing is overwritten silently (Konzept §14).
 */
export function documentEditOutcome(current: Document | undefined, edit: SectionEdit<DocumentSnapshot>, direction: 'undo' | 'redo', ctx: EditContext): DocumentEditOutcome {
  const target = direction === 'undo' ? edit.before : edit.after;
  const source = direction === 'undo' ? edit.after : edit.before;
  if (!target) return current ? { remove: true } : {};
  if (!source && !current) {
    return target.markdown === undefined ? {} : { put: { ...target, markdown: target.markdown } };
  }
  if (!current) return {};
  const from: Partial<DocumentSnapshot> = source ?? {};
  const next: Document = { ...current };
  let changed = false;
  for (const key of EDIT_FIELDS) {
    if (source && target[key] === from[key]) continue;
    if (target[key] === current[key]) continue;
    if (target[key] === undefined) delete next[key];
    else Object.assign(next, { [key]: target[key] });
    changed = true;
  }
  let conflict = false;
  if (target.markdown !== undefined && (!source || target.markdown !== from.markdown) && target.markdown !== current.markdown) {
    if (current.markdown === from.markdown || ctx.ownRevision) next.markdown = target.markdown;
    else {
      next.markdown = appendConflictCopy(current.markdown, target.markdown, ctx.conflictLabel);
      conflict = true;
    }
    changed = true;
  }
  if (!changed) return {};
  next.updatedAt = ctx.at;
  return conflict ? { put: next, conflict: true } : { put: next };
}

/** Links in their order: sort, then document id for equal sorts. */
export function sortedLinks(links: readonly ItemDocument[]): ItemDocument[] {
  return [...links].sort(byLinkSort);
}

/** Links grouped per item, each list in its order (the store's `docLinks`). */
export type LinksByItem = ReadonlyMap<Id, readonly ItemDocument[]>;

/** Every link grouped per item (sortedLinks per list). */
export function groupLinks(links: readonly ItemDocument[]): Map<Id, readonly ItemDocument[]> {
  const out = new Map<Id, ItemDocument[]>();
  for (const l of links) out.set(l.itemId, [...(out.get(l.itemId) ?? []), l]);
  for (const [itemId, list] of out) out.set(itemId, sortedLinks(list));
  return out;
}

/**
 * `map` with `remove` taken out and `put` written (a link of the same pair is replaced); only the touched items get a new list,
 * every other list keeps its identity (narrow subscriptions, L-04). Unchanged input → the same map.
 */
export function withLinks(map: LinksByItem, put: readonly ItemDocument[], remove: readonly Pick<ItemDocument, 'itemId' | 'documentId'>[]): LinksByItem {
  if (put.length === 0 && remove.length === 0) return map;
  const touched = new Map<Id, ItemDocument[]>();
  const listOf = (itemId: Id) => {
    let list = touched.get(itemId);
    if (!list) {
      list = [...(map.get(itemId) ?? [])];
      touched.set(itemId, list);
    }
    return list;
  };
  for (const r of remove) {
    const list = listOf(r.itemId);
    const i = list.findIndex((l) => l.documentId === r.documentId);
    if (i >= 0) list.splice(i, 1);
  }
  for (const p of put) {
    const list = listOf(p.itemId);
    const i = list.findIndex((l) => l.documentId === p.documentId);
    if (i >= 0) list[i] = p;
    else list.push(p);
  }
  const out = new Map(map);
  for (const [itemId, list] of touched) {
    if (list.length) out.set(itemId, sortedLinks(list));
    else out.delete(itemId);
  }
  return out;
}

/** `map` without the links of `itemIds` (the items are gone). */
export function withoutItemLinks(map: LinksByItem, itemIds: readonly Id[]): LinksByItem {
  if (!itemIds.some((id) => map.has(id))) return map;
  const out = new Map(map);
  for (const id of itemIds) out.delete(id);
  return out;
}

/** Links of one document, over all items. */
export function linksOfDocument(map: LinksByItem, documentId: Id): ItemDocument[] {
  const out: ItemDocument[] = [];
  for (const list of map.values()) for (const l of list) if (l.documentId === documentId) out.push(l);
  return out;
}

/** `map` without every link of `documentIds` (the documents are gone). */
export function withoutDocumentLinks(map: LinksByItem, documentIds: readonly Id[]): LinksByItem {
  const ids = new Set(documentIds);
  const remove: ItemDocument[] = [];
  for (const list of map.values()) for (const l of list) if (ids.has(l.documentId)) remove.push(l);
  return withLinks(map, [], remove);
}

/**
 * What the cards subscribe to (r12c/p16b1 requirement 2; 15b Anf. 3 „Schmale Abos“): the number of documents per item and the
 * items that have any. Both derived from the links; `prev` keeps its identity where nothing changed – `counts` when no count
 * changes (a reorder), `items` when no item gains its first or loses its last document (the board's card heights hang on it:
 * the meta line with the paperclip, never more).
 */
export interface LinkCounts {
  counts: ReadonlyMap<Id, number>;
  items: ReadonlySet<Id>;
}

export function linkCounts(links: LinksByItem, prev?: LinkCounts): LinkCounts {
  const counts = new Map<Id, number>();
  for (const [itemId, list] of links) if (list.length > 0) counts.set(itemId, list.length);
  if (!prev) return { counts, items: new Set(counts.keys()) };
  const sameCounts = counts.size === prev.counts.size && [...counts].every(([id, n]) => prev.counts.get(id) === n);
  if (sameCounts) return prev;
  const sameItems = counts.size === prev.items.size && [...counts.keys()].every((id) => prev.items.has(id));
  return { counts, items: sameItems ? prev.items : new Set(counts.keys()) };
}

/**
 * Items whose card gets its meta line from the paperclip alone (P16B1-B1): with documents, without a date. A dated card shows its
 * meta line anyway, so its first document never changes a card height – the board reads this set, not every item with
 * documents. `prev` comes back while the set is the same, so the board renders only when such a card gains or loses the line.
 */
export function clipOnlyItems(docItems: ReadonlySet<Id>, hasDate: (id: Id) => boolean, prev?: ReadonlySet<Id>): ReadonlySet<Id> {
  const out = new Set<Id>();
  for (const id of docItems) if (!hasDate(id)) out.add(id);
  if (prev && prev.size === out.size && [...out].every((id) => prev.has(id))) return prev;
  return out;
}

/** Sort value for a document appended to an item's list. */
export function nextLinkSort(links: readonly Pick<ItemDocument, 'sort'>[]): number {
  return links.reduce((max, l) => Math.max(max, l.sort + 1), 0);
}

/**
 * The one deletion rule for documents (r12c/p16a requirement 3; Konzept §15 „ein Dokument ohne Verknüpfung wird nie still
 * gelöscht“ – it lands in the library; deleting it from there is the user's own step): a document on no item and no pinboard goes
 * with an undo toast only; one that hangs on items or lies on pinboards asks first and names how many, like the time range
 * warning (V068): „Hängt an 2 Aufgaben und liegt auf 1 Pinnwand – trotzdem löschen?“. undefined: no question.
 */
export function deleteDocumentPrompt(items: number, canvases = 0): string | undefined {
  const onItems = items > 0 ? `an ${plural(items, 'Aufgabe', 'Aufgaben')}` : '';
  const onCanvases = canvases > 0 ? `auf ${plural(canvases, 'Pinnwand', 'Pinnwänden')}` : '';
  if (!onItems && !onCanvases) return undefined;
  const parts = onItems && onCanvases ? `Hängt ${onItems} und liegt ${onCanvases}` : onItems ? `Hängt ${onItems}` : `Liegt ${onCanvases}`;
  return `${parts} – trotzdem löschen?`;
}

/** Suffix of a duplicated document's title. */
export const COPY_SUFFIX = ' (Kopie)';

/**
 * Title of a copy (r12c/p16a requirement 3, Strg/Cmd+D): the display title with „(Kopie)“, at most `max` characters – a copy
 * carries an own title, so it is told apart from its original in the list at once, also where the original's title is derived.
 */
export function copyTitle(displayed: string, max: number): string {
  const chars = Array.from(displayed);
  const room = max - COPY_SUFFIX.length;
  const base = chars.length > room ? `${chars.slice(0, room - 1).join('').trimEnd()}…` : displayed;
  return `${base}${COPY_SUFFIX}`;
}

/**
 * The order of an item's documents after moving `docId` one place towards the start (-1) or the end (+1) – the chip menu's
 * arrows (r12c/p16b1 requirement 1, reorderItemDocuments). undefined: already at that end, or not in the list.
 */
export function movedInOrder(ids: readonly Id[], docId: Id, step: -1 | 1): Id[] | undefined {
  const i = ids.indexOf(docId);
  const j = i + step;
  if (i < 0 || j < 0 || j >= ids.length) return undefined;
  const out = [...ids];
  out[i] = ids[j];
  out[j] = docId;
  return out;
}

/**
 * Tooltip and spoken name of a card's paperclip (r12c/p16b1 requirement 2): how many documents, then their titles in order, one
 * per line – „2 Dokumente: Packliste, Route“ read as „2 Dokumente:\nPackliste\nRoute“.
 */
export function attachedLabel(titles: readonly string[]): string {
  const head = plural(titles.length, 'Dokument', 'Dokumente');
  return titles.length ? `${head}:\n${titles.join('\n')}` : head;
}

/**
 * The target pill of a document chip dragged onto a card (r12c/p16b2, Paket 16b Anf. 3): „An „Titel“ anhängen“; a card that
 * carries the document already takes nothing – „Hängt schon an „Titel““ (the drop there does nothing). The title is cut to
 * `max` characters with „…“ (code points; a pill is one line).
 */
export function docDropLabel(title: string, already: boolean, max = 40, move = false): string {
  const shown = pillTitle(title, max);
  if (already) return `Hängt schon an „${shown}“`;
  // with Alt the document leaves the task of the details and hangs on this one only (Anf. 3: „… verschieben“ mit Alt)
  return move ? `Nach „${shown}“ verschieben` : `An „${shown}“ anhängen`;
}

/** A title for a one-line pill: trimmed, „Ohne Titel“ when empty, cut to `max` code points with „…“. */
function pillTitle(title: string, max: number): string {
  const chars = Array.from(title.trim() || 'Ohne Titel');
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
}

/**
 * The target pill of a card dragged with Shift onto another card (r12c/p16b2, Paket 16b Anf. 5; Konzept §15 „Kasterl auf Kasterl
 * ziehen (Board) mit gehaltenem Umschalter | übernimmt alle Dokumente des Quell-Kasterls“): „Dokumente an „Titel“ übernehmen“
 * (one document: „Dokument …“); `adds` = how many the target does not carry yet – 0: „„Titel“ hat diese Dokumente schon“ (the
 * drop there does nothing). `total` = the source's documents (the singular of the 0 case).
 */
export function docTakeLabel(title: string, adds: number, total: number, max = 40): string {
  const shown = pillTitle(title, max);
  if (adds <= 0) return total === 1 ? `„${shown}“ hat das Dokument schon` : `„${shown}“ hat diese Dokumente schon`;
  return adds === 1 ? `Dokument an „${shown}“ übernehmen` : `Dokumente an „${shown}“ übernehmen`;
}

/**
 * Moving a document from one task to another (r12c/p16b2 Anf. 3, the chip released with Alt): the link on `from` goes, a link
 * on `to` is appended at the end of its list – one undo entry with both (C-E12). null when there is nothing to move: the
 * document does not hang on `from`, hangs on `to` already, or both are the same task.
 */
export function moveLinkPlan(links: LinksByItem, from: Id, to: Id, documentId: Id): { remove: ItemDocument; put: ItemDocument } | null {
  if (from === to) return null;
  const remove = (links.get(from) ?? []).find((l) => l.documentId === documentId);
  const target = links.get(to) ?? [];
  if (!remove || target.some((l) => l.documentId === documentId)) return null;
  return { remove, put: { itemId: to, documentId, sort: nextLinkSort(target) } };
}

/**
 * Taking over a task's documents onto another (r12c/p16b2 Anf. 5, Shift-drop; n:m, never copies): the source's documents in its
 * order that the target does not carry yet, appended after the target's own in that order. Empty: nothing to take.
 */
export function adoptLinkPlan(links: LinksByItem, source: Id, target: Id): ItemDocument[] {
  if (source === target) return [];
  const own = links.get(target) ?? [];
  const has = new Set(own.map((l) => l.documentId));
  let sort = nextLinkSort(own);
  const out: ItemDocument[] = [];
  for (const l of sortedLinks(links.get(source) ?? [])) {
    if (has.has(l.documentId)) continue;
    out.push({ itemId: target, documentId: l.documentId, sort: sort++ });
  }
  return out;
}

/** Index rows in display order of the library: newest revision first, then id (stable). */
export function compareMetaByRecency(a: Pick<DocumentMeta, 'id' | 'updatedAt'>, b: Pick<DocumentMeta, 'id' | 'updatedAt'>): number {
  return b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
