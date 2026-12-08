// The version line at the foot of the account menu (r13-k4, Auftrag runde13-kleinpaket Paket K4 requirements 1 and 2; K-E4;
// on runde12-los-e Paket 24a requirement 1): „Shoji 1.0.0 (2) · Stand 1746014 · 1.11.2026“ and below it the sync part. Pure:
// the platform reads the facts (expo-constants, /stand.json on the web, EXPO_PUBLIC_COMMIT natively), this file turns them into
// text.
// - The state counts only from a JSON answer with text in `commit` (the stand.json of build-stable.mjs and serve-dist.mjs);
//   `sauber: false` says the export was built from a changed working tree. No file (404), an HTML page (a dev server's
//   fallback) or JSON without `commit` is a development state; a request that failed altogether is an unknown state.
// - The build number: natively the binary's (CFBundleVersion / versionCode); on the web the field `bau` of stand.json – the web
//   export drops the `ios` and `android` sections of app.json from its manifest (checked in the test build, r13-k4).

import { APP_NAME } from './appName';

/** The state the app was built from. */
export type BuildStand =
  /** From a stand.json or a native build: short commit, whether the tree was clean, the date (D.M.YYYY), the build number. */
  | { kind: 'build'; short: string; clean: boolean; date?: string; build?: string }
  /** No stand.json (dev server, test build, a production export without one). */
  | { kind: 'dev' }
  /** Natively without EXPO_PUBLIC_COMMIT, or the web request failed. */
  | { kind: 'unknown' };

export const DEV_STAND_TEXT = 'Entwicklungsstand (nicht geprüft)';
export const UNKNOWN_STAND_TEXT = 'Stand unbekannt';
export const CHANGED_STAND_TEXT = '(geändert, nicht geprüft)';
export const LOCAL_ONLY_TEXT = 'Daten nur auf diesem Gerät';

const SHORT_COMMIT = 7;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** „2026-11-01 14:30“ (or an ISO date with time) → „1.11.2026“; anything else → undefined. */
export function standDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[ T])/.exec(value.trim());
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
  return `${d}.${mo}.${y}`;
}

/** A build number as text: a positive whole number (number or digits); anything else → undefined. */
export function buildNumberText(value: unknown): string | undefined {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  return /^[1-9]\d*$/.test(text) ? text : undefined;
}

/** The state from the answer to /stand.json: status and body as text. */
export function standFromResponse(status: number, body: string): BuildStand {
  if (status < 200 || status > 299) return { kind: 'dev' };
  let v: unknown;
  try {
    v = JSON.parse(body);
  } catch {
    return { kind: 'dev' };
  }
  if (!isRecord(v) || typeof v.commit !== 'string' || !v.commit.trim()) return { kind: 'dev' };
  return {
    kind: 'build',
    short: v.commit.trim().slice(0, SHORT_COMMIT),
    clean: v.sauber !== false,
    date: standDate(v.datum),
    build: buildNumberText(v.bau),
  };
}

/** The state of a native build from its environment (EXPO_PUBLIC_COMMIT, EXPO_PUBLIC_BUILD_DATE): a CI build of a commit is clean. */
export function standFromEnv(commit: string | undefined, date?: string): BuildStand {
  const c = commit?.trim();
  if (!c) return { kind: 'unknown' };
  return { kind: 'build', short: c.slice(0, SHORT_COMMIT), clean: true, date: standDate(date) };
}

/** The state part of the line: „Stand 1746014“, „Stand 1746014 (geändert, nicht geprüft)“, „Entwicklungsstand (nicht geprüft)“, „Stand unbekannt“. */
export function standText(stand: BuildStand): string {
  if (stand.kind === 'dev') return DEV_STAND_TEXT;
  if (stand.kind === 'unknown') return UNKNOWN_STAND_TEXT;
  return stand.clean ? `Stand ${stand.short}` : `Stand ${stand.short} ${CHANGED_STAND_TEXT}`;
}

export interface VersionFacts {
  /** app.json `version` (expoConfig); empty when unknown. */
  version: string;
  /** The build number of the binary, if the platform knows one; on the web the stand's `bau` fills in. */
  build?: string;
  /** null while the web is still asking for /stand.json. */
  stand: BuildStand | null;
}

/** „Shoji 1.0.0 (2) · Stand 1746014 · 1.11.2026“; without a build number no brackets, while loading only the version. */
export function versionLine({ version, build, stand }: VersionFacts): string {
  const number = buildNumberText(build) ?? (stand?.kind === 'build' ? stand.build : undefined);
  const parts = [`${APP_NAME}${version ? ` ${version}` : ''}${number ? ` (${number})` : ''}`];
  if (stand) parts.push(standText(stand));
  if (stand?.kind === 'build' && stand.date) parts.push(stand.date);
  return parts.join(' · ');
}

/** The sync part below the version line (as before r13-k4): „Sync über GitHub“ or „Daten nur auf diesem Gerät“. */
export function syncFooterText(providerLabel: string | undefined): string {
  return providerLabel ? `Sync über ${providerLabel}` : LOCAL_ONLY_TEXT;
}
