// The write limit of a pinboard card's width in the UI (r14-pw, Auftrag runde14-1.0.2-teil-c Paket PW, E28; Robin N214, N237): the
// pill's pull and the marquee's note read it here – a selector on the sync store (selectCardsWide), so a component renders only when
// the limit changes (a sync run's answer, a target connected or forgotten), never per frame; the worklets get it as a number.
// Web: `window.__appSyncWidth` while the measurement is on (`?hud=1`) – the specs' way to put the sync store into a state.

import { Platform } from 'react-native';

import { cardWriteMaxWidth } from '@/core/canvas/cardWidth';
import type { CanvasCardKind } from '@/core/domain/types';
import type { DeviceFile } from '@/core/sync/workspace';
import { registerProbeExtension } from '@/dev/perfProbe';
import { selectCardsWide, setSyncWidthForTests, useSyncStore } from '@/ui/state/syncStore';

/** The write limit of a kind's width now (cardWriteMaxWidth with the sync store's answer). */
export function useCardWriteMax(kind: CanvasCardKind): number {
  const wide = useSyncStore(selectCardsWide);
  return cardWriteMaxWidth(kind, wide);
}

/** The same outside React (a release's callback). */
export function cardWriteMaxNow(kind: CanvasCardKind): number {
  return cardWriteMaxWidth(kind, selectCardsWide(useSyncStore.getState()));
}

/**
 * Web, for the specs (Abnahme (e)): `window.__appSyncWidth.set({ folderName, devices, unreadable })` – a target (null = none) and
 * the device files a run read (setSyncWidthForTests: the same rule as after a run); `wide()` the answer. Only while the measurement
 * is on (`?hud=1`), like `__appLabelShade`; switched off it is removed.
 */
registerProbeExtension({
  onEnabledChange(on) {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const g = window as unknown as { __appSyncWidth?: unknown };
    if (!on) {
      delete g.__appSyncWidth;
      return;
    }
    g.__appSyncWidth = {
      set: (state: { folderName: string | null; devices?: Pick<DeviceFile, 'deviceId' | 'appVersion' | 'lastSyncAt'>[]; unreadable?: string[] }) =>
        setSyncWidthForTests({ folderName: state.folderName ?? undefined, devices: state.devices, unreadable: state.unreadable }, Date.now()),
      wide: () => selectCardsWide(useSyncStore.getState()),
    };
  },
});
