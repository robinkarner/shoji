// „Ordner auf diesem Server“ in the browser (Los 1.1-W, Paket W2): whether the page's own server offers the sync folder – a
// PROPFIND Depth 0 on SERVER_FOLDER_PATH must answer 207 Multi-Status. The Pi server (scripts/pi-server.mjs) does; a plain static
// server (the checked version on 8082, the test build on 8087, the dev server on 8088) answers 200 with the app or 404, so the row stays away there. A failed
// request counts as „no folder“. R14-W2-B3: only a „yes“ is kept for the page load; after a „no“ (a Pi briefly unreachable, a
// start without network) the next opening of the sync page asks again – the row is not missing until a reload. Concurrent
// callers share the one question in flight. The native variant (serverFolder.ts) never offers it.

import { SERVER_FOLDER_PATH } from '@/core/sync/connections';

let probe: Promise<boolean> | undefined;

/** One PROPFIND Depth 0 on the folder: 207 = offered; any other answer or no answer = not offered. */
async function ask(): Promise<boolean> {
  try {
    const res = await fetch(SERVER_FOLDER_PATH, { method: 'PROPFIND', headers: { Depth: '0' }, cache: 'no-store' });
    await res.text().catch(() => '');
    return res.status === 207;
  } catch {
    return false;
  }
}

export function probeServerFolder(): Promise<boolean> {
  if (probe) return probe;
  const asked = ask();
  probe = asked;
  void asked.then((offered) => {
    if (!offered && probe === asked) probe = undefined;
  });
  return asked;
}
