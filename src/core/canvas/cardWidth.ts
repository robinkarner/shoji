// The width a pinboard card may be WRITTEN with (r14-pw, Auftrag runde14-1.0.2-teil-c Paket PW, E28; Robin N214 „aber die Breite,
// die maximale, wieso?“, N237 with the accepted catch „Ein Gerät mit einer älteren Version 1.0.x kann eine Sicherung mit breiteren
// Karten nicht einlesen.“, N079 Datenerhalt). Every version from this one READS cards up to CANVAS_CARD_READ_MAX_WIDTH_PX (4000,
// validateCanvasCard). 1.0.0 and 1.0.1 read only up to their kind's CARD_SIZES maxWidth: their sync keeps such a card aside
// („ungültig“, nothing lost), their import throws on it. So this version writes up to 4000 only where no older device can get the
// card: without a sync target at once; with one once the last sync run showed every device active in the last 90 days
// (COMPACTION_WAIT_MS) with an app version from FIRST_VERSION_READING_WIDE on. Before the first run after the start and after a
// failed run the kind's limit of today. Nothing of it is stored (no flag, no field): the sync store keeps the run's answer in memory.
// Pure and deterministic. „Nie schmaler“ is cardResizeMax in autoSize.ts (cardRules imports it; this file imports the sync's
// COMPACTION_WAIT_MS, and the sync's schema imports cardRules – kept apart, no import cycle).

import { CANVAS_CARD_READ_MAX_WIDTH_PX } from '../domain/limits';
import type { CanvasCardKind, Millis } from '../domain/types';
import { COMPACTION_WAIT_MS } from '../sync/snapshot';
import type { DeviceFile } from '../sync/workspace';
import { CARD_SIZES } from './autoSize';

/**
 * The first app version that reads cards up to CANVAS_CARD_READ_MAX_WIDTH_PX (E28 (3), „vorgesehen 1.0.2“; the Leitung confirms it
 * before the start). A device file with this version or a later one counts as able to read wide cards.
 */
export const FIRST_VERSION_READING_WIDE = '1.0.2';

/** The parts of an app version („1.0.10“ → [1, 0, 10]); undefined for an empty or a malformed one (it then counts as old). */
export function versionParts(version: string): number[] | undefined {
  const v = version.trim();
  if (!/^\d+(\.\d+)*$/.test(v)) return undefined;
  return v.split('.').map(Number);
}

/** Whether `version` is `least` or later, numerically per part („1.0.10“ after „1.0.2“; a missing part counts 0). */
export function versionAtLeast(version: string, least: string): boolean {
  const a = versionParts(version);
  const b = versionParts(least);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

/** What a sync run read of the workspace's devices (readSchemaGate: the device files and the ones that did not open). */
export interface DevicesSeen {
  devices: readonly Pick<DeviceFile, 'deviceId' | 'appVersion' | 'lastSyncAt'>[];
  unreadable: readonly string[];
}

/**
 * The condition of E28 (3) after a sync run: every device that synced in the last COMPACTION_WAIT_MS before `now` reports an app
 * version from FIRST_VERSION_READING_WIDE on. An unreadable device file counts as old (its device and time are unknown), so does an
 * empty or malformed version; a time that does not parse counts as active. `self` (this device) is passed over: it runs this code.
 */
export function devicesReadWide(seen: DevicesSeen, now: Millis, self?: string): boolean {
  if (seen.unreadable.length > 0) return false;
  for (const d of seen.devices) {
    if (d.deviceId === self) continue;
    const at = Date.parse(d.lastSyncAt);
    const active = !Number.isFinite(at) || now - at <= COMPACTION_WAIT_MS;
    if (active && !versionAtLeast(d.appVersion, FIRST_VERSION_READING_WIDE)) return false;
  }
  return true;
}

/**
 * Whether this device writes wide cards now (E28 (3)): only once the sync store has read its flags (`loaded`; before, a target may
 * still come); without a sync target (no folderName, also when its connection is missing now) at once; with one only when the
 * last run got through and showed the condition (`afterRun`, devicesReadWide; false before the first run and after a failed one).
 */
export function writesWideCards(s: { loaded: boolean; syncTarget: boolean; afterRun: boolean }): boolean {
  return s.loaded && (!s.syncTarget || s.afterRun);
}

/**
 * The write limit of a kind's width (E28 (2)): the read limit when wide, else CARD_SIZES[kind].maxWidth (unchanged). A resize
 * clamps at cardResizeMax(this, its width at the start) – „nie schmaler“ (autoSize.ts, beside clampCardWidth).
 */
export function cardWriteMaxWidth(kind: CanvasCardKind, wide: boolean): number {
  return wide ? CANVAS_CARD_READ_MAX_WIDTH_PX : CARD_SIZES[kind].maxWidth;
}
