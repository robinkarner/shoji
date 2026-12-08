// Hybrid Logical Clock (Plan §8.2, Konzept §14 „Hybrid Logical Clock statt Gerätezeit“).
// Physische Uhr (ms) + Zähler + Geräte-ID: monoton auch bei rückwärts laufender Gerätezeit, total geordnet über alle Geräte.
// Gepackt als String fester Breite `<wall base36 ×9>-<zähler base36 ×4>-<geräte-id>`, damit der String-Vergleich genau der
// Ordnung (Wandzeit, Zähler, Gerät) entspricht — Gleichstand zweier Geräte entscheidet die Geräte-ID.
// Die Uhr ist immer ein Parameter (nowMs): deterministisch testbar, kein Date im Kern.

export interface Hlc {
  wall: number; // ms seit Epoche (UTC), nie kleiner als die zuletzt gesehene
  counter: number; // Ereignisse innerhalb derselben Millisekunde
  node: string; // Geräte-ID
}

const WALL_WIDTH = 9;
const COUNTER_WIDTH = 4;
/** 36^9 − 1 ms ≈ Jahr 5188. */
const HLC_MAX_WALL = 36 ** WALL_WIDTH - 1;
export const HLC_MAX_COUNTER = 36 ** COUNTER_WIDTH - 1;

/** Geräte-ID: Kleinbuchstaben, Ziffern, „-“ und „_“ — sie ist zugleich Dateiname (`log/<geräte-id>.jsonl`, Plan §8.2). */
const DEVICE_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const HLC_RE = /^([0-9a-z]{9})-([0-9a-z]{4})-([a-z0-9][a-z0-9_-]{0,63})$/;

export function isDeviceId(s: unknown): s is string {
  return typeof s === 'string' && DEVICE_ID_RE.test(s);
}

/** Rohe ID (z. B. UUID von expo-crypto, iOS liefert Großbuchstaben) → gültige Geräte-ID; wirft, wenn nichts übrig bleibt. */
export function normalizeDeviceId(raw: string): string {
  const id = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^[_-]+/, '')
    .slice(0, 64);
  if (!isDeviceId(id)) throw new Error('Geräte-ID ist leer oder ungültig');
  return id;
}

function pad(s: string, width: number): string {
  return s.length >= width ? s : '0'.repeat(width - s.length) + s;
}

export function packHlc(h: Hlc): string {
  if (!Number.isInteger(h.wall) || h.wall < 0 || h.wall > HLC_MAX_WALL) throw new Error('HLC: Wandzeit außerhalb des Bereichs');
  if (!Number.isInteger(h.counter) || h.counter < 0 || h.counter > HLC_MAX_COUNTER) throw new Error('HLC: Zähler außerhalb des Bereichs');
  if (!isDeviceId(h.node)) throw new Error('HLC: ungültige Geräte-ID');
  return `${pad(h.wall.toString(36), WALL_WIDTH)}-${pad(h.counter.toString(36), COUNTER_WIDTH)}-${h.node}`;
}

/** Gepackter String → HLC; `undefined` bei jedem Formfehler (nie eine Teil-Deutung). */
export function unpackHlc(s: unknown): Hlc | undefined {
  if (typeof s !== 'string') return undefined;
  const m = HLC_RE.exec(s);
  if (!m) return undefined;
  return { wall: parseInt(m[1], 36), counter: parseInt(m[2], 36), node: m[3] };
}

/** Wandzeit eines gepackten Zeitstempels (für die Drift-Prüfung); `undefined` bei Formfehler. */
export function hlcWall(packed: string): number | undefined {
  return unpackHlc(packed)?.wall;
}

export function zeroHlc(node: string): Hlc {
  return { wall: 0, counter: 0, node };
}

function clampWall(nowMs: number): number {
  return Number.isFinite(nowMs) ? Math.max(0, Math.min(HLC_MAX_WALL, Math.floor(nowMs))) : 0;
}

/** Zähler-Überlauf: auf die nächste Millisekunde ausweichen, statt die Ordnung zu verletzen. */
function normalize(wall: number, counter: number, node: string): Hlc {
  return counter > HLC_MAX_COUNTER ? { wall: wall + 1, counter: 0, node } : { wall, counter, node };
}

/** Lokales Ereignis (Nutzeraktion): strikt größer als `local`, auch wenn die Gerätezeit zurückspringt. */
export function tickHlc(local: Hlc, nowMs: number): Hlc {
  const now = clampWall(nowMs);
  if (now > local.wall) return { wall: now, counter: 0, node: local.node };
  return normalize(local.wall, local.counter + 1, local.node);
}

/** Fremdes Ereignis gesehen (Abgleich): strikt größer als `local` und `remote`; die Geräte-ID bleibt die eigene. */
export function receiveHlc(local: Hlc, remote: Hlc, nowMs: number): Hlc {
  const now = clampWall(nowMs);
  const wall = Math.max(local.wall, remote.wall, now);
  let counter = 0;
  if (wall === local.wall && wall === remote.wall) counter = Math.max(local.counter, remote.counter) + 1;
  else if (wall === local.wall) counter = local.counter + 1;
  else if (wall === remote.wall) counter = remote.counter + 1;
  return normalize(wall, counter, local.node);
}

/** Ordnung gepackter Zeitstempel = String-Ordnung (feste Breite, base36 aufsteigend in ASCII). */
export function compareHlc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
