// App-Pause/Anruf → Drag abbrechen (Plan §6.7 Nr. 7).
// r14-gf14 (GF14 requirement 1): onLeave – the app leaves the foreground (onPause) or, on the web, the tab is closed or reloaded
// (pagehide; hiding the tab is already AppState „background“ through react-native-web's visibilitychange). The open drafts are
// saved there (src/ui/state/openDrafts.ts).

import { AppState, type AppStateStatus, Platform } from 'react-native';

export function onPause(cb: () => void): () => void {
  const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state !== 'active') cb();
  });
  return () => sub.remove();
}

/** onPause and, on the web, pagehide; the return removes both. */
export function onLeave(cb: () => void): () => void {
  const offPause = onPause(cb);
  const target = globalThis as { addEventListener?: (type: string, fn: () => void) => void; removeEventListener?: (type: string, fn: () => void) => void };
  if (Platform.OS !== 'web' || !target.addEventListener) return offPause;
  target.addEventListener('pagehide', cb);
  return () => {
    offPause();
    target.removeEventListener?.('pagehide', cb);
  };
}
