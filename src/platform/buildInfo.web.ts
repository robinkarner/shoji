// Version, build number and state of this build for the account menu's version line (r13-k4, Auftrag runde13-kleinpaket Paket
// K4 requirements 1 and 2) – in the browser. Same base name and exports as buildInfo.ts.
// The state is /stand.json next to the export: the checked version (build-stable.mjs, port 8085) and the measuring build
// (serve-dist.mjs, 8091–8099) write it; it is asked for once, at the first opening of the menu, and kept – a failed request is
// not kept, the next opening asks again. A development bundle (dev server 8082, test build 8087) never has a stand.json and does
// not ask: Chrome logs every 404 as a console error, which the test fixture counts as a failure. The spec r13-k4 turns the request
// on in the test build with `__APP_STAND_JSON__` (page.addInitScript) and answers it itself.
// The build number: the web manifest carries no `ios` section (the export keeps only the web part of app.json, checked in the
// test build), so the field `bau` of stand.json gives it (versionLine); `expoConfig.ios.buildNumber` is read in case a later
// SDK keeps it.

import Constants from 'expo-constants';

import { type BuildStand, buildNumberText, standFromResponse } from '@/core/domain/versionLine';

/** app.json `version`. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '';

/** The build number from the manifest, if the export kept it (Expo SDK 57 does not). */
export function appBuildNumber(): string | undefined {
  return buildNumberText(Constants.expoConfig?.ios?.buildNumber);
}

/** Test switch: a development bundle asks for /stand.json only with this global set to true (tests/web/r13-k4.spec.ts). */
const STAND_JSON_SWITCH = '__APP_STAND_JSON__';

let known: BuildStand | null = null;
let asking: Promise<BuildStand> | null = null;

function mayAsk(): boolean {
  return !__DEV__ || (globalThis as Record<string, unknown>)[STAND_JSON_SWITCH] === true;
}

/** The state when it is already known (a development bundle knows it without asking). */
export function peekBuildStand(): BuildStand | null {
  if (!known && !mayAsk()) known = { kind: 'dev' };
  return known;
}

/** The state of this build: once from /stand.json (production bundles), a development state in development bundles. */
export function loadBuildStand(): Promise<BuildStand> {
  if (known) return Promise.resolve(known);
  if (!mayAsk()) {
    known = { kind: 'dev' };
    return Promise.resolve(known);
  }
  asking ??= fetch('/stand.json', { cache: 'no-store' })
    .then(async (r) => {
      known = standFromResponse(r.status, await r.text());
      return known;
    })
    .catch((): BuildStand => ({ kind: 'unknown' }))
    .finally(() => {
      asking = null;
    });
  return asking;
}
