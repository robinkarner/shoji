// The demo version in the browser (r13-ad1, AD-E4, AD1 requirement 3): the marker the demo server (scripts/serve-werbung.mjs,
// port 8086) sets before the app's scripts, and the files of the data set next to index.html (/werbung/kennung.json, daten.json,
// assets/…). Without the marker the app never asks for /werbung/ – the checked version (8085) and the test build have none; the
// test build serves public/werbung/ all the same, the spec sets the marker with page.addInitScript. Every request is `no-store`
// (a new data set after F5 is the new one); the caller ends them all after DEMO_FETCH_MS. A failure is thrown as a German
// message for the toast, never logged (the test fixture counts console errors). Same base name and exports as demo.ts.

import { DEMO_DIR, DEMO_MARKER, type DemoMarker, parseDemoMarker } from '@/core/exchange/demoData';

/** What the app reads of the demo version: the marker and the files of the data set. */
export interface DemoSource {
  marker(): DemoMarker | undefined;
  text(name: string, signal: AbortSignal): Promise<string>;
  bytes(name: string, signal: AbortSignal): Promise<Uint8Array>;
}

async function fetchOk(name: string, signal: AbortSignal): Promise<Response> {
  const r = await fetch(`/${DEMO_DIR}/${name}`, { cache: 'no-store', signal });
  if (!r.ok) throw new Error(`${name} fehlt (HTTP ${r.status})`);
  return r;
}

export const demoSource: DemoSource = {
  marker: () => parseDemoMarker((globalThis as Record<string, unknown>)[DEMO_MARKER]),
  text: async (name, signal) => (await fetchOk(name, signal)).text(),
  bytes: async (name, signal) => new Uint8Array(await (await fetchOk(name, signal)).arrayBuffer()),
};
