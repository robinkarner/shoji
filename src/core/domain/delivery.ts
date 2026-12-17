// A delivered web version knows itself and notices a new one (Los 1.1-W Paket W3, W3-2; N394
//). The build (scripts/auslieferung.mjs, called by build-stable.mjs) writes the stand into the
// page itself – index.html sets DELIVERY_MARKER before any bundle runs – and next to it into /stand.json with `datenstufe`. A tab
// keeps the commit of the page it was loaded with; /stand.json (asked without any cache) names what the server has now. Only a
// build with the marker is „delivered“ (the checked version of start-web.bat, the Pi) – the marker counts, never the port: it
// registers the service worker and checks; the dev server, the test build and the measuring builds have none. Pure: parsing, the verdict, the timing and the words (platform: src/platform/delivery*.ts).

/** Global the page's index.html sets (scripts/auslieferung.mjs). */
export const DELIVERY_MARKER = '__APP_AUSLIEFERUNG__';

/** What a version says about itself: its commit and its data stage (Dexie version, src/core/store/db.ts DB_VERSION). */
export interface DeliveryStand {
  commit: string;
  datenstufe: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The stand from the marker or a /stand.json: a commit (text) and a data stage (whole number ≥ 1); anything else → null. */
export function deliveryStandOf(value: unknown): DeliveryStand | null {
  if (!isRecord(value) || typeof value.commit !== 'string' || !value.commit.trim()) return null;
  const stage = value.datenstufe;
  if (typeof stage !== 'number' || !Number.isInteger(stage) || stage < 1) return null;
  return { commit: value.commit.trim(), datenstufe: stage };
}

export type UpdateVerdict =
  /** The server has this version. */
  | { kind: 'gleich' }
  /** Another version at the same or a later data stage: offer it („Neue Version da“). */
  | { kind: 'neu'; commit: string }
  /** A version of an earlier data stage (the way back): never offered – the database gate protects (newerData.ts). */
  | { kind: 'aelter' }
  /** No answer, no stand.json, or one without commit or data stage (a build before W3): nothing is offered. */
  | { kind: 'unbekannt' };

/** What the server's /stand.json (parsed JSON, or null) means for a tab of version `own`. */
export function updateVerdict(own: DeliveryStand, server: unknown): UpdateVerdict {
  const other = deliveryStandOf(server);
  if (!other) return { kind: 'unbekannt' };
  if (other.commit === own.commit) return { kind: 'gleich' };
  if (other.datenstufe < own.datenstufe) return { kind: 'aelter' };
  return { kind: 'neu', commit: other.commit };
}

/**
 * How often an open tab asks besides the start, the return into the foreground and the return of the connection: every 30 minutes.
 * Deliveries are rare (a few a week) and the foreground covers iPhone and iPad; a desktop tab open all day still learns of a new
 * version within half an hour. Each check is one small request without cache (about 300 bytes), none while the tab is hidden.
 */
export const UPDATE_CHECK_MS = 30 * 60_000;

/**
 * The hint and its action; loading happens only on the tap or at the next start. r14-wn3 (LW-1): a standing hint (appStore
 * showStandingHint) – it stands until the tap or its close button HINT_CLOSE, other toasts cover it only for their time.
 */
export const UPDATE_TEXT = 'Neue Version da';
export const UPDATE_ACTION = 'Jetzt laden';
/** r14-wn3 (LW-1): the label of a standing hint's close button (ToastCard). */
export const HINT_CLOSE = 'Hinweis schließen';
/**
 * R14-W3-B6: the start screen's line while a start waits for a new version (installing it, then taking over) – instead of an empty
 * area for up to START_INSTALL_MS.
 */
export const START_UPDATE_TEXT = 'Neue Version wird geladen …';
/**
 * The tap found writes the database refused: nothing is reloaded, the hint „Nicht gespeichert“ comes back after this one, and „Neue
 * Version da“ after that.
 */
export const UPDATE_HELD_TEXT = 'Erst speichern, dann neu laden';
