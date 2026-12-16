// HTTP for the sync in the browser (r13-s2): the browser's fetch; a request that fails while the browser is online counts as
// blocked by CORS (WebDAV servers without a CORS rule). Requirement 8 and SNC-41: at the first connection the app asks the
// browser to keep its storage (navigator.storage.persist), and in Safari – outside a web app on the home screen – it points to
// the 7-day rule (Safari deletes script-written storage after 7 days of use without a visit).

import type { HttpPort } from '@/core/sync/fileStore';

export function httpPort(): HttpPort {
  return {
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    browser: true,
    isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  };
}

/** Ask the browser to keep this site's storage (a refusal is no error: the sync is the backup). */
export async function persistStorage(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // not offered or refused – nothing to do
  }
}

/** Safari (macOS, iOS) in a tab: script-written storage goes after 7 days without a visit; a home-screen web app is exempt. */
export function safariDeletesStorage(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ua = navigator.userAgent;
  const safari = /Safari\//.test(ua) && /Version\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg\/|OPR\/|Android/.test(ua);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
  return safari && !standalone;
}
