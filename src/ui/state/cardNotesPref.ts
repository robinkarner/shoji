// The device's choice „Kurznotizen im Kasterl“ (r13-g32, Auftrag runde13-gestaltung Paket G32, G32-E1 and E4; Robin N098 V433 „vl
// sogar in felder einblenbar machen“ – off by default): on, a board or phone card with a short note shows one line of it below its
// title instead of G31's sign (core/layout/cardNote). Its own small store beside the app store, like wheelSnapPref.ts: the value is
// no setting – a key of the repository's flag store (CARD_NOTES_FLAG, absent = off), never exported, never synced, no field in
// Settings (that would lift the sync schema).
// Read once at the start by StoreBoot, beside the store's init – StoreBoot shows the app only once it is read, so the board lays
// out with it from its first frame (G32-E4: no jump at the start). Written when the board's menu „Ansicht“ or Einstellungen › Board
// switch it. A rebuild of the data set (import, „Alles löschen“, test data) clears the flag store; the device's choice is written
// again (it stays a fact of the device, not of the data).
// Tests and measuring runs: the switch `__APP_CARD_NOTES__` (src/dev/cardNotesSwitch.ts) gives the start value instead of the
// flag (nothing is written for it); a choice made in the app afterwards wins and is stored.
// Without a repository (component tests) or when the read fails: off, the app's default.
// Cards subscribe to one boolean each – „this card shows its note's line“ – so switching renders only cards with a note; the
// board subscribes to the value itself (one new layout per switch).

import { create } from 'zustand';

import { CARD_NOTES_FLAG, type CardNoteFace, cardNoteFace, cardNotesFlagValue, cardNotesFromFlag } from '@/core/layout/cardNote';
import { cardNotesSwitch } from '@/dev/cardNotesSwitch';
import { getRepository, onDatasetRebuilt } from '@/ui/state/appStore';

interface CardNotesPrefState {
  /** The cards show the line of their short note (default off). */
  on: boolean;
  /** The flag has been read (or the test switch gave the value). */
  loaded: boolean;
}

export const useCardNotesPref = create<CardNotesPrefState>(() => ({ on: false, loaded: false }));

let reading: Promise<void> | null = null;
let rebuildHooked = false;
/** The value is the device's own (read from the flag store or chosen in the app) – only that one is written again after a rebuild. */
let stored = false;

function write(on: boolean): void {
  try {
    void getRepository()
      .writeFlag(CARD_NOTES_FLAG, cardNotesFlagValue(on))
      .catch(() => {});
  } catch {
    // no repository (component tests): the memory holds it for the session
  }
}

/** Keeps the device's choice over a rebuild of the data set (which clears the flag store). */
function hookRebuild(): void {
  if (rebuildHooked) return;
  rebuildHooked = true;
  try {
    onDatasetRebuilt(() => {
      if (stored) write(useCardNotesPref.getState().on);
    });
  } catch {
    // no app store (component tests): nothing to keep
  }
}

/** Reads the flag once per session (later calls return the same promise); `loaded` turns true however the read ends. */
export function loadCardNotesPref(): Promise<void> {
  if (reading) return reading;
  hookRebuild();
  const done = (on: boolean, own: boolean) => {
    // a choice made meanwhile (setCardNotesPref) stays
    if (useCardNotesPref.getState().loaded) return;
    stored = own;
    useCardNotesPref.setState({ on, loaded: true });
  };
  const forced = cardNotesSwitch();
  if (forced !== null) {
    done(forced, false);
    reading = Promise.resolve();
    return reading;
  }
  let read: Promise<string | undefined>;
  try {
    read = getRepository().readFlag(CARD_NOTES_FLAG);
  } catch {
    done(false, false);
    reading = Promise.resolve();
    return reading;
  }
  reading = read.then(
    (raw) => done(cardNotesFromFlag(raw), raw !== undefined),
    () => done(false, false),
  );
  return reading;
}

/** The board's menu „Ansicht“ and Einstellungen › Board: on or off, at once in memory and written to the flag store. */
export function setCardNotesPref(on: boolean): void {
  hookRebuild();
  stored = true;
  const s = useCardNotesPref.getState();
  if (s.on !== on || !s.loaded) useCardNotesPref.setState({ on, loaded: true });
  write(on);
}

/** The board's subscription: the value itself (its layout counts every card's line). */
export function useCardNotesOn(): boolean {
  return useCardNotesPref((s) => s.on);
}

/**
 * A card's subscription: what it shows of its note (`hasNote`: core/domain/shortNote hasShortNote) – one boolean in the store, so
 * a switch renders this card only when it has a note.
 */
export function useCardNoteFace(hasNote: boolean): CardNoteFace {
  const line = useCardNotesPref((s) => hasNote && s.on);
  return cardNoteFace(hasNote, line);
}

/** Tests only: forget the state of this session (the flag store is the test's own). */
export function resetCardNotesPrefForTests(): void {
  reading = null;
  stored = false;
  useCardNotesPref.setState({ on: false, loaded: false });
}
