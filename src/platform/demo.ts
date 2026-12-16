// The demo version natively (r13-ad1): the apps have no marker – the demo version is a web server of its own (port 8086), so
// nothing is ever fetched and sync is never blocked here. Same base name and exports as demo.web.ts.

import type { DemoMarker } from '@/core/exchange/demoData';

/** What the app reads of the demo version: the marker and the files of the data set. */
export interface DemoSource {
  marker(): DemoMarker | undefined;
  text(name: string, signal: AbortSignal): Promise<string>;
  bytes(name: string, signal: AbortSignal): Promise<Uint8Array>;
}

const none = () => Promise.reject(new Error('Keine Werbe-Version'));

export const demoSource: DemoSource = {
  marker: () => undefined,
  text: none,
  bytes: none,
};
