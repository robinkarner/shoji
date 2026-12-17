// Field-wise writes (r14-w1, Auftrag runde14-1.1-web-betrieb W1-2 and W1-4; Befund MT-1): two tabs of the web app share one
// database, each with its own memory. A tab that put a whole row from its memory would write back what the other tab changed
// since it read. So a change writes only the fields it changed – laid on the row as the database holds it now, read in the same
// transaction – and an undo or redo (`guarded`) only the fields whose stored value is still the one the entry left: a field the
// other tab changed since keeps that tab's value. Pure functions without Dexie; the repositories call them inside their
// transactions (tests/unit/rowMerge.test.ts).

import type { Id } from '../domain/types';

/**
 * The revision field of a row: written along with the row's other fields, never alone – the written row's value, as the whole
 * write before W1 did (an undo puts the entry's revision back; memory holds the same, so tab and database stay alike).
 */
export const REVISION_FIELD = 'updatedAt';

/**
 * How a set writes rows that already exist (W1-2): `before` – memory's rows before the change, by id (the base each written
 * row is compared with); `guarded` – an undo or a redo (W1-4). Without both a row is put whole, as before W1.
 */
export interface RowWrite<T> {
  before?: readonly T[];
  guarded?: boolean;
}

/**
 * How an undo or a redo removes rows (WN1, RV-W1-2, W1-4): `guard` – the rows as the entry left them, by id; a row whose stored
 * fields are no longer its guard's stays as another tab changed it (reported `skipped`). Without a guard a row is removed as
 * before (an action, a sync).
 */
export interface RemoveWrite<T> {
  guard?: readonly T[];
  /**
   * R14-WN1-B2 (items): the links of the removed rows the entry knows (as it left them) – with `guard`, a row with a stored link
   * not among them stays: removing it would take along a link another tab made since (`skipped`).
   */
  links?: readonly { itemId: Id; documentId: Id }[];
}

/**
 * R14-WN1-B2: the parents of `children` with a child not in `own` – children are rows that go along when their parent goes (a
 * pinboard's cards and connections, an item's links), `own` the keys of the children the entry removes itself. An undo or a redo
 * leaves such a parent (W1-4): removing it would take a child along that another tab added since.
 */
export function parentsWithForeignChildren(children: readonly { parent: Id; key: string }[], own: ReadonlySet<string>): Set<Id> {
  return new Set(children.filter((c) => !own.has(c.key)).map((c) => c.parent));
}

/**
 * The ids to remove of `ids` (WN1): those without a guard row, those stored no more, and those whose stored row is still their guard
 * row (sameRow); `kept` – the rest, another tab changed them since the entry.
 */
export function removableIds<T extends { id: Id }>(ids: readonly Id[], guard: ReadonlyMap<Id, T>, stored: ReadonlyMap<Id, T>): { remove: Id[]; kept: Id[] } {
  const remove: Id[] = [];
  const kept: Id[] = [];
  for (const id of ids) {
    const base = guard.get(id);
    const row = stored.get(id);
    if (base && row && !sameRow(row, base)) kept.push(id);
    else remove.push(id);
  }
  return { remove, kept };
}

/**
 * Memory's rows of an undo or a redo (WN1, RV-W1-6): what the guarded write will store, worked out on memory's rows – a row is put
 * only where memory still shows its base field by field (a field another tab changed, which memory shows already, stays), a row is
 * removed only while memory shows it as its base. So memory never shows for a moment what the database will not hold. `put`: the
 * rows to set in memory; `remove`: the ids to take out; `skipped` (R14-WN1-B3): something stays as memory shows it changed since
 * (the toast says so before the database's report).
 */
export function guardedMemoryRows<T extends { id: Id }>(memory: ReadonlyMap<Id, T>, puts: readonly T[], bases: ReadonlyMap<Id, T>, removals: readonly Id[] = []): { put: T[]; remove: Id[]; skipped: boolean } {
  const put: T[] = [];
  let skipped = false;
  for (const row of puts) {
    const out = rowToStore(memory.get(row.id), bases.get(row.id), row, true);
    if (out.write) put.push(out.write);
    if (out.skipped) skipped = true;
  }
  const { remove, kept } = removableIds(removals, bases, memory);
  return { put, remove: remove.filter((id) => memory.has(id)), skipped: skipped || kept.length > 0 };
}

/**
 * R14-WN1-B4 (RV-W1-6): the keys of an undo's or a redo's settings `patch` that memory takes – those memory (`current`) still shows
 * as the entry left them (`base`), as settingsToStore does guarded on the stored settings. `skipped`: a key stays as memory shows it
 * changed since (neither the entry's value nor the target).
 */
export function guardedSettingsPatch<T extends object>(current: T, base: Partial<T>, patch: Partial<T>): { patch: Partial<T>; skipped: boolean } {
  const cur = current as Record<string, unknown>;
  const was = base as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  let skipped = false;
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    // a key the entry does not change is not written (settingsToStore) – memory keeps what it shows
    if (sameValue(was[k], v)) continue;
    if (sameValue(cur[k], was[k])) out[k] = v;
    else if (!sameValue(cur[k], v)) skipped = true;
  }
  return { patch: out as Partial<T>, skipped };
}

/** Equal stored values: deep, an absent field and null alike (the undo log stores an absent patch field as null). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || a === null || b === undefined || b === null) return (a === undefined || a === null) && (b === undefined || b === null);
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const list = b as unknown[];
    return a.length === list.length && a.every((v, i) => sameValue(v, list[i]));
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!sameValue(x[k], y[k])) return false;
  return true;
}

/** Two rows with the same fields, the revision left out (a row stored already as written keeps its own revision). */
export function sameRow(a: object, b: object): boolean {
  const { [REVISION_FIELD]: _a, ...x } = a as Record<string, unknown>;
  const { [REVISION_FIELD]: _b, ...y } = b as Record<string, unknown>;
  return sameValue(x, y);
}

/**
 * The fields `row` changes against `base`, laid on `current` (the stored row): a field changed here wins (the later write), every
 * other field keeps its stored value. `guarded` (undo, redo): a changed field only where the stored value is still `base`'s – one
 * the other tab changed since stays. The revision goes along with the other fields (the row's). undefined: nothing to write
 * (no field changes the stored row).
 */
export function mergeRow<T extends object>(current: T, base: T, row: T, guarded = false): T | undefined {
  const cur = current as Record<string, unknown>;
  const was = base as Record<string, unknown>;
  const next = row as Record<string, unknown>;
  const out: Record<string, unknown> = { ...cur };
  let changed = false;
  for (const k of new Set([...Object.keys(was), ...Object.keys(next)])) {
    if (k === REVISION_FIELD || sameValue(was[k], next[k])) continue;
    if (guarded && !sameValue(cur[k], was[k])) continue;
    if (sameValue(cur[k], next[k])) continue;
    if (next[k] === undefined) delete out[k];
    else out[k] = next[k];
    changed = true;
  }
  if (!changed) return undefined;
  if (next[REVISION_FIELD] !== undefined) out[REVISION_FIELD] = next[REVISION_FIELD];
  return out as T;
}

/**
 * The row to store for `row` (W1-2, W1-4): with a base field by field on the stored row (none stored: nothing – the other tab
 * removed it, as an item patch skips an unknown item); without a base it is new: put whole, guarded (an undo bringing back a
 * removed row) only while none is stored. `stored`: the row the database holds after the write (for `differs`); `skipped`
 * (R14-W1-B4): guarded, something of the row stays as another tab left it (guardSkips, a row gone, a row stored already).
 */
export function rowToStore<T extends object>(current: T | undefined, base: T | undefined, row: T, guarded: boolean): { write?: T; stored?: T; skipped?: boolean } {
  if (base) {
    // R14-W1-B4 (`skipped`): guarded, the row another tab removed or a field it changed since
    if (!current) return guarded ? { skipped: true } : {};
    const write = mergeRow(current, base, row, guarded);
    return { write, stored: write ?? current, ...(guarded && guardSkips(current, base, row) ? { skipped: true } : {}) };
  }
  if (guarded && current) return { stored: current, ...(sameRow(current, row) ? {} : { skipped: true }) };
  return { write: row, stored: row };
}

/**
 * An item patch on the stored item, guarded (undo, redo – W1-4): only the fields of `after` whose stored value is still `before`'s
 * (the revision along with them). `dropped`: a field the other tab changed since stays as it is.
 */
export function guardedPatch<T extends object>(current: T, before: Partial<T>, after: Partial<T>): { after: Partial<T>; dropped: boolean } {
  const cur = current as Record<string, unknown>;
  const was = before as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  let dropped = false;
  let fields = 0;
  for (const [k, v] of Object.entries(after as Record<string, unknown>)) {
    if (k === REVISION_FIELD) continue;
    if (!sameValue(cur[k], was[k])) {
      dropped = true;
      continue;
    }
    kept[k] = v;
    fields += 1;
  }
  const revision = (after as Record<string, unknown>)[REVISION_FIELD];
  if (fields > 0 && revision !== undefined) kept[REVISION_FIELD] = revision;
  return { after: kept as Partial<T>, dropped };
}

/**
 * R14-W1-B4: whether an undo or a redo (guarded) leaves a field it would change as another tab set it – stored now neither the
 * entry's value (`base`) nor the target: the guard skipped it. A field already at the target is no skip.
 */
export function guardSkips(current: object, base: object, target: object): boolean {
  const cur = current as Record<string, unknown>;
  const was = base as Record<string, unknown>;
  const next = target as Record<string, unknown>;
  for (const k of new Set([...Object.keys(was), ...Object.keys(next)])) {
    if (k === REVISION_FIELD || sameValue(was[k], next[k])) continue;
    if (!sameValue(cur[k], was[k]) && !sameValue(cur[k], next[k])) return true;
  }
  return false;
}

/** The base rows of section edits (memory's rows before an action; `before` null = a new row, no base). */
export function basesOf<T>(edits: readonly { before: T | null }[] | undefined): T[] {
  return (edits ?? []).flatMap((e) => (e.before ? [e.before] : []));
}

/** The rows of `list` by id (the bases of a set). */
export function byId<T extends { id: Id }>(list: readonly T[] | undefined): Map<Id, T> {
  return new Map((list ?? []).map((row) => [row.id, row] as const));
}
