// Whether this device has seen the question „Möchtest du sehen, wie Fächer funktionieren?“ (r13-u10, U10 requirement 3: „Je Gerät einmal,
// auch nach „Später““). Its own small store beside the app store (the flag is no setting: no export, no sync, never in Settings),
// read once from the repository's flag store (`SLOT_KINDS_INTRO_FLAG`) – the board's edit mode and the column manager load it
// when they open, so the compartments window knows at its first frame whether to ask (no question popping in after a read).
// Written when the question shows. A rebuild of the data set (import, „Alles löschen“, test data) clears the flags; a device that
// has seen the question writes it again – it stays a fact of the device, not of the data.
// Without a repository (component tests) or when the read fails, the question counts as seen: better never asked than asked at
// every opening.

import { create } from 'zustand';

import { introSeenFrom, SLOT_KINDS_INTRO_FLAG } from '@/core/domain/slotKindsIntro';
import { getRepository, onDatasetRebuilt } from '@/ui/state/appStore';

interface SlotKindsIntroState {
  /** undefined = not read yet; true = shown on this device (or unreadable). */
  seen: boolean | undefined;
}

export const useSlotKindsIntro = create<SlotKindsIntroState>(() => ({ seen: undefined }));

let reading = false;
let rebuildHooked = false;

/** Keeps the flag over a rebuild of the data set (which clears the flag store). */
function hookRebuild(): void {
  if (rebuildHooked) return;
  rebuildHooked = true;
  try {
    onDatasetRebuilt(() => {
      if (useSlotKindsIntro.getState().seen === true) writeSeen();
    });
  } catch {
    // no app store (component tests): nothing to keep
  }
}

function writeSeen(): void {
  try {
    void getRepository()
      .writeFlag(SLOT_KINDS_INTRO_FLAG, String(Date.now()))
      .catch(() => {});
  } catch {
    // no repository (component tests): the memory holds it for the session
  }
}

/** Reads the flag once per session (later calls do nothing); the store's `seen` follows. */
export function loadSlotKindsIntro(): void {
  if (reading || useSlotKindsIntro.getState().seen !== undefined) return;
  reading = true;
  hookRebuild();
  let read: Promise<string | undefined>;
  try {
    read = getRepository().readFlag(SLOT_KINDS_INTRO_FLAG);
  } catch {
    reading = false;
    useSlotKindsIntro.setState({ seen: true });
    return;
  }
  read.then(
    (raw) => {
      reading = false;
      // a question shown meanwhile (markSlotKindsIntroSeen) stays seen
      if (useSlotKindsIntro.getState().seen === undefined) useSlotKindsIntro.setState({ seen: introSeenFrom(raw) });
    },
    () => {
      reading = false;
      useSlotKindsIntro.setState({ seen: true });
    },
  );
}

/** The question showed on this device: remembered at once in memory and written to the flag store. */
export function markSlotKindsIntroSeen(): void {
  hookRebuild();
  useSlotKindsIntro.setState({ seen: true });
  writeSeen();
}

/** Tests only: forget the state of this session (the flag store is the test's own). */
export function resetSlotKindsIntroForTests(): void {
  reading = false;
  useSlotKindsIntro.setState({ seen: undefined });
}
