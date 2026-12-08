// A column chosen by hand for an item (r14-al2, Auftrag runde14-1.0.2-teil-d Paket AL2 requirement 2, E51; SA-K5 „der Kalender fragt
// die Spalte nie“): the details' column chips (and the sheet „Verschieben nach“, the same chips) announce the choice here, the
// calendar listens and takes it as the column of its next new item while it is the shown view (calendar/createFlow
// rememberCreateColumn). The details know nothing of the calendar – no import from ui/inspector into ui/calendar. Session only,
// nothing stored.

import type { Id } from '@/core/domain/types';

type Listener = (columnId: Id) => void;
const listeners = new Set<Listener>();

/** A column was chosen by hand for an item (one sees it: the chip turns active). */
export function notePickedColumn(columnId: Id): void {
  for (const l of listeners) l(columnId);
}

/** Listen to the choices; returns the unsubscribe. */
export function onColumnPicked(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
