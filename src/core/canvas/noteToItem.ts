// „Als Aufgabe anlegen …“ of a note card (r12c/p17c requirement 2; KONZEPT-LEINWAND §4 „Zwischen den Ansichten“): the note
// becomes a document (`kind: 'document'`, its own title = the first line, the text unchanged) that hangs on a new item, and the
// note's card is replaced by the item's card at the same place – one composed undo entry (C-E12: the item's existence patch in
// `patches`, the sections `documents`, `documentLinks`, `canvasCards`). This module computes the rows; the store creates the item
// (its sort key and the checks I1–I8) and writes everything in one transaction. Pure TypeScript, deterministic (clock and ids
// come in).
//
// The card id names the target 'doc' for notes and documents alike (cardRules.ts), so the note's cards on OTHER pinboards keep
// their ids and only change their kind to 'document' (in the same entry: undo makes them notes again).

import { CARD_SIZES, clampCardWidth } from './autoSize';
import { canvasCardId, type CardEdit } from './cardRules';
import { previewLines } from '../domain/markdownBlocks';
import type { CanvasCard, Document, DocumentSnapshot, Item, ItemDocument, Millis, SectionEdit } from '../domain/types';

/**
 * The title a note gives its task and its document: its own title, else its first non-empty line as plain text (Markdown marks
 * gone), whitespace collapsed, at most `max` characters (cut at a character, no ellipsis – a title is not a preview). '' for an
 * empty note.
 */
export function noteTaskTitle(note: Pick<Document, 'title' | 'markdown'>, max: number): string {
  const own = note.title.replace(/\s+/g, ' ').trim();
  const first = own || (previewLines(note.markdown, 1)[0] ?? '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(first);
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : first;
}

/** A document as its undo row carries it for a change of fields only (without the text: DocumentSnapshot). */
function snapshotOf(doc: Document): DocumentSnapshot {
  const { markdown: _markdown, ...rest } = doc;
  return rest;
}

export interface NoteToItemInput {
  /** The note as stored (kind 'note'). */
  note: Document;
  /** The note's card the action started from (it is replaced). */
  noteCard: CanvasCard;
  /** The note's cards on other pinboards (they stay and become document cards). */
  otherCards: readonly CanvasCard[];
  /** The new item (the store made it: id, column, week, sort key, title). */
  item: Item;
  /** Sort value of the link in the item's list (a new item: 0). */
  linkSort: number;
  at: Millis;
  /** r14-pw (E28 (2)): the write limit of an item card's width (cardWriteMaxWidth('item', …)) – the item card is a new card. */
  maxWidth: number;
}

export interface NoteToItemPlan {
  /** The document after the action (written whole). */
  document: Document;
  /** Its undo row: the fields before and after, without the text (the text does not change). */
  documentEdit: SectionEdit<DocumentSnapshot>;
  link: ItemDocument;
  /** The item's card at the note card's place. */
  itemCard: CanvasCard;
  /** Every card edit of the entry: the note card removed, the item card placed, the other cards as documents. */
  cardEdits: CardEdit[];
}

/**
 * The rows of „Als Aufgabe anlegen …“: the note becomes a document titled like its task (own title = the item's title; an empty
 * title stays derived), linked to the item; the item card takes the note card's top-left corner, its z (the place in the stack)
 * and its collapsed state, its width from the item card's least width up to the write limit `maxWidth` (r14-pw, E28 (2)); no
 * fixed height (an item card's height comes from its content).
 */
export function noteToItemPlan(input: NoteToItemInput): NoteToItemPlan {
  const { note, noteCard, item, at } = input;
  const revision = Math.max(at, note.updatedAt + 1);
  const document: Document = { ...note, kind: 'document', title: item.title, updatedAt: revision };
  const documentEdit: SectionEdit<DocumentSnapshot> = { id: note.id, before: snapshotOf(note), after: snapshotOf(document) };
  const link: ItemDocument = { itemId: item.id, documentId: note.id, sort: input.linkSort };
  const itemCard: CanvasCard = {
    id: canvasCardId(noteCard.canvasId, 'item', item.id),
    canvasId: noteCard.canvasId,
    kind: 'item',
    refId: item.id,
    x: noteCard.x,
    y: noteCard.y,
    width: noteCard.width >= CARD_SIZES.item.minWidth && noteCard.width <= input.maxWidth ? noteCard.width : clampCardWidth('item', noteCard.width, input.maxWidth),
    z: noteCard.z,
    collapsed: noteCard.collapsed,
    createdAt: at,
    updatedAt: at,
  };
  const cardEdits: CardEdit[] = [
    { id: noteCard.id, before: noteCard, after: null },
    { id: itemCard.id, before: null, after: itemCard },
    ...input.otherCards.filter((c) => c.id !== noteCard.id && c.kind === 'note').map((c): CardEdit => ({ id: c.id, before: c, after: { ...c, kind: 'document', updatedAt: Math.max(at, c.updatedAt + 1) } })),
  ];
  return { document, documentEdit, link, itemCard, cardEdits };
}
