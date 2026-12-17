// Register of the open drafts (r14-gf14, Auftrag runde14-1.0.1 Paket GF14 requirement 1, Systemanalyse Z-2): every field that
// keeps what was typed until it is left registers here how to save it NOW without ending the edit – the title in the card or block
// (InlineTitle, the pattern commitInlineTitle), title, short note and Von/Bis in the details (Inspector) and the calendar's detail
// card note, the column's name (ColumnHeader), the time ranges (TimeRangeEditor) and, since r14-wn3 (R14-WN3-B1), the document
// editor's pending autosave (DocumentEditor; details, library, pinboard cards). When the app leaves the foreground (onPause,
// src/platform/lifecycle.ts) or the browser hides or closes the tab (pagehide), saveOpenDrafts saves them all, before the last
// sync run takes the data (syncOnLeave). UIKit keeps the focus of a field when the app goes into the background; when iOS ends
// the app later, what was typed was lost (before: saved only on blur, Enter or unmount). The field stays open – coming back,
// the person goes on typing. Each saver compares with the store itself, so a second call finds nothing to do. No React, no
// React Native (tests/unit/openDrafts.test.ts).

/** Saves what one open field holds now, the field stays open. */
export type DraftSaver = () => void;

const savers = new Set<DraftSaver>();

/** Registers a field's saver while it is open; the return removes it (an effect's cleanup). */
export function registerOpenDraft(save: DraftSaver): () => void {
  savers.add(save);
  return () => {
    savers.delete(save);
  };
}

/**
 * Saves every open draft now (in the order the fields opened). One saver that throws does not stop the others – a field whose
 * item went away meanwhile must not cost the title typed in another. Returns how many savers ran.
 */
export function saveOpenDrafts(): number {
  let ran = 0;
  for (const save of [...savers]) {
    try {
      save();
      ran += 1;
    } catch (e) {
      console.warn('Entwurf nicht gesichert', e);
    }
  }
  return ran;
}

/** Number of fields registered now (tests). */
export function openDraftCount(): number {
  return savers.size;
}
