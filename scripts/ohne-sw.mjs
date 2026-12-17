// The emergency exit „ohne Service Worker“ on the server side (r14-wn3, Auftrag runde14-1.1-web-nacharbeit Paket WN3 requirement
// 3, RV-W34-1): a server started with `--ohne-sw` (scripts/pi-server.mjs, scripts/serve-stable.mjs) answers /sw.js always with the
// retiring worker of serve-static.mjs (RETIRE_WORKER) – also while the version it serves brings a worker of its own. The browser
// checks /sw.js on the next load past every cache, installs it, and it deletes the version caches, signs off and reloads the open
// pages from the server: from then on the app starts without a service worker, even when the old one was broken (it never gets
// asked). The data stay: IndexedDB and the sync folder are not touched – never „Website-Daten löschen“ (docs/anleitungen/PI.md
// „Alte oder kaputte Version“). A delivered page registers /sw.js at every start; with the flag that is the retiring worker again,
// which signs off at once (nothing cached, no reload). The way per address, without a restart of the server: `?ohne-sw` (public/sw.js,
// src/platform/delivery.web.ts). Node built-ins only.

import { MIME, RETIRE_WORKER } from './serve-static.mjs';

export const WITHOUT_WORKER_FLAG = '--ohne-sw';

/** Takes WITHOUT_WORKER_FLAG out of `argv` (in place, wherever it stands, so positional arguments keep their places); true when it was there. */
export function takeWithoutWorkerFlag(argv) {
  let found = false;
  for (let i = argv.length - 1; i >= 0; i--) {
    if (argv[i] !== WITHOUT_WORKER_FLAG) continue;
    argv.splice(i, 1);
    found = true;
  }
  return found;
}

/** `server` answers GET and HEAD /sw.js with RETIRE_WORKER before its other handlers (the served version is not asked). */
export function retireWorkerAlways(server) {
  const others = server.listeners('request');
  server.removeAllListeners('request');
  server.on('request', (req, res) => {
    const path = (req.url ?? '/').split(/[?#]/)[0];
    if (path === '/sw.js' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' }).end(req.method === 'HEAD' ? undefined : RETIRE_WORKER);
      return;
    }
    for (const listener of others) listener.call(server, req, res);
  });
}
