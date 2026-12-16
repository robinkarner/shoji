// Week items a sync must not take away or overwrite (r13-u5w1, R13-U5W1-B1; W-E9 „ein berührtes bleibt“). Two devices derive the
// same week items (same ids, W-E1) without knowing of each other; the merge then decides by the younger stamp, and a tombstone
// beats every field change (src/core/sync/merge.ts). That would lose what a person wrote in three cases:
// 1. weekPlan on one device removes an untouched week item of a week that is no longer due, while the other device touched it (a
//    check, a note, a move of its own) – the removal would win;
// 2. weekPlan on one device creates a week item later than the other device created and touched the same item – the younger
//    create, untouched, would overwrite the note or the check;
// 3. both devices created the same week item and each touched it before they met (a check here, a note there) – each sends the
//    whole record, and the younger one would drop the other's check or note.
// So the device whose own change meets such a removal, bare create or concurrent create keeps its item – in case 3 joined with
// the other's: its note or check added where the other's lacks one – and leaves it out of its sync base. Its next run sends the
// item as a put, younger than the other device's, and every device has it with everything a person wrote; touched now, weekPlan
// keeps it there (W-E9). For a removal this holds even when a person removed the item on the other device at that moment: for a
// week item the change wins over the concurrent removal – nothing a person wrote is lost silently. Two touched versions of an
// item both devices already shared meet by the merge's rules (the younger wins). Ordinary items keep the rules of the merge.
// Pure TypeScript, deterministic.

import type { Id, Item } from '../domain/types';
import { isRecurring } from './ids';

/** A week item this device keeps against a sync result: the version to keep here and to send again. */
export interface KeptWeekItem {
  id: Id;
  item: Item;
}

/** Fields weekPlan writes by itself (the title comes from the series), every write sets, or each device sets when it creates. */
const NOT_A_PERSONS_CHANGE: ReadonlySet<string> = new Set(['title', 'updatedAt', 'createdAt']);

/** Do two versions of an item differ in a field a person changes? */
function differsByPerson(a: Item, b: Item): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (NOT_A_PERSONS_CHANGE.has(key)) continue;
    if (JSON.stringify((a as unknown as Record<string, unknown>)[key] ?? null) !== JSON.stringify((b as unknown as Record<string, unknown>)[key] ?? null)) return true;
  }
  return false;
}

const hasNote = (i: Item) => i.note !== undefined && i.note.trim() !== '';

/** Does the item carry what a person wrote – a note or a check? (an item new since the last sync is judged by this) */
const carriesContent = (i: Item) => hasNote(i) || i.doneAt !== undefined;

/** Was the item never changed since it was created (a bare create, as weekPlan writes it)? */
const bareCreate = (i: Item) => i.updatedAt === i.createdAt;

/** Has this device changed its version of the item since the last sync (or, new since then, touched it)? */
function changedHere(mine: Item, was: Item | undefined): boolean {
  return was ? differsByPerson(was, mine) : carriesContent(mine) || !bareCreate(mine);
}

/** Theirs with the note and the check of mine where theirs has none (never a check on an appointment); undefined = nothing to add. */
function joined(mine: Item, theirs: Item): Item | undefined {
  const out: Item = { ...theirs };
  let added = false;
  if (hasNote(mine) && !hasNote(theirs)) {
    out.note = mine.note;
    added = true;
  }
  if (mine.doneAt !== undefined && theirs.doneAt === undefined && theirs.kind !== 'event') {
    out.doneAt = mine.doneAt;
    added = true;
  }
  if (!added) return undefined;
  out.updatedAt = Math.max(mine.updatedAt, theirs.updatedAt);
  return out;
}

/**
 * The week items this device keeps against a sync result, by id: among `removedIds` (the result would remove them here) every
 * week item this device changed since the last sync base (`baseItems`) – kept as it is here; among `incoming` (the result would
 * put them here) the week items that another device created on its own (another `createdAt`): one that arrives as a bare create
 * over a version here that was changed after it was made or carries a note or a check – kept as it is here –, and a touched one
 * whose note or check is missing where this device has one – kept joined. Without a base (a first sync) none: there is no
 * „since“.
 */
export function weekItemsToKeep(baseItems: readonly Item[] | undefined, localItems: readonly Item[], removedIds: readonly Id[], incoming: readonly Item[] = []): KeptWeekItem[] {
  if (!baseItems || (removedIds.length === 0 && incoming.length === 0)) return [];
  const base = new Map(baseItems.map((i) => [i.id, i] as const));
  const local = new Map(localItems.map((i) => [i.id, i] as const));
  const out = new Map<Id, Item>();
  for (const id of removedIds) {
    const mine = local.get(id);
    if (mine && isRecurring(mine) && changedHere(mine, base.get(id))) out.set(id, mine);
  }
  for (const theirs of incoming) {
    const mine = local.get(theirs.id);
    // only another device's own creation of the same derived item (another `createdAt`): a change made to this device's version
    // keeps the time it was created, so an edit of what this device sent never counts here
    if (!mine || !isRecurring(mine) || theirs.createdAt === mine.createdAt || !differsByPerson(mine, theirs)) continue;
    // a bare create over a version that was changed after it was made: the change was there first
    if (bareCreate(theirs)) {
      if (carriesContent(mine) || !bareCreate(mine)) out.set(theirs.id, mine);
      continue;
    }
    // both made and touched it before they met: what a person wrote on either side stays
    const both = joined(mine, theirs);
    if (both) out.set(theirs.id, both);
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([id, item]) => ({ id, item }));
}
