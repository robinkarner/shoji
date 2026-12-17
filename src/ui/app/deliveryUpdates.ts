// A delivered web version notices a new one on the server (Los 1.1-W Paket W3, W3-2; N394
//). Once at the root (_layout.tsx), after the data are there: registers the service worker (or lets an old
// one sign off where none belongs, W3-4), and on every check tells the worker this page's version (it drops the caches no open page
// needs any more) and compares /stand.json with the page's own commit – at the start, on the return into the foreground, when the connection comes back and every UPDATE_CHECK_MS
// (src/core/domain/delivery.ts, with the reasons). A new version (same or later data stage) is first installed completely by the
// worker, then the hint „Neue Version da · Jetzt laden“ shows in the app's toast – loaded only on the tap or at the next start.
// r14-wn3 (LW-1): the hint is the store's standing hint – other toasts only cover it for their time, it stands until „Jetzt laden“
// or its close button (closed, not again for that version in this tab). Before the reload the open drafts are saved and every
// queued write settles; while writes the database refused wait („Nicht gespeichert“), nothing is reloaded. A version of an earlier
// data stage is never offered (the gate protects, W3-3).
// Natively and on undelivered pages (dev server, test build, measuring builds) ownDelivery() is null: nothing but the sign-off.

import { useEffect } from 'react';
import { AppState } from 'react-native';

import { UPDATE_ACTION, UPDATE_CHECK_MS, UPDATE_HELD_TEXT, UPDATE_TEXT, updateVerdict } from '@/core/domain/delivery';
import { cleanUpOldVersions, fetchServerStand, onConnectionBack, ownDelivery, prepareUpdate, startServiceWorker, switchVersion } from '@/platform/delivery';
import { unsavedWriteCount, useAppStore, writesSettled } from '@/ui/state/appStore';
import { saveOpenDrafts } from '@/ui/state/openDrafts';

/**
 * The tap „Jetzt laden“: drafts and queued writes first; refused writes keep the page – UPDATE_HELD_TEXT, then „Nicht gespeichert“
 * stands, and the hint (offered again under the same id) is back once that one went.
 */
export async function loadNewVersion(commit: string): Promise<void> {
  saveOpenDrafts();
  await writesSettled();
  if (unsavedWriteCount() > 0) {
    useAppStore.getState().showToast(UPDATE_HELD_TEXT);
    offerUpdate(commit);
    return;
  }
  await switchVersion();
}

/**
 * r14-wn3 (Paket WN3 requirement 2, LW-1): the hint as the store's standing hint – it stands until „Jetzt laden“ or its close
 * button, and every other toast only covers it for its time (before: a sticky toast, replaced by the next one until the next
 * check). One id per server version: closed, it is not offered again in this tab; a later version is (it has another commit).
 */
function offerUpdate(commit: string): void {
  useAppStore.getState().showStandingHint({ id: `neue-version:${commit}`, text: UPDATE_TEXT, action: { label: UPDATE_ACTION, run: () => void loadNewVersion(commit) } });
}

export function useDeliveryUpdates(): void {
  useEffect(() => {
    startServiceWorker();
    const own = ownDelivery();
    if (!own) return;
    let alive = true;
    let running = false;
    /** The server commit whose version is ready (installed by the worker, or a plain reload gets it). */
    let ready: string | null = null;
    const check = async () => {
      if (running || !alive || globalThis.document?.visibilityState === 'hidden') return;
      cleanUpOldVersions(); // the worker keeps this page's version and drops the caches of pages closed since (sw.js „aufraeumen“)
      if (globalThis.navigator?.onLine === false) return;
      running = true;
      try {
        const verdict = updateVerdict(own, await fetchServerStand());
        if (verdict.kind !== 'neu') return;
        if (ready !== verdict.commit) {
          if ((await prepareUpdate(verdict.commit)) === 'nichts') return;
          ready = verdict.commit;
        }
        if (alive) offerUpdate(verdict.commit);
      } finally {
        running = false;
      }
    };
    void check();
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') void check();
    });
    const offOnline = onConnectionBack(() => void check());
    const timer = setInterval(() => void check(), UPDATE_CHECK_MS);
    return () => {
      alive = false;
      appState.remove();
      offOnline();
      clearInterval(timer);
    };
  }, []);
}
