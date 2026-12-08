// The device's choice „Mausrad rastet an Wochen ein“ (r13-g14, Auftrag runde13-gestaltung Paket G14, G14-E5 and requirement 5;
// Robin V418 N097 chose the snap; switching it off is a proposal of the Leitung, unconfirmed). Its own small store beside the app
// store, like slotKindsIntro.ts: the value is no setting – a key of the repository's flag store (WHEEL_SNAP_FLAG, absent = on),
// never exported, never synced, no field in Settings (that would lift the sync schema). Web only (natively there is no wheel).
// Read once at the start by StoreBoot, beside the store's init – StoreBoot shows the app only once it is read, so the board knows it
// from its first frame. Written when Einstellungen › Board switches it. A rebuild of the data set (import, „Alles löschen“, test
// data) clears the flag store; the device's choice is written again (it stays a fact of the device, not of the data).
// Without a repository (component tests) or when the read fails: on, the app's default.

import { Platform } from 'react-native';
import { create } from 'zustand';

import { WHEEL_SNAP_FLAG, wheelSnapFlagValue, wheelSnapFromFlag } from '@/core/layout/wheelSnap';
import { getRepository, onDatasetRebuilt } from '@/ui/state/appStore';

interface WheelSnapPrefState {
  /** The board snaps after the mouse wheel (default on). */
  on: boolean;
  /** The flag has been read (natively there is nothing to read). */
  loaded: boolean;
}

export const useWheelSnapPref = create<WheelSnapPrefState>(() => ({ on: true, loaded: Platform.OS !== 'web' }));

let reading: Promise<void> | null = null;
let rebuildHooked = false;

function write(on: boolean): void {
  try {
    void getRepository()
      .writeFlag(WHEEL_SNAP_FLAG, wheelSnapFlagValue(on))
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
      const s = useWheelSnapPref.getState();
      if (s.loaded) write(s.on);
    });
  } catch {
    // no app store (component tests): nothing to keep
  }
}

/** Reads the flag once per session (later calls return the same promise); `loaded` turns true however the read ends. */
export function loadWheelSnapPref(): Promise<void> {
  if (Platform.OS !== 'web') return Promise.resolve();
  if (reading) return reading;
  hookRebuild();
  const done = (on: boolean) => {
    // a choice made meanwhile (setWheelSnapPref) stays
    if (!useWheelSnapPref.getState().loaded) useWheelSnapPref.setState({ on, loaded: true });
  };
  let read: Promise<string | undefined>;
  try {
    read = getRepository().readFlag(WHEEL_SNAP_FLAG);
  } catch {
    done(true);
    reading = Promise.resolve();
    return reading;
  }
  reading = read.then(
    (raw) => done(wheelSnapFromFlag(raw)),
    () => done(true),
  );
  return reading;
}

/** Einstellungen › Board: on or off, at once in memory and written to the flag store. */
export function setWheelSnapPref(on: boolean): void {
  hookRebuild();
  useWheelSnapPref.setState({ on, loaded: true });
  write(on);
}

/** Read by the board's wheel hook at the end of each run (no render: the value is taken when it is needed). */
export function wheelSnapAllowed(): boolean {
  return useWheelSnapPref.getState().on;
}
