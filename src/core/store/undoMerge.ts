// One toast, one undo (r14-gl9, Auftrag runde14-1.1-grundlagen Paket GL9 requirement 2, GPV10): the first title of an item just
// created – before any other action – goes into the entry of its creation instead of an entry „Titel geändert“ of its own. Before,
// creating and naming made two entries (and two toasts): „Aufgabe angelegt“, then „Titel geändert“; one Strg+Z left „Neue Aufgabe“
// standing. The store (appStore stageAction) asks this rule; it is the only place it lives. Pure TypeScript, deterministic.

import { freshTitleUntouched } from '../domain/itemKind';
import type { Id, Item, Patch, UndoEntry } from '../domain/types';

/** The fields a title change carries (updatedAt is stamped by the write). */
const TITLE_FIELDS: ReadonlySet<string> = new Set<keyof Item>(['title', 'updatedAt']);

/**
 * The creation entry with the item's first title in it: when `creation` created `itemId` (its existence patch) with the title a new
 * item starts with („Neue Aufgabe“, „Neuer Termin“ – freshTitle: it waits for its name) and `patches` change nothing but that
 * item's title. undefined otherwise – created with a name already, another item along, another field (a date, a column, a note).
 * The merged entry keeps the creation's id, label and view: its toast „… angelegt“ and its „Rückgängig“ stay the ones that stand;
 * undo removes the item, redo brings it back with the title.
 */
export function mergeFirstTitle(creation: UndoEntry, itemId: Id, patches: readonly Patch[], at: number): UndoEntry | undefined {
  if (patches.length === 0) return undefined;
  const index = creation.patches.findIndex((p) => p.itemId === itemId && 'id' in p.after && p.after.id === itemId);
  if (index < 0) return undefined;
  const { title: made, kind } = creation.patches[index].after;
  if (made === undefined || !freshTitleUntouched({ title: made, kind })) return undefined;
  let title: string | undefined;
  for (const p of patches) {
    if (p.itemId !== itemId) return undefined;
    const keys = Object.keys(p.after);
    if (keys.length === 0 || !keys.every((k) => TITLE_FIELDS.has(k)) || typeof p.after.title !== 'string') return undefined;
    title = p.after.title;
  }
  const patch = creation.patches[index];
  const merged = [...creation.patches];
  merged[index] = { ...patch, after: { ...patch.after, title, updatedAt: at } };
  return { ...creation, patches: merged };
}
