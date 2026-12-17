// Delivery of the web version: service worker and the check for a new version (Los 1.1-W Paket W3) – natively nothing: the app
// comes from the App Store build, there is no service worker and no /stand.json (Grundsatz 3, the iOS app stays as it is). Same
// base name and exports as delivery.web.ts.

import type { DeliveryStand } from '@/core/domain/delivery';

/** Natively never a delivered web page. */
export function ownDelivery(): DeliveryStand | null {
  return null;
}

export function startServiceWorker(): void {}

export function activateWaitingAtStart(_onWait?: () => void): Promise<boolean> {
  return Promise.resolve(false);
}

export function fetchServerStand(): Promise<unknown> {
  return Promise.resolve(null);
}

export type UpdateReady = 'aktivieren' | 'neu-laden' | 'nichts';

export function prepareUpdate(_serverCommit: string): Promise<UpdateReady> {
  return Promise.resolve('nichts');
}

export function switchVersion(): Promise<void> {
  return Promise.resolve();
}

export function reloadForNewerData(): Promise<void> {
  return Promise.resolve();
}

export function cleanUpOldVersions(): void {}

export function onConnectionBack(_run: () => void): () => void {
  return () => undefined;
}
