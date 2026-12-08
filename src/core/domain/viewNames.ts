// The views' names (r13-gk3; Robin N187 „Denk dir da einen logischen Namen aus für diese View“; SPEZ N187 §5, R5-E1): one
// source for the register (src/ui/app/views.ts), the topbar's width computation (core/layout/topbarFit) and the core's texts
// (delete and toast texts). The keys stay (types.ts VIEW_KEYS); a new name changes only this file and the texts that quote it.
// „Tagesplan“ is the leading's proposal (R5-E1, unconfirmed).
// r14-ze (ME19; Robin N314 „Dann benennst du Markdown Editor nur zu Markdown um.“, N315 „markdown statz markdown-editor“): the
// document view is „Markdown“; as a place it is „unter „Markdown““ („bleibt im Markdown“ would be wrong German). The short name
// „Editor“ below 375 px is gone – the full name fits. The address /dateien and the key `library` stay.
// Überholt durch N314/N315: „Markdown-Editor“ (Robin N187) und der Kurzname „Editor“ (R5-E5).

import type { ViewKey } from './types';

/** Name of the day plan (R5-E1: proposal „Tagesplan“, Robin's working word was „Tagesfokus“). */
export const DAYPLAN_NAME = 'Tagesplan';

/** Name of the document view (Robin N314, N315; before „Markdown-Editor“, N187, and „Editor & Dateien“). */
export const LIBRARY_NAME = 'Markdown';

/** The document view as a place: „… bleibt unter „Markdown““. */
export const IN_LIBRARY = `unter „${LIBRARY_NAME}“`;

/**
 * Name of the photos view (r14-ph, ME20, ADR 0025; Robin N314 „Zwar mit dem Namen, ich bin mir noch unsicher“): a working name,
 * proposal of the lead, unconfirmed – a new name changes only this line (and its measured widths in topbarFit VIEW_NAME_WIDTHS).
 */
export const PHOTOS_NAME = 'Fotos';

/** The name of each view: topbar, tooltips, undo names („Rückgängig: … (Wochenboard)“). */
export const VIEW_NAMES: Readonly<Record<ViewKey, string>> = {
  dayplan: DAYPLAN_NAME,
  calendar: 'Kalender',
  board: 'Wochenboard',
  canvas: 'Pinnwand',
  library: LIBRARY_NAME,
  photos: PHOTOS_NAME,
};

/** The menu row that opens a document in its view (details' document chips, a document card on the pinboard). */
export const OPEN_IN_LIBRARY = `In ${LIBRARY_NAME} öffnen`;

/** Short forms where a row names the document view's content (SPEZ §5: „… aus Dateien …“ said anew). */
export const EXISTING_DOCUMENT = 'Vorhandenes Dokument …';
export const INSERT_DOCUMENT = 'Dokument einfügen';

/**
 * What stays when an item goes (Konzept §15: its documents stay in the document view): „1 Dokument bleibt unter „Markdown““,
 * „3 Dokumente bleiben unter „Markdown““ – the delete questions and toasts (no full stop).
 */
export function documentsStay(count: number): string {
  return count === 1 ? `1 Dokument bleibt ${IN_LIBRARY}` : `${count} Dokumente bleiben ${IN_LIBRARY}`;
}
