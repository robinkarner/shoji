// The short note of a whole series, written from one of its week items (r13-g24, Auftrag runde13-los-m Paket G24, G24-E1, E3, E5;
// Robin N098 V434 „hier muss auch bei wh syncing ermöglicht werden wenn man das will“). One source (G24-E1): the series' note
// lives only on its first section (`id === seriesId`, read with seriesNoteOf); a week item's own note (`Item.note`) is the note of
// that week only and wins where it has one (shownNote). „Für alle Wochen“ on: the text becomes the series' note and the item's own
// note goes; with „Ersetzen“ (G24-E5) the other weeks' own notes go too – nothing else is ever overwritten. A series' note never
// makes a week item „touched“ (G24-E6: weekPlan reads only `Item.note`). Pure TypeScript, deterministic.

import { hasShortNote } from '../domain/shortNote';
import type { Id, Item, Millis, Recurrence } from '../domain/types';
import { clean } from './splitSeries';
import type { SeriesPatch } from './weekPlan';

/** G24-E5: what happens to the other weeks' own notes when the series gets a note – „Behalten“ (the default) or „Ersetzen“. */
export type OtherNotes = 'keep' | 'replace';

/** The note as stored: trimmed, an empty one is none. */
function stored(note: string | undefined): string | undefined {
  const n = note?.trim();
  return n ? n : undefined;
}

/**
 * G24-E5: how many other week items of the series (`own`: its week items) have a note of their own – white space alone is none.
 * `exceptId` is the week item being written.
 */
export function ownNoteWeeks(own: readonly Pick<Item, 'id' | 'note'>[], exceptId: Id): number {
  let n = 0;
  for (const it of own) if (it.id !== exceptId && hasShortNote(it)) n++;
  return n;
}

/** The first section with the series' note `note` (undefined or white space: none); undefined when it stays as it is. */
export function withSeriesNote(first: Recurrence, note: string | undefined, now: Millis): Recurrence | undefined {
  const next = stored(note);
  if (next === first.note) return undefined;
  return clean({ ...first, note: next, updatedAt: now });
}

/**
 * G24-E3 with „Für alle Wochen“ on, at the week item `itemId` of the series whose first section is `first` (`own`: the series'
 * week items): the text becomes the series' note (an empty one removes it), the item's own note goes; `others` 'replace' (G24-E5)
 * removes the other weeks' own notes in the same rows. Undefined when nothing changes („unverändert → nichts“).
 */
export function seriesNoteRows(first: Recurrence, own: readonly Item[], itemId: Id, note: string | undefined, others: OtherNotes, now: Millis): { section?: Recurrence; patches: SeriesPatch[] } | undefined {
  const section = withSeriesNote(first, note, now);
  const patches: SeriesPatch[] = [];
  for (const it of own) {
    if (it.recurrenceId !== first.seriesId || it.note === undefined) continue;
    // the item written: its own note goes whatever it held; another week only by „Ersetzen“ and only a real note
    if (it.id === itemId || (others === 'replace' && hasShortNote(it))) patches.push({ itemId: it.id, before: { note: it.note }, after: { note: undefined } });
  }
  if (!section && patches.length === 0) return undefined;
  return section ? { section, patches } : { patches };
}
